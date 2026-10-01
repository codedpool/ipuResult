/** @type {import('next').NextConfig} */

// Everything under /api/* is served by the FastAPI backend.
// The rewrite keeps browser requests same-origin so the admin session
// cookie flows without CORS or third-party-cookie complications.
const API_URL = process.env.API_URL ?? "http://localhost:8000";

const nextConfig = {
  experimental: {
    // Allow result PDFs up to 100 MB through the Next.js proxy.
    middlewareClientMaxBodySize: "100mb",
  },

  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${API_URL}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
