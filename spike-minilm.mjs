import { pipeline } from "@huggingface/transformers";
const t0 = Date.now();
const pipe = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", { dtype: "q8" });
console.log("load ms", Date.now() - t0);
const out = await pipe(["hello world invoice approval", "vendor bill reconciliation"], { pooling: "mean", normalize: true });
console.log("dims", out.dims, "infer ms", Date.now() - t0);
