"use client";

import { useEffect, useMemo, useState } from "react";
import { Badge, Button, Disclosure, Icon, PageHeader, Panel, Progress, StatePanel } from "@/components/ui";
import { parseSqlSections } from "@/engine/sessionizer";
import { SESSIONIZE_SQL } from "@/server/sql-text.gen";

interface Dataset {
  id: string;
  name: string;
  kind: string;
}

interface SessionOut {
  session_key: string;
  actor_id: string;
  start_ts: string;
  end_ts: string;
  event_count: number;
  trace_text: string;
}

interface MethodResult {
  sql: string;
  latencyMs: number;
  rowCount: number;
  sessions: SessionOut[];
}

interface SessionizeResponse {
  naive?: MethodResult;
  hybrid?: MethodResult;
  hnsw_mode: string;
  iterative_scan: string;
  error?: string;
}

const KIND_COLORS: Record<string, string> = {
  trigger: "#42D6CA",
  terminal: "#42D6CA",
  interruption: "#9DB0B5",
  step: "#E6A23C",
};

function actionKind(trace: string): string {
  const first = trace.split(" > ")[0] ?? "";
  const last = trace.split(" > ").slice(-1)[0] ?? "";
  if (/queue_open|invoice_open|dispute_created|onboarding_started/.test(first)) return "trigger";
  if (/approve|submit|export|close|complete/.test(last)) return "terminal";
  if (/slack|email/.test(trace)) return "interruption";
  return "step";
}

