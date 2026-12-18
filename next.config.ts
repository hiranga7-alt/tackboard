import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // boards created from imports and templates are sent to server actions
  experimental: { serverActions: { bodySizeLimit: "8mb" } },
  images: { remotePatterns: [{ hostname: "avatars.githubusercontent.com" }, { hostname: "lh3.googleusercontent.com" }] },
};

export default nextConfig;
