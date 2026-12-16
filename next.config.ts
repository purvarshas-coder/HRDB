import type { NextConfig } from "next";

// Every screen in this app is per-user and backed by Supabase row level
// security, so pages render dynamically on each request. Cache Components is
// left off for now; it can be adopted later for shared, cacheable data.
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
