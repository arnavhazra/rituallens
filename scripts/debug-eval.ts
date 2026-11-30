import { config } from "dotenv";
config({ path: ".env.local" });
import { neon } from "@neondatabase/serverless";
import { readFileSync } from "node:fs";
import { parseSqlSections, runSessionizer } from "../src/engine/sessionizer";
import { makeRunner } from "../src/server/db";

async function main() {
  const sql = neon(process.env.DATABASE_URL!);
  const runner = makeRunner();
  const sections = parseSqlSections(readFileSync("sql/002_hybrid_sessionize.sql", "utf8"));
  const ds = await sql(`select id, name from datasets where name like 'AP%' order by created_at limit 1`, []);
  const datasetId = (ds[0] as any).id;
  const rows = await sql(`select id, actor_id, ts, ground_truth_session_id t, canonical_action ca, entity_anchor_hash ah, app_name from raw_events where dataset_id=$1 order by actor_id, ts`, [datasetId]);
  const truthThreads = new Set(rows.map((r: any) => `${r.actor_id}:${r.t}`));
  console.log("events", rows.length, "truth threads", truthThreads.size);
  for (const method of ["naive", "hybrid"] as const) {
    const res = await runSessionizer(runner, sections[method], method, datasetId, 180, 0.74);
    console.log(`\n== ${method}: ${res.sessions.length} sessions`);
    // per-session purity: distribution of truth threads inside each predicted session
    const evMap = new Map(rows.map((r: any) => [r.id, r]));
    for (const s of res.sessions.slice(0, 40)) {
      const counts = new Map<string, number>();
      for (const id of s.event_ids) {
        const ev = evMap.get(id) as any;
        counts.set(ev.t, (counts.get(ev.t) ?? 0) + 1);
      }
      const top = [...counts.entries()].sort((a, b) => b[1] - a[1]);
      const purity = top[0][1] / s.event_count;
      console.log(`${s.actor_id} sess ${s.session_key} n=${s.event_count} purity=${purity.toFixed(2)} threads=${counts.size} top=${top.slice(0,3).map(([t,c])=>`${t}:${c}`).join(",")}`);
    }
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
