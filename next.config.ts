import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep the operator pages and API out of search results.
  async headers() {
    return ["/admin", "/admin/:path*", "/api/:path*"].map((source) => ({
      source,
      headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }]
    }));
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "2mb"
    }
  }
};

export default nextConfig;
