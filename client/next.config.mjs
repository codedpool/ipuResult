/** @type {import('next').NextConfig} */

// Everything under /api/* is served by the FastAPI backend (server/). The
// rewrite keeps browser requests same-origin, so the admin session cookie
// flows without any CORS or third-party-cookie complications.
const API_URL = process.env.API_URL ?? 'http://localhost:8000';

const nextConfig = {
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${API_URL}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
