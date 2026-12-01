const developmentProjectHost = "xmugwsvdzdjywpejoprh.supabase.co";
const productionPublicSite = "https://www.hometownperksusa.com";

export function validOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && url.origin === value
      ? url.origin : null;
  } catch {
    return null;
  }
}

export function isDevelopmentPortal(
  supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL,
  mode = process.env.NEXT_PUBLIC_PORTAL_ENV,
  nodeEnv = process.env.NODE_ENV,
) {
  return mode === "development" || nodeEnv === "development" ||
    validOrigin(supabaseUrl?.replace(/\/$/, "")) === `https://${developmentProjectHost}`;
}

export function isProductionPublicOrigin(origin: string) {
  const hostname = new URL(origin).hostname;
  return hostname === "hometownperksusa.com" || hostname.endsWith(".hometownperksusa.com");
}

export function publicWebsite(path = "/") {
  const development = isDevelopmentPortal();
  const configured = validOrigin(process.env.NEXT_PUBLIC_WEBSITE_ORIGIN);
  const base = development
    ? configured && !isProductionPublicOrigin(configured) ? configured : "http://localhost:3001"
    : configured ?? productionPublicSite;
  return new URL(path, base).href;
}

export function allowedInquiryOrigins(development: boolean, configured: string | undefined) {
  if (!development) return new Set([productionPublicSite, "https://hometownperksusa.com"]);
  const origin = validOrigin(configured);
  return new Set(origin && !isProductionPublicOrigin(origin) ? [origin] : ["http://localhost:3001"]);
}
