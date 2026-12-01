"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DfgView, type GraphMode } from "@/components/DfgView";
import { ProvenanceBadge } from "@/components/ProvenanceBadge";
import { useByok } from "@/components/Shell";
import type { DfgNode, DfgPayload } from "@/engine/types";
import type { Sop, Blueprint } from "@/engine/schemas";

interface Cluster {
  id: string;
  ritual_key: string;
  name: string;
  business_purpose: string;
  sop: Sop | null;
  blueprint: Blueprint | null;
  automation_score: number;
  weekly_hours: number;
  weekly_hours_recoverable: number;
  happy_path_ratio: number;
  shadow_it: boolean;
  provenance: string;
  session_count: number;
  avg_duration_seconds: number;
  dfg: DfgPayload;
}

interface Bootstrap {
  clusters: Cluster[];
  overview: {
    total_events: number;
    active_actors: number;
    ritual_count: number;
    weekly_hours_recoverable: number;
    shadow_it_count: number;
    avg_happy_path: number;
    latest_eval_status: { hybrid_bcubed_f1: number; pii_leakage_rate: number } | null;
  };
}

function formatDwell(ms: number): string {
  if (!ms) return "0s";
  return ms >= 60000 ? `${(ms / 60000).toFixed(1)}m` : `${Math.max(1, Math.round(ms / 1000))}s`;
}

