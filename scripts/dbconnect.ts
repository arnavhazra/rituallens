// Dual-driver connection for scripts: neon serverless driver for *.neon.tech
// hosts, vanilla pg for local Postgres (CI service containers, dev machines).
import { neon } from "@neondatabase/serverless";
import { config } from "dotenv";

config({ path: ".env.local" });
config();

let activeClient: { end: () => Promise<void> } | null = null;

export async function closeSql(): Promise<void> {
  if (activeClient) { const c = activeClient; activeClient = null; await c.end(); }
}

export type SqlCallable = (text: string, params?: unknown[]) => Promise<unknown[]>;

export async function connectSql(): Promise<SqlCallable> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  if (url.includes("neon.tech") || url.includes("neon.build")) {
    const sql = neon(url);
    return async (text, params) => (await sql(text, (params ?? []) as never[])) as unknown[];
  }
  const pg = await import("pg");
  const client = new pg.default.Client({ connectionString: url });
  await client.connect();
  activeClient = client;
  return async (text, params) => (await client.query(text, params as never[])).rows as unknown[];
}
