import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ['sharp', 'potrace'],
  experimental: {
    // Keep local development memory use down by loading route modules on demand.
    preloadEntriesOnStart: false,
    webpackMemoryOptimizations: true,
  },
  // Turbopack (default in Next.js 16) config — signals intentional Turbopack usage
  // and handles Node.js built-in module exclusions for browser bundles.
  // opentype.js is aliased to its CJS build to avoid ESM default-export issues with Turbopack.
  turbopack: {
    resolveAlias: {
      'opentype.js': 'opentype.js/dist/opentype.js',
    },
  },
  // Webpack fallbacks for when Next.js is run with --webpack flag
  webpack: (config, { isServer }) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      'opentype.js': 'opentype.js/dist/opentype.js',
    };
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
        crypto: false,
      };
    }
    return config;
  },
};

export default nextConfig;
