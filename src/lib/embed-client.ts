"use client";

// Client-side handle to the embedding worker, with honest fallback to
// deterministic n-gram embeddings when WASM/WebGPU initialization fails.
import { ngramEmbed } from "@/engine/embeddings";

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void; onProgress?: (p: unknown) => void }>();

function getWorker(): Worker | null {
  if (typeof window === "undefined") return null;
  if (!worker) {
    try {
      worker = new Worker(new URL("../workers/embedder.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (ev) => {
        const { id, ok, ...rest } = ev.data;
        const p = pending.get(id);
        if (!p) return;
        if (rest.type === "progress") {
          p.onProgress?.(rest.progress);
          return;
        }
        pending.delete(id);
        if (ok) p.resolve(rest);
        else p.reject(new Error(rest.error ?? "worker error"));
      };
    } catch {
      return null;
    }
  }
  return worker;
}

function call<T>(kind: string, payload: object, timeoutMs = 60_000, onProgress?: (p: unknown) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const w = getWorker();
    if (!w) return reject(new Error("worker unavailable"));
    const id = ++seq;
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, onProgress });
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error("worker timeout"));
    }, timeoutMs);
    const origResolve = pending.get(id)!.resolve;
    pending.set(id, {
      resolve: (v) => { clearTimeout(timer); origResolve(v); },
      reject: (e) => { clearTimeout(timer); reject(e); },
      onProgress,
    });
    w.postMessage({ id, kind, ...payload });
  });
}

export interface EmbedClientResult {
  vectors: number[][];
  model: string;
  latencyMs: number;
  fallback: boolean;
}

export async function embedClientSide(texts: string[]): Promise<EmbedClientResult> {
  try {
    const res = await call<{ vectors: number[][]; latencyMs: number }>("embed", { texts });
    return { vectors: res.vectors, model: "Xenova/all-MiniLM-L6-v2:q8", latencyMs: res.latencyMs, fallback: false };
  } catch {
    return { vectors: texts.map(ngramEmbed), model: "deterministic-ngram-v1", latencyMs: 0, fallback: true };
  }
}

export interface NerEntity {
  type: string;
  word: string;
  score: number;
}

export async function nerInit(onProgress?: (p: unknown) => void): Promise<{ ok: boolean; latencyMs: number }> {
  try {
    const res = await call<{ latencyMs: number }>("ner-init", {}, 180_000, onProgress);
    return { ok: true, latencyMs: res.latencyMs };
  } catch {
    return { ok: false, latencyMs: 0 };
  }
}

export async function nerScan(text: string): Promise<{ entities: NerEntity[]; latencyMs: number }> {
  try {
    return await call<{ entities: NerEntity[]; latencyMs: number }>("ner", { text });
  } catch {
    return { entities: [], latencyMs: 0 };
  }
}
