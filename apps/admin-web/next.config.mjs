/** @type {import("next").NextConfig} */
const nextConfig = {
  agentRules: false,
  poweredByHeader: false,
  experimental: { agentUpgrade: false },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
    ];
  },
};

export default nextConfig;
