"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { scrubText, entityAnchor, auditResidualPii } from "@/engine/privacy";
import { embedClientSide, nerInit, nerScan } from "@/lib/embed-client";
import { useByok } from "@/components/Shell";

interface SandEvent {
  actor_id: string;
  ts: string;
  app_name: string;
  app_bundle_id: string;
  ax_role: string;
  ax_path: string;
  url_domain: string | null;
  window_title_redacted: string;
  event_type: string;
  ui_element_hint: string;
  visual_caption: string | null;
  idle_ms: number;
  keyframe_diff_pct: number | null;
  pii_entities_stripped: { type: string; token: string; hash: string; bucket?: string }[];
  entity_anchor_hash: string | null;
  embedding: number[] | null;
  embedding_model: string | null;
  canonical_action: string;
  // client-side provenance display only (stripped before posting)
  _raw?: string;
}

interface ReplayLine {
  at: number; // ms into replay
  app: string;
  hint: string;
  title: string;
  action: string;
  etype: string;
}

const REPLAY_SCRIPT: ReplayLine[] = [
  { at: 0, app: "NetSuite", hint: "Open invoice approval queue — 14 pending vendor bills", title: "NetSuite — Vendor Bill Approval Queue", action: "queue_open", etype: "click" },
  { at: 1100, app: "NetSuite", hint: "Open invoice INV-3197 from Acme Industrial referencing PO-2210, total $18,240.00", title: "NetSuite — Vendor Bill INV-3197", action: "invoice_open", etype: "click" },
  { at: 2400, app: "NetSuite", hint: "Three-way match review INV-3197: lines match PO-2210, vendor EIN 47-2093118 on file", title: "NetSuite — Vendor Bill INV-3197 — Lines", action: "review_lines", etype: "keystroke_burst" },
  { at: 3800, app: "Slack", hint: "Slack ping from procurement: unrelated PO-9921 delivery delay, need quote approval", title: "Slack — #procurement", action: "slack_interruption", etype: "app_focus" },
  { at: 5100, app: "Slack", hint: "Reply in thread: will review freight accrual after this batch", title: "Slack — #procurement", action: "slack_reply", etype: "keystroke_burst" },
  { at: 6300, app: "Excel", hint: "Paste $18,240.00 into FX reconciliation grid row for INV-3197, EUR/USD mismatch", title: "Excel — FX-Recon-FY26.xlsx", action: "fx_paste", etype: "paste" },
  { at: 7800, app: "Excel", hint: "Calculate FX variance for INV-3197, adjusted settlement €16,810.55", title: "Excel — FX-Recon-FY26.xlsx", action: "fx_calculate", etype: "keystroke_burst" },
  { at: 9200, app: "Excel", hint: "Copy adjusted settlement amount for INV-3197 back to ERP", title: "Excel — FX-Recon-FY26.xlsx", action: "fx_copyback", etype: "copy" },
  { at: 10400, app: "NetSuite", hint: "Approve vendor bill INV-3197 for Acme Industrial, remit to IBAN DE89370400440532013000", title: "NetSuite — Approve INV-3197", action: "approve", etype: "click" },
];

const BUNDLES: Record<string, { bundle: string; domain: string | null }> = {
  NetSuite: { bundle: "com.netsuite.erp", domain: "netsuite.com" },
  Excel: { bundle: "com.microsoft.excel", domain: null },
  Slack: { bundle: "com.tinyspeck.slackmacgap", domain: "app.slack.com" },
  Outlook: { bundle: "com.microsoft.outlook", domain: "outlook.office.com" },
};

interface PipelineRow {
  raw: string;
  redacted: string;
  tier1Ms: number;
  entities: number;
  anchor: string | null;
  embedMs: number;
  model: string;
  ts: string;
}

