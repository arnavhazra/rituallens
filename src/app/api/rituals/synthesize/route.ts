import { NextResponse } from "next/server";
import { z } from "zod";
import { neon } from "@neondatabase/serverless";
import { SopSchema } from "@/engine/schemas";
import { synthesizeSop, synthesizeBlueprint, RITUAL_DEFS, sopSynthesisMessages, enforceMeasuredRoi } from "@/server/rituals";
import { structuredLlmCall, provenanceLabel, TEXT_CHAIN } from "@/server/openrouter";
import { getDatabaseUrl } from "@/server/db";
import { rateLimit, clientIp } from "@/server/ratelimit";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BodySchema = z.object({
  cluster_id: z.string().uuid(),
  cache_bypass: z.boolean().default(false),
});

export async function POST(req: Request) {
  if (!rateLimit(`synthesize:${clientIp(req)}`, 15, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  const body = BodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });

  const sql = neon(getDatabaseUrl());
  const rows = await sql(`select * from ritual_clusters where id = $1`, [body.data.cluster_id]);
  if ((rows as unknown[]).length === 0) return NextResponse.json({ error: "cluster_not_found" }, { status: 404 });
  const cluster = rows[0] as {
    ritual_key: string; weekly_hours: number; sop: { roi?: object } | null; dataset_id: string;
  };
  const def = RITUAL_DEFS[cluster.ritual_key];
  if (!def) return NextResponse.json({ error: "unknown_ritual_key" }, { status: 422 });

  const [sess] = await sql(
    `select count(*)::text as n from discovered_sessions where cluster_id = $1 and method = 'hybrid'`,
    [body.data.cluster_id]
  );
  const sessions = Number((sess as { n: string })?.n ?? 0);

  const stats = { sessions, weeklyHours: cluster.weekly_hours };
  const fallbackSop = synthesizeSop(cluster.ritual_key, stats);

  const result = await structuredLlmCall({
    task: `sop-synthesize:${cluster.ritual_key}`,
    promptVersion: "sop-v1",
    chain: TEXT_CHAIN,
    cacheBypass: body.data.cache_bypass,
    byokKey: req.headers.get("x-openrouter-key"),
    schema: SopSchema,
    messages: sopSynthesisMessages(cluster.ritual_key, stats),
    fallback: () => fallbackSop,
    normalize: (sop) => enforceMeasuredRoi(sop, cluster.ritual_key, cluster.weekly_hours),
    perModelTimeoutMs: 4_500,
    maxModels: 2,
    maxTotalMs: 8_500,
  });

  const sop = enforceMeasuredRoi(result.data, cluster.ritual_key, cluster.weekly_hours);
  const provenance = provenanceLabel(result.provenance);
  await sql(
    `update ritual_clusters set sop = $1, blueprint = $2, provenance = $3, updated_at = now() where id = $4`,
    [JSON.stringify(sop), JSON.stringify(synthesizeBlueprint(cluster.ritual_key)), provenance, body.data.cluster_id]
  );

  return NextResponse.json({ sop, provenance, latency_ms: Math.round(result.latencyMs) });
}
