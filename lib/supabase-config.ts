export function legacySupabaseRole(key: string): unknown {
  const parts = key.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    return payload?.role;
  } catch {
    return null;
  }
}

export function isPublicSupabaseKey(key: string) {
  return key.startsWith("sb_publishable_") || legacySupabaseRole(key) === "anon";
}

export function publicSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key || !isPublicSupabaseKey(key)) {
    throw new Error("Supabase public configuration is unavailable.");
  }

  return { url, key };
}
