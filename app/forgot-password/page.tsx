"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AuthCard, AuthFeedback, authButton, authInput, authLink } from "@/app/_auth/auth-card";
import { getSupabase } from "@/lib/supabase";

const confirmation = "If this email has an account, you’ll receive a password setup link. Check your inbox and spam folder.";
const unavailable = "The email service is temporarily unavailable. Wait a moment and try again.";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error: boolean } | null>(null);

  async function sendRecovery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setFeedback(null);

    try {
      const { error } = await getSupabase().auth.resetPasswordForEmail(email.trim(), {
        redirectTo: new URL("/reset-password", window.location.origin).href,
      });
      const failed = Boolean(error && error.code !== "user_not_found" && error.code !== "over_email_send_rate_limit");
      setFeedback({ message: failed ? unavailable : confirmation, error: failed });
    } catch {
      setFeedback({ message: unavailable, error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Set up or reset your password" description="Enter the email address linked to your Hometown Perks account.">
      <form onSubmit={sendRecovery} className="space-y-4">
        <label htmlFor="recovery-email" className="block text-sm font-medium">
          Email address
          <input id="recovery-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} className={authInput} />
        </label>
        <button type="submit" disabled={busy} className={authButton}>{busy ? "Sending…" : "Send password setup email"}</button>
        {feedback && <AuthFeedback error={feedback.error}>{feedback.message}</AuthFeedback>}
      </form>
      <p className="mt-6 text-sm"><Link href="/login" className={authLink}>Back to sign in</Link></p>
    </AuthCard>
  );
}
