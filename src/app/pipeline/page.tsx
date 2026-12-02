"use client";

import { useCallback, useEffect, useState } from "react";
import { PageIntro } from "@/components/PageIntro";
import { actionLabel } from "@/engine/clustering";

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
  trigger: "#06B6D4",
  terminal: "#10B981",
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
  const [resultSettings, setResultSettings] = useState<{ datasetId: string; gap: number; threshold: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [booting, setBooting] = useState(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [sqlOpen, setSqlOpen] = useState<"naive" | "hybrid" | null>(null);
  const [chaos, setChaos] = useState({ interleaving: 0.3, pii: "medium", noise: "low" });
  const [chaosBusy, setChaosBusy] = useState(false);
  const [chaosResult, setChaosResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [expandedTrace, setExpandedTrace] = useState<string | null>(null);
  const [showAllTraces, setShowAllTraces] = useState(false);
  const [tourHighlight, setTourHighlight] = useState(false);

  const loadBootstrap = useCallback(async () => {
    setBootstrapError(null);
    try {
      const res = await fetch("/api/bootstrap", { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as { datasets?: Dataset[]; error?: string };
      if (!res.ok) throw new Error(json.error ?? `The example data list could not be loaded (status ${res.status}).`);
      setDatasets(json.datasets ?? []);
      if (json.datasets?.length) setDatasetId((cur) => cur || json.datasets![0].id);
    } catch (e) {
      setBootstrapError(e instanceof Error ? e.message : "The example data list could not be loaded.");
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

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
    setRunError(null);
    try {
      const res = await fetch("/api/sessionize", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ dataset_id: datasetId, method: "both", inactivity_gap_seconds: gap, stitch_threshold: threshold }),
      });
      const json = (await res.json().catch(() => ({}))) as SessionizeResponse;
      if (!res.ok || json.error) {
        setRunError(json.error ?? "The comparison could not be completed.");
      } else {
        setResult(json);
        setResultSettings({ datasetId, gap, threshold });
      }
    } catch (e) {
      setRunError(e instanceof Error ? e.message : "The comparison could not be completed.");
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
      const json = await res.json().catch(() => ({}));
      if (res.ok && !json.error) {
        const hybridAccuracy = typeof json.comparison?.hybrid_f1 === "number" ? `${(json.comparison.hybrid_f1 * 100).toFixed(0)}%` : "not reported";
        const naiveAccuracy = typeof json.comparison?.naive_f1 === "number" ? `${(json.comparison.naive_f1 * 100).toFixed(0)}%` : "not reported";
        setChaosResult({
          ok: true,
          message: `created “${json.name}” with ${json.event_count} desktop actions · context-aware accuracy ${hybridAccuracy} vs time-only ${naiveAccuracy}`,
        });
        setDatasets((cur) => [...cur, { id: json.dataset_id, name: json.name, kind: "generated" }]);
        setDatasetId(json.dataset_id);
      } else {
        setChaosResult({ ok: false, message: json.error ?? "The stress-test data could not be created." });
      }
    } catch (e) {
      setChaosResult({ ok: false, message: e instanceof Error ? e.message : "The stress-test data could not be created." });
    } finally {
      setChaosBusy(false);
    }
  }

  const settingsStale = Boolean(result && resultSettings && (resultSettings.datasetId !== datasetId || resultSettings.gap !== gap || resultSettings.threshold !== threshold));

  function useContextAwareStitching() {
    if (!result && datasetId && !busy) void rerun();
    window.setTimeout(() => {
      document.getElementById("hybrid-sessionizer-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
  }

  return (
    <div className="space-y-4">
      <PageIntro step="Module / Workflow stitching" title="Stitching">
        Compare two ways of connecting interrupted work, using a simple real-world invoice example.
      </PageIntro>

      <section className="panel px-5 md:px-6 py-3" aria-label="Test scenario">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-telemetry/10 border border-telemetry/30 text-telemetry" aria-hidden="true">▣</span>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">Test scenario</div>
              <p className="text-[13px] md:text-[14px] leading-relaxed mt-0.5">
                <span className="text-telemetry font-medium">Maya</span> begins processing an urgent invoice at 2:15 PM, steps away for a 30-minute team meeting at 2:30 PM, then returns at 3:00 PM to finish and approve it.
              </p>
            </div>
          </div>
          <div className="ml-auto flex items-center gap-4 font-mono text-[11px] text-muted">
            <span>Total span: 60 mins</span>
            <span>True work: 30 mins</span>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 xl:grid-cols-2 gap-4" aria-label="Simple stitching comparison">
        <div className="panel p-4 md:p-5">
          <div className="flex items-center gap-3 mb-1">
            <h2 className="text-[21px] font-semibold">Time-only</h2>
            <span className="badge">Timer threshold</span>
          </div>
          <p className="text-[12.5px] text-muted">Relies only on clock gaps to decide when tasks end.</p>
          <div className="mt-4 space-y-3">
            <div className="rounded-xl border border-edge/60 bg-obsidian/55 px-4 py-2.5 flex items-center gap-4">
              <span className="font-mono text-[11px] text-muted w-14">2:15 PM</span>
              <span className="text-[13px] font-medium flex-1">Open vendor portal & verify PO line items</span>
              <span className="font-mono text-[10px] text-muted">15m</span>
            </div>
            <div className="text-center">
              <div className="text-[11.5px] text-muted">2:30 PM – 3:00 PM • 30-min team meeting</div>
              <div className="mt-2 inline-flex items-center gap-2 rounded-full border border-pii/30 bg-pii/10 px-3 py-1.5 text-[11px] text-pii">Gap exceeded 20m limit → task split</div>
            </div>
            <div className="rounded-xl border border-edge/60 bg-obsidian/55 px-4 py-2.5 flex items-center gap-4">
              <span className="font-mono text-[11px] text-muted w-14">3:00 PM</span>
              <span className="text-[13px] font-medium flex-1">Match receipt & submit invoice approval</span>
              <span className="font-mono text-[10px] text-muted">15m</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 mt-4">
            <div className="rounded-xl border border-edge/60 bg-obsidian/55 p-4">
              <div className="flex items-center justify-between gap-2"><span className="font-medium text-[13px]">Fragment 1</span><span className="badge badge-warn !text-[9px]">Incomplete</span></div>
              <div className="text-[11px] text-muted mt-1.5">15 mins isolated work</div>
            </div>
            <div className="rounded-xl border border-edge/60 bg-obsidian/55 p-4">
              <div className="flex items-center justify-between gap-2"><span className="font-medium text-[13px]">Fragment 2</span><span className="badge badge-warn !text-[9px]">Incomplete</span></div>
              <div className="text-[11px] text-muted mt-1.5">15 mins isolated approval</div>
            </div>
          </div>
          <p className="text-[12px] text-bottleneck mt-3"><span className="font-semibold">Result:</span> incorrectly logged as 2 unrelated tasks. Misplaces 30 minutes of context.</p>
        </div>

        <div className="panel p-4 md:p-5 border-telemetry/45 shadow-[0_0_28px_rgba(66,214,202,0.08)]">
          <div className="flex items-center gap-3 mb-1">
            <h2 className="text-[21px] font-semibold">Context-aware</h2>
            <span className="badge badge-cyan">Recommended</span>
          </div>
          <p className="text-[12.5px] text-muted">Recognizes the same task across interruptions and app switches.</p>
          <div className="mt-4 space-y-3">
            <div className="rounded-xl border border-telemetry/20 bg-telemetry/[0.045] px-4 py-2.5 flex items-center gap-4">
              <span className="font-mono text-[11px] text-telemetry w-14">2:15 PM</span>
              <span className="text-[13px] font-medium flex-1">Open vendor portal & verify PO line items</span>
              <span className="font-mono text-[10px] text-muted">15m</span>
            </div>
            <div className="pl-4 border-l-2 border-telemetry/60 ml-6 py-1">
              <div className="text-[11.5px] text-muted">2:30 PM – 3:00 PM • 30-min team meeting</div>
              <div className="mt-2 inline-flex items-center gap-2 rounded-full border border-telemetry/30 bg-telemetry/10 px-3 py-1.5 text-[11px] text-telemetry">Recognized the same invoice and vendor tab → connected across break</div>
            </div>
            <div className="rounded-xl border border-telemetry/20 bg-telemetry/[0.045] px-4 py-2.5 flex items-center gap-4">
              <span className="font-mono text-[11px] text-telemetry w-14">3:00 PM</span>
              <span className="text-[13px] font-medium flex-1">Match receipt & submit invoice approval</span>
              <span className="font-mono text-[10px] text-muted">15m</span>
            </div>
          </div>
          <div className="rounded-xl border border-pass/30 bg-pass/[0.06] p-3.5 mt-4 flex items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-[14px]">Complete invoice cycle</div>
              <div className="text-[11px] text-muted mt-1">Vendor invoice example · 30m total active work</div>
            </div>
            <span className="badge badge-pass">Complete</span>
          </div>
          <p className="text-[12px] text-pass mt-3"><span className="font-semibold">Result:</span> 1 continuous workflow. Accurate cycle time and clear audit trail.</p>
        </div>
      </section>

      <section className="panel px-5 md:px-6 py-4 border-telemetry/20" aria-label="Stitching verdict">
        <div className="flex flex-col xl:flex-row xl:items-center gap-5">
          <div className="flex gap-4 flex-1">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-telemetry/10 border border-telemetry/30 text-telemetry" aria-hidden="true">✓</span>
            <div>
              <h2 className="text-[18px] md:text-[20px] font-semibold">Verdict: context-aware keeps the whole invoice story together.</h2>
              <p className="text-[12.5px] text-muted leading-relaxed mt-1.5">
                When work gets paused by calls or breaks, context-aware stitching looks at the application window and document name so your team does not end up with fragmented reports.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 xl:justify-end">
            <button className="btn" onClick={() => document.getElementById("detailed-comparison")?.scrollIntoView({ behavior: "smooth" })}>See the detailed comparison</button>
            <button className="btn btn-primary !px-6 !py-3 !text-[14px]" onClick={useContextAwareStitching}>Use context-aware stitching →</button>
          </div>
        </div>
      </section>

      {bootstrapError && (
        <div className="panel border-pii/40 px-4 py-3" role="alert">
          <div className="text-[13px] font-medium text-pii">The example data list did not load</div>
          <p className="text-[12px] text-muted mt-1">The comparison cannot start until the examples are available. Nothing was changed.</p>
          <p className="text-[10.5px] font-mono text-muted/70 mt-2">{bootstrapError}</p>
          <button className="btn btn-primary mt-3 min-h-11" onClick={() => { setBooting(true); void loadBootstrap(); }}>
            Try loading examples again
          </button>
        </div>
      )}
      {booting && !bootstrapError && (
        <div className="panel px-4 py-3 text-[12px] text-muted" role="status">Loading example data…</div>
      )}
      {!booting && !bootstrapError && datasets.length === 0 && (
        <div className="panel px-4 py-3" role="status">
          <div className="text-[13px] font-medium text-muted">No example data is available yet</div>
          <p className="text-[12px] text-muted mt-1">Create stress-test data below or add example data before running the comparison.</p>
        </div>
      )}
      {/* controls — the comparison runs automatically; tuning is progressive disclosure */}
      <div className="panel p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0">
            <label htmlFor="pipeline-dataset-select" className="text-[10px] font-mono text-muted uppercase block mb-1">Example data</label>
            <select
              id="pipeline-dataset-select"
              value={datasetId}
              onChange={(e) => setDatasetId(e.target.value)}
              disabled={booting || datasets.length === 0}
              className="bg-obsidian border border-edge rounded-md px-2.5 py-1.5 min-h-11 text-[12px] outline-none focus:border-telemetry max-w-[280px]"
            >
              {datasets.length === 0 && <option value="">No examples available</option>}
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} {d.kind === "generated" ? "(stress test)" : ""}
                </option>
              ))}
            </select>
          </div>
          <button className="btn min-h-11" onClick={rerun} disabled={busy || !datasetId}>
            {busy ? "comparing…" : settingsStale ? "Apply new grouping" : result ? "Compare methods again" : "Compare methods"}
          </button>
          {result && (
            <span className="text-[11px] text-muted" role="status">
              time-only made {result.naive?.rowCount} pieces · context-aware made {result.hybrid?.rowCount} pieces
            </span>
          )}
          {settingsStale && (
            <span className="text-[11px] font-medium text-amber-300" role="status">
              example or grouping settings changed — results below are stale
            </span>
          )}
        </div>
        <details className="mt-3 border-t border-edge/70 pt-3">
          <summary className="cursor-pointer text-[12px] font-medium text-telemetry min-h-11 flex items-center">Adjust how work is grouped</summary>
          <div className="flex flex-wrap items-end gap-4 mt-3">
            <div>
              <label htmlFor="pipeline-gap-slider" className="text-[10px] font-mono text-muted uppercase block mb-1">Pause before splitting — {gap}s</label>
              <input id="pipeline-gap-slider" type="range" min={30} max={600} step={10} value={gap} onChange={(e) => setGap(Number(e.target.value))} className="h-11 w-36 accent-cyan-500" />
            </div>
            <div>
              <label htmlFor="pipeline-threshold-slider" className="text-[10px] font-mono text-muted uppercase block mb-1">Confidence needed to link work — {Math.round(threshold * 100)}%</label>
              <input id="pipeline-threshold-slider" type="range" min={0.6} max={0.92} step={0.01} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className="h-11 w-36 accent-cyan-500" />
            </div>
            <p className="text-[10.5px] text-muted max-w-[280px]" role="status">
              Changing these controls does not rerun the comparison. Use “Apply new grouping” when you are ready.
            </p>
          </div>
        </details>
      </div>

      <div className="panel px-4 py-3 border-telemetry/20">
        <div className="text-[12px] font-medium text-telemetry">What to look for</div>
        <p className="text-[12px] text-muted leading-relaxed mt-1">
          In the time-only column, a Slack or email pause can break one invoice task into confusing pieces. In the context-aware column, the same invoice or vendor reference helps those pieces belong together again.
        </p>
      </div>

      {runError && (
        <div className="panel border-pii/40 px-4 py-3" role="alert">
          <div className="text-[13px] font-medium text-pii">The comparison did not finish</div>
          <p className="text-[12px] text-muted mt-1">Nothing was changed. Check the example data and try again.</p>
          <p className="text-[10.5px] font-mono text-muted/70 mt-2">{runError}</p>
        </div>
      )}

      {/* chaos generator */}
      <details className="panel p-4 group">
        <summary className="cursor-pointer text-[12px] font-semibold text-telemetry min-h-11 flex items-center">Stress-test with messier real-world work</summary>
        <div className="flex flex-wrap items-end gap-4 mt-3">
          <div>
            <label htmlFor="chaos-interleaving-slider" className="text-[10px] font-mono text-muted uppercase block mb-1">App switching — {Math.round(chaos.interleaving * 100)}%</label>
            <input id="chaos-interleaving-slider" type="range" min={0} max={0.6} step={0.05} value={chaos.interleaving} onChange={(e) => setChaos({ ...chaos, interleaving: Number(e.target.value) })} className="h-11 w-32 accent-cyan-500" />
          </div>
          <div>
            <label htmlFor="chaos-pii-select" className="text-[10px] font-mono text-muted uppercase block mb-1">Sensitive text frequency</label>
            <select id="chaos-pii-select" value={chaos.pii} onChange={(e) => setChaos({ ...chaos, pii: e.target.value })} className="bg-obsidian border border-edge rounded-md px-2 py-1.5 min-h-11 text-[12px]">
              <option>low</option>
              <option>medium</option>
              <option>high</option>
            </select>
          </div>
          <div>
            <label htmlFor="chaos-noise-select" className="text-[10px] font-mono text-muted uppercase block mb-1">Messy labels and typos</label>
            <select id="chaos-noise-select" value={chaos.noise} onChange={(e) => setChaos({ ...chaos, noise: e.target.value })} className="bg-obsidian border border-edge rounded-md px-2 py-1.5 min-h-11 text-[12px]">
              <option>low</option>
              <option>high</option>
            </select>
          </div>
          <button className="btn btn-primary min-h-11" onClick={generateChaos} disabled={chaosBusy}>
            {chaosBusy ? "Creating stress-test data…" : "Create stress-test data"}
          </button>
        </div>
        {chaosResult && (
          <p
            role={chaosResult.ok ? "status" : "alert"}
            className={`font-mono text-[11.5px] mt-2.5 ${chaosResult.ok ? "text-pass" : "text-pii"}`}
          >
            {chaosResult.message}
          </p>
        )}
      </details>

      {busy && !result && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4" role="status">
          <span className="sr-only">Comparing methods…</span>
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
        <section id="detailed-comparison" className="space-y-3 scroll-mt-24" aria-label="Timeline comparison">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <h2 className="text-[12px] font-mono uppercase tracking-[0.14em] text-muted">timeline comparison</h2>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[9px] font-mono text-muted/80">
              <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm" style={{ background: "#06B6D4" }} />start</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm" style={{ background: "#8b8b94" }} />work step</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm" style={{ background: "#F59E0B" }} />spreadsheet workaround</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm" style={{ background: "#71717a" }} />messages and tickets</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm" style={{ background: "#10B981" }} />finish</span>
            </div>
          </div>
          {tourHighlight && (
            <div className="panel border-telemetry/45 px-3.5 py-2.5 text-[12px] text-muted leading-relaxed">
              <span className="text-telemetry font-medium">Guided tour:</span> RitualLens uses cleaned business references and local meaning matching to connect Slack interruptions back to the invoice work around them.
            </div>
          )}
          {settingsStale && (
            <div className="panel border-amber-400/40 px-4 py-3" role="status">
              <span className="text-[12px] font-medium text-amber-300">Settings changed.</span>
              <span className="text-[12px] text-muted"> The pieces below still use the previous grouping. Choose “Apply new grouping” to refresh them.</span>
            </div>
          )}
          <div className="panel px-4 py-3 xl:hidden" role="status">
            <div className="text-[12px] font-medium text-telemetry">Phone summary</div>
            <p className="text-[12px] text-muted leading-relaxed mt-1">
              Context-aware results are shown first on small screens. Time-only made {result.naive!.rowCount} pieces; context-aware made {result.hybrid!.rowCount} pieces.
              {result.naive!.rowCount - result.hybrid!.rowCount > 0
                ? ` Context-aware joined the same activity into ${result.naive!.rowCount - result.hybrid!.rowCount} fewer pieces.`
                : result.naive!.rowCount - result.hybrid!.rowCount < 0
                  ? ` Context-aware made ${result.hybrid!.rowCount - result.naive!.rowCount} more pieces, so compare the examples before trusting either method.`
                  : " Both methods made the same number of pieces."}
            </p>
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {(["naive", "hybrid"] as const).map((method) => {
              const r = result[method]!;
              return (
                <div
                  key={method}
                  id={method === "hybrid" ? "hybrid-sessionizer-panel" : undefined}
                  className={`panel p-4 min-w-0 ${method === "hybrid" ? "order-first xl:order-none" : "order-last xl:order-none"} ${tourHighlight && method === "hybrid" ? "ring-1 ring-telemetry/70 shadow-[0_0_24px_rgba(6,182,212,0.18)]" : ""}`}
                >
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-[13px] font-semibold font-mono">
                      {method === "naive" ? "Time-only — splits whenever work pauses" : "Context-aware — reconnects related work"}
                    </h3>
                    <button
                      className="btn !px-2 !py-1 !text-[10.5px] min-h-11"
                      onClick={() => setSqlOpen(sqlOpen === method ? null : method)}
                      aria-expanded={sqlOpen === method}
                      aria-controls={`${method}-sql-region`}
                    >
                      for engineers: exact SQL {sqlOpen === method ? "▾" : "▸"}
                    </button>
                  </div>
                  {sqlOpen === method && (
                    <div className="mb-3">
                      <pre
                        id={`${method}-sql-region`}
                        role="region"
                        aria-label={`Exact SQL for the ${method === "naive" ? "time-only" : "context-aware"} method`}
                        tabIndex={0}
                        className="sqlblock panel !bg-obsidian p-3 max-h-72 overflow-auto scrollthin focus:outline-none focus:ring-1 focus:ring-telemetry"
                      >{r.sql}</pre>
                      <p className="text-[10.5px] font-mono text-muted mt-1.5">
                        finished in {r.latencyMs}ms · produced {r.rowCount} pieces of work
                      </p>
                    </div>
                  )}
                  <div className="space-y-2 max-h-[520px] overflow-y-auto scrollthin pr-1">
                    {(showAllTraces ? [...r.sessions].sort((a, b) => b.event_count - a.event_count) : [...r.sessions].sort((a, b) => b.event_count - a.event_count).slice(0, 6)).map((s) => {
                      const kind = actionKind(s.trace_text);
                      const actions = s.trace_text.split(" > ").map((x) => x.trim()).filter(Boolean);
                      const durationMs = Math.max(0, new Date(s.end_ts).getTime() - new Date(s.start_ts).getTime());
                      const durMin = Math.round(durationMs / 60000);
                      const durationLabel = durMin < 1 ? "under a minute" : `about ${durMin} minute${durMin === 1 ? "" : "s"}`;
                      const rowKey = `${s.session_key}:${s.actor_id}`;
                      const expanded = expandedTrace === rowKey;
                      return (
                        <div
                          key={rowKey}
                          role="button"
                          tabIndex={0}
                          aria-expanded={expanded}
                          className="group flex items-start gap-2.5 bg-obsidian rounded-lg px-3 py-2.5 cursor-pointer border border-transparent hover:border-edge focus:outline-none focus:border-telemetry"
                          onClick={() => setExpandedTrace(expanded ? null : rowKey)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setExpandedTrace(expanded ? null : rowKey);
                            }
                          }}
                        >
                          <span className="w-2 h-2 rounded-full shrink-0 mt-2" style={{ background: KIND_COLORS[kind] }} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-3 mb-1.5">
                              <div className="text-[12px] font-medium leading-snug">
                                {traceStepLabel(actions[0] ?? "unknown")} → {traceStepLabel(actions[actions.length - 1] ?? "unknown")}
                              </div>
                              <span className="badge !text-[9px] shrink-0" style={{ color: KIND_COLORS[kind] }}>{kind === "trigger" ? "start" : kind === "terminal" ? "finish" : kind === "interruption" ? "interruption" : "work step"}</span>
                            </div>
                            <TraceStrip trace={s.trace_text} />
                            <TraceSteps trace={s.trace_text} expanded={expanded} />
                            <div className="text-[10px] text-muted mt-1.5">
                              {s.event_count} action{s.event_count === 1 ? "" : "s"} · {durationLabel} · {expanded ? "click to collapse" : "click to see the full sequence"}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {r.sessions.length > 6 && (
                      <button className="btn w-full justify-center !py-2 !text-[11px] min-h-11" onClick={() => setShowAllTraces((cur) => !cur)}>
                        {showAllTraces ? "Show fewer examples" : `Show all ${r.sessions.length} pieces`}
                      </button>
                    )}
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

function traceStepLabel(step: string): string {
  if (/^[a-z0-9_]+$/i.test(step)) return actionLabel(step);
  return step
    .replace(/<INVOICE_ID_[^>]+>/gi, "[invoice]")
    .replace(/<PO_ID_[^>]+>/gi, "[purchase order]")
    .replace(/<AMOUNT_BUCKET_[^>]+>/gi, "[amount]")
    .replace(/<IBAN_[^>]+>/gi, "[bank account]")
    .replace(/<EMAIL_[^>]+>/gi, "[email]")
    .replace(/<EIN_[^>]+>/gi, "[tax id]")
    .replace(/<SSN_[^>]+>/gi, "[tax id]")
    .replace(/<PAYMENT_CARD_[^>]+>/gi, "[payment card]")
    .replace(/<PHONE_[^>]+>/gi, "[phone number]")
    .replace(/<PERSON_NAME_[^>]+>/gi, "[person]")
    .replace(/\s+/g, " ")
    .trim();
}

function actionColor(action: string): string {
  if (/slack|email|escalation|evidence/.test(action)) return "#71717a";
  if (/fx_|spreadsheet/.test(action)) return "#F59E0B";
  if (/approve|submit|export|close|complete/.test(action)) return "#10B981";
  if (/queue_open|invoice_open|dispute_created|onboarding_started/.test(action)) return "#06B6D4";
  return "#8b8b94";
}

function TraceStrip({ trace }: { trace: string }) {
  const actions = trace.split(" > ").map((x) => x.trim()).filter(Boolean);
  if (actions.length === 0) return <div className="h-1.5 rounded bg-edge/40" />;
  const widthPct = 100 / Math.max(actions.length, 4);
  return (
    <div className="mb-2 flex h-1.5 overflow-hidden rounded-full border border-edge/50 bg-black/25" aria-hidden="true">
      {actions.slice(0, 32).map((action, i) => (
        <div
          key={`${action}-${i}`}
          className="h-full border-r border-black/35 last:border-r-0"
          style={{ width: `${widthPct}%`, background: actionColor(action) }}
        />
      ))}
    </div>
  );
}

function TraceSteps({ trace, expanded }: { trace: string; expanded: boolean }) {
  const actions = trace.split(" > ").map((x) => x.trim()).filter(Boolean);
  const visible = expanded ? actions : actions.slice(0, 5);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {visible.map((action, i) => (
        <span key={`${action}-${i}`} className="inline-flex max-w-[240px] items-center gap-1 overflow-hidden rounded-md border border-edge/70 bg-surface/80 px-1.5 py-1 text-[10px] leading-none text-ink/85">
          {i > 0 && <span className="text-muted/70" aria-hidden="true">→</span>}
          <span className="truncate">{traceStepLabel(action)}</span>
        </span>
      ))}
      {!expanded && actions.length > visible.length && (
        <span className="rounded-md border border-dashed border-edge px-1.5 py-1 text-[10px] leading-none text-muted">
          +{actions.length - visible.length} more
        </span>
      )}
    </div>
  );
}
