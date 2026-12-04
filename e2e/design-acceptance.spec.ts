import { test, expect, type Page } from "@playwright/test";

const ROUTES = [
  ["/agent", "Capture"],
  ["/rituals", "Workflows"],
  ["/pipeline", "Stitching"],
  ["/evals", "Quality"],
] as const;

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

async function expectProductionChrome(page: Page, route: string, activeLabel: string) {
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeAttached();
  await expect(page.getByRole("link", { name: activeLabel, exact: true })).toHaveAttribute("aria-current", "page");
  const badLinks = await page.locator("a").evaluateAll((links) =>
    links.filter((link) => {
      const href = link.getAttribute("href");
      return !href || href === "#";
    }).map((link) => link.textContent ?? "")
  );
  expect(badLinks).toEqual([]);
  const unnamedControls = await page.locator("button, input, select").evaluateAll((controls) =>
    controls.filter((control) => {
      const el = control as HTMLElement;
      if (el.offsetParent === null) return false;
      const name = el.getAttribute("aria-label") || el.textContent?.trim() || el.getAttribute("placeholder") || el.id;
      return !name;
    }).map((control) => control.outerHTML.slice(0, 120))
  );
  expect(unnamedControls).toEqual([]);
  const shortPrimaryControls = await page.locator(".btn-primary").evaluateAll((buttons) =>
    buttons.filter((button) => (button as HTMLElement).offsetParent !== null && button.getBoundingClientRect().height < 40).map((button) => button.textContent ?? "")
  );
  expect(shortPrimaryControls).toEqual([]);
  const overflowDetails = await page.evaluate(() => {
    const width = window.innerWidth;
    return {
      horizontalOverflow: document.documentElement.scrollWidth - width,
      offenders: Array.from(document.querySelectorAll("body *"))
        .map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            tag: element.tagName,
            className: String((element as HTMLElement).className).slice(0, 100),
            text: element.textContent?.trim().slice(0, 50),
            right: rect.right,
          };
        })
        .filter((item) => item.right > width + 2)
        .slice(0, 8),
    };
  });
  expect({ route, ...overflowDetails }).toEqual({ route, horizontalOverflow: expect.any(Number), offenders: [] });
  expect(overflowDetails.horizontalOverflow).toBeLessThanOrEqual(1);
}

const node = (id: string, action: string, label: string, apps = ["NetSuite"]) => ({
  id, action, label, frequency: 12, medianDwellMs: 45000, apps, evidence: [],
});

const invoiceCluster = {
  id: "11111111-1111-4111-8111-111111111111",
  ritual_key: "ap-3way-invoice",
  name: "AP 3-Way Invoice Reconciliation",
  business_purpose: "Validate vendor bills before payment.",
  sop: {
    ritual_name: "AP 3-Way Invoice Reconciliation",
    business_purpose: "Validate vendor bills before payment.",
    trigger_condition: "Vendor bill lands in queue.",
    steps: [
      { order: 1, action: "queue_open", application: "NetSuite", detail: "Open vendor bill approval queue." },
      { order: 2, action: "approve", application: "NetSuite", detail: "Approve the bill." },
    ],
    variants: [{ name: "Multi-currency FX workaround", description: "Operator uses an Excel FX grid." }],
    bottlenecks: [{ step: "fx_calculate", issue: "Personal spreadsheet detour.", weekly_cost_hours: 3.2 }],
    shadow_it_workaround: "Personal Excel FX reconciliation grid (~28% of bills).",
    roi: { weekly_hours_recoverable: 3.5, automation_feasibility: 0.74, assumptions: "Derived from 12 synthetic observed sessions." },
  },
  blueprint: {
    ritual_name: "AP 3-Way Invoice Reconciliation",
    steps: [
      { order: 1, action: "queue_open", kind: "deterministic_api", input_contract: "pending bills", output_contract: "bill list", safety_assertion: "Read-only query", manual_seconds: 45, automated_seconds: 2, rollback: "n/a — read only" },
      { order: 2, action: "review_lines", kind: "deterministic_api", input_contract: "bill lines", output_contract: "match report", safety_assertion: "Tolerance applies", manual_seconds: 420, automated_seconds: 6, rollback: "n/a — read only" },
      { order: 3, action: "fx_calculate", kind: "deterministic_api", input_contract: "amount and rate", output_contract: "settlement amount", safety_assertion: "Stale rates block", manual_seconds: 300, automated_seconds: 1, rollback: "n/a — computation only" },
      { order: 4, action: "approve", kind: "human_approval_gate", input_contract: "match report", output_contract: "decision", safety_assertion: "Human approval", manual_seconds: 60, automated_seconds: 15, rollback: "Approval reversal within open period" },
    ],
    human_in_the_loop_gates: ["Bills above $50k", "Any variance beyond tolerance", "New vendor first bill"],
    rollback_strategy: "Reverse approval within the open accounting period; journal entries are not yet posted.",
    playwright_scaffold: "// review scaffold",
  },
  automation_score: 0.74,
  weekly_hours: 4.7,
  weekly_hours_recoverable: 3.5,
  happy_path_ratio: 0.7,
  shadow_it: true,
  provenance: "deterministic",
  session_count: 12,
  avg_duration_seconds: 507,
  dfg: {
    nodes: [
      node("n1", "queue_open", "Open invoice queue"),
      node("n2", "invoice_open", "Open vendor bill"),
      node("n3", "review_lines", "Match invoice, PO, and receipt lines"),
      node("n4", "copy_total", "Copy invoice total"),
      node("n5", "approve", "Approve bill"),
      node("n6", "fx_paste", "Paste into FX grid", ["Excel"]),
      node("n7", "fx_calculate", "Calculate FX variance", ["Excel"]),
      node("n8", "fx_copyback", "Copy adjusted amount", ["Excel"]),
      node("n9", "slack_interruption", "Slack interruption", ["Slack"]),
    ],
    edges: [
      { source: "n1", target: "n2", count: 12, pct: 1, kind: "golden" },
      { source: "n2", target: "n3", count: 12, pct: 1, kind: "golden" },
      { source: "n3", target: "n4", count: 12, pct: 1, kind: "golden" },
      { source: "n4", target: "n5", count: 8, pct: 0.67, kind: "golden" },
      { source: "n4", target: "n6", count: 4, pct: 0.33, kind: "shadow" },
    ],
  },
};

