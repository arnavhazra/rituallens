import type { NextConfig } from "next";
import path from "node:path";
import { fileURLToPath } from "node:url";

const workspaceRoot = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  outputFileTracingRoot: workspaceRoot,
  serverExternalPackages: ["@huggingface/transformers", "onnxruntime-node", "sharp"],
  eslint: { ignoreDuringBuilds: false },
};

export default nextConfig;
