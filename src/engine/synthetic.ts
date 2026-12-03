// Deterministic seeded enterprise chaos generator.
// Produces realistic interleaved desktop telemetry with ground-truth thread
// labels, injected interruptions, noise/typos, and raw PII that MUST be
// scrubbed before persistence.
import { scrubText, entityAnchor, hashFor } from "./privacy";
import type { PiiEntity } from "./types";

export interface GenEvent {
  actor_id: string;
  ts: Date;
  app_name: string;
  app_bundle_id: string;
  ax_role: string;
  ax_path: string;
  url_domain: string | null;
  window_title: string; // raw — scrubbed before persistence
  event_type: string;
  ui_element_hint: string; // raw — scrubbed before persistence
  idle_ms: number;
  canonical_action: string;
  ground_truth_session_id: string;
  ground_truth_ritual_id: string;
  is_variant: boolean;
  anchor_key: string | null; // business object id (pre-hash), e.g. INV-1042
}

export interface GeneratedDataset {
  name: string;
  description: string;
  events: GenEvent[];
  interleavingRate: number;
  piiDensity: string;
  noiseLevel: string;
  seed: number;
}

// deterministic PRNG (mulberry32)
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(r: () => number, xs: T[]): T {
  return xs[Math.floor(r() * xs.length)];
}

interface RitualStep {
  app: string;
  bundle: string;
  domain: string | null;
  action: string;
  role: string;
  hint: (ctx: RitualCtx) => string;
  title: (ctx: RitualCtx) => string;
 etype: string;
  dur: [number, number]; // seconds spent after this step before next
}

interface RitualCtx {
  invoice: string;
  po: string;
  vendor: string;
  amount: string;
  ein: string;
  iban: string;
  email: string;
  person: string;
  currency: string;
}

interface RitualTemplate {
  key: string;
  name: string;
  apps: string[];
  steps: RitualStep[];
  variantSteps: RitualStep[]; // inserted at variantInsertAfter index when variant
  variantInsertAfter: number;
  variantRate: number;
}

const INVOICE_APPS = {
  netsuite: { app: "NetSuite", bundle: "com.netsuite.erp", domain: "netsuite.com" },
  excel: { app: "Excel", bundle: "com.microsoft.excel", domain: null },
  outlook: { app: "Outlook", bundle: "com.microsoft.outlook", domain: "outlook.office.com" },
  slack: { app: "Slack", bundle: "com.tinyspeck.slackmacgap", domain: "app.slack.com" },
};

function invoiceRitual(): RitualTemplate {
  const ns = INVOICE_APPS.netsuite;
  const xl = INVOICE_APPS.excel;
  const base: RitualStep[] = [
    {
      ...ns, action: "queue_open", role: "AXTable", etype: "click", dur: [4, 9],
      hint: () => "Open invoice approval queue — pending vendor invoices",
      title: () => "NetSuite — Vendor Bill Approval Queue",
    },
    {
      ...ns, action: "invoice_open", role: "AXRow", etype: "click", dur: [3, 7],
      hint: (c) => `Open invoice ${c.invoice} from ${c.vendor} referencing ${c.po}`,
      title: (c) => `NetSuite — Vendor Bill ${c.invoice}`,
    },
    {
      ...ns, action: "review_lines", role: "AXTable", etype: "keystroke_burst", dur: [8, 20],
      hint: (c) => `Three-way match review ${c.invoice}: PO lines vs receipt, total ${c.amount}, vendor EIN ${c.ein}`,
      title: (c) => `NetSuite — Vendor Bill ${c.invoice} — Lines`,
    },
    {
      ...ns, action: "copy_total", role: "AXCell", etype: "copy", dur: [2, 5],
      hint: (c) => `Copy invoice total ${c.amount} for ${c.invoice}`,
      title: (c) => `NetSuite — Vendor Bill ${c.invoice}`,
    },
    {
      ...ns, action: "approve", role: "AXButton", etype: "click", dur: [3, 8],
      hint: (c) => `Approve vendor bill ${c.invoice} for ${c.vendor}, remit to IBAN ${c.iban}`,
      title: (c) => `NetSuite — Approve ${c.invoice}`,
    },
  ];
  const variant: RitualStep[] = [
    {
      ...xl, action: "fx_paste", role: "AXCell", etype: "paste", dur: [4, 9],
      hint: (c) => `Paste ${c.amount} into FX reconciliation grid row for ${c.invoice} multi-currency mismatch`,
      title: () => "Excel — FX-Recon-FY26.xlsx",
    },
    {
      ...xl, action: "fx_calculate", role: "AXCell", etype: "keystroke_burst", dur: [6, 14],
      hint: (c) => `Calculate FX variance for ${c.invoice} ${c.currency} exposure, rate adjustment for ${c.vendor}`,
      title: () => "Excel — FX-Recon-FY26.xlsx",
    },
    {
      ...xl, action: "fx_copyback", role: "AXCell", etype: "copy", dur: [2, 5],
      hint: (c) => `Copy adjusted settlement amount for ${c.invoice} back to ERP`,
      title: () => "Excel — FX-Recon-FY26.xlsx",
    },
  ];
  return {
    key: "ap-3way-invoice",
    name: "AP 3-Way Invoice Reconciliation",
    apps: ["NetSuite", "Excel", "Outlook", "Slack"],
    steps: base,
    variantSteps: variant,
    variantInsertAfter: 3, // after copy_total
    variantRate: 0.28,
  };
}

