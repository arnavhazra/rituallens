-- RitualLens sessionization — pure declarative SQL.
-- Two pipelines live in this file, delimited by section markers parsed by
-- src/engine/sessionizer.ts:
--   -- >>section: naive
--   -- >>section: hybrid
-- Parameters (both sections):
--   $1  dataset_id  (uuid)
--   $2  inactivity gap seconds (double precision)
--   $3  semantic stitch threshold (double precision, hybrid only)
--
-- Trigger/terminal classification is derived from deterministic canonical
-- action tags written by the collector/generator:
--   triggers: queue_open, invoice_open, dispute_created, onboarding_started
--   terminals: approve, submit, export, close, complete

-- >>section: naive
with ordered as (
  select id, actor_id, ts, embedding, ui_element_hint,
         lag(ts) over w as prev_ts
  from raw_events
  where dataset_id = $1
  window w as (partition by actor_id order by ts)
),
marked as (
  select *,
         case when prev_ts is null
                or extract(epoch from ts - prev_ts) > $2
              then 1 else 0 end as is_new
  from ordered
),
grouped as (
  select *, sum(is_new) over (partition by actor_id order by ts) as grp
  from marked
)
select actor_id,
       grp::text as session_key,
       min(ts) as start_ts,
       max(ts) as end_ts,
       count(*)::integer as event_count,
       jsonb_agg(id order by ts) as event_ids,
       string_agg(ui_element_hint, ' > ' order by ts) as trace_text,
       avg(embedding) as centroid
from grouped
group by actor_id, grp
order by actor_id, start_ts;

-- >>section: hybrid
SET LOCAL hnsw.iterative_scan = strict_order;
with recursive src as (
  select id, actor_id, ts, app_name, embedding, ui_element_hint,
         entity_anchor_hash, canonical_action
  from raw_events
  where dataset_id = $1
),
ordered as (
  select *,
         lag(ts) over w as prev_ts,
         lag(app_name) over w as prev_app,
         lag(entity_anchor_hash) over w as prev_anchor
  from src
  window w as (partition by actor_id order by ts)
),
marked as (
  select *,
         case when prev_ts is null
                or extract(epoch from ts - prev_ts) > $2
                or app_name <> prev_app
                or entity_anchor_hash is distinct from prev_anchor
              then 1 else 0 end as is_new
  from ordered
),
grouped as (
  select *, sum(is_new) over (partition by actor_id order by ts) as burst_seq
  from marked
),
-- Stage 1: ordered microbursts per actor — contiguous same-app activity runs.
microbursts as (
  select actor_id,
         burst_seq,
         min(ts) as start_ts,
         max(ts) as end_ts,
         count(*)::integer as event_count,
         jsonb_agg(id order by ts) as event_ids,
         avg(embedding) as centroid,
         coalesce(array_agg(distinct entity_anchor_hash) filter (where entity_anchor_hash is not null), '{}'::text[]) as anchors,
         array_agg(distinct app_name) as apps,
         (array_agg(canonical_action order by ts))[1] as first_action,
         (array_agg(canonical_action order by ts desc))[1] as last_action
  from grouped
  group by actor_id, burst_seq
),
classified as (
  select *,
         first_action = any(array['queue_open','invoice_open','dispute_created','onboarding_started']) as is_trigger,
         last_action  = any(array['approve','submit','export','close','complete']) as is_terminal
  from microbursts
),
-- Stage 2: lateral parent selection over a 15-minute lookback window.
pairs as (
  select c.actor_id as c_actor,
         c.burst_seq as c_seq,
         p.burst_seq as p_seq,
         coalesce(1 - (c.centroid <=> p.centroid), 0) as cosine_component,
         (select count(*)::real from (select unnest(c.anchors) intersect select unnest(p.anchors)) xi) as anchor_inter,
         (select count(*)::real from (select unnest(c.anchors) union      select unnest(p.anchors)) xu) as anchor_union,
         (select count(*)::real from (select unnest(c.apps) intersect select unnest(p.apps)) xa) as app_inter,
         (select count(*)::real from (select unnest(c.apps) union      select unnest(p.apps)) xb) as app_union,
         p.is_terminal as p_terminal,
         c.is_trigger as c_trigger,
         cardinality(c.anchors) as c_anchor_count,
         cardinality(p.anchors) as p_anchor_count
  from classified c
  join classified p
    on p.actor_id = c.actor_id
   and p.burst_seq <> c.burst_seq
   and p.end_ts <= c.start_ts
   and p.end_ts >  c.start_ts - interval '15 minutes'
),
scored as (
  select *,
         case when anchor_union > 0 then anchor_inter / anchor_union else 0 end as anchor_jaccard,
         case when app_union > 0 then app_inter / app_union else 0 end as app_overlap
  from pairs
),
weighted as (
  select *,
         0.72 * cosine_component + 0.20 * anchor_jaccard + 0.08 * app_overlap as score
  from scored
),
eligible as (
  select *
  from weighted
  where ( score >= $3
          or (anchor_jaccard >= 0.5 and cosine_component >= 0.15) )
    -- terminal-to-trigger guard: a finished ritual instance followed by a new
    -- trigger with no shared business entity starts a new ritual instance.
    and not (p_terminal and c_trigger and anchor_inter = 0)
    -- anchor-exclusion: fragments anchored to DIFFERENT business objects are
    -- different units of work and must never stitch, however similar the text.
    and not (c_anchor_count > 0 and p_anchor_count > 0 and anchor_inter = 0)
),
best_parent as (
  select distinct on (c_actor, c_seq)
         c_actor, c_seq, p_seq as parent_seq
  from eligible
  order by c_actor, c_seq, score desc
),
links as (
  select m.actor_id, m.burst_seq, bp.parent_seq
  from classified m
  left join best_parent bp on bp.c_actor = m.actor_id and bp.c_seq = m.burst_seq
),
-- Stage 3: recursive root-pointer assignment. Parents are always earlier
-- fragments, so the parent graph is acyclic by construction.
walks as (
  select actor_id, burst_seq, burst_seq as root_seq, 0 as depth
  from links
  where parent_seq is null
  union all
  select l.actor_id, l.burst_seq, w.root_seq, w.depth + 1
  from links l
  join walks w on w.actor_id = l.actor_id and w.burst_seq = l.parent_seq
  where w.depth < 32
),
event_roots as (
  select g.id, g.ts, g.embedding, g.ui_element_hint, g.actor_id, w.root_seq
  from grouped g
  join walks w on w.actor_id = g.actor_id and w.burst_seq = g.burst_seq
)
select actor_id,
       root_seq::text as session_key,
       min(ts) as start_ts,
       max(ts) as end_ts,
       count(*)::integer as event_count,
       jsonb_agg(id order by ts) as event_ids,
       string_agg(ui_element_hint, ' > ' order by ts) as trace_text,
       avg(embedding) as centroid
from event_roots
group by actor_id, root_seq
order by actor_id, start_ts;
