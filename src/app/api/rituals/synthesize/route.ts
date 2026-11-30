import { NextResponse } from "next/server";
import { z } from "zod";
import { neon } from "@neondatabase/serverless";
import { SopSchema } from "@/engine/schemas";
import { synthesizeSop, synthesizeBlueprint, RITUAL_DEFS } from "@/server/rituals";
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
  console.log("synthesize:start", Date.now());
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

  console.log("synthesize:queries done", Date.now());
  const fallbackSop = synthesizeSop(cluster.ritual_key, { sessions, weeklyHours: cluster.weekly_hours });

  const result = await structuredLlmCall({
    task: `sop-synthesize:${cluster.ritual_key}`,
    promptVersion: "sop-v1",
    chain: TEXT_CHAIN,
    cacheBypass: body.data.cache_bypass,
    byokKey: req.headers.get("x-openrouter-key"),
    schema: SopSchema,
    messages: [
      {
        role: "system",
        content:
          "You write precise standard operating procedures for back-office rituals discovered by process mining. " +
          "Respond with strict JSON matching: {ritual_name, business_purpose, trigger_condition, steps: [{order, action, application, detail}], " +
          "variants: [{name, description}], bottlenecks: [{step, issue, weekly_cost_hours}], shadow_it_workaround: string|null, " +
          "roi: {weekly_hours_recoverable, automation_feasibility, assumptions}}. No markdown, JSON only.",
      },
      {
        role: "user",
        content: `Ritual: ${def.name}. Canonical steps: ${def.steps.map((s) => `${s.action} (${s.application})`).join(" → ")}. ` +
          `Observed sessions in tenant: ${sessions}. Weekly hours cost: ${cluster.weekly_hours}. ` +
          `Known variants: ${def.variants.map((v) => v.name).join("; ")}. Write the SOP.`,
      },
    ],
    fallback: () => fallbackSop,
  });

  console.log("synthesize:llm done", Date.now(), result.latencyMs);
  const provenance = provenanceLabel(result.provenance);
  await sql(
    `update ritual_clusters set sop = $1, blueprint = $2, provenance = $3, updated_at = now() where id = $4`,
    [JSON.stringify(result.data), JSON.stringify(synthesizeBlueprint(cluster.ritual_key)), provenance, body.data.cluster_id]
  );

  return NextResponse.json({ sop: result.data, provenance, latency_ms: Math.round(result.latencyMs) });
}
