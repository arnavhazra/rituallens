"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DfgView, type GraphMode } from "@/components/DfgView";
import { ProvenanceBadge } from "@/components/ProvenanceBadge";
import { useByok } from "@/components/Shell";
import { PageIntro } from "@/components/PageIntro";
import { AccessibleDialog } from "@/components/AccessibleDialog";
import type { DfgNode, DfgPayload } from "@/engine/types";
import { actionLabel } from "@/engine/clustering";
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

function automationRecommendation(cluster: Cluster): string {
  const automatableSteps = (cluster.blueprint?.steps ?? [])
    .filter((step) => step.kind !== "human_approval_gate")
    .sort((a, b) => (b.manual_seconds - b.automated_seconds) - (a.manual_seconds - a.automated_seconds));
  const focus = automatableSteps[0];
  if (!focus) return `Review the draft automation plan for ${cluster.name}.`;
  const approvalNote = cluster.blueprint?.steps.some((step) => step.kind === "human_approval_gate")
    ? " A person still makes the final decision."
    : "";
  return `Start with “${actionLabel(focus.action)}” — the plan automates that repetitive step.${approvalNote}`;
}

export default function RitualsPage() {
  const [data, setData] = useState<Bootstrap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<GraphMode>("all");
  const [matched, setMatched] = useState<string | null>(null);
  const [synthBusy, setSynthBusy] = useState(false);
  const [synthMessage, setSynthMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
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

  function openTopAutomationPlan() {
    if (!topOpportunity) return;
    setSelectedId(topOpportunity.id);
    setDetailTab("blueprint");
    setNodeDetail(null);
    window.setTimeout(() => {
      document.getElementById("ritual-detail-workspace")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }

  function selectWorkflow(id: string) {
    setSelectedId(id);
    setNodeDetail(null);
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      window.setTimeout(() => {
        document.getElementById("workflow-detail-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    }
  }

  async function resynthesize() {
    if (!selected) return;
    setSynthBusy(true);
    setSynthMessage(null);
    try {
      const res = await fetch("/api/rituals/synthesize", {
        method: "POST",
        headers: { "content-type": "application/json", ...(byok ? { "x-openrouter-key": byok } : {}) },
        body: JSON.stringify({ cluster_id: selected.id }),
      });
      if (!res.ok) throw new Error("The guide could not be rewritten.");
      await load();
      setSynthMessage({ type: "success", text: "Guide rewritten and checked." });
    } catch (e) {
      setSynthMessage({ type: "error", text: e instanceof Error ? e.message : "The guide could not be rewritten." });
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
    return (
      <div className="panel p-6 max-w-2xl mx-auto mt-8">
        <h1 className="text-lg font-semibold mb-2">We couldn’t load the workflow map</h1>
        <p className="text-sm text-muted leading-relaxed mb-4">
          The demo data did not load correctly. Nothing was changed. Try again, or check that the workspace database is available.
        </p>
        <button className="btn btn-primary" onClick={load}>Try again</button>
        <details className="mt-4">
          <summary className="cursor-pointer text-[11px] font-mono text-muted">technical details</summary>
          <p className="text-[11px] text-pii font-mono mt-2 break-words">{error}</p>
        </details>
      </div>
    );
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
  const topOpportunity = [...data.clusters].sort((a, b) => b.weekly_hours_recoverable - a.weekly_hours_recoverable)[0];
  const repeatedActions = new Set(selected?.dfg.edges.filter((e) => e.kind !== "golden").flatMap((e) => [e.source, e.target]) ?? []);
  const strip = [
    { label: "desktop actions captured", value: ov.total_events.toLocaleString() },
    { label: "people in this demo", value: String(ov.active_actors) },
    { label: "repeatable workflows found", value: String(ov.ritual_count) },
    { label: "hours you could save weekly", value: ov.weekly_hours_recoverable.toFixed(1), accent: true },
    { label: "manual workarounds", value: String(ov.shadow_it_count), warn: ov.shadow_it_count > 0 },
    { label: "work follows expected path", value: `${Math.round(ov.avg_happy_path * 100)}%` },
    {
      label: "latest quality check",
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
      <PageIntro step="Invoice work" title="Workflows">
        See the steps people repeat, then choose one automation opportunity.
      </PageIntro>

      {selected && (
        <>
          <section className="panel px-5 md:px-7 py-6" aria-labelledby="simple-workflow-map-title">
            <div className="flex items-center justify-between gap-4 mb-8">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">Typical order of steps</p>
                <h2 id="simple-workflow-map-title" className="sr-only">Typical order of steps</h2>
              </div>
              <span className="text-[12px] text-muted">Click any step to inspect</span>
            </div>
            {selected.dfg.edges.some((e) => e.kind !== "golden") && (
              <div className="flex justify-center mb-4">
                <span className="badge badge-warn !px-3 !py-1.5 !text-[11px]">↺ Repeated check</span>
              </div>
            )}
            <div className="grid grid-cols-2 xl:grid-cols-5 gap-4">
              {selected.dfg.nodes.slice(0, 5).map((node, index) => (
                <button
                  key={node.id}
                  onClick={() => setNodeDetail(node)}
                  className={`relative rounded-2xl border px-4 py-5 text-left min-h-[132px] transition-colors ${repeatedActions.has(node.action) ? "border-bottleneck/45 bg-bottleneck/[0.045]" : "border-edge/70 bg-obsidian/55"} hover:border-telemetry/70 focus:border-telemetry`}
                >
                  <span className={`block text-[11px] font-medium mb-3 ${repeatedActions.has(node.action) ? "text-bottleneck" : "text-muted"}`}>Step {index + 1}</span>
                  <span className="block text-[16px] font-semibold leading-snug">{node.label}</span>
                  <span className="block text-[11.5px] text-muted mt-2 leading-relaxed">
                    {node.apps.slice(0, 2).join(" · ") || "Desktop work"} · seen {node.frequency}×
                  </span>
                  {index < Math.min(4, selected.dfg.nodes.length - 1) && (
                    <span className="hidden xl:block absolute top-1/2 -right-4 w-4 border-t-2 border-edge" aria-hidden="true" />
                  )}
                </button>
              ))}
            </div>
          </section>

          {topOpportunity && (
            <section className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.2fr)_minmax(360px,0.8fr)] gap-4" aria-label="Recommended next step">
              <div className="panel p-6 md:p-7 border-telemetry/20">
                <span className="badge badge-cyan mb-4">✦ Recommended</span>
                <h2 className="text-[26px] md:text-[30px] font-semibold tracking-[-0.03em]">Best first automation</h2>
                <p className="text-[17px] text-ink/90 mt-4">{automationRecommendation(topOpportunity)}</p>
                <p className="text-[13px] text-muted mt-2">Could return about {topOpportunity.weekly_hours_recoverable.toFixed(1)} hours every week.</p>
                <div className="flex flex-wrap items-center gap-3 mt-7">
                  <button className="btn btn-primary !px-6 !py-3 !text-[14px]" onClick={openTopAutomationPlan}>Guide me through this automation →</button>
                  <button className="btn" onClick={() => selected.dfg.nodes[0] && setNodeDetail(selected.dfg.nodes[0])}>Inspect a step</button>
                </div>
                <details className="mt-6">
                  <summary className="cursor-pointer text-[12px] font-medium text-telemetry">Show technical proof</summary>
                  <p className="text-[11.5px] text-muted mt-2 leading-relaxed">
                    Based on {topOpportunity.session_count} examples · {Math.round(topOpportunity.automation_score * 100)}% automation fit · {topOpportunity.weekly_hours_recoverable.toFixed(1)} hours recoverable weekly.
                  </p>
                </details>
              </div>
              <div className="panel p-6">
                <div className="flex items-center justify-between gap-3 mb-4">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Step inspector</span>
                  <span className="badge badge-warn">Repeated check</span>
                </div>
                <h3 className="text-[19px] font-semibold">Copy total ↔ Check details</h3>
                <p className="text-[13px] text-muted leading-relaxed mt-3">
                  People often copy the invoice total, then jump back to check the line items one more time before writing the reply.
                </p>
                <div className="grid grid-cols-2 gap-3 mt-5">
                  <div className="rounded-xl bg-obsidian/60 border border-edge/60 p-4">
                    <div className="text-[11px] text-muted">Average time</div>
                    <div className="text-[18px] font-semibold mt-1">{formatDwell(selected.dfg.nodes.reduce((a, n) => a + n.medianDwellMs, 0) / Math.max(1, selected.dfg.nodes.length))}</div>
                  </div>
                  <div className="rounded-xl bg-obsidian/60 border border-edge/60 p-4">
                    <div className="text-[11px] text-muted">Repeat rate</div>
                    <div className="text-[18px] font-semibold mt-1">{Math.round((1 - selected.happy_path_ratio) * 100)}% of runs</div>
                  </div>
                </div>
              </div>
            </section>
          )}
        </>
      )}

      {tourOpen && (
        <section className="panel px-4 py-3.5 border-telemetry/25" aria-labelledby="guided-tour-title">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
            <div>
              <h2 id="guided-tour-title" className="text-[13.5px] font-semibold tracking-tight">
                Start here: a 30-second tour
              </h2>
              <p className="text-[11.5px] text-muted mt-1">
                Three clicks show the whole product: capture a safe sample, see interruptions stitched back together, then review what can be automated.
              </p>
            </div>
            <button className="btn !px-2.5 !py-1 !text-[10.5px]" onClick={dismissTour} aria-label="Dismiss guided tour">
              Dismiss
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <button className="panel !bg-obsidian px-3.5 py-3 text-left hover:border-telemetry/70 transition-colors" onClick={startCaptureTour}>
              <span className="block text-[12px] font-semibold text-telemetry">1. Capture a safe sample</span>
              <span className="block text-[11px] text-muted mt-1 leading-relaxed">Watch 12 seconds of invoice work. Sensitive details are hidden before anything leaves the browser.</span>
            </button>
            <button className="panel !bg-obsidian px-3.5 py-3 text-left hover:border-telemetry/70 transition-colors" onClick={startPipelineTour}>
              <span className="block text-[12px] font-semibold text-telemetry">2. Put interruptions back in place</span>
              <span className="block text-[11px] text-muted mt-1 leading-relaxed">See how RitualLens knows a Slack interruption belongs to the invoice work around it.</span>
            </button>
            <button className="panel !bg-obsidian px-3.5 py-3 text-left hover:border-telemetry/70 transition-colors" onClick={startAutomationTour}>
              <span className="block text-[12px] font-semibold text-telemetry">3. Review what to automate</span>
              <span className="block text-[11px] text-muted mt-1 leading-relaxed">Open every path and workaround, then inspect a safe automation rehearsal before anything is automated.</span>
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


      {data.clusters.length === 0 && (
        <section className="panel px-5 py-6 text-center">
          <h2 className="text-[16px] font-semibold">No workflows found yet</h2>
          <p className="text-[12.5px] text-muted mt-2 max-w-xl mx-auto">Start the guided invoice demo or upload a safe activity file. Once enough examples exist, RitualLens will turn them into a workflow map here.</p>
          <Link href="/agent" className="btn btn-primary mt-4">Start the 12-second demo</Link>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-4">
        {/* ranked ritual sidebar */}
        <div className="space-y-2.5">
          <div className="text-[11px] font-mono text-muted uppercase tracking-wider px-1">Workflows ranked by time savings</div>
          {data.clusters.map((c) => (
            <button
              key={c.id}
              onClick={() => selectWorkflow(c.id)}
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
                <span className="text-muted">{c.session_count} examples</span>
                <span className="text-muted">{Math.round(c.avg_duration_seconds / 60)}m typical</span>
                <span className="text-bottleneck" title={`${c.weekly_hours}h/week currently spent`}>{c.weekly_hours_recoverable}h saved weekly</span>
                <span className="text-pass">{Math.round(c.automation_score * 100)}% automation fit</span>
              </div>
              <div className="flex items-center gap-1.5 mt-1.5">
                <span className="badge !text-[9.5px] !py-0">on expected path {Math.round(c.happy_path_ratio * 100)}%</span>
                {c.shadow_it && <span className="badge badge-pii !text-[9.5px] !py-0">manual workaround</span>}
              </div>
            </button>
          ))}
        </div>

        {/* main panel */}
        {selected && (
          <div className="space-y-4 min-w-0">
            <div id="workflow-detail-panel" className="panel p-4 scroll-mt-24">
              <div className="flex flex-wrap items-center gap-3 mb-3">
                <h2 className="text-[15px] font-semibold tracking-tight">{selected.name}</h2>
                <ProvenanceBadge provenance={selected.provenance} />
                <div className="flex flex-wrap items-center gap-1.5 md:ml-auto max-w-full">
                  {(["all", "golden", "exception", "shadow"] as GraphMode[]).map((m) => (
                    <button
                      key={m}
                      onClick={() => setMode(m)}
                      aria-pressed={mode === m}
                      className={`btn !px-2.5 !py-1 !text-[11px] ${mode === m ? "!border-telemetry text-telemetry" : ""}`}
                    >
                      {m === "all" ? "Everything" : m === "golden" ? "Expected path" : m === "exception" ? "Problems and rework" : "Manual workarounds"}
                    </button>
                  ))}
                  <button className="btn !px-2.5 !py-1 !text-[11px]" onClick={() => setGraphExpanded(true)}>View full screen</button>
                </div>
              </div>
              <DfgView
                payload={selected.dfg}
                mode={mode}
                height={560}
                highlightActions={matched === selected.ritual_key ? selected.dfg.nodes.map((n) => n.action) : undefined}
                onRitualNodeClick={setNodeDetail}
              />
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[10.5px] text-muted">
                <span>Built from {selected.session_count} real examples · thicker lines mean more work takes that path</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-6 bg-pass" />expected path</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-6 bg-bottleneck" style={{ backgroundImage: "repeating-linear-gradient(90deg, currentColor 0 5px, transparent 5px 9px)" }} />problems or rework</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-6 bg-pii" style={{ backgroundImage: "repeating-linear-gradient(90deg, currentColor 0 2px, transparent 2px 6px)" }} />manual workaround</span>
                <span>arrow labels: share taking that path · usual wait</span>
              </div>
              <div className="md:hidden mt-3 border-t border-edge/70 pt-3">
                <div className="text-[11px] font-medium text-muted mb-2">Steps as a simple list</div>
                <div className="space-y-1.5">
                  {selected.dfg.nodes.map((n) => (
                    <button key={n.id} className="w-full text-left rounded-lg border border-edge/70 bg-obsidian px-3 py-2.5" onClick={() => setNodeDetail(n)}>
                      <span className="block text-[12px] font-medium">{n.label}</span>
                      <span className="block text-[10px] text-muted mt-0.5">seen {n.frequency}× · {formatDwell(n.medianDwellMs)} typical · {n.apps.join(" · ")}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div id="ritual-detail-workspace" className="flex items-center justify-between gap-3 flex-wrap scroll-mt-24">
              <div className="segmented" role="group" aria-label="Choose workflow details">
                <button data-active={detailTab === "sop"} aria-pressed={detailTab === "sop"} onClick={() => setDetailTab("sop")}>Step-by-step guide</button>
                <button data-active={detailTab === "blueprint"} aria-pressed={detailTab === "blueprint"} onClick={() => setDetailTab("blueprint")}>Automation plan</button>
              </div>
            </div>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {/* SOP panel */}
              <div className={`panel p-4 min-w-0 ${detailTab === "sop" ? "xl:col-span-2" : "hidden"}`}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-3">
                  <h3 className="text-[13px] font-semibold font-mono text-telemetry">Step-by-step guide</h3>
                  <div className="flex flex-wrap gap-1.5">
                    <button className="btn !px-2 !py-1 !text-[10.5px]" onClick={resynthesize} disabled={synthBusy}>
                      {synthBusy ? "rewriting…" : "Rewrite with AI"}
                    </button>
                    <button className="btn !px-2 !py-1 !text-[10.5px]" onClick={exportSop}>Download guide</button>
                    <button className="btn !px-2 !py-1 !text-[10.5px]" onClick={exportMermaid}>Download diagram</button>
                  </div>
                </div>
                {synthMessage && (
                  <div role={synthMessage.type === "error" ? "alert" : "status"} className={`text-[11px] mb-3 ${synthMessage.type === "error" ? "text-pii" : "text-pass"}`}>
                    {synthMessage.text}
                  </div>
                )}
                {selected.sop ? (
                  <div className="space-y-3 text-[12.5px]">
                    <p className="text-muted leading-relaxed">{selected.sop.business_purpose}</p>
                    <div>
                      <div className="text-[10px] font-mono text-muted uppercase mb-1">Starts when</div>
                      <p>{selected.sop.trigger_condition}</p>
                    </div>
                    <div>
                      <div className="text-[10px] font-mono text-muted uppercase mb-1">Steps</div>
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
                      <div className="text-[10px] font-mono text-muted uppercase mb-1">Different paths</div>
                      {selected.sop.variants.map((v) => (
                        <p key={v.name} className="text-muted mb-1"><span className="text-ink">{v.name}:</span> {v.description}</p>
                      ))}
                    </div>
                    <div>
                      <div className="text-[10px] font-mono text-muted uppercase mb-1">Slow or risky spots</div>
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
                        Time back: <span className="text-pass">{selected.sop.roi.weekly_hours_recoverable}h/week</span> ·{" "}
                        {Math.round(selected.sop.roi.automation_feasibility * 100)}% suitable for automation
                      </span>
                      <ProvenanceBadge provenance={selected.provenance} className="!text-[9.5px]" />
                    </div>
                  </div>
                ) : (
                  <p className="text-muted text-sm">No step-by-step guide yet. Choose “Rewrite with AI” to draft one.</p>
                )}
              </div>

              {/* automation blueprint panel */}
              <div className={`panel p-4 min-w-0 ${detailTab === "blueprint" ? "xl:col-span-2" : "hidden"}`}>
                <div className="flex items-center justify-between gap-3 mb-1.5">
                  <h3 className="text-[13px] font-semibold font-mono text-telemetry">Automation plan</h3>
                  <button className="btn !px-2 !py-1 !text-[10.5px]" onClick={exportPlaywright}>Download test script</button>
                </div>
                <p className="text-[11px] text-muted mb-3">A safe draft showing what could be automatic, what a person must approve, and how to undo each step.</p>
                {selected.blueprint ? (
                  <div className="space-y-2.5 text-[12px]">
                    {selected.blueprint.steps.map((s) => (
                      <div key={s.order} className="panel !bg-obsidian px-3 py-2.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-muted text-[11px]">{s.order}.</span>
                          <span className="font-medium text-[12px]">{actionLabel(s.action)}</span>
                          <span
                            className={`badge !text-[9.5px] !py-0 ${
                              s.kind === "deterministic_api" ? "badge-pass" : s.kind === "human_approval_gate" ? "badge-warn" : "badge-cyan"
                            }`}
                          >
                            {s.kind === "deterministic_api" ? "automatic system action" : s.kind === "human_approval_gate" ? "person approves" : s.kind === "browser_automation" ? "assisted browser step" : "other step"}
                          </span>
                          <span className="ml-auto font-mono text-[10.5px] text-muted">
                            {Math.round(s.manual_seconds / 60)}m → {s.automated_seconds}s
                          </span>
                        </div>
                        <div className="text-[11px] text-muted mt-1.5 space-y-0.5">
                          <p><span className="text-muted/70 font-mono">needs:</span> {s.input_contract}</p>
                          <p><span className="text-muted/70 font-mono">creates:</span> {s.output_contract}</p>
                          <p><span className="text-muted/70 font-mono">must be true:</span> {s.safety_assertion}</p>
                          <p><span className="text-muted/70 font-mono">how to undo:</span> {s.rollback}</p>
                        </div>
                      </div>
                    ))}
                    <div className="text-[11px] text-muted">
                      <span className="font-medium text-bottleneck">A person must approve:</span> {selected.blueprint.human_in_the_loop_gates.join(" · ")}
                    </div>
                    <details className="group">
                      <summary className="cursor-pointer text-[11px] font-mono text-telemetry">technical test scaffold ▸</summary>
                      <pre className="sqlblock mt-2 panel !bg-obsidian p-3 max-h-64 overflow-y-auto scrollthin">
                        {selected.blueprint.playwright_scaffold}
                      </pre>
                    </details>
                    <p className="text-[10.5px] text-muted/70 font-mono">
                      This is a draft for a person to review. RitualLens never runs it automatically.
                    </p>
                  </div>
                ) : (
                  <p className="text-muted text-sm">No automation plan yet. Choose “Rewrite with AI” to draft one.</p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {nodeDetail && <NodeDetailDrawer node={nodeDetail} onClose={() => setNodeDetail(null)} />}

      {graphExpanded && selected && (
        <AccessibleDialog
          onClose={() => setGraphExpanded(false)}
          labelledBy="fullscreen-graph-title"
          overlayClassName="p-3 md:p-5 flex flex-col"
          panelClassName="w-full flex-1 min-h-0 flex flex-col"
        >
          <div className="flex flex-wrap items-center gap-3 pb-3">
            <h2 id="fullscreen-graph-title" className="text-[15px] font-semibold">{selected.name} — workflow map</h2>
            <span className="text-[11px] font-mono text-muted">click a step to inspect the proof · drag or zoom to explore</span>
            <button className="btn ml-auto !py-1.5 !text-xs" onClick={() => setGraphExpanded(false)}>Close full screen</button>
          </div>
          <div className="flex-1 min-h-0">
            <DfgView
              payload={selected.dfg}
              mode={mode}
              height={Math.max(320, Math.round((typeof window !== "undefined" ? window.innerHeight : 900) - 130))}
              highlightActions={matched === selected.ritual_key ? selected.dfg.nodes.map((n) => n.action) : undefined}
              onRitualNodeClick={setNodeDetail}
              fillHeight
            />
          </div>
        </AccessibleDialog>
      )}
    </div>
  );
}

function NodeDetailDrawer({ node, onClose }: { node: DfgNode; onClose: () => void }) {
  const evidence = node.evidence ?? [];
  return (
    <AccessibleDialog
      onClose={onClose}
      labelledBy="node-detail-title"
      overlayClassName="z-[60] flex justify-end"
      panelClassName="h-full w-full sm:max-w-[430px] border-l border-edge bg-surface shadow-2xl overflow-y-auto scrollthin p-5"
    >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-telemetry">What happened in this step</div>
            <h2 id="node-detail-title" className="text-[18px] font-semibold tracking-tight mt-1">{node.label}</h2>
            <p className="text-[11px] font-mono text-muted mt-1">internal step name: {node.action}</p>
          </div>
          <button className="btn !px-2.5 !py-1 !text-[11px]" onClick={onClose}>Close</button>
        </div>

        <div className="grid grid-cols-3 gap-2 mb-4">
          <div className="panel !bg-obsidian p-2.5">
            <div className="font-mono text-[15px] text-ink">{node.frequency}</div>
            <div className="text-[9px] text-muted mt-0.5">times seen</div>
          </div>
          <div className="panel !bg-obsidian p-2.5">
            <div className="font-mono text-[15px] text-ink">{formatDwell(node.medianDwellMs)}</div>
            <div className="text-[9px] text-muted mt-0.5">typical time</div>
          </div>
          <div className="panel !bg-obsidian p-2.5">
            <div className="font-mono text-[15px] text-ink">{node.apps.length}</div>
            <div className="text-[9px] text-muted mt-0.5">apps</div>
          </div>
        </div>

        <div className="panel !bg-obsidian px-3 py-2.5 mb-4">
          <div className="text-[10px] font-mono text-muted uppercase mb-1">apps used</div>
          <div className="text-[12px] text-ink">{node.apps.join(" · ") || "—"}</div>
        </div>

        <div className="flex items-center justify-between mb-2">
          <h3 className="text-[13px] font-semibold font-mono text-telemetry">Proof from anonymized desktop activity</h3>
          <span className="badge badge-pass !text-[9.5px]">redacted</span>
        </div>
        <div className="space-y-2.5">
          {evidence.length === 0 && (
            <p className="text-[12px] text-muted">No example activity is attached to this step yet.</p>
          )}
          {evidence.map((e) => (
            <article key={e.event_id} className="panel !bg-obsidian p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[12px] font-medium">{e.app_name}</span>
                <span className="text-[10px] font-mono text-muted">{new Date(e.ts).toLocaleString()}</span>
              </div>
              <details>
                <summary className="cursor-pointer text-[10px] font-mono text-muted">technical identifiers</summary>
                <dl className="grid grid-cols-1 gap-1.5 text-[10.5px] font-mono mt-2">
                  <div className="flex gap-2">
                    <dt className="text-muted w-24 shrink-0">app identifier</dt>
                    <dd className="text-ink/90 break-all">{e.app_bundle_id || "—"}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="text-muted w-24 shrink-0">screen control</dt>
                    <dd className="text-ink/90">{e.ax_role || "—"}</dd>
                  </div>
                </dl>
              </details>
              <div>
                <div className="text-[9.5px] font-mono text-pass/75 uppercase mb-1">Private details removed</div>
                <p className="text-[11px] text-muted leading-relaxed break-words">
                  {e.ui_element_hint || e.window_title_redacted || "Desktop activity with private details removed"}
                </p>
              </div>
              <div>
                <div className="text-[9.5px] font-mono text-muted/70 uppercase mb-1.5">Steps around this action</div>
                <div className="flex flex-wrap gap-1">
                  {e.step_trace.map((step, i) => (
                    <span
                      key={`${step}-${i}`}
                      className={`badge !text-[9px] !py-0 ${step === node.action ? "badge-cyan" : ""}`}
                    >
                      {actionLabel(step)}
                    </span>
                  ))}
                </div>
              </div>
            </article>
          ))}
        </div>
        <p className="text-[10px] font-mono text-muted/70 mt-4 leading-relaxed">
          Only cleaned text, app names, timing, and step names are shown. Raw window contents never leave the device.
        </p>
    </AccessibleDialog>
  );
}
