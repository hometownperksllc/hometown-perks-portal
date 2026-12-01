import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { publicSupabaseConfig } from "./supabase-config";

type RecoveryAttempt =
  | { status: "ready"; client: SupabaseClient }
  | { status: "invalid" | "unavailable" };

export async function openRecoverySession(fragment: string): Promise<RecoveryAttempt> {
  const params = new URLSearchParams(fragment.replace(/^#/, ""));
  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");
  if (params.get("type") !== "recovery" || params.has("error") || params.has("error_code") || !accessToken || !refreshToken) {
    return { status: "invalid" };
  }

  try {
    const { url, key } = publicSupabaseConfig();
    // The emailed link gets its own in-memory session so it cannot replace a portal sign-in.
    const client = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: "hometown-password-recovery",
      },
    });
    const { data, error } = await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
    if (error && (!error.status || error.status === 429 || error.status >= 500)) return { status: "unavailable" };
    if (error || !data.session || !data.user?.email_confirmed_at || data.user.is_anonymous) {
      return { status: "invalid" };
    }
    return { status: "ready", client };
  } catch {
    return { status: "unavailable" };
  }
}