function onboardingRitual(): RitualTemplate {
  const sf = { app: "Salesforce", bundle: "com.salesforce.lightning", domain: "lightning.force.com" };
  const ds = { app: "DocuSign", bundle: "com.docusign.web", domain: "app.docusign.com" };
  const portal = { app: "Vendor Portal", bundle: "com.acme.vendorportal", domain: "portal.acme-corp.example" };
  const base: RitualStep[] = [
    {
      ...sf, action: "onboarding_started", role: "AXButton", etype: "click", dur: [3, 8],
      hint: (c) => `Start vendor onboarding for ${c.vendor}, contact ${c.person} ${c.email}`,
      title: (c) => `Salesforce — New Vendor ${c.vendor}`,
    },
    {
      ...portal, action: "kyc_entry", role: "AXTextField", etype: "keystroke_burst", dur: [10, 22],
      hint: (c) => `Re-enter KYC bank details for ${c.vendor}: EIN ${c.ein}, IBAN ${c.iban} from PDF into portal form`,
      title: () => "Vendor Portal — KYC Compliance Form",
    },
    {
      ...portal, action: "sanctions_review", role: "AXTable", etype: "click", dur: [5, 12],
      hint: (c) => `Sanctions screening review for ${c.vendor} beneficial owners, ${c.person}`,
      title: () => "Vendor Portal — Sanctions Review",
    },
    {
      ...ds, action: "docusign_send", role: "AXButton", etype: "click", dur: [4, 9],
      hint: (c) => `Send MSA envelope to ${c.person} ${c.email} for ${c.vendor}`,
      title: () => "DocuSign — Prepare Envelope",
    },
    {
      ...sf, action: "complete", role: "AXButton", etype: "click", dur: [3, 7],
      hint: (c) => `Mark vendor ${c.vendor} onboarding complete, activate payment terms`,
      title: (c) => `Salesforce — Vendor ${c.vendor} Activated`,
    },
  ];
  return {
    key: "vendor-onboarding-kyc",
    name: "Vendor Onboarding & KYC Compliance",
    apps: ["Salesforce", "DocuSign", "Vendor Portal", "Compliance Tooling"],
    steps: base,
    variantSteps: [
      {
        ...portal, action: "bankdetail_verify", role: "AXTextField", etype: "keystroke_burst", dur: [6, 13],
        hint: (c) => `Manual bank detail verification call-back for ${c.vendor} IBAN ${c.iban}, penny-drop reference`,
        title: () => "Vendor Portal — Bank Verification",
      },
    ],
    variantInsertAfter: 1,
    variantRate: 0.34,
  };
}

