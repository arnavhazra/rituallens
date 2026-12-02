import { test, expect } from "@playwright/test";

test("root redirects to /rituals with live metrics and DFG", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/");
  await page.waitForURL("**/rituals**", { timeout: 15000 });
  await expect(page.locator("text=hours you could save weekly")).toBeVisible({ timeout: 30000 });
  await expect(page.locator("text=repeatable workflows found")).toBeVisible();
  await expect(page.locator("text=desktop actions captured")).toBeVisible();
  expect(errors).toEqual([]);
});

test("navigation shell renders all four product routes", async ({ page }) => {
  await page.goto("/rituals");
  for (const label of ["Capture", "Workflows", "Stitching", "Quality"]) {
    await expect(page.locator(`text=${label}`).first()).toBeVisible();
  }
  await expect(page.getByText("Demo data", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Privacy on", { exact: true }).first()).toBeVisible();
});

test("/agent renders collector posture and demo controls", async ({ page }) => {
  await page.goto("/agent");
  await expect(page.locator("text=Run the 12-second demo")).toBeVisible();
  await expect(page.locator("text=How privacy is checked")).toBeVisible();
  await page.getByText("Technical inspection details and verification").click();
  await expect(page.locator("text=Download a sample activity file")).toBeVisible();
  await expect(page.locator("text=/private details sent to cloud/i")).toBeVisible();
});

test("workflow handoff saves the staged demo before navigation", async ({ page }) => {
  let posts = 0;
  let eventCount = 0;
  await page.route("**/api/ingest/events", async (route) => {
    posts += 1;
    const body = route.request().postDataJSON() as { events?: unknown[] };
    eventCount = body.events?.length ?? 0;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ accepted: eventCount, rejected: 0, sessions_reconstructed: 1, matched_rituals: ["ap-3way-invoice"] }),
    });
  });

  await page.goto("/agent");
  await page.getByText("Run the 12-second demo", { exact: true }).click();
  await page.getByText("Technical inspection details and verification").click();
  await page.getByRole("button", { name: "2x" }).click();
  await expect(page.getByText("Demo complete").first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByText("9 actions ready")).toBeVisible({ timeout: 15000 });
  await Promise.all([
    page.waitForURL("**/rituals", { timeout: 10000 }),
    page.getByText("Then review the workflow map", { exact: false }).click(),
  ]);
  expect(posts).toBe(1);
  expect(eventCount).toBe(9);
});

test("/pipeline renders comparison and /evals renders gates", async ({ page }) => {
  await page.goto("/pipeline");
  await expect(page.locator("text=Stress-test with messier real-world work")).toBeVisible();
  await page.goto("/evals");
  await expect(page.locator("text=Check whether privacy and accuracy are good enough")).toBeVisible({ timeout: 20000 });
  await expect(page.locator("text=Automatic quality gate").first()).toBeVisible();
});

test("ingest API rejects raw PII with 422 and accepts redacted batches", async ({ request }) => {
  const dirty = {
    events: [{
      actor_id: "probe", ts: new Date().toISOString(), app_name: "Slack", app_bundle_id: "com.x",
      ax_role: "", ax_path: "", url_domain: null, window_title_redacted: "my ssn is 123-45-6789",
      event_type: "click", ui_element_hint: "email me at test@example.com", visual_caption: null,
      idle_ms: 0, keyframe_diff_pct: null, pii_entities_stripped: [], entity_anchor_hash: null,
      embedding: null, embedding_model: null, canonical_action: "probe",
    }],
  };
  const bad = await request.post("/api/ingest/events", { data: dirty });
  expect(bad.status()).toBe(422);
  const clean = {
    events: [{
      actor_id: "probe", ts: new Date().toISOString(), app_name: "Slack", app_bundle_id: "com.x",
      ax_role: "", ax_path: "", url_domain: null, window_title_redacted: "<EMAIL_a1b2c3d4> redacted",
      event_type: "click", ui_element_hint: "redacted <SSN_e5f6a7b8> payload", visual_caption: null,
      idle_ms: 0, keyframe_diff_pct: null, pii_entities_stripped: [], entity_anchor_hash: null,
      embedding: null, embedding_model: null, canonical_action: "probe",
    }],
  };
  const good = await request.post("/api/ingest/events", { data: clean });
  expect(good.status()).toBe(200);
  const json = await good.json();
  expect(json.accepted).toBe(1);
  expect(json.embedding.auto_embedded).toBe(1);
});
