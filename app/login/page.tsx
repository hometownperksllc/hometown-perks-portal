"use client";

import { publicWebsite } from "@/lib/portal-environment";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AuthCard, AuthFeedback, authButton, authInput, authLink } from "@/app/_auth/auth-card";
import { getSupabase } from "@/lib/supabase";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");

    try {
      const { error } = await getSupabase().auth.signInWithPassword({ email: email.trim(), password });
      if (error?.code === "email_not_confirmed") {
        setMessage("Confirm your email before signing in. Check your inbox and spam folder.");
      } else if (error?.code === "invalid_credentials") {
        setMessage("The email or password is incorrect.");
      } else if (error?.status === 429) {
        setMessage("Too many sign-in attempts. Wait a moment and try again.");
      } else if (error) {
        setMessage("Sign-in is temporarily unavailable. Please try again.");
      } else {
        window.location.replace("/dashboard");
        return;
      }
    } catch {
      setMessage("Sign-in is temporarily unavailable. Please try again.");
    }
    setBusy(false);
  }

  return (
    <AuthCard title="Sign in" description="Access your Hometown Perks portal.">
      <form onSubmit={signIn} className="space-y-4">
        <label htmlFor="login-email" className="block text-sm font-medium">
          Email address
          <input id="login-email" type="email" autoComplete="username" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} className={authInput} />
        </label>
        <label htmlFor="login-password" className="block text-sm font-medium">
          Password
          <input id="login-password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} className={authInput} />
        </label>
        {message && <AuthFeedback error>{message}</AuthFeedback>}
        <button type="submit" disabled={busy} className={authButton}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
      <nav aria-label="Account options" className="mt-6 space-y-3 text-sm">
        <p><Link href="/forgot-password" className={authLink}>Set up or reset your password</Link></p>
        <p>New to Hometown Perks? <Link href="/signup" className={authLink}>Register advertising interest</Link></p>
      </nav>
      <div className="mt-6 border-t border-slate-700/80 pt-5 text-sm">
        <a href={publicWebsite()} className={authLink}>Back to Hometown Perks</a>
      </div>
    </AuthCard>
  );
}