function chargebackRitual(): RitualTemplate {
  const stripe = { app: "Stripe", bundle: "com.stripe.dashboard", domain: "dashboard.stripe.com" };
  const zendesk = { app: "Zendesk", bundle: "com.zendesk.support", domain: "acme.zendesk.com" };
  const jira = { app: "Jira", bundle: "com.atlassian.jira", domain: "acme.atlassian.net" };
  const base: RitualStep[] = [
    {
      ...stripe, action: "dispute_created", role: "AXRow", etype: "click", dur: [3, 8],
      hint: (c) => `Open chargeback dispute for payment of ${c.amount}, cardholder claim on order ${c.po}`,
      title: () => "Stripe — Disputes",
    },
    {
      ...zendesk, action: "evidence_gather", role: "AXTextArea", etype: "keystroke_burst", dur: [9, 18],
      hint: (c) => `Gather evidence: ticket thread with ${c.person} ${c.email} about order ${c.po} delivery`,
      title: (c) => `Zendesk — Ticket re order ${c.po}`,
    },
    {
      ...jira, action: "escalation_log", role: "AXTextArea", etype: "keystroke_burst", dur: [5, 11],
      hint: (c) => `Log escalation in fraud-triage board for ${c.po}, amount ${c.amount}`,
      title: () => "Jira — Fraud Triage Board",
    },
    {
      ...stripe, action: "submit", role: "AXButton", etype: "click", dur: [3, 7],
      hint: (c) => `Submit dispute evidence packet for order ${c.po} of ${c.amount} to card network`,
      title: () => "Stripe — Submit Evidence",
    },
  ];
  return {
    key: "chargeback-refund-triage",
    name: "Enterprise Chargeback & Refund Triage",
    apps: ["Stripe", "Zendesk", "Jira", "Slack"],
    steps: base,
    variantSteps: [
      {
        ...zendesk, action: "escalation_pingpong", role: "AXTextArea", etype: "keystroke_burst", dur: [6, 12],
        hint: (c) => `Escalation ping-pong: reassigned tier-2 for order ${c.po}, re-brief on evidence for ${c.amount}`,
        title: (c) => `Zendesk — Escalation re order ${c.po}`,
      },
    ],
    variantInsertAfter: 2,
    variantRate: 0.4,
  };
}

export const RITUAL_TEMPLATES = {
  "ap-3way-invoice": invoiceRitual(),
  "vendor-onboarding-kyc": onboardingRitual(),
  "chargeback-refund-triage": chargebackRitual(),
};

const VENDORS = ["Acme Industrial", "Mahalaxmi Traders", "Northwind Components", "Sagar Logistics", "Vishnu Precision", "Karnataka Fasteners", "Bluepeak Packaging", "Halcyon Chemicals"];
const PEOPLE = ["Mr. Deshpande", "Ms. Rivera", "Dr. Kowalski", "Mrs. Tanaka", "Mr. Okafor", "Ms. Lindqvist"];

function makeCtx(r: () => number, i: number): RitualCtx {
  const invoice = `INV-${1000 + i * 37 + Math.floor(r() * 3)}`;
  const po = `PO-${2000 + i * 53 + Math.floor(r() * 3)}`;
  const vendor = pick(r, VENDORS);
  const person = pick(r, PEOPLE);
  const amt = (800 + r() * 60000).toFixed(2);
  const sym = pick(r, ["$", "$", "€", "£"]);
  return {
    invoice,
    po,
    vendor,
    amount: `${sym}${Number(amt).toLocaleString("en-US", { minimumFractionDigits: 2 })}`,
    ein: `${String(Math.floor(r() * 90) + 10)}-${String(Math.floor(r() * 9000000) + 1000000)}`,
    iban: `DE${String(Math.floor(r() * 90) + 10)}500105175407330077${String(Math.floor(r() * 90) + 10)}`.slice(0, 22),
    email: `${person.replace(/^(Mr|Mrs|Ms|Dr)\.\s+/, "").toLowerCase()}@${vendor.toLowerCase().replace(/\s+/g, "")}.example.com`,
    person,
    currency: pick(r, ["USD", "EUR", "GBP"]),
  };
}

