// Embedding-space management. One canonical space:
//   Xenova/all-MiniLM-L6-v2, q8 quantized, 384 dimensions, L2-normalized.
// Fallback: deterministic character n-gram projection into the same 384-dim
// geometry, honestly tagged "deterministic-ngram-v1" so vector search never
// silently compares across spaces.

export const MINILM_MODEL = "Xenova/all-MiniLM-L6-v2";
export const MINILM_TAG = "Xenova/all-MiniLM-L6-v2:q8";
export const NGRAM_TAG = "deterministic-ngram-v1";
export const EMBEDDING_DIMS = 384;

export function l2normalize(v: number[] | Float32Array): number[] {
  let norm = 0;
  for (let i = 0; i < v.length; i++) norm += v[i] * v[i];
  norm = Math.sqrt(norm) || 1;
  const out = new Array<number>(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] / norm;
  return out;
}

// -- deterministic n-gram fallback -------------------------------------------
// Signed hashing projection of character 3/4/5-grams. Texts sharing vocabulary
// land close together; unrelated texts are near-orthogonal.

function fnv1a(str: string, seed: number): number {
  let h = (0xcbf29ce484222325 ^ seed) >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x100000001b3) >>> 0;
  }
  return h >>> 0;
}

export function ngramEmbed(text: string): number[] {
  const v = new Array<number>(EMBEDDING_DIMS).fill(0);
  const clean = ` ${text.toLowerCase().replace(/\s+/g, " ")} `;
  for (const n of [3, 4, 5]) {
    for (let i = 0; i + n <= clean.length; i++) {
      const gram = clean.slice(i, i + n);
      const h = fnv1a(gram, n * 7919);
      const dim = h % EMBEDDING_DIMS;
      const sign = h % 2 === 0 ? 1 : -1;
      v[dim] += sign * (n === 4 ? 1.4 : 1);
    }
  }
  return l2normalize(v);
}

// -- MiniLM lifecycle ---------------------------------------------------------
// Lazy singleton; caller picks transformers.js for Node or browser worker.
// The heavy dependency is imported dynamically so the deterministic path
// never pays for it.

type FeatureExtractor = (texts: string[], opts?: object) => Promise<{ data: Float32Array; dims: number[] }>;
let cachedPipe: FeatureExtractor | null = null;
let pipeFailed = false;

export async function minilmEmbed(texts: string[]): Promise<number[][]> {
  if (!cachedPipe) {
    if (pipeFailed) throw new Error("minilm unavailable");
    try {
      const mod = await import("@huggingface/transformers");
      try {
        (mod as unknown as { env: { cacheDir: string } }).env.cacheDir = "/tmp/hf-cache";
      } catch { /* cache dir best-effort */ }
      const pipelineFn = mod.pipeline as unknown as (
        task: string,
        model: string,
        opts: object
      ) => Promise<FeatureExtractor>;
      cachedPipe = await pipelineFn("feature-extraction", MINILM_MODEL, {
        dtype: "q8",
        pooling: "mean",
        normalize: true,
      });
    } catch (e) {
      pipeFailed = true;
      throw e;
    }
  }
  const out = await cachedPipe(texts, { pooling: "mean", normalize: true });
  const dims = out.dims;
  const width = dims[dims.length - 1];
  const rows: number[][] = [];
  for (let r = 0; r < dims[0]; r++) {
    rows.push(l2normalize(Array.from(out.data.slice(r * width, (r + 1) * width))));
  }
  return rows;
}

export interface EmbedResult {
  vectors: number[][];
  model: string;
  fallback: boolean;
}

// Canonical embed entry: try MiniLM q8, degrade honestly to deterministic
// n-gram with tagged provenance.
export async function embedTexts(texts: string[], opts?: { forceNgram?: boolean }): Promise<EmbedResult> {
  if (!opts?.forceNgram) {
    try {
      const vectors = await minilmEmbed(texts);
      return { vectors, model: MINILM_TAG, fallback: false };
    } catch (err) {
      console.error('minilm_embed_failed', String(err).slice(0, 300));
      // fall through to deterministic
    }
  }
  return { vectors: texts.map(ngramEmbed), model: NGRAM_TAG, fallback: true };
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const d = Math.sqrt(na) * Math.sqrt(nb);
  return d === 0 ? 0 : dot / d;
}

export function centroidOf(vectors: number[][]): number[] {
  if (vectors.length === 0) return [];
  const out = new Array<number>(vectors[0].length).fill(0);
  for (const v of vectors) for (let i = 0; i < v.length; i++) out[i] += v[i];
  for (let i = 0; i < out.length; i++) out[i] /= vectors.length;
  return l2normalize(out);
}
