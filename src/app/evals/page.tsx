"use client";

import { useEffect, useMemo, useState } from "react";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend,
} from "recharts";
import { Button, Disclosure, Icon, PageHeader, Panel, Progress, StatePanel } from "@/components/ui";

interface EvalRun {
  id: string;
  dataset_id: string;
  label: string;
  config: { inactivity_gap_seconds?: number; stitch_threshold?: number };
  metrics: Record<string, number>;
  created_at: string;
}

interface Dataset {
  id: string;
  name: string;
}

interface FreshRun {
  id?: string;
  created_at?: string;
  metrics: Record<string, number>;
  gates: { pass: boolean; failures: string[] };
}

const METRIC_LABELS: Record<string, string> = {
  hybrid_bcubed_f1: "Context-aware grouping score",
  naive_bcubed_f1: "Time-only grouping score",
  hybrid_bcubed_precision: "Context-aware grouping precision",
  naive_bcubed_precision: "Time-only grouping precision",
  hybrid_bcubed_recall: "Context-aware grouping recall",
  naive_bcubed_recall: "Time-only grouping recall",
  hybrid_boundary_f1: "Context-aware switch boundary F1",
  naive_boundary_f1: "Time-only switch boundary F1",
  hybrid_dl_similarity: "Context-aware sequence similarity",
  naive_dl_similarity: "Time-only sequence similarity",
  hybrid_ari: "Context-aware pairwise grouping",
  naive_ari: "Time-only pairwise grouping",
  variant_recall: "Variant recall",
  schema_adherence: "Schema adherence",
  pii_leakage_rate: "Private detail leakage",
  avg_latency_ms: "Average stitching latency",
  marginal_cost_per_1k: "Marginal cost per 1k events",
};

function pct(value: number | undefined): string {
  return `${((value ?? 0) * 100).toFixed(1)}%`;
}

function improvementPoints(metrics: Record<string, number>): number {
  return ((metrics.hybrid_bcubed_f1 ?? 0) - (metrics.naive_bcubed_f1 ?? 0)) * 100;
}

function gatesFor(metrics: Record<string, number>) {
  const improvement = improvementPoints(metrics);
  return [
    { check: "Private detail leakage", result: pct(metrics.pii_leakage_rate), required: "must be 0%", pass: (metrics.pii_leakage_rate ?? 1) === 0 },
    { check: "Context-aware grouping", result: pct(metrics.hybrid_bcubed_f1), required: "at least 80%", pass: (metrics.hybrid_bcubed_f1 ?? 0) >= 0.8 },
    { check: "Improvement", result: `${improvement.toFixed(1)} percentage points`, required: "more than 15 percentage points", pass: improvement > 15 },
  ];
}

function metricExplanation(key: string): string {
  if (key === "hybrid_bcubed_f1") return "How accurately context-aware grouping rebuilds interrupted work compared with known synthetic answers.";
  if (key === "naive_bcubed_f1") return "Baseline accuracy when work is split only by inactivity gaps.";
  if (key === "hybrid_boundary_f1") return "How accurately app and thread switches are detected.";
  if (key === "hybrid_dl_similarity") return "How closely reconstructed step order matches the real workflow.";
  if (key === "hybrid_ari") return "How often pairs of events are grouped into the correct thread.";
  if (key === "variant_recall") return "Share of real workflow variants discovered instead of forced into one path.";
  if (key === "schema_adherence") return "Share of telemetry rows that satisfy the canonical ingestion contract.";
  if (key === "pii_leakage_rate") return "Sensitive data detected after local redaction — this must stay at zero.";
  if (key === "avg_latency_ms") return "Average database time to reconstruct sessions; lower is faster.";
  return "Technical benchmark diagnostic.";
}

