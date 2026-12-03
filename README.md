# RitualLens

Privacy-first process-intelligence platform for telemetry ingestion, SQL session reconstruction, ritual discovery, automation blueprinting, and CI evaluation gates.

## Run

```bash
pnpm install
cp .env.example .env
pnpm db:setup
pnpm seed
pnpm dev
```

## Test

```bash
pnpm test
pnpm eval:ci
```

## Reproducible numbers

- `22` test cases across Vitest and Playwright: `pnpm test` plus `pnpm smoke -- --list`
- `0.909` hybrid BCubed F1, the lowest score across 3 fixture datasets: `pnpm eval:ci`
- `+0.275` lift over the naive baseline, the lowest margin across 3 fixture datasets: `pnpm eval:ci`


---

# RitualLens

Privacy-first desktop process intelligence: telemetry ingestion, hybrid session reconstruction, ritual discovery, automation blueprinting, and regression-gated evaluation — backed by isolated Neon Postgres (pgvector) and deployed on Vercel.

## Stack

- Next.js 15 / React 19 / Tailwind v4 — product shell (`/rituals`, `/agent`, `/pipeline`, `/evals`)
- `src/engine/` — framework-agnostic core (zero Next/React imports): privacy scrubber, embeddings, synthetic chaos generator, eval math, DFG construction
- `sql/001_schema.sql` + `sql/002_hybrid_sessionize.sql` — all database logic in inspectable declarative SQL (no ORM); `src/server/sql-text.gen.ts` is mechanically generated from them for serverless bundling
- Neon Postgres + pgvector 0.8 (`vector(384)`, HNSW `vector_cosine_ops`)
- Xenova/all-MiniLM-L6-v2 q8 embeddings — same vector space in browser worker, seed pipeline, and server-side auto-embed
- OpenRouter modality-aware fallback chains with Neon `llm_cache`, strict Zod validation, honest provenance badges

## Commands

```
pnpm install
pnpm run db:setup    # apply schema to DATABASE_URL
pnpm run seed        # generate → scrub → embed → persist → sessionize → cluster → eval history
pnpm run dev
pnpm run lint / typecheck / test / build
pnpm run eval:ci     # regression gates — exits nonzero on failure
pnpm run smoke       # playwright smoke against local/production
```

## CI gates (`.github/workflows/eval-gate.yml`)

- FAIL if `pii_leakage_rate > 0`
- FAIL if `hybrid_bcubed_f1 < 0.80`
- FAIL if `hybrid_bcubed_f1 <= naive_bcubed_f1 + 0.15`

## Ingestion contract

`POST /api/ingest/events` accepts `DesktopTelemetryEventSchema` batches. Redaction is mandatory client-side; the server re-audits and hard-rejects residual raw PII with HTTP 422 (nothing partial persists). `embedding`/`embedding_model` are optional — the server embeds missing vectors with the same MiniLM q8 space so external collectors are plug-and-play. See `sample-desktop-telemetry.jsonl`.

## Environment

Copy `.env.example` → `.env.local`. `DATABASE_URL` (Neon, pgvector) and `OPENROUTER_API_KEY` (optional; BYOK supported from the settings modal).
