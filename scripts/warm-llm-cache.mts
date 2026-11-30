// Warms the Neon llm_cache with the exact synthesize SOP calls the production
// route makes (same task/version/messages/chain -> same cache keys), so first
// production hits are Neon Cache Hits instead of cold free-tier LLM calls.
import { config } from "dotenv";
config({ path: ".env.local" }); config();
import { connectSql } from "./dbconnect";
import { structuredLlmCall, TEXT_CHAIN } from "../src/server/openrouter";
import { SopSchema } from "../src/engine/schemas";
import { synthesizeSop, RITUAL_DEFS } from "../src/server/rituals";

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
  const sessions = Number(sess?.n ?? 0);
  const r = await structuredLlmCall({
    task: `sop-synthesize:${c.ritual_key}`,
    promptVersion: "sop-v1",
    chain: TEXT_CHAIN,
    schema: SopSchema,
    messages: [
      { role: "system", content:
        "You write precise standard operating procedures for back-office rituals discovered by process mining. " +
        "Respond with strict JSON matching: {ritual_name, business_purpose, trigger_condition, steps: [{order, action, application, detail}], " +
        "variants: [{name, description}], bottlenecks: [{step, issue, weekly_cost_hours}], shadow_it_workaround: string|null, " +
        "roi: {weekly_hours_recoverable, automation_feasibility, assumptions}}. No markdown, JSON only." },
      { role: "user", content:
        `Ritual: ${def.name}. Canonical steps: ${def.steps.map((s) => `${s.action} (${s.application})`).join(" → ")}. ` +
        `Observed sessions in tenant: ${sessions}. Weekly hours cost: ${c.weekly_hours}. ` +
        `Known variants: ${def.variants.map((v) => v.name).join("; ")}. Write the SOP.` },
    ],
    fallback: () => synthesizeSop(c.ritual_key, { sessions, weeklyHours: c.weekly_hours }),
  });
  console.log(c.ritual_key, "->", JSON.stringify(r.provenance), Math.round(r.latencyMs), "ms");
  await new Promise((res) => setTimeout(res, 20_000));
}
