# Architecture

RitualLens separates capture privacy, ingestion, SQL session reconstruction, workflow discovery, automation drafting, and evaluation.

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

## Boundaries

- `src/engine/` is framework-independent logic for privacy, embeddings, sessionization inputs, clustering, evaluation, and deterministic synthetic telemetry.
- `sql/` contains inspectable schema and sessionization SQL; `src/server/sql-text.gen.ts` is generated rather than hand-maintained.
- `src/server/` owns database access, evaluation orchestration, rate limiting, provider fallbacks, and ritual synthesis.
- `src/app/api/` is thin transport code; it validates input with Zod and preserves the server-side privacy audit.
- `src/app/` renders the operator product. The redesign artifacts in `design-handoff/` are accepted specifications, not executable production code.

## Truth constraints

- The canonical demo is synthetic; it does not record the user’s desktop.
- Real browser capture is experimental and browser-mediated.
- Generated automation blueprints are review scaffolding and are never executed by the application.
- Evaluation scores describe synthetic benchmark reconstruction, not production accuracy or privacy certification.
