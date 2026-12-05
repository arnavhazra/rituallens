import type { NextConfig } from "next";

const v0DeploymentUrl = "https://rituallens-kqu6ea2wj-arnav-hazras-projects.vercel.app";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const nextConfig: NextConfig = {
  serverExternalPackages: ["@huggingface/transformers", "onnxruntime-node", "sharp"],
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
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
