// CI helper: downloads the MiniLM q8 model into the transformers.js cache with
// visible progress, so a network stall is diagnosable instead of a silent hang.
import { embedTexts } from "../src/engine/embeddings";

const t0 = Date.now();
console.log(`[prime] loading embedding model...`);
const r = await embedTexts(["prime cache"]);
console.log(`[prime] model ready in ${((Date.now() - t0) / 1000).toFixed(1)}s — ${r.model}`);
if (r.fallback) {
  console.error("[prime] FAIL: fell back to ngram — MiniLM unavailable in this environment");
  process.exit(1);
}

process.exit(0);
