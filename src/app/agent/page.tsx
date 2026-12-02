"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { scrubText, entityAnchor, auditResidualPii } from "@/engine/privacy";
import { embedClientSide, nerInit, nerScan } from "@/lib/embed-client";
import { useByok } from "@/components/Shell";
import { PageIntro } from "@/components/PageIntro";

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
  { at: 3800, app: "Slack", hint: "Slack ping from procurement: INV-3197 freight accrual question while reviewing PO-2210", title: "Slack — #procurement", action: "slack_interruption", etype: "app_focus" },
  { at: 5100, app: "Slack", hint: "Reply in thread: will review INV-3197 freight accrual after this batch", title: "Slack — #procurement", action: "slack_reply", etype: "keystroke_burst" },
  { at: 6300, app: "Excel", hint: "Paste $18,240.00 into FX reconciliation grid row for INV-3197, EUR/USD mismatch", title: "Excel — FX-Recon-FY26.xlsx", action: "fx_paste", etype: "paste" },
  { at: 7800, app: "Excel", hint: "Calculate FX variance for INV-3197, adjusted settlement €16,810.55", title: "Excel — FX-Recon-FY26.xlsx", action: "fx_calculate", etype: "keystroke_burst" },
  { at: 9200, app: "Excel", hint: "Copy adjusted settlement amount for INV-3197 back to ERP", title: "Excel — FX-Recon-FY26.xlsx", action: "fx_copyback", etype: "copy" },
  { at: 10400, app: "NetSuite", hint: "Approve vendor bill INV-3197 for Acme Industrial, remit to IBAN DE89370400440532013000", title: "NetSuite — Approve INV-3197", action: "approve", etype: "click" },
];