const chargebackCluster: typeof invoiceCluster = {
  ...invoiceCluster,
  id: "22222222-2222-4222-8222-222222222222",
  ritual_key: "chargeback-refund-triage",
  name: "Chargeback Refund Triage",
  business_purpose: "Assemble and submit dispute evidence.",
  sop: {
    ...invoiceCluster.sop,
    ritual_name: "Chargeback Refund Triage",
    business_purpose: "Assemble and submit dispute evidence.",
    trigger_condition: "A chargeback is opened.",
    bottlenecks: [{ step: "escalation_pingpong", issue: "Tier-2 re-brief repeats evidence gathering.", weekly_cost_hours: 1.8 }],
    shadow_it_workaround: "Tier-2 escalation re-briefing loop.",
  },
  blueprint: {
    ...invoiceCluster.blueprint,
    ritual_name: "Chargeback Refund Triage",
    human_in_the_loop_gates: ["Final card-network submission"],
    rollback_strategy: "Network submission is final and cannot be reversed automatically.",
  },
  weekly_hours_recoverable: 1.8,
  dfg: {
    nodes: [
      node("c1", "dispute_created", "Open chargeback dispute"),
      node("c2", "evidence_gather", "Gather evidence"),
      node("c3", "escalation_log", "Log escalation"),
      node("c4", "submit", "Submit evidence"),
      node("c5", "escalation_pingpong", "Tier-2 re-brief"),
    ],
    edges: [
      { source: "c1", target: "c2", count: 10, pct: 1, kind: "golden" },
      { source: "c2", target: "c3", count: 10, pct: 1, kind: "golden" },
      { source: "c3", target: "c4", count: 6, pct: 0.6, kind: "golden" },
      { source: "c3", target: "c5", count: 4, pct: 0.4, kind: "shadow" },
      { source: "c5", target: "c4", count: 4, pct: 1, kind: "exception" },
    ],
  },
};

function bootstrapFixture(clusters = [invoiceCluster], evalRuns: unknown[] = []) {
  return {
    clusters,
    datasets: [
      { id: "dataset-live", name: "Live Desktop Ingestion", kind: "ingested" },
      { id: "dataset-1", name: "AP 3-Way Invoice Reconciliation", kind: "seeded" },
    ],
    evalRuns,
    overview: {
      total_events: 100,
      active_actors: 1,
      ritual_count: clusters.length,
      weekly_hours_recoverable: 3.5,
      shadow_it_count: 1,
      avg_happy_path: 0.7,
      latest_eval_status: null,
    },
  };
}

