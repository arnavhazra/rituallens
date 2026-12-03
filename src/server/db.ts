// Server-only Neon implementation of the engine's SqlRunner boundary.
import { neon } from "@neondatabase/serverless";
import type { SqlRunner } from "@/engine/types";

export function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  return url;
}

let pgClient: { query: (t: string, p?: unknown[]) => Promise<{ rows: unknown[] }> } | null = null;

export function makeRunner(): SqlRunner {
  const url = getDatabaseUrl();
  if (!url.includes("neon.tech") && !url.includes("neon.build")) {
    // Plain Postgres (CI service containers, local dev): use the pg driver.
    return {
      async query<T>(text: string, params?: unknown[]): Promise<T[]> {
        if (!pgClient) {
          const pg = await import("pg");
          const client = new pg.default.Client({ connectionString: url });
          await client.connect();
          pgClient = client;
        }
        const res = await pgClient.query(text, params as never[]);
        return res.rows as T[];
      },
    };
  }
  const sql = neon(url);
  return {
    async query<T>(text: string, params?: unknown[]): Promise<T[]> {
      const rows = await sql(text, (params ?? []) as never[]);
      return rows as T[];
    },
  };
}

export function toVectorLiteral(v: number[]): string {
  return `[${v.map((x) => (Number.isFinite(x) ? x : 0)).join(",")}]`;
}
