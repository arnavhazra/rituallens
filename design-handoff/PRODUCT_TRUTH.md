# RitualLens product-truth source for design review

Frozen from the live `/api/bootstrap` and application source on 3 Dec 2026 for design-target generation. Implementation must render live values dynamically rather than hardcoding these numbers.

## Capture replay: exact 9-action synthetic demo

The browser demo is synthetic and does not record the user's desktop. The actions and relative times are:

1. 0.0s NetSuite — Open invoice approval queue — 14 pending vendor bills
2. 1.1s NetSuite — Open invoice INV-3197 from Acme Industrial referencing PO-2210, total $18,240.00
3. 2.4s NetSuite — Three-way match review INV-3197: lines match PO-2210, vendor EIN 47-2093118 on file
4. 3.8s Slack — Slack ping from procurement: INV-3197 freight accrual question while reviewing PO-2210
5. 5.1s Slack — Reply in thread: will review INV-3197 freight accrual after this batch
6. 6.3s Excel — Paste $18,240.00 into FX reconciliation grid row for INV-3197, EUR/USD mismatch
7. 7.8s Excel — Calculate FX variance for INV-3197, adjusted settlement €16,810.55
8. 9.2s Excel — Copy adjusted settlement amount for INV-3197 back to ERP
9. 10.4s NetSuite — Approve vendor bill INV-3197 for Acme Industrial, remit to IBAN DE89370400440532013000

At exactly 6.0s, actions 1–5 have appeared. Showing only the latest three visible actions is acceptable if labelled as such.

## Privacy scrub truth

The deterministic scrubber redacts detected invoice IDs, PO IDs, amounts, EIN/tax IDs, IBAN/bank accounts, emails, payment cards, phone numbers, SSNs, IPs, and titled person names. The resulting exact tokens are hashed, e.g. `<INVOICE_ID_35e6933b>`. User-facing screens may use readable token labels such as `[invoice]`, `[purchase order]`, `[amount range]`, `[tax id]`, and `[bank account]`, but only if the screen notes that readable labels represent exact hashed tokens available in technical details.

Do not show INV-3197, PO-2210, dollar/euro amounts, EIN, or IBAN in outbound/cleaned examples. Vendor company names such as Acme Industrial are not currently redacted by the deterministic scrubber, so do not claim company names are always removed.

Representative before/after examples:

- Before: `Open invoice INV-3197 from Acme Industrial referencing PO-2210, total $18,240.00`
  After: `Open invoice [invoice] from Acme Industrial referencing [purchase order], total [amount range]`
- Before: `Slack ping from procurement: INV-3197 freight accrual question while reviewing PO-2210`
  After: `Slack ping from procurement: [invoice] freight accrual question while reviewing [purchase order]`
- Before: `Calculate FX variance for INV-3197, adjusted settlement €16,810.55`
  After: `Calculate FX variance for [invoice], adjusted settlement [amount range]`
- Before: `Approve vendor bill INV-3197 for Acme Industrial, remit to IBAN DE89370400440532013000`
  After: `Approve vendor bill [invoice] for Acme Industrial, remit to IBAN [bank account]`

## Workflow truth: AP 3-Way Invoice Reconciliation

Current live bootstrap facts:

- 12 observed sessions
- average duration 507 seconds = 8m 27s
- estimated recoverable time 3.5h/week, explicitly based on synthetic observed sessions
- automation fit 74%
- main path: Open invoice queue → Open vendor bill → 3-way match review → Copy invoice total → Approve bill
- multi-currency detour after Copy invoice total: Paste into FX grid → Calculate FX variance → Copy adjusted amount → return to Approve bill
- Slack interruption/reply exists outside the core path in the aggregate workflow
- shadow-IT workaround: personal Excel FX reconciliation grid in about 28% of bills
- opportunity: replace or control the spreadsheet currency-check detour
- provenance: deterministic local fallback / demo data; do not call it a live AI response

Other workflow names in the demo tenant:

- Vendor Onboarding & KYC Compliance — 10 sessions, 1.6h/week recoverable, 58% automation fit
- Enterprise Chargeback & Refund Triage — 10 sessions, 1.8h/week recoverable, 66% automation fit

Do not invent counts for these in list rows; either use these exact facts or omit row-level metrics.

## Automation plan truth

Draft proposal only; RitualLens does not execute it automatically.

Steps:

1. Fetch pending vendor bills — deterministic read-only API/query
2. Compare bill, purchase-order, and receipt lines — deterministic read-only matching with ±0.5% or $25 tolerance, whichever is smaller
3. Calculate currency adjustment — computation only; stale exchange rates older than 24h block automation
4. Approve bill — human approval gate

Human review required for:

- bills above $50k
- any variance beyond tolerance
- first bill from a new vendor

Rollback framing in the real blueprint is specific: approval reversal workflow within the open accounting period; journal entries are not yet posted. Do not generalize this into a promise of universal rollback.

Primary safe action can be `Download draft plan`. There must be no `Deploy automation` action.

## Quality truth for AP invoice reconciliation benchmark

Use dataset `AP 3-Way Invoice Reconciliation`, not the chaos dataset, when the screen is about the invoice workflow.

Latest eval-ci run at 2 Dec 2026 17:00:34 UTC:

- context-aware grouping score: 93.3%
- time-only grouping score: 53.9%
- improvement: 39.5 percentage points (rounded from 39.4/39.5 depending display precision; use 39.5 for consistency with prior design)
- private detail leakage: 0%
- benchmark meaning: compares rebuilt workflow grouping with known answers in the synthetic benchmark; it is not a count of tasks completed and not production certification

Regression gates:

- private detail leakage must be 0%
- context-aware grouping score must be at least 80%
- improvement over time-only must exceed 15 percentage points

## Stitching truth and caution

The real seeded dataset is messier than a simple two-lane teaching example. The aggregate invoice workflow contains the canonical actions above, with Slack/email interruptions injected between steps and occasional inactivity gaps. A simplified lane comparison is acceptable only if clearly labelled as an illustrative example built from the invoice workflow, not as exact benchmark output.

Do not use unrelated invented invoice #4082, Email → PDF viewer → Ledger → Bank portal, fake wall-clock precision, or fake six-minute pause values. Use the RitualLens invoice actions and apps: NetSuite, Excel, Slack, Outlook where relevant.

A truthful simple comparison may say:

- Time-only: pauses can split one invoice workflow into separate pieces.
- Context-aware: redacted invoice references help keep the same invoice workflow connected across interruptions.

Do not claim context-aware always produces fewer pieces; in real data it can produce different or even more pieces when it separates distinct invoices correctly.
