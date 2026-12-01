// Applies sql/001_schema.sql to DATABASE_URL. Idempotent.
import { readFileSync } from "node:fs";
import { connectSql, closeSql } from "./dbconnect";
import { config } from "dotenv";

config({ path: ".env.local" });
config();

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL missing");
  const sql = await connectSql();
  const schema = readFileSync("sql/001_schema.sql", "utf8");
  const noComments = schema
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");
  for (const stmt of noComments.split(";").map((s) => s.trim()).filter(Boolean)) {
    await sql(stmt, []);
  }
  // verify pgvector + version probes (Phase 0 spike evidence)
  const v = await sql(`select extversion as v from pg_extension where extname = 'vector'`, []);
  const strictScan = await sql(
    `select 1 from pg_settings where name = 'hnsw.iterative_scan'`,
    []
  ).catch(() => []);
  console.log(
    JSON.stringify({
      ok: true,
      pgvector: (v[0] as { v?: string })?.v ?? "unknown",
      hnsw_iterative_scan_available: Array.isArray(strictScan) && strictScan.length > 0,
    })
  );
}

main().then(async () => {
  await closeSql();
  process.exit(0);
}).catch((e) => {
  console.error(e);
  process.exit(1);
});

