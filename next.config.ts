import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {},
  // E2E 테스트 환경에서 webpack 캐시 직렬화 메모리 오류 방지 (Windows)
  // DISABLE_WEBPACK_CACHE=1 로 명시적으로 활성화
  webpack: (config, { dev }) => {
    if (dev && process.env.DISABLE_WEBPACK_CACHE === "1") {
      config.cache = false;
    }
    return config;
  },
  images: {
    remotePatterns: [
      {
        // Supabase Storage — product-images 버킷 공개 URL 허용 (FR-021)
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/public/product-images/**",
      },
      {
        // 로컬 Supabase Docker — E2E 테스트 환경 (http://127.0.0.1:54321)
        protocol: "http",
        hostname: "127.0.0.1",
        port: "54321",
        pathname: "/storage/v1/object/public/product-images/**",
      },
    ],
  },
};

export default nextConfig;
