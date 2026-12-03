import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { ChaosControlsSchema } from "@/engine/schemas";
import { RITUAL_TEMPLATES, generateDataset, scrubGenerated } from "@/engine/synthetic";
import { embedTexts } from "@/engine/embeddings";
import { parseSqlSections, runSessionizer } from "@/engine/sessionizer";
import { evaluateDataset } from "@/server/evaluate";
import { makeRunner, getDatabaseUrl, toVectorLiteral } from "@/server/db";
import { SESSIONIZE_SQL } from "@/server/sql-text.gen";
import { rateLimit, clientIp } from "@/server/ratelimit";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: Request) {
  if (!rateLimit(`generate:${clientIp(req)}`, 8, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  const body = ChaosControlsSchema.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  const controls = body.data;

  const sql = neon(getDatabaseUrl());
  const runner = makeRunner();
  const seed = Math.floor(Math.random() * 1_000_000);
  const template = RITUAL_TEMPLATES["ap-3way-invoice"];
  const gen = generateDataset(template, {
    interleavingRate: controls.interleaving_rate,
    piiDensity: controls.pii_density,
    noiseLevel: controls.noise_level,
    seed,
    instancesPerActor: 4,
  });
  const name = controls.name ?? `Chaos ${Math.round(controls.interleaving_rate * 100)}% interleave / ${controls.pii_density} PII / ${controls.noise_level} noise`;

  const dsRows = await sql(
    `insert into datasets (name, description, kind, chaos_interleaving_rate, pii_density, noise_level, seed)
     values ($1,$2,'generated',$3,$4,$5,$6) returning id`,
    [name, gen.description, controls.interleaving_rate, controls.pii_density, controls.noise_level, seed]
  );
  const datasetId = (dsRows[0] as { id: string }).id;

  const scrubbed = scrubGenerated(gen.events);
  const texts = scrubbed.map((e) => e.embed_text);
  const embeddings: number[][] = [];
  let embedModel = "Xenova/all-MiniLM-L6-v2:q8";
  for (let i = 0; i < texts.length; i += 32) {
    const res = await embedTexts(texts.slice(i, i + 32));
    embedModel = res.model;
    embeddings.push(...res.vectors);
  }

  const INSERT = `insert into raw_events
    (dataset_id, actor_id, ts, app_name, app_bundle_id, ax_role, ax_path, url_domain,
     window_title_redacted, event_type, ui_element_hint, idle_ms,
     pii_entities_stripped, entity_anchor_hash, embedding, embedding_model,
     canonical_action, ground_truth_session_id, ground_truth_ritual_id, is_variant)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::vector,$16,$17,$18,$19,$20)`;
  for (let i = 0; i < scrubbed.length; i += 40) {
    await Promise.all(
      scrubbed.slice(i, i + 40).map((e, k) =>
        sql(INSERT, [
          datasetId, e.actor_id, e.ts.toISOString(), e.app_name, e.app_bundle_id, e.ax_role, e.ax_path,
          e.url_domain, e.window_title_redacted, e.event_type, e.ui_element_hint_redacted, e.idle_ms,
          JSON.stringify(e.pii_entities_stripped), e.entity_anchor_hash,
          toVectorLiteral(embeddings[i + k]), embedModel,
          e.canonical_action, e.ground_truth_session_id, e.ground_truth_ritual_id, e.is_variant,
        ])
      )
    );
  }

  // immediately evaluate both sessionizers on the new dataset
  const evaluation = await evaluateDataset(runner, datasetId, 180, 0.74);
  return NextResponse.json({
    dataset_id: datasetId,
    name,
    event_count: scrubbed.length,
    embedding_model: embedModel,
    comparison: {
      naive_f1: evaluation.metrics.naive_bcubed_f1,
      hybrid_f1: evaluation.metrics.hybrid_bcubed_f1,
      margin: evaluation.metrics.hybrid_bcubed_f1 - evaluation.metrics.naive_bcubed_f1,
      naive_sessions: evaluation.details.naiveSessionCount,
      hybrid_sessions: evaluation.details.hybridSessionCount,
    },
  });
  void parseSqlSections;
  void runSessionizer;
  void SESSIONIZE_SQL;
}
