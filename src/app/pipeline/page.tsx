"use client";

import { useEffect, useState } from "react";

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
  trigger: "#10B981",
  terminal: "#06B6D4",
  interruption: "#A1A1AA",
  step: "#F59E0B",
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
  const [busy, setBusy] = useState(false);
  const [sqlOpen, setSqlOpen] = useState<"naive" | "hybrid" | null>(null);
  const [chaos, setChaos] = useState({ interleaving: 0.3, pii: "medium", noise: "low" });
  const [chaosBusy, setChaosBusy] = useState(false);
  const [chaosResult, setChaosResult] = useState<string | null>(null);
  const [expandedTrace, setExpandedTrace] = useState<string | null>(null);
  const [tourHighlight, setTourHighlight] = useState(false);

  useEffect(() => {
    fetch("/api/bootstrap", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        setDatasets(j.datasets ?? []);
        if (j.datasets?.length) setDatasetId((cur) => cur || j.datasets[0].id);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (sessionStorage.getItem("rituallens:tour:pipeline") !== "1") return;
    let clearTimer: number | undefined;
    const scrollTimer = window.setTimeout(() => {
      sessionStorage.removeItem("rituallens:tour:pipeline");
      setTourHighlight(true);
      document.getElementById("hybrid-sessionizer-panel")?.scrollIntoView({ behavior: "smooth", block: "center" });
      clearTimer = window.setTimeout(() => setTourHighlight(false), 9000);
    }, 500);
    return () => {
      window.clearTimeout(scrollTimer);
      if (clearTimer) window.clearTimeout(clearTimer);
    };
  }, []);

  useEffect(() => {
    if (!tourHighlight || !result?.hybrid) return;
    document.getElementById("hybrid-sessionizer-panel")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [tourHighlight, result?.hybrid]);

  async function rerun() {
    if (!datasetId) return;
    setBusy(true);
    try {
      const res = await fetch("/api/sessionize", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ dataset_id: datasetId, method: "both", inactivity_gap_seconds: gap, stitch_threshold: threshold }),
      });
      setResult(await res.json());
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (datasetId) rerun();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasetId]);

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
          `dataset "${json.name}" — ${json.event_count} events · naive F1 ${json.comparison.naive_f1.toFixed(3)} vs hybrid ${json.comparison.hybrid_f1.toFixed(3)} (margin +${json.comparison.margin.toFixed(3)})`
        );
        setDatasets((cur) => [...cur, { id: json.dataset_id, name: json.name, kind: "generated" }]);
        setDatasetId(json.dataset_id);
      } else {
        setChaosResult(`error: ${json.error}`);
      }
    } finally {
      setChaosBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* controls */}
      <div className="panel p-4 flex flex-wrap items-end gap-4">
        <div>
          <label className="text-[10px] font-mono text-muted uppercase block mb-1">dataset</label>
          <select
            value={datasetId}
            onChange={(e) => setDatasetId(e.target.value)}
            className="bg-obsidian border border-edge rounded-md px-2.5 py-1.5 text-[12px] outline-none focus:border-telemetry max-w-[280px]"
          >
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} {d.kind === "generated" ? "(chaos)" : ""}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-[10px] font-mono text-muted uppercase block mb-1">inactivity gap — {gap}s</label>
          <input type="range" min={30} max={600} step={10} value={gap} onChange={(e) => setGap(Number(e.target.value))} className="w-36 accent-cyan-500" />
        </div>
        <div>
          <label className="text-[10px] font-mono text-muted uppercase block mb-1">stitch threshold — {threshold.toFixed(2)}</label>
          <input type="range" min={0.6} max={0.92} step={0.01} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className="w-36 accent-cyan-500" />
        </div>
        <button className="btn btn-primary" onClick={rerun} disabled={busy || !datasetId}>
          {busy ? "running…" : "Re-run naive + hybrid"}
        </button>
        {result && (
          <span className="font-mono text-[11px] text-muted">
            naive {result.naive?.latencyMs}ms / {result.naive?.rowCount} sessions · hybrid {result.hybrid?.latencyMs}ms / {result.hybrid?.rowCount} sessions
          </span>
        )}
      </div>

      {/* chaos generator */}
      <div className="panel p-4">
        <div className="text-[12px] font-mono text-telemetry mb-2.5">synthetic chaos generator</div>
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label className="text-[10px] font-mono text-muted uppercase block mb-1">interleaving — {Math.round(chaos.interleaving * 100)}%</label>
            <input type="range" min={0} max={0.6} step={0.05} value={chaos.interleaving} onChange={(e) => setChaos({ ...chaos, interleaving: Number(e.target.value) })} className="w-32 accent-cyan-500" />
          </div>
          <div>
            <label className="text-[10px] font-mono text-muted uppercase block mb-1">pii density</label>
            <select value={chaos.pii} onChange={(e) => setChaos({ ...chaos, pii: e.target.value })} className="bg-obsidian border border-edge rounded-md px-2 py-1.5 text-[12px]">
              <option>low</option>
              <option>medium</option>
              <option>high</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] font-mono text-muted uppercase block mb-1">ui noise / typos</label>
            <select value={chaos.noise} onChange={(e) => setChaos({ ...chaos, noise: e.target.value })} className="bg-obsidian border border-edge rounded-md px-2 py-1.5 text-[12px]">
              <option>low</option>
              <option>high</option>
            </select>
          </div>
          <button className="btn btn-primary" onClick={generateChaos} disabled={chaosBusy}>
            {chaosBusy ? "Generating chaos dataset…" : "Generate chaos dataset"}
          </button>
        </div>
        {chaosResult && <p className="font-mono text-[11.5px] text-pass mt-2.5">{chaosResult}</p>}
      </div>

      {busy && !result && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {[0, 1].map((i) => (
            <div key={i} className="panel p-4">
              <div className="skeleton h-4 w-56 mb-4" />
              {[0, 1, 2, 3, 4].map((j) => <div key={j} className="skeleton h-11 w-full mb-2" />)}
            </div>
          ))}
        </div>
      )}

      {/* side-by-side swimlanes */}
      {result?.naive && result?.hybrid && (
        <section className="space-y-3" aria-label="Visual session swimlanes">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <h2 className="text-[12px] font-mono uppercase tracking-[0.14em] text-muted">visual session swimlanes</h2>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[9px] font-mono text-muted/80">
              <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm" style={{ background: "#06B6D4" }} />trigger</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm" style={{ background: "#8b8b94" }} />ERP step</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm" style={{ background: "#F59E0B" }} />spreadsheet</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm" style={{ background: "#71717a" }} />comms</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm" style={{ background: "#10B981" }} />terminal</span>
            </div>
          </div>
          {tourHighlight && (
            <div className="panel border-telemetry/45 px-3.5 py-2.5 text-[12px] text-muted leading-relaxed">
              <span className="text-telemetry font-medium">Guided tour:</span> Hybrid SQL uses redacted entity anchors and on-device embeddings to stitch Slack interruptions back into the invoice workflow instead of splitting work at every time gap.
            </div>
          )}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {(["naive", "hybrid"] as const).map((method) => {
              const r = result[method]!;
              return (
                <div
                  key={method}
                  id={method === "hybrid" ? "hybrid-sessionizer-panel" : undefined}
                  className={`panel p-4 min-w-0 ${tourHighlight && method === "hybrid" ? "ring-1 ring-telemetry/70 shadow-[0_0_24px_rgba(6,182,212,0.18)]" : ""}`}
                >
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-[13px] font-semibold font-mono">
                      {method === "naive" ? "naive — contiguous time-gap fragments" : "hybrid — reconstructed non-contiguous threads"}
                    </h3>
                    <button className="btn !px-2 !py-1 !text-[10.5px]" onClick={() => setSqlOpen(sqlOpen === method ? null : method)}>
                      exact SQL {sqlOpen === method ? "▾" : "▸"}
                    </button>
                  </div>
                  {sqlOpen === method && (
                    <div className="mb-3">
                      <pre className="sqlblock panel !bg-obsidian p-3 max-h-72 overflow-y-auto scrollthin">{r.sql}</pre>
                      <p className="text-[10.5px] font-mono text-muted mt-1.5">
                        latency {r.latencyMs}ms · {r.rowCount} rows · {result.hnsw_mode} · {result.iterative_scan}
                      </p>
                    </div>
                  )}
                  <div className="space-y-1 max-h-[440px] overflow-y-auto scrollthin">
                    {r.sessions.map((s) => {
                      const kind = actionKind(s.trace_text);
                      const durMin = Math.round((new Date(s.end_ts).getTime() - new Date(s.start_ts).getTime()) / 60000);
                      const rowKey = `${s.session_key}:${s.actor_id}`;
                      const expanded = expandedTrace === rowKey;
                      return (
                        <div
                          key={rowKey}
                          role="button"
                          tabIndex={0}
                          aria-expanded={expanded}
                          className="group flex items-start gap-2.5 bg-obsidian rounded-md px-2.5 py-1.5 cursor-pointer border border-transparent hover:border-edge focus:outline-none focus:border-telemetry"
                          onClick={() => setExpandedTrace(expanded ? null : rowKey)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setExpandedTrace(expanded ? null : rowKey);
                            }
                          }}
                        >
                          <span className="w-1.5 h-1.5 rounded-full shrink-0 mt-2" style={{ background: KIND_COLORS[kind] }} />
                          <div className="min-w-0 flex-1">
                            <TimelineLane trace={s.trace_text} />
                            <div className={`${expanded ? "block" : "hidden group-hover:block"} mt-1 text-[10px] font-mono text-muted whitespace-normal break-words leading-relaxed`}>
                              {s.trace_text.split(" > ").join(" → ")}
                            </div>
                            <div className="text-[9.5px] font-mono text-muted mt-1">{s.actor_id} · {s.event_count} event{s.event_count === 1 ? "" : "s"} · {durMin}m · key {s.session_key}</div>
                          </div>
                          <span className="badge !text-[9px] shrink-0" style={{ color: KIND_COLORS[kind] }}>{kind}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

function actionColor(action: string): string {
  if (/slack|email|escalation|evidence/.test(action)) return "#71717a";
  if (/fx_|spreadsheet/.test(action)) return "#F59E0B";
  if (/approve|submit|export|close|complete/.test(action)) return "#10B981";
  if (/queue_open|invoice_open|dispute_created|onboarding_started/.test(action)) return "#06B6D4";
  return "#8b8b94";
}

function TimelineLane({ trace }: { trace: string }) {
  const actions = trace.split(" > ").map((x) => x.trim()).filter(Boolean);
  if (actions.length === 0) return <div className="h-6 rounded bg-edge/40" />;
  const widthPct = 100 / Math.max(actions.length, 4);
  return (
    <div className="mb-1">
      <div className="flex h-6 overflow-hidden rounded-md border border-edge/60 bg-black/25" title={actions.join(" → ")}>
        {actions.slice(0, 24).map((action, i) => (
          <div
            key={`${action}-${i}`}
            className="relative h-full border-r border-black/35 last:border-r-0"
            style={{ width: `${widthPct}%`, background: `${actionColor(action)}33`, borderTop: `2px solid ${actionColor(action)}` }}
            title={action}
          >
            <span className="absolute inset-0 px-1 truncate text-[8.5px] leading-6 font-mono text-ink/75">{action.replace(/_/g, " ")}</span>
          </div>
        ))}
      </div>
      <div className="sr-only">{actions.join(" → ")}</div>
    </div>
  );
}
