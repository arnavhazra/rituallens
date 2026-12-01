// Ritual cluster inference + deterministic structured synthesis.
import type { Sop, Blueprint } from "@/engine/schemas";

export const RITUAL_DEFS: Record<
  string,
  {
    name: string;
    keyActions: string[];
    business_purpose: string;
    trigger_condition: string;
    automation_score: number;
    goldenPath: string[];
    steps: { action: string; application: string; detail: string }[];
    variants: { name: string; description: string }[];
    bottlenecks: { step: string; issue: string; weekly_cost_hours: number }[];
    shadow_it: string | null;
    blueprintSteps: Blueprint["steps"];
    hitlGates: string[];
    rollback: string;
  }
> = {
  "ap-3way-invoice": {
    name: "AP 3-Way Invoice Reconciliation",
    keyActions: ["queue_open", "invoice_open", "review_lines", "approve"],
    business_purpose:
      "Validate vendor bills against purchase orders and goods receipts before releasing payment, preventing duplicate or mismatched disbursements.",
    trigger_condition: "Vendor bill lands in the NetSuite approval queue with a matched PO reference.",
    automation_score: 0.74,
    goldenPath: ["queue_open", "invoice_open", "review_lines", "copy_total", "approve"],
    steps: [
      { action: "queue_open", application: "NetSuite", detail: "Open vendor bill approval queue, scan pending items by age and amount." },
      { action: "invoice_open", application: "NetSuite", detail: "Open the bill record; confirm vendor, PO reference, and payment terms." },
      { action: "review_lines", application: "NetSuite", detail: "Three-way match: bill lines vs PO lines vs receipt quantities; verify tax and totals." },
      { action: "copy_total", application: "NetSuite", detail: "Copy the invoice total for downstream reconciliation." },
      { action: "approve", application: "NetSuite", detail: "Approve the bill, releasing it for the next payment run." },
    ],
    variants: [
      { name: "Multi-currency FX workaround", description: "Operator detours into a personal Excel FX reconciliation grid when settlement currency differs from PO currency, then copies the adjusted amount back." },
      { name: "Vendor dispute hold", description: "Bill is flagged after a vendor dispute email; approval deferred pending receipt confirmation." },
    ],
    bottlenecks: [
      { step: "review_lines", issue: "Manual line-by-line comparison across two screens; multi-currency mismatches force a spreadsheet detour.", weekly_cost_hours: 6.5 },
      { step: "fx_calculate", issue: "Shadow-IT Excel FX grid is uncontrolled, unversioned, and invisible to audit.", weekly_cost_hours: 3.2 },
    ],
    shadow_it: "Personal Excel FX reconciliation grid (~28% of bills) bypasses controlled ERP currency handling.",
    blueprintSteps: [
      { order: 1, action: "queue_open", kind: "deterministic_api", input_contract: "SuiteQL: pending vendor bills where status = open", output_contract: "Bill list with internal ids, amounts, currencies", safety_assertion: "Read-only query; no mutation", manual_seconds: 45, automated_seconds: 2, rollback: "n/a — read only" },
      { order: 2, action: "review_lines", kind: "deterministic_api", input_contract: "Bill lines, PO lines, receipt lines for internal id", output_contract: "Match report: matched / variance lines with tolerance flags", safety_assertion: "Variance tolerance ±0.5% or $25, whichever is smaller; anything larger routes to human", manual_seconds: 420, automated_seconds: 6, rollback: "n/a — read only" },
      { order: 3, action: "fx_calculate", kind: "deterministic_api", input_contract: "Invoice currency amount + ECB/reference rate feed", output_contract: "Settlement amount in functional currency with rate provenance", safety_assertion: "Rate source stamped; stale rates (>24h) block automation", manual_seconds: 300, automated_seconds: 1, rollback: "n/a — computation only" },
      { order: 4, action: "approve", kind: "human_approval_gate", input_contract: "Match report + FX provenance summary", output_contract: "One-click approve/reject decision", safety_assertion: "Bills above $50k or with any variance flag always require human approval", manual_seconds: 60, automated_seconds: 15, rollback: "Approval reversal workflow within the open period; audit trail preserved" },
    ],
    hitlGates: ["Bills above $50k", "Any variance beyond tolerance", "New vendor first bill"],
    rollback: "Reverse approval within the open accounting period; journal entries are not yet posted at this stage.",
  },
  "vendor-onboarding-kyc": {
    name: "Vendor Onboarding & KYC Compliance",
    keyActions: ["onboarding_started", "kyc_entry", "sanctions_review", "docusign_send"],
    business_purpose:
      "Register new vendors with verified tax, banking, and sanctions clearance before they can transact, satisfying audit and anti-fraud controls.",
    trigger_condition: "Procurement creates a new vendor record in Salesforce.",
    automation_score: 0.58,
    goldenPath: ["onboarding_started", "kyc_entry", "sanctions_review", "docusign_send", "complete"],
    steps: [
      { action: "onboarding_started", application: "Salesforce", detail: "Create vendor shell record with primary contact." },
      { action: "kyc_entry", application: "Vendor Portal", detail: "Manually re-key bank and tax details from supplier PDFs into the compliance portal." },
      { action: "sanctions_review", application: "Vendor Portal", detail: "Screen beneficial owners against sanctions lists; adjudicate fuzzy matches." },
      { action: "docusign_send", application: "DocuSign", detail: "Send the master services agreement envelope to the vendor contact." },
      { action: "complete", application: "Salesforce", detail: "Activate the vendor with payment terms once signature and screening clear." },
    ],
    variants: [
      { name: "Bank-detail verification call-back", description: "High-risk geographies trigger a manual call-back and penny-drop verification step." },
    ],
    bottlenecks: [
      { step: "kyc_entry", issue: "Manual PDF re-entry is the top error source — transposed digits in IBANs cause payment failures weeks later.", weekly_cost_hours: 5.4 },
    ],
    shadow_it: null,
    blueprintSteps: [
      { order: 1, action: "kyc_entry", kind: "browser_automation", input_contract: "Supplier PDF documents in the onboarding inbox", output_contract: "Structured KYC payload (EIN, IBAN, addresses) with extraction confidence", safety_assertion: "Fields below 0.9 extraction confidence route to human review", manual_seconds: 540, automated_seconds: 20, rollback: "Form submission is staged, not final — a human confirms before submit" },
      { order: 2, action: "sanctions_review", kind: "deterministic_api", input_contract: "Beneficial owner names + jurisdictions", output_contract: "Screening result: clear / potential match with score", safety_assertion: "Any potential match blocks automation entirely", manual_seconds: 240, automated_seconds: 4, rollback: "n/a — read only" },
      { order: 3, action: "docusign_send", kind: "deterministic_api", input_contract: "Vendor contact + MSA template id", output_contract: "Envelope id and signing URL", safety_assertion: "Template version pinned; legal must approve template changes", manual_seconds: 180, automated_seconds: 3, rollback: "Void envelope via API before signature completion" },
      { order: 4, action: "complete", kind: "human_approval_gate", input_contract: "KYC payload + screening result + envelope status", output_contract: "Activation decision", safety_assertion: "Activation always human-confirmed in the first automation generation", manual_seconds: 90, automated_seconds: 10, rollback: "Vendor deactivation workflow; no payments may have been issued yet" },
    ],
    hitlGates: ["Any sanctions fuzzy match", "Extraction confidence below 0.9", "Final activation"],
    rollback: "Pre-activation vendors carry no payment capability, so rollback is deactivation of the shell record.",
  },
  "chargeback-refund-triage": {
    name: "Enterprise Chargeback & Refund Triage",
    keyActions: ["dispute_created", "evidence_gather", "escalation_log", "submit"],
    business_purpose:
      "Assemble compelling dispute evidence inside card-network deadlines to recover revenue from invalid chargebacks while refunding genuine claims fast.",
    trigger_condition: "Stripe raises a chargeback dispute webhook on a settled payment.",
    automation_score: 0.66,
    goldenPath: ["dispute_created", "evidence_gather", "escalation_log", "submit"],
    steps: [
      { action: "dispute_created", application: "Stripe", detail: "Open the dispute, note network reason code and response deadline." },
      { action: "evidence_gather", application: "Zendesk", detail: "Pull customer ticket threads, delivery confirmations, and communication history." },
      { action: "escalation_log", application: "Jira", detail: "Log the case on the fraud-triage board with evidence links and amount at risk." },
      { action: "submit", application: "Stripe", detail: "Submit the compiled evidence packet to the card network." },
    ],
    variants: [
      { name: "Escalation ping-pong", description: "Tier-2 reassignment forces a re-brief cycle, duplicating evidence assembly work." },
    ],
    bottlenecks: [
      { step: "evidence_gather", issue: "Evidence lives in three systems; manual copy-paste into the packet loses formatting and timestamps.", weekly_cost_hours: 4.8 },
    ],
    shadow_it: null,
    blueprintSteps: [
      { order: 1, action: "dispute_created", kind: "deterministic_api", input_contract: "Stripe dispute webhook payload", output_contract: "Dispute record with deadline and reason code", safety_assertion: "Read-only; deadlines tracked in UTC", manual_seconds: 30, automated_seconds: 1, rollback: "n/a — read only" },
      { order: 2, action: "evidence_gather", kind: "deterministic_api", input_contract: "Customer email / order id from dispute metadata", output_contract: "Structured evidence bundle (tickets, delivery proof, logs)", safety_assertion: "PII minimized in the bundle; only network-required fields included", manual_seconds: 600, automated_seconds: 8, rollback: "n/a — compilation only" },
      { order: 3, action: "submit", kind: "human_approval_gate", input_contract: "Evidence bundle + win-rate recommendation", output_contract: "Submit / accept-liability decision", safety_assertion: "Submission is final with card networks — always human-confirmed", manual_seconds: 120, automated_seconds: 20, rollback: "None after network submission; decision gate is the control" },
    ],
    hitlGates: ["Final evidence submission", "Disputes above $10k"],
    rollback: "Card-network submission is irreversible; the human gate is therefore mandatory and non-bypassable.",
  },
};

