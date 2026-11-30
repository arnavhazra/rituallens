import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { EvalConfigSchema } from "@/engine/schemas";
import { evaluateDataset, gateFailures } from "@/server/evaluate";
import { makeRunner, getDatabaseUrl } from "@/server/db";
import { rateLimit, clientIp } from "@/server/ratelimit";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: Request) {
  if (!rateLimit(`evals:${clientIp(req)}`, 12, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  const body = EvalConfigSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "invalid_body", issues: body.error.issues.slice(0, 10) }, { status: 400 });
  const cfg = body.data;

  const runner = makeRunner();
  const out = await evaluateDataset(runner, cfg.dataset_id, cfg.inactivity_gap_seconds, cfg.stitch_threshold);
  const failures = gateFailures(out.metrics);

  const sql = neon(getDatabaseUrl());
  const ins = await sql(
    `insert into eval_runs (dataset_id, label, config, metrics) values ($1,$2,$3,$4) returning id, created_at`,
    [cfg.dataset_id, cfg.label || "adhoc-ui-run", JSON.stringify({ ...cfg, model: cfg.model, prompt_version: cfg.prompt_version }), JSON.stringify(out.metrics)]
  );

  return NextResponse.json({
    id: (ins[0] as { id: string }).id,
    created_at: (ins[0] as { created_at: string }).created_at,
    metrics: out.metrics,
    gates: { pass: failures.length === 0, failures },
    details: {
      naive_sessions: out.details.naiveSessionCount,
      hybrid_sessions: out.details.hybridSessionCount,
      naive_latency_ms: Math.round(out.details.naiveLatencyMs),
      hybrid_latency_ms: Math.round(out.details.hybridLatencyMs),
      naive_sql: out.details.naiveSql,
      hybrid_sql: out.details.hybridSql,
      event_count: out.details.eventCount,
    },
    predictions: out.predictions,
  });
}