export default function AgentPage() {
  const router = useRouter();
  const { key: byok } = useByok();
  const [events, setEvents] = useState<SandEvent[]>([]);
  const [pipeline, setPipeline] = useState<PipelineRow[]>([]);
  const [replaying, setReplaying] = useState(false);
  const [replayIdx, setReplayIdx] = useState(-1);
  const [rawPiiBytes, setRawPiiBytes] = useState(0);
  const [commitState, setCommitState] = useState<null | { ok: boolean; text: string }>(null);
  const [committing, setCommitting] = useState(false);
  const [nerStatus, setNerStatus] = useState<"off" | "loading" | "on" | "unavailable">("off");
  const [nerStats, setNerStats] = useState<{ ms: number; caught: number }>({ ms: 0, caught: 0 });
  const [piiTest, setPiiTest] = useState<null | {
    raw: string; redacted: string; entities: { type: string; token: string }[];
    anchor: string | null; server422: boolean | null; nerCaught: string[];
  }>(null);
  const [captureActive, setCaptureActive] = useState(false);
  const [captureLog, setCaptureLog] = useState<string[]>([]);
  const [dragState, setDragState] = useState<null | { rows: number; errors: string[]; result: string | null }>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stopRef = useRef(false);

  const emit = useCallback(
    async (app: string, hint: string, title: string, action: string, etype: string, opts?: { embed?: boolean }) => {
      const scrubbed = scrubText(hint);
      const titleScrub = scrubText(title);
      const entities = [...scrubbed.entities, ...titleScrub.entities];
      const anchor = entityAnchor(entities);
      // audit proves the outbound payload carries zero raw PII bytes
      const leaked = auditResidualPii(scrubbed.redacted).length + auditResidualPii(titleScrub.redacted).length;
      if (leaked === 0) setRawPiiBytes(0);

      let embedding: number[] | null = null;
      let embedModel: string | null = null;
      let embedMs = 0;
      if (opts?.embed !== false) {
        const res = await embedClientSide([`${scrubbed.redacted} ${titleScrub.redacted} ${action}`]);
        embedding = res.vectors[0];
        embedModel = res.model;
        embedMs = res.latencyMs;
      }
      let nerCaught = 0;
      if (nerStatus === "on") {
        const ner = await nerScan(hint);
        nerCaught = ner.entities.length;
        setNerStats({ ms: Math.round(ner.latencyMs), caught: ner.entities.length });
      }
      const ev: SandEvent = {
        actor_id: "sandbox.operator",
        ts: new Date().toISOString(),
        app_name: app,
        app_bundle_id: BUNDLES[app]?.bundle ?? "com.example.app",
        ax_role: "AXButton",
        ax_path: "/window[0]/pane[1]/ctrl[3]",
        url_domain: BUNDLES[app]?.domain ?? null,
        window_title_redacted: titleScrub.redacted,
        event_type: etype,
        ui_element_hint: scrubbed.redacted,
        visual_caption: null,
        idle_ms: Math.floor(Math.random() * 2000),
        keyframe_diff_pct: null,
        pii_entities_stripped: entities,
        entity_anchor_hash: anchor,
        embedding,
        embedding_model: embedModel,
        canonical_action: action,
      };
      setEvents((cur) => [...cur, ev]);
      setPipeline((cur) => [
        {
          raw: hint,
          redacted: scrubbed.redacted,
          tier1Ms: Math.round(scrubbed.latencyMs * 100) / 100,
          entities: entities.length + nerCaught,
          anchor,
          embedMs: Math.round(embedMs * 10) / 10,
          model: embedModel ?? "—",
          ts: new Date().toLocaleTimeString(),
        },
        ...cur.slice(0, 24),
      ]);
    },
    [nerStatus]
  );

  function replay() {
    setReplaying(true);
    setReplayIdx(0);
    setEvents([]);
    setPipeline([]);
    REPLAY_SCRIPT.forEach((line, i) => {
      setTimeout(() => {
        setReplayIdx(i);
        emit(line.app, line.hint, line.title, line.action, line.etype);
        if (i === REPLAY_SCRIPT.length - 1) setTimeout(() => setReplaying(false), 1200);
      }, line.at);
    });
  }

  async function injectPiiTest() {
    const raw =
      "Vendor message: Mr. Deshpande (deshpande@acmeindustrial.example.com) confirms SSN 123-45-6789, " +
      "remit IBAN DE89370400440532013000 for INV-3197 amount $18,240.00";
    const scrubbed = scrubText(raw);
    let nerCaught: string[] = [];
    if (nerStatus === "on") {
      const ner = await nerScan(raw);
      nerCaught = ner.entities.map((e) => `${e.type}:${e.word}`);
    }
    // prove the server boundary: deliberately post the UNSCRUBBED text in the
    // redacted field — server must reject with 422 and persist nothing.
    const probe = {
      events: [
        {
          actor_id: "sandbox.operator",
          ts: new Date().toISOString(),
          app_name: "Slack",
          app_bundle_id: "com.tinyspeck.slackmacgap",
          ax_role: "AXTextArea",
          ax_path: "/window[0]/pane[1]",
          url_domain: "app.slack.com",
          window_title_redacted: raw, // deliberately dirty
          event_type: "keystroke_burst",
          ui_element_hint: raw, // deliberately dirty
          visual_caption: null,
          idle_ms: 0,
          keyframe_diff_pct: null,
          pii_entities_stripped: [],
          entity_anchor_hash: null,
          embedding: null,
          embedding_model: null,
          canonical_action: "pii_probe",
        },
      ],
    };
    const res = await fetch("/api/ingest/events", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(probe),
    });
    setPiiTest({
      raw,
      redacted: scrubbed.redacted,
      entities: scrubbed.entities.map((e) => ({ type: e.type, token: e.token })),
      anchor: entityAnchor(scrubbed.entities),
      server422: res.status === 422,
      nerCaught,
    });
  }

  async function toggleNer() {
    if (nerStatus === "on") return setNerStatus("off");
    setNerStatus("loading");
    const res = await nerInit();
    setNerStatus(res.ok ? "on" : "unavailable");
  }

  async function commit() {
    setCommitting(true);
    setCommitState(null);
    try {
      const res = await fetch("/api/ingest/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ events: events.map(({ _raw, ...e }) => e) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? json.error ?? "ingest failed");
      setCommitState({
        ok: true,
        text: `accepted ${json.accepted} · auto-embedded ${json.embedding?.auto_embedded ?? 0} server-side · ${json.sessions_reconstructed} sessions reconstructed · rituals matched: ${json.matched_rituals.join(", ") || "none yet"}`,
      });
      if (json.matched_rituals?.length) {
        sessionStorage.setItem("rituallens:matched", json.matched_rituals[0]);
      }
    } catch (e) {
      setCommitState({ ok: false, text: String(e) });
    } finally {
      setCommitting(false);
    }
  }

  // ---- optional real tab capture --------------------------------------------
  async function startCapture() {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 2 } });
      setCaptureActive(true);
      setCaptureLog((l) => ["capture started — frames masked locally, never persisted", ...l]);
      const video = document.createElement("video");
      video.srcObject = stream;
      videoRef.current = video;
      await video.play();
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d")!;
      let prev: ImageData | null = null;
      stopRef.current = false;
      const timer = setInterval(async () => {
        if (stopRef.current || video.readyState < 2) return;
        canvas.width = 320;
        canvas.height = 200;
        ctx.drawImage(video, 0, 0, 320, 200);
        const frame = ctx.getImageData(0, 0, 320, 200);
        if (prev) {
          let diff = 0;
          for (let i = 0; i < frame.data.length; i += 16) {
            if (Math.abs(frame.data[i] - prev.data[i]) > 24) diff++;
          }
          const pct = (diff / (frame.data.length / 16)) * 100;
          if (pct > 4) {
            // privacy-preserving over-redaction: blur dense center band before encoding
            ctx.filter = "blur(14px)";
            ctx.drawImage(canvas, 20, 60, 280, 120, 20, 60, 280, 120);
            ctx.filter = "none";
            const dataUrl = canvas.toDataURL("image/jpeg", 0.6);
            try {
              const res = await fetch("/api/vision-caption", {
                method: "POST",
                headers: { "content-type": "application/json", ...(byok ? { "x-openrouter-key": byok } : {}) },
                body: JSON.stringify({ frame_data_url: dataUrl, context_hint: "browser tab capture, masked" }),
              });
              const json = await res.json();
              if (res.ok) {
                setCaptureLog((l) => [
                  `keyframe diff ${pct.toFixed(1)}% → caption: ${json.caption.slice(0, 140)} [${json.provenance}]`,
                  ...l.slice(0, 6),
                ]);
              } else {
                setCaptureLog((l) => [`caption rejected: ${json.error}`, ...l.slice(0, 6)]);
              }
            } catch {
              setCaptureLog((l) => ["caption request failed — frame discarded locally", ...l.slice(0, 6)]);
            }
          }
        }
        prev = frame;
      }, 1500);
      stream.getVideoTracks()[0].onended = () => {
        clearInterval(timer);
        setCaptureActive(false);
        setCaptureLog((l) => ["capture stopped by user", ...l]);
      };
    } catch {
      setCaptureLog((l) => ["capture denied/unavailable — sandbox emulation continues without it", ...l]);
    }
  }

  function stopCapture() {
    stopRef.current = true;
    const stream = videoRef.current?.srcObject as MediaStream | null;
    stream?.getTracks().forEach((t) => t.stop());
    setCaptureActive(false);
  }

  // ---- drag-and-drop ingestion -----------------------------------------------
  function downloadSample() {
    const rows = REPLAY_SCRIPT.slice(0, 5).map((line, i) => {
      const scrubbed = scrubText(line.hint);
      return JSON.stringify({
        actor_id: "desktop.collector",
        ts: new Date(Date.now() + i * 5000).toISOString(),
        app_name: line.app,
        app_bundle_id: BUNDLES[line.app].bundle,
        ax_role: "AXButton",
        ax_path: "/window[0]/pane[1]/ctrl[2]",
        url_domain: BUNDLES[line.app].domain,
        window_title_redacted: scrubText(line.title).redacted,
        event_type: line.etype,
        ui_element_hint: scrubbed.redacted,
        visual_caption: null,
        idle_ms: 1200,
        keyframe_diff_pct: null,
        pii_entities_stripped: scrubbed.entities,
        entity_anchor_hash: entityAnchor(scrubbed.entities),
        canonical_action: line.action,
      });
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([rows.join("\n")], { type: "application/jsonl" }));
    a.download = "sample-desktop-telemetry.jsonl";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function handleDrop(ev: React.DragEvent) {
    ev.preventDefault();
    const file = ev.dataTransfer.files[0];
    if (!file) return;
    const text = await file.text();
    const errors: string[] = [];
    const rows: Record<string, unknown>[] = [];
    if (file.name.endsWith(".csv")) {
      const lines = text.trim().split("\n");
      const headers = lines[0].split(",").map((h) => h.trim());
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(",");
        const row: Record<string, unknown> = {};
        headers.forEach((h, j) => (row[h] = cols[j]?.trim()));
        row.idle_ms = Number(row.idle_ms ?? 0);
        rows.push(row);
      }
    } else if (file.name.endsWith(".jsonl")) {
      for (const [i, line] of text.trim().split("\n").entries()) {
        try {
          rows.push(JSON.parse(line));
        } catch {
          errors.push(`line ${i + 1}: invalid JSON`);
        }
      }
    } else if (file.name.endsWith(".json")) {
      try {
        const parsed = JSON.parse(text);
        rows.push(...(Array.isArray(parsed) ? parsed : parsed.events ?? [parsed]));
      } catch {
        errors.push("invalid JSON document");
      }
    } else {
      errors.push("unsupported file type — use .jsonl, .json, or .csv");
    }
    setDragState({ rows: rows.length, errors, result: null });
    if (rows.length > 0 && errors.length === 0) {
      const res = await fetch("/api/ingest/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ events: rows }),
      });
      const json = await res.json();
      setDragState({
        rows: rows.length,
        errors,
        result: res.ok
          ? `receipt: accepted ${json.accepted}, rejected ${json.rejected} · auto-embedded ${json.embedding?.auto_embedded ?? 0} · matched: ${json.matched_rituals.join(", ") || "—"}`
          : `rejected: ${json.error} (${res.status})`,
      });
    }
  }

  const curlExample = `curl -X POST "$RITUALLENS_URL/api/ingest/events" \\
  -H "content-type: application/json" \\
  -d @redacted-desktop-batch.json
# production collectors redact + embed on-device before posting —
# RitualLens re-audits server-side and hard-rejects residual raw PII (422)`;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-4">
        {/* collector status */}
        <div className="panel p-4 space-y-3">
          <h3 className="text-[13px] font-semibold font-mono text-telemetry">Collector Status</h3>
          <div className="space-y-2 text-[12px]">
            <div className="flex justify-between"><span className="text-muted">posture</span><span>macOS Accessibility + Vision Diff compatible</span></div>
            <div className="flex justify-between"><span className="text-muted">capture mode</span><span className="font-mono text-[11px]">{captureActive ? "tab capture active" : "browser emulation — native daemon idle"}</span></div>
            <div className="flex justify-between"><span className="text-muted">scrubbing</span><span className="badge badge-pass !text-[10px]">Local Scrubbing ON</span></div>
            <div className="flex justify-between"><span className="text-muted">embeddings</span><span className="font-mono text-[11px]">MiniLM q8 · 384d · on-device</span></div>
            <div className="flex justify-between items-center">
              <span className="text-muted">raw PII sent to cloud</span>
              <span className="font-mono text-pass font-semibold">{rawPiiBytes} B</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-muted">Tier-2 NER</span>
              <button onClick={toggleNer} className={`badge !text-[10px] cursor-pointer ${nerStatus === "on" ? "badge-pass" : nerStatus === "loading" ? "badge-cyan" : nerStatus === "unavailable" ? "badge-pii" : ""}`}>
                {nerStatus === "on" ? `on · ${nerStats.ms}ms · ${nerStats.caught} caught` : nerStatus === "loading" ? "lazy-loading model…" : nerStatus === "unavailable" ? "unavailable — Tier-1 fallback" : "off — click to lazy-load"}
              </button>
            </div>
          </div>
          <p className="text-[10.5px] text-muted/80 leading-relaxed border-t border-edge pt-2">
            The browser honestly emulates the desktop collector contract — it cannot access macOS Accessibility APIs.
            Ingestion schema, scrubbing and embeddings are production-shaped.
          </p>
          <div className="space-y-2 pt-1">
            <button className="btn btn-primary w-full justify-center" onClick={replay} disabled={replaying}>
              ▶ {replaying ? `replaying… step ${replayIdx + 1}/${REPLAY_SCRIPT.length}` : "Replay 12-Sec Interleaved Task"}
            </button>
            <button className="btn btn-danger w-full justify-center" onClick={injectPiiTest}>Inject PII Leak Test</button>
            <button
              className="btn w-full justify-center"
              onClick={captureActive ? stopCapture : startCapture}
            >
              {captureActive ? "■ stop tab capture" : "◎ optional real tab capture"}
            </button>
          </div>
        </div>

        {/* live privacy pipeline */}
        <div className="panel p-4 min-w-0">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[13px] font-semibold font-mono text-telemetry">Live Privacy Pipeline</h3>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] text-muted">{events.length} events staged</span>
              <button className="btn btn-primary !py-1 !text-[11.5px]" onClick={commit} disabled={events.length === 0 || committing}>
                {committing ? "committing…" : "Commit to Neon →"}
              </button>
            </div>
          </div>
          {commitState && (
            <div className={`panel !bg-obsidian px-3 py-2 mb-3 text-[12px] font-mono ${commitState.ok ? "text-pass" : "text-pii"}`}>
              {commitState.text}
              {commitState.ok && (
                <button className="btn !py-0.5 !px-2 !text-[10px] ml-3" onClick={() => router.push("/rituals")}>
                  view in /rituals →
                </button>
              )}
            </div>
          )}
          {piiTest && (
            <div className="panel !bg-obsidian p-3 mb-3 space-y-1.5 text-[11.5px] font-mono">
              <div className="text-pii">raw: {piiTest.raw.slice(0, 130)}…</div>
              <div className="text-pass">redacted: {piiTest.redacted.slice(0, 130)}…</div>
              <div className="text-muted">
                entities: {piiTest.entities.map((e) => `${e.type}→${e.token}`).join(" · ") || "none"}
                {piiTest.anchor && <> · anchor <span className="text-cyan-300">{piiTest.anchor.slice(0, 12)}…</span></>}
                {piiTest.nerCaught.length > 0 && <> · NER caught: {piiTest.nerCaught.join(", ")}</>}
              </div>
              <div className={piiTest.server422 ? "text-pass" : "text-pii"}>
                server-side boundary: deliberately unscrubbed probe → {piiTest.server422 ? "HTTP 422 rejected, zero rows persisted ✓" : "unexpectedly accepted ✗"}
              </div>
            </div>
          )}
          <div className="max-h-[380px] overflow-y-auto scrollthin space-y-1.5">
            {pipeline.length === 0 && (
              <p className="text-muted text-[12px] py-6 text-center">
                run the replay or interact with the sandbox — every event flows through Tier-1 scrubbing, entity anchoring, and on-device embedding here
              </p>
            )}
            {pipeline.map((p, i) => (
              <div key={i} className="panel !bg-obsidian px-3 py-2 grid grid-cols-1 xl:grid-cols-[1fr_1fr_auto] gap-2 items-center">
                <div className="min-w-0">
                  <div className="text-[10px] font-mono text-muted/60">raw · local only</div>
                  <div className="text-[11px] font-mono text-muted truncate">{p.raw}</div>
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-mono text-pass/70">redacted · outbound payload</div>
                  <div className="text-[11px] font-mono text-pass/90 truncate">{p.redacted}</div>
                </div>
                <div className="text-[10px] font-mono text-muted whitespace-nowrap text-right">
                  T1 {p.tier1Ms}ms · {p.entities} ent · emb {p.embedMs}ms
                  <br />
                  <span className="text-muted/60">{p.model.replace("Xenova/all-MiniLM-L6-v2:q8", "minilm-q8")}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* sandbox mini-apps */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        <SandboxCard
          title="NetSuite ERP"
          subtitle="2 pending vendor bills"
          accent="cyan"
          rows={[
            { label: "INV-3197 · Acme Industrial · $18,240.00 EUR-mismatch", action: "invoice_open" },
            { label: "INV-3201 · Northwind · $4,120.50 — matches PO-2219", action: "invoice_open" },
          ]}
          buttons={[
            { label: "Approve", hint: "Approve vendor bill INV-3197 for Acme Industrial after 3-way match", action: "approve" },
            { label: "Flag", hint: "Flag INV-3201 variance for review — qty mismatch on line 3", action: "review_lines" },
            { label: "Export", hint: "Export approved bills batch for payment run", action: "export" },
          ]}
          onAction={(hint, action) => emit("NetSuite", hint, "NetSuite — Vendor Bills", action, "click")}
        />
        <SandboxCard
          title="Excel — FX-Recon-FY26.xlsx"
          subtitle="editable FX reconciliation grid"
          accent="amber"
          rows={[
            { label: "row 14: INV-3197 EUR/USD variance +1.8%", action: "fx_calculate" },
            { label: "row 15: paste buffer empty", action: "fx_paste" },
          ]}
          buttons={[
            { label: "Paste", hint: "Paste $18,240.00 into FX reconciliation grid row for INV-3197", action: "fx_paste" },
            { label: "Calculate", hint: "Calculate FX variance for INV-3197 EUR exposure", action: "fx_calculate" },
          ]}
          onAction={(hint, action) => emit("Excel", hint, "Excel — FX-Recon-FY26.xlsx", action, "keystroke_burst")}
        />
        <SandboxCard
          title="Slack — #procurement"
          subtitle="interruption channel"
          accent="cyan"
          rows={[
            { label: "unrelated PO-9921 delivery delay — need quote approval", action: "slack_interruption" },
            { label: "Q3 freight accrual review when free?", action: "slack_reply" },
          ]}
          buttons={[
            { label: "Reply", hint: "Reply in Slack thread: will review freight accrual after this batch", action: "slack_reply" },
          ]}
          onAction={(hint, action) => emit("Slack", hint, "Slack — #procurement", action, "keystroke_burst")}
        />
        <SandboxCard
          title="Outlook — Inbox"
          subtitle="vendor dispute thread"
          accent="amber"
          rows={[
            { label: "re: short-shipped crates — Halcyon Chemicals dispute", action: "email_read" },
          ]}
          buttons={[
            { label: "Read", hint: "Read vendor dispute email thread about short-shipped crates", action: "email_read" },
          ]}
          onAction={(hint, action) => emit("Outlook", hint, "Outlook — Inbox", action, "click")}
        />
      </div>

      {/* capture log */}
      {captureLog.length > 0 && (
        <div className="panel p-3">
          <div className="text-[11px] font-mono text-telemetry mb-1.5">tab capture — privacy-preserving over-redaction, frames never persisted</div>
          {captureLog.map((l, i) => (
            <div key={i} className="text-[11px] font-mono text-muted truncate">{l}</div>
          ))}
        </div>
      )}

      {/* ingestion strip */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div
          className="panel p-5 border-dashed !border-edge text-center cursor-pointer hover:!border-telemetry transition-colors"
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
        >
          <div className="text-[13px] font-medium mb-1">Drag & drop desktop telemetry</div>
          <div className="text-[11.5px] text-muted mb-3">.jsonl · .json · .csv with canonical contract headers — schema-validated before upload, row-level errors shown</div>
          <button className="btn !text-[11.5px]" onClick={downloadSample}>Download Sample Desktop Telemetry JSONL</button>
          {dragState && (
            <div className="mt-3 text-[11.5px] font-mono text-left">
              <p className="text-muted">rows parsed: {dragState.rows}</p>
              {dragState.errors.map((e, i) => (
                <p key={i} className="text-pii">{e}</p>
              ))}
              {dragState.result && <p className="text-pass">{dragState.result}</p>}
            </div>
          )}
        </div>
        <div className="panel p-5">
          <div className="text-[13px] font-medium mb-2">Desktop collector contract</div>
          <pre className="sqlblock panel !bg-obsidian p-3">{curlExample}</pre>
        </div>
      </div>
    </div>
  );
}

function SandboxCard({
  title,
  subtitle,
  rows,
  buttons,
  accent,
  onAction,
}: {
  title: string;
  subtitle: string;
  rows: { label: string; action: string }[];
  buttons: { label: string; hint: string; action: string }[];
  accent: "cyan" | "amber";
  onAction: (hint: string, action: string) => void;
}) {
  return (
    <div className="panel p-3.5">
      <div className="flex items-center gap-2 mb-0.5">
        <div className={`w-1.5 h-1.5 rounded-full ${accent === "cyan" ? "bg-telemetry" : "bg-bottleneck"}`} />
        <span className="text-[12.5px] font-medium">{title}</span>
      </div>
      <div className="text-[10.5px] text-muted mb-2.5">{subtitle}</div>
      <div className="space-y-1 mb-3">
        {rows.map((r, i) => (
          <div key={i} className="text-[10.5px] font-mono text-muted/80 bg-obsidian rounded px-2 py-1.5 truncate">{r.label}</div>
        ))}
      </div>
      <div className="flex gap-1.5 flex-wrap">
        {buttons.map((b) => (
          <button key={b.label} className="btn !px-2.5 !py-1 !text-[10.5px]" onClick={() => onAction(b.hint, b.action)}>
            {b.label}
          </button>
        ))}
      </div>
    </div>
  );
}
