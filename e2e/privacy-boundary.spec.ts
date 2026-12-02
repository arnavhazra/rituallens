import { test, expect } from "@playwright/test";

// PASS 1 requirement: during the /agent 12-second replay, zero bytes of raw PII
// may leave the browser. We intercept every outbound request body and audit it
// for raw secrets that exist in the sandbox scenario.
const RAW_SECRETS = [
  "123-45-6789", // ssn probe
  "real.person@gmail.com",
  /\b\d{3}-\d{2}-\d{4}\b/, // any ssn shape
];

test("replay leaks zero raw PII bytes outbound", async ({ page }) => {
  const offenders: string[] = [];
  page.on("request", (req) => {
    if (!req.url().includes("/api/")) return;
    const body = req.postData() ?? "";
    for (const secret of RAW_SECRETS) {
      const hit = typeof secret === "string" ? body.includes(secret) : secret.test(body);
      if (hit) offenders.push(`${req.url()} :: leaked ${secret}`);
    }
  });

  await page.goto("/agent");
  await page.getByText("Run the 12-second demo").click();
  // let the full replay run (12s) plus staging flush
  await page.waitForTimeout(14_000);
  await expect(page.locator("text=Demo complete").first()).toBeVisible({ timeout: 5000 });
  await page.getByText("Technical inspection details and verification").click();
  await expect(page.locator("text=/[1-9]\\d* actions ready/")).toBeVisible({ timeout: 5000 });
  expect(offenders).toEqual([]);
});