export default function PipelinePage() {
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [datasetId, setDatasetId] = useState<string>("");
  const [gap, setGap] = useState(180);
  const [threshold, setThreshold] = useState(0.74);
  const [result, setResult] = useState<SessionizeResponse | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [chaos, setChaos] = useState({ interleaving: 0.3, pii: "medium", noise: "low" });
  const [chaosBusy, setChaosBusy] = useState(false);
  const [chaosResult, setChaosResult] = useState<string | null>(null);
  const [expandedTrace, setExpandedTrace] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/bootstrap", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        setDatasets(j.datasets ?? []);
        if (j.datasets?.length) {
          const preferred = j.datasets.find((d: Dataset) => d.name === "AP 3-Way Invoice Reconciliation") ?? j.datasets.find((d: Dataset) => d.kind === "seeded") ?? j.datasets[0];
          setDatasetId((cur) => cur || preferred.id);
        }
      })
      .catch(() => {});
  }, []);

  async function compareMethods() {
    if (!datasetId) return;
    setBusy(true);
    setFailure(null);
    try {
      const res = await fetch("/api/sessionize", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ dataset_id: datasetId, method: "both", inactivity_gap_seconds: gap, stitch_threshold: threshold }),
      });
      const json = await res.json();
      if (!res.ok || json.error) throw new Error(json.error ?? json.message ?? `HTTP ${res.status}`);
      setResult(json);
    } catch (e) {
      setFailure(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function generateChaos() {
    setChaosBusy(true);
    setChaosResult(null);
    try {
      const res = await fetch("/api/datasets/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          interleaving_rate: chaos.interleaving,
          pii_density: chaos.pii,
          noise_level: chaos.noise,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setChaosResult(
          `dataset "${json.name}" — ${json.event_count} events · time-only F1 ${json.comparison.naive_f1.toFixed(3)} vs context-aware ${json.comparison.hybrid_f1.toFixed(3)} (margin +${json.comparison.margin.toFixed(3)})`
        );
        setDatasets((cur) => [...cur, { id: json.dataset_id, name: json.name, kind: "generated" }]);
        setDatasetId(json.dataset_id);
        setResult(null);
      } else {
        setChaosResult(`error: ${json.error}`);
      }
    } finally {
      setChaosBusy(false);
    }
  }

  const sqlExcerpt = useMemo(() => {
    const sql = result?.naive?.sql ?? parseSqlSections(SESSIONIZE_SQL).naive;
    return `-- Time-only grouping excerpt\n${sql.split("\n").slice(0, 18).join("\n")}`;
  }, [result?.naive?.sql]);

  const timeOnlyCount = result?.naive?.rowCount;
  const contextAwareCount = result?.hybrid?.rowCount;

  return (
    <div>
      <PageHeader
        title="Compare workflow grouping"
        subtitle={failure ? "See how time-only grouping compares with context-aware grouping on synthetic desktop activity." : "Compare grouping by time with grouping by what the work is about."}
        actions={<Button variant="primary" onClick={compareMethods} disabled={busy || !datasetId}><Icon name="spark" /> {busy ? "Comparing…" : failure ? "Retry comparison" : "Compare methods"}</Button>}
      />

      <div className="mb-6 flex flex-wrap items-center gap-4">
        <label htmlFor="dataset" className="text-sm text-muted">Example data</label>
        <select id="dataset" value={datasetId} onChange={(e) => { setDatasetId(e.target.value); setResult(null); setFailure(null); }} className="input min-w-[300px]">
          {datasets.length === 0 && <option value="">Loading datasets…</option>}
          {datasets.map((d) => <option key={d.id} value={d.id}>{d.name}{d.kind === "generated" ? " (generated)" : ""}</option>)}
        </select>
      </div>

      {busy && (
        <Panel className="mb-5 p-5">
          <h2 className="text-base font-semibold text-ink">Comparing grouping methods…</h2>
          <p className="mt-1 text-sm text-muted">RitualLens is rebuilding the synthetic invoice activity using time-only and context-aware grouping.</p>
          <div className="mt-4"><Progress indeterminate label="Running comparison on synthetic invoice activity" /></div>
        </Panel>
      )}

      {failure && !busy && (
        <StatePanel
          tone="warn"
          title="Comparison failed. The result below is from the previous run and was not updated for the current settings."
          actions={<Button variant="primary" onClick={compareMethods}><Icon name="refresh" /> Retry comparison</Button>}
        >
          Check the connection or adjust comparison settings, then retry.
        </StatePanel>
      )}

      {busy && !result ? (
        <Panel className="mt-5 p-5">
          <h2 className="text-sm font-semibold text-ink">Time-only</h2>
          <div className="mt-3 grid grid-cols-4 gap-3">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-14" />)}</div>
          <h2 className="mt-5 text-sm font-semibold text-ink">Context-aware</h2>
          <div className="mt-3 grid grid-cols-3 gap-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-14" />)}</div>
          <p className="mt-3 text-xs text-muted">Results will replace these placeholders when the comparison finishes.</p>
        </Panel>
      ) : (
        <Panel className="mt-5 p-5">
          <div className="flex flex-wrap items-center gap-3 border-b border-edge pb-4">
            <h2 className="text-base font-semibold text-ink">Grouping comparison</h2>
            <Badge tone={failure ? "warn" : "neutral"}>{failure ? "Illustrative previous result — not exact benchmark output" : "Illustrative example — not exact benchmark output"}</Badge>
          </div>
          <p className="mt-3 text-xs text-muted">Illustrative example built from the synthetic invoice workflow — not exact benchmark output.</p>

          <div className="mt-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <h3 className="text-sm font-semibold text-ink">Time-only</h3>
                <Badge>Breaks on interruption</Badge>
              </div>
              <span className="text-xs text-muted">{timeOnlyCount != null ? `${timeOnlyCount} groups in current result` : "2 fragments"}</span>
            </div>
            <div className="mt-3 grid gap-3" style={{ gridTemplateColumns: "minmax(0, 1fr) 150px minmax(0, 1fr)" }}>
              <div className="min-w-0 rounded-md border border-edge bg-obsidian p-3">
                <div className="text-xs font-semibold text-ink">Group 1 (broken) — [invoice]</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <span className="illustration-action"><Icon name="file" /> NetSuite open vendor bill</span>
                  <span className="illustration-action"><Icon name="table" /> NetSuite match lines</span>
                </div>
              </div>
              <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-edge bg-obsidian/60 p-3 text-center">
                <span className="text-xs text-muted">Interruption between groups</span>
                <span className="mt-2 inline-flex items-center gap-2 rounded bg-panel px-3 py-2 text-xs text-muted"><Icon name="bell" /> Slack interruption</span>
              </div>
              <div className="min-w-0 rounded-md border border-edge bg-obsidian p-3">
                <div className="text-xs font-semibold text-ink">Group 2 — [invoice]</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <span className="illustration-action"><Icon name="table" /> Excel currency adjustment</span>
                  <span className="illustration-action"><Icon name="check" /> NetSuite approve bill</span>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <h3 className="text-sm font-semibold text-ink">Context-aware</h3>
                <Badge tone="cyan">Matches invoice context</Badge>
              </div>
              <span className="text-xs text-telemetry">{contextAwareCount != null ? `${contextAwareCount} groups in current result` : "one invoice workflow"}</span>
            </div>
            <div className="mt-3 rounded-md border border-edge bg-obsidian p-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-telemetry">Context: [invoice] (redacted)</span>
                <span className="text-xs text-muted">Interruption excluded</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <span className="illustration-action"><Icon name="file" /> NetSuite open vendor bill</span>
                <span className="illustration-action"><Icon name="table" /> NetSuite match lines</span>
                <span className="illustration-action opacity-60"><Icon name="bell" /> Slack interruption</span>
                <span className="illustration-action"><Icon name="table" /> Excel currency adjustment</span>
                <span className="illustration-action"><Icon name="check" /> NetSuite approve bill</span>
              </div>
              <div className="mt-3 flex items-center gap-3">
                <div className="h-px flex-1 bg-telemetry" />
                <span className="text-xs text-muted">Skipped interruption</span>
                <div className="h-px flex-1 bg-telemetry" />
              </div>
            </div>
          </div>

          <div className="mt-5 flex items-center justify-between border-t border-edge pt-4 text-sm">
            <span className="font-medium text-ink">Same invoice, one workflow—even after an interruption.</span>
            <span className="text-xs text-muted">Showing 5 actions</span>
          </div>
          {result && !failure && (
            <div className="mt-4 rounded-md border border-edge bg-panel-elevated p-3 text-sm text-muted">
              Current run: time-only {result.naive?.latencyMs}ms / {result.naive?.rowCount} groups · context-aware {result.hybrid?.latencyMs}ms / {result.hybrid?.rowCount} groups. Context-aware grouping can produce different or even more pieces when it correctly separates distinct invoices.
            </div>
          )}
        </Panel>
      )}

      <div className="mt-5 space-y-3">
        <Disclosure title="Comparison settings">
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-4 border-b border-edge pb-3 text-sm">
              <span className="text-muted">Time-only gap threshold</span>
              <span className="font-medium text-ink">{Math.round(gap / 60)} minutes</span>
            </div>
            <div>
              <label htmlFor="gap-range" className="text-sm text-muted">Gap before time-only starts a new group — {gap} seconds</label>
              <input id="gap-range" type="range" min={30} max={600} step={10} value={gap} onChange={(e) => setGap(Number(e.target.value))} className="mt-2 w-full" />
            </div>
            <div className="flex items-center justify-between gap-4 border-t border-edge pt-4 text-sm">
              <span className="text-muted">Context-aware matching</span>
              <span className="font-medium text-ink">Semantic similarity + shared invoice anchors</span>
            </div>
            <div>
              <label htmlFor="threshold-range" className="text-sm text-muted">Context-aware stitch threshold — {threshold.toFixed(2)}</label>
              <input id="threshold-range" type="range" min={0.6} max={0.92} step={0.01} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className="mt-2 w-full" />
              <p className="mt-2 text-xs leading-relaxed text-muted">The exact SQL combines semantic similarity, redacted business-object anchors, and app overlap. Distinct invoice anchors are never merged just because the text is similar.</p>
            </div>
          </div>
        </Disclosure>
        <Disclosure title="View example SQL excerpt">
          <pre className="sqlblock max-h-[420px] overflow-y-auto scrollthin rounded-md border border-edge bg-obsidian p-4">{sqlExcerpt}</pre>
          {result && <p className="mt-2 font-mono text-xs text-muted">latency {result.naive?.latencyMs}ms · {result.naive?.rowCount} rows · {result.hnsw_mode}</p>}
        </Disclosure>
        {result?.naive && result?.hybrid && (
          <Disclosure title="Inspect reconstructed session traces">
            <div className="grid grid-cols-2 gap-4">
              {(["naive", "hybrid"] as const).map((method) => {
                const methodResult = result[method]!;
                return (
                  <div key={method} className="min-w-0">
                    <h3 className="text-sm font-semibold text-ink">{method === "naive" ? "Time-only groups" : "Context-aware groups"}</h3>
                    <div className="mt-3 max-h-[380px] space-y-2 overflow-y-auto scrollthin pr-1">
                      {methodResult.sessions.map((session) => {
                        const kind = actionKind(session.trace_text);
                        const rowKey = `${method}:${session.session_key}:${session.actor_id}`;
                        const expanded = expandedTrace === rowKey;
                        return (
                          <button
                            key={rowKey}
                            type="button"
                            aria-expanded={expanded}
                            onClick={() => setExpandedTrace(expanded ? null : rowKey)}
                            className="w-full rounded-md border border-edge bg-obsidian px-3 py-2 text-left"
                          >
                            <TimelineLane trace={session.trace_text} />
                            <span className="mt-1 flex items-center justify-between gap-2 font-mono text-[10px] text-muted">
                              <span>{session.actor_id} · {session.event_count} events · key {session.session_key}</span>
                              <span style={{ color: KIND_COLORS[kind] }}>{kind}</span>
                            </span>
                            {expanded && <span className="mt-2 block whitespace-normal break-words font-mono text-xs leading-relaxed text-muted">{session.trace_text.split(" > ").join(" → ")}</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </Disclosure>
        )}
        <Disclosure title="Advanced stress-test generator">
          <div className="flex flex-wrap items-end gap-4">
            <div>
              <label htmlFor="chaos-interleaving" className="text-sm text-muted">Workflow interleaving — {Math.round(chaos.interleaving * 100)}%</label>
              <input id="chaos-interleaving" type="range" min={0} max={0.6} step={0.05} value={chaos.interleaving} onChange={(e) => setChaos({ ...chaos, interleaving: Number(e.target.value) })} className="mt-2 w-36" />
            </div>
            <div>
              <label htmlFor="chaos-pii" className="block text-sm text-muted">Private-detail density</label>
              <select id="chaos-pii" value={chaos.pii} onChange={(e) => setChaos({ ...chaos, pii: e.target.value })} className="input mt-2">
                <option>low</option>
                <option>medium</option>
                <option>high</option>
              </select>
            </div>
            <div>
              <label htmlFor="chaos-noise" className="block text-sm text-muted">UI noise and typos</label>
              <select id="chaos-noise" value={chaos.noise} onChange={(e) => setChaos({ ...chaos, noise: e.target.value })} className="input mt-2">
                <option>low</option>
                <option>high</option>
              </select>
            </div>
            <Button variant="primary" onClick={generateChaos} disabled={chaosBusy}>{chaosBusy ? "Generating stress-test dataset…" : "Generate stress-test dataset"}</Button>
          </div>
          {chaosResult && <p className="mt-3 font-mono text-xs text-telemetry">{chaosResult}</p>}
        </Disclosure>
      </div>
      <p className="mt-5 text-xs text-muted">Synthetic demo results only — not a claim about production accuracy or performance.</p>
      <style jsx>{`
        .illustration-action {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          min-height: 34px;
          border-radius: 5px;
          border: 1px solid var(--color-edge);
          background: rgba(7, 16, 20, 0.75);
          padding: 0 10px;
          font-size: 12px;
          color: var(--color-ink);
          white-space: nowrap;
        }
      `}</style>
    </div>
  );
}

function actionColor(action: string): string {
  if (/slack|email|escalation|evidence/.test(action)) return "#9DB0B5";
  if (/fx_|spreadsheet/.test(action)) return "#E6A23C";
  if (/approve|submit|export|close|complete/.test(action)) return "#42D6CA";
  if (/queue_open|invoice_open|dispute_created|onboarding_started/.test(action)) return "#42D6CA";
  return "#6f858c";
}

function TimelineLane({ trace }: { trace: string }) {
  const actions = trace.split(" > ").map((x) => x.trim()).filter(Boolean);
  if (actions.length === 0) return <div className="h-6 rounded bg-edge/40" />;
  const widthPct = 100 / Math.max(actions.length, 4);
  return (
    <div className="mb-1 block">
      <div className="flex h-6 overflow-hidden rounded-md border border-edge/60 bg-black/25" title={actions.join(" → ")}>
        {actions.slice(0, 24).map((action, i) => (
          <div
            key={`${action}-${i}`}
            className="relative h-full border-r border-black/35 last:border-r-0"
            style={{ width: `${widthPct}%`, background: `${actionColor(action)}33`, borderTop: `2px solid ${actionColor(action)}` }}
            title={action}
          >
            <span className="absolute inset-0 truncate px-1 text-[8.5px] leading-6 font-mono text-ink/75">{action.replace(/_/g, " ")}</span>
          </div>
        ))}
      </div>
      <span className="sr-only">{actions.join(" → ")}</span>
    </div>
  );
}
