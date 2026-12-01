"use client";

import { useMemo, useRef } from "react";
import dagre from "@dagrejs/dagre";
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  MarkerType,
  type Node,
  type Edge,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { DfgPayload } from "@/engine/types";

const EDGE_COLORS = {
  golden: "#10B981",
  exception: "#F59E0B",
  shadow: "#EF4444",
};

export type GraphMode = "golden" | "exception" | "shadow";

type Lane = "erp" | "spreadsheet" | "comms";

const LANES: { id: Lane; label: string; y: number; color: string }[] = [
  { id: "erp", label: "ERP / systems of record", y: 0, color: "#06B6D4" },
  { id: "spreadsheet", label: "Spreadsheet workaround", y: 190, color: "#F59E0B" },
  { id: "comms", label: "Comms / ticketing", y: 380, color: "#A1A1AA" },
];

function laneFor(action: string, apps: string[]): Lane {
  const appText = apps.join(" ").toLowerCase();
  if (action.startsWith("fx_") || appText.includes("excel")) return "spreadsheet";
  if (
    action.includes("slack") ||
    action.includes("email") ||
    action.includes("escalation") ||
    action.includes("evidence") ||
    appText.includes("slack") ||
    appText.includes("outlook") ||
    appText.includes("zendesk") ||
    appText.includes("jira")
  ) return "comms";
  return "erp";
}

function fmtMs(ms?: number): string {
  if (!ms) return "0s";
  return ms >= 60000 ? `${(ms / 60000).toFixed(1)}m` : `${Math.max(1, Math.round(ms / 1000))}s`;
}

function layoutSwimlanes(payload: DfgPayload) {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "LR", nodesep: 42, ranksep: 118, marginx: 0, marginy: 0 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of payload.nodes) g.setNode(n.id, { width: 212, height: 92 });
  for (const e of payload.edges) if (e.source !== e.target) g.setEdge(e.source, e.target);
  dagre.layout(g);

  const base = new Map<string, { x: number; y: number; lane: Lane }>();
  const byLaneRank = new Map<string, string[]>();
  for (const n of payload.nodes) {
    const d = g.node(n.id);
    const lane = laneFor(n.action, n.apps);
    const x = (d?.x ?? 0) - 106;
    const rank = Math.round(x / 260);
    const key = `${lane}:${rank}`;
    const arr = byLaneRank.get(key) ?? [];
    arr.push(n.id);
    byLaneRank.set(key, arr);
    base.set(n.id, { x, y: 0, lane });
  }
  for (const [key, ids] of byLaneRank) {
    const lane = key.split(":")[0] as Lane;
    const laneY = LANES.find((l) => l.id === lane)?.y ?? 0;
    ids.forEach((id, i) => {
      const cur = base.get(id)!;
      cur.y = laneY + (i - (ids.length - 1) / 2) * 88;
      base.set(id, cur);
    });
  }
  return base;
}