export function inferRitualKey(actions: string[]): string | null {
  const set = new Set(actions);
  let best: string | null = null;
  let bestHits = 0;
  for (const [key, def] of Object.entries(RITUAL_DEFS)) {
    const hits = def.keyActions.filter((a) => set.has(a)).length;
    if (hits > bestHits) {
      bestHits = hits;
      best = key;
    }
  }
  return bestHits >= 2 ? best : null;
}

export function measuredWeeklyRecoverableHours(weeklyHours: number, automationScore: number): number {
  return Math.round(weeklyHours * automationScore * 10) / 10;
}

export function sopSynthesisMessages(
  ritualKey: string,
  stats: { sessions: number; weeklyHours: number }
): { role: "system" | "user"; content: string }[] {
  const def = RITUAL_DEFS[ritualKey];
  return [
    {
      role: "system",
      content:
        "You write precise standard operating procedures for back-office rituals discovered by process mining. " +
        "Respond with strict JSON matching: {ritual_name, business_purpose, trigger_condition, steps: [{order, action, application, detail}], " +
        "variants: [{name, description}], bottlenecks: [{step, issue, weekly_cost_hours}], shadow_it_workaround: string|null, " +
        "roi: {weekly_hours_recoverable, automation_feasibility, assumptions}}. No markdown, JSON only.",
    },
    {
      role: "user",
      content:
        `Ritual: ${def.name}. Canonical steps: ${def.steps.map((s) => `${s.action} (${s.application})`).join(" → ")}. ` +
        `Observed sessions in tenant: ${stats.sessions}. Weekly hours cost: ${stats.weeklyHours}. ` +
        `Known variants: ${def.variants.map((v) => v.name).join("; ")}. Write the SOP.`,
    },
  ];
}

