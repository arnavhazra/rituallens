# RitualLens

Privacy-first process-intelligence prototype for turning redacted desktop telemetry into inspectable workflow evidence, stitching comparisons, automation drafts, and regression-gated quality checks.

![RitualLens workflows](docs/assets/hero.png)

## Quickstart

Requires Node.js 22.13+ or 24+, pnpm 12, and Docker for the local pgvector database.

```bash
cp .env.example .env.local
make setup
make seed
make dev
```

Open `http://localhost:3000/v1`. The stable iteration links are `/v0` for the preserved pre-redesign deployment redirect and `/v1` for the redesigned operator interface.

`make seed` starts the local Postgres container, applies `sql/`, generates deterministic synthetic telemetry, redacts it, embeds it, sessionizes it, clusters workflows, and writes evaluation history. No OpenRouter key is required.

## Demo mode vs live-provider mode

| Mode | What happens | What it proves | What it does not prove |
|---|---|---|---|
| Zero-key demo | Uses deterministic synthetic invoice telemetry and deterministic fallbacks | Privacy boundary, ingestion contract, SQL reconstruction, workflow evaluation, operator workflow | Production accuracy, native desktop collection, live enterprise data quality |
| OpenRouter/BYOK | Uses configured provider fallback chains with cache/provenance metadata | Provider orchestration and structured-output handling | Automation correctness without human approval |

The canonical browser demo does **not** record the user's desktop. Browser-mediated screen/tab capture is experimental rather than a native always-on desktop collector.

## Why it exists

Back-office process mining usually requires sensitive desktop telemetry before it can prove value. RitualLens tests a narrower boundary: detect sensitive details before save, independently re-audit at ingestion, reject the whole batch if raw PII remains, and evaluate whether context-aware session reconstruction beats time-only grouping.

### Tradeoffs

- SQL session reconstruction is inspectable and reproducible, but production scale requires tenant partitioning and workload benchmarking.
- Deterministic scrubbing is explainable, but incomplete; it is not a universal PII classifier.
- Vector embeddings help connect interrupted work, while benchmark correctness still comes from measured grouping metrics rather than model branding.
- HNSW indexes exist for scale exploration, but the benchmark path prefers auditable exact per-dataset scans where appropriate.

### Non-goals

- No native always-on desktop collector.
- No autonomous deployment or execution of business automation.
- No production privacy certification.
- No claim that synthetic benchmark scores transfer directly to customer data.

## Architecture

```mermaid
flowchart LR
  capture[Browser capture or synthetic replay] --> scrub[Client-side deterministic scrubber]
  scrub --> ingest[POST /api/ingest/events]
  ingest --> audit[Server residual-PII audit]
  audit -->|violations| reject[HTTP 422: reject entire batch]
  audit -->|clean| raw[(raw_events)]
  raw --> embed[MiniLM embedding space]
  embed --> sessionize[Inspectable hybrid SQL sessionizer]
  sessionize --> sessions[(discovered_sessions)]
  sessions --> clusters[Workflow clustering and deterministic fallbacks]
  clusters --> ui[Workflows, Stitching, Quality operator UI]
  clusters --> draft[Review-only automation blueprint]
  sessionize --> eval[Regression evaluation]
  eval --> gates[CI privacy and grouping gates]
```

More detail: `docs/ARCHITECTURE.md` and `docs/adr/`.

## Verified local evidence

Commands run against the hardening branch with local pgvector Postgres:

```bash
make lint       # ESLint
make typecheck  # TypeScript
make test       # Vitest
make build      # Next.js production build
make eval       # privacy and grouping regression gates
make smoke      # local route smoke
make audit      # production dependency audit
```

Latest local deterministic eval gate after the dependency/security upgrade:

| Dataset | Events | Naive B-Cubed F1 | Context-aware B-Cubed F1 | Margin | PII leakage |
|---|---:|---:|---:|---:|---:|
| AP 3-Way Invoice Reconciliation | 139 | 0.539 | 0.933 | +0.395 | 0 |
| Vendor Onboarding & KYC Compliance | 108 | 0.588 | 0.979 | +0.390 | 0 |
| Enterprise Chargeback & Refund Triage | 96 | 0.634 | 0.909 | +0.275 | 0 |

Gates fail if PII leakage is nonzero, context-aware F1 drops below 0.80, or the margin over naive grouping is not above 0.15. These are synthetic benchmark facts, not production certification.

## Configuration

| Variable | Required | Purpose |
|---|---:|---|
| `DATABASE_URL` | yes | Postgres/pgvector connection string. `.env.example` targets the local Docker database. |
| `OPENROUTER_API_KEY` | no | Server-side provider key. Empty keeps the deterministic local path; BYOK is supported in the UI. |
| `RITUALLENS_ALLOWED_ORIGINS` | no | Comma-separated trusted browser origins for API CORS. Empty means same-origin only. |
| `PII_SALT` | production yes | Salt/pepper for deterministic entity anchors. Use a customer-held secret in real deployment. |

## Directory map

| Path | Purpose |
|---|---|
| `src/app/agent` | Capture review and ingestion workflow |
| `src/app/rituals` | Workflow evidence, SOP, and automation draft UI |
| `src/app/pipeline` | Stitching/sessionization comparison |
| `src/app/evals` | Quality and regression evidence |
| `src/app/api` | Validated transport endpoints |
| `src/engine` | Framework-independent privacy, embedding, clustering, eval, and synthetic-data logic |
| `src/server` | Database, evaluation orchestration, rate limiting, and provider fallbacks |
| `sql` | Inspectable schema and hybrid sessionization SQL |
| `scripts` | Database setup, deterministic seed, evaluation, and smoke utilities |
| `e2e` | Playwright smoke, privacy-boundary, and design-acceptance tests |
| `design-handoff` | Accepted redesign packet and product-truth constraints |
