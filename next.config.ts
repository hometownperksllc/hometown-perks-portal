import type { NextConfig } from "next";
import { isPublicSupabaseKey } from "./lib/supabase-config";

// Next.js embeds these variables in the client build, even when a fallback is unused.
for (const name of ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]) {
  const value = process.env[name];
  if (value && !isPublicSupabaseKey(value)) {
    throw new Error(`${name} must contain a Supabase publishable or legacy anon key.`);
  }
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'" },
      ],
    }];
  },
};

export default nextConfig;