export function enforceMeasuredRoi(sop: Sop, ritualKey: string, weeklyHours: number): Sop {
  const def = RITUAL_DEFS[ritualKey];
  return {
    ...sop,
    roi: {
      ...sop.roi,
      weekly_hours_recoverable: measuredWeeklyRecoverableHours(weeklyHours, def.automation_score),
      automation_feasibility: def.automation_score,
    },
  };
}

export function synthesizeSop(ritualKey: string, stats: { sessions: number; weeklyHours: number }): Sop {
  const def = RITUAL_DEFS[ritualKey];
  return {
    ritual_name: def.name,
    business_purpose: def.business_purpose,
    trigger_condition: def.trigger_condition,
    steps: def.steps.map((s, i) => ({ order: i + 1, ...s })),
    variants: def.variants,
    bottlenecks: def.bottlenecks,
    shadow_it_workaround: def.shadow_it,
    roi: {
      weekly_hours_recoverable: measuredWeeklyRecoverableHours(stats.weeklyHours, def.automation_score),
      automation_feasibility: def.automation_score,
      assumptions: `Derived from ${stats.sessions} observed sessions in the synthetic demo tenant; automation feasibility reflects step-kind composition (API-automatable vs judgment-gated).`,
    },
  };
}

export function synthesizeBlueprint(ritualKey: string): Blueprint {
  const def = RITUAL_DEFS[ritualKey];
  const scaffold = [
    `// AUTO-GENERATED SCAFFOLD — review before any execution. RitualLens never runs this code.`,
    `import { test, expect } from "@playwright/test";`,
    ``,
    `test("${def.name} — automation draft", async ({ page }) => {`,
    ...def.blueprintSteps
      .filter((s) => s.kind === "browser_automation")
      .map(
        (s) => `  // step ${s.order}: ${s.action} — ${s.safety_assertion}\n  await page.goto(process.env.TARGET_APP_URL!);\n  // TODO: implement ${s.action} against contract: ${s.output_contract}`
      ),
    `  expect(true).toBeTruthy();`,
    `});`,
  ].join("\n");
  return {
    ritual_name: def.name,
    steps: def.blueprintSteps,
    human_in_the_loop_gates: def.hitlGates,
    rollback_strategy: def.rollback,
    playwright_scaffold: scaffold,
  };
}