export function DfgView({
  payload,
  mode,
  highlightActions,
  height = 560,
}: {
  payload: DfgPayload;
  mode: GraphMode;
  highlightActions?: string[];
  height?: number;
}) {
  const flow = useRef<ReactFlowInstance | null>(null);
  const { nodes, edges } = useMemo(() => {
    const positions = layoutSwimlanes(payload);
    const filteredEdges = payload.edges.filter((e) =>
      mode === "golden" ? e.kind === "golden" : mode === "exception" ? e.kind !== "shadow" : true
    );
    const xs = payload.nodes.map((n) => positions.get(n.id)?.x ?? 0);
    const minX = Math.min(0, ...xs) - 150;
    const maxX = Math.max(520, ...xs) + 300;

    const laneNodes: Node[] = LANES.map((lane) => ({
      id: `lane-${lane.id}`,
      position: { x: minX + 150, y: lane.y - 46 },
      data: { label: lane.label, color: lane.color, width: maxX - minX - 150 },
      type: "lane",
      selectable: false,
      draggable: false,
      zIndex: -10,
    })) as Node[];

    const nodes: Node[] = payload.nodes.map((n) => {
      const pos = positions.get(n.id) ?? { x: 0, y: 0, lane: "erp" as Lane };
      const hl = highlightActions?.includes(n.action);
      return {
        id: n.id,
        position: { x: pos.x, y: pos.y },
        data: {
          label: n.label,
          frequency: n.frequency,
          dwell: n.medianDwellMs,
          apps: n.apps,
          lane: pos.lane,
          highlight: hl,
        },
        type: "ritual",
        zIndex: 2,
      } as Node;
    });

    const edges: Edge[] = filteredEdges.map((e) => ({
      id: `${e.source}-${e.target}`,
      source: e.source,
      target: e.target,
      animated: e.kind === "golden",
      label: `${Math.round(e.pct * 100)}% · ${fmtMs(e.medianTransitionMs)}`,
      type: "smoothstep",
      style: { stroke: EDGE_COLORS[e.kind], strokeWidth: Math.max(1.4, e.pct * 4.2), strokeOpacity: 0.92 },
      labelStyle: { fill: "#d4d4d8", fontSize: 10, fontFamily: "JetBrains Mono" },
      labelBgStyle: { fill: "#111113", fillOpacity: 0.94 },
      labelBgPadding: [4, 3] as [number, number],
      labelBgBorderRadius: 4,
      markerEnd: { type: MarkerType.ArrowClosed, color: EDGE_COLORS[e.kind], width: 16, height: 16 },
    }));
    return { nodes: [...laneNodes, ...nodes], edges };
  }, [payload, mode, highlightActions]);

  return (
    <div className="w-full rounded-xl border border-edge/70 bg-obsidian/70 overflow-hidden max-md:!h-[420px]" style={{ height }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onInit={(instance) => {
          flow.current = instance;
          requestAnimationFrame(() => instance.setViewport({ x: 48, y: 62, zoom: 0.78 }));
        }}
        onNodeClick={(_, node) => {
          if (node.type === "ritual") {
            flow.current?.fitView({ nodes: [{ id: node.id }], duration: 350, padding: 0.65, maxZoom: 1.25 });
          }
        }}
        minZoom={0.28}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable
      >
        <Background color="#222226" gap={24} size={1} />
        <Controls showInteractive={false} position="bottom-right" />
      </ReactFlow>
    </div>
  );
}

function LaneNode({ data }: { data: { label: string; color: string; width: number } }) {
  return (
    <div
      className="h-[92px] rounded-xl border backdrop-blur-[1px] px-4 py-3 pointer-events-none"
      style={{ width: data.width, background: `${data.color}08`, borderColor: `${data.color}30` }}
    >
      <div className="text-[10px] uppercase tracking-[0.16em] font-mono" style={{ color: data.color }}>
        {data.label}
      </div>
    </div>
  );
}

function RitualNode({ data }: { data: { label: string; frequency: number; dwell: number; apps: string[]; lane: Lane; highlight?: boolean } }) {
  const laneColor = LANES.find((l) => l.id === data.lane)?.color ?? "#06B6D4";
  return (
    <div
      className={`panel w-[212px] h-[92px] px-3.5 py-3 shadow-[0_10px_28px_rgba(0,0,0,0.28)] ${
        data.highlight ? "!border-telemetry shadow-[0_0_22px_rgba(6,182,212,0.35)]" : ""
      }`}
      style={{ borderLeft: `3px solid ${laneColor}` }}
    >
      <div className="text-[14px] font-medium leading-tight tracking-[-0.01em]">{data.label}</div>
      <div className="flex items-center gap-2 mt-2.5">
        <span className="badge !text-[9.5px] !py-0">×{data.frequency}</span>
        <span className="font-mono text-[11px] text-muted">{fmtMs(data.dwell)} dwell</span>
      </div>
      <div className="text-[10px] text-muted/75 mt-1.5 font-mono truncate">{data.apps.join(" · ")}</div>
    </div>
  );
}

function RitualNodeWithHandles(props: { data: { label: string; frequency: number; dwell: number; apps: string[]; lane: Lane; highlight?: boolean } }) {
  return (
    <div>
      <Handle type="target" position={Position.Left} style={{ opacity: 0 }} />
      <RitualNode data={props.data} />
      <Handle type="source" position={Position.Right} style={{ opacity: 0 }} />
    </div>
  );
}

const nodeTypes = { ritual: RitualNodeWithHandles, lane: LaneNode };
