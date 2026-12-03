import type { NextConfig } from "next";
import { isPublicSupabaseKey } from "./lib/supabase-config";

// Next.js embeds these variables in the client build, even when a fallback is unused.
for (const name of ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]) {
  const value = process.env[name];
  if (value && !isPublicSupabaseKey(value)) {
    throw new Error(`${name} must contain a Supabase publishable or legacy anon key.`);
  }
}

const devProject = "https://xmugwsvdzdjywpejoprh.supabase.co";
const portalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
const localPortal = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\/?$/.test(process.env.PORTAL_ORIGIN ?? "");
const developmentStartup = localPortal || process.env.NODE_ENV === "development" ||
  process.env.NEXT_PUBLIC_PORTAL_ENV === "development" || process.env.VERCEL_GIT_COMMIT_REF === "portal-development";
if (developmentStartup && portalUrl && portalUrl !== devProject) {
  throw new Error("Development requires the Hometown Perks development Supabase project.");
}

if (process.env.PORTAL_AD_ATTRIBUTION === "true" &&
    (portalUrl !== devProject || process.env.VERCEL_ENV === "production")) {
  throw new Error("Advertisement attribution is enabled only for Hometown Perks development.");
}

if (portalUrl === devProject && (process.env.SQUARE_ENVIRONMENT === "production" ||
    process.env.PAID_ENROLLMENT_ENABLED === "true" || process.env.RECURRING_BILLING_ENABLED === "true")) {
  throw new Error("Development requires Square Sandbox and closed paid enrollment and recurring billing.");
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
