'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import LeadWorkflow, { LeadReminders } from './LeadWorkflow';
import { OwnerRequestError, ownerRequest } from '../owner-request';

type Inquiry = {
  id: string;
  business_name: string;
  contact_name: string;
  email: string;
  phone: string;
  service_area: string;
  message: string;
  connect_plate_interest: boolean;
  created_at: string;
};

type InboxResult = { inquiries: Inquiry[]; total: number };
type InboxStatus =
  | { kind: 'loading' }
  | { kind: 'ready'; items: Inquiry[] }
  | { kind: 'error'; message: string; signIn: boolean };

const pageSize = 50;
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function InquiryCard({ item, onSaved }: { item: Inquiry; onSaved: () => void }) {
  const emailUrl = `mailto:${encodeURIComponent(item.email).replace('%40', '@')}`;

  return (
    <article className="portal-panel p-4 sm:p-5">
      <header className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">{item.business_name}</h2>
        <p className="portal-muted text-sm">Received <time dateTime={item.created_at}>{dateTime.format(new Date(item.created_at))}</time></p>
      </header>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <div className="min-w-0">
          <dt className="portal-muted">Contact</dt>
          <dd className="mt-1 font-medium [overflow-wrap:anywhere]">{item.contact_name}</dd>
        </div>
        <div className="min-w-0">
          <dt className="portal-muted">Service area</dt>
          <dd className="mt-1 [overflow-wrap:anywhere]">{item.service_area}</dd>
        </div>
        <div className="col-span-2 min-w-0">
          <dt className="portal-muted">Email</dt>
          <dd className="mt-1 [overflow-wrap:anywhere]">
            <a className="font-medium text-blue-300 underline underline-offset-2 hover:text-blue-200" href={emailUrl}>{item.email}</a>
          </dd>
        </div>
        {item.phone && (
          <div className="min-w-0">
            <dt className="portal-muted">Phone</dt>
            <dd className="mt-1 [overflow-wrap:anywhere]"><a href={`tel:${item.phone.replace(/[^+0-9]/g, '')}`} className="text-blue-300 underline">{item.phone}</a></dd>
          </div>
        )}
        <div className="min-w-0">
          <dt className="portal-muted">Connect Plate interest</dt>
          <dd className="mt-1">{item.connect_plate_interest ? 'Yes' : 'Not selected'}</dd>
        </div>
      </dl>
      {item.message && (
        <div className="mt-4 border-t border-slate-700 pt-4 text-sm">
          <h3 className="portal-muted font-medium">Message</h3>
          <p className="mt-2 whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere]">{item.message}</p>
        </div>
      )}
      <LeadWorkflow id={item.id} onSaved={onSaved} />
    </article>
  );
}

