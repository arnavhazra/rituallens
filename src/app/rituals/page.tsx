"use client";

import { useEffect, useMemo, useState } from "react";
import { DfgView, type GraphMode } from "@/components/DfgView";
import { ProvenanceBadge } from "@/components/ProvenanceBadge";
import { useByok } from "@/components/Shell";
import type { DfgPayload } from "@/engine/types";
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

export default function RitualsPage() {
  const [data, setData] = useState<Bootstrap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<GraphMode>("golden");
  const [matched, setMatched] = useState<string | null>(null);
  const [synthBusy, setSynthBusy] = useState(false);
  const [detailTab, setDetailTab] = useState<"sop" | "blueprint">("sop");
  const [graphExpanded, setGraphExpanded] = useState(false);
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
              onClick={() => setSelectedId(c.id)}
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
                <div className="ml-auto flex items-center gap-1.5">
                  {(["golden", "exception", "shadow"] as GraphMode[]).map((m) => (
                    <button
                      key={m}
                      onClick={() => setMode(m)}
                      className={`btn !px-2.5 !py-1 !text-[11px] ${mode === m ? "!border-telemetry text-telemetry" : ""}`}
                    >
                      {m === "golden" ? "Golden Path" : m === "exception" ? "Exceptions / Rework" : "Shadow-IT Bottlenecks"}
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
              />
              <div className="text-[10.5px] text-muted font-mono mt-2">
                graph computed live from {selected.session_count} reconstructed sessions · edge width ∝ transition share · dwell = median time-in-step
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="segmented" role="tablist" aria-label="ritual detail">
                <button data-active={detailTab === "sop"} onClick={() => setDetailTab("sop")}>SOP & Bottlenecks</button>
                <button data-active={detailTab === "blueprint"} onClick={() => setDetailTab("blueprint")}>Automation Blueprint & Dry-Run</button>
              </div>
              <span className="text-[10.5px] font-mono text-muted">one focused workspace — no side-by-side wall of text</span>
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

      {graphExpanded && selected && (
        <div className="fixed inset-0 z-50 bg-black/78 backdrop-blur-sm p-5 flex flex-col" onClick={() => setGraphExpanded(false)}>
          <div className="flex items-center gap-3 pb-3" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-[15px] font-semibold">{selected.name} — process map</h2>
            <span className="text-[11px] font-mono text-muted">click a node to focus · pan/zoom enabled</span>
            <button className="btn ml-auto !py-1.5 !text-xs" onClick={() => setGraphExpanded(false)}>Close fullscreen</button>
          </div>
          <div className="flex-1 min-h-0" onClick={(e) => e.stopPropagation()}>
            <DfgView
              payload={selected.dfg}
              mode={mode}
              height={Math.max(620, Math.round((typeof window !== "undefined" ? window.innerHeight : 900) - 120))}
              highlightActions={matched === selected.ritual_key ? selected.dfg.nodes.map((n) => n.action) : undefined}
            />
          </div>
        </div>
      )}
    </div>
  );
}
