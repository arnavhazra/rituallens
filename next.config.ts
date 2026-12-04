import type { NextConfig } from "next";

const v0DeploymentUrl = "https://rituallens-kqu6ea2wj-arnav-hazras-projects.vercel.app";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@huggingface/transformers", "onnxruntime-node", "sharp"],
  eslint: { ignoreDuringBuilds: false },
  async rewrites() {
    return [
      { source: "/v1", destination: "/rituals" },
      { source: "/v1/:path*", destination: "/:path*" },
    ];
  },
  async redirects() {
    return [
      { source: "/v0", destination: `${v0DeploymentUrl}/rituals`, permanent: false },
      { source: "/v0/:path*", destination: `${v0DeploymentUrl}/:path*`, permanent: false },
    ];
  },
};

export default nextConfig;
