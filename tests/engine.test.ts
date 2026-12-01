import { describe, it, expect } from "vitest";
import { scrubText, auditResidualPii, amountBucket, entityAnchor } from "../src/engine/privacy";
import { ngramEmbed, cosine, EMBEDDING_DIMS } from "../src/engine/embeddings";
import { bcubed, boundaryF1, damerauLevenshtein, pairwiseAri, type EvalEvent } from "../src/engine/evals";
import { parseSqlSections } from "../src/engine/sessionizer";
import { readFileSync } from "node:fs";
import { generateDataset, scrubGenerated, RITUAL_TEMPLATES } from "../src/engine/synthetic";
import { buildDfg, canonicalTrace } from "../src/engine/clustering";

describe("tier-1 scrubber", () => {
  it("tokenizes emails, SSNs, IBANs, amounts and invoices deterministically", () => {
    const input = "Pay INV-1042 to ms.rivera@acme.example.com, SSN 123-45-6789, IBAN DE89370400440532013000, $12,400.00";
    const r1 = scrubText(input);
    expect(r1.redacted).not.toContain("ms.rivera@acme.example.com");
    expect(r1.redacted).not.toContain("123-45-6789");
    expect(r1.redacted).not.toContain("DE89370400440532013000");
    expect(r1.redacted).not.toContain("$12,400.00");
    expect(r1.redacted).toContain("<AMOUNT_BUCKET_10K_50K>");
    expect(r1.redacted).not.toContain("INV-1042");
    // deterministic: same input → same tokens
    expect(scrubText(input).redacted).toBe(r1.redacted);
    // fast enough for always-on local scrubbing
    expect(r1.latencyMs).toBeLessThan(20);
  });

  it("luhn-validates payment cards instead of matching any digit run", () => {
    expect(scrubText("card 4539578763621486").entities.some((e) => e.type === "PAYMENT_CARD")).toBe(true);
    expect(scrubText("card 4539578763621487").entities.some((e) => e.type === "PAYMENT_CARD")).toBe(false);
  });

  it("derives business-object anchors from invoice/PO entities", () => {
    const r = scrubText("Reconcile invoice INV-1042 against PO-2007");
    const anchor = entityAnchor(r.entities);
    expect(anchor).toBeTruthy();
    expect(entityAnchor(scrubText("unrelated text").entities)).toBeNull();
  });

  it("amount buckets are monotonic across ranges", () => {
    expect(amountBucket(500)).toBe("<AMOUNT_BUCKET_UNDER_1K>");
    expect(amountBucket(5000)).toBe("<AMOUNT_BUCKET_1K_10K>");
    expect(amountBucket(20000)).toBe("<AMOUNT_BUCKET_10K_50K>");
    expect(amountBucket(100000)).toBe("<AMOUNT_BUCKET_50K_250K>");
    expect(amountBucket(900000)).toBe("<AMOUNT_BUCKET_OVER_250K>");
  });

  it("auditor catches residual leaks and passes redacted text", () => {
    expect(auditResidualPii("contact ms.x@y.com now")).toContain("email");
    expect(auditResidualPii("<EMAIL_a1b2c3d4> was redacted")).toHaveLength(0);
  });
});

describe("embeddings", () => {
  it("ngram vectors are 384-dim and L2-normalized", () => {
    const v = ngramEmbed("approve vendor bill in netsuite");
    expect(v).toHaveLength(EMBEDDING_DIMS);
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
    expect(norm).toBeCloseTo(1, 5);
  });

  it("similar texts embed closer than unrelated texts", () => {
    const a = ngramEmbed("approve invoice INV-1042 vendor bill");
    const b = ngramEmbed("approve invoice INV-1042 vendor bill lines");
    const c = ngramEmbed("slack ping about lunch plans");
    expect(cosine(a, b)).toBeGreaterThan(cosine(a, c));
  });
});

