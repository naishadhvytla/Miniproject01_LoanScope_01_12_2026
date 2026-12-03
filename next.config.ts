import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Loaded by Node at run time rather than bundled (pdf.js ships its own worker; pg has native fallbacks).
  serverExternalPackages: ["pdfjs-dist", "pg"],
  // Type errors and lint errors fail the build: we run both in CI too.
  typescript: { ignoreBuildErrors: false },
  eslint: { ignoreDuringBuilds: false },
};

export default nextConfig;
