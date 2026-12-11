import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Prisma client and pg driver should run as plain Node modules.
  serverExternalPackages: ["pg", "@prisma/adapter-pg"],
};

export default nextConfig;
