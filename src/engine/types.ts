// Framework-agnostic shared types. Zero Next.js/React imports in src/engine.

export interface SqlRunner {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

export interface RawEventRow {
  id: string;
  dataset_id: string;
  actor_id: string;
  ts: string;
  app_name: string;
  app_bundle_id: string;
  ax_role: string;
  ax_path: string;
  url_domain: string | null;
  window_title_redacted: string;
  event_type: string;
  ui_element_hint: string;
  visual_caption: string | null;
  idle_ms: number;
  keyframe_diff_pct: number | null;
  pii_entities_stripped: PiiEntity[];
  entity_anchor_hash: string | null;
  embedding: number[] | null;
  embedding_model: string;
  visual_caption_provenance: string | null;
  canonical_action: string;
  ground_truth_session_id: string | null;
  ground_truth_ritual_id: string | null;
  is_variant: boolean;
}

export interface PiiEntity {
  type: string;
  token: string;
  hash: string;
  bucket?: string;
}

export interface SessionRow {
  session_key: string;
  actor_id: string;
  start_ts: string;
  end_ts: string;
  event_count: number;
  event_ids: string[];
  trace_text: string;
  centroid: number[] | null;
}

export interface SessionizeResult {
  method: "naive" | "hybrid";
  sql: string;
  latencyMs: number;
  rowCount: number;
  sessions: SessionRow[];
}

export interface EvalMetrics {
  naive_bcubed_f1: number;
  hybrid_bcubed_f1: number;
  naive_bcubed_precision: number;
  naive_bcubed_recall: number;
  hybrid_bcubed_precision: number;
  hybrid_bcubed_recall: number;
  naive_boundary_f1: number;
  hybrid_boundary_f1: number;
  naive_dl_similarity: number;
  hybrid_dl_similarity: number;
  naive_ari: number;
  hybrid_ari: number;
  variant_recall: number;
  schema_adherence: number;
  pii_leakage_rate: number;
  avg_latency_ms: number;
  marginal_cost_per_1k: number;
}

export interface EvalGateResult {
  pass: boolean;
  failures: string[];
  metrics: EvalMetrics;
}

export interface DfgNodeEvidence {
  event_id: string;
  ts: string;
  app_name: string;
  app_bundle_id: string;
  ax_role: string;
  ui_element_hint: string;
  window_title_redacted: string;
  step_trace: string[];
}

export interface DfgNode {
  id: string;
  action: string;
  label: string;
  frequency: number;
  medianDwellMs: number;
  apps: string[];
  evidence: DfgNodeEvidence[];
}

export interface DfgEdge {
  source: string;
  target: string;
  count: number;
  pct: number;
  kind: "golden" | "exception" | "shadow";
  medianTransitionMs?: number;
}

export interface DfgPayload {
  nodes: DfgNode[];
  edges: DfgEdge[];
}
