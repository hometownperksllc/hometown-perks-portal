'use client';

import { publicWebsite } from "@/lib/portal-environment";
import PortalWorkspace from '@/app/components/PortalWorkspace';
import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { Session } from '@supabase/supabase-js';
import { getSupabase } from '@/lib/supabase';
import { enrollmentStatusLabel } from '@/lib/billing/status';

type Offer = { enabled: false } | {
  enabled: true;
  amountCents: number;
  termsVersion: string;
  termsText: string;
  launchDeadline: string;
  locations: string[];
};
type Enrollment = { status: string; launch_deadline: string; confirmed_locations: string[] };
type Status = { userId: string; attempt: number; enrollment: Enrollment | null; error?: string };
type Notice = { text: string; error?: boolean };
const field = 'portal-field mt-2 block w-full';

export default function EnrollmentPage() {
  const [offer, setOffer] = useState<Offer | null>(null);
  const [offerError, setOfferError] = useState(false);
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [status, setStatus] = useState<Status | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    fetch('/api/enrollment/config', { signal: abort.signal, cache: 'no-store' }).then(async response => {
      if (!response.ok) throw new Error();
      setOffer(await response.json());
    }).catch(() => {
      if (!abort.signal.aborted) setOfferError(true);
    });
    return () => abort.abort();
  }, []);

  useEffect(() => {
    try {
      const { data } = getSupabase().auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
      return () => data.subscription.unsubscribe();
    } catch {
      queueMicrotask(() => setSession(null));
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    const abort = new AbortController();
    const userId = session.user.id;
    fetch('/api/enrollment/status', {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: 'no-store',
      signal: abort.signal,
    }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Enrollment status is unavailable.');
      if (!abort.signal.aborted) setStatus({ userId, attempt, enrollment: result.enrollment });
    }).catch(error => {
      if (!abort.signal.aborted) setStatus({
        userId,
        attempt,
        enrollment: null,
        error: error instanceof Error ? error.message : 'Enrollment status is unavailable.',
      });
    });
    return () => abort.abort();
  }, [session, attempt]);

  const current = session && status?.userId === session.user.id && status.attempt === attempt ? status : null;
  const enrollment = current?.enrollment;

  async function account(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get('email')).trim();
    const password = String(fields.get('password'));
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const registering = submitter instanceof HTMLButtonElement && submitter.value === 'register';
    setBusy(true);
    setNotice(null);
    try {
      if (registering) {
        const response = await fetch('/api/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });
        const result = await response.json();
        setNotice({ text: result.message ?? result.error ?? 'Account service is unavailable.', error: !response.ok });
      } else {
        const { error } = await getSupabase().auth.signInWithPassword({ email, password });
        if (error) setNotice({ text: 'Could not sign in. Check your email and password.', error: true });
      }
    } catch {
      setNotice({ text: 'Account service is unavailable.', error: true });
    } finally {
      setBusy(false);
    }
  }

  async function checkout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!offer?.enabled || !session) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch('/api/enrollment/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({
          businessName: fields.get('businessName'),
          contactName: fields.get('contactName'),
          phone: fields.get('phone'),
          acceptTerms: fields.get('acceptTerms') === 'yes',
          termsVersion: offer.termsVersion,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.url) throw new Error(result.error ?? 'Checkout is unavailable.');
      window.location.assign(result.url);
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : 'Checkout is unavailable.', error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <PortalWorkspace>
      <div className="mx-auto max-w-3xl space-y-6">
        <header>
          <h1 className="portal-heading">Advertiser Enrollment</h1>
          <p className="mt-2 text-slate-300">Reserve your first 30 days of Hometown Perks advertising.</p>
        </header>

        {notice && <p role={notice.error ? 'alert' : 'status'} className="portal-panel p-4 text-blue-100">{notice.text}</p>}
        {offerError && <p role="alert" className="portal-panel p-5 text-rose-200">Enrollment availability could not be checked. Please refresh this page.</p>}
        {!offer && !offerError && <p role="status" className="text-slate-300">Checking enrollment availability…</p>}

        {enrollment && (
          <section className="portal-panel space-y-4 p-5 sm:p-6">
            <h2 className="text-xl font-semibold text-white">Enrollment status</h2>
            <p className="font-medium text-blue-200">{enrollmentStatusLabel(enrollment.status)}</p>
            {enrollment.status === 'awaiting_payment' && <p className="text-slate-300">Payment is confirmed after Square reports it to the portal.</p>}
            {enrollment.status === 'paid_pending_launch' && <p className="text-slate-300">Your prepaid service period starts when your approved ad goes live.</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="portal-button" onClick={() => setAttempt(current => current + 1)}>Refresh status</button>
              <Link className="portal-button" href="/dashboard">Merchant dashboard</Link>
              <Link className="portal-button" href="/billing">Manage billing</Link>
            </div>
          </section>
        )}
        {session && !current && <p role="status" className="text-slate-300">Checking your enrollment status…</p>}
        {current?.error && (
          <div className="portal-panel flex flex-wrap items-center justify-between gap-3 p-4">
            <p role="alert" className="text-rose-200">{current.error}</p>
            <button type="button" className="portal-button" onClick={() => setAttempt(value => value + 1)}>Retry status check</button>
          </div>
        )}

        {offer && !offer.enabled && (
          <section className="portal-panel space-y-4 p-5 sm:p-6">
            <h2 className="text-xl font-semibold text-white">Enrollment is closed</h2>
            <p className="text-slate-300">We’re preparing our screen network for launch. You can express interest in advertising in the meantime.</p>
            <a className="portal-button portal-button-primary" href={publicWebsite("/merchant-signup")}>Express interest</a>
          </section>
        )}

        {offer?.enabled && (
          <>
            <section className="portal-panel space-y-4 p-5 sm:p-6">
              <h2 className="text-xl font-semibold text-white">First 30 days · $149</h2>
              <p className="text-slate-300">Your service period begins when your approved ad goes live. Later $149 monthly renewals require your separate authorization.</p>
              <dl className="space-y-2 text-sm text-slate-300">
                <div><dt className="inline font-medium text-white">Launch deadline</dt> <dd className="inline">{offer.launchDeadline}</dd></div>
                <div><dt className="inline font-medium text-white">Contracted locations</dt> <dd className="inline">{offer.locations.join(', ')}</dd></div>
              </dl>
            </section>

            {session === undefined && <p role="status" className="text-slate-300">Checking your account…</p>}
            {session === null && (
              <form onSubmit={event => void account(event)} className="portal-panel space-y-4 p-5 sm:p-6">
                <h2 className="text-xl font-semibold text-white">Continue with a merchant account</h2>
                <label className="block text-sm font-medium text-slate-200">Email<input className={field} name="email" type="email" required autoComplete="email" /></label>
                <label className="block text-sm font-medium text-slate-200">Password<input className={field} name="password" type="password" required autoComplete="current-password" /></label>
                <p className="text-sm text-slate-300">New accounts require at least 12 characters and email confirmation before checkout.</p>
                <div className="flex flex-wrap gap-2">
                  <button disabled={busy} value="login" className="portal-button portal-button-primary">{busy ? 'Working…' : 'Sign in'}</button>
                  <button disabled={busy} value="register" className="portal-button">Create account</button>
                  <Link className="portal-button" href="/forgot-password">Reset password</Link>
                </div>
              </form>
            )}

            {session && current && !current.error && (!enrollment || enrollment.status === 'awaiting_payment') && (
              <form key={session.user.id + ':' + offer.termsVersion} onSubmit={event => void checkout(event)} className="portal-panel space-y-4 p-5 sm:p-6">
                <h2 className="text-xl font-semibold text-white">Business details</h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-medium text-slate-200">Business name<input name="businessName" required maxLength={150} className={field} autoComplete="organization" /></label>
                  <label className="block text-sm font-medium text-slate-200">Contact name<input name="contactName" required maxLength={150} className={field} autoComplete="name" /></label>
                  <label className="block text-sm font-medium text-slate-200">Phone<input name="phone" type="tel" required maxLength={150} className={field} autoComplete="tel" /></label>
                </div>
                <h3 className="text-lg font-semibold text-white">Launch terms</h3>
                <div className="whitespace-pre-wrap rounded-lg border border-slate-700 bg-slate-950 p-4 text-sm text-slate-300">{offer.termsText}</div>
                <label className="flex items-start gap-3 text-sm text-slate-200">
                  <input type="checkbox" required name="acceptTerms" value="yes" className="mt-0.5 accent-blue-500" />
                  <span>I accept these launch terms and the $149 first-month advance payment.</span>
                </label>
                <button disabled={busy} className="portal-button portal-button-primary">{busy ? 'Opening Square…' : 'Continue to Square · $149'}</button>
                <p className="text-sm text-slate-300">Square processes your payment. Check this page afterward for confirmation.</p>
              </form>
            )}
          </>
        )}
      </div>
    </PortalWorkspace>
  );
}
