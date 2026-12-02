// Ritual clustering + live Directly-Follows Graph construction.
// React Flow is only the renderer — all graph math lives here.
import type { DfgPayload, DfgNode, DfgEdge, DfgNodeEvidence } from "./types";

export interface SessionEvent {
  id: string;
  ts: string;
  canonical_action: string;
  app_name: string;
  ui_element_hint: string;
  idle_ms: number;
  app_bundle_id?: string;
  ax_role?: string;
  window_title_redacted?: string;
}

export interface SessionWithEvents {
  session_key: string;
  events: SessionEvent[]; // ordered by ts
}

const ACTION_LABELS: Record<string, string> = {
  queue_open: "Open invoice approval queue",
  invoice_open: "Open vendor bill",
  review_lines: "Check invoice against order and receipt",
  copy_total: "Copy invoice total",
  fx_paste: "Paste into currency conversion sheet",
  fx_calculate: "Calculate currency difference",
  fx_copyback: "Copy adjusted amount back",
  approve: "Approve bill",
  onboarding_started: "Start vendor onboarding",
  kyc_entry: "Re-enter identity and bank details",
  sanctions_review: "Check vendor against restricted-party lists",
  bankdetail_verify: "Verify bank details",
  docusign_send: "Send contract for signature",
  complete: "Activate vendor",
  dispute_created: "Open chargeback dispute",
  evidence_gather: "Gather chargeback evidence",
  escalation_log: "Log support escalation",
  escalation_pingpong: "Brief the next support tier",
  submit: "Submit evidence",
  slack_interruption: "Slack interruption",
  slack_reply: "Slack reply",
  email_read: "Read vendor email",
  export: "Export payment batch",
  close: "Close task",
  unknown: "Unclassified step",
};