const INTERRUPTION_TOPICS = [
  { hint: "Slack ping from procurement about unrelated PO-9921 delivery delay", title: "Slack — #procurement" },
  { hint: "Reply in Slack thread: review the Q3 freight accrual variance when free", title: "Slack — #finance-ops" },
  { hint: "Read vendor dispute email thread about short-shipped crates", title: "Outlook — Inbox" },
  { hint: "Slack DM: standup moved to 11:30, ping from Anna about headcount sheet", title: "Slack — Direct Messages" },
  { hint: "Slack thread: expense policy question on client dinner receipts", title: "Slack — #finance-ops" },
  { hint: "Outlook: weekly treasury digest and FX outlook newsletter skim", title: "Outlook — Inbox" },
  { hint: "Slack ping: IT maintenance window Saturday, laptop cert rotation", title: "Slack — #it-help" },
  { hint: "Slack reply: approve the marketing swag budget line for the offsite", title: "Slack — #random" },
];

const TYPOS: [RegExp, string][] = [
  [/\binvoice\b/i, "invoce"],
  [/\bvendor\b/i, "vendr"],
  [/\breview\b/i, "reveiw"],
];

export interface GenControls {
  interleavingRate: number; // 0..0.6
  piiDensity: "low" | "medium" | "high";
  noiseLevel: "low" | "high";
  seed: number;
  instancesPerActor?: number;
  actors?: string[];
  templateKey?: keyof typeof RITUAL_TEMPLATES;
  baseDate?: Date;
  gapEvery?: number; // approx probability of mid-instance inactivity gap
}

