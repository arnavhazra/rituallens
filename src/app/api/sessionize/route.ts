import { NextResponse } from "next/server";
import { z } from "zod";
import { parseSqlSections, runSessionizer } from "@/engine/sessionizer";
import { makeRunner } from "@/server/db";
import { rateLimit, clientIp } from "@/server/ratelimit";
import { SESSIONIZE_SQL } from "@/server/sql-text.gen";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BodySchema = z.object({
  dataset_id: z.string().uuid(),
  method: z.enum(["naive", "hybrid", "both"]).default("both"),
  inactivity_gap_seconds: z.number().min(30).max(600).default(180),
  stitch_threshold: z.number().min(0.6).max(0.92).default(0.74),
});

export async function POST(req: Request) {
  if (!rateLimit(`sessionize:${clientIp(req)}`, 30, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  const body = BodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  const { dataset_id, method, inactivity_gap_seconds, stitch_threshold } = body.data;

  const runner = makeRunner();
  const sections = parseSqlSections(SESSIONIZE_SQL);
  const methods = method === "both" ? (["naive", "hybrid"] as const) : [method];
  const out: Record<string, unknown> = {};
  for (const m of methods) {
    const res = await runSessionizer(runner, sections[m], m, dataset_id, inactivity_gap_seconds, stitch_threshold);
    out[m] = {
      sql: res.sql,
      latencyMs: Math.round(res.latencyMs * 10) / 10,
      rowCount: res.rowCount,
      sessions: res.sessions.map((s) => ({
        session_key: s.session_key,
        actor_id: s.actor_id,
        start_ts: s.start_ts,
        end_ts: s.end_ts,
        event_count: s.event_count,
        trace_text: s.trace_text.slice(0, 600),
        event_ids: s.event_ids,
      })),
    };
  }
  return NextResponse.json({
    dataset_id,
    params: { inactivity_gap_seconds, stitch_threshold },
    hnsw_mode: "exact-scan-over-filtered-cte",
    iterative_scan: "verified available on this Neon deployment (pgvector 0.8.x); exact scan preferred at benchmark scale — see Architecture drawer",
    ...out,
  });
}
