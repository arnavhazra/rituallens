"use client";

import { useMemo } from "react";
import { ReactFlow, Background, Controls, type Node, type Edge, MarkerType } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { layoutDfg } from "@/engine/clustering";
import type { DfgPayload } from "@/engine/types";

const EDGE_COLORS = {
  golden: "#10B981",
  exception: "#F59E0B",
  shadow: "#EF4444",
};

export type GraphMode = "golden" | "exception" | "shadow";

export function DfgView({
  payload,
  mode,
  highlightActions,
}: {
  payload: DfgPayload;
  mode: GraphMode;
  highlightActions?: string[];
}) {
  const { nodes, edges } = useMemo(() => {
    const positions = layoutDfg(payload);
    const filteredEdges = payload.edges.filter((e) =>
      mode === "golden" ? e.kind === "golden" : mode === "exception" ? e.kind !== "shadow" : true
    );
    const nodes: Node[] = payload.nodes.map((n) => {
      const pos = positions.get(n.id) ?? { x: 0, y: 0 };
      const hl = highlightActions?.includes(n.action);
      return {
        id: n.id,
        position: pos,
        data: {
          label: n.label,
          frequency: n.frequency,
          dwell: n.medianDwellMs,
          apps: n.apps,
          highlight: hl,
        },
        type: "ritual",
      } as Node;
    });
    const edges: Edge[] = filteredEdges.map((e) => ({
      id: `${e.source}-${e.target}`,
      source: e.source,
      target: e.target,
      animated: e.kind === "golden",
      label: `${Math.round(e.pct * 100)}%`,
      style: { stroke: EDGE_COLORS[e.kind], strokeWidth: Math.max(1.2, e.pct * 3.5) },
      labelStyle: { fill: "#a1a1aa", fontSize: 10, fontFamily: "JetBrains Mono" },
      labelBgStyle: { fill: "#111113", fillOpacity: 0.9 },
      labelBgPadding: [3, 2] as [number, number],
      markerEnd: { type: MarkerType.ArrowClosed, color: EDGE_COLORS[e.kind], width: 14, height: 14 },
    }));
    return { nodes, edges };
  }, [payload, mode, highlightActions]);

  return (
    <div className="h-[460px] w-full">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.25, maxZoom: 1.5 }}
        minZoom={0.4}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
      >
        <Background color="#27272a" gap={22} size={1} />
        <Controls showInteractive={false} position="bottom-right" />
      </ReactFlow>
    </div>
  );
}

function RitualNode({ data }: { data: { label: string; frequency: number; dwell: number; apps: string[]; highlight?: boolean } }) {
  return (
    <div
      className={`panel px-3 py-2 min-w-[168px] ${data.highlight ? "!border-telemetry shadow-[0_0_18px_rgba(6,182,212,0.35)]" : ""}`}
      style={{ borderWidth: 1 }}
    >
      <div className="text-[12px] font-medium leading-tight">{data.label}</div>
      <div className="flex items-center gap-2 mt-1.5">
        <span className="badge !text-[10px] !py-0">×{data.frequency}</span>
        <span className="font-mono text-[10px] text-muted">
          {data.dwell >= 60000 ? `${(data.dwell / 60000).toFixed(1)}m` : `${Math.round(data.dwell / 1000)}s`} dwell
        </span>
      </div>
      <div className="text-[9.5px] text-muted/70 mt-0.5 font-mono truncate max-w-[170px]">{data.apps.join(" · ")}</div>
      <div className="absolute -left-px top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-edge" style={{ left: -4 }} />
      <div className="absolute -right-1 top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-edge" style={{ right: -4 }} />
    </div>
  );
}

import { Handle, Position } from "@xyflow/react";

function RitualNodeWithHandles(props: { data: { label: string; frequency: number; dwell: number; apps: string[]; highlight?: boolean } }) {
  return (
    <div>
      <Handle type="target" position={Position.Left} style={{ opacity: 0 }} />
      <RitualNode data={props.data} />
      <Handle type="source" position={Position.Right} style={{ opacity: 0 }} />
    </div>
  );
}

const nodeTypes = { ritual: RitualNodeWithHandles };
