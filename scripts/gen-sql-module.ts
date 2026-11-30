// Regenerates src/server/sql-text.gen.ts from the canonical SQL files in sql/.
// The .sql files remain the single source of truth; this module exists because
// serverless bundlers cannot read cwd-relative files at runtime.
import { readFileSync, writeFileSync } from "node:fs";

const schema = readFileSync("sql/001_schema.sql", "utf8");
const hybrid = readFileSync("sql/002_hybrid_sessionize.sql", "utf8");
const out = `// GENERATED from sql/001_schema.sql and sql/002_hybrid_sessionize.sql.
// Do not edit by hand — run scripts/gen-sql-module.ts. The canonical,
// inspectable SQL lives in sql/; tests enforce this file stays in sync.
export const SCHEMA_SQL = ${JSON.stringify(schema)};
export const SESSIONIZE_SQL = ${JSON.stringify(hybrid)};
`;
writeFileSync("src/server/sql-text.gen.ts", out);
console.log("sql-text.gen.ts regenerated");