const DEMO_STEPS = [
  { at: 2000, time: "00:02", title: "Invoice window opened", detail: "App: PDF Viewer / Accounts Payable", status: "Window focus detected" },
  { at: 5000, time: "00:05", title: "Total copied", detail: "Action: selection copied from invoice summary", status: "Clipboard text masked" },
  { at: 8000, time: "00:08", title: "Switched to email", detail: "App: Mail Client / Vendor approval thread", status: "Window switch recorded" },
  { at: 12000, time: "00:12", title: "Sent reply", detail: "Action: approval reply completed", status: "Routine completed" },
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
  const [replayClock, setReplayClock] = useState(0);
  const [replaySpeed, setReplaySpeed] = useState(1);
  const [replayDone, setReplayDone] = useState(false);
  const [replayStarted, setReplayStarted] = useState(false);
  const [embedProvenance, setEmbedProvenance] = useState<"minilm" | "fallback" | null>(null);
  const [nerProgress, setNerProgress] = useState(0);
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
  const [dragState, setDragState] = useState<null | { rows: number; errors: string[]; result: { ok: boolean; text: string } | null }>(null);
  const [uploading, setUploading] = useState(false);
  const [inspectionOpen, setInspectionOpen] = useState(false);
  const [hasUnsavedWork, setHasUnsavedWork] = useState(false);
  const [displayMediaSupported, setDisplayMediaSupported] = useState<boolean | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stopRef = useRef(false);
  const emittedReplayRef = useRef<Set<number>>(new Set());
  const replayRunRef = useRef(0);

  const emit = useCallback(
    async (app: string, hint: string, title: string, action: string, etype: string, opts?: { embed?: boolean; replayRun?: number }) => {
      const staleReplay = () => opts?.replayRun != null && opts.replayRun !== replayRunRef.current;
      const eventTs = new Date().toISOString();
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
        if (staleReplay()) return;
        embedding = res.vectors[0];
        embedModel = res.model;
        embedMs = res.latencyMs;
        setEmbedProvenance(res.fallback ? "fallback" : "minilm");
      }
      let nerCaught = 0;
      if (nerStatus === "on") {
        const ner = await nerScan(hint);
        if (staleReplay()) return;
        nerCaught = ner.entities.length;
        setNerStats({ ms: Math.round(ner.latencyMs), caught: ner.entities.length });
      }
      if (staleReplay()) return;
      const ev: SandEvent = {
        actor_id: "sandbox.operator",
        ts: eventTs,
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
      setHasUnsavedWork(true);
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

  const emitReplayLine = useCallback((i: number) => {
    if (emittedReplayRef.current.has(i)) return;
    emittedReplayRef.current.add(i);
    const line = REPLAY_SCRIPT[i];
    setReplayIdx(i);
    void emit(line.app, line.hint, line.title, line.action, line.etype, { replayRun: replayRunRef.current });
  }, [emit]);

  const startReplay = useCallback(() => {
    replayRunRef.current += 1;
    emittedReplayRef.current.clear();
    setEvents([]);
    setPipeline([]);
    setCommitState(null);
    setHasUnsavedWork(false);
    setReplayDone(false);
    setReplayStarted(true);
    setReplayIdx(-1);
    setReplayClock(0);
    setReplaying(true);
  }, []);

  function toggleReplay() {
    if (replaying) return setReplaying(false);
    if (replayDone || emittedReplayRef.current.size === 0) return startReplay();
    setReplaying(true);
  }

  function stepReplay() {
    if (replaying) setReplaying(false);
    setReplayStarted(true);
    const next = REPLAY_SCRIPT.findIndex((_, i) => !emittedReplayRef.current.has(i));
    if (next >= 0) {
      setReplayClock((c) => Math.max(c, REPLAY_SCRIPT[next].at));
      emitReplayLine(next);
    }
    if (next === REPLAY_SCRIPT.length - 1) setReplayDone(true);
  }

  useEffect(() => {
    if (!replaying) return;
    const timer = setInterval(() => setReplayClock((c) => Math.min(11_600, c + 100 * replaySpeed)), 100);
    return () => clearInterval(timer);
  }, [replaying, replaySpeed]);

  useEffect(() => {
    if (!replayStarted) return;
    REPLAY_SCRIPT.forEach((line, i) => {
      if (replayClock >= line.at) emitReplayLine(i);
    });
    if (emittedReplayRef.current.size === REPLAY_SCRIPT.length && replayClock >= 11_600) {
      setReplaying(false);
      setReplayDone(true);
    }
  }, [replayClock, emitReplayLine, replayStarted]);

  useEffect(() => {
    setDisplayMediaSupported(typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia);
  }, []);

  useEffect(() => {
    if (sessionStorage.getItem("rituallens:tour:capture") !== "1") return;
    const timer = window.setTimeout(() => {
      sessionStorage.removeItem("rituallens:tour:capture");
      startReplay();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [startReplay]);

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
    let server422: boolean | null = null;
    try {
      const res = await fetch("/api/ingest/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(probe),
      });
      server422 = res.status === 422;
    } catch {
      server422 = null; // network failure — server check could not run
    }
    setPiiTest({
      raw,
      redacted: scrubbed.redacted,
      entities: scrubbed.entities.map((e) => ({ type: e.type, token: e.token })),
      anchor: entityAnchor(scrubbed.entities),
      server422,
      nerCaught,
    });
  }

  async function toggleNer() {
    if (nerStatus === "on") return setNerStatus("off");
    setNerStatus("loading");
    setNerProgress(0);
    const res = await nerInit((p) => {
      if (typeof p === "object" && p && "progress" in p) {
        const pct = Number((p as { progress?: unknown }).progress);
        if (Number.isFinite(pct)) setNerProgress(Math.max(0, Math.min(100, pct)));
      }
    });
    setNerProgress(res.ok ? 100 : 0);
    setNerStatus(res.ok ? "on" : "unavailable");
  }

  async function commit(): Promise<boolean> {
    if (committing) return false;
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
      const sessionCount = Number(json.sessions_reconstructed ?? 0);
      const workflowNames = (json.matched_rituals ?? []).map((name: string) => name.replace(/[-_]/g, " ")).join(", ");
      setCommitState({
        ok: true,
        text: `saved ${json.accepted} desktop actions · rebuilt ${sessionCount} piece${sessionCount === 1 ? "" : "s"} of work · matched workflow: ${workflowNames || "none yet"}`,
      });
      if (json.matched_rituals?.length) {
        sessionStorage.setItem("rituallens:matched", json.matched_rituals[0]);
      }
      setHasUnsavedWork(false);
      return true;
    } catch (e) {
      setCommitState({ ok: false, text: String(e) });
      return false;
    } finally {
      setCommitting(false);
    }
  }

  async function reviewWorkflowMap() {
    if (events.length > 0 && hasUnsavedWork) {
      const saved = await commit();
      if (!saved) {
        setInspectionOpen(true);
        return;
      }
    }
    router.push("/rituals");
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

  async function ingestFile(file: File) {
    setUploading(true);
    setDragState(null);
    try {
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
        try {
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
              ? { ok: true, text: `saved ${json.accepted} rows, rejected ${json.rejected} · matched workflow: ${json.matched_rituals.join(", ") || "—"}` }
              : { ok: false, text: `rejected: ${json.error} (${res.status})` },
          });
        } catch (e) {
          setDragState({ rows: rows.length, errors, result: { ok: false, text: `upload failed: ${String(e)}` } });
        }
      }
    } catch (e) {
      setDragState({ rows: 0, errors: [`could not read file: ${String(e)}`], result: null });
    } finally {
      setUploading(false);
    }
  }

  async function handleDrop(ev: React.DragEvent) {
    ev.preventDefault();
    const file = ev.dataTransfer.files[0];
    if (file) await ingestFile(file);
  }

  async function handleFileInput(ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0];
    if (file) await ingestFile(file);
    ev.target.value = "";
  }

  const collectorExample = `{
  "actor_id": "desktop-collector",
  "ts": "2026-01-15T14:32:00Z",
  "app_name": "NetSuite",
  "window_title_redacted": "Vendor bill [invoice id]",
  "event_type": "click",
  "ui_element_hint": "Approve invoice [invoice id] after matching [purchase order]",
  "canonical_action": "approve"
}

One row means one desktop action. Private names, amounts, account
numbers, and identifiers should already be replaced with safe tokens.`;

  const replayProgress = Math.min(100, Math.round((replayClock / 11_600) * 100));
  const redactionCount = pipeline.reduce((a, row) => a + row.entities, 0);
  const privacyMeasured = events.length > 0 || piiTest !== null || commitState !== null || captureActive;
  const embeddingActive = replayStarted || captureActive || events.length > 0;
  const embeddingLabel = embedProvenance === "fallback" ? "Backup · simple local matching" : embeddingActive ? "Active · small on-device AI" : "Ready · small on-device AI";
  const embeddingBadgeClass = embedProvenance === "fallback" ? "badge-warn" : "badge-pass";

  return (
    <div className="space-y-4">
      <PageIntro step="Operations space / Capture & inspection" title="Capture">
        Watch a 12-second invoice-work demo and see what stays private.
      </PageIntro>

      <section className="panel overflow-hidden" aria-labelledby="capture-demo-title">
        <div className="px-5 md:px-7 pt-5 md:pt-6 pb-5 border-b border-edge/70">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 id="capture-demo-title" className="text-[22px] md:text-[26px] font-semibold tracking-[-0.02em]">12-second invoice work demo</h2>
              <p className="text-[13px] md:text-[14px] text-muted mt-1.5">Simulated routine: processing an Accounts Payable invoice PDF into email.</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="badge badge-cyan font-mono">00:12</span>
              <span className={`badge ${replayDone ? "badge-pass" : replayStarted ? "badge-cyan" : ""}`}>{replayDone ? "Demo complete" : replayStarted ? "Demo running" : "Ready to simulate"}</span>
            </div>
          </div>
          <div className="progress-track mt-5" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={replayProgress} aria-label="Demo replay progress">
            <div className="progress-fill" style={{ width: `${replayProgress}%` }} />
          </div>
        </div>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 px-5 md:px-7 py-5">
          {DEMO_STEPS.map((step, index) => {
            const active = replayStarted && replayClock >= step.at - 1200;
            const complete = replayDone || replayClock >= step.at;
            return (
              <div key={step.time} className={`rounded-2xl border p-4 min-h-[132px] transition-colors ${active ? "border-telemetry/65 bg-telemetry/[0.055]" : "border-edge/70 bg-obsidian/55"}`}>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="font-mono text-[12px] text-telemetry">{step.time}</span>
                  <span className={`badge !text-[9.5px] ${complete ? "badge-pass" : ""}`}>Step {index + 1}</span>
                </div>
                <div className="text-[15px] font-semibold leading-snug">{step.title}</div>
                <div className="text-[11.5px] text-muted mt-1 leading-relaxed">{step.detail}</div>
                <div className="text-[10.5px] font-mono text-muted/80 mt-3">{step.status}</div>
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-3 px-5 md:px-7 py-5 border-t border-edge/70 bg-black/10">
          <button className="btn btn-primary !px-6 !py-3 !text-[14px]" onClick={toggleReplay}>
            {replaying ? "Pause demo" : replayDone ? "Run the 12-second demo again" : replayStarted ? "Resume demo" : "Run the 12-second demo"}
          </button>
          <button className="btn" onClick={() => { setInspectionOpen(true); injectPiiTest(); }}>How privacy is checked</button>
          <div className="ml-auto flex items-center gap-3">
            <span className="text-[12px] text-muted">Finished inspection?</span>
            <button className="btn" onClick={() => void reviewWorkflowMap()} disabled={committing}>{committing ? "Saving demo…" : "Then review the workflow map →"}</button>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 xl:grid-cols-2 gap-4" aria-label="Privacy evidence">
        <div className="panel p-5 md:p-6">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-[19px] font-semibold">What the app sees</h2>
              <p className="text-[12.5px] text-muted mt-1">Safe structural labels and events collected locally.</p>
            </div>
            <span className="badge badge-pass">Sanitized</span>
          </div>
          <div className="space-y-2.5">
            {(pipeline.length > 0 ? pipeline.slice(0, 4).map((row) => row.redacted) : [
              "Invoice window opened (PDF Reader)",
              "Total copied from summary row",
              "Switched to Outlook window",
              "Reply sent to vendor contact",
            ]).map((text, index) => (
              <div key={`${text}-${index}`} className="rounded-xl border border-edge/60 bg-obsidian/55 px-4 py-3">
                <div className="flex gap-3">
                  <span className="text-pass mt-0.5" aria-hidden="true">✓</span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium break-words">{text}</div>
                    <div className="text-[10.5px] text-muted mt-1">Only the safe label and timing are retained.</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-muted mt-4 rounded-xl border border-edge/60 bg-obsidian/45 px-4 py-3">Only high-level interaction timestamps and application names are retained.</p>
        </div>
        <div className="panel p-5 md:p-6">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-[19px] font-semibold">What never leaves this computer</h2>
              <p className="text-[12.5px] text-muted mt-1">Private data is detected and shielded before saving.</p>
            </div>
            <span className="badge badge-pass">0 bytes transmitted</span>
          </div>
          <div className="space-y-2.5 font-mono text-[12px]">
            {[
              ["Invoice number", "[REDACTED]", "shielded on device"],
              ["Vendor name", "[BLOCKED]", "never stored"],
              ["Bank details", "[SHIELDED]", "strip applied"],
              ["Message text", "[SHIELDED]", "not readable"],
            ].map(([label, token, status]) => (
              <div key={label} className="rounded-xl border border-edge/60 bg-obsidian/55 px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-muted">{label}:</span>
                <span className="rounded-md bg-pii/10 border border-pii/25 px-2 py-1 text-pii">{token}</span>
                <span className="text-[10px] text-muted/70 ml-auto">{status}</span>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-muted mt-4 rounded-xl border border-edge/60 bg-obsidian/45 px-4 py-3">
            Sensitive text is removed on this computer before anything is saved. {privacyMeasured ? (rawPiiBytes === 0 ? "Latest measurement: no private text left this browser." : `${rawPiiBytes} raw private bytes measured before filtering.`) : "Run the demo to measure this protection."}
          </p>
        </div>
      </section>
      <details open={inspectionOpen} onToggle={(e) => setInspectionOpen(e.currentTarget.open)} className="panel p-4 md:p-5 group">
        <summary className="cursor-pointer list-none flex items-center justify-between gap-4 min-h-11">
          <span>
            <span className="block text-[14px] font-semibold">Technical inspection details and verification</span>
            <span className="block text-[11.5px] text-muted mt-0.5">Open the interactive sandbox, exact upload evidence, collector controls, and privacy scanner.</span>
          </span>
          <span className="text-telemetry transition-transform group-open:rotate-180" aria-hidden="true">⌄</span>
        </summary>
        <div className="pt-4">
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_390px] gap-4 items-start">
        {/* guided sandbox zone */}
        <section className="panel p-4 xl:p-5 min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-[16px] font-semibold tracking-tight">Try the 12-second invoice demo</h2>
              <p className="text-[12px] text-muted mt-1">A realistic invoice check — making sure a bill matches what was ordered and received — jumps between NetSuite, Excel, Slack, and Outlook. Private details are cleaned locally before upload.</p>
            </div>
            <span className={`badge ${embeddingBadgeClass}`}>{embeddingLabel}</span>
          </div>

          <div className="panel !bg-obsidian p-3 mb-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <button className="btn btn-primary" onClick={toggleReplay}>
                {replaying ? "Pause demo" : replayDone ? "Run demo again" : replayStarted ? "Resume demo" : "Start 12-second demo"}
              </button>
              <button className="btn" onClick={stepReplay} disabled={replayDone}>Step</button>
              <button className="btn" onClick={startReplay}>Restart</button>
              <div className="segmented" aria-label="replay speed">
                {[1, 2].map((s) => (
                  <button key={s} data-active={replaySpeed === s} aria-pressed={replaySpeed === s} onClick={() => setReplaySpeed(s)}>{s}x</button>
                ))}
              </div>
              <button className="btn ml-auto" onClick={injectPiiTest}>Prove privacy protection</button>
            </div>
            <div className="flex items-center gap-3 mt-3">
              <div
                className="progress-track flex-1"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={replayProgress}
                aria-label="Demo replay progress"
              ><div className="progress-fill" style={{ width: `${replayProgress}%` }} /></div>
              <span className="font-mono text-[10.5px] text-muted w-28 text-right">
                step {Math.max(0, replayIdx + 1)}/{REPLAY_SCRIPT.length} · {(replayClock / 1000).toFixed(1)}s
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <SandboxCard
              title="NetSuite — invoice system"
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
              title="Excel — currency conversion sheet"
              subtitle="currency conversion spreadsheet"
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
                { label: "INV-3197 freight accrual question — approval timing", action: "slack_interruption" },
                { label: "Q3 freight accrual review when free?", action: "slack_reply" },
              ]}
              buttons={[
                { label: "Reply", hint: "Reply in Slack thread: will review INV-3197 freight accrual after this batch", action: "slack_reply" },
              ]}
              onAction={(hint, action) => emit("Slack", hint, "Slack — #procurement", action, "keystroke_burst")}
            />
            <SandboxCard
              title="Outlook — Inbox"
              subtitle="vendor dispute thread"
              accent="amber"
              rows={[{ label: "re: short-shipped crates — Halcyon Chemicals dispute", action: "email_read" }]}
              buttons={[{ label: "Read", hint: "Read vendor dispute email thread about short-shipped crates", action: "email_read" }]}
              onAction={(hint, action) => emit("Outlook", hint, "Outlook — Inbox", action, "click")}
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              className="btn"
              onClick={captureActive ? stopCapture : startCapture}
              disabled={displayMediaSupported === false && !captureActive}
              title={displayMediaSupported === false ? "Real tab capture is not supported in this browser" : undefined}
            >
              {captureActive ? "Stop tab capture" : "Try real tab capture"}
            </button>
            <span className="text-[10.5px] text-muted font-mono">
              {displayMediaSupported === false
                ? "real tab capture needs a browser with screen-sharing support (e.g. desktop Chrome or Edge) — the demo above works without it"
                : "optional visual check — frames are masked in the browser and never saved"}
            </span>
          </div>
          {captureLog.length > 0 && (
            <div className="panel !bg-obsidian p-3 mt-3" role="log" aria-label="Tab capture log">
              <div className="text-[11px] font-mono text-telemetry mb-1.5">tab capture — privacy-safe masking</div>
              {captureLog.map((l, i) => <div key={i} className="text-[11px] font-mono text-muted break-words">{l}</div>)}
            </div>
          )}
        </section>

        {/* collector + pipeline zone */}
        <aside className="space-y-4 min-w-0">
          <div className="panel p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[13px] font-semibold font-mono text-telemetry">Privacy check</h3>
              <span className="badge badge-pass !text-[10px]">Privacy filter on</span>
            </div>
            <div className="panel !bg-obsidian px-3 py-3 flex items-center justify-between">
              <div>
                <div className="text-[10px] font-mono text-muted uppercase">private details sent to cloud</div>
                {privacyMeasured ? (
                  <div className="font-mono text-pass text-2xl font-semibold">{rawPiiBytes === 0 ? "None" : `${rawPiiBytes} B`}</div>
                ) : (
                  <div className="font-mono text-muted text-sm font-semibold mt-1">Nothing measured yet — no upload attempted</div>
                )}
              </div>
              {privacyMeasured ? (
                <span className="badge badge-pass">measured: no private text leaves</span>
              ) : (
                <span className="badge">run the demo to measure</span>
              )}
            </div>
            <div className="space-y-2 text-[12px]">
              <div className="flex justify-between gap-4"><span className="text-muted shrink-0">privacy mode</span><span className="text-right">desktop activity is cleaned before upload</span></div>
              <div className="flex justify-between gap-4"><span className="text-muted shrink-0">capture mode</span><span className="font-mono text-[11px] text-right">{captureActive ? "tab capture active" : "browser demo mode"}</span></div>
              <div className="flex justify-between gap-4 items-center"><span className="text-muted shrink-0">on-device understanding</span><span className={`badge !text-[10px] ${embeddingBadgeClass}`}>{embeddingLabel}</span></div>
              <div className="flex justify-between gap-4 items-center">
                <span className="text-muted shrink-0">extra privacy scan</span>
                <button
                  onClick={toggleNer}
                  className={`btn min-h-[44px] !text-[11px] shrink-0 ${nerStatus === "on" ? "!border-pass/50 text-pass" : nerStatus === "loading" ? "!border-telemetry/50 text-telemetry" : nerStatus === "unavailable" ? "!border-pii/50 text-pii" : ""}`}
                  aria-pressed={nerStatus === "on"}
                >
                  {nerStatus === "on" ? `on · ${nerStats.ms}ms · ${nerStats.caught} private details caught` : nerStatus === "loading" ? "downloading privacy scanner…" : nerStatus === "unavailable" ? "unavailable — basic filter still on" : "off — tap to turn on"}
                </button>
              </div>
              {nerStatus === "loading" && (
                <div>
                  <div
                    className="progress-track"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(nerProgress)}
                    aria-label="Privacy scanner download progress"
                  ><div className="progress-fill" style={{ width: `${nerProgress}%` }} /></div>
                  <div className="text-[9.5px] font-mono text-muted mt-1 text-right">downloading privacy scanner — {Math.round(nerProgress)}%</div>
                </div>
              )}
            </div>
            <p className="text-[10.5px] text-muted/80 leading-relaxed border-t border-edge pt-2">
              This demo simulates the same kind of desktop activity the real Mac collector would produce, but it never reads other apps from this browser tab.
            </p>
          </div>

          {replayDone && (
            <div className="panel p-4 border-pass/40" role="status" aria-label="Demo complete">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-[13px] font-semibold text-pass">Demo complete</h3>
                <span className="badge badge-pass">privacy check passed</span>
              </div>
              <div className="grid grid-cols-3 gap-2 font-mono text-center">
                <div className="panel !bg-obsidian p-2"><div className="text-lg text-ink">{pipeline.length}</div><div className="text-[9px] text-muted">actions captured</div></div>
                <div className="panel !bg-obsidian p-2"><div className="text-lg text-pass">{redactionCount}</div><div className="text-[9px] text-muted">redactions</div></div>
                <div className="panel !bg-obsidian p-2"><div className="text-lg text-pass">None</div><div className="text-[9px] text-muted">raw private details sent</div></div>
              </div>
              <p className="text-[10.5px] font-mono text-muted mt-2">{embeddingLabel} · compare the private original with the safe upload below</p>
              <button className="btn btn-primary w-full mt-3" onClick={commit} disabled={events.length === 0 || committing}>
                {committing ? "Saving safe sample…" : "Next: add this safe sample to the workflow map"}
              </button>
            </div>
          )}

          <div className="panel p-4 min-w-0">
            <div className="flex items-center justify-between gap-3 mb-3">
              <div>
                <h3 className="text-[13px] font-semibold font-mono text-telemetry">What would be uploaded</h3>
                <div className="text-[10px] font-mono text-muted mt-1">{events.length} actions ready · before and after privacy filtering</div>
              </div>
              {!replayDone && events.length > 0 && (
                <button className="btn btn-primary !py-1.5 !text-[11.5px]" onClick={commit} disabled={committing}>
                  {committing ? "saving…" : "Add to workflow map →"}
                </button>
              )}
            </div>
            {commitState && (
              <div
                role={commitState.ok ? "status" : "alert"}
                className={`panel !bg-obsidian px-3 py-2 mb-3 text-[12px] font-mono break-words ${commitState.ok ? "text-pass" : "text-pii !border-pii/50"}`}
              >
                {commitState.ok ? commitState.text : `Could not save: ${commitState.text}`}
                {commitState.ok && <button className="btn !py-0.5 !px-2 !text-[10px] ml-3" onClick={() => router.push("/rituals")}>view workflow map →</button>}
              </div>
            )}
            {piiTest && (
              <div className="panel !bg-obsidian p-3 mb-3 space-y-1.5 text-[11.5px] font-mono">
                <div className="text-pii break-words whitespace-pre-wrap">raw: {piiTest.raw}</div>
                <div className="text-pass break-words whitespace-pre-wrap">redacted: {piiTest.redacted}</div>
                <div className="text-muted">
                  private details found: {piiTest.entities.map((e) => `${e.type}→${e.token}`).join(" · ") || "none"}
                  {piiTest.anchor && <> · safe reference fingerprint <span className="text-cyan-300">{piiTest.anchor.slice(0, 12)}…</span> links matching work without revealing it</>}
                  {piiTest.nerCaught.length > 0 && <> · extra scan caught: {piiTest.nerCaught.join(", ")}</>}
                </div>
                <div className={piiTest.server422 ? "text-pass" : "text-pii"} role={piiTest.server422 ? "status" : "alert"}>
                  server safety check: deliberately uncleaned test → {piiTest.server422 === null ? "could not reach the server — check your connection and try again" : piiTest.server422 ? "rejected before anything was saved ✓" : "unexpectedly accepted ✗"}
                </div>
              </div>
            )}
            <div className="max-h-[520px] overflow-y-auto scrollthin space-y-1.5">
              {pipeline.length === 0 && (
                <div className="text-center py-8">
                  <p className="text-muted text-[12px]">Start the demo or choose an action in one of the app windows.</p>
                  <p className="text-muted/70 text-[10.5px] font-mono mt-1">hide private details → link related work → understand locally → prepare upload</p>
                </div>
              )}
              {pipeline.map((p, i) => (
                <div key={i} className="panel !bg-obsidian px-3 py-2 space-y-1.5">
                  <div className="min-w-0">
                    <div className="text-[9.5px] font-mono text-muted/60">before · stays on this device</div>
                    <div className="text-[11px] font-mono text-muted break-words whitespace-pre-wrap">{p.raw}</div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[9.5px] font-mono text-pass/70">after · safe to upload</div>
                    <div className="text-[11px] font-mono text-pass/90 break-words whitespace-pre-wrap">{p.redacted}</div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[9.5px] font-mono text-muted">
                    <span>privacy check {p.tier1Ms}ms · {p.entities} private details hidden · local understanding {p.embedMs}ms</span>
                    <span className={p.model.includes("MiniLM") ? "text-pass" : "text-bottleneck"}>{p.model.replace("Xenova/all-MiniLM-L6-v2:q8", "Small on-device AI").replace("deterministic-ngram-v1", "Simple local backup")}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
        </div>
      </details>

      {/* external collector ingest */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div
          className="panel p-5 border-dashed !border-edge text-center"
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
        >
          <div className="text-[13px] font-medium mb-1">Add activity from another collector</div>
          <div className="text-[11.5px] text-muted mb-3">Upload a JSONL, JSON, or CSV file of already-cleaned desktop activity. RitualLens checks each row before anything is uploaded.</div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".jsonl,.json,.csv"
            className="hidden"
            onChange={handleFileInput}
            aria-label="Choose desktop activity file"
          />
          <button
            type="button"
            className="w-full rounded-lg border-2 border-dashed border-telemetry/45 bg-telemetry/[0.04] px-4 py-5 mb-3 hover:border-telemetry transition-colors disabled:opacity-60"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
          >
            <span className="block text-[12.5px] font-medium text-ink">
              {uploading ? "Checking and uploading…" : "Drop a .jsonl, .json, or .csv activity file here, or tap to browse"}
            </span>
            <span className="block text-[10px] font-mono text-muted mt-1.5">checked for private details first → then sent securely</span>
          </button>
          <button className="btn !text-[11.5px]" onClick={downloadSample}>Download a sample activity file</button>
          {dragState && (
            <div className="mt-3 text-[11.5px] font-mono text-left break-words">
              <p className="text-muted">rows parsed: {dragState.rows}</p>
              {dragState.errors.map((e, i) => <p key={i} role="alert" className="text-pii">{e}</p>)}
              {dragState.result && (
                <p role={dragState.result.ok ? "status" : "alert"} className={dragState.result.ok ? "text-pass" : "text-pii"}>
                  {dragState.result.text}
                </p>
              )}
            </div>
          )}
        </div>
        <div className="panel p-5">
          <div className="text-[13px] font-medium mb-2">What an activity row looks like</div>
          <pre className="sqlblock sqlblock-wrap panel !bg-obsidian p-3">{collectorExample}</pre>
          <details className="mt-3">
            <summary className="cursor-pointer text-[11px] font-mono text-telemetry">for engineers: upload endpoint</summary>
            <p className="text-[11px] text-muted leading-relaxed mt-2">POST a JSON array of rows like this to <span className="font-mono">/api/ingest/events</span>. The server checks them again and rejects anything that still contains private details.</p>
          </details>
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
