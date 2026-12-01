// Server-only OpenRouter client: canonical cache keys, Neon llm_cache, strict
// Zod validation, markdown-fence stripping, one bounded repair retry, model
// fallback chain, deterministic fallback with honest provenance.
import { z } from "zod";
import { makeRunner } from "./db";
import { sha256hex } from "@/engine/sha256";

export const VISION_CHAIN = [
  "nvidia/nemotron-3.5-super-vl:free",
  "google/gemma-4-26b-a4b-it:free",
];
export const TEXT_CHAIN = [
  "baidu/ernie-5.5-flash-preview:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "recursive/flint-v1.0:free",
  "google/gemma-4-26b-a4b-it:free",
];

export type Provenance =
  | { kind: "live"; model: string }
  | { kind: "cache"; model: string }
  | { kind: "fallback"; model: "deterministic" };

export function provenanceLabel(p: Provenance): string {
  if (p.kind === "live")
    return p.model === "openrouter/free" ? "Live OpenRouter (router-selected free model)" : `Live OpenRouter (${p.model})`;
  if (p.kind === "cache") return "Neon Cache Hit";
  return "Deterministic Local Fallback";
}

interface ChatMessage {
  role: "system" | "user";
  content: string | { type: string; text?: string; image_url?: { url: string } }[];
}

async function callOpenRouter(
  model: string,
  messages: ChatMessage[],
  apiKey: string,
  timeoutMs = 12_000
): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await Promise.race([
      fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
          "http-referer": "https://rituallens.vercel.app",
          "x-title": "RitualLens",
        },
        body: JSON.stringify({ model, messages, temperature: 0.2, max_tokens: 6144 }),
        signal: ctrl.signal,
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("attempt timeout")), timeoutMs)),
    ]);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`openrouter ${res.status}`);
  const json = await res.json();
  const text = json?.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) throw new Error("empty completion");
  return text;
}

function stripFences(text: string): string {
  return text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();
}

export interface StructuredCallOptions<T> {
  task: string;
  promptVersion: string;
  messages: ChatMessage[];
  schema: z.ZodType<T>;
  chain?: string[];
  byokKey?: string | null;
  cacheBypass?: boolean;
  repair?: (raw: string) => string;
  fallback: () => T;
  normalize?: (data: T) => T;
  vision?: boolean;
  perModelTimeoutMs?: number;
  maxModels?: number;
  maxTotalMs?: number;
}

export interface StructuredCallResult<T> {
  data: T;
  provenance: Provenance;
  latencyMs: number;
}

export function llmCacheKey(input: { task: string; promptVersion: string; messages: unknown; chain: string[] }): string {
  return sha256hex(JSON.stringify({ task: input.task, v: input.promptVersion, m: input.messages, chain: input.chain }));
}

export async function structuredLlmCall<T>(opts: StructuredCallOptions<T>): Promise<StructuredCallResult<T>> {
  const started = performance.now();
  const chain = opts.chain ?? TEXT_CHAIN;
  const cacheKey = llmCacheKey({ task: opts.task, promptVersion: opts.promptVersion, messages: opts.messages, chain });
  const runner = makeRunner();

  if (!opts.cacheBypass) {
    try {
      const hit = await runner.query<{ response: unknown; model: string }>(
        `select response, model from llm_cache where cache_key = $1`,
        [cacheKey]
      );
      if (hit.length > 0) {
        const parsed = opts.schema.safeParse(hit[0].response);
        if (parsed.success) {
          return {
            data: opts.normalize ? opts.normalize(parsed.data) : parsed.data,
            provenance: { kind: "cache", model: hit[0].model },
            latencyMs: performance.now() - started,
          };
        }
      }
    } catch {
      // cache read failure must never block generation
    }
  }

  const apiKey = opts.byokKey || process.env.OPENROUTER_API_KEY;
  const perModelTimeoutMs = opts.perModelTimeoutMs ?? 12_000;
  const maxModels = opts.maxModels ?? chain.length;
  const deadline = started + (opts.maxTotalMs ?? 30_000); // stay well inside the 60s function budget
  if (apiKey) {
    for (const model of chain.slice(0, maxModels)) {
      if (performance.now() > deadline) break;
      // nemotron-3.5-lightning is text-only — never used for image input
      if (opts.vision && model.includes("lightning")) continue;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (performance.now() > deadline) break;
        try {
          const remainingMs = Math.max(750, deadline - performance.now());
          const raw = await callOpenRouter(model, opts.messages, apiKey, Math.min(perModelTimeoutMs, remainingMs));
          const cleaned = stripFences(opts.repair ? opts.repair(raw) : raw);
          const parsed = opts.schema.safeParse(JSON.parse(cleaned));
          if (!parsed.success) {
            if (attempt === 0) continue; // one bounded repair retry
            break;
          }
          const normalized = opts.normalize ? opts.normalize(parsed.data) : parsed.data;
          try {
            await runner.query(
              `insert into llm_cache (cache_key, model, response) values ($1,$2,$3) on conflict (cache_key) do nothing`,
              [cacheKey, model, JSON.stringify(normalized)]
            );
          } catch {
            // cache write failure is non-fatal
          }
          return {
            data: normalized,
            provenance: { kind: "live", model },
            latencyMs: performance.now() - started,
          };
        } catch {
          break; // next model in chain
        }
      }
    }
  }

  const fallbackData = opts.normalize ? opts.normalize(opts.fallback()) : opts.fallback();
  if (!opts.cacheBypass) {
    try {
      await runner.query(
        `insert into llm_cache (cache_key, model, response) values ($1,$2,$3) on conflict (cache_key) do nothing`,
        [cacheKey, "deterministic-local", JSON.stringify(fallbackData)]
      );
    } catch {
      // cache write failure is non-fatal
    }
  }

  return {
    data: fallbackData,
    provenance: { kind: "fallback", model: "deterministic" },
    latencyMs: performance.now() - started,
  };
}