test.beforeEach(async ({ page }) => {
  await page.route("**/api/bootstrap", async (route) => {
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(bootstrapFixture()) });
  });
});

test("shell, navigation, accessibility, and desktop overflow gates", async ({ page }) => {
  const errors = watchErrors(page);
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 800 }, { width: 1024, height: 768 }]) {
    await page.setViewportSize(viewport);
    for (const [route, active] of ROUTES) {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => document.fonts.ready);
      await expectProductionChrome(page, route, active);
    }
  }
  expect(errors).toEqual([]);
});

test("help modal opens, traps focus, closes on Escape, and returns focus", async ({ page }) => {
  await page.goto("/agent");
  const help = page.getByRole("button", { name: "Help" });
  await help.focus();
  await help.click();
  const dialog = page.getByRole("dialog", { name: "How this demo handles data" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(":focus")).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  const focusedInside = await page.evaluate(() => document.activeElement?.closest('[role="dialog"]') != null);
  expect(focusedInside).toBeTruthy();
  await dialog.getByRole("button", { name: "Advanced connection settings" }).click();
  const keyInput = dialog.getByLabel("Bring your own OpenRouter key");
  await keyInput.fill("sk-or-test");
  await expect(keyInput).toBeFocused();
  await page.setViewportSize({ width: 1024, height: 768 });
  await dialog.getByRole("button", { name: "How RitualLens works in detail" }).click();
  const dialogBox = await dialog.boundingBox();
  expect(dialogBox?.height ?? 1000).toBeLessThanOrEqual(720);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(help).toBeFocused();
});

test("capture run pause resume stop review save success and privacy boundary copy", async ({ page }) => {
  await page.route("**/api/ingest/events", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 700));
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ accepted: 9, embedding: { auto_embedded: 0 }, sessions_reconstructed: 1, matched_rituals: ["ap-3way-invoice"] }) });
  });
  await page.goto("/agent");
  await expect(page.getByRole("button", { name: /Run 12-second demo/ })).toBeVisible();
  await page.getByRole("button", { name: /Run 12-second demo/ }).click();
  await expect(page.getByRole("button", { name: "Pause demo" })).toBeVisible();
  await page.getByRole("button", { name: "Pause demo" }).click();
  await expect(page.getByText("Sample replay paused")).toBeVisible();
  await page.getByRole("button", { name: "Resume demo" }).click();
  await page.getByRole("button", { name: "Stop demo" }).click();
  await expect(page.getByRole("dialog", { name: "Stop the sample demo?" })).toBeVisible();
  await page.getByRole("button", { name: "Keep running" }).click();
  await page.waitForTimeout(12500);
  await expect(page.getByText("12 of 12 seconds")).toBeVisible();
  await page.getByRole("button", { name: "Review privacy" }).first().click();
  await expect(page.getByRole("heading", { name: "Review what will be sent" })).toBeVisible();
  const original = page.getByTestId("original-local-panel");
  const cleaned = page.getByTestId("cleaned-outbound-panel");
  await expect(original).toContainText("INV-3197");
  await expect(cleaned).not.toContainText("INV-3197");
  await expect(cleaned).toContainText("[invoice]");
  await page.getByRole("button", { name: "Save sample and view workflow" }).click();
  await expect(page.getByText("Saving cleaned sample…")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sample saved", exact: true })).toBeVisible();
  await expect(page.getByText("The server confirmed the save.")).toBeVisible();
  await expect(page.getByText(/was sent after review/)).toBeVisible();
});

test("valid sample import is scrubbed locally and confirms server save", async ({ page }) => {
  let outbound = "";
  await page.route("**/api/ingest/events", async (route) => {
    outbound = route.request().postData() ?? "";
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ accepted: 1, embedding: { auto_embedded: 1 }, sessions_reconstructed: 1, matched_rituals: [] }) });
  });
  await page.goto("/agent");
  const event = {
    actor_id: "import.probe",
    ts: new Date().toISOString(),
    app_name: "Slack",
    app_bundle_id: "com.tinyspeck.slackmacgap",
    ax_role: "AXTextArea",
    ax_path: "/window[0]",
    url_domain: "app.slack.com",
    window_title_redacted: "customer shared ssn 123-45-6789",
    event_type: "keystroke_burst",
    ui_element_hint: "approval note includes INV-3197 and ssn 123-45-6789",
    visual_caption: null,
    idle_ms: 0,
    keyframe_diff_pct: null,
    pii_entities_stripped: [],
    entity_anchor_hash: null,
    embedding: [0.1],
    embedding_model: "stale-imported-model",
    canonical_action: "probe",
  };
  await page.getByLabel("Choose sample demo activity file").setInputFiles({ name: "sample.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify([event])) });
  await expect(page.getByRole("heading", { name: "Sample saved", exact: true })).toBeVisible();
  expect(outbound).not.toContain("123-45-6789");
  expect(outbound).toContain("<SSN_");
  expect(outbound).not.toContain("stale-imported-model");
  await expect(page.getByText(/was sent\./)).toBeVisible();
  await expect(page.getByText(/was sent after review/)).toHaveCount(0);
});