export function generateDataset(template: RitualTemplate, controls: GenControls): GeneratedDataset {
  const r = rng(controls.seed);
  const actors = controls.actors ?? ["priya.nair", "marcus.chen"];
  const instances = controls.instancesPerActor ?? 5;
  const base = controls.baseDate ?? new Date("2026-11-24T09:00:00Z");
  const events: GenEvent[] = [];

  for (const actor of actors) {
    let clock = new Date(base.getTime() + r() * 3600_000);
    for (let inst = 0; inst < instances; inst++) {
      const ctx = makeCtx(r, inst + actors.indexOf(actor) * 13);
      const threadId = `${actor}-t${inst}`;
      const isVariant = r() < template.variantRate;
      const steps = [...template.steps];
      if (isVariant) {
        steps.splice(template.variantInsertAfter + 1, 0, ...template.variantSteps);
      }
      const piiLevel = controls.piiDensity === "high" ? 0.9 : controls.piiDensity === "medium" ? 0.5 : 0.2;

      for (let s = 0; s < steps.length; s++) {
        const step = steps[s];
        let hint = step.hint(ctx);
        const title = step.title(ctx);
        // noise/typos
        if (controls.noiseLevel === "high" && r() < 0.2) {
          for (const [re, rep] of TYPOS) hint = hint.replace(re, rep);
        }
        // strip some PII out of low-density streams
        if (r() > piiLevel) {
          hint = hint.replace(ctx.ein, "vendor tax id").replace(ctx.iban, "vendor bank account").replace(ctx.email, "vendor contact");
        }
        const eventCount = 1 + (r() < 0.35 ? 1 : 0); // sometimes 2 events per step
        for (let k = 0; k < eventCount; k++) {
          events.push({
            actor_id: actor,
            ts: new Date(clock.getTime()),
            app_name: step.app,
            app_bundle_id: step.bundle,
            ax_role: step.role,
            ax_path: `/window[0]/pane[${1 + Math.floor(r() * 4)}]/ctrl[${1 + Math.floor(r() * 9)}]`,
            url_domain: step.domain,
            window_title: title,
            event_type: k === 0 ? step.etype : pick(r, ["click", "keystroke_burst"]),
            ui_element_hint: k === 0 ? hint : `${hint} (contd.)`,
            idle_ms: Math.floor(r() * 4000),
            canonical_action: step.action,
            ground_truth_session_id: threadId,
            ground_truth_ritual_id: template.key,
            is_variant: isVariant && step.action.startsWith("fx_") || (isVariant && (step.action === "bankdetail_verify" || step.action === "escalation_pingpong")),
            anchor_key: ctx.invoice.startsWith("INV") ? ctx.invoice : ctx.po,
          });
          clock = new Date(clock.getTime() + (step.dur[0] + r() * (step.dur[1] - step.dur[0])) * 1000);
        }

        // interruption injection between steps
        if (s < steps.length - 1 && r() < controls.interleavingRate * 1.6) {
          const topic = pick(r, INTERRUPTION_TOPICS);
          const intr = {
            app: topic.title.startsWith("Outlook") ? "Outlook" : "Slack",
            bundle: topic.title.startsWith("Outlook") ? "com.microsoft.outlook" : "com.tinyspeck.slackmacgap",
            domain: topic.title.startsWith("Outlook") ? "outlook.office.com" : "app.slack.com",
            action: topic.title.startsWith("Outlook") ? "email_read" : "slack_interruption",
            hint: topic.hint,
            title: topic.title,
          };
          const intrThread = `${actor}-intr-${inst}-${s}`;
          const n = 1 + Math.floor(r() * 3);
          for (let q = 0; q < n; q++) {
            events.push({
              actor_id: actor,
              ts: new Date(clock.getTime()),
              app_name: intr.app,
              app_bundle_id: intr.bundle,
              ax_role: "AXTextArea",
              ax_path: "/window[0]/pane[1]/ctrl[2]",
              url_domain: intr.domain,
              window_title: intr.title,
              event_type: q === 0 ? "app_focus" : "keystroke_burst",
              ui_element_hint: intr.hint,
              idle_ms: Math.floor(r() * 3000),
              canonical_action: intr.action,
              ground_truth_session_id: intrThread,
              ground_truth_ritual_id: "interruption",
              is_variant: false,
              anchor_key: null,
            });
            clock = new Date(clock.getTime() + (3 + r() * 15) * 1000);
          }
        }
        // occasional mid-instance inactivity gap that exceeds naive gap default
        if (s < steps.length - 1 && r() < (controls.gapEvery ?? 0.22)) {
          clock = new Date(clock.getTime() + (200 + r() * 260) * 1000);
        }
      }
      // gap between instances
      clock = new Date(clock.getTime() + (60 + r() * 240) * 1000);
    }
  }
  events.sort((a, b) => a.ts.getTime() - b.ts.getTime());
  return {
    name: template.name,
    description: `${template.name}: ${template.apps.join(" + ")}, interleaving ${Math.round(controls.interleavingRate * 100)}%`,
    events,
    interleavingRate: controls.interleavingRate,
    piiDensity: controls.piiDensity,
    noiseLevel: controls.noiseLevel,
    seed: controls.seed,
  };
}

export interface ScrubbedEvent extends Omit<GenEvent, "window_title" | "ui_element_hint"> {
  window_title_redacted: string;
  ui_element_hint_redacted: string;
  pii_entities_stripped: PiiEntity[];
  entity_anchor_hash: string | null;
  embed_text: string;
}

// Scrub before persistence — mirrors the production collector contract.
export function scrubGenerated(events: GenEvent[]): ScrubbedEvent[] {
  return events.map((e) => {
    const t1 = scrubText(e.window_title);
    const t2 = scrubText(e.ui_element_hint);
    const entities = [...t1.entities, ...t2.entities];
    let anchor = entityAnchor(entities);
    if (!anchor && e.anchor_key) {
      // business-object anchor survives even when a step's text never restates the id
      anchor = hashFor(e.anchor_key.startsWith("INV") ? "INVOICE_ID" : "PO_ID", e.anchor_key);
    }
    return {
      ...e,
      window_title_redacted: t1.redacted,
      ui_element_hint_redacted: t2.redacted,
      pii_entities_stripped: entities,
      entity_anchor_hash: anchor,
      embed_text: `${t2.redacted} ${t1.redacted} ${e.canonical_action}`,
    };
  });
}
