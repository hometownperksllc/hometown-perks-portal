'use client';

import PortalWorkspace from '@/app/components/PortalWorkspace';
import { useEffect, useState, type FormEvent } from 'react';
import DocumentList from '@/app/documents/DocumentList';
import { documentRequest, openDocument, type MerchantDocument } from '@/lib/documents/client';
import { DOCUMENT_LIMIT } from '@/lib/documents/files';

type Merchant = { id: string; businessName: string | null; email: string | null; accountLinked: boolean };
type Result = { merchants: Merchant[]; documents: MerchantDocument[] };
const endpoint = '/api/admin/documents';

export default function AdminDocumentsPage() {
  const [result, setResult] = useState<Result | null>(null);
  const [search, setSearch] = useState("");
  const [merchantId, setMerchantId] = useState('');
  const [loadedMerchant, setLoadedMerchant] = useState('');
  const [message, setMessage] = useState('Checking owner access…');
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const url = merchantId ? endpoint + '?merchantId=' + encodeURIComponent(merchantId) : endpoint;
    documentRequest<Result>(url).then(data => {
      if (active) {
        setResult(data);
        setLoadedMerchant(merchantId);
      }
    }).catch(error => {
      if (active) setError(error.message);
    }).finally(() => {
      if (active) {
        setLoading(false);
        setMessage(current => current.endsWith('…') ? '' : current);
      }
    });
    return () => { active = false; };
  }, [merchantId, attempt]);

  const selected = result?.merchants.find(merchant => merchant.id === merchantId);
  const visibleMerchants = result?.merchants.filter(merchant =>
    merchant.id === merchantId || `${merchant.businessName ?? ""} ${merchant.email ?? ""}`.toLowerCase().includes(search.trim().toLowerCase())
  );
  const busy = uploading || Boolean(busyId) || loading;

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const file = fields.get('file');
    if (!(file instanceof File) || !file.size || file.size > DOCUMENT_LIMIT) {
      setError('Choose a PDF no larger than 3 MB.');
      return;
    }
    setUploading(true);
    setMessage('Uploading the document…');
    setError('');
    try {
      fields.set('merchantId', selected.id);
      const result = await documentRequest<{ notificationRecorded?: boolean }>(endpoint, fields);
      form.reset();
      setMessage('Document uploaded and attached to this merchant.');
      if (result.notificationRecorded === false) setError('The document was saved, but the in-portal notification could not be recorded.');
      setLoading(true);
      setAttempt(current => current + 1);
    } catch (error) {
      setMessage('');
      setError(error instanceof Error ? error.message : 'Upload unavailable.');
    } finally {
      setUploading(false);
    }
  }

  async function open(id: string, download: boolean) {
    setBusyId(id);
    setMessage(download ? 'Preparing download…' : 'Opening the document…');
    setError('');
    try {
      await openDocument(id, download);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to open document.');
    } finally {
      setBusyId(null);
      setMessage('');
    }
  }

  return (
    <PortalWorkspace>
      <div className="space-y-6">
        <header>
          <h1 className="portal-heading">Merchant Agreements &amp; Documents</h1>
          <p className="mt-2 text-slate-300">Attach finalized signed PDFs to merchant accounts for private access.</p>
        </header>
        {message && <p role="status" className="text-blue-200">{message}</p>}
        {error && (
          <div className="portal-panel flex flex-wrap items-center justify-between gap-3 p-4">
            <p role="alert" className="text-rose-200">{error}</p>
            <button type="button" className="portal-button" disabled={busy} onClick={() => {
              setError('');
              setLoading(true);
              setMessage('Loading merchant documents…');
              setAttempt(current => current + 1);
            }}>Refresh documents</button>
          </div>
        )}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
          <div className="portal-panel space-y-5 self-start p-5 sm:p-6">
            <label htmlFor="document-merchant-search" className="block text-sm font-medium">Find a merchant</label>
            <input id="document-merchant-search" className="portal-field" type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Business or email" />
            <label htmlFor="document-merchant" className="block text-sm font-medium text-slate-200">Merchant</label>
            <select id="document-merchant" className="portal-field block w-full" disabled={busy || !result}
              value={merchantId} onChange={event => {
                setMerchantId(event.target.value);
                setLoading(true);
                setError('');
                setMessage('Loading merchant documents…');
              }}>
              <option value="">Select a merchant</option>
              {visibleMerchants?.map(merchant => (
                <option key={merchant.id} value={merchant.id}>
                  {merchant.businessName || 'Unnamed merchant'}{merchant.email ? ' — ' + merchant.email : ''}
                </option>
              ))}
            </select>
            {result?.merchants.length === 0 && <p className="text-sm text-slate-300">No merchant accounts are available.</p>}
            {selected && <>
              {!selected.accountLinked && (
                <p className="rounded-lg border border-amber-800 bg-amber-950/40 p-3 text-sm text-amber-100">
                  This merchant can access the documents after their portal login is linked.
                </p>
              )}
              <form key={merchantId} onSubmit={event => void upload(event)} className="space-y-4">
                <label className="block text-sm font-medium text-slate-200">
                  Document title
                  <input name="title" required maxLength={160} placeholder="Signed advertising agreement" className="portal-field mt-2 block w-full" />
                </label>
                <label className="block text-sm font-medium text-slate-200">
                  Signed PDF (up to 3 MB)
                  <input type="file" name="file" accept="application/pdf,.pdf" required
                    className="portal-field mt-2 block w-full file:mr-3 file:rounded-md file:border-0 file:bg-blue-600 file:px-3 file:py-1.5 file:font-semibold file:text-white hover:file:bg-blue-500" />
                </label>
                <label className="flex items-start gap-3 text-sm text-slate-200">
                  <input type="checkbox" name="confirmMerchant" value="yes" className="mt-0.5 accent-blue-500" required />
                  <span>I verified this document belongs to the selected merchant and is the copy I want them to access.</span>
                </label>
                <button className="portal-button portal-button-primary" disabled={busy || loadedMerchant !== merchantId}>
                  {uploading ? 'Uploading…' : 'Upload to merchant account'}
                </button>
              </form>
            </>}
          </div>
          <section className="space-y-4" aria-labelledby="attached-documents">
            <h2 id="attached-documents" className="text-xl font-semibold text-white">Attached documents</h2>
            {selected && loadedMerchant === merchantId && result
              ? <DocumentList owner documents={result.documents} emptyMessage="No documents attached to this merchant yet."
                busyId={busyId} disabled={busy} titleLevel="h3" onOpen={(id, download) => void open(id, download)} />
              : <p className="portal-panel p-5 text-slate-300">{loading ? 'Loading documents…' : 'Select a merchant to view their documents.'}</p>}
          </section>
        </div>
      </div>
    </PortalWorkspace>
  );
}
