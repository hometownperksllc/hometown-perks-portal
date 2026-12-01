'use client';

import PortalWorkspace from '@/app/components/PortalWorkspace';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Script from 'next/script';
import { getSupabase } from '@/lib/supabase';
import { enrollmentStatusLabel } from '@/lib/billing/status';

type Billing = {
  card_last_four?: string;
  card_brand?: string;
  live_date?: string;
  renewal_start_date?: string;
  square_subscription_status?: string;
  cancellation_requested_at?: string;
  cancellation_confirmed_at?: string;
  paid_through?: string;
};
type Config = {
  enabled: boolean;
  enrollment: { status: string } | null;
  billing?: Billing | null;
  paymentEnvironment?: 'sandbox' | 'production';
  payments?: { status: string; amount_cents: number; refunded_cents: number; square_updated_at: string }[];
  applicationId?: string;
  locationId?: string;
  environment?: 'sandbox' | 'production';
  consentText?: string;
  consentVersion?: string;
};
type Card = Awaited<ReturnType<ReturnType<NonNullable<Window['Square']>['payments']>['card']>>;
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
type Notice = { text: string; error?: boolean };

async function loadBilling(signal?: AbortSignal) {
  const { data: { session } } = await getSupabase().auth.getSession();
  if (!session) return null;

  const response = await fetch('/api/billing/config', {
    headers: { Authorization: `Bearer ${session.access_token}` },
    cache: 'no-store',
    signal,
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'Billing details are unavailable.');
  return result as Config;
}

export default function BillingPage() {
  const [config, setConfig] = useState<Config | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [attached, setAttached] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState<'card' | 'cancel' | null>(null);
  const card = useRef<Card | null>(null);
  const cancelDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const abort = new AbortController();
    loadBilling(abort.signal).then(result => {
      if (!abort.signal.aborted) {
        setConfig(result);
        setSignedOut(!result);
      }
    }).catch(error => {
      if (!abort.signal.aborted) setNotice({ text: error instanceof Error ? error.message : 'Billing details are unavailable.', error: true });
    }).finally(() => {
      if (!abort.signal.aborted) setLoading(false);
    });
    return () => abort.abort();
  }, []);

  const billing = config?.billing;
  const enrollment = config?.enrollment;
  const applicationId = config?.applicationId;
  const locationId = config?.locationId;
  const canSetUpCard = Boolean(config?.enabled && applicationId && locationId && !billing?.card_last_four
    && !billing?.cancellation_requested_at && enrollment?.status === 'paid_pending_launch');
  const cancellationPending = Boolean(billing?.cancellation_requested_at && !billing.cancellation_confirmed_at
    && (billing.live_date || billing.square_subscription_status));
  const canCancel = Boolean(enrollment && enrollment.status !== 'awaiting_payment'
    && (enrollment.status === 'paid_pending_launch' || enrollment.status === 'active'
      || billing?.card_last_four || billing?.live_date));

  useEffect(() => {
    if (!ready || !canSetUpCard || !applicationId || !locationId) return;
    let disposed = false;
    let instance: Card | null = null;
    async function mount() {
      const payments = window.Square?.payments(applicationId!, locationId!);
      if (!payments) throw new Error('Square card entry is unavailable');
      const next = await payments.card();
      if (disposed) {
        await next.destroy();
        return;
      }
      instance = next;
      await next.attach('#square-card');
      if (!disposed) {
        card.current = next;
        setAttached(true);
      }
    }
    mount().catch(() => {
      if (!disposed) setNotice({ text: 'Secure card entry is unavailable. Please refresh to try again.', error: true });
    });
    return () => {
      disposed = true;
      card.current = null;
      void instance?.destroy().catch(() => {});
    };
  }, [ready, applicationId, locationId, canSetUpCard]);

  async function refresh() {
    try {
      const result = await loadBilling();
      setConfig(result);
      setSignedOut(!result);
    } catch {
      setNotice(current => current ?? { text: 'Billing details are unavailable. Please refresh to try again.', error: true });
    }
  }

  async function save() {
    setBusy('card');
    setNotice(null);
    try {
      const { data: { session } } = await getSupabase().auth.getSession();
      if (!session || !card.current || !accepted) throw new Error('Sign in and complete the payment form first.');

      const token = await card.current.tokenize({
        intent: 'STORE',
        customerInitiated: true,
        sellerKeyedIn: false,
        billingContact: { email: session.user.email ?? '' },
      });
      if (token.status !== 'OK' || !token.token) throw new Error('Check your card information and try again.');
      const response = await fetch('/api/billing/card', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ sourceId: token.token, accept: true, consentVersion: config?.consentVersion }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Unable to save your payment method.');
      setNotice({ text: 'Your payment method and consent were saved. No monthly charge was made.' });
      setAttached(false);
      await refresh();
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : 'Unable to save your payment method.', error: true });
    } finally {
      setBusy(null);
    }
  }

  async function cancel() {
    cancelDialog.current?.close();
    setBusy('cancel');
    setNotice(null);
    try {
      const { data: { session } } = await getSupabase().auth.getSession();
      if (!session) throw new Error('Sign in to cancel renewals.');
      const response = await fetch('/api/billing/cancel', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Cancellation confirmation is unavailable.');
      setNotice({ text: result.pendingConfirmation
        ? 'Cancellation was recorded. Square confirmation is pending.'
        : 'Future renewals canceled. Service continues through your paid period.' });
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : 'Unable to confirm cancellation. Email michael@hometownperksusa.com before your next billing date.', error: true });
    } finally {
      await refresh();
      setBusy(null);
    }
  }

  return (
    <PortalWorkspace>
      <div className="mx-auto max-w-3xl space-y-6">
        <header>
          <h1 className="portal-heading">Advertising Billing</h1>
          <p className="mt-2 text-slate-300">View your advertising enrollment, payment method and paid service period.</p>
        </header>
        {notice && <p role={notice.error ? 'alert' : 'status'} className={`portal-panel p-4 ${notice.error ? 'text-rose-200' : 'text-blue-200'}`}>{notice.text}</p>}
        {loading && <p role="status" className="text-slate-300">Checking billing…</p>}
        {signedOut && (
          <div className="portal-panel space-y-4 p-5">
            <p className="text-slate-300">Sign in to view your advertising account.</p>
            <Link className="portal-button portal-button-primary" href="/login">Sign in</Link>
          </div>
        )}
        {config && !enrollment && (
          <div className="portal-panel space-y-4 p-5">
            <p className="text-slate-300">No paid advertising enrollment is linked to this account.</p>
            <Link className="portal-button portal-button-primary" href="/enroll">View enrollment</Link>
          </div>
        )}
        {enrollment && (
          <>
            <section className="portal-panel space-y-4 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xl font-semibold text-white">Enrollment</h2>
                <span className="rounded-full border border-blue-800 bg-blue-950/60 px-3 py-1 text-sm font-medium text-blue-200">
                  {enrollmentStatusLabel(enrollment.status)}
                </span>
              </div>
              <p className="text-slate-300">Your initial $149 covers 30 calendar days beginning when your approved ad goes live. Monthly renewal is $149 with your separate authorization.</p>
              <dl className="space-y-2 text-sm text-slate-300">
                {billing?.live_date && <div><dt className="inline font-medium text-white">Advertising began</dt> <dd className="inline">{billing.live_date}</dd></div>}
                {billing?.renewal_start_date && <div><dt className="inline font-medium text-white">First monthly renewal date</dt> <dd className="inline">{billing.renewal_start_date}</dd></div>}
                {billing?.paid_through && <div><dt className="inline font-medium text-white">Current paid period ends</dt> <dd className="inline">{billing.paid_through}</dd></div>}
                {billing?.square_subscription_status && <div><dt className="inline font-medium text-white">Subscription</dt> <dd className="inline">{billing.square_subscription_status.replaceAll('_', ' ')}</dd></div>}
                {billing?.card_last_four && <div><dt className="inline font-medium text-white">Payment method</dt> <dd className="inline">{billing.card_brand ?? 'Card'} ending {billing.card_last_four}</dd></div>}
              </dl>
              {enrollment.status === 'awaiting_payment' && <Link className="portal-button" href="/enroll">Manage enrollment</Link>}
            </section>

            <section className="portal-panel space-y-3 p-5 sm:p-6">
              <h2 className="text-xl font-semibold">Initial payment history{config?.paymentEnvironment === "sandbox" ? " · Square Sandbox" : ""}</h2>
              {config?.payments?.length ? <ul className="divide-y divide-slate-700">{config.payments.map((payment, index) => (
                <li key={index} className="flex flex-wrap justify-between gap-2 py-2">
                  <span>{new Date(payment.square_updated_at).toLocaleDateString()} · {payment.status.replaceAll("_", " ")}</span>
                  <span>{usd.format(payment.amount_cents / 100)}{payment.refunded_cents > 0 ? ` · ${usd.format(payment.refunded_cents / 100)} refunded` : ""}</span>
                </li>
              ))}</ul> : <p className="portal-muted">No initial payment records are available.</p>}
            </section>
            {canSetUpCard && (
              <section className="portal-panel space-y-4 p-5 sm:p-6">
                <h2 className="text-xl font-semibold text-white">Authorize monthly renewal</h2>
                <p className="text-sm text-slate-300">{config.consentText}</p>
                {!attached && <p role="status" className="text-sm text-slate-300">Loading secure card entry…</p>}
                <div id="square-card" className="overflow-hidden rounded-lg" />
                <label className="flex items-start gap-3 text-sm text-slate-200">
                  <input type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} className="mt-0.5 accent-blue-500" />
                  <span>I authorize the monthly payments described above.</span>
                </label>
                <button type="button" className="portal-button portal-button-primary" disabled={Boolean(busy) || !accepted || !attached} onClick={() => void save()}>
                  {busy === 'card' ? 'Saving…' : 'Save payment method and consent'}
                </button>
                <Script src={config.environment === 'sandbox' ? 'https://sandbox.web.squarecdn.com/v1/square.js' : 'https://web.squarecdn.com/v1/square.js'}
                  onReady={() => setReady(true)} onError={() => setNotice({ text: 'Secure card entry failed to load. Please refresh to try again.', error: true })} />
              </section>
            )}

            {canCancel && (
              <section className="portal-panel space-y-4 p-5 sm:p-6">
                <h2 className="text-xl font-semibold text-white">Renewal management</h2>
                {billing?.cancellation_requested_at
                  ? <p className="text-slate-300">{cancellationPending
                    ? 'Cancellation was recorded. Square confirmation is pending.'
                    : 'Future renewals are canceled for this enrollment.'}</p>
                  : !config.enabled && !billing?.card_last_four && <p className="text-slate-300">Monthly payment setup is currently closed.</p>}
                {cancellationPending && <button className="portal-button" type="button" disabled={Boolean(busy)} onClick={() => void cancel()}>
                  {busy === 'cancel' ? 'Checking cancellation…' : 'Retry cancellation confirmation'}
                </button>}
                {!billing?.cancellation_requested_at && (
                  <button className="portal-button" type="button" disabled={Boolean(busy)} onClick={() => cancelDialog.current?.showModal()}>
                    {busy === 'cancel' ? 'Canceling…' : 'Cancel future renewals'}
                  </button>
                )}
              </section>
            )}
            <p className="text-sm text-slate-300">Questions about billing? <a className="font-medium text-blue-300 underline" href="mailto:michael@hometownperksusa.com">Email Hometown Perks</a></p>
          </>
        )}

        <dialog ref={cancelDialog} aria-labelledby="cancel-renewals-title"
          className="portal-panel fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md p-6 text-white backdrop:bg-slate-950/80">
          <h2 id="cancel-renewals-title" className="text-xl font-semibold">Cancel future renewals?</h2>
          <p className="my-4 text-slate-300">Your paid service remains available through the end of the current paid period.</p>
          <form method="dialog" className="flex flex-wrap justify-end gap-2">
            <button className="portal-button" autoFocus>Keep renewals</button>
            <button className="portal-button portal-button-primary" type="button" onClick={() => void cancel()}>Confirm cancellation</button>
          </form>
        </dialog>
      </div>
    </PortalWorkspace>
  );
}
