// Browser embedding worker: MiniLM q8 inference stays fully on-device.
// Tier-2 NER is lazy-loaded ONLY when the user toggles it on, keeping initial
// /agent load and the 12-second replay instant.
import { pipeline, type FeatureExtractionPipeline, type TokenClassificationPipeline } from "@huggingface/transformers";

let embedder: FeatureExtractionPipeline | null = null;
let ner: TokenClassificationPipeline | null = null;

interface WorkerRequest {
  id: number;
  kind: "embed" | "ner-init" | "ner";
  texts?: string[];
  text?: string;
}

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const { id, kind } = ev.data;
  try {
    if (kind === "embed") {
      if (!embedder) {
        embedder = (await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", {
          dtype: "q8",
        })) as unknown as FeatureExtractionPipeline;
      }
      const started = performance.now();
      const out = await embedder(ev.data.texts ?? [], { pooling: "mean", normalize: true });
      const width = out.dims[out.dims.length - 1];
      const rows: number[][] = [];
      for (let r = 0; r < out.dims[0]; r++) {
        rows.push(Array.from(out.data.slice(r * width, (r + 1) * width) as Float32Array));
      }
      (self as unknown as Worker).postMessage({ id, ok: true, vectors: rows, latencyMs: performance.now() - started });
    } else if (kind === "ner-init") {
      const started = performance.now();
      if (!ner) {
        ner = (await pipeline("token-classification", "Xenova/bert-base-NER", {
          dtype: "q8",
          progress_callback: (progress: unknown) => {
            (self as unknown as Worker).postMessage({ id, type: "progress", progress });
          },
        })) as unknown as TokenClassificationPipeline;
      }
      (self as unknown as Worker).postMessage({ id, ok: true, latencyMs: performance.now() - started });
    } else if (kind === "ner") {
      if (!ner) throw new Error("ner not initialized");
      const started = performance.now();
      const out = (await ner(ev.data.text ?? "")) as { entity: string; word: string; score: number }[];
      (self as unknown as Worker).postMessage({
        id,
        ok: true,
        entities: out.filter((e) => e.score > 0.7).map((e) => ({ type: e.entity, word: e.word, score: e.score })),
        latencyMs: performance.now() - started,
      });
    }
  } catch (e) {
    (self as unknown as Worker).postMessage({ id, ok: false, error: String(e) });
  }
};

export {};
