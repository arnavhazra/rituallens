"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageIntro } from "@/components/PageIntro";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend,
} from "recharts";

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

const percentLabel = (v: number) => `${Math.round(v * 100)}%`;
const leakageLabel = (v: number) => (v === 0 ? "0%" : `${(v * 100).toFixed(1)}%`);
const durationLabel = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${v.toFixed(0)}ms`);

function regressionValueLabel(key: string, value: number): string {
  if (key === "avg_latency_ms") return durationLabel(value);
  if (key === "marginal_cost_per_1k") return `$${value.toFixed(3)}`;
  return `${(value * 100).toFixed(1)}%`;
}

function regressionDeltaLabel(key: string, delta: number): string {
  if (key === "avg_latency_ms") return `${delta >= 0 ? "+" : "-"}${durationLabel(Math.abs(delta))}`;
  if (key === "marginal_cost_per_1k") return `${delta >= 0 ? "+" : "-"}$${Math.abs(delta).toFixed(3)}`;
  return `${delta >= 0 ? "+" : ""}${(delta * 100).toFixed(1)} pts`;
}

const METRIC_LABELS: { key: string; label: string; fmt?: (v: number) => string; gate?: string }[] = [
  { key: "hybrid_bcubed_f1", fmt: percentLabel, label: "Interrupted work reconnect accuracy", gate: "must stay at least 80%" },
  { key: "naive_bcubed_f1", fmt: percentLabel, label: "Time-gap-only reconnect accuracy" },
  { key: "hybrid_boundary_f1", fmt: percentLabel, label: "App-switch detection accuracy" },
  { key: "hybrid_dl_similarity", fmt: percentLabel, label: "Step-order match" },
  { key: "hybrid_ari", fmt: percentLabel, label: "Correct event pairing" },
  { key: "variant_recall", fmt: percentLabel, label: "Real workflow variations found" },
  { key: "schema_adherence", fmt: percentLabel, label: "Safe data format score" },
  { key: "pii_leakage_rate", label: "Private detail leakage", fmt: leakageLabel, gate: "must be zero" },
  { key: "avg_latency_ms", label: "Average rebuild time", fmt: durationLabel },
];

const REGRESSION_METRIC_LABELS: Record<string, string> = {
  hybrid_bcubed_f1: "Interrupted work reconnect accuracy",
  naive_bcubed_f1: "Time-gap-only reconnect accuracy",
  hybrid_bcubed_precision: "Context-aware precision (advanced)",
  naive_bcubed_precision: "Time-only precision (advanced)",
  hybrid_bcubed_recall: "Context-aware recall (advanced)",
  naive_bcubed_recall: "Time-only recall (advanced)",
  hybrid_boundary_f1: "App-switch detection accuracy",
  naive_boundary_f1: "Time-only app-switch detection",
  hybrid_dl_similarity: "Step-order match",
  naive_dl_similarity: "Time-only step-order match",
  hybrid_ari: "Correct event pairing",
  naive_ari: "Time-only event pairing",
  variant_recall: "Real workflow variations found",
  schema_adherence: "Safe data format score",
  pii_leakage_rate: "Private detail leakage",
  avg_latency_ms: "Average rebuild time (ms)",
  marginal_cost_per_1k: "Extra cost per 1,000 actions",
};

function metricCaption(key: string, avg: number, naiveAvg: number): string {
  if (key === "hybrid_bcubed_f1") {
    return `${Math.round(avg * 100)}% of interrupted tasks reconnected vs. ${Math.round(naiveAvg * 100)}% with simple time gaps`;
  }
  if (key === "naive_bcubed_f1") return "Baseline accuracy when work is split only because time passed";
  if (key === "hybrid_boundary_f1") return "How accurately app and thread switches are detected";
  if (key === "hybrid_dl_similarity") return "How closely reconstructed step order matches the real workflow";
  if (key === "hybrid_ari") return "How often pairs of events are grouped into the correct thread";
  if (key === "variant_recall") return "Share of real workflow variants discovered instead of forced into one path";
  if (key === "schema_adherence") return "Share of activity rows that follow the required safe format";
  if (key === "pii_leakage_rate") return "Private details detected after local filtering — this must stay at zero";
  if (key === "avg_latency_ms") return "Average time to rebuild pieces of work; lower is faster";
  return "";
}

export default function EvalsPage() {
  const [runs, setRuns] = useState<EvalRun[]>([]);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [datasetId, setDatasetId] = useState("");
  const [gap, setGap] = useState(180);
  const [threshold, setThreshold] = useState(0.74);
  const [busy, setBusy] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [compare, setCompare] = useState<[string | null, string | null]>([null, null]);
  const [fresh, setFresh] = useState<null | { metrics: Record<string, number>; gates: { pass: boolean; failures: string[] } }>(null);
  const [freshSettings, setFreshSettings] = useState<{ datasetId: string; gap: number; threshold: number } | null>(null);
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [checksExplained, setChecksExplained] = useState(false);

  const load = useCallback(async () => {
    setBootError(null);
    try {
      const res = await fetch("/api/bootstrap", { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as { evalRuns?: EvalRun[]; datasets?: Dataset[]; error?: string };
      if (!res.ok) throw new Error(json.error ?? `The saved quality results could not be loaded (status ${res.status}).`);
      setRuns(json.evalRuns ?? []);
      setDatasets(json.datasets ?? []);
      if (json.datasets?.length) setDatasetId((cur) => cur || json.datasets![0].id);
      setCompare((cur) => (cur[0] || cur[1] ? cur : [json.evalRuns?.[1]?.id ?? json.evalRuns?.[0]?.id ?? null, json.evalRuns?.[0]?.id ?? null]));
    } catch (e) {
      setBootError(e instanceof Error ? e.message : "The saved quality results could not be loaded.");
    } finally {
      setBooting(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const latest = useMemo(() => {
    const byDataset = new Map<string, EvalRun>();
    for (const r of runs) if (!byDataset.has(r.dataset_id)) byDataset.set(r.dataset_id, r);
    return [...byDataset.values()];
  }, [runs]);

  async function runExperiment() {
    if (!datasetId) return;
    setBusy(true);
    setFresh(null);
    setRunError(null);
    try {
      const res = await fetch("/api/evals/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ dataset_id: datasetId, inactivity_gap_seconds: gap, stitch_threshold: threshold, label: "ui-experiment" }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && !json.error) {
        setFresh(json);
        setFreshSettings({ datasetId, gap, threshold });
        await load();
      } else {
        setRunError(json.error ?? "The quality check could not be completed.");
      }
    } catch (e) {
      setRunError(e instanceof Error ? e.message : "The quality check could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  const chartData = useMemo(() => {
    const sorted = [...runs].sort((a, b) => a.created_at.localeCompare(b.created_at));
    return sorted.map((r, i) => ({
      t: `#${i + 1} ${r.label.replace(/^eval-/, "").slice(0, 8)}`,
      hybrid: Number(r.metrics.hybrid_bcubed_f1?.toFixed(3)),
      naive: Number(r.metrics.naive_bcubed_f1?.toFixed(3)),
      dl: Number(r.metrics.hybrid_dl_similarity?.toFixed(3)),
    }));
  }, [runs]);

  const chartSummary = useMemo(() => {
    const valid = chartData.filter((d) => Number.isFinite(d.hybrid) && Number.isFinite(d.naive));
    if (valid.length === 0) return "No numeric quality history is available yet.";
    const first = valid[0];
    const last = valid[valid.length - 1];
    const bestHybrid = Math.max(...valid.map((d) => d.hybrid));
    return `Across ${valid.length} saved run${valid.length === 1 ? "" : "s"}, context-aware accuracy moved from ${percentLabel(first.hybrid)} to ${percentLabel(last.hybrid)}, with a best result of ${percentLabel(bestHybrid)}. Time-only accuracy ended at ${percentLabel(last.naive)}.`;
  }, [chartData]);

  const evalSettingsStale = Boolean(fresh && freshSettings && (freshSettings.datasetId !== datasetId || freshSettings.gap !== gap || freshSettings.threshold !== threshold));
  const hasRuns = runs.length > 0;

  const runA = runs.find((r) => r.id === compare[0]);
  const runB = runs.find((r) => r.id === compare[1]);
  const gateCards = [
    {
      rule: "private detail leakage",
      measured: Math.max(0, ...latest.map((r) => r.metrics.pii_leakage_rate ?? 1)),
      display: leakageLabel(Math.max(0, ...latest.map((r) => r.metrics.pii_leakage_rate ?? 1))),
      threshold: "must be zero",
      ok: latest.length > 0 && latest.every((r) => (r.metrics.pii_leakage_rate ?? 1) === 0),
    },
    {
      rule: "context-aware accuracy",
      measured: Math.min(1, ...latest.map((r) => r.metrics.hybrid_bcubed_f1 ?? 0)),
      display: percentLabel(Math.min(1, ...latest.map((r) => r.metrics.hybrid_bcubed_f1 ?? 0))),
      threshold: "at least 80%",
      ok: latest.length > 0 && latest.every((r) => (r.metrics.hybrid_bcubed_f1 ?? 0) >= 0.8),
    },
    {
      rule: "improvement over time-only",
      measured: Math.min(1, ...latest.map((r) => (r.metrics.hybrid_bcubed_f1 ?? 0) - (r.metrics.naive_bcubed_f1 ?? 1))),
      display: `${Math.round(Math.min(1, ...latest.map((r) => (r.metrics.hybrid_bcubed_f1 ?? 0) - (r.metrics.naive_bcubed_f1 ?? 1))) * 100)} points`,
      threshold: "at least 15 points better",
      ok: latest.length > 0 && latest.every((r) => !((r.metrics.hybrid_bcubed_f1 ?? 0) <= (r.metrics.naive_bcubed_f1 ?? 1) + 0.15)),
    },
  ];

  const latestRun = runs[0] ?? null;
  const latestRunLeakage = latestRun?.metrics.pii_leakage_rate ?? 1;
  const latestRunHybrid = latestRun?.metrics.hybrid_bcubed_f1 ?? 0;
  const latestRunNaive = latestRun?.metrics.naive_bcubed_f1 ?? 1;
  const latestRunImprovement = latestRunHybrid - latestRunNaive;
  const privacyReady = latestRun !== null && latestRunLeakage === 0;
  const accuracyReady = latestRun !== null && latestRunHybrid >= 0.8 && latestRunHybrid > latestRunNaive + 0.15;

  function reviewLatestRun() {
    setAdvancedOpen(true);
    window.setTimeout(() => {
      document.getElementById("advanced-quality-proof")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }

  if (booting) {
    return (
      <div className="space-y-3" role="status">
        <span className="sr-only">Loading saved quality results…</span>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-20" />)}</div>
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-4"><div className="skeleton h-72" /><div className="skeleton h-72" /></div>
        <div className="skeleton h-36" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageIntro step="Quality" title="Quality">
        Check whether privacy and accuracy are good enough to trust the workflow.
      </PageIntro>

      {bootError && (
        <div className="panel border-pii/40 px-4 py-3" role="alert">
          <div className="text-[13px] font-medium text-pii">Saved quality results did not load</div>
          <p className="text-[12px] text-muted mt-1">The page is not showing incomplete results as real scores. Try loading again.</p>
          <p className="text-[10.5px] font-mono text-muted/70 mt-2">{bootError}</p>
          <button className="btn btn-primary mt-3 min-h-11" onClick={() => void load()}>
            Try loading results again
          </button>
        </div>
      )}

      {!hasRuns && !bootError && (
        <section className="panel px-4 py-3.5 border border-edge" role="status">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:justify-between">
            <div>
              <div className="text-[12px] font-medium text-muted">No quality results yet</div>
              <p className="text-[12px] text-muted mt-1">
                Run the first quality check below. Until then, this page will not invent zero scores or pass/fail results.
              </p>
            </div>
            <span className="badge">NO RUNS</span>
          </div>
        </section>
      )}

      {hasRuns && (
        <>
          <section className="panel px-5 md:px-6 py-5" aria-label="Latest quality run">
            <div className="flex flex-col xl:flex-row xl:items-center gap-4">
              <div className="flex items-center gap-4 flex-1">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-telemetry/10 border border-telemetry/30 text-telemetry" aria-hidden="true">✓</span>
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-telemetry">Active workflow{latestRun ? ` · ${latestRun.label}` : ""}</div>
                  <h2 className="text-[18px] md:text-[20px] font-semibold mt-1">Latest quality run {privacyReady && accuracyReady ? "passed all safety checks" : "needs review"}</h2>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 xl:justify-end">
                <button className="btn" onClick={() => setChecksExplained((cur) => !cur)} aria-expanded={checksExplained}>What these checks mean</button>
                <button className="btn btn-primary !px-6 !py-3 !text-[14px]" onClick={reviewLatestRun}>Review latest run →</button>
              </div>
            </div>
            {checksExplained && (
              <div className="mt-4 rounded-xl border border-edge/60 bg-obsidian/50 px-4 py-3 text-[12.5px] text-muted leading-relaxed" role="note">
                Privacy means sensitive invoice and message text must not leave the computer. Accuracy means interrupted work should stay connected as one task. Advanced scores are available below for reviewers, but you do not need them for the main decision.
              </div>
            )}
          </section>

          <section className="grid grid-cols-1 xl:grid-cols-2 gap-4" aria-label="Plain English quality proof">
            <div className={`panel p-6 ${privacyReady ? "border-pass/25" : "border-pii/40"}`}>
              <div className="flex items-start justify-between gap-3 mb-5">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Check 1 of 2</div>
                  <h2 className="text-[22px] font-semibold mt-1">Privacy check</h2>
                </div>
                <span className={`badge ${privacyReady ? "badge-pass" : "badge-pii"}`}>{privacyReady ? "Passed with zero leaks" : "Needs attention"}</span>
              </div>
              <blockquote className="rounded-xl border border-edge/60 bg-obsidian/50 px-4 py-4 text-[15px] leading-relaxed">
                {privacyReady
                  ? "“No sensitive invoice or message text left this computer in the latest run.”"
                  : "“At least one private-detail check did not pass, so do not trust this release yet.”"}
              </blockquote>
              <div className="space-y-3 mt-5 text-[13px]">
                <div className="flex items-center justify-between gap-4"><span className="text-muted">Private detail leakage</span><span className={`font-mono font-semibold ${privacyReady ? "text-pass" : "text-pii"}`}>{latestRun ? leakageLabel(latestRunLeakage) : "not reported"}</span></div>
                <div className="flex items-center justify-between gap-4"><span className="text-muted">Required gate</span><span className="font-mono">must be zero</span></div>
                <div className="flex items-center justify-between gap-4"><span className="text-muted">Latest run</span><span className="font-mono text-[11px]">{latestRun ? new Date(latestRun.created_at).toLocaleString() : "not reported"}</span></div>
              </div>
              <p className="text-[11.5px] text-muted mt-5 flex gap-2"><span className="text-pass" aria-hidden="true">✓</span>Redaction happens on the device before files or summaries are saved.</p>
            </div>

            <div className={`panel p-6 ${accuracyReady ? "border-pass/25" : "border-pii/40"}`}>
              <div className="flex items-start justify-between gap-3 mb-5">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Check 2 of 2</div>
                  <h2 className="text-[22px] font-semibold mt-1">Accuracy check</h2>
                </div>
                <span className={`badge ${accuracyReady ? "badge-pass" : "badge-pii"}`}>{accuracyReady ? "High confidence pass" : "Needs attention"}</span>
              </div>
              <blockquote className="rounded-xl border border-edge/60 bg-obsidian/50 px-4 py-4 text-[15px] leading-relaxed">
                {accuracyReady
                  ? "“Context-aware stitching kept interrupted work together better than time-only.”"
                  : "“Context-aware stitching is not yet clearly better than time-only, so review the technical results.”"}
              </blockquote>
              <div className="space-y-3 mt-5 text-[13px]">
                <div className="flex items-center justify-between gap-4"><span className="text-muted">Context-aware accuracy</span><span className={`font-mono font-semibold ${latestRunHybrid >= 0.8 ? "text-pass" : "text-pii"}`}>{percentLabel(latestRunHybrid)}</span></div>
                <div className="flex items-center justify-between gap-4"><span className="text-muted">Time-only accuracy</span><span className="font-mono">{percentLabel(latestRunNaive)}</span></div>
                <div className="flex items-center justify-between gap-4"><span className="text-muted">Improvement</span><span className={`font-mono font-semibold ${latestRunHybrid > latestRunNaive + 0.15 ? "text-pass" : "text-bottleneck"}`}>{Math.round(latestRunImprovement * 100)} points</span></div>
              </div>
              <p className="text-[11.5px] text-muted mt-5 flex gap-2"><span className="text-pass" aria-hidden="true">✓</span>Window switches and interruptions are stitched into one coherent work story.</p>
            </div>
          </section>

          <section className="panel px-5 md:px-6 py-5" aria-label="Recent stability">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <span className="text-telemetry" aria-hidden="true">▦</span>
                <h2 className="text-[16px] font-semibold">Recent stability streak</h2>
                <span className="text-[12px] text-muted">Latest saved runs, newest first</span>
              </div>
              <span className={`badge ${privacyReady && accuracyReady ? "badge-pass" : "badge-warn"}`}>{privacyReady && accuracyReady ? "verified on-device" : "review required"}</span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
              {runs.slice(0, 7).map((run, index) => {
                const hybrid = run.metrics.hybrid_bcubed_f1 ?? 0;
                const naive = run.metrics.naive_bcubed_f1 ?? 1;
                const improvement = hybrid - naive;
                const pass = (run.metrics.pii_leakage_rate ?? 1) === 0 && hybrid >= 0.8 && hybrid > naive + 0.15;
                return (
                  <div key={run.id} className="rounded-xl border border-edge/60 bg-obsidian/50 p-3">
                    <div className="flex items-center justify-between gap-2 text-[11px]"><span className="text-muted">{index === 0 ? "Today" : `Run ${index + 1}`}</span><span className={pass ? "text-pass" : "text-pii"}>{pass ? "Pass" : "Fail"}</span></div>
                    <div className="progress-track mt-3"><div className={`progress-fill ${pass ? "" : "!bg-pii"}`} style={{ width: pass ? "100%" : "38%" }} /></div>
                    <div className="font-mono text-[9.5px] text-muted mt-2">leaks {leakageLabel(run.metrics.pii_leakage_rate ?? 1)} · accuracy {percentLabel(hybrid)} · improvement {Math.round(improvement * 100)} pts</div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="panel px-5 py-4" role="note">
            <p className="text-[12.5px] text-muted"><span className="font-semibold text-ink">Automatic safety guarantee:</span> if any check ever fails, RitualLens should not be trusted for release until the failing privacy or accuracy result is fixed.</p>
          </section>
        </>
      )}

      <details id="advanced-quality-proof" open={advancedOpen} onToggle={(e) => setAdvancedOpen(e.currentTarget.open)} className="panel p-4 md:p-5 group scroll-mt-24">
        <summary className="cursor-pointer list-none flex items-center justify-between gap-4 min-h-11">
          <span>
            <span className="block text-[14px] font-semibold">Show advanced metrics</span>
            <span className="block text-[11.5px] text-muted mt-0.5">Automatic quality gate, detailed scores, history, benchmark controls, and run comparison.</span>
          </span>
          <span className="text-telemetry transition-transform group-open:rotate-180" aria-hidden="true">⌄</span>
        </summary>
        <div className="pt-4 space-y-4">
      {/* KPI scorecard */}
      {hasRuns && (
      <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
        {METRIC_LABELS.map((m) => {
          const values = latest.map((r) => r.metrics[m.key]).filter((v) => v != null);
          const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
          const naiveValues = latest.map((r) => r.metrics.naive_bcubed_f1).filter((v) => v != null);
          const naiveAvg = naiveValues.length ? naiveValues.reduce((a, b) => a + b, 0) / naiveValues.length : 0;
          const bad = m.key === "pii_leakage_rate" ? avg > 0 : m.key === "hybrid_bcubed_f1" ? avg < 0.8 : false;
          const caption = metricCaption(m.key, avg, naiveAvg);
          return (
            <div key={m.key} className="panel px-3.5 py-3">
              <div className={`text-xl font-semibold font-mono ${bad ? "text-pii" : m.key === "pii_leakage_rate" || m.key === "hybrid_bcubed_f1" ? "text-pass" : ""}`}>
                {m.fmt ? m.fmt(avg) : avg.toFixed(2)}
              </div>
              <div className="text-[10.5px] text-muted mt-0.5">{m.label}</div>
              {caption && <div className="text-[9.5px] text-muted/75 mt-1 leading-snug">{caption}</div>}
              {m.gate && <div className="text-[9.5px] font-mono text-muted/60 mt-0.5">gate: {m.gate}</div>}
            </div>
          );
        })}
      </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-4">
        {/* history chart */}
        <div className="panel p-4">
          <h3 className="text-[13px] font-semibold font-mono text-telemetry mb-2">Quality history — context-aware vs time-only accuracy</h3>
          <p className="text-[11.5px] text-muted leading-relaxed mb-3">{bootError && chartData.length === 0 ? "Quality history is unavailable because the saved results did not load." : chartSummary}</p>
          {chartData.length > 0 ? (
            <>
              <div className="h-64" role="img" aria-label={chartSummary}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid stroke="#27272a" strokeDasharray="3 3" />
                    <XAxis dataKey="t" tick={{ fill: "#a1a1aa", fontSize: 9 }} interval={Math.max(0, Math.floor(chartData.length / 8) - 1)} angle={-14} textAnchor="end" height={36} />
                    <YAxis domain={[0, 1]} tick={{ fill: "#a1a1aa", fontSize: 10 }} tickFormatter={(v) => `${Math.round(Number(v) * 100)}%`} />
                    <Tooltip contentStyle={{ background: "#111113", border: "1px solid #27272a", fontSize: 11 }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line type="monotone" dataKey="hybrid" stroke="#10B981" strokeWidth={2} dot={false} name="context-aware accuracy" />
                    <Line type="monotone" dataKey="naive" stroke="#EF4444" strokeWidth={1.5} dot={false} name="time-only accuracy" />
                    <Line type="monotone" dataKey="dl" stroke="#06B6D4" strokeWidth={1.5} dot={false} strokeDasharray="4 3" name="step-order similarity" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <details className="mt-3">
                <summary className="cursor-pointer text-[11.5px] font-medium text-telemetry min-h-11 flex items-center">Read quality history as a table</summary>
                <div className="overflow-x-auto scrollthin -mx-1 px-1 focus:outline-none focus:ring-1 focus:ring-telemetry" tabIndex={0} role="region" aria-label="Quality history table">
                  <table className="w-full min-w-[430px] text-[10.5px] font-mono">
                    <caption className="text-left text-muted pb-2">Saved quality runs in the same order as the chart</caption>
                    <thead>
                      <tr className="text-muted text-left border-b border-edge">
                        <th className="py-1.5 pr-3 font-medium">Run</th>
                        <th className="py-1.5 pr-3 font-medium">Context-aware</th>
                        <th className="py-1.5 pr-3 font-medium">Time-only</th>
                        <th className="py-1.5 pr-1 font-medium">Step-order match</th>
                      </tr>
                    </thead>
                    <tbody>
                      {chartData.map((row) => (
                        <tr key={row.t} className="border-b border-edge/40">
                          <td className="py-1.5 pr-3 text-muted">{row.t}</td>
                          <td className="py-1.5 pr-3">{Number.isFinite(row.hybrid) ? percentLabel(row.hybrid) : "not reported"}</td>
                          <td className="py-1.5 pr-3">{Number.isFinite(row.naive) ? percentLabel(row.naive) : "not reported"}</td>
                          <td className="py-1.5 pr-1">{Number.isFinite(row.dl) ? percentLabel(row.dl) : "not reported"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          ) : (
            <div className="min-h-40 flex items-center rounded-md border border-dashed border-edge px-4 py-6" role="status">
              <p className="text-[12px] text-muted leading-relaxed">
                {bootError ? "Quality history cannot be shown until the saved results load successfully." : "No quality runs are saved yet. The chart will appear after the first successful check; until then there are no scores to report."}
              </p>
            </div>
          )}
        </div>

        {/* Run a quality check */}
        <div className="panel p-4">
          <h3 className="text-[13px] font-semibold font-mono text-telemetry mb-3">Run a quality check</h3>
          <div className="space-y-3">
            <div>
              <label htmlFor="eval-dataset-select" className="text-[10px] font-mono text-muted uppercase block mb-1">Example data</label>
              <select id="eval-dataset-select" value={datasetId} onChange={(e) => setDatasetId(e.target.value)} disabled={datasets.length === 0} className="w-full bg-obsidian border border-edge rounded-md px-2.5 py-1.5 min-h-11 text-[12px]">
                {datasets.length === 0 && <option value="">No examples available</option>}
                {datasets.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="eval-gap-slider" className="text-[10px] font-mono text-muted uppercase block mb-1">Pause before splitting — {gap}s</label>
              <input id="eval-gap-slider" type="range" min={30} max={600} step={10} value={gap} onChange={(e) => setGap(Number(e.target.value))} className="h-11 w-full accent-cyan-500" />
            </div>
            <div>
              <label htmlFor="eval-threshold-slider" className="text-[10px] font-mono text-muted uppercase block mb-1">Confidence needed to link work — {Math.round(threshold * 100)}%</label>
              <input id="eval-threshold-slider" type="range" min={0.6} max={0.92} step={0.01} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className="h-11 w-full accent-cyan-500" />
            </div>
            <button className="btn btn-primary w-full justify-center min-h-11" onClick={runExperiment} disabled={busy || !datasetId}>
              {busy ? "checking quality…" : evalSettingsStale ? "Apply new settings and rerun benchmark" : "Run quality benchmark"}
            </button>
            {evalSettingsStale && (
              <p className="text-[11px] text-amber-300" role="status">
                The controls changed after the latest result below, so that result no longer matches the current settings.
              </p>
            )}
            {runError && (
              <div className="panel !bg-obsidian border-pii/35 p-3 text-[11.5px]" role="alert">
                <span className="text-pii font-medium">The quality check did not finish.</span>
                <span className="text-muted"> Nothing was changed. {runError}</span>
              </div>
            )}
            {fresh && (
              <div role={fresh.gates.pass ? "status" : "alert"} className={`panel !bg-obsidian p-3 font-mono text-[11.5px] ${fresh.gates.pass ? "text-pass" : "text-pii"}`}>
                quality checks {fresh.gates.pass ? "passed" : "failed"} · context-aware {Math.round((fresh.metrics.hybrid_bcubed_f1 ?? 0) * 100)}% vs time-only {Math.round((fresh.metrics.naive_bcubed_f1 ?? 0) * 100)}%
                {fresh.gates.failures.map((f) => (
                  <div key={f} className="text-pii text-[10.5px]">{f}</div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* CI gate visualization */}
      {hasRuns && (
      <div className="panel p-4">
        <h3 className="text-[13px] font-semibold font-mono text-telemetry mb-2.5">Automatic quality gate — checked before every release</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 font-mono text-[11.5px]">
          {gateCards.map((g) => (
            <div key={g.rule} className={`panel !bg-obsidian px-3.5 py-3 border ${g.ok ? "border-pass/25" : "border-pii/45"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">{g.rule}</span>
                <span className={`badge ${g.ok ? "badge-pass" : "badge-pii"} !text-[9px]`}>{g.ok ? "PASS" : "FAIL"}</span>
              </div>
              <div className="mt-2 text-[19px]">{g.display}</div>
              <div className="text-muted mt-1">worst result across {latest.length} examples · {g.threshold}</div>
            </div>
          ))}
        </div>
      </div>
      )}

      {/* regression inspector */}
      <div className="panel p-4">
        <h3 className="text-[13px] font-semibold font-mono text-telemetry mb-3">Compare two quality runs</h3>
        {!hasRuns ? (
          <div className="rounded-md border border-dashed border-edge px-4 py-5" role="status">
            <p className="text-[12px] text-muted leading-relaxed">{bootError ? "Saved quality runs cannot be compared until they load successfully." : "No saved quality runs are available to compare yet. Run the first quality check above, then choose two runs here."}</p>
          </div>
        ) : (
        <div className="flex gap-3 mb-3 flex-wrap">
          {[0, 1].map((slot) => {
            const selectId = slot === 0 ? "compare-run-a" : "compare-run-b";
            return (
              <div key={slot} className="min-w-[220px] flex-1 sm:flex-none">
                <label htmlFor={selectId} className="text-[10px] font-mono text-muted uppercase block mb-1">
                  Run {slot === 0 ? "A" : "B"} {slot === 0 ? "— starting point" : "— comparison"}
                </label>
                <select
                  id={selectId}
                  value={compare[slot] ?? ""}
                  onChange={(e) => {
                    const next: [string | null, string | null] = [...compare];
                    next[slot] = e.target.value || null;
                    setCompare(next);
                  }}
                  className="bg-obsidian border border-edge rounded-md px-2.5 py-1.5 min-h-11 text-[11.5px] font-mono w-full sm:max-w-[340px]"
                >
                  <option value="">choose a run…</option>
                  {runs.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label} · {new Date(r.created_at).toLocaleString()} · accuracy {Math.round((r.metrics.hybrid_bcubed_f1 ?? 0) * 100)}%
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
        )}
        {runA && runB && (
          <div className="overflow-x-auto scrollthin -mx-1 px-1 focus:outline-none focus:ring-1 focus:ring-telemetry" tabIndex={0} role="region" aria-label="Comparison of metrics for runs A and B" aria-live="polite">
            <table className="w-full min-w-0 sm:min-w-[540px] text-[10px] sm:text-[11px] font-mono">
              <thead>
                <tr className="text-muted text-left border-b border-edge">
                  <th className="py-1.5 pr-2 sm:pr-3 font-medium">Metric</th>
                  <th className="py-1.5 pr-2 sm:pr-3 font-medium">A</th>
                  <th className="py-1.5 pr-2 sm:pr-3 font-medium">B</th>
                  <th className="py-1.5 pr-1 font-medium text-right">Change</th>
                </tr>
              </thead>
              <tbody>
                {Object.keys(runA.metrics).map((k) => {
                  const a = runA.metrics[k];
                  const b = runB.metrics[k];
                  const d = (b ?? 0) - (a ?? 0);
                  const bad = k === "pii_leakage_rate" ? d > 0 : d < 0;
                  return (
                    <tr key={k} className="border-b border-edge/40">
                      <td className="py-1.5 pr-2 sm:pr-3 text-muted min-w-[112px] sm:min-w-[190px] break-words">{REGRESSION_METRIC_LABELS[k] ?? k.replace(/_/g, " ")}</td>
                      <td className="py-1.5 pr-2 sm:pr-3 whitespace-nowrap w-[52px] sm:w-[70px]">{typeof a === "number" ? regressionValueLabel(k, a) : "—"}</td>
                      <td className="py-1.5 pr-2 sm:pr-3 whitespace-nowrap w-[52px] sm:w-[70px]">{typeof b === "number" ? regressionValueLabel(k, b) : "—"}</td>
                      <td className={`py-1.5 pr-1 text-right whitespace-nowrap min-w-[50px] sm:min-w-[58px] ${bad ? "text-pii" : "text-pass"}`}>{regressionDeltaLabel(k, d)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="text-[10.5px] font-mono text-muted mt-2 break-words">
              settings A: pause {runA.config.inactivity_gap_seconds}s / confidence {Math.round((runA.config.stitch_threshold ?? 0) * 100)}% — settings B: pause {runB.config.inactivity_gap_seconds}s / confidence {Math.round((runB.config.stitch_threshold ?? 0) * 100)}%
            </p>
          </div>
        )}
      </div>
        </div>
      </details>
    </div>
  );
}
