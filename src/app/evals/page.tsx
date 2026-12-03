"use client";

import { useEffect, useMemo, useState } from "react";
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

const METRIC_LABELS: { metric: string; label: string; fmt?: (v: number) => string; gate?: string }[] = [
  { metric: "hybrid_bcubed_f1", label: "B-Cubed Thread F1 (Hybrid)", gate: "≥ 0.80" },
  { metric: "naive_bcubed_f1", label: "B-Cubed Thread F1 (Naive)" },
  { metric: "hybrid_boundary_f1", label: "Switch Boundary F1" },
  { metric: "hybrid_dl_similarity", label: "Sequence Similarity (DL)" },
  { metric: "hybrid_ari", label: "Pairwise ARI" },
  { metric: "variant_recall", label: "Variant Recall" },
  { metric: "schema_adherence", label: "Schema Adherence" },
  { metric: "pii_leakage_rate", label: "PII Leakage Rate", fmt: (v) => v.toFixed(3), gate: "= 0 (hard gate)" },
  { metric: "avg_latency_ms", label: "Avg Sessionize Latency (ms)", fmt: (v) => v.toFixed(1) },
];

const REGRESSION_METRIC_LABELS: Record<string, string> = {
  hybrid_bcubed_f1: "B-Cubed Thread F1 (Hybrid)",
  naive_bcubed_f1: "B-Cubed Thread F1 (Naive)",
  hybrid_bcubed_precision: "B-Cubed Precision (Hybrid)",
  naive_bcubed_precision: "B-Cubed Precision (Naive)",
  hybrid_bcubed_recall: "B-Cubed Recall (Hybrid)",
  naive_bcubed_recall: "B-Cubed Recall (Naive)",
  hybrid_boundary_f1: "Switch Boundary F1",
  naive_boundary_f1: "Switch Boundary F1 (Naive)",
  hybrid_dl_similarity: "Sequence Similarity (DL)",
  naive_dl_similarity: "Sequence Similarity (DL · Naive)",
  hybrid_ari: "Pairwise ARI",
  naive_ari: "Pairwise ARI (Naive)",
  variant_recall: "Variant Recall",
  schema_adherence: "Schema Adherence",
  pii_leakage_rate: "PII Leakage Rate",
  avg_latency_ms: "Avg Sessionize Latency (ms)",
  marginal_cost_per_1k: "Marginal Cost per 1k Events",
};

function metricCaption(metricName: string, avg: number, naiveAvg: number): string {
  if (metricName === "hybrid_bcubed_f1") {
    return `${Math.round(avg * 100)}% accuracy reconnecting interrupted tasks vs. ${Math.round(naiveAvg * 100)}% with naive time-gaps`;
  }
  if (metricName === "naive_bcubed_f1") return "Baseline accuracy when work is split only by inactivity gaps";
  if (metricName === "hybrid_boundary_f1") return "How accurately app and thread switches are detected";
  if (metricName === "hybrid_dl_similarity") return "How closely reconstructed step order matches the real workflow";
  if (metricName === "hybrid_ari") return "How often pairs of events are grouped into the correct thread";
  if (metricName === "variant_recall") return "Share of real workflow variants discovered instead of forced into one path";
  if (metricName === "schema_adherence") return "Share of telemetry rows that satisfy the canonical ingestion contract";
  if (metricName === "pii_leakage_rate") return "Sensitive data detected after local redaction — this must stay at zero";
  if (metricName === "avg_latency_ms") return "Average database time to reconstruct sessions; lower is faster";
  return "";
}

