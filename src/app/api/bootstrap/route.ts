import { NextResponse } from "next/server";
import { makeRunner } from "@/server/db";
import { buildDfg, type SessionWithEvents, type SessionEvent } from "@/engine/clustering";
import { RITUAL_DEFS, measuredWeeklyRecoverableHours } from "@/server/rituals";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  try {
    const runner = makeRunner();
    const datasets = await runner.query<{
      id: string; name: string; description: string; kind: string; created_at: string;
    }>(`select id, name, description, kind, created_at from datasets order by created_at`, []);

    const clusters = await runner.query<{
      id: string; dataset_id: string; ritual_key: string; name: string; business_purpose: string;
      trigger_condition: string; sop: unknown; blueprint: unknown; automation_score: number;
      weekly_hours: number; happy_path_ratio: number; shadow_it: boolean; provenance: string;
    }>(`select * from ritual_clusters order by weekly_hours desc`, []);

    const evalRuns = await runner.query<{
      id: string; dataset_id: string; label: string; config: unknown; metrics: unknown; created_at: string;
    }>(`select * from eval_runs order by created_at desc limit 40`, []);

    // live aggregate overview metrics — no static numbers
    const [agg] = await runner.query<{
      total_events: string; active_actors: string;
    }>(`select count(*)::text as total_events, count(distinct actor_id)::text as active_actors from raw_events`, []);

    const [sessionAgg] = await runner.query<{ avg_happy: string | null }>(
      `select avg(happy_path_ratio)::text as avg_happy from ritual_clusters`, []
    );

    // per-cluster: sessions + events for live DFG construction — two flat
    // queries assembled in memory (serverless roundtrips are the latency cost)
    const allSessions = await runner.query<{
      id: string; cluster_id: string; event_ids: unknown; start_ts: string; end_ts: string; actor_id: string;
    }>(
      `select id, cluster_id, event_ids, start_ts, end_ts, actor_id from discovered_sessions
       where method = 'hybrid' and cluster_id is not null order by start_ts`,
      []
    );
    const allEvents = await runner.query<{
      id: string; ts: string; canonical_action: string; app_name: string; app_bundle_id: string; ax_role: string;
      window_title_redacted: string; ui_element_hint: string; idle_ms: number;
    }>(`select id, ts, canonical_action, app_name, app_bundle_id, ax_role, window_title_redacted, ui_element_hint, idle_ms from raw_events order by ts`, []);
    const eventById = new Map(allEvents.map((e) => [e.id, e]));

    const clusterPayloads = [];
    for (const c of clusters) {
      const sessionEvents: SessionWithEvents[] = [];
      const durations: number[] = [];
      for (const s of allSessions.filter((x) => x.cluster_id === c.id)) {
        const ids = Array.isArray(s.event_ids) ? (s.event_ids as string[]) : JSON.parse(String(s.event_ids));
        const evs = (ids as string[])
          .map((id: string) => eventById.get(id))
          .filter((e): e is NonNullable<typeof e> => e != null)
          .map((e) => ({ ...e, ts: new Date(e.ts).toISOString() })) as SessionEvent[];
        evs.sort((a, b) => a.ts.localeCompare(b.ts));
        if (evs.length) sessionEvents.push({ session_key: s.id, events: evs });
        durations.push((new Date(s.end_ts).getTime() - new Date(s.start_ts).getTime()) / 1000);
      }
      const def = RITUAL_DEFS[c.ritual_key];
      const dfg = buildDfg(sessionEvents, { goldenPath: def?.goldenPath ?? [] });
      const avgDuration = durations.length ? durations.reduce((a: number, b: number) => a + b, 0) / durations.length : 0;
      const measuredRecoverable = measuredWeeklyRecoverableHours(Number(c.weekly_hours ?? 0), Number(c.automation_score ?? 0));
      const sop = c.sop && typeof c.sop === "object"
        ? {
            ...(c.sop as Record<string, unknown>),
            roi: {
              ...(((c.sop as { roi?: Record<string, unknown> }).roi) ?? {}),
              weekly_hours_recoverable: measuredRecoverable,
            },
          }
        : c.sop;
      clusterPayloads.push({
        ...c,
        sop,
        weekly_hours_recoverable: measuredRecoverable,
        session_count: sessionEvents.length,
        avg_duration_seconds: Math.round(avgDuration),
        dfg,
      });
    }

    const latestEval = evalRuns[0] ?? null;
    const totalWeekly = clusterPayloads.reduce((a: number, c) => a + Number(c.weekly_hours ?? 0), 0);

    return NextResponse.json({
      datasets,
      clusters: clusterPayloads,
      evalRuns,
      overview: {
        total_events: Number(agg?.total_events ?? 0),
        active_actors: Number(agg?.active_actors ?? 0),
        ritual_count: clusters.length,
        weekly_hours_recoverable: Math.round(
          clusterPayloads.reduce((a: number, c) => a + Number(c.weekly_hours_recoverable ?? 0), 0) * 10
        ) / 10,
        weekly_hours_total: Math.round(Number(totalWeekly) * 10) / 10,
        shadow_it_count: clusters.filter((c) => c.shadow_it).length,
        avg_happy_path: sessionAgg?.avg_happy != null ? Number(sessionAgg.avg_happy) : 0,
        latest_eval_status: latestEval
          ? {
              created_at: latestEval.created_at,
              hybrid_bcubed_f1: (latestEval.metrics as { hybrid_bcubed_f1?: number }).hybrid_bcubed_f1 ?? 0,
              pii_leakage_rate: (latestEval.metrics as { pii_leakage_rate?: number }).pii_leakage_rate ?? 1,
            }
          : null,
      },
    });
  } catch (e) {
    return NextResponse.json({ error: "bootstrap_failed", message: String(e) }, { status: 500 });
  }
}
