-- RitualLens schema — portable across Neon and Supabase Postgres.
-- Requires only pgvector. No ORM, no Neon-specific DDL.

create extension if not exists vector;

create table if not exists datasets (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  kind text not null default 'seeded', -- seeded | generated | ingested
  chaos_interleaving_rate real not null default 0,
  pii_density text not null default 'low',
  noise_level text not null default 'low',
  seed bigint not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists raw_events (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null references datasets(id) on delete cascade,
  actor_id text not null,
  ts timestamptz not null,
  app_name text not null,
  app_bundle_id text not null default '',
  ax_role text not null default '',
  ax_path text not null default '',
  url_domain text,
  window_title_redacted text not null default '',
  event_type text not null,
  ui_element_hint text not null default '',
  visual_caption text,
  idle_ms integer not null default 0,
  keyframe_diff_pct real,
  pii_entities_stripped jsonb not null default '[]'::jsonb,
  entity_anchor_hash text,
  embedding vector(384),
  embedding_model text not null default 'deterministic-ngram-v1',
  visual_caption_provenance text,
  canonical_action text not null default '',
  ground_truth_session_id text,
  ground_truth_ritual_id text,
  is_variant boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists raw_events_dataset_actor_ts on raw_events (dataset_id, actor_id, ts);
create index if not exists raw_events_anchor on raw_events (entity_anchor_hash);
create index if not exists raw_events_truth on raw_events (ground_truth_session_id);
-- HNSW approximate index for production-scale nearest-neighbor search.
-- NOTE: filtered vector queries can miss rows unless hnsw.iterative_scan = strict_order
-- is available; the sessionizer therefore uses exact scans over per-dataset CTEs at
-- benchmark scale (see sql/002_hybrid_sessionize.sql and the Architecture drawer).
create index if not exists raw_events_embedding_hnsw on raw_events using hnsw (embedding vector_cosine_ops);

create table if not exists discovered_sessions (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null references datasets(id) on delete cascade,
  method text not null, -- naive | hybrid
  actor_id text not null,
  start_ts timestamptz not null,
  end_ts timestamptz not null,
  event_count integer not null,
  event_ids jsonb not null,
  trace_text text not null default '',
  embedding vector(384),
  trace_embedding vector(384),
  embedding_model text not null default 'deterministic-ngram-v1',
  cluster_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists discovered_sessions_dataset_method on discovered_sessions (dataset_id, method);
create index if not exists discovered_sessions_cluster on discovered_sessions (cluster_id);

create table if not exists ritual_clusters (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid references datasets(id) on delete cascade,
  ritual_key text not null,
  name text not null,
  business_purpose text not null default '',
  trigger_condition text not null default '',
  sop jsonb,
  blueprint jsonb,
  automation_score real not null default 0,
  weekly_hours real not null default 0,
  happy_path_ratio real not null default 0,
  shadow_it boolean not null default false,
  provenance text not null default 'deterministic',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists eval_runs (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid references datasets(id) on delete cascade,
  label text not null default '',
  config jsonb not null default '{}'::jsonb,
  metrics jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists eval_runs_created on eval_runs (created_at);

create table if not exists llm_cache (
  cache_key text primary key,
  model text not null,
  response jsonb not null,
  created_at timestamptz not null default now()
);
