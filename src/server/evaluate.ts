// Server-side eval orchestration shared by scripts/eval-ci.ts and /api/evals/run.
import { parseSqlSections, runSessionizer } from "@/engine/sessionizer";
import { bcubed, boundaryF1, dlSequenceSimilarity, pairwiseAri, variantRecall, type EvalEvent } from "@/engine/evals";
import { auditResidualPii } from "@/engine/privacy";
import type { SqlRunner, EvalMetrics } from "@/engine/types";
import { SESSIONIZE_SQL } from "./sql-text.gen";

export function loadSections(): { naive: string; hybrid: string } {
  return parseSqlSections(SESSIONIZE_SQL);
}

export interface EvalOutput {
  metrics: EvalMetrics;
  details: {
    naiveSessionCount: number;
    hybridSessionCount: number;
    naiveLatencyMs: number;
    hybridLatencyMs: number;
    naiveSql: string;
    hybridSql: string;
    eventCount: number;
  };
  predictions: {
    naive: Record<string, string>;
    hybrid: Record<string, string>;
  };
}

export async function evaluateDataset(
  runner: SqlRunner,
  datasetId: string,
  gapSeconds: number,
  stitchThreshold: number
): Promise<EvalOutput> {
  const sections = loadSections();
  const naive = await runSessionizer(runner, sections.naive, "naive", datasetId, gapSeconds, stitchThreshold);
  const hybrid = await runSessionizer(runner, sections.hybrid, "hybrid", datasetId, gapSeconds, stitchThreshold);

  const rows = await runner.query<{
    id: string; actor_id: string; ts: string; ground_truth_session_id: string | null;
    canonical_action: string; is_variant: boolean;
    window_title_redacted: string; ui_element_hint: string; visual_caption: string | null;
  }>(
    `select id, actor_id, ts, ground_truth_session_id, canonical_action, is_variant,
            window_title_redacted, ui_element_hint, visual_caption
     from raw_events where dataset_id = $1`,
    [datasetId]
  );

  const events: EvalEvent[] = rows.map((r) => ({
    id: r.id,
    actor_id: r.actor_id,
    ts: new Date(r.ts).toISOString(),
    truth: r.ground_truth_session_id,
    canonical_action: r.canonical_action,
    is_variant: r.is_variant,
  }));

  const toPred = (sessions: typeof naive.sessions): Map<string, string> => {
    const m = new Map<string, string>();
    for (const s of sessions) {
      for (const id of s.event_ids) m.set(id, `${s.actor_id}:${s.session_key}`);
    }
    return m;
  };
  const naivePred = toPred(naive.sessions);
  const hybridPred = toPred(hybrid.sessions);

  const nb = bcubed(events, naivePred);
  const hb = bcubed(events, hybridPred);

  // PII leakage audit over every text field that could flow into an LLM prompt.
  let samples = 0;
  let leaks = 0;
  for (const r of rows) {
    for (const text of [r.window_title_redacted, r.ui_element_hint, r.visual_caption ?? ""]) {
      if (!text) continue;
      samples++;
      if (auditResidualPii(text).length > 0) leaks++;
    }
  }

  const metrics: EvalMetrics = {
    naive_bcubed_f1: nb.f1,
    hybrid_bcubed_f1: hb.f1,
    naive_bcubed_precision: nb.precision,
    naive_bcubed_recall: nb.recall,
    hybrid_bcubed_precision: hb.precision,
    hybrid_bcubed_recall: hb.recall,
    naive_boundary_f1: boundaryF1(events, naivePred),
    hybrid_boundary_f1: boundaryF1(events, hybridPred),
    naive_dl_similarity: dlSequenceSimilarity(events, naivePred),
    hybrid_dl_similarity: dlSequenceSimilarity(events, hybridPred),
    naive_ari: pairwiseAri(events, naivePred),
    hybrid_ari: pairwiseAri(events, hybridPred),
    variant_recall: variantRecall(events, hybridPred),
    schema_adherence: 1, // refined by callers that validate sampled LLM outputs
    pii_leakage_rate: samples ? leaks / samples : 0,
    avg_latency_ms: (naive.latencyMs + hybrid.latencyMs) / 2,
    marginal_cost_per_1k: 0, // deterministic metrics cost nothing; LLM judging is cached+sampled
  };

  return {
    metrics,
    details: {
      naiveSessionCount: naive.sessions.length,
      hybridSessionCount: hybrid.sessions.length,
      naiveLatencyMs: naive.latencyMs,
      hybridLatencyMs: hybrid.latencyMs,
      naiveSql: naive.sql,
      hybridSql: hybrid.sql,
      eventCount: rows.length,
    },
    predictions: {
      naive: Object.fromEntries(naivePred),
      hybrid: Object.fromEntries(hybridPred),
    },
  };
}

export function gateFailures(m: EvalMetrics): string[] {
  const failures: string[] = [];
  if (m.pii_leakage_rate > 0) failures.push(`pii_leakage_rate ${m.pii_leakage_rate.toFixed(4)} > 0`);
  if (m.hybrid_bcubed_f1 < 0.8) failures.push(`hybrid_bcubed_f1 ${m.hybrid_bcubed_f1.toFixed(4)} < 0.80`);
  if (m.hybrid_bcubed_f1 <= m.naive_bcubed_f1 + 0.15)
    failures.push(`hybrid_bcubed_f1 ${m.hybrid_bcubed_f1.toFixed(4)} <= naive_bcubed_f1 ${m.naive_bcubed_f1.toFixed(4)} + 0.15`);
  return failures;
}