describe("eval math", () => {
  const mk = (id: string, truth: string, actor = "a", minute = 0): EvalEvent => ({
    id, actor_id: actor, ts: `2026-01-01T00:${String(minute).padStart(2, "0")}:00Z`,
    truth, canonical_action: "x", is_variant: false,
  });

  it("bcubed is 1.0 for perfect prediction", () => {
    const evs = [mk("1", "t1", "a", 0), mk("2", "t1", "a", 1), mk("3", "t2", "a", 2)];
    const pred = new Map([["1", "p1"], ["2", "p1"], ["3", "p2"]]);
    const r = bcubed(evs, pred);
    expect(r.f1).toBeCloseTo(1, 5);
  });

  it("bcubed penalizes over-merging via precision", () => {
    const evs = [mk("1", "t1", "a", 0), mk("2", "t1", "a", 1), mk("3", "t2", "a", 2), mk("4", "t2", "a", 3)];
    const merged = new Map([["1", "p"], ["2", "p"], ["3", "p"], ["4", "p"]]);
    const r = bcubed(evs, merged);
    expect(r.precision).toBeLessThan(0.6);
    expect(r.recall).toBeCloseTo(1, 5);
  });

  it("damerau-levenshtein handles transpositions", () => {
    expect(damerauLevenshtein(["a", "b"], ["b", "a"])).toBe(1);
    expect(damerauLevenshtein(["a"], ["a"])).toBe(0);
  });

  it("ARI is 1 for identical partitions and lower otherwise", () => {
    const evs = [mk("1", "t1", "a", 0), mk("2", "t1", "a", 1), mk("3", "t2", "a", 2), mk("4", "t2", "a", 3)];
    expect(pairwiseAri(evs, new Map([["1", "p1"], ["2", "p1"], ["3", "p2"], ["4", "p2"]]))).toBeCloseTo(1, 5);
    expect(pairwiseAri(evs, new Map([["1", "p"], ["2", "p"], ["3", "p"], ["4", "p"]]))).toBeLessThan(1);
  });

  it("boundary f1 detects thread switches", () => {
    const evs = [mk("1", "t1", "a", 0), mk("2", "t2", "a", 1), mk("3", "t1", "a", 2)];
    const perfect = new Map([["1", "p1"], ["2", "p2"], ["3", "p1"]]);
    expect(boundaryF1(evs, perfect)).toBeCloseTo(1, 5);
  });
});

describe("synthetic generator", () => {
  it("generates interleaved events with ground truth and scrubbed output", () => {
    const gen = generateDataset(RITUAL_TEMPLATES["ap-3way-invoice"], {
      interleavingRate: 0.3, piiDensity: "medium", noiseLevel: "low", seed: 7, instancesPerActor: 3,
    });
    expect(gen.events.length).toBeGreaterThan(50);
    const scrubbed = scrubGenerated(gen.events);
    for (const e of scrubbed.filter((x) => x.ground_truth_ritual_id !== 'interruption').slice(0, 50)) {
      expect(auditResidualPii(e.window_title_redacted)).toHaveLength(0);
      expect(auditResidualPii(e.ui_element_hint_redacted)).toHaveLength(0);
      expect(e.entity_anchor_hash).toBeTruthy();
    }
  });
});

describe("sql sections", () => {
  it("parses naive and hybrid sections from sql/002", () => {
    const s = parseSqlSections(readFileSync("sql/002_hybrid_sessionize.sql", "utf8"));
    expect(s.naive).toContain("lag(ts) over");
    expect(s.hybrid).toContain("with recursive");
    expect(s.hybrid).toContain("union all");
  });
});

describe("dfg construction", () => {
  it("computes node frequencies, edge percentages and golden classification", () => {
    const sessions = [
      {
        session_key: "s1",
        events: [
          { id: "1", ts: "2026-01-01T00:00:00Z", canonical_action: "invoice_open", app_name: "NetSuite", ui_element_hint: "", idle_ms: 0 },
          { id: "2", ts: "2026-01-01T00:01:00Z", canonical_action: "review_lines", app_name: "NetSuite", ui_element_hint: "", idle_ms: 0 },
          { id: "3", ts: "2026-01-01T00:02:00Z", canonical_action: "approve", app_name: "NetSuite", ui_element_hint: "", idle_ms: 0 },
        ],
      },
    ];
    const dfg = buildDfg(sessions, { goldenPath: ["invoice_open", "review_lines", "approve"] });
    expect(dfg.nodes).toHaveLength(3);
    expect(dfg.edges).toHaveLength(2);
    expect(dfg.edges[0].pct).toBe(1);
    expect(dfg.edges[0].kind).toBe("golden");
    expect(dfg.nodes.find((n) => n.id === "invoice_open")?.medianDwellMs).toBe(60000);
    expect(dfg.nodes.find((n) => n.id === "invoice_open")?.evidence[0]).toMatchObject({
      event_id: "1",
      app_name: "NetSuite",
      step_trace: ["invoice_open", "review_lines", "approve"],
    });
  });

  it("canonicalTrace collapses consecutive duplicates", () => {
    expect(canonicalTrace([
      { id: "1", ts: "", canonical_action: "a", app_name: "", ui_element_hint: "", idle_ms: 0 },
      { id: "2", ts: "", canonical_action: "a", app_name: "", ui_element_hint: "", idle_ms: 0 },
      { id: "3", ts: "", canonical_action: "b", app_name: "", ui_element_hint: "", idle_ms: 0 },
    ])).toEqual(["a", "b"]);
  });
});