export function actionLabel(action: string): string {
  const known = ACTION_LABELS[action];
  if (known) return known;
  const words = action.replace(/_/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Unclassified step";
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// Canonicalize event steps: collapse repeated consecutive same-action events.
export function canonicalTrace(events: SessionEvent[]): string[] {
  const out: string[] = [];
  for (const e of events) {
    const a = e.canonical_action || "unknown";
    if (out.length === 0 || out[out.length - 1] !== a) out.push(a);
  }
  return out;
}

export interface DfgOptions {
  goldenPath?: string[]; // canonical golden sequence; edges on it are golden
}

export function buildDfg(sessions: SessionWithEvents[], opts?: DfgOptions): DfgPayload {
  const nodeFreq = new Map<string, { count: number; dwells: number[]; apps: Set<string> }>();
  const evidenceByAction = new Map<string, DfgNodeEvidence[]>();
  const edgeCounts = new Map<string, { count: number; total: number }>();
  const edgeTransitionMs = new Map<string, number[]>();
  const outTotals = new Map<string, number>();

  for (const s of sessions) {
    const trace = canonicalTrace(s.events);
    for (const e of s.events) {
      if (!e.canonical_action) continue;
      const evidence = evidenceByAction.get(e.canonical_action) ?? [];
      if (evidence.length < 4) {
        evidence.push({
          event_id: e.id,
          ts: e.ts,
          app_name: e.app_name,
          app_bundle_id: e.app_bundle_id ?? "",
          ax_role: e.ax_role ?? "",
          ui_element_hint: e.ui_element_hint,
          window_title_redacted: e.window_title_redacted ?? "",
          step_trace: [...trace],
        });
        evidenceByAction.set(e.canonical_action, evidence);
      }
    }
    // dwell: time from this event to the next within the session
    const dwellByAction = new Map<string, number[]>();
    for (let i = 0; i < s.events.length; i++) {
      const cur = s.events[i];
      const next = s.events[i + 1];
      if (next) {
        const dwell = new Date(next.ts).getTime() - new Date(cur.ts).getTime();
        const arr = dwellByAction.get(cur.canonical_action) ?? [];
        arr.push(dwell);
        dwellByAction.set(cur.canonical_action, arr);
      }
    }
    for (const a of new Set(trace)) {
      const entry = nodeFreq.get(a) ?? { count: 0, dwells: [], apps: new Set<string>() };
      entry.count++;
      const dwells = dwellByAction.get(a) ?? [];
      entry.dwells.push(...dwells);
      for (const e of s.events) if (e.canonical_action === a) entry.apps.add(e.app_name);
      nodeFreq.set(a, entry);
    }
    for (let i = 1; i < trace.length; i++) {
      const key = `${trace[i - 1]}->${trace[i]}`;
      const entry = edgeCounts.get(key) ?? { count: 0, total: 0 };
      entry.count++;
      edgeCounts.set(key, entry);
      outTotals.set(trace[i - 1], (outTotals.get(trace[i - 1]) ?? 0) + 1);
    }
    for (let i = 1; i < s.events.length; i++) {
      const prev = s.events[i - 1];
      const cur = s.events[i];
      if (!prev.canonical_action || !cur.canonical_action || prev.canonical_action === cur.canonical_action) continue;
      const key = `${prev.canonical_action}->${cur.canonical_action}`;
      const arr = edgeTransitionMs.get(key) ?? [];
      arr.push(Math.max(0, new Date(cur.ts).getTime() - new Date(prev.ts).getTime()));
      edgeTransitionMs.set(key, arr);
    }
  }

  const golden = opts?.goldenPath ?? [];
  const goldenPairs = new Set(golden.slice(1).map((g, i) => `${golden[i]}->${g}`));

  const nodes: DfgNode[] = [...nodeFreq.entries()].map(([action, v]) => ({
    id: action,
    action,
    label: actionLabel(action),
    frequency: v.count,
    medianDwellMs: median(v.dwells),
    apps: [...v.apps],
    evidence: evidenceByAction.get(action) ?? [],
  }));

  const edges: DfgEdge[] = [...edgeCounts.entries()].map(([key, v]) => {
    const [source, target] = key.split("->");
    const total = outTotals.get(source) ?? 1;
    const pct = v.count / total;
    let kind: DfgEdge["kind"] = "exception";
    if (goldenPairs.has(key) && pct >= 0.5) kind = "golden";
    else if (/fx_|bankdetail|escalation/.test(target)) kind = "shadow";
    else if (goldenPairs.has(key)) kind = "golden";
    return { source, target, count: v.count, pct, kind, medianTransitionMs: median(edgeTransitionMs.get(key) ?? []) };
  });

  return { nodes, edges };
}

// Deterministic layered layout (dagre-style) — returns positions keyed by node
// id so every node/edge badge is legible without manual dragging.
export function layoutDfg(payload: DfgPayload): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  // topological rank assignment on the golden-path-first DAG
  const incoming = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const n of payload.nodes) {
    incoming.set(n.id, 0);
    adj.set(n.id, []);
  }
  for (const e of payload.edges) {
    if (e.source === e.target) continue;
    incoming.set(e.target, (incoming.get(e.target) ?? 0) + 1);
    adj.get(e.source)!.push(e.target);
  }
  const rank = new Map<string, number>();
  const queue: string[] = [];
  for (const n of payload.nodes) if ((incoming.get(n.id) ?? 0) === 0) { rank.set(n.id, 0); queue.push(n.id); }
  let guard = 0;
  while (queue.length && guard++ < 500) {
    const cur = queue.shift()!;
    for (const next of adj.get(cur) ?? []) {
      const r = Math.max(rank.get(next) ?? 0, (rank.get(cur) ?? 0) + 1);
      rank.set(next, r);
      incoming.set(next, (incoming.get(next) ?? 1) - 1);
      if ((incoming.get(next) ?? 0) <= 0) queue.push(next);
    }
  }
  for (const n of payload.nodes) if (!rank.has(n.id)) rank.set(n.id, 0);
  // group by rank
  const byRank = new Map<number, string[]>();
  for (const [id, r] of rank) {
    const arr = byRank.get(r) ?? [];
    arr.push(id);
    byRank.set(r, arr);
  }
  for (const [r, ids] of byRank) {
    ids.forEach((id, i) => {
      positions.set(id, { x: r * 260, y: i * 130 - ((ids.length - 1) * 130) / 2 });
    });
  }
  return positions;
}