test("capture save failure is uncertain and import failure recovers honestly", async ({ page }) => {
  await page.goto("/agent");
  await page.getByLabel("Choose sample demo activity file").setInputFiles({ name: "bad.txt", mimeType: "text/plain", buffer: Buffer.from("bad") });
  await expect(page.getByText("Could not use that file")).toBeVisible();
  await expect(page.getByText("Nothing was added or changed.")).toBeVisible();
  await page.getByRole("button", { name: "Run 12-second demo" }).click();

  await page.route("**/api/ingest/events", async (route) => {
    await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "network-interrupted" }) });
  });
  await page.waitForTimeout(12500);
  await page.getByRole("button", { name: "Review privacy" }).first().click();
  await page.getByRole("button", { name: "Save sample and view workflow" }).click();
  await expect(page.getByText("Could not confirm the save")).toBeVisible();
  await expect(page.getByText("Your reviewed sample is still available in this tab.")).toBeVisible();
  await expect(page.getByText(/nothing was sent/i)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Retry saving" })).toBeVisible();
});

test("workflow empty failure populated and automation-plan states are truthful", async ({ page }) => {
  let mode = "empty";
  let clusters = [invoiceCluster];
  await page.unroute("**/api/bootstrap");
  await page.route("**/api/bootstrap", async (route) => {
    if (mode === "fail") return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "failed" }) });
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(bootstrapFixture(mode === "empty" ? [] : clusters)) });
  });

  await page.goto("/rituals");
  await expect(page.getByText("No workflows yet")).toBeVisible();
  await expect(page.getByRole("link", { name: "Run invoice demo" })).toBeVisible();

  mode = "fail";
  await page.goto("/rituals");
  await expect(page.getByText("Saved workflows did not load")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try loading again" })).toBeVisible();

  mode = "populated";
  await page.goto("/rituals");
  await expect(page.getByRole("heading", { name: "Invoice reconciliation" })).toBeVisible();
  await expect(page.getByText("12 observed sessions")).toBeVisible();
  await expect(page.getByText("8m 27s")).toBeVisible();
  await expect(page.getByText("3.5h/week")).toBeVisible();
  const segmentedHeights = await page.locator(".segmented button").evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().height));
  expect(Math.min(...segmentedHeights)).toBeGreaterThanOrEqual(40);
  const assumptionsHeight = await page.getByRole("button", { name: "View assumptions" }).evaluate((button) => button.getBoundingClientRect().height);
  expect(assumptionsHeight).toBeGreaterThanOrEqual(40);
  await expect(page.getByText("Replace or control the spreadsheet currency check")).toBeVisible();
  await page.getByRole("button", { name: "Review automation plan" }).click();
  await expect(page.getByRole("heading", { name: "Invoice automation plan" })).toBeVisible();
  await expect(page.getByText("Human approval gate")).toBeVisible();
  await expect(page.getByText("This is a proposal. RitualLens does not execute payments or change connected apps.")).toBeVisible();
  await expect(page.getByText("Deploy automation")).toHaveCount(0);

  clusters = [invoiceCluster, chargebackCluster];
  await page.goto("/rituals");
  await page.getByRole("button", { name: "Chargeback triage" }).click();
  await page.getByRole("button", { name: "Detours" }).click();
  await expect(page.getByText("Detour at Log escalation")).toBeVisible();
  await expect(page.getByText("Resume at Submit evidence")).toBeVisible();
  await expect(page.getByText("Detour at Copy invoice total")).toHaveCount(0);
  await expect(page.getByText("Resume at Approve bill")).toHaveCount(0);
});

