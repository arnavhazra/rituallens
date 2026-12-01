// Seed pipeline: generate → scrub → embed (MiniLM q8) → persist → sessionize
// → cluster → synthesize SOPs → genuine eval history. Safe to repeat: wipes
// only kind='seeded' datasets, never generated or ingested ones.
import { config } from "dotenv";
config({ path: ".env.local" });
config();

import { connectSql, closeSql } from "./dbconnect";
import { readFileSync } from "node:fs";
import { RITUAL_TEMPLATES, generateDataset, scrubGenerated } from "../src/engine/synthetic";
import { embedTexts } from "../src/engine/embeddings";
import { parseSqlSections, runSessionizer } from "../src/engine/sessionizer";
import { inferRitualKey, synthesizeSop, synthesizeBlueprint, RITUAL_DEFS, sopSynthesisMessages } from "../src/server/rituals";
import { llmCacheKey, TEXT_CHAIN } from "../src/server/openrouter";
import { evaluateDataset } from "../src/server/evaluate";
import { makeRunner, toVectorLiteral } from "../src/server/db";

const DATASET_CONTROLS: { key: keyof typeof RITUAL_TEMPLATES; seed: number; interleaving: number }[] = [
  { key: "ap-3way-invoice", seed: 42, interleaving: 0.28 },
  { key: "vendor-onboarding-kyc", seed: 1337, interleaving: 0.24 },
  { key: "chargeback-refund-triage", seed: 90210, interleaving: 0.32 },
];

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL missing");
  const sql = await connectSql();
