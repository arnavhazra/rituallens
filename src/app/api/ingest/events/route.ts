import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";
import { IngestBatchSchema } from "@/engine/schemas";
import { auditResidualPii } from "@/engine/privacy";
import { embedTexts, NGRAM_TAG } from "@/engine/embeddings";
import { parseSqlSections, runSessionizer } from "@/engine/sessionizer";
import { makeRunner, getDatabaseUrl, toVectorLiteral } from "@/server/db";
import { rateLimit, clientIp } from "@/server/ratelimit";
import { inferRitualKey } from "@/server/rituals";
import { SESSIONIZE_SQL } from "@/server/sql-text.gen";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!rateLimit(`ingest:${clientIp(req)}`, 30, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const parsed = IngestBatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "schema_validation_failed", issues: parsed.error.issues.slice(0, 20) },
      { status: 422 }
    );
  }
  const batch = parsed.data;

  // server-side leakage audit: every redacted text field is re-audited.
  // any residual raw PII rejects the ENTIRE batch — nothing partial persists.
  const violations: { index: number; fields: string[] }[] = [];
  batch.events.forEach((e, i) => {
    const fields = new Set<string>();
    for (const text of [e.window_title_redacted, e.ui_element_hint, e.visual_caption ?? ""]) {
      for (const f of auditResidualPii(text)) fields.add(f);
    }
    if (fields.size > 0) violations.push({ index: i, fields: [...fields] });
  });
  if (violations.length > 0) {
    return NextResponse.json(
      {
        error: "pii_leakage_detected",
        fields: violations,
        message: "Batch rejected. Redact telemetry client-side before ingestion.",
      },
      { status: 422 }
    );
  }

  const sql = neon(getDatabaseUrl());
  const runner = makeRunner();

  // plug-and-play embedding: collectors may post redacted telemetry without
  // pre-computed vectors — the server embeds with the same canonical space.
  const needEmbedding = batch.events.filter((e) => e.embedding == null);
  const embeddedVectors = new Map<number, { vector: number[]; model: string }>();
  if (needEmbedding.length > 0) {
    const texts = needEmbedding.map(
      (e) => `${e.ui_element_hint} ${e.window_title_redacted} ${e.canonical_action}`
    );
    const res = await embedTexts(texts);
    needEmbedding.forEach((e, i) => {
      embeddedVectors.set(batch.events.indexOf(e), { vector: res.vectors[i], model: res.model });
    });
  }

  // resolve target dataset: explicit id or the shared organic ingestion stream
  let datasetId = batch.dataset_id;
  if (!datasetId) {
    const existing = await sql(
      `select id from datasets where kind = 'ingested' and name = 'Live Desktop Ingestion' limit 1`,
      []
    );
    if ((existing as unknown[]).length > 0) {
      datasetId = (existing[0] as { id: string }).id;
    } else {
      const ins = await sql(
        `insert into datasets (name, description, kind) values ('Live Desktop Ingestion', 'Organic telemetry ingested through POST /api/ingest/events', 'ingested') returning id`,
        []
      );
      datasetId = (ins[0] as { id: string }).id;
    }
  }

  const INSERT = `insert into raw_events
    (dataset_id, actor_id, ts, app_name, app_bundle_id, ax_role, ax_path, url_domain,
     window_title_redacted, event_type, ui_element_hint, visual_caption, idle_ms, keyframe_diff_pct,
     pii_entities_stripped, entity_anchor_hash, embedding, embedding_model, visual_caption_provenance,
     canonical_action)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::vector,$18,$19,$20)
    on conflict do nothing`;
  let inserted = 0;
  for (let i = 0; i < batch.events.length; i++) {
    const e = batch.events[i];
    const auto = embeddedVectors.get(i);
    const vector = e.embedding ?? auto?.vector ?? null;
    const model = e.embedding ? (e.embedding_model ?? NGRAM_TAG) : (auto?.model ?? NGRAM_TAG);
    await sql(INSERT, [
      datasetId, e.actor_id, e.ts, e.app_name, e.app_bundle_id, e.ax_role, e.ax_path, e.url_domain,
      e.window_title_redacted, e.event_type, e.ui_element_hint, e.visual_caption, e.idle_ms,
      e.keyframe_diff_pct, JSON.stringify(e.pii_entities_stripped), e.entity_anchor_hash,
      vector ? toVectorLiteral(vector) : null, model, null, e.canonical_action,
    ]);
    inserted++;
  }

  // re-run declarative sessionization so ingested work becomes visible in /rituals
  const sections = parseSqlSections(SESSIONIZE_SQL);
  const hybrid = await runSessionizer(runner, sections.hybrid, "hybrid", datasetId, 180, 0.74);
  await sql(`delete from discovered_sessions where dataset_id = $1 and method = 'hybrid'`, [datasetId]);
  const matchedRituals = new Set<string>();
  for (const s of hybrid.sessions) {
    await sql(
      `insert into discovered_sessions
         (dataset_id, method, actor_id, start_ts, end_ts, event_count, event_ids, trace_text, embedding, embedding_model)
       values ($1,'hybrid',$2,$3,$4,$5,$6,$7,$8,$9::vector,$10)`,
      [
        datasetId, s.actor_id, s.start_ts, s.end_ts, s.event_count, JSON.stringify(s.event_ids),
        s.trace_text, s.centroid ? toVectorLiteral(s.centroid) : null, "mixed-spaces-see-events",
      ]
    );
    // assign to an existing ritual cluster when key actions match
    const ids = s.event_ids;
    if (ids.length >= 3) {
      const placeholders = ids.map((_, i) => `$${i + 1}`).join(",");
      const acts = await sql(
        `select distinct canonical_action from raw_events where id in (${placeholders})`,
        ids
      );
      const key = inferRitualKey((acts as { canonical_action: string }[]).map((a) => a.canonical_action));
      if (key) {
        const cluster = await sql(
          `select id from ritual_clusters where ritual_key = $1 order by created_at desc limit 1`,
          [key]
        );
        if ((cluster as unknown[]).length > 0) {
          await sql(
            `update discovered_sessions set cluster_id = $1 where dataset_id = $2 and actor_id = $3 and start_ts = $4 and method='hybrid'`,
            [(cluster[0] as { id: string }).id, datasetId, s.actor_id, s.start_ts]
          );
          matchedRituals.add(key);
        }
      }
    }
  }

  return NextResponse.json({
    accepted: inserted,
    rejected: batch.events.length - inserted,
    dataset_id: datasetId,
    embedding: needEmbedding.length > 0 ? { auto_embedded: needEmbedding.length, model: embeddedVectors.values().next().value?.model } : null,
    sessions_reconstructed: hybrid.sessions.length,
    matched_rituals: [...matchedRituals],
  });
}