export default function RitualsPage() {
  const [data, setData] = useState<Bootstrap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<GraphMode>("all");
  const [matched, setMatched] = useState<string | null>(null);
  const [synthBusy, setSynthBusy] = useState(false);
  const [detailTab, setDetailTab] = useState<"sop" | "blueprint">("sop");
  const [graphExpanded, setGraphExpanded] = useState(false);
  const [nodeDetail, setNodeDetail] = useState<DfgNode | null>(null);
  const [tourOpen, setTourOpen] = useState(false);
  const router = useRouter();
  const { key: byok } = useByok();

  async function load() {
    try {
      const res = await fetch("/api/bootstrap", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? json.error ?? "bootstrap failed");
      setData(json);
      setSelectedId((cur) => cur ?? json.clusters[0]?.id ?? null);
    } catch (e) {
      setError(String(e));
    }
  }

  useEffect(() => {
    load();
    const m = sessionStorage.getItem("rituallens:matched");
    if (m) {
      setMatched(m);
      sessionStorage.removeItem("rituallens:matched");
    }
    setTourOpen(localStorage.getItem("rituallens:guided-tour-dismissed") !== "1");
  }, []);

  useEffect(() => {
    if (matched && data) {
      const hit = data.clusters.find((c) => c.ritual_key === matched);
      if (hit) setSelectedId(hit.id);
    }
  }, [matched, data]);

  const selected = useMemo(() => data?.clusters.find((c) => c.id === selectedId) ?? null, [data, selectedId]);

  function dismissTour() {
    localStorage.setItem("rituallens:guided-tour-dismissed", "1");
    setTourOpen(false);
  }

  function startCaptureTour() {
    sessionStorage.setItem("rituallens:tour:capture", "1");
    router.push("/agent");
  }

  function startPipelineTour() {
    sessionStorage.setItem("rituallens:tour:pipeline", "1");
    router.push("/pipeline");
  }

  function startAutomationTour() {
    setMode("all");
    setDetailTab("blueprint");
    setNodeDetail(null);
    router.push("/rituals");
    window.setTimeout(() => {
      document.getElementById("ritual-detail-workspace")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }

  async function resynthesize() {
    if (!selected) return;
    setSynthBusy(true);
    try {
      const res = await fetch("/api/rituals/synthesize", {
        method: "POST",
        headers: { "content-type": "application/json", ...(byok ? { "x-openrouter-key": byok } : {}) },
        body: JSON.stringify({ cluster_id: selected.id }),
      });
      if (res.ok) await load();
    } finally {
      setSynthBusy(false);
    }
  }

  function download(filename: string, content: string, mime = "text/plain") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], { type: mime }));
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function exportSop() {
    if (!selected?.sop) return;
    const s = selected.sop;
    const md = [
      `# ${s.ritual_name} — Standard Operating Procedure`,
      ``,
      `**Purpose.** ${s.business_purpose}`,
      ``,
      `**Trigger.** ${s.trigger_condition}`,
      ``,
      `## Steps`,
      ...s.steps.map((st) => `${st.order}. **[${st.application}]** ${st.detail} (\`${st.action}\`)`),
      ``,
      `## Variants`,
      ...s.variants.map((v) => `- **${v.name}.** ${v.description}`),
      ``,
      `## Bottlenecks`,
      ...s.bottlenecks.map((b) => `- **${b.step}** — ${b.issue} (~${b.weekly_cost_hours}h/week)`),
      s.shadow_it_workaround ? `\n**Shadow-IT workaround.** ${s.shadow_it_workaround}` : "",
      ``,
      `## ROI`,
      `- Weekly hours recoverable: ${s.roi.weekly_hours_recoverable}`,
      `- Automation feasibility: ${Math.round(s.roi.automation_feasibility * 100)}%`,
      `- ${s.roi.assumptions}`,
    ].filter(Boolean).join("\n");
    download(`${selected.ritual_key}-sop.md`, md, "text/markdown");
  }

  function exportMermaid() {
    if (!selected) return;
    const lines = ["flowchart LR"];
    for (const n of selected.dfg.nodes) lines.push(`  ${n.id}["${n.label.replace(/"/g, "'")} ×${n.frequency}"]`);
    for (const e of selected.dfg.edges)
      lines.push(`  ${e.source} -->|${Math.round(e.pct * 100)}%| ${e.target}`);
    download(`${selected.ritual_key}-dfg.mmd`, lines.join("\n"), "text/plain");
  }

  function exportPlaywright() {
    if (!selected?.blueprint) return;
    download(`${selected.ritual_key}-blueprint.spec.ts`, selected.blueprint.playwright_scaffold, "text/typescript");
  }

  if (error) {
    return <div className="panel p-6 text-sm text-pii font-mono">{error}</div>;
  }
  if (!data) {
    return (
      <div className="space-y-4" aria-label="loading rituals">
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {Array.from({ length: 7 }).map((_, i) => <div key={i} className="skeleton h-[68px]" />)}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-4">
          <div className="space-y-2.5">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="skeleton h-[112px]" />)}</div>
          <div className="skeleton h-[640px]" />
        </div>
      </div>
    );
  }

  const ov = data.overview;
  const strip = [
    { label: "events processed", value: ov.total_events.toLocaleString() },
    { label: "active actors", value: String(ov.active_actors) },
    { label: "discovered rituals", value: String(ov.ritual_count) },
    { label: "weekly hours recoverable", value: ov.weekly_hours_recoverable.toFixed(1), accent: true },
    { label: "shadow-IT detours", value: String(ov.shadow_it_count), warn: ov.shadow_it_count > 0 },
    { label: "avg happy-path ratio", value: `${Math.round(ov.avg_happy_path * 100)}%` },
    {
      label: "latest eval gate",
      value: ov.latest_eval_status
        ? ov.latest_eval_status.pii_leakage_rate === 0 && ov.latest_eval_status.hybrid_bcubed_f1 >= 0.8
          ? "PASS"
          : "FAIL"
        : "—",
      pass: ov.latest_eval_status ? ov.latest_eval_status.pii_leakage_rate === 0 && ov.latest_eval_status.hybrid_bcubed_f1 >= 0.8 : undefined,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="text-[12.5px] text-muted leading-relaxed">
          Privacy-first desktop process discovery — local PII redaction, cross-app thread stitching, and automated SOP synthesis
        </p>
        <Link href="/agent" className="text-[12px] font-medium text-telemetry hover:text-cyan-300 transition-colors">
          Try Live Capture →
        </Link>
      </div>

      {tourOpen && (
        <section className="panel px-4 py-3.5 border-telemetry/25" aria-labelledby="guided-tour-title">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
            <div>
              <h2 id="guided-tour-title" className="text-[13.5px] font-semibold tracking-tight">
                How RitualLens Works · 30-Second Guided Tour
              </h2>
              <p className="text-[11.5px] text-muted mt-1">
                Three clicks: capture local telemetry, stitch interrupted work back together, then inspect the automation plan.
              </p>
            </div>
            <button className="btn !px-2.5 !py-1 !text-[10.5px]" onClick={dismissTour} aria-label="Dismiss guided tour">
              Dismiss
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <button className="panel !bg-obsidian px-3.5 py-3 text-left hover:border-telemetry/70 transition-colors" onClick={startCaptureTour}>
              <span className="block text-[12px] font-semibold text-telemetry">1. Capture &amp; Scrub Locally</span>
              <span className="block text-[11px] text-muted mt-1 leading-relaxed">Replay a 12-second desktop workflow and watch sensitive text redacted before upload.</span>
            </button>
            <button className="panel !bg-obsidian px-3.5 py-3 text-left hover:border-telemetry/70 transition-colors" onClick={startPipelineTour}>
              <span className="block text-[12px] font-semibold text-telemetry">2. Untangle Distractions</span>
              <span className="block text-[11px] text-muted mt-1 leading-relaxed">See how Hybrid SQL reconnects Slack interruptions to the invoice work they interrupted.</span>
            </button>
            <button className="panel !bg-obsidian px-3.5 py-3 text-left hover:border-telemetry/70 transition-colors" onClick={startAutomationTour}>
              <span className="block text-[12px] font-semibold text-telemetry">3. Discover &amp; Automate</span>
              <span className="block text-[11px] text-muted mt-1 leading-relaxed">Open all paths, detours, and the reviewed automation blueprint dry-run.</span>
            </button>
          </div>
        </section>
      )}

      {/* executive summary strip — every number computed live from Neon */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2.5">
        {strip.map((k) => (
          <div key={k.label} className="panel px-3.5 py-3">
            <div
              className={`text-xl font-semibold font-mono tracking-tight ${
                k.accent ? "text-telemetry" : k.warn ? "text-bottleneck" : k.pass === true ? "text-pass" : k.pass === false ? "text-pii" : ""
              }`}
            >
              {k.value}
            </div>
            <div className="text-[10.5px] text-muted mt-0.5 leading-tight">{k.label}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-4">
        {/* ranked ritual sidebar */}
        <div className="space-y-2.5">
          <div className="text-[11px] font-mono text-muted uppercase tracking-wider px-1">ranked by weekly cost</div>
          {data.clusters.map((c) => (
            <button
              key={c.id}
              onClick={() => {
                setSelectedId(c.id);
                setNodeDetail(null);
              }}
              className={`panel w-full text-left px-4 py-3 transition-colors ${
                selectedId === c.id ? "!border-telemetry/60" : "hover:border-edge/80"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium leading-tight">{c.name}</span>
                {matched === c.ritual_key && <span className="badge badge-cyan !text-[9.5px]">new match</span>}
              </div>
              <div className="text-[10.5px] text-muted font-mono mt-1 truncate">
                {selected?.id === c.id && selected.dfg.nodes.length > 0
                  ? [...new Set(c.dfg.nodes.flatMap((n) => n.apps))].join(" · ")
                  : [...new Set(c.dfg.nodes.flatMap((n) => n.apps))].join(" · ")}
              </div>
              <div className="flex items-center gap-2.5 mt-2 text-[10.5px] font-mono">
                <span className="text-muted">{c.session_count} sess</span>
                <span className="text-muted">{Math.round(c.avg_duration_seconds / 60)}m avg</span>
                <span className="text-bottleneck" title={`${c.weekly_hours}h/wk observed cost`}>{c.weekly_hours_recoverable}h/wk recoverable</span>
                <span className="text-pass">{Math.round(c.automation_score * 100)}% auto</span>
              </div>
              <div className="flex items-center gap-1.5 mt-1.5">
                <span className="badge !text-[9.5px] !py-0">happy {Math.round(c.happy_path_ratio * 100)}%</span>
                {c.shadow_it && <span className="badge badge-pii !text-[9.5px] !py-0">shadow-IT</span>}
              </div>
            </button>
          ))}
        </div>

        {/* main panel */}
        {selected && (
          <div className="space-y-4 min-w-0">
            <div className="panel p-4">
              <div className="flex flex-wrap items-center gap-3 mb-3">
                <h2 className="text-[15px] font-semibold tracking-tight">{selected.name}</h2>
                <ProvenanceBadge provenance={selected.provenance} />
                <div className="flex flex-wrap items-center gap-1.5 md:ml-auto max-w-full">
                  {(["all", "golden", "exception", "shadow"] as GraphMode[]).map((m) => (
                    <button
                      key={m}
                      onClick={() => setMode(m)}
                      className={`btn !px-2.5 !py-1 !text-[11px] ${mode === m ? "!border-telemetry text-telemetry" : ""}`}
                    >
                      {m === "all" ? "All Paths & Detours" : m === "golden" ? "Golden Path" : m === "exception" ? "Exceptions / Rework" : "Shadow-IT Bottlenecks"}
                    </button>
                  ))}
                  <button className="btn !px-2.5 !py-1 !text-[11px]" onClick={() => setGraphExpanded(true)}>⛶ fullscreen</button>
                </div>
              </div>
              <DfgView
                payload={selected.dfg}
                mode={mode}
                height={560}
                highlightActions={matched === selected.ritual_key ? selected.dfg.nodes.map((n) => n.action) : undefined}
                onRitualNodeClick={setNodeDetail}
              />
              <div className="text-[10.5px] text-muted font-mono mt-2">
                graph computed live from {selected.session_count} reconstructed sessions · edge width ∝ transition share · dwell = median time-in-step
              </div>
            </div>

            <div id="ritual-detail-workspace" className="flex items-center justify-between gap-3 flex-wrap scroll-mt-24">
              <div className="segmented" role="tablist" aria-label="ritual detail">
                <button data-active={detailTab === "sop"} onClick={() => setDetailTab("sop")}>SOP & Bottlenecks</button>
                <button data-active={detailTab === "blueprint"} onClick={() => setDetailTab("blueprint")}>Automation Blueprint & Dry-Run</button>
              </div>
            </div>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {/* SOP panel */}
              <div className={`panel p-4 min-w-0 ${detailTab === "sop" ? "xl:col-span-2" : "hidden"}`}>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-[13px] font-semibold font-mono text-telemetry">Structured SOP</h3>
                  <div className="flex gap-1.5">
                    <button className="btn !px-2 !py-1 !text-[10.5px]" onClick={resynthesize} disabled={synthBusy}>
                      {synthBusy ? "synthesizing…" : "↻ regenerate"}
                    </button>
                    <button className="btn !px-2 !py-1 !text-[10.5px]" onClick={exportSop}>Export SOP Markdown</button>
                    <button className="btn !px-2 !py-1 !text-[10.5px]" onClick={exportMermaid}>Export Mermaid</button>
                  </div>
                </div>
                {selected.sop ? (
                  <div className="space-y-3 text-[12.5px]">
                    <p className="text-muted leading-relaxed">{selected.sop.business_purpose}</p>
                    <div>
                      <div className="text-[10px] font-mono text-muted uppercase mb-1">trigger</div>
                      <p>{selected.sop.trigger_condition}</p>
                    </div>
                    <div>
                      <div className="text-[10px] font-mono text-muted uppercase mb-1">steps</div>
                      <ol className="space-y-1">
                        {selected.sop.steps.map((s) => (
                          <li key={s.order} className="flex gap-2">
                            <span className="font-mono text-muted text-[11px] w-4 shrink-0">{s.order}.</span>
                            <span>
                              <span className="badge !text-[9.5px] !py-0 mr-1.5">{s.application}</span>
                              <span className="text-muted">{s.detail}</span>
                            </span>
                          </li>
                        ))}
                      </ol>
                    </div>
                    <div>
                      <div className="text-[10px] font-mono text-muted uppercase mb-1">variants</div>
                      {selected.sop.variants.map((v) => (
                        <p key={v.name} className="text-muted mb-1"><span className="text-ink">{v.name}:</span> {v.description}</p>
                      ))}
                    </div>
                    <div>
                      <div className="text-[10px] font-mono text-muted uppercase mb-1">bottlenecks</div>
                      {selected.sop.bottlenecks.map((b) => (
                        <p key={b.step} className="text-muted mb-1">
                          <span className="text-bottleneck font-mono text-[11px]">{b.step}</span> — {b.issue}{" "}
                          <span className="font-mono text-[11px]">(~{b.weekly_cost_hours}h/wk)</span>
                        </p>
                      ))}
                    </div>
                    {selected.sop.shadow_it_workaround && (
                      <p className="text-pii/90 text-[12px]">⚠ {selected.sop.shadow_it_workaround}</p>
                    )}
                    <div className="panel !bg-obsidian px-3 py-2.5 flex items-center justify-between">
                      <span className="font-mono text-[11px] text-muted">
                        ROI <span className="text-pass">{selected.sop.roi.weekly_hours_recoverable}h/wk</span> recoverable ·{" "}
                        {Math.round(selected.sop.roi.automation_feasibility * 100)}% feasible
                      </span>
                      <ProvenanceBadge provenance={selected.provenance} className="!text-[9.5px]" />
                    </div>
                  </div>
                ) : (
                  <p className="text-muted text-sm">no SOP yet — regenerate to synthesize.</p>
                )}
              </div>

              {/* automation blueprint panel */}
              <div className={`panel p-4 min-w-0 ${detailTab === "blueprint" ? "xl:col-span-2" : "hidden"}`}>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-[13px] font-semibold font-mono text-telemetry">Automation Blueprint</h3>
                  <button className="btn !px-2 !py-1 !text-[10.5px]" onClick={exportPlaywright}>Export Playwright TS</button>
                </div>
                {selected.blueprint ? (
                  <div className="space-y-2.5 text-[12px]">
                    {selected.blueprint.steps.map((s) => (
                      <div key={s.order} className="panel !bg-obsidian px-3 py-2.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-muted text-[11px]">{s.order}.</span>
                          <span className="font-mono text-[11.5px]">{s.action}</span>
                          <span
                            className={`badge !text-[9.5px] !py-0 ${
                              s.kind === "deterministic_api" ? "badge-pass" : s.kind === "human_approval_gate" ? "badge-warn" : "badge-cyan"
                            }`}
                          >
                            {s.kind.replace(/_/g, " ")}
                          </span>
                          <span className="ml-auto font-mono text-[10.5px] text-muted">
                            {Math.round(s.manual_seconds / 60)}m → {s.automated_seconds}s
                          </span>
                        </div>
                        <div className="text-[11px] text-muted mt-1.5 space-y-0.5">
                          <p><span className="text-muted/70 font-mono">in:</span> {s.input_contract}</p>
                          <p><span className="text-muted/70 font-mono">out:</span> {s.output_contract}</p>
                          <p><span className="text-muted/70 font-mono">assert:</span> {s.safety_assertion}</p>
                          <p><span className="text-muted/70 font-mono">rollback:</span> {s.rollback}</p>
                        </div>
                      </div>
                    ))}
                    <div className="text-[11px] text-muted">
                      <span className="font-mono text-bottleneck">HITL gates:</span> {selected.blueprint.human_in_the_loop_gates.join(" · ")}
                    </div>
                    <details className="group">
                      <summary className="cursor-pointer text-[11px] font-mono text-telemetry">playwright scaffold ▸</summary>
                      <pre className="sqlblock mt-2 panel !bg-obsidian p-3 max-h-64 overflow-y-auto scrollthin">
                        {selected.blueprint.playwright_scaffold}
                      </pre>
                    </details>
                    <p className="text-[10.5px] text-muted/70 font-mono">
                      scaffolding for human review — never executed by RitualLens
                    </p>
                  </div>
                ) : (
                  <p className="text-muted text-sm">no blueprint yet.</p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {nodeDetail && <NodeDetailDrawer node={nodeDetail} onClose={() => setNodeDetail(null)} />}

      {graphExpanded && selected && (
        <div className="fixed inset-0 z-50 bg-black/78 backdrop-blur-sm p-5 flex flex-col" onClick={() => setGraphExpanded(false)}>
          <div className="flex items-center gap-3 pb-3" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-[15px] font-semibold">{selected.name} — process map</h2>
            <span className="text-[11px] font-mono text-muted">click a node to inspect telemetry · pan/zoom enabled</span>
            <button className="btn ml-auto !py-1.5 !text-xs" onClick={() => setGraphExpanded(false)}>Close fullscreen</button>
          </div>
          <div className="flex-1 min-h-0" onClick={(e) => e.stopPropagation()}>
            <DfgView
              payload={selected.dfg}
              mode={mode}
              height={Math.max(620, Math.round((typeof window !== "undefined" ? window.innerHeight : 900) - 120))}
              highlightActions={matched === selected.ritual_key ? selected.dfg.nodes.map((n) => n.action) : undefined}
              onRitualNodeClick={setNodeDetail}
              fillHeight
            />
          </div>
        </div>
      )}
    </div>
  );
}

function NodeDetailDrawer({ node, onClose }: { node: DfgNode; onClose: () => void }) {
  const evidence = node.evidence ?? [];
  return (
    <div className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-[2px] flex justify-end" onClick={onClose}>
      <aside
        className="h-full w-full sm:max-w-[430px] border-l border-edge bg-surface shadow-2xl overflow-y-auto scrollthin p-5"
        onClick={(e) => e.stopPropagation()}
        aria-label={`Telemetry detail for ${node.label}`}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-telemetry">process step telemetry</div>
            <h2 className="text-[18px] font-semibold tracking-tight mt-1">{node.label}</h2>
            <p className="text-[11px] font-mono text-muted mt-1">{node.action}</p>
          </div>
          <button className="btn !px-2.5 !py-1 !text-[11px]" onClick={onClose}>Close</button>
        </div>

        <div className="grid grid-cols-3 gap-2 mb-4">
          <div className="panel !bg-obsidian p-2.5">
            <div className="font-mono text-[15px] text-ink">×{node.frequency}</div>
            <div className="text-[9px] text-muted mt-0.5">sessions</div>
          </div>
          <div className="panel !bg-obsidian p-2.5">
            <div className="font-mono text-[15px] text-ink">{formatDwell(node.medianDwellMs)}</div>
            <div className="text-[9px] text-muted mt-0.5">median dwell</div>
          </div>
          <div className="panel !bg-obsidian p-2.5">
            <div className="font-mono text-[15px] text-ink">{node.apps.length}</div>
            <div className="text-[9px] text-muted mt-0.5">apps</div>
          </div>
        </div>

        <div className="panel !bg-obsidian px-3 py-2.5 mb-4">
          <div className="text-[10px] font-mono text-muted uppercase mb-1">applications observed</div>
          <div className="text-[12px] text-ink">{node.apps.join(" · ") || "—"}</div>
        </div>

        <div className="flex items-center justify-between mb-2">
          <h3 className="text-[13px] font-semibold font-mono text-telemetry">anonymized desktop events</h3>
          <span className="badge badge-pass !text-[9.5px]">redacted</span>
        </div>
        <div className="space-y-2.5">
          {evidence.length === 0 && (
            <p className="text-[12px] text-muted">No event samples are attached to this node yet.</p>
          )}
          {evidence.map((e) => (
            <article key={e.event_id} className="panel !bg-obsidian p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[12px] font-medium">{e.app_name}</span>
                <span className="text-[10px] font-mono text-muted">{new Date(e.ts).toLocaleString()}</span>
              </div>
              <dl className="grid grid-cols-1 gap-1.5 text-[10.5px] font-mono">
                <div className="flex gap-2">
                  <dt className="text-muted w-24 shrink-0">app_bundle_id</dt>
                  <dd className="text-ink/90 break-all">{e.app_bundle_id || "—"}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="text-muted w-24 shrink-0">ax_role</dt>
                  <dd className="text-ink/90">{e.ax_role || "—"}</dd>
                </div>
              </dl>
              <div>
                <div className="text-[9.5px] font-mono text-pass/75 uppercase mb-1">redacted event text</div>
                <p className="text-[11px] text-muted leading-relaxed break-words">
                  {e.ui_element_hint || e.window_title_redacted || "Redacted desktop telemetry event"}
                </p>
              </div>
              <div>
                <div className="text-[9.5px] font-mono text-muted/70 uppercase mb-1.5">redacted step trace</div>
                <div className="flex flex-wrap gap-1">
                  {e.step_trace.map((step, i) => (
                    <span
                      key={`${step}-${i}`}
                      className={`badge !text-[9px] !py-0 ${step === node.action ? "badge-cyan" : ""}`}
                    >
                      {step.replace(/_/g, " ")}
                    </span>
                  ))}
                </div>
              </div>
            </article>
          ))}
        </div>
        <p className="text-[10px] font-mono text-muted/70 mt-4 leading-relaxed">
          Only scrubbed text, accessibility metadata, timing, and canonical actions are shown. Raw window contents never leave the collector device.
        </p>
      </aside>
    </div>
  );
}