const t0 = Date.now();
const phase = (m: string) => console.log(`[seed +${((Date.now() - t0) / 1000).toFixed(0)}s] ${m}`);
phase("connected");
  const runner = makeRunner();
  const sections = parseSqlSections(readFileSync("sql/002_hybrid_sessionize.sql", "utf8"));

  console.log("wiping seeded datasets (generated/ingested preserved)…");
  await sql(`delete from datasets where kind = 'seeded'`, []);

  for (const dc of DATASET_CONTROLS) {
    const template = RITUAL_TEMPLATES[dc.key];
    const gen = generateDataset(template, {
      interleavingRate: dc.interleaving,
      piiDensity: "medium",
      noiseLevel: "low",
      seed: dc.seed,
      instancesPerActor: 5,
    });
    console.log(`${template.name}: ${gen.events.length} events generated`);

    const dsRows = await sql(
      `insert into datasets (name, description, kind, chaos_interleaving_rate, pii_density, noise_level, seed)
       values ($1,$2,'seeded',$3,$4,$5,$6) returning id`,
      [template.name, gen.description, dc.interleaving, "medium", "low", dc.seed]
    );
    const datasetId = (dsRows[0] as { id: string }).id;

    // scrub before persistence — production collector contract
    const scrubbed = scrubGenerated(gen.events);

    // embed with MiniLM q8 — same vector space as the browser worker
    const texts = scrubbed.map((e) => e.embed_text);
    const BATCH = 32;
    const embeddings: number[][] = [];
    let embedModel = "Xenova/all-MiniLM-L6-v2:q8";
    for (let i = 0; i < texts.length; i += BATCH) {
      const chunk = texts.slice(i, i + BATCH);
      const res = await embedTexts(chunk);
      embedModel = res.model;
      embeddings.push(...res.vectors);
      process.stdout.write(`\rembedding ${Math.min(i + BATCH, texts.length)}/${texts.length} (${res.model})`);
    }
    console.log();

    // insert redacted rows only
    const INSERT = `insert into raw_events
      (dataset_id, actor_id, ts, app_name, app_bundle_id, ax_role, ax_path, url_domain,
       window_title_redacted, event_type, ui_element_hint, visual_caption, idle_ms, keyframe_diff_pct,
       pii_entities_stripped, entity_anchor_hash, embedding, embedding_model, visual_caption_provenance,
       canonical_action, ground_truth_session_id, ground_truth_ritual_id, is_variant)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::vector,$18,$19,$20,$21,$22,$23)`;
    const chunkSize = 40;
    for (let i = 0; i < scrubbed.length; i += chunkSize) {
      await Promise.all(
        scrubbed.slice(i, i + chunkSize).map((e, k) =>
          sql(INSERT, [
            datasetId, e.actor_id, e.ts.toISOString(), e.app_name, e.app_bundle_id, e.ax_role, e.ax_path,
            e.url_domain, e.window_title_redacted, e.event_type, e.ui_element_hint_redacted, null,
            e.idle_ms, null, JSON.stringify(e.pii_entities_stripped), e.entity_anchor_hash,
            toVectorLiteral(embeddings[i + k]), embedModel, null,
            e.canonical_action, e.ground_truth_session_id, e.ground_truth_ritual_id, e.is_variant,
          ])
        )
      );
    }
    console.log(`persisted ${scrubbed.length} redacted events (embedding_model=${embedModel})`);

    // execute declarative sessionizers
    for (const method of ["naive", "hybrid"] as const) {
      const res = await runSessionizer(runner, sections[method], method, datasetId, 180, 0.74);
      await sql(`delete from discovered_sessions where dataset_id = $1 and method = $2`, [datasetId, method]);
      for (const s of res.sessions) {
        await sql(
          `insert into discovered_sessions
             (dataset_id, method, actor_id, start_ts, end_ts, event_count, event_ids, trace_text, embedding, embedding_model)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9::vector,$10)`,
          [
            datasetId, method, s.actor_id, s.start_ts, s.end_ts, s.event_count,
            JSON.stringify(s.event_ids), s.trace_text,
            s.centroid ? toVectorLiteral(s.centroid) : null, embedModel,
          ]
        );
      }
      console.log(`${method}: ${res.sessions.length} sessions in ${res.latencyMs.toFixed(0)}ms`);
    }

    // cluster hybrid sessions into rituals — data-driven, no hardcoded fixtures
    const hybridSessions = await sql(
      `select id, event_ids, trace_text, start_ts, end_ts, event_count from discovered_sessions
       where dataset_id = $1 and method = 'hybrid' and event_count >= 3`,
      [datasetId]
    );
    const byRitual = new Map<string, { sessions: number; totalSec: number; variantSessions: number }>();
    for (const s of hybridSessions as {
      id: string; event_ids: string[]; start_ts: string; end_ts: string;
    }[]) {
      const ids = Array.isArray(s.event_ids) ? s.event_ids : JSON.parse(String(s.event_ids));
      const placeholders = (ids as string[]).map((_: string, i: number) => `$${i + 1}`).join(",");
      const acts = ids.length
        ? await sql(
            `select distinct canonical_action from raw_events where id in (${placeholders})`,
            ids
          )
        : [];
      const key = inferRitualKey((acts as { canonical_action: string }[]).map((a) => a.canonical_action));
      if (!key) continue;
      const dur = (new Date(s.end_ts).getTime() - new Date(s.start_ts).getTime()) / 1000;
      const cur = byRitual.get(key) ?? { sessions: 0, totalSec: 0, variantSessions: 0 };
      cur.sessions++;
      cur.totalSec += dur;
      byRitual.set(key, cur);
      await sql(`update discovered_sessions set cluster_id = null where id = $1`, [s.id]);
    }

    for (const [key, agg] of byRitual) {
      const def = RITUAL_DEFS[key];
      // scale observed window (~2.5 simulated days) to a week
      const weeklyHours = Math.round(((agg.totalSec / 3600) * (7 / 2.5)) * 10) / 10;
      const sop = synthesizeSop(key, { sessions: agg.sessions, weeklyHours });
      const blueprint = synthesizeBlueprint(key);
      const ins = await sql(
        `insert into ritual_clusters
           (dataset_id, ritual_key, name, business_purpose, trigger_condition, sop, blueprint,
            automation_score, weekly_hours, happy_path_ratio, shadow_it, provenance)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'deterministic') returning id`,
        [
          datasetId, key, def.name, def.business_purpose, def.trigger_condition,
          JSON.stringify(sop), JSON.stringify(blueprint), def.automation_score,
          weeklyHours, 0, def.shadow_it != null,
        ]
      );
      const clusterId = (ins[0] as { id: string }).id;
      const cacheKey = llmCacheKey({
        task: `sop-synthesize:${key}`,
        promptVersion: "sop-v1",
        messages: sopSynthesisMessages(key, { sessions: agg.sessions, weeklyHours }),
        chain: TEXT_CHAIN,
      });
      await sql(
        `insert into llm_cache (cache_key, model, response) values ($1,$2,$3) on conflict (cache_key) do nothing`,
        [cacheKey, "deterministic-local-seed", JSON.stringify(sop)]
      );
      // link sessions to cluster: sessions whose events hit key actions
      await sql(
        `update discovered_sessions ds set cluster_id = $1
         where ds.dataset_id = $2 and ds.method = 'hybrid' and exists (
           select 1 from raw_events e
           where e.id in (select jsonb_array_elements_text(ds.event_ids)::uuid)
             and e.canonical_action = any($3)
         )`,
        [clusterId, datasetId, def.keyActions]
      );
      // happy-path ratio: fraction of linked sessions without variant-marker events
      await sql(
        `update ritual_clusters rc set happy_path_ratio = coalesce((
           select round(avg(case when has_variant then 0 else 1 end)::numeric, 2)::real
           from (
             select ds.id, bool_or(e.is_variant) as has_variant
             from discovered_sessions ds
             join raw_events e on e.id in (select jsonb_array_elements_text(ds.event_ids)::uuid)
             where ds.cluster_id = $1
             group by ds.id
           ) x
         ), 0) where rc.id = $1`,
        [clusterId]
      );
      console.log(`cluster ${def.name}: ${agg.sessions} sessions, ${weeklyHours}h/week`);
    }

    // genuine eval history — two configs per dataset
    for (const [label, gap, thr] of [
      ["seed-baseline", 180, 0.74],
      ["seed-wide-gap", 300, 0.78],
    ] as const) {
      const out = await evaluateDataset(runner, datasetId, gap, thr);
      await sql(
        `insert into eval_runs (dataset_id, label, config, metrics) values ($1,$2,$3,$4)`,
        [datasetId, label, JSON.stringify({ inactivity_gap_seconds: gap, stitch_threshold: thr }), JSON.stringify(out.metrics)]
      );
      console.log(
        `eval ${label}: hybrid_bcubed_f1=${out.metrics.hybrid_bcubed_f1.toFixed(3)} naive=${out.metrics.naive_bcubed_f1.toFixed(3)} pii=${out.metrics.pii_leakage_rate}`
      );
    }
  }
  console.log("seed complete");
}

main().then(async () => {
  await closeSql();
  process.exit(0);
}).catch((e) => {
  console.error(e);
  process.exit(1);
});