export default function EvalsPage() {
  const [runs, setRuns] = useState<EvalRun[]>([]);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [datasetId, setDatasetId] = useState("");
  const [gap, setGap] = useState(180);
  const [threshold, setThreshold] = useState(0.74);
  const [busy, setBusy] = useState(false);
  const [compare, setCompare] = useState<[string | null, string | null]>([null, null]);
  const [fresh, setFresh] = useState<FreshRun | null>(null);
  const [booting, setBooting] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  async function load() {
    setLoadError(null);
    try {
      const res = await fetch("/api/bootstrap", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? json.error ?? "bootstrap failed");
      setRuns(json.evalRuns ?? []);
      setDatasets(json.datasets ?? []);
      if (json.datasets?.length) {
        setDatasetId((cur) => cur || json.datasets.find((d: Dataset) => /invoice/i.test(d.name))?.id || json.datasets[0].id);
      }
      setCompare((cur) => cur[0] || cur[1] ? cur : [json.evalRuns?.[1]?.id ?? json.evalRuns?.[0]?.id ?? null, json.evalRuns?.[0]?.id ?? null]);
    } catch (e) {
      setLoadError(String(e));
    } finally {
      setBooting(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const datasetRuns = useMemo(() => runs.filter((run) => run.dataset_id === datasetId), [runs, datasetId]);
  const latest = datasetRuns[0] ?? null;
  const displayedMetrics = fresh?.metrics ?? latest?.metrics ?? null;
  const gates = displayedMetrics ? gatesFor(displayedMetrics) : [];
  const passing = gates.length > 0 && gates.every((gate) => gate.pass);
  const selectedDataset = datasets.find((d) => d.id === datasetId);

  async function runQualityCheck() {
    if (!datasetId) return;
    setBusy(true);
    setFresh(null);
    setRunError(null);
    try {
      const res = await fetch("/api/evals/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ dataset_id: datasetId, inactivity_gap_seconds: gap, stitch_threshold: threshold, label: "ui-quality-check" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? json.message ?? `HTTP ${res.status}`);
      setFresh(json);
      await load();
    } catch (e) {
      setRunError(String(e));
    } finally {
      setBusy(false);
    }
  }

  const chartData = useMemo(() => {
    const sorted = [...datasetRuns].sort((a, b) => a.created_at.localeCompare(b.created_at));
    return sorted.map((r, i) => ({
      t: `#${i + 1} ${r.label.replace(/^eval-/, "").slice(0, 8)}`,
      hybrid: Number(r.metrics.hybrid_bcubed_f1?.toFixed(3)),
      naive: Number(r.metrics.naive_bcubed_f1?.toFixed(3)),
      dl: Number(r.metrics.hybrid_dl_similarity?.toFixed(3)),
    }));
  }, [datasetRuns]);

  const runA = runs.find((r) => r.id === compare[0]);
  const runB = runs.find((r) => r.id === compare[1]);

  if (booting) {
    return (
      <div>
        <PageHeader title="Check workflow quality" subtitle="Loading saved quality results." />
        <div className="space-y-4">
          <div className="skeleton h-24" />
          <div className="skeleton h-72" />
          <div className="skeleton h-40" />
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div>
        <PageHeader title="Check workflow quality" actions={<Button variant="primary" onClick={runQualityCheck} disabled={!datasetId || busy}>Run quality check</Button>} />
        <StatePanel
          tone="danger"
          title="Saved quality results did not load"
          actions={
            <>
              <Button variant="primary" onClick={load}>Try loading results again</Button>
              <Button onClick={runQualityCheck} disabled={!datasetId || busy}>Run quality check</Button>
            </>
          }
        >
          RitualLens could not load previous checks. No incomplete results are shown as real scores.
        </StatePanel>
        <Panel className="mt-5 p-5">
          <h2 className="text-base font-semibold text-ink">No quality results shown</h2>
          <p className="mt-2 text-sm text-muted">Load saved results before comparing runs or trusting release quality.</p>
        </Panel>
      </div>
    );
  }

  const runConfiguration = (
    <div className="border-t border-edge pt-4">
      <h3 className="text-sm font-semibold text-ink">Run configuration</h3>
      <div className="mt-3 grid grid-cols-2 gap-4">
        <div>
          <label htmlFor="quality-gap" className="text-sm text-muted">inactivity gap — {gap}s</label>
          <input id="quality-gap" type="range" min={30} max={600} step={10} value={gap} onChange={(e) => setGap(Number(e.target.value))} className="mt-2 w-full" />
        </div>
        <div>
          <label htmlFor="quality-threshold" className="text-sm text-muted">context-aware stitch threshold — {threshold.toFixed(2)}</label>
          <input id="quality-threshold" type="range" min={0.6} max={0.92} step={0.01} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className="mt-2 w-full" />
        </div>
      </div>
    </div>
  );

  return (
    <div>
      <PageHeader
        title="Check workflow quality"
        subtitle={!displayedMetrics ? "Test whether private details stay out and interrupted work stays together." : undefined}
        meta={latest && displayedMetrics ? `${selectedDataset?.name ?? "Selected dataset"} — synthetic demo · Saved demo benchmark · Run date: ${new Date(fresh?.created_at ?? latest.created_at).toUTCString().replace("GMT", "UTC")}` : undefined}
        actions={
          <Button variant="primary" onClick={runQualityCheck} disabled={busy || !datasetId}>
            <Icon name={displayedMetrics ? "refresh" : "play"} /> {busy ? "Running check…" : displayedMetrics ? "Run a new check" : "Run quality check"}
          </Button>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-4">
        <label htmlFor="quality-dataset" className="text-sm text-muted">Dataset</label>
        <select id="quality-dataset" value={datasetId} onChange={(e) => { setDatasetId(e.target.value); setFresh(null); setRunError(null); }} className="input min-w-[330px]">
          {datasets.length === 0 && <option value="">No dataset available</option>}
          {datasets.map((dataset) => <option key={dataset.id} value={dataset.id}>{dataset.name}</option>)}
        </select>
      </div>

      {busy && (
        <>
          <Panel className="p-5">
            <h2 className="text-base font-semibold text-ink">Running quality check…</h2>
            <p className="mt-1 text-sm text-muted">RitualLens is comparing rebuilt workflows with known synthetic-demo answers and checking for private-detail leakage.</p>
            <div className="mt-4"><Progress indeterminate label="Running quality check" /></div>
          </Panel>
          <QualityCriteriaSkeleton />
        </>
      )}

      {runError && !busy && (
        <StatePanel tone="danger" title="Quality check did not complete" actions={<Button variant="primary" onClick={runQualityCheck}>Run a new check</Button>}>
          No partial result is shown as a real score. {runError}
        </StatePanel>
      )}

      {!busy && displayedMetrics && (
        <>
          <StatePanel tone={passing ? "pass" : "danger"} title={passing ? "Saved benchmark meets all three checks." : "Release quality needs attention"}>
            {passing
              ? "These results apply to this synthetic dataset and saved run. They do not certify production privacy or accuracy."
              : "At least one privacy or grouping check did not pass. Review the failing rows before trusting a release."}
            {fresh?.gates.failures.map((failure) => <span key={failure} className="mt-1 block font-mono text-xs">{failure}</span>)}
          </StatePanel>
          <Panel className="mt-5 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-ink">Grouping comparison</h2>
              <div className="flex items-center gap-4 text-sm">
                <span className="text-muted">Improvement: <span className="font-semibold text-ink">{improvementPoints(displayedMetrics).toFixed(1)} percentage points</span></span>
                <span className="text-muted">Private detail leakage: <span className={displayedMetrics.pii_leakage_rate === 0 ? "font-semibold text-telemetry" : "font-semibold text-pii"}>{pct(displayedMetrics.pii_leakage_rate)}</span></span>
              </div>
            </div>
            <MetricBar label="Context-aware grouping score" value={displayedMetrics.hybrid_bcubed_f1 ?? 0} tone="telemetry" />
            <MetricBar label="Time-only grouping score" value={displayedMetrics.naive_bcubed_f1 ?? 0} tone="muted" />
          </Panel>
          <Panel className="mt-5 overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-edge text-left text-muted">
                  <th className="px-5 py-4 font-medium">Check</th>
                  <th className="px-5 py-4 font-medium">{fresh ? "Latest result" : "Saved result"}</th>
                  <th className="px-5 py-4 font-medium">Required</th>
                  <th className="px-5 py-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-edge">
                {gates.map((gate) => (
                  <tr key={gate.check}>
                    <td className="px-5 py-4 font-medium text-ink">{gate.check === "Improvement" && !passing ? "Improvement over time-only" : gate.check}</td>
                    <td className="px-5 py-4 text-muted">{gate.result}</td>
                    <td className="px-5 py-4 text-muted">{gate.required}</td>
                    <td className={`px-5 py-4 font-semibold ${gate.pass ? "text-telemetry" : "text-pii"}`}><span className="inline-flex items-center gap-2"><Icon name={gate.pass ? "check" : "info"} className="h-4 w-4" /> {gate.pass ? "Pass" : "Fail"}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </>
      )}

      {!busy && !displayedMetrics && !runError && (
        <>
          <StatePanel title="No check run for this selection">
            Run a check to see privacy and grouping results.
          </StatePanel>
          <QualityCriteriaSkeleton />
        </>
      )}

      <p className="mt-5 text-sm leading-relaxed text-muted">
        The grouping score compares rebuilt workflows with known answers in the synthetic demo. It is not a count of tasks completed or production certification.
      </p>
      <p className="mt-2 text-sm text-muted">Advanced benchmark details are available below.</p>

      <div id="technical-metrics" className="mt-5 space-y-3">
        <Disclosure title="Technical metrics">
          {displayedMetrics ? (
            <div className="space-y-5">
              <div className="rounded-md border border-edge bg-obsidian p-4 text-sm leading-relaxed text-muted">
                <p>Dataset: {selectedDataset?.name ?? "selected dataset"} — synthetic demo.</p>
                <p className="mt-1">Context-aware grouping score: {pct(displayedMetrics.hybrid_bcubed_f1)}. Time-only grouping score: {pct(displayedMetrics.naive_bcubed_f1)} ({improvementPoints(displayedMetrics).toFixed(1)} percentage points improvement).</p>
                <p className="mt-1">Private detail leakage: {pct(displayedMetrics.pii_leakage_rate)} across exported summaries.</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {Object.entries(displayedMetrics).map(([key, value]) => (
                  <div key={key} className="rounded-md border border-edge bg-obsidian p-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-sm font-medium text-ink">{METRIC_LABELS[key] ?? key.replace(/_/g, " ")}</span>
                      <span className="font-mono text-sm text-telemetry">{key.includes("latency") || key.includes("cost") ? value.toFixed(1) : pct(value)}</span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-muted">{metricExplanation(key)}</p>
                  </div>
                ))}
              </div>
              {runConfiguration}
            </div>
          ) : (
            <div className="space-y-5">
              <p className="text-sm text-muted">No technical metrics recorded yet. Configure and run a quality check to inspect boundary precision, recall, and redaction counts.</p>
              {runConfiguration}
            </div>
          )}
        </Disclosure>

        <Disclosure title="Previous runs">
          {datasetRuns.length === 0 ? (
            <p className="text-sm text-muted">No previous runs for this dataset.</p>
          ) : (
            <div className="space-y-4">
              <div className="h-56 rounded-md border border-edge bg-obsidian p-2">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid stroke="#243842" strokeDasharray="3 3" />
                    <XAxis dataKey="t" tick={{ fill: "#9db0b5", fontSize: 10 }} />
                    <YAxis domain={[0, 1]} tick={{ fill: "#9db0b5", fontSize: 10 }} />
                    <Tooltip contentStyle={{ background: "#0d1b22", border: "1px solid #243842", fontSize: 11 }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line type="monotone" dataKey="hybrid" stroke="#42D6CA" strokeWidth={2} dot={false} name="context-aware grouping" />
                    <Line type="monotone" dataKey="naive" stroke="#ef6663" strokeWidth={1.5} dot={false} name="time-only grouping" />
                    <Line type="monotone" dataKey="dl" stroke="#E6A23C" strokeWidth={1.5} dot={false} strokeDasharray="4 3" name="sequence similarity" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2">
                {datasetRuns.map((run) => (
                  <div key={run.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-edge bg-obsidian px-3 py-2 text-sm">
                    <span className="text-ink">{run.label}</span>
                    <span className="text-muted">{new Date(run.created_at).toUTCString().replace("GMT", "UTC")}</span>
                    <span className="font-mono text-xs text-telemetry">{pct(run.metrics.hybrid_bcubed_f1)} context-aware · leakage {pct(run.metrics.pii_leakage_rate)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Disclosure>

        <Disclosure title="Compare runs">
          {runs.length < 2 ? (
            <p className="text-sm text-muted">At least two completed runs are needed to compare results.{latest ? ` Only the saved demo benchmark from ${new Date(latest.created_at).toUTCString().replace("GMT", "UTC")} is available for comparison.` : ""}</p>
          ) : (
            <div>
              <div className="mb-4 flex flex-wrap gap-3">
                {[0, 1].map((slot) => (
                  <select
                    key={slot}
                    aria-label={`Compare run ${slot === 0 ? "A" : "B"}`}
                    value={compare[slot] ?? ""}
                    onChange={(e) => {
                      const next: [string | null, string | null] = [...compare];
                      next[slot] = e.target.value || null;
                      setCompare(next);
                    }}
                    className="input max-w-[360px] font-mono text-xs"
                  >
                    <option value="">run {slot === 0 ? "A" : "B"}…</option>
                    {runs.map((run) => (
                      <option key={run.id} value={run.id}>{run.label} · {new Date(run.created_at).toLocaleString()} · {pct(run.metrics.hybrid_bcubed_f1)}</option>
                    ))}
                  </select>
                ))}
              </div>
              {runA && runB && (
                <div className="overflow-x-auto scrollthin">
                  <table className="w-full min-w-[540px] font-mono text-xs">
                    <thead>
                      <tr className="border-b border-edge text-left text-muted">
                        <th className="py-2 pr-3 font-medium">Metric</th>
                        <th className="py-2 pr-3 font-medium">A</th>
                        <th className="py-2 pr-3 font-medium">B</th>
                        <th className="py-2 pr-1 text-right font-medium">Δ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.keys(runA.metrics).map((key) => {
                        const a = runA.metrics[key];
                        const b = runB.metrics[key];
                        const delta = (b ?? 0) - (a ?? 0);
                        const bad = key === "pii_leakage_rate" ? delta > 0 : delta < 0;
                        return (
                          <tr key={key} className="border-b border-edge/50">
                            <td className="py-2 pr-3 text-muted">{METRIC_LABELS[key] ?? key.replace(/_/g, " ")}</td>
                            <td className="py-2 pr-3">{typeof a === "number" ? a.toFixed(3) : "—"}</td>
                            <td className="py-2 pr-3">{typeof b === "number" ? b.toFixed(3) : "—"}</td>
                            <td className={`py-2 pr-1 text-right ${bad ? "text-pii" : "text-telemetry"}`}>{delta >= 0 ? "+" : ""}{delta.toFixed(3)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <p className="mt-2 break-words font-mono text-xs text-muted">
                    config A: gap {runA.config.inactivity_gap_seconds}s / threshold {runA.config.stitch_threshold} — config B: gap {runB.config.inactivity_gap_seconds}s / threshold {runB.config.stitch_threshold}
                  </p>
                </div>
              )}
            </div>
          )}
        </Disclosure>
      </div>
    </div>
  );
}

function MetricBar({ label, value, tone }: { label: string; value: number; tone: "telemetry" | "muted" }) {
  return (
    <div className="mt-5">
      <div className="mb-2 flex items-center justify-between text-sm">
        <span className="text-ink">{label}</span>
        <span className={tone === "telemetry" ? "font-semibold text-telemetry" : "font-semibold text-muted"}>{pct(value)}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-edge/70">
        <div className={`h-full rounded-full ${tone === "telemetry" ? "bg-telemetry" : "bg-muted/70"}`} style={{ width: `${Math.max(0, Math.min(100, value * 100))}%` }} />
      </div>
    </div>
  );
}

function QualityCriteriaSkeleton() {
  return (
    <Panel className="mt-5 p-5">
      <h2 className="text-base font-semibold text-ink">Quality criteria</h2>
      <div className="mt-4 space-y-3">
        {[
          ["Private detail leakage", "must be 0%"],
          ["Context-aware grouping", "at least 80%"],
          ["Improvement", "more than 15 percentage points"],
        ].map(([check, required]) => (
          <div key={check} className="flex items-center justify-between rounded-md border border-edge bg-obsidian px-4 py-3 text-sm">
            <span className="text-muted">{check}</span>
            <span className="text-muted">{required}</span>
            <span className="text-muted">pending</span>
          </div>
        ))}
      </div>
    </Panel>
  );
}
