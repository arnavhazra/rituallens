// CI eval gate: runs both sessionizers against the seeded benchmark datasets,
// computes all deterministic metrics, prints a markdown scorecard, and exits
// nonzero when any regression gate fails.
import { config } from "dotenv";
config({ path: ".env.local" });
config();

import { connectSql, closeSql } from "./dbconnect";
import { evaluateDataset, gateFailures } from "../src/server/evaluate";
import { makeRunner } from "../src/server/db";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL missing — eval:ci requires the benchmark database");
    process.exit(1);
  }
  const sql = await connectSql();
  const runner = makeRunner();

  const datasets = await sql(
    `select id, name from datasets where kind in ('seeded','generated') order by created_at`,
    []
  );
  if ((datasets as unknown[]).length === 0) {
    console.error("no seeded benchmark datasets found — run npm run db:setup && npm run seed first");
    process.exit(1);
  }

  const lines: string[] = [];
  lines.push("# RitualLens Eval Gate Scorecard");
  lines.push("");
  lines.push(`run at ${new Date().toISOString()} — deterministic metrics, no LLM judging`);
  lines.push("");
  lines.push("| dataset | events | naive B-Cubed F1 | hybrid B-Cubed F1 | margin | boundary F1 (n/h) | DL sim (n/h) | ARI (n/h) | variant recall | PII leakage |");
  lines.push("|---|---|---|---|---|---|---|---|---|---|");

  let anyFail = false;
  const allFailures: string[] = [];
  for (const ds of datasets as { id: string; name: string }[]) {
    const out = await evaluateDataset(runner, ds.id, 180, 0.74);
    const m = out.metrics;
    const failures = gateFailures(m);
    if (failures.length > 0) anyFail = true;
    allFailures.push(...failures.map((f) => `[${ds.name}] ${f}`));
    lines.push(
      `| ${ds.name} | ${out.details.eventCount} | ${m.naive_bcubed_f1.toFixed(3)} | ${m.hybrid_bcubed_f1.toFixed(3)} | +${(m.hybrid_bcubed_f1 - m.naive_bcubed_f1).toFixed(3)} | ${m.naive_boundary_f1.toFixed(2)}/${m.hybrid_boundary_f1.toFixed(2)} | ${m.naive_dl_similarity.toFixed(2)}/${m.hybrid_dl_similarity.toFixed(2)} | ${m.naive_ari.toFixed(2)}/${m.hybrid_ari.toFixed(2)} | ${m.variant_recall.toFixed(2)} | ${m.pii_leakage_rate} |`
    );
    // record the run honestly in eval history
    await sql(
      `insert into eval_runs (dataset_id, label, config, metrics) values ($1,$2,$3,$4)`,
      [ds.id, "eval-ci", JSON.stringify({ inactivity_gap_seconds: 180, stitch_threshold: 0.74 }), JSON.stringify(m)]
    );
  }

  lines.push("");
  lines.push("## Gates");
  lines.push("");
  lines.push("- `pii_leakage_rate > 0` → FAIL");
  lines.push("- `hybrid_bcubed_f1 < 0.80` → FAIL");
  lines.push("- `hybrid_bcubed_f1 <= naive_bcubed_f1 + 0.15` → FAIL");
  lines.push("");
  if (anyFail) {
    lines.push(`**RESULT: FAIL**`);
    lines.push("");
    for (const f of allFailures) lines.push(`- ${f}`);
  } else {
    lines.push("**RESULT: PASS — all regression gates green**");
  }

  const md = lines.join("\n");
  console.log(md);
  const { writeFileSync, mkdirSync } = await import("node:fs");
  mkdirSync("tmp", { recursive: true });
  writeFileSync("tmp/eval-scorecard.md", md + "\n");
  process.exit(anyFail ? 1 : 0);
}

main().then(async () => {
  await closeSql();
  process.exit(0);
}).catch((e) => {
  console.error(e);
  process.exit(1);
});

