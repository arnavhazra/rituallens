"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { DfgView, type GraphMode } from "@/components/DfgView";
import { ProvenanceBadge } from "@/components/ProvenanceBadge";
import { useByok } from "@/components/Shell";
import { Badge, Button, Disclosure, Icon, PageHeader, Panel, StatePanel } from "@/components/ui";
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

function formatAverage(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
}

const ACTION_LABELS: Record<string, string> = {
  queue_open: "Open invoice queue",
  invoice_open: "Open vendor bill",
  review_lines: "Match invoice, PO, and receipt lines",
  copy_total: "Copy invoice total",
  approve: "Approve bill",
  fx_paste: "Paste into FX grid",
  fx_calculate: "Calculate FX variance",
  fx_copyback: "Copy adjusted amount",
  slack_interruption: "Slack interruption",
  slack_reply: "Slack reply",
};

const AP_MAIN = ["queue_open", "invoice_open", "review_lines", "copy_total", "approve"];
const AP_DETOUR = ["fx_paste", "fx_calculate", "fx_copyback"];

function actionLabel(action: string, fallback?: string): string {
  return ACTION_LABELS[action] ?? fallback ?? action.replace(/_/g, " ");
}

function shortWorkflowName(cluster: Cluster): string {
  if (cluster.ritual_key === "ap-3way-invoice") return "Invoice reconciliation";
  if (cluster.ritual_key === "vendor-onboarding-kyc") return "Vendor onboarding";
  if (cluster.ritual_key === "chargeback-refund-triage") return "Chargeback triage";
  return cluster.name;
}

function goldenPathActions(dfg: DfgPayload, limit = 5): string[] {
  const golden = dfg.edges.filter((edge) => edge.kind === "golden");
  if (golden.length === 0) return [];
  const byId = new Map(dfg.nodes.map((node) => [node.id, node]));
  const incoming = new Set(golden.map((edge) => edge.target));
  const outgoing = new Set(golden.map((edge) => edge.source));
  const starts = dfg.nodes
    .filter((node) => outgoing.has(node.id) && !incoming.has(node.id))
    .sort((a, b) => b.frequency - a.frequency);
  let best: string[] = [];
  for (const start of starts.length > 0 ? starts : dfg.nodes.filter((node) => node.id === golden[0].source)) {
    const path: string[] = [];
    const seen = new Set<string>();
    let current = start.id;
    while (!seen.has(current) && path.length < limit) {
      seen.add(current);
      const node = byId.get(current);
      if (!node) break;
      path.push(node.action);
      const next = golden
        .filter((edge) => edge.source === current && !seen.has(edge.target))
        .sort((a, b) => b.count - a.count)[0];
      if (!next) break;
      current = next.target;
    }
    if (path.length > best.length) best = path;
  }
  return best;
}

