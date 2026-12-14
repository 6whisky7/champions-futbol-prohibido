import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages:["@napi-rs/canvas"],
  async headers() {
    const headers = [{ key: "Cache-Control", value: "public, max-age=3600" }];
    return [
      { source: "/:path*", headers: [{ key: "Referrer-Policy", value: "strict-origin" }] },
      { source: "/contactos/confirmar", headers: [
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Cache-Control", value: "private, no-store" },
      ] },
      { source: "/avatares/v1/:file", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      { source: "/escudos-mini/:file", headers },
      { source: "/trofeo/:file*", headers },
    ];
  },
  images: {
    formats: ["image/avif", "image/webp"],
  },
};

export default nextConfig;
