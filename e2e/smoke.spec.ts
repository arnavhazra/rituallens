import { test, expect } from "@playwright/test";

test("root redirects to /rituals with live metrics and DFG", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/");
  await page.waitForURL("**/rituals**", { timeout: 15000 });
  await expect(page.getByRole("heading", { name: /Invoice reconciliation|Workflows/ })).toBeVisible({ timeout: 30000 });
  await expect(page.getByText(/observed sessions|No workflows yet|Saved workflows did not load/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("navigation shell renders all four product routes", async ({ page }) => {
  await page.goto("/rituals");
  for (const label of ["Capture", "Workflows", "Stitching", "Quality"]) {
    await expect(page.locator(`text=${label}`).first()).toBeVisible();
  }
  await expect(page.getByText("Demo data", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Help" })).toBeVisible();
});

test("/agent renders collector posture and demo controls", async ({ page }) => {
  await page.goto("/agent");
  await expect(page.getByRole("button", { name: /Run 12-second demo/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Import sample demo activity" })).toBeVisible();
  await expect(page.getByText("What leaves this device")).toBeVisible();
});

test("/pipeline renders comparison and /evals renders gates", async ({ page }) => {
  await page.goto("/pipeline");
  await expect(page.getByRole("heading", { name: "Compare workflow grouping" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Compare methods/ })).toBeVisible();
  await page.goto("/evals");
  await expect(page.getByRole("heading", { name: "Check workflow quality" })).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(/percentage points/).first()).toBeVisible();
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