test("stitching disclosures, labels, live comparison, and stale failure state", async ({ page }) => {
  let fail = false;
  await page.route("**/api/sessionize", async (route) => {
    if (fail) return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "comparison failed" }) });
    const session = { session_key: "1", actor_id: "demo", start_ts: new Date(0).toISOString(), end_ts: new Date(60000).toISOString(), event_count: 2, trace_text: "queue_open > approve" };
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({
      naive: { sql: "select naive", latencyMs: 10, rowCount: 2, sessions: [session] },
      hybrid: { sql: "select hybrid", latencyMs: 12, rowCount: 1, sessions: [session] },
      hnsw_mode: "exact-scan", iterative_scan: "verified",
    }) });
  });

  await page.goto("/pipeline");
  await expect(page.getByLabel("Example data")).toHaveValue("dataset-1");
  await expect(page.getByText("Time-only").first()).toBeVisible();
  await expect(page.getByText("Context-aware").first()).toBeVisible();
  const settings = page.getByRole("button", { name: "Comparison settings" });
  await expect(settings).toHaveAttribute("aria-expanded", "false");
  await settings.click();
  await expect(settings).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText("Semantic similarity + shared invoice anchors")).toBeVisible();
  const sql = page.getByRole("button", { name: "View example SQL excerpt" });
  await sql.click();
  await expect(page.getByText(/Time-only grouping excerpt/)).toBeVisible();

  await page.getByRole("button", { name: "Compare methods" }).click();
  await expect(page.getByText(/Current run: time-only/)).toBeVisible();
  fail = true;
  await page.getByRole("button", { name: "Compare methods" }).click();
  await expect(page.getByText(/result below is from the previous run/)).toBeVisible();
  await expect(page.getByText("Illustrative previous result — not exact benchmark output")).toBeVisible();
});

const passingRun = {
  id: "run-pass",
  dataset_id: "dataset-1",
  label: "saved-benchmark",
  config: { inactivity_gap_seconds: 180, stitch_threshold: 0.74 },
  metrics: { hybrid_bcubed_f1: 0.933, naive_bcubed_f1: 0.539, pii_leakage_rate: 0, hybrid_boundary_f1: 0.9, hybrid_dl_similarity: 0.9, hybrid_ari: 0.9, variant_recall: 0.9, schema_adherence: 1, avg_latency_ms: 10 },
  created_at: "2026-12-02T17:00:34.000Z",
};

test("quality pass unrun running regression and load-failure states are honest", async ({ page }) => {
  let mode = "pass";
  await page.unroute("**/api/bootstrap");
  await page.route("**/api/bootstrap", async (route) => {
    if (mode === "load-fail") return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "failed" }) });
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(bootstrapFixture([], mode === "pass" ? [passingRun] : mode === "regression" ? [{ ...passingRun, id: "run-fail", metrics: { ...passingRun.metrics, hybrid_bcubed_f1: 0.76 }, }] : [])) });
  });
  await page.route("**/api/evals/run", async (route) => {
    if (mode === "running") await new Promise((resolve) => setTimeout(resolve, 5000));
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ ...passingRun, gates: { pass: true, failures: [] } }) });
  });

  await page.goto("/evals");
  await expect(page.getByText("Saved benchmark meets all three checks.")).toBeVisible();
  await expect(page.getByText("39.4 percentage points").first()).toBeVisible();
  await expect(page.getByText(/production certification|certify production/).first()).toBeVisible();

  mode = "unrun";
  await page.goto("/evals");
  await expect(page.getByText("No check run for this selection")).toBeVisible();
  await expect(page.getByRole("button", { name: "Run quality check" })).toBeVisible();
  await page.getByRole("button", { name: "Technical metrics" }).click();
  await expect(page.getByLabel(/inactivity gap/)).toBeVisible();
  await expect(page.getByLabel(/context-aware stitch threshold/)).toBeVisible();

  mode = "running";
  await page.goto("/evals");
  await page.getByRole("button", { name: "Run quality check" }).click();
  await expect(page.getByText("Running quality check…")).toBeVisible();
  await expect(page.getByText("93.3%")).toHaveCount(0);

  mode = "regression";
  await page.goto("/evals");
  await expect(page.getByText("Release quality needs attention")).toBeVisible();
  await expect(page.getByText("76.0%").first()).toBeVisible();
  await expect(page.getByText("22.1 percentage points").first()).toBeVisible();

  mode = "load-fail";
  await page.goto("/evals");
  await expect(page.getByText("Saved quality results did not load")).toBeVisible();
  await expect(page.getByText("No incomplete results are shown as real scores.")).toBeVisible();
});
