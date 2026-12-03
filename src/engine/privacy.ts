// Tier 1 deterministic privacy scrubber + leakage auditor.
// Always-on, sub-millisecond to few-milliseconds per event.
import { sha256hex } from "./sha256";

const SALT =
  (typeof process !== "undefined" ? process.env?.PII_SALT : undefined) ?? "rituallens-demo-salt-v1";

export interface StrippedEntity {
  type: string;
  token: string;
  hash: string;
  bucket?: string;
}

function hashValue(type: string, value: string): string {
  return sha256hex(`${SALT}:${type}:${value}`).slice(0, 24);
}

function luhnValid(digits: string): boolean {
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return digits.length >= 13 && sum % 10 === 0;
}

function ibanValid(iban: string): boolean {
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const code = /[A-Z]/.test(ch) ? (ch.charCodeAt(0) - 55).toString() : ch;
    for (const c of code) remainder = (remainder * 10 + (c.charCodeAt(0) - 48)) % 97;
  }
  return remainder === 1;
}

export function amountBucket(amount: number): string {
  if (amount < 1_000) return "<AMOUNT_BUCKET_UNDER_1K>";
  if (amount < 10_000) return "<AMOUNT_BUCKET_1K_10K>";
  if (amount < 50_000) return "<AMOUNT_BUCKET_10K_50K>";
  if (amount < 250_000) return "<AMOUNT_BUCKET_50K_250K>";
  return "<AMOUNT_BUCKET_OVER_250K>";
}

interface PatternDef {
  type: string;
  re: RegExp;
  validate?: (m: string) => boolean;
  tokenFor?: (m: string) => string;
}

const PATTERNS: PatternDef[] = [
  { type: "EMAIL", re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { type: "SSN", re: /\b\d{3}-\d{2}-\d{4}\b/g },
  { type: "EIN", re: /\b\d{2}-\d{7}\b/g },
  {
    type: "IBAN",
    re: /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g,
    validate: (m) => ibanValid(m),
  },
  {
    type: "PAYMENT_CARD",
    re: /\b(?:\d[ -]?){13,19}\b/g,
    validate: (m) => luhnValid(m.replace(/[ -]/g, "")),
  },
  { type: "PHONE", re: /\b(?:\+1[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b/g },
  { type: "IP_ADDRESS", re: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g },
  { type: "INVOICE_ID", re: /\bINV-\d{4,8}\b/gi, tokenFor: (m) => m.toUpperCase() },
  { type: "PO_ID", re: /\bPO-\d{4,8}\b/gi, tokenFor: (m) => m.toUpperCase() },
  {
    type: "CURRENCY_AMOUNT",
    re: /(?:[$€£])\s?\d[\d,]*(?:\.\d{2})?\b/g,
    tokenFor: (m) => {
      const n = parseFloat(m.replace(/[^\d.]/g, ""));
      return amountBucket(Number.isFinite(n) ? n : 0);
    },
  },
  {
    type: "PERSON_NAME",
    re: /\b(?:Mr|Mrs|Ms|Dr)\.\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\b/g,
  },
];

export interface ScrubResult {
  redacted: string;
  entities: StrippedEntity[];
  latencyMs: number;
}

export function scrubText(input: string): ScrubResult {
  const started = performance.now();
  let redacted = input;
  const entities: StrippedEntity[] = [];
  for (const p of PATTERNS) {
    redacted = redacted.replace(p.re, (match) => {
      if (p.validate && !p.validate(match)) return match;
      const canonical = p.tokenFor ? p.tokenFor(match) : match;
      const isBucket = canonical.startsWith("<AMOUNT_BUCKET");
      const token = isBucket ? canonical : `<${p.type}_${hashValue(p.type, canonical).slice(0, 8)}>`;
      entities.push({
        type: p.type,
        token,
        hash: hashValue(p.type, canonical),
        ...(p.type === "CURRENCY_AMOUNT" ? { bucket: canonical } : {}),
      });
      return token;
    });
  }
  return { redacted, entities, latencyMs: performance.now() - started };
}

// Deterministic business-object anchor: salted hash joins the same redacted
// invoice/PO across applications without exposing the original identifier.
export function entityAnchor(entities: StrippedEntity[]): string | null {
  const biz = entities.find((e) => e.type === "INVOICE_ID" || e.type === "PO_ID");
  return biz ? biz.hash : null;
}

const AUDIT_PATTERNS: { field: string; re: RegExp; validate?: (m: string) => boolean }[] = [
  { field: "email", re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/ },
  { field: "ssn", re: /\b\d{3}-\d{2}-\d{4}\b/ },
  { field: "ein", re: /\b\d{2}-\d{7}\b/ },
  { field: "iban", re: /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/, validate: ibanValid },
  { field: "payment_card", re: /\b(?:\d[ -]?){13,19}\b/, validate: (m) => luhnValid(m.replace(/[ -]/g, "")) },
  { field: "phone", re: /\b(?:\+1[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b/ },
];

// Leakage auditor: scans text that must already be redacted. Returns the list
// of violated field names; empty means clean. Any hit rejects the batch 422.
export function auditResidualPii(text: string): string[] {
  if (!text) return [];
  const hits: string[] = [];
  for (const a of AUDIT_PATTERNS) {
    const m = text.match(a.re);
    if (m && (!a.validate || a.validate(m[0]))) hits.push(a.field);
  }
  return hits;
}

export function hashFor(type: string, value: string): string {
  return hashValue(type, value);
}
