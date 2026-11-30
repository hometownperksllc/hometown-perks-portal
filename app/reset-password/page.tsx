"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AuthCard, AuthFeedback, authButton, authInput, authLink } from "@/app/_auth/auth-card";
import { isNewPassword, maximumPasswordLength, minimumPasswordLength } from "@/lib/account-input";
import { openRecoverySession } from "@/lib/password-recovery";

type RecoveryState = Awaited<ReturnType<typeof openRecoverySession>> | { status: "checking" | "complete" };

export default function ResetPasswordPage() {
  const attempt = useRef<ReturnType<typeof openRecoverySession> | null>(null);
  const [recovery, setRecovery] = useState<RecoveryState>({ status: "checking" });
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    if (!attempt.current) {
      const { hash, pathname, search } = window.location;
      if (hash) window.history.replaceState(window.history.state, "", pathname + search);
      attempt.current = openRecoverySession(hash);
    }
    void attempt.current.then((result) => { if (active) setRecovery(result); });
    return () => { active = false; };
  }, []);

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || recovery.status !== "ready") return;
    if (!isNewPassword(password)) {
      setMessage(`Use ${minimumPasswordLength} to ${maximumPasswordLength} characters.`);
      return;
    }
    if (password !== confirmation) {
      setMessage("The passwords do not match.");
      return;
    }
    setBusy(true);
    setMessage("");
    const client = recovery.client;

    try {
      const { error } = await client.auth.updateUser({ password });
      if (error) {
        setMessage("The password could not be saved. Try a stronger password or request a new link.");
        return;
      }
      setPassword("");
      setConfirmation("");
      attempt.current = null;
      setRecovery({ status: "complete" });
    } catch {
      setMessage("The password could not be saved. Please try again.");
      return;
    } finally {
      setBusy(false);
    }
    // Revoke the transient session after reporting the successful password change.
    void client.auth.signOut({ scope: "local" }).catch(() => {});
  }

  return (
    <AuthCard title="Choose your password">
      {recovery.status === "complete" && <AuthFeedback>Your password is saved. Sign in with your email and new password.</AuthFeedback>}
      {recovery.status === "checking" && <p role="status" className="text-sm text-slate-300">Checking your setup link…</p>}
      {recovery.status === "invalid" && <AuthFeedback error>This setup link is missing or has expired. <Link href="/forgot-password" className={authLink}>Request a new link</Link>.</AuthFeedback>}
      {recovery.status === "unavailable" && <AuthFeedback error>We couldn’t verify your setup link. <Link href="/forgot-password" className={authLink}>Request a new link</Link> and try again.</AuthFeedback>}
      {recovery.status === "ready" && (
        <form onSubmit={savePassword} className="space-y-4">
          <label htmlFor="new-password" className="block text-sm font-medium">
            New password
            <input id="new-password" aria-describedby="password-length" type="password" autoComplete="new-password" minLength={minimumPasswordLength} maxLength={maximumPasswordLength} required value={password} onChange={(event) => setPassword(event.target.value)} className={authInput} />
          </label>
          <p id="password-length" className="text-sm text-slate-300">Use at least {minimumPasswordLength} characters.</p>
          <label htmlFor="confirm-password" className="block text-sm font-medium">
            Confirm password
            <input id="confirm-password" type="password" autoComplete="new-password" minLength={minimumPasswordLength} maxLength={maximumPasswordLength} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className={authInput} />
          </label>
          {message && <AuthFeedback error>{message}</AuthFeedback>}
          <button type="submit" disabled={busy} className={authButton}>{busy ? "Saving…" : "Save password"}</button>
        </form>
      )}
      <p className="mt-6 text-sm"><Link href="/login" className={authLink}>Go to sign in</Link></p>
    </AuthCard>
  );
}
