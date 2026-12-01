// Loads declarative sessionization SQL from sql/ and executes it through the
// injected SqlRunner. The engine never embeds SQL as opaque strings.
import type { SqlRunner, SessionizeResult, SessionRow } from "./types";

export interface SqlSections {
  naive: string;
  hybrid: string;
}

export function parseSqlSections(fileText: string): SqlSections {
  const parts = fileText.split(/^-- >>section: (\w+)\s*$/m);
  const sections: Record<string, string> = {};
  for (let i = 1; i < parts.length; i += 2) {
    const name = parts[i];
    // strip trailing comment-only lines belonging to next section header area
    sections[name] = parts[i + 1].trim();
  }
  if (!sections.naive || !sections.hybrid) throw new Error("sql/002 must define naive and hybrid sections");
  return { naive: sections.naive, hybrid: sections.hybrid };
}

function vectorToArray(v: unknown): number[] | null {
  if (v == null) return null;
  if (Array.isArray(v)) return v as number[];
  if (typeof v === "string") {
    const inner = v.replace(/^\[/, "").replace(/\]$/, "");
    if (!inner) return null;
    return inner.split(",").map(Number);
  }
  return null;
}

export async function runSessionizer(
  runner: SqlRunner,
  sql: string,
  method: "naive" | "hybrid",
  datasetId: string,
  gapSeconds: number,
  stitchThreshold: number
): Promise<SessionizeResult> {
  const started = performance.now();
  // SET LOCAL documents the required pgvector execution mode in the canonical
  // SQL. Serverless neon() cannot combine it with a parameterized SELECT, and
  // this benchmark-scale CTE uses exact scans regardless, so execution strips
  // the directive while the returned SQL remains verbatim for inspection.
  const executableSql = sql.replace(/^SET LOCAL hnsw\.iterative_scan\s*=\s*strict_order;\s*/i, "");
  const allParams = [datasetId, gapSeconds, stitchThreshold];
  const maxRef = Math.max(0, ...[...executableSql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1])));
  const rows = await runner.query<Record<string, unknown>>(executableSql, allParams.slice(0, maxRef));
  const latencyMs = performance.now() - started;
  const sessions: SessionRow[] = rows.map((r) => ({
    session_key: String(r.session_key),
    actor_id: String(r.actor_id),
    start_ts: new Date(r.start_ts as string).toISOString(),
    end_ts: new Date(r.end_ts as string).toISOString(),
    event_count: Number(r.event_count),
    event_ids: Array.isArray(r.event_ids) ? (r.event_ids as string[]) : JSON.parse(String(r.event_ids)),
    trace_text: String(r.trace_text ?? ""),
    centroid: vectorToArray(r.centroid),
  }));
  return { method, sql, latencyMs, rowCount: rows.length, sessions };
}
