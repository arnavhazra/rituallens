// Warms Neon llm_cache with the exact synthesize SOP calls the production
// route makes (same task/version/messages/chain -> same cache keys).
import { config } from "dotenv";
config({ path: ".env.local" }); config();
import { connectSql, closeSql } from "./dbconnect";
import { structuredLlmCall, TEXT_CHAIN } from "../src/server/openrouter";
import { SopSchema } from "../src/engine/schemas";
import { synthesizeSop, RITUAL_DEFS, sopSynthesisMessages, enforceMeasuredRoi } from "../src/server/rituals";

const sql = await connectSql();
const clusters = await sql(`select id, ritual_key, weekly_hours from ritual_clusters`) as {
  id: string; ritual_key: string; weekly_hours: number;
}[];

for (const c of clusters) {
  const def = RITUAL_DEFS[c.ritual_key];
  if (!def) continue;
  const [sess] = await sql(
    `select count(*)::text as n from discovered_sessions where cluster_id = $1 and method = 'hybrid'`, [c.id]
  ) as { n: string }[];
  const stats = { sessions: Number(sess?.n ?? 0), weeklyHours: c.weekly_hours };
  const r = await structuredLlmCall({
    task: `sop-synthesize:${c.ritual_key}`,
    promptVersion: "sop-v1",
    chain: TEXT_CHAIN,
    schema: SopSchema,
    messages: sopSynthesisMessages(c.ritual_key, stats),
    fallback: () => synthesizeSop(c.ritual_key, stats),
    normalize: (sop) => enforceMeasuredRoi(sop, c.ritual_key, c.weekly_hours),
    perModelTimeoutMs: 4_500,
    maxModels: 2,
    maxTotalMs: 8_500,
  });
  console.log(c.ritual_key, "->", JSON.stringify(r.provenance), Math.round(r.latencyMs), "ms");
}

await closeSql();