export default function RitualsPage() {
  const [data, setData] = useState<Bootstrap | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<GraphMode>("all");
  const [matched, setMatched] = useState<string | null>(null);
  const [synthBusy, setSynthBusy] = useState(false);
  const [detailTab, setDetailTab] = useState<"sop" | "blueprint">("sop");
  const [graphExpanded, setGraphExpanded] = useState(false);
  const [nodeDetail, setNodeDetail] = useState<DfgNode | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const { key: byok } = useByok();

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/bootstrap", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? json.error ?? "bootstrap failed");
      setData(json);
      setSelectedId((cur) => cur ?? json.clusters[0]?.id ?? null);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    const m = sessionStorage.getItem("rituallens:matched");
    if (m) {
      setMatched(m);
      sessionStorage.removeItem("rituallens:matched");
    }
  }, []);

  useEffect(() => {
    if (matched && data) {
      const hit = data.clusters.find((c) => c.ritual_key === matched);
      if (hit) setSelectedId(hit.id);
    }
  }, [matched, data]);

  const selected = useMemo(() => data?.clusters.find((c) => c.id === selectedId) ?? null, [data, selectedId]);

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

  function downloadDraftPlan() {
    if (!selected) return;
    const blueprint = selected.blueprint;
    const sop = selected.sop;
    const lines = [
      `# ${shortWorkflowName(selected)} automation plan`,
      ``,
      `Draft proposal only. RitualLens does not execute payments or change connected apps.`,
      ``,
      `## Proposed steps`,
      ...(blueprint?.steps ?? []).map((step) => `${step.order}. ${actionLabel(step.action)} — ${step.input_contract}; ${step.safety_assertion}`),
      ``,
      `## Human review required`,
      ...(blueprint?.human_in_the_loop_gates ?? []).map((gate) => `- ${gate}`),
      ``,
      `## Rollback boundary`,
      blueprint?.rollback_strategy ?? "No rollback strategy is available.",
      ``,
      `## Estimate`,
      `Up to ${selected.weekly_hours_recoverable.toFixed(1)}h/week of manual work could be recovered, based on ${selected.session_count} synthetic observed sessions. Not a guaranteed saving.`,
      sop?.roi.assumptions ?? "",
    ];
    download(`${selected.ritual_key}-draft-automation-plan.md`, lines.filter(Boolean).join("\n"), "text/markdown");
  }

  if (loading && !data) {
    return (
      <div>
        <PageHeader title="Workflows" subtitle="Loading saved workflows." />
        <div className="grid grid-cols-[210px_minmax(0,1fr)] gap-5" aria-label="Loading saved workflows">
          <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-[62px]" />)}</div>
          <div className="skeleton h-[430px]" />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div>
        <PageHeader title="Workflows" />
        <StatePanel
          tone="danger"
          title="Saved workflows did not load"
          actions={
            <>
              <Button variant="primary" onClick={load}>Try loading again</Button>
              <Link href="/agent" className="btn">Run invoice demo</Link>
            </>
          }
        >
          RitualLens could not load the saved workflow list. No incomplete data is shown.
        </StatePanel>
        <Panel className="mt-5 p-5">
          <h2 className="text-base font-semibold text-ink">No workflow data shown</h2>
          <p className="mt-2 text-sm text-muted">Retry loading, or run the invoice demo to create a safe sample.</p>
        </Panel>
      </div>
    );
  }

  if (!data || data.clusters.length === 0) {
    return (
      <div>
        <PageHeader title="Workflows" />
        <StatePanel
          title="No workflows yet"
          actions={
            <>
              <Link href="/agent" className="btn btn-primary">Run invoice demo</Link>
              <Link href="/agent" className="btn">Import sample demo activity</Link>
            </>
          }
        >
          Run the invoice demo to turn app activity into a workflow.
        </StatePanel>
        <Panel className="mt-5 p-5">
          <h2 className="text-base font-semibold text-ink">What to expect</h2>
          <p className="mt-2 text-sm text-muted">12-second replay → Review cleaned activity → Explore invoice workflow</p>
        </Panel>
      </div>
    );
  }

  if (planOpen && selected) {
    const isInvoicePlan = selected.ritual_key === "ap-3way-invoice";
    const hitlGates = selected.blueprint?.human_in_the_loop_gates ?? [];
    const rollback = selected.blueprint?.rollback_strategy ?? "No rollback strategy is recorded for this draft.";
    return (
      <div>
        <nav aria-label="Breadcrumb" className="mb-5 text-sm text-muted">
          <button type="button" className="hover:text-ink" onClick={() => setPlanOpen(false)}>Workflows</button>
          <span className="mx-2">/</span>
          <button type="button" className="hover:text-ink" onClick={() => setPlanOpen(false)}>{shortWorkflowName(selected)}</button>
          <span className="mx-2">/</span>
          <span className="text-ink">Automation plan</span>
        </nav>
        <PageHeader title={isInvoicePlan ? "Invoice automation plan" : `${shortWorkflowName(selected)} automation plan`} />
        <Panel className="overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-edge text-left text-muted">
                <th className="px-5 py-4 font-medium">Step</th>
                <th className="px-5 py-4 font-medium">Proposed approach</th>
                <th className="px-5 py-4 font-medium">Who decides?</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-edge">
              {(selected.blueprint?.steps ?? []).map((step) => {
                const approach = step.action === "queue_open"
                  ? "Deterministic read-only API/query"
                  : step.action === "review_lines"
                    ? "Deterministic read-only matching with ±0.5% or $25 tolerance, whichever is smaller"
                    : step.action === "fx_calculate"
                      ? "Computation only; stale exchange rates older than 24 hours block automation"
                      : step.action === "approve"
                        ? "Human approval gate"
                        : step.safety_assertion;
                return (
                  <tr key={step.order}>
                    <td className="px-5 py-4 font-medium text-ink">{actionLabel(step.action)}</td>
                    <td className="px-5 py-4 text-muted">{approach}</td>
                    <td className={`px-5 py-4 ${step.kind === "human_approval_gate" ? "font-semibold text-bottleneck" : "text-muted"}`}>
                      {step.kind === "human_approval_gate" ? <span className="inline-flex items-center gap-2"><Icon name="shield" className="h-4 w-4" /> Person decides</span> : "Proposed automation"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
        <div className="mt-5 grid grid-cols-2 gap-5">
          <Panel className="p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink"><Icon name="shield" className="text-bottleneck" /> Guardrails</h2>
            <ul className="mt-4 list-disc space-y-3 pl-6 text-sm leading-relaxed text-muted">
              {isInvoicePlan ? (
                <li>Human review required for bills above $50k, any variance beyond tolerance, and first bill from a new vendor.</li>
              ) : (
                hitlGates.map((gate) => <li key={gate}>Human review required for {gate.charAt(0).toLowerCase() + gate.slice(1)}.</li>)
              )}
              {isInvoicePlan && <li>Exchange rates older than 24 hours block calculation.</li>}
              <li>Rollback: {rollback}</li>
            </ul>
          </Panel>
          <Panel className="p-5">
            <h2 className="text-base font-semibold text-ink">Estimate &amp; assumptions</h2>
            <p className="mt-4 text-sm leading-relaxed text-muted">
              Estimate: <span className="font-semibold text-ink">up to {selected.weekly_hours_recoverable.toFixed(1)}h/week of manual work could be recovered</span>, based on synthetic observed sessions. Not a guaranteed saving.
            </p>
            <Disclosure title="View assumptions" className="mt-4">
              <div className="space-y-2 text-sm leading-relaxed text-muted">
                <p>Based on {selected.session_count} synthetic observed sessions{isInvoicePlan ? " and the time spent in the spreadsheet detour" : " and the manual effort in the observed workflow"}.</p>
                <p>{isInvoicePlan ? "Assumes read-only source access and a current exchange-rate feed. " : "Assumes read-only source access where the draft uses deterministic queries. "}Final approval remains with a person.</p>
                <p>{selected.sop?.roi.assumptions}</p>
              </div>
            </Disclosure>
          </Panel>
        </div>
        <div className="mt-5 rounded-md border border-edge bg-panel px-4 py-3 text-sm text-muted">
          <span className="inline-flex items-center gap-2"><Icon name="info" className="h-4 w-4" /> This is a proposal. RitualLens does not execute payments or change connected apps.</span>
        </div>
        <div className="mt-6 flex gap-3">
          <Button variant="primary" onClick={downloadDraftPlan}><Icon name="download" /> Download draft plan</Button>
          <Button onClick={() => setPlanOpen(false)}>Back to workflow</Button>
        </div>
      </div>
    );
  }

  return (
    <div>
      {selected && (
        <>
          <PageHeader
            title={shortWorkflowName(selected)}
            subtitle={selected.ritual_key === "ap-3way-invoice" ? "Follow the steps, inspect the detour, then review a draft plan." : selected.business_purpose}
          />
          <section className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[205px_minmax(390px,1fr)_205px]">
            <Panel className="min-w-0 p-3">
              <div className="flex items-center justify-between px-2 pb-3 text-sm">
                <h2 className="font-semibold text-ink">Workflows</h2>
                <span className="text-xs text-muted">{data.clusters.length} workflows</span>
              </div>
              <div className="space-y-2">
                {data.clusters.map((cluster) => (
                  <button
                    key={cluster.id}
                    type="button"
                    onClick={() => { setSelectedId(cluster.id); setNodeDetail(null); }}
                    className={`min-h-[48px] w-full rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                      selectedId === cluster.id ? "border-telemetry bg-elevated text-ink" : "border-edge bg-obsidian text-muted hover:text-ink"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-medium">{shortWorkflowName(cluster)}</span>
                      {cluster.ritual_key === "ap-3way-invoice" && <span className="h-2 w-2 rounded-full bg-telemetry" aria-label="Selected invoice workflow" />}
                    </span>
                    {cluster.ritual_key === "ap-3way-invoice" && <span className="mt-1 block text-xs text-muted">{cluster.session_count} sessions · {cluster.shadow_it ? "1 detour" : "no detours"}</span>}
                  </button>
                ))}
              </div>
            </Panel>

            <Panel className="min-w-0 overflow-x-auto p-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-edge pb-4">
                <div className="segmented" role="tablist" aria-label="Workflow steps shown">
                  <button type="button" data-active={mode === "all"} onClick={() => setMode("all")}>All steps</button>
                  <button type="button" data-active={mode === "golden"} onClick={() => setMode("golden")}>Main path</button>
                  <button type="button" data-active={mode === "exception"} onClick={() => setMode("exception")}>Detours</button>
                </div>
                <div className="flex items-center gap-3 text-xs text-muted">
                  <span><span className="mr-1 inline-block h-2 w-2 rounded-sm border border-telemetry" /> Main path</span>
                  <span><span className="mr-1 inline-block h-2 w-2 rounded-sm border border-bottleneck" /> Detour</span>
                  <span><span className="mr-1 inline-block h-2 w-2 rounded-sm border border-dashed border-muted" /> Interruption</span>
                </div>
              </div>
              <SimplifiedProcessMap selected={selected} mode={mode} onInspect={setNodeDetail} />
              <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-edge pt-4 text-sm">
                <span className="font-semibold text-ink">{selected.session_count} observed sessions</span>
                <span className="text-muted">Average <span className="font-semibold text-ink">{formatAverage(selected.avg_duration_seconds)}</span></span>
                <span className="text-muted">Estimated <span className="font-semibold text-telemetry">{selected.weekly_hours_recoverable.toFixed(1)}h/week</span> recoverable</span>
                <button type="button" className="inline-flex min-h-10 items-center text-sm font-medium text-telemetry underline-offset-4 hover:underline" onClick={() => document.getElementById("workflow-technical-details")?.scrollIntoView({ behavior: "smooth" })}>View assumptions</button>
              </div>
            </Panel>

            <Panel className="min-w-0 p-4">
              <h2 className="text-sm font-semibold text-bottleneck">Top detour</h2>
              {selected.ritual_key === "ap-3way-invoice" ? (
                <>
                  <h3 className="mt-2 text-xl font-semibold leading-tight text-ink">Replace or control the spreadsheet currency check</h3>
                  <p className="mt-3 text-sm leading-relaxed text-muted">
                    Review a proposal for calculating currency adjustments without the personal Excel FX grid, which appears in about 28% of bills.
                  </p>
                </>
              ) : (
                <>
                  <h3 className="mt-2 text-xl font-semibold leading-tight text-ink">Review the draft automation boundary</h3>
                  <p className="mt-3 text-sm leading-relaxed text-muted">{selected.sop?.bottlenecks[0]?.issue ?? "Inspect the proposed deterministic steps and human approval gates before using this draft."}</p>
                </>
              )}
              <div className="mt-4 rounded-md border border-edge bg-obsidian px-3 py-3 text-sm text-muted">
                <span className="inline-flex items-center gap-2"><Icon name="shield" className="h-4 w-4 text-telemetry" /> Human approval stays in place</span>
              </div>
              <Button variant="primary" className="mt-4 w-full" onClick={() => setPlanOpen(true)}>Review automation plan</Button>
              <p className="mt-3 text-center text-xs text-muted">Demo automation plan ready. No live changes were made.</p>
            </Panel>
          </section>

          <div id="workflow-technical-details">
            <Disclosure title="Process evidence, SOP, and technical exports" className="mt-6">
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <ProvenanceBadge provenance={selected.provenance} />
                <Button onClick={resynthesize} disabled={synthBusy}>{synthBusy ? "Synthesizing…" : "Regenerate SOP"}</Button>
                <Button onClick={exportSop} disabled={!selected.sop}>Export SOP Markdown</Button>
                <Button onClick={exportMermaid}>Export Mermaid</Button>
                <Button onClick={exportPlaywright} disabled={!selected.blueprint}>Export Playwright TS</Button>
                <Button variant="quiet" onClick={() => setGraphExpanded(true)}>Open fullscreen process map</Button>
              </div>
              <DfgView
                payload={selected.dfg}
                mode={mode}
                height={520}
                highlightActions={matched === selected.ritual_key ? selected.dfg.nodes.map((n) => n.action) : undefined}
                onRitualNodeClick={setNodeDetail}
              />
              <p className="mt-2 font-mono text-xs text-muted">
                graph computed live from {selected.session_count} reconstructed sessions · edge width ∝ transition share · dwell = median time-in-step
              </p>
              <div className="mt-5 border-t border-edge pt-5">
                <div className="segmented" role="tablist" aria-label="Ritual detail">
                  <button type="button" data-active={detailTab === "sop"} onClick={() => setDetailTab("sop")}>SOP &amp; bottlenecks</button>
                  <button type="button" data-active={detailTab === "blueprint"} onClick={() => setDetailTab("blueprint")}>Automation blueprint details</button>
                </div>
                {detailTab === "sop" ? (
                  selected.sop ? (
                    <div className="mt-5 grid grid-cols-2 gap-5 text-sm leading-relaxed">
                      <div>
                        <h3 className="font-semibold text-ink">Structured SOP</h3>
                        <p className="mt-2 text-muted">{selected.sop.business_purpose}</p>
                        <p className="mt-3"><span className="font-medium text-ink">Trigger:</span> <span className="text-muted">{selected.sop.trigger_condition}</span></p>
                        <ol className="mt-4 space-y-2">
                          {selected.sop.steps.map((step) => (
                            <li key={step.order} className="flex gap-2">
                              <span className="font-mono text-xs text-muted">{step.order}.</span>
                              <span><Badge className="mr-2">{step.application}</Badge><span className="text-muted">{step.detail}</span></span>
                            </li>
                          ))}
                        </ol>
                      </div>
                      <div>
                        <h3 className="font-semibold text-ink">Variants, bottlenecks, and assumptions</h3>
                        {selected.sop.variants.map((variant) => <p key={variant.name} className="mt-2 text-muted"><span className="text-ink">{variant.name}:</span> {variant.description}</p>)}
                        {selected.sop.bottlenecks.map((bottleneck) => <p key={bottleneck.step} className="mt-3 text-muted"><span className="font-mono text-xs text-bottleneck">{bottleneck.step}</span> — {bottleneck.issue} (~{bottleneck.weekly_cost_hours}h/week)</p>)}
                        {selected.sop.shadow_it_workaround && <p className="mt-3 text-pii">Shadow-IT workaround: {selected.sop.shadow_it_workaround}</p>}
                        <p className="mt-4 rounded-md border border-edge bg-obsidian p-3 text-muted">{selected.sop.roi.assumptions}</p>
                      </div>
                    </div>
                  ) : <p className="mt-5 text-sm text-muted">No SOP yet — regenerate to synthesize.</p>
                ) : selected.blueprint ? (
                  <div className="mt-5 space-y-3">
                    {selected.blueprint.steps.map((step) => (
                      <div key={step.order} className="rounded-md border border-edge bg-obsidian p-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-muted">{step.order}.</span>
                          <span className="font-medium text-ink">{actionLabel(step.action)}</span>
                          <Badge tone={step.kind === "human_approval_gate" ? "warn" : "cyan"}>{step.kind.replace(/_/g, " ")}</Badge>
                          <span className="ml-auto font-mono text-xs text-muted">{Math.round(step.manual_seconds / 60)}m → {step.automated_seconds}s</span>
                        </div>
                        <div className="mt-2 grid grid-cols-2 gap-3 text-xs leading-relaxed text-muted">
                          <p><span className="font-mono">input:</span> {step.input_contract}</p>
                          <p><span className="font-mono">output:</span> {step.output_contract}</p>
                          <p><span className="font-mono">assertion:</span> {step.safety_assertion}</p>
                          <p><span className="font-mono">rollback:</span> {step.rollback}</p>
                        </div>
                      </div>
                    ))}
                    <p className="text-sm text-muted"><span className="font-medium text-bottleneck">Human approval gates:</span> {selected.blueprint.human_in_the_loop_gates.join(" · ")}</p>
                    <details className="rounded-md border border-edge bg-obsidian p-3">
                      <summary className="cursor-pointer text-sm font-medium text-telemetry">Playwright scaffold</summary>
                      <pre className="sqlblock mt-3 max-h-64 overflow-y-auto scrollthin">{selected.blueprint.playwright_scaffold}</pre>
                    </details>
                    <p className="font-mono text-xs text-muted">scaffolding for human review — never executed by RitualLens</p>
                  </div>
                ) : <p className="mt-5 text-sm text-muted">No blueprint yet.</p>}
              </div>
            </Disclosure>
          </div>
        </>
      )}

      {nodeDetail && <NodeDetailDrawer node={nodeDetail} onClose={() => setNodeDetail(null)} />}

      {graphExpanded && selected && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/78 p-5 backdrop-blur-sm" onClick={() => setGraphExpanded(false)}>
          <div className="flex items-center gap-3 pb-3" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-base font-semibold">{selected.name} — process map</h2>
            <span className="text-xs text-muted">click a node to inspect telemetry · pan/zoom enabled</span>
            <Button className="ml-auto" onClick={() => setGraphExpanded(false)}>Close fullscreen</Button>
          </div>
          <div className="min-h-0 flex-1" onClick={(e) => e.stopPropagation()}>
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
      <footer className="mt-10 border-t border-edge pt-5 text-xs text-muted">Prepared locally from synthetic demo data.</footer>
    </div>
  );
}

function SimplifiedProcessMap({ selected, mode, onInspect }: { selected: Cluster; mode: GraphMode; onInspect: (node: DfgNode) => void }) {
  const isInvoice = selected.ritual_key === "ap-3way-invoice";
  const byAction = new Map(selected.dfg.nodes.map((node) => [node.action, node]));
  const mainActions = isInvoice ? AP_MAIN : goldenPathActions(selected.dfg);
  const mainActionSet = new Set(mainActions);
  const detourActions = isInvoice ? AP_DETOUR : selected.dfg.nodes.filter((node) => !mainActionSet.has(node.action) && !/slack|email/.test(node.action) && selected.dfg.edges.some((edge) => edge.kind !== "golden" && (edge.source === node.id || edge.target === node.id))).slice(0, 3).map((node) => node.action);
  const mainNodes = mainActions.map((action) => byAction.get(action)).filter((node): node is DfgNode => Boolean(node));
  const detourNodes = detourActions.map((action) => byAction.get(action)).filter((node): node is DfgNode => Boolean(node));
  const interruption = selected.dfg.nodes.find((node) => /slack|email/.test(node.action));
  const nodeById = new Map(selected.dfg.nodes.map((node) => [node.id, node]));
  const detourActionSet = new Set(detourActions);
  const entryEdge = selected.dfg.edges
    .filter((edge) => edge.kind !== "golden")
    .map((edge) => ({ edge, source: nodeById.get(edge.source), target: nodeById.get(edge.target) }))
    .filter((item) => item.source && item.target && mainActionSet.has(item.source.action) && detourActionSet.has(item.target.action))
    .sort((a, b) => b.edge.count - a.edge.count)[0];
  const resumeEdge = selected.dfg.edges
    .filter((edge) => edge.kind !== "golden")
    .map((edge) => ({ edge, source: nodeById.get(edge.source), target: nodeById.get(edge.target) }))
    .filter((item) => item.source && item.target && detourActionSet.has(item.source.action) && mainActionSet.has(item.target.action))
    .sort((a, b) => b.edge.count - a.edge.count)[0];
  const detourEntryLabel = entryEdge?.source ? actionLabel(entryEdge.source.action, entryEdge.source.label) : null;
  const detourResumeLabel = resumeEdge?.target ? actionLabel(resumeEdge.target.action, resumeEdge.target.label) : null;
  const showMain = mode !== "exception";
  const showDetours = mode !== "golden";

  function nodeCard(node: DfgNode, index: number, kind: "main" | "detour") {
    return (
      <button
        key={node.id}
        type="button"
        onClick={() => onInspect(node)}
        className={`min-h-[54px] rounded-md border px-3 py-2 text-left text-sm transition-colors ${
          kind === "main" ? "border-telemetry/80 bg-elevated hover:border-telemetry" : "border-bottleneck/70 bg-obsidian hover:border-bottleneck"
        }`}
      >
        <span className={`block text-xs ${kind === "main" ? "text-telemetry" : "text-bottleneck"}`}>{kind === "main" ? `Step ${index + 1}` : `Detour ${index + 1}`}</span>
        <span className="mt-0.5 block font-medium text-ink">{actionLabel(node.action, node.label)}</span>
      </button>
    );
  }

  return (
    <div className="mt-5 space-y-5">
      {showMain && (
        <div className="grid grid-cols-5 items-center gap-2">
          {mainNodes.map((node, index) => (
            <div key={node.id} className="flex items-center gap-2">
              <div className="min-w-0 flex-1">{nodeCard(node, index, "main")}</div>
              {index < mainNodes.length - 1 && <span className="text-muted">→</span>}
            </div>
          ))}
        </div>
      )}
      {showDetours && detourNodes.length > 0 && (
        <div>
          {detourEntryLabel && <p className="mb-2 text-sm font-medium text-bottleneck">↳ Detour at {detourEntryLabel}</p>}
          <div className="grid grid-cols-3 items-center gap-2">
            {detourNodes.map((node, index) => (
              <div key={node.id} className="flex items-center gap-2">
                <div className="min-w-0 flex-1">{nodeCard(node, index, "detour")}</div>
                {index < detourNodes.length - 1 && <span className="text-bottleneck">→</span>}
              </div>
            ))}
          </div>
          {detourResumeLabel && <p className="mt-2 text-right text-sm text-bottleneck">↱ Resume at {detourResumeLabel}</p>}
        </div>
      )}
      {showDetours && interruption && (
        <div className="flex items-center gap-4">
          <button type="button" onClick={() => onInspect(interruption)} className="rounded-md border border-dashed border-muted px-4 py-3 text-left text-sm">
            <span className="flex items-center gap-2 font-medium text-ink"><Icon name="bell" className="h-4 w-4 text-muted" /> {actionLabel(interruption.action, interruption.label)}</span>
            <span className="mt-1 block text-xs text-muted">Not part of the main workflow</span>
          </button>
          <span className="text-sm text-muted">Seen between workflow steps</span>
        </div>
      )}
      {mainNodes.length === 0 && <p className="text-sm text-muted">No process steps are available for this workflow yet.</p>}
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