export default function EvalsPage() {
  const [runs, setRuns] = useState<EvalRun[]>([]);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [datasetId, setDatasetId] = useState("");
  const [gap, setGap] = useState(180);
  const [threshold, setThreshold] = useState(0.74);
  const [busy, setBusy] = useState(false);
  const [compare, setCompare] = useState<[string | null, string | null]>([null, null]);
  const [fresh, setFresh] = useState<null | { metrics: Record<string, number>; gates: { pass: boolean; failures: string[] } }>(null);
  const [booting, setBooting] = useState(true);

  async function load() {
    const res = await fetch("/api/bootstrap", { cache: "no-store" });
    const json = await res.json();
    setRuns(json.evalRuns ?? []);
    setDatasets(json.datasets ?? []);
    if (json.datasets?.length) setDatasetId((cur) => cur || json.datasets[0].id);
    setCompare((cur) => cur[0] || cur[1] ? cur : [json.evalRuns?.[1]?.id ?? json.evalRuns?.[0]?.id ?? null, json.evalRuns?.[0]?.id ?? null]);
    setBooting(false);
  }
  useEffect(() => {
    load();
  }, []);

  const latest = useMemo(() => {
    const byDataset = new Map<string, EvalRun>();
    for (const r of runs) if (!byDataset.has(r.dataset_id)) byDataset.set(r.dataset_id, r);
    return [...byDataset.values()];
  }, [runs]);

  async function runExperiment() {
    if (!datasetId) return;
    setBusy(true);
    setFresh(null);
    try {
      const res = await fetch("/api/evals/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ dataset_id: datasetId, inactivity_gap_seconds: gap, stitch_threshold: threshold, label: "ui-experiment" }),
      });
      const json = await res.json();
      if (res.ok) {
        setFresh(json);
        await load();
      }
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

  const runA = runs.find((r) => r.id === compare[0]);
  const runB = runs.find((r) => r.id === compare[1]);
  const gateCards = [
    {
      rule: "PII leakage",
      measured: Math.max(0, ...latest.map((r) => r.metrics.pii_leakage_rate ?? 1)),
      threshold: "= 0",
      ok: latest.length > 0 && latest.every((r) => (r.metrics.pii_leakage_rate ?? 1) === 0),
    },
    {
      rule: "hybrid B-Cubed F1",
      measured: Math.min(1, ...latest.map((r) => r.metrics.hybrid_bcubed_f1 ?? 0)),
      threshold: "≥ 0.80",
      ok: latest.length > 0 && latest.every((r) => (r.metrics.hybrid_bcubed_f1 ?? 0) >= 0.8),
    },
    {
      rule: "lift over naive",
      measured: Math.min(1, ...latest.map((r) => (r.metrics.hybrid_bcubed_f1 ?? 0) - (r.metrics.naive_bcubed_f1 ?? 1))),
      threshold: "> +0.15",
      ok: latest.length > 0 && latest.every((r) => !((r.metrics.hybrid_bcubed_f1 ?? 0) <= (r.metrics.naive_bcubed_f1 ?? 1) + 0.15)),
    },
  ];

  if (booting) {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-20" />)}</div>
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-4"><div className="skeleton h-72" /><div className="skeleton h-72" /></div>
        <div className="skeleton h-36" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* KPI scorecard */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        {METRIC_LABELS.map((m) => {
          const values = latest.map((r) => r.metrics[m.metric]).filter((v) => v != null);
          const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
          const naiveValues = latest.map((r) => r.metrics.naive_bcubed_f1).filter((v) => v != null);
          const naiveAvg = naiveValues.length ? naiveValues.reduce((a, b) => a + b, 0) / naiveValues.length : 0;
          const bad = m.metric === "pii_leakage_rate" ? avg > 0 : m.metric === "hybrid_bcubed_f1" ? avg < 0.8 : false;
          const caption = metricCaption(m.metric, avg, naiveAvg);
          return (
            <div key={m.metric} className="panel px-3.5 py-3">
              <div className={`text-xl font-semibold font-mono ${bad ? "text-pii" : m.metric === "pii_leakage_rate" || m.metric === "hybrid_bcubed_f1" ? "text-pass" : ""}`}>
                {m.fmt ? m.fmt(avg) : avg.toFixed(2)}
              </div>
              <div className="text-[10.5px] text-muted mt-0.5">{m.label}</div>
              {caption && <div className="text-[9.5px] text-muted/75 mt-1 leading-snug">{caption}</div>}
              {m.gate && <div className="text-[9.5px] font-mono text-muted/60 mt-0.5">gate: {m.gate}</div>}
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-4">
        {/* history chart */}
        <div className="panel p-4">
          <h3 className="text-[13px] font-semibold font-mono text-telemetry mb-3">eval history — hybrid vs naive B-Cubed F1</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData}>
                <CartesianGrid stroke="#27272a" strokeDasharray="3 3" />
                <XAxis dataKey="t" tick={{ fill: "#a1a1aa", fontSize: 9 }} interval={Math.max(0, Math.floor(chartData.length / 8) - 1)} angle={-14} textAnchor="end" height={36} />
                <YAxis domain={[0, 1]} tick={{ fill: "#a1a1aa", fontSize: 10 }} />
                <Tooltip contentStyle={{ background: "#111113", border: "1px solid #27272a", fontSize: 11 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line type="monotone" dataKey="hybrid" stroke="#10B981" strokeWidth={2} dot={false} name="hybrid B-Cubed F1" />
                <Line type="monotone" dataKey="naive" stroke="#EF4444" strokeWidth={1.5} dot={false} name="naive B-Cubed F1" />
                <Line type="monotone" dataKey="dl" stroke="#06B6D4" strokeWidth={1.5} dot={false} strokeDasharray="4 3" name="DL sequence sim" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* experiment runner */}
        <div className="panel p-4">
          <h3 className="text-[13px] font-semibold font-mono text-telemetry mb-3">experiment runner</h3>
          <div className="space-y-3">
            <div>
              <label className="text-[10px] font-mono text-muted uppercase block mb-1">dataset</label>
              <select value={datasetId} onChange={(e) => setDatasetId(e.target.value)} className="w-full bg-obsidian border border-edge rounded-md px-2.5 py-1.5 text-[12px]">
                {datasets.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[10px] font-mono text-muted uppercase block mb-1">inactivity gap — {gap}s (30–600)</label>
              <input type="range" min={30} max={600} step={10} value={gap} onChange={(e) => setGap(Number(e.target.value))} className="w-full accent-cyan-500" />
            </div>
            <div>
              <label className="text-[10px] font-mono text-muted uppercase block mb-1">stitch threshold — {threshold.toFixed(2)} (0.60–0.92)</label>
              <input type="range" min={0.6} max={0.92} step={0.01} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className="w-full accent-cyan-500" />
            </div>
            <button className="btn btn-primary w-full justify-center" onClick={runExperiment} disabled={busy || !datasetId}>
              {busy ? "running eval…" : "Run Evaluation Benchmark"}
            </button>
            {fresh && (
              <div className={`panel !bg-obsidian p-3 font-mono text-[11.5px] ${fresh.gates.pass ? "text-pass" : "text-pii"}`}>
                gates {fresh.gates.pass ? "PASS" : "FAIL"} · hybrid {fresh.metrics.hybrid_bcubed_f1?.toFixed(3)} vs naive {fresh.metrics.naive_bcubed_f1?.toFixed(3)}
                {fresh.gates.failures.map((f) => (
                  <div key={f} className="text-pii text-[10.5px]">{f}</div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* CI gate visualization */}
      <div className="panel p-4">
        <h3 className="text-[13px] font-semibold font-mono text-telemetry mb-2.5">CI gate — enforced by npm run eval:ci + GitHub Actions</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 font-mono text-[11.5px]">
          {gateCards.map((g) => (
            <div key={g.rule} className={`panel !bg-obsidian px-3.5 py-3 border ${g.ok ? "border-pass/25" : "border-pii/45"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">{g.rule}</span>
                <span className={`badge ${g.ok ? "badge-pass" : "badge-pii"} !text-[9px]`}>{g.ok ? "PASS" : "FAIL"}</span>
              </div>
              <div className="mt-2 text-[19px]">{g.measured.toFixed(3)}</div>
              <div className="text-muted mt-1">worst measured across {latest.length} datasets · threshold {g.threshold}</div>
            </div>
          ))}
        </div>
      </div>

      {/* regression inspector */}
      <div className="panel p-4">
        <h3 className="text-[13px] font-semibold font-mono text-telemetry mb-3">regression inspector — compare two runs</h3>
        <div className="flex gap-3 mb-3 flex-wrap">
          {[0, 1].map((slot) => (
            <select
              key={slot}
              value={compare[slot] ?? ""}
              onChange={(e) => {
                const next: [string | null, string | null] = [...compare];
                next[slot] = e.target.value || null;
                setCompare(next);
              }}
              className="bg-obsidian border border-edge rounded-md px-2.5 py-1.5 text-[11.5px] font-mono max-w-[340px]"
            >
              <option value="">run {slot === 0 ? "A" : "B"}…</option>
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label} · {new Date(r.created_at).toLocaleString()} · F1 {r.metrics.hybrid_bcubed_f1?.toFixed(3)}
                </option>
              ))}
            </select>
          ))}
        </div>
        {runA && runB && (
          <div className="overflow-x-auto scrollthin -mx-1 px-1">
            <table className="w-full min-w-0 sm:min-w-[540px] text-[10px] sm:text-[11px] font-mono">
              <thead>
                <tr className="text-muted text-left border-b border-edge">
                  <th className="py-1.5 pr-2 sm:pr-3 font-medium">Metric</th>
                  <th className="py-1.5 pr-2 sm:pr-3 font-medium">A</th>
                  <th className="py-1.5 pr-2 sm:pr-3 font-medium">B</th>
                  <th className="py-1.5 pr-1 font-medium text-right">Δ</th>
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
                      <td className="py-1.5 pr-2 sm:pr-3 whitespace-nowrap w-[52px] sm:w-[70px]">{typeof a === "number" ? a.toFixed(3) : "—"}</td>
                      <td className="py-1.5 pr-2 sm:pr-3 whitespace-nowrap w-[52px] sm:w-[70px]">{typeof b === "number" ? b.toFixed(3) : "—"}</td>
                      <td className={`py-1.5 pr-1 text-right whitespace-nowrap min-w-[50px] sm:min-w-[58px] ${bad ? "text-pii" : "text-pass"}`}>{d >= 0 ? "+" : ""}{d.toFixed(3)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="text-[10.5px] font-mono text-muted mt-2 break-words">
              config A: gap {runA.config.inactivity_gap_seconds}s / thr {runA.config.stitch_threshold} — config B: gap {runB.config.inactivity_gap_seconds}s / thr {runB.config.stitch_threshold}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
