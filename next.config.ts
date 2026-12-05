import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    const headers = [{ key: "Cache-Control", value: "public, max-age=3600" }];
    return [
      { source: "/:path*", headers: [{ key: "Referrer-Policy", value: "strict-origin" }] },
      { source: "/escudos-mini/:file", headers },
      { source: "/trofeo/:file*", headers },
    ];
  },
  images: {
    formats: ["image/avif", "image/webp"],
  },
};

export default nextConfig;
