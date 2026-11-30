// Server-only Neon implementation of the engine's SqlRunner boundary.
import { neon } from "@neondatabase/serverless";
import type { SqlRunner } from "@/engine/types";

export function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  return url;
}

export function makeRunner(): SqlRunner {
  const sql = neon(getDatabaseUrl());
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