export default function InquiryInbox() {
  const [request, setRequest] = useState({ page: 0, search: '', interest: '' });
  const [reminderRevision, setReminderRevision] = useState(0);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState<InboxStatus>({ kind: 'loading' });
  const { page } = request;
  const loading = status.kind === 'loading';
  const pageCount = Math.ceil(total / pageSize);
  const visibleCount = status.kind === 'ready' ? status.items.length : 0;
  const firstInquiry = page * pageSize + 1;
  const visibleRange = visibleCount === 1 ? firstInquiry : `${firstInquiry}–${firstInquiry + visibleCount - 1}`;

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const params = new URLSearchParams({ page: String(request.page) });
        if (request.search) params.set('search', request.search);
        if (request.interest) params.set('interest', request.interest);
        const result = await ownerRequest<InboxResult>(`/api/admin/inquiries?${params}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setTotal(result.total);
        setStatus({ kind: 'ready', items: result.inquiries });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof OwnerRequestError && (error.status === 401 || error.status === 403)) {
          setTotal(0);
          setStatus({ kind: 'error', message: error.message, signIn: true });
        } else {
          setStatus({ kind: 'error', message: 'Unable to load inquiries. Try refreshing the inbox.', signIn: false });
        }
      }
    }

    void load();
    return () => controller.abort();
  }, [request]);

  function openPage(nextPage: number) {
    if (loading) return;
    setStatus({ kind: 'loading' });
    setRequest(current => ({ ...current, page: nextPage }));
  }

  return (
    <main className="portal-workspace">
      <div className="portal-container space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="portal-heading">Advertiser inquiries</h1>
            <p className="portal-muted mt-2 max-w-2xl">Follow up with businesses that asked about advertising through your public website.</p>
          </div>
          {!(status.kind === 'error' && status.signIn) && (
            <button className="portal-button" type="button" disabled={loading} onClick={() => openPage(page)}>
              Refresh inquiries
            </button>
          )}
        </header>

        <LeadReminders revision={reminderRevision} />
        <form className="portal-panel flex flex-wrap items-end gap-3 p-4" onSubmit={event => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          setStatus({ kind: 'loading' });
          setRequest({ page: 0, search: String(form.get('search') ?? ''), interest: String(form.get('interest') ?? '') });
        }}>
          <label className="min-w-0 flex-1 text-sm">Business name<input className="portal-field mt-1" name="search" type="search" maxLength={120} /></label>
          <label className="text-sm">Connect Plate interest<select className="portal-field mt-1" name="interest"><option value="">Any</option><option value="yes">Interested</option><option value="no">Not selected</option></select></label>
          <button className="portal-button" disabled={loading}>Search inquiries</button>
        </form>
        {pageCount > 1 && page < pageCount && (
          <nav className="portal-panel flex flex-wrap items-center justify-between gap-3 p-3 sm:px-4" aria-label="Inquiry pages">
            <p className="portal-muted text-sm">Page {page + 1} of {pageCount}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="portal-button aria-disabled:cursor-not-allowed aria-disabled:opacity-55"
                aria-disabled={loading || page === 0}
                onClick={() => { if (page > 0) openPage(page - 1); }}
              >
                Previous
              </button>
              <button
                type="button"
                className="portal-button aria-disabled:cursor-not-allowed aria-disabled:opacity-55"
                aria-disabled={loading || page + 1 >= pageCount}
                onClick={() => { if (page + 1 < pageCount) openPage(page + 1); }}
              >
                Next
              </button>
            </div>
          </nav>
        )}

        {loading && <p role="status" className="portal-panel portal-muted p-5">Loading inquiries…</p>}
        {status.kind === 'error' && (
          <div className="portal-panel flex flex-wrap items-center justify-between gap-4 p-5">
            <p role="alert" className="text-rose-200">{status.message}</p>
            {status.signIn && <Link href="/login" className="portal-button portal-button-primary">Go to sign in</Link>}
            {!status.signIn && page > 0 && <button type="button" className="portal-button" onClick={() => openPage(0)}>Back to first page</button>}
          </div>
        )}
        {status.kind === 'ready' && (status.items.length ? (
          <section aria-label="Advertiser inquiry results">
            <p className="portal-muted mb-3 text-sm" role="status">
              {total === 1 ? '1 inquiry' : `${visibleRange} of ${total} inquiries`}
            </p>
            <div className="grid items-start gap-4 lg:grid-cols-2 xl:gap-5">
              {status.items.map(item => <InquiryCard key={item.id} item={item} onSaved={() => setReminderRevision(value => value + 1)} />)}
            </div>
          </section>
        ) : (
          <div className="portal-panel flex flex-wrap items-center justify-between gap-4 p-5">
            <p className="portal-muted" role="status">{page === 0 ? (request.search || request.interest ? 'No inquiries match these filters.' : 'No inquiries yet.') : 'There are no inquiries on this page.'}</p>
            {page > 0 && <button type="button" className="portal-button" onClick={() => openPage(0)}>Back to first page</button>}
          </div>
        ))}
      </div>
    </main>
  );
}
