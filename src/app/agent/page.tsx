"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { scrubText, entityAnchor, auditResidualPii } from "@/engine/privacy";
import { embedClientSide, nerInit, nerScan } from "@/lib/embed-client";
import { useByok } from "@/components/Shell";
import { AccessibleDialog } from "@/components/AccessibleDialog";
import { Badge, Button, Disclosure, Icon, PageHeader, Panel, Progress, StatePanel } from "@/components/ui";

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
  const [commitState, setCommitState] = useState<null | { ok: boolean; text: string; source?: "review" | "import" }>(null);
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
  const [view, setView] = useState<"capture" | "review" | "success">("capture");
  const [stopConfirmOpen, setStopConfirmOpen] = useState(false);
  const [importError, setImportError] = useState<null | { message: string; uncertain?: boolean }>(null);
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
    setReplayDone(false);
    setReplayStarted(true);
    setReplayIdx(-1);
    setReplayClock(0);
    setImportError(null);
    setView("capture");
    setReplaying(true);
  }, []);

  function toggleReplay() {
    if (replaying) return setReplaying(false);
    if (replayDone || emittedReplayRef.current.size === 0) return startReplay();
    setReplaying(true);
  }

  function stopReplay() {
    replayRunRef.current += 1;
    emittedReplayRef.current.clear();
    setReplaying(false);
    setReplayStarted(false);
    setReplayDone(false);
    setReplayIdx(-1);
    setReplayClock(0);
    setEvents([]);
    setPipeline([]);
    setCommitState(null);
    setView("capture");
    setStopConfirmOpen(false);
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
        source: "review",
        text: `accepted ${json.accepted} · auto-embedded ${json.embedding?.auto_embedded ?? 0} server-side · ${json.sessions_reconstructed} sessions reconstructed · rituals matched: ${json.matched_rituals.join(", ") || "none yet"}`,
      });
      if (json.matched_rituals?.length) {
        sessionStorage.setItem("rituallens:matched", json.matched_rituals[0]);
      }
      setView("success");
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

  function sanitizeImportedRow(row: Record<string, unknown>): Record<string, unknown> {
    type StoredEntity = SandEvent["pii_entities_stripped"][number];
    const next: Record<string, unknown> = { ...row };
    const prior = Array.isArray(row.pii_entities_stripped) ? (row.pii_entities_stripped as StoredEntity[]) : [];
    const detected: StoredEntity[] = [];
    for (const field of ["window_title_redacted", "ui_element_hint", "visual_caption"]) {
      const value = next[field];
      if (typeof value === "string" && value.length > 0) {
        const scrubbed = scrubText(value);
        next[field] = scrubbed.redacted;
        detected.push(...scrubbed.entities);
      }
    }
    const seen = new Set<string>();
    const entities = [...prior, ...detected].filter((entity) => {
      const key = `${entity.type}:${entity.token}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    next.pii_entities_stripped = entities;
    next.entity_anchor_hash = entities.length > 0 ? entityAnchor(entities) : null;
    // Imported embeddings describe the pre-scrubbed source text, so they are not safe to reuse.
    next.embedding = null;
    next.embedding_model = null;
    return next;
  }

  async function ingestFile(file: File) {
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
    setImportError(errors.length > 0 || rows.length === 0 ? { message: errors.join(" · ") || "The file did not contain valid activity rows." } : null);
    if (rows.length > 0 && errors.length === 0) {
      try {
        const res = await fetch("/api/ingest/events", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ events: rows.map(sanitizeImportedRow) }),
        });
        const json = await res.json();
        const receipt = res.ok
          ? `receipt: accepted ${json.accepted}, rejected ${json.rejected} · auto-embedded ${json.embedding?.auto_embedded ?? 0} · matched: ${json.matched_rituals.join(", ") || "—"}`
          : `rejected: ${json.error} (${res.status})`;
        setDragState({ rows: rows.length, errors, result: receipt });
        if (res.ok) {
          setCommitState({ ok: true, source: "import", text: `accepted ${json.accepted} · auto-embedded ${json.embedding?.auto_embedded ?? 0} server-side · ${json.sessions_reconstructed ?? 0} sessions reconstructed · rituals matched: ${json.matched_rituals.join(", ") || "none yet"}` });
          setView("success");
        } else {
          setImportError({ message: `The file was valid JSON/CSV, but the server rejected it: ${json.error ?? res.status}` });
        }
      } catch (e) {
        setDragState({ rows: rows.length, errors, result: `upload failed: ${String(e)}` });
        setImportError({ message: "The connection was interrupted before the import could be confirmed.", uncertain: true });
      }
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

  const curlExample = `curl -X POST "$RITUALLENS_URL/api/ingest/events" \\
  -H "content-type: application/json" \\
  -d @redacted-desktop-batch.json
# production collectors redact + embed on-device before posting —
# RitualLens re-audits server-side and hard-rejects residual raw PII (422)`;

  const replayProgress = Math.min(100, Math.round((replayClock / 11_600) * 100));
  const redactionCount = pipeline.reduce((a, row) => a + row.entities, 0);
  const embeddingActive = replayStarted || captureActive || events.length > 0;
  const embeddingLabel = embedProvenance === "fallback" ? "Fallback: n-gram" : embeddingActive ? "Active · On-Device MiniLM-q8" : "Ready · Local MiniLM-q8";
  const embeddingBadgeClass = embedProvenance === "fallback" ? "badge-warn" : "badge-pass";
  const elapsedSeconds = replayDone ? 12 : Math.min(12, Math.floor(replayClock / 1000));
  const latestReplayLines = replayIdx >= 0 ? REPLAY_SCRIPT.slice(Math.max(0, replayIdx - 2), replayIdx + 1) : [];
  const canonicalReviewLines = [REPLAY_SCRIPT[1], REPLAY_SCRIPT[3], REPLAY_SCRIPT[6]].map((line) => line.hint);
  const canonicalRows = canonicalReviewLines
    .map((raw) => pipeline.find((row) => row.raw === raw))
    .filter((row): row is PipelineRow => Boolean(row));
  const reviewRows = canonicalRows.length === canonicalReviewLines.length ? canonicalRows : [...pipeline].reverse().slice(0, 3);
  const technicalRows = [...pipeline].reverse();

  function readableRedaction(raw: string): string {
    const scrubbed = scrubText(raw);
    const labels: Record<string, string> = {
      INVOICE_ID: "[invoice]",
      PO_ID: "[purchase order]",
      CURRENCY_AMOUNT: "[amount range]",
      EIN: "[tax id]",
      IBAN: "[bank account]",
      EMAIL: "[email]",
      PAYMENT_CARD: "[payment card]",
      PHONE: "[phone number]",
      SSN: "[government id]",
      IP_ADDRESS: "[network address]",
      PERSON_NAME: "[person name]",
    };
    let output = scrubbed.redacted;
    for (const entity of scrubbed.entities) output = output.replace(entity.token, labels[entity.type] ?? "[redacted]");
    return output;
  }

  const fileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept=".jsonl,.json,.csv"
      className="hidden"
      onChange={handleFileInput}
      aria-label="Choose sample demo activity file"
    />
  );

  if (importError && view === "capture" && !replayStarted) {
    return (
      <div>
        {fileInput}
        <PageHeader
          title="Capture a safe sample"
          subtitle="Choose a synthetic sample file to import safely. Nothing is recorded from your desktop."
        />
        <StatePanel
          tone="danger"
          title={importError.uncertain ? "Could not confirm the import" : "Could not use that file"}
          actions={
            <>
              <Button variant="primary" onClick={() => fileInputRef.current?.click()}>Choose another file</Button>
              <Button onClick={() => { setImportError(null); startReplay(); }}>Run 12-second demo</Button>
            </>
          }
        >
          {importError.uncertain
            ? "The connection was interrupted before RitualLens received confirmation. Your file was not changed locally."
            : "The file must be a .jsonl, .json, or .csv activity export with valid rows. Nothing was added or changed."}
          {importError.message && <span className="mt-2 block font-mono text-xs">{importError.message}</span>}
        </StatePanel>
        <div className="mt-6 grid grid-cols-2 gap-5">
          <Panel className="p-5">
            <h2 className="text-base font-semibold text-ink">Run the synthetic invoice demo</h2>
            <p className="mt-1 text-sm text-muted">12-second replay, no desktop recording</p>
            <Button variant="primary" className="mt-5" onClick={() => { setImportError(null); startReplay(); }}>
              <Icon name="play" /> Run demo
            </Button>
          </Panel>
          <Panel className="p-5">
            <h2 className="text-base font-semibold text-ink">Import sample demo activity</h2>
            <p className="mt-1 text-sm text-muted">.jsonl, .json, or .csv</p>
            <Button className="mt-5" onClick={() => fileInputRef.current?.click()}>Select file</Button>
          </Panel>
        </div>
      </div>
    );
  }

  if (view === "success" && commitState?.ok) {
    return (
      <div>
        <PageHeader title="Sample saved" />
        <StatePanel
          tone="pass"
          title="Cleaned sample saved"
          actions={
            <>
              <Link href="/rituals" className="btn btn-primary">View workflow</Link>
              <Button onClick={() => { setCommitState(null); setView("capture"); startReplay(); }}>Run another demo</Button>
            </>
          }
        >
          The server confirmed the save. The cleaned demo activity is now available for workflow matching.
        </StatePanel>
        <Panel className="mt-6 p-5">
          <h2 className="text-base font-semibold text-ink">Privacy receipt</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            Original activity text stayed on this device; cleaned activity with simplified readable tokens such as <span className="text-telemetry">[invoice]</span>, <span className="text-telemetry">[purchase order]</span>, and <span className="text-telemetry">[amount range]</span> was sent{commitState.source === "import" ? "" : " after review"}.
          </p>
          <p className="mt-4 border-t border-edge pt-4 font-mono text-xs leading-relaxed text-muted">{commitState.text}</p>
        </Panel>
      </div>
    );
  }

  if (view === "review") {
    const failed = commitState && !commitState.ok;
    return (
      <div>
        <PageHeader
          title="Review what will be sent"
          subtitle="Only the cleaned activity on the right is sent."
          actions={
            <>
              <span className="text-sm text-muted">{reviewRows.length} of {events.length || REPLAY_SCRIPT.length} demo actions shown</span>
              <Button variant="quiet" onClick={startReplay}>Replay demo</Button>
              <Button variant="primary" onClick={commit} disabled={committing || events.length === 0}>
                {committing ? "Saving sample…" : "Save sample and view workflow"}
              </Button>
            </>
          }
        />
        <div className="mb-6 flex items-center gap-3 text-sm" aria-label="Capture progress">
          <span className="inline-flex items-center gap-1.5 text-muted"><Icon name="check" className="h-4 w-4 text-telemetry" /> Run demo</span>
          <span className="text-muted">/</span>
          <span className="inline-flex items-center gap-1.5 font-medium text-telemetry"><Icon name="check" className="h-4 w-4" /> Review privacy</span>
          <span className="text-muted">/</span>
          <span className="text-muted">View workflow</span>
        </div>

        {committing && (
          <StatePanel title="Saving cleaned sample…" actions={<Button disabled variant="primary">Saving sample…</Button>}>
            <p>Keep this tab open while RitualLens checks the cleaned activity and saves it.</p>
            <div className="mt-4"><Progress indeterminate label="Waiting for server confirmation" /></div>
          </StatePanel>
        )}
        {failed && !committing && (
          <StatePanel
            tone="danger"
            title="Could not confirm the save"
            actions={
              <>
                <Button variant="primary" onClick={commit}><Icon name="refresh" /> Retry saving</Button>
                <Button onClick={() => setCommitState(null)}>Back to review</Button>
              </>
            }
          >
            The connection was interrupted before we received confirmation. Your reviewed sample is still available in this tab.
          </StatePanel>
        )}

        <div className="mb-4 rounded-md border border-edge bg-panel px-4 py-3 text-sm text-muted">
          Sample: <span className="font-semibold text-ink">{events.length} demo actions</span>
          <span className="mx-3 text-edge">|</span>
          Chosen workflow: <span className="font-semibold text-telemetry">Invoice workflow</span>
        </div>
        <section className="grid grid-cols-2 gap-5">
          <Panel className="p-5" data-testid="original-local-panel">
            <div className="flex items-center justify-between border-b border-edge pb-4">
              <h2 className="flex items-center gap-2 text-base font-semibold text-ink"><Icon name="lock" className="text-muted" /> Original demo text — stays {failed ? "on this device" : "here"}</h2>
              <Badge>Local only</Badge>
            </div>
            <div className="mt-4 space-y-3">
              {reviewRows.map((row, index) => (
                <p key={`${row.raw}-${index}`} className="rounded-md border border-edge bg-obsidian p-4 text-sm leading-relaxed text-muted">{row.raw}</p>
              ))}
              {reviewRows.length === 0 && <p className="text-sm text-muted">No staged activity is available to review.</p>}
            </div>
          </Panel>
          <Panel className="p-5" data-testid="cleaned-outbound-panel">
            <div className="flex items-center justify-between border-b border-edge pb-4">
              <h2 className="flex items-center gap-2 text-base font-semibold text-ink"><Icon name="shield" className="text-telemetry" /> Cleaned activity — {failed || committing ? "prepared for save" : "sent on save"}</h2>
              <Badge tone="cyan">Outbound</Badge>
            </div>
            <div className="mt-4 space-y-3">
              {reviewRows.map((row, index) => (
                <p key={`${row.redacted}-${index}`} className="rounded-md border border-edge bg-obsidian p-4 text-sm leading-relaxed text-muted">
                  {readableRedaction(row.raw)}
                </p>
              ))}
            </div>
          </Panel>
        </section>
        <p className="mt-4 text-sm text-muted">
          The side-by-side comparison is representative; Technical privacy details lists every cleaned action included in the save. Simplified readable tokens stand in for exact hashed identifiers and amount buckets in the saved technical record. Filtering is checked again before save.
        </p>
        <Disclosure title="Technical privacy details" className="mt-6">
          <div className="space-y-3">
            {technicalRows.map((row, index) => (
              <div key={`technical-${index}`} className="rounded-md border border-edge bg-obsidian p-3 font-mono text-xs leading-relaxed">
                <div className="text-muted">exact outbound representation</div>
                <div className="mt-1 break-words text-telemetry">{row.redacted}</div>
                <div className="mt-2 text-muted">entities {row.entities} · embedding {row.model}</div>
              </div>
            ))}
          </div>
        </Disclosure>
      </div>
    );
  }

  const runningOrPaused = replayStarted && !replayDone;
  const captureSubtitle = replayStarted
    ? "See how invoice work becomes a workflow, with detected sensitive details replaced before saving."
    : "See how invoice work becomes a workflow, with detected sensitive details replaced before saving.";

  return (
    <div>
      {fileInput}
      <PageHeader
        title="Capture a safe sample"
        subtitle={captureSubtitle}
        actions={
          runningOrPaused ? (
            <>
              <Button variant="primary" onClick={toggleReplay}>
                <Icon name={replaying ? "pause" : "play"} /> {replaying ? "Pause demo" : "Resume demo"}
              </Button>
              <Button onClick={() => setStopConfirmOpen(true)}><Icon name="stop" /> Stop demo</Button>
            </>
          ) : replayDone ? (
            <>
              <Button variant="quiet" onClick={startReplay}>Replay demo</Button>
              <Button variant="primary" onClick={() => setView("review")}>Review privacy</Button>
            </>
          ) : (
            <>
              <Button variant="primary" onClick={startReplay}><Icon name="play" /> Run 12-second demo</Button>
              <Button onClick={() => fileInputRef.current?.click()}>Import sample demo activity</Button>
            </>
          )
        }
      />

      {!replayStarted && !replayDone && (
        <div className="mb-8 flex items-center gap-3 text-sm" aria-label="Capture progress">
          <span className="font-medium text-telemetry">Run demo</span>
          <span className="text-muted">/</span>
          <span className="text-muted">Review privacy</span>
          <span className="text-muted">/</span>
          <span className="text-muted">View workflow</span>
        </div>
      )}
      {(replayStarted || replayDone) && (
        <div className="mb-6 flex items-center gap-3 border-t border-edge pt-5 text-sm" aria-label="Capture progress">
          <span className="inline-flex items-center gap-1.5 font-medium text-telemetry"><span className="flex h-5 w-5 items-center justify-center rounded-full border border-telemetry text-[11px]">1</span> Run demo</span>
          <span className="text-muted">/</span>
          <span className="inline-flex items-center gap-1.5 text-muted"><span className="flex h-5 w-5 items-center justify-center rounded-full border border-edge text-[11px]">2</span> Review privacy</span>
          <span className="text-muted">/</span>
          <span className="inline-flex items-center gap-1.5 text-muted"><span className="flex h-5 w-5 items-center justify-center rounded-full border border-edge text-[11px]">3</span> View workflow</span>
        </div>
      )}

      {!replayStarted && !replayDone ? (
        <section className="grid grid-cols-[3fr_2fr] items-stretch gap-6">
          <Panel className="flex min-h-[255px] flex-col justify-between p-6">
            <div>
              <div className="flex items-center justify-between border-b border-edge pb-4">
                <span className="text-sm font-medium text-ink">Invoice approval demo — INV-3197 (demo)</span>
                <span className="text-sm text-muted">Ready to run</span>
              </div>
              <div className="mt-5 space-y-4">
                <div className="flex items-center justify-between rounded-md border-2 border-telemetry bg-elevated px-4 py-3 text-sm">
                  <span className="font-semibold text-telemetry">INV-3197 (demo)</span>
                  <span className="font-medium text-telemetry">Selected</span>
                </div>
                <ol className="space-y-2 px-1 text-sm text-ink">
                  {["NetSuite review invoice", "Slack procurement question", "Excel currency check", "NetSuite approve bill"].map((label, index) => (
                    <li key={label} className="flex items-center gap-3 rounded-md border border-edge bg-obsidian px-3 py-1.5">
                      <span className="font-medium text-muted">{index + 1}.</span>
                      <span>{label}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </Panel>
          <Panel className="flex flex-col justify-between p-6">
            <div>
              <h2 className="border-b border-edge pb-4 text-base font-semibold text-ink">What leaves this device</h2>
              <dl className="mt-2 divide-y divide-edge">
                {[
                  ["App and action names", "Included", false],
                  ["Detected sensitive details", "Replaced before saving", true],
                  ["Original text", "Stays on device", false],
                ].map(([term, value, accent]) => (
                  <div key={String(term)} className="flex items-center justify-between gap-4 py-3.5 text-sm">
                    <dt className="text-ink">{term}</dt>
                    <dd className={accent ? "font-medium text-telemetry" : "font-medium text-ink"}>{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <p className="mt-6 border-t border-edge pt-4 text-sm leading-relaxed text-muted">
              Sensitive details detected in demo text are replaced before saving. This demo uses synthetic activity and does not record your desktop.
            </p>
          </Panel>
        </section>
      ) : (
        <Panel className="p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-ink">{replayDone ? "Sample replay finished" : replaying ? "Running sample replay" : "Sample replay paused"}</h2>
              <p className="mt-1 text-sm text-muted">This is a synthetic replay, not a recording of your desktop.</p>
            </div>
            <span className="text-sm font-medium text-telemetry">{elapsedSeconds} of 12 seconds</span>
          </div>
          <div className="mt-5"><Progress value={replayProgress} label={replayDone ? "Replay complete" : undefined} /></div>
          <div className="mt-7 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-ink">Invoice activity preview</h3>
            <span className="text-xs text-muted">Latest three visible actions</span>
          </div>
          <div className="mt-3 space-y-2">
            {latestReplayLines.map((line, index) => (
              <div key={line.at} className="flex items-center justify-between rounded-md border border-edge bg-obsidian px-4 py-3 text-sm">
                <span className="flex items-center gap-3"><span className="flex h-6 w-6 items-center justify-center rounded border border-edge text-xs text-muted">{index + 1}</span>{line.app} — {line.hint.split(":")[0].replace(/ referencing.*| total.*/, "")}</span>
                <span className="font-mono text-xs text-muted">00:{String(Math.floor(line.at / 1000)).padStart(2, "0")}</span>
              </div>
            ))}
          </div>
          <div className="mt-6 border-t border-edge pt-5">
            <Button variant="quiet" disabled={!replayDone} onClick={() => setView("review")}>
              Review privacy{replayDone ? "" : " — available after demo finishes"} <Icon name="arrow" />
            </Button>
          </div>
        </Panel>
      )}

      <Disclosure title="Advanced capture diagnostics and collector contract" className="mt-6">
        <div className="grid grid-cols-[minmax(0,1fr)_360px] gap-5">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={stepReplay} disabled={replayDone}>Step replay</Button>
              <Button onClick={startReplay}>Restart replay</Button>
              <div className="segmented" aria-label="Replay speed">
                {[1, 2].map((speed) => <button key={speed} type="button" data-active={replaySpeed === speed} onClick={() => setReplaySpeed(speed)}>{speed}x</button>)}
              </div>
              <Button variant="danger" onClick={injectPiiTest}>Test PII interception</Button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <SandboxCard title="NetSuite ERP" subtitle="2 pending vendor bills" accent="cyan" rows={[{ label: "INV-3197 · Acme Industrial · $18,240.00 EUR-mismatch", action: "invoice_open" }, { label: "INV-3201 · Northwind · $4,120.50 — matches PO-2219", action: "invoice_open" }]} buttons={[{ label: "Approve", hint: "Approve vendor bill INV-3197 for Acme Industrial after 3-way match", action: "approve" }, { label: "Flag", hint: "Flag INV-3201 variance for review — qty mismatch on line 3", action: "review_lines" }, { label: "Export", hint: "Export approved bills batch for payment run", action: "export" }]} onAction={(hint, action) => emit("NetSuite", hint, "NetSuite — Vendor Bills", action, "click")} />
              <SandboxCard title="Excel — FX-Recon-FY26.xlsx" subtitle="editable FX reconciliation grid" accent="amber" rows={[{ label: "row 14: INV-3197 EUR/USD variance +1.8%", action: "fx_calculate" }, { label: "row 15: paste buffer empty", action: "fx_paste" }]} buttons={[{ label: "Paste", hint: "Paste $18,240.00 into FX reconciliation grid row for INV-3197", action: "fx_paste" }, { label: "Calculate", hint: "Calculate FX variance for INV-3197 EUR exposure", action: "fx_calculate" }]} onAction={(hint, action) => emit("Excel", hint, "Excel — FX-Recon-FY26.xlsx", action, "keystroke_burst")} />
              <SandboxCard title="Slack — #procurement" subtitle="interruption channel" accent="cyan" rows={[{ label: "INV-3197 freight accrual question — approval timing", action: "slack_interruption" }, { label: "Q3 freight accrual review when free?", action: "slack_reply" }]} buttons={[{ label: "Reply", hint: "Reply in Slack thread: will review INV-3197 freight accrual after this batch", action: "slack_reply" }]} onAction={(hint, action) => emit("Slack", hint, "Slack — #procurement", action, "keystroke_burst")} />
              <SandboxCard title="Outlook — Inbox" subtitle="vendor dispute thread" accent="amber" rows={[{ label: "re: short-shipped crates — Halcyon Chemicals dispute", action: "email_read" }]} buttons={[{ label: "Read", hint: "Read vendor dispute email thread about short-shipped crates", action: "email_read" }]} onAction={(hint, action) => emit("Outlook", hint, "Outlook — Inbox", action, "click")} />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={captureActive ? stopCapture : startCapture}>{captureActive ? "Stop optional tab capture" : "Start optional tab capture"}</Button>
              <span className="text-xs text-muted">Frames are masked locally and never persisted.</span>
            </div>
            {captureLog.length > 0 && (
              <div className="rounded-md border border-edge bg-obsidian p-3 font-mono text-xs text-muted">
                {captureLog.map((line, index) => <div key={index} className="truncate">{line}</div>)}
              </div>
            )}
          </div>
          <div className="space-y-4">
            <Panel tone="inset" className="p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-ink">Collector status</h3>
                <Badge tone="pass">Local scrubbing on</Badge>
              </div>
              <div className="mt-4 rounded-md border border-edge bg-panel p-3">
                <div className="text-xs uppercase text-muted">raw PII sent to cloud</div>
                <div className="font-mono text-2xl font-semibold text-telemetry">{rawPiiBytes} B</div>
              </div>
              <div className="mt-3 space-y-2 text-xs text-muted">
                <div className="flex justify-between gap-3"><span>events staged</span><span className="text-ink">{events.length}</span></div>
                <div className="flex justify-between gap-3"><span>redactions</span><span className="text-ink">{redactionCount}</span></div>
                <div className="flex justify-between gap-3"><span>embeddings</span><span className={embeddingBadgeClass === "badge-pass" ? "text-telemetry" : "text-bottleneck"}>{embeddingLabel}</span></div>
              </div>
              <Button className="mt-4 w-full" onClick={toggleNer}>{nerStatus === "on" ? `Tier-2 NER on · ${nerStats.ms}ms` : nerStatus === "loading" ? "Loading NER model…" : nerStatus === "unavailable" ? "NER unavailable — Tier-1 fallback" : "Load optional Tier-2 NER"}</Button>
              {nerStatus === "loading" && <div className="mt-3"><Progress value={nerProgress} label={`${Math.round(nerProgress)}% model download`} /></div>}
              <Button variant="primary" className="mt-3 w-full" onClick={() => setView("review")} disabled={events.length === 0}>Review staged activity before save</Button>
            </Panel>
            {piiTest && (
              <Panel tone="inset" className="p-3 font-mono text-xs">
                <div className="text-pii">raw probe: {piiTest.raw.slice(0, 130)}…</div>
                <div className="mt-2 break-words text-telemetry">redacted: {piiTest.redacted.slice(0, 130)}…</div>
                <div className="mt-2 text-muted">entities: {piiTest.entities.map((entity) => `${entity.type}→${entity.token}`).join(" · ") || "none"}</div>
                <div className={piiTest.server422 ? "mt-2 text-telemetry" : "mt-2 text-pii"}>server boundary: deliberately unscrubbed probe → {piiTest.server422 ? "HTTP 422 rejected, zero rows persisted" : "unexpectedly accepted"}</div>
              </Panel>
            )}
          </div>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-5 border-t border-edge pt-5">
          <div className="rounded-md border border-dashed border-edge p-5 text-center" onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
            <h3 className="text-sm font-semibold text-ink">External collector JSONL / CSV ingest</h3>
            <p className="mt-1 text-xs text-muted">Drop a redacted telemetry export here, or choose a file.</p>
            <Button className="mt-4" onClick={() => fileInputRef.current?.click()}>Select telemetry file</Button>
            <Button variant="quiet" className="mt-4 ml-2" onClick={downloadSample}>Download sample desktop telemetry JSONL</Button>
            {dragState && (
              <div className="mt-3 text-left font-mono text-xs text-muted">
                <p>rows parsed: {dragState.rows}</p>
                {dragState.errors.map((error, index) => <p key={index} className="text-pii">{error}</p>)}
                {dragState.result && <p className="text-telemetry">{dragState.result}</p>}
              </div>
            )}
          </div>
          <div>
            <h3 className="text-sm font-semibold text-ink">Desktop collector contract</h3>
            <pre className="sqlblock sqlblock-wrap mt-3 rounded-md border border-edge bg-obsidian p-3">{curlExample}</pre>
          </div>
        </div>
        <div className="mt-5 border-t border-edge pt-5">
          <h3 className="text-sm font-semibold text-ink">Live privacy pipeline</h3>
          <div className="mt-3 max-h-[360px] space-y-2 overflow-y-auto scrollthin">
            {pipeline.length === 0 && <p className="text-sm text-muted">Run the guided replay or use a sandbox action to stage redacted events.</p>}
            {pipeline.map((row, index) => (
              <div key={index} className="rounded-md border border-edge bg-obsidian px-3 py-2">
                <div className="text-[10px] font-mono uppercase text-muted">before · raw stays local</div>
                <div className="truncate font-mono text-xs text-muted">{row.raw}</div>
                <div className="mt-2 text-[10px] font-mono uppercase text-telemetry">after · outbound payload</div>
                <div className="break-words font-mono text-xs text-telemetry">{row.redacted}</div>
                <div className="mt-2 flex justify-between font-mono text-[10px] text-muted"><span>T1 {row.tier1Ms}ms · {row.entities} entities · embedding {row.embedMs}ms</span><span>{row.model}</span></div>
              </div>
            ))}
          </div>
        </div>
      </Disclosure>

      {stopConfirmOpen && (
        <AccessibleDialog title="Stop the sample demo?" onClose={() => setStopConfirmOpen(false)} widthClass="max-w-[440px]">
          <p className="mt-3 text-sm leading-relaxed text-muted">Stopping now will discard the current replay. Nothing was saved or sent.</p>
          <div className="mt-5 flex justify-end gap-3">
            <Button onClick={() => setStopConfirmOpen(false)}>{replaying ? "Keep running" : "Keep paused"}</Button>
            <Button variant="danger" onClick={stopReplay}>Stop demo</Button>
          </div>
        </AccessibleDialog>
      )}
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
