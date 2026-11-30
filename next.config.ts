import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@huggingface/transformers", "onnxruntime-node", "sharp"],
  outputFileTracingIncludes: {
    "/**/*": ["./node_modules/onnxruntime-node/bin/**/*", "./node_modules/@huggingface/transformers/**/*"],
  },
  eslint: { ignoreDuringBuilds: false },
};

export default nextConfig;
