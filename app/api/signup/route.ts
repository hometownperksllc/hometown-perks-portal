import { createClient } from "@supabase/supabase-js";
import { isNewPassword, normalizeAccountEmail } from "@/lib/account-input";
import { billingOrigin, launchReady, settings } from "@/lib/billing/server";
import { publicSupabaseConfig } from "@/lib/supabase-config";

const closed = { error: "Paid enrollment is not open yet." };
const invalidAccount = { error: "Enter a valid email and a password of at least 12 characters." };
const confirmation = { success: true, message: "Check your email to confirm your account, then sign in." };

export async function POST(request: Request) {
  if (process.env.PAID_ENROLLMENT_ENABLED !== "true") return Response.json(closed, { status: 403 });

  try {
    if (!launchReady(await settings())) return Response.json(closed, { status: 403 });

    const mediaType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (mediaType !== "application/json") {
      return Response.json({ error: "Send your account details as JSON." }, { status: 415 });
    }
    const body = await request.json().catch(() => null);
    const email = normalizeAccountEmail(body?.email);
    const password = body?.password;
    if (!email || !isNewPassword(password)) return Response.json(invalidAccount, { status: 400 });

    const { url, key } = publicSupabaseConfig();
    const auth = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }).auth;
    const { error } = await auth.signUp({
      email,
      password,
      options: { emailRedirectTo: billingOrigin() + "/enroll" },
    });
    if (!error || error.code === "user_already_exists" || error.code === "email_exists") {
      return Response.json(confirmation);
    }
    if (error.status === 429) {
      return Response.json({ error: "Too many attempts. Wait a moment before trying again." }, { status: 429 });
    }
    if (!error.status || error.status >= 500) throw error;
    return Response.json({ error: "Account signup could not be completed. Try signing in or resetting your password." }, { status: 400 });
  } catch {
    return Response.json({ error: "Enrollment is not available." }, { status: 503 });
  }
}
