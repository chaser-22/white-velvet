import type { NextConfig } from "next";

// `npm run build:loopia` sets this. It produces plain files for Loopia's web
// hosting, which cannot run Node.js. Every other build (Vercel, dev) is a
// normal server build.
const forLoopia = process.env.BUILD_TARGET === "loopia";

// Loopia sends the same headers from loopia/public_html/.htaccess.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const serverConfig: NextConfig = {
  // route.node.ts files need a Node server, so only server builds include them.
  pageExtensions: ["tsx", "ts", "jsx", "js", "node.ts"],
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 86400,
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

const loopiaConfig: NextConfig = {
  output: "export",
  distDir: "dist-loopia",
  pageExtensions: ["tsx", "ts", "jsx", "js"],
  images: { unoptimized: true },
};

export default forLoopia ? loopiaConfig : serverConfig;
