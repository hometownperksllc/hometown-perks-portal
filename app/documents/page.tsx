'use client';

import PortalWorkspace from '@/app/components/PortalWorkspace';
import { useEffect, useState } from 'react';
import { documentRequest, openDocument, type MerchantDocument } from '@/lib/documents/client';
import DocumentList from './DocumentList';

export default function DocumentsPage() {
  const [documents, setDocuments] = useState<MerchantDocument[] | null>(null);
  const [message, setMessage] = useState('Loading your documents…');
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    documentRequest<{ documents: MerchantDocument[] }>('/api/merchant/documents').then(result => {
      if (active) setDocuments(result.documents);
    }).catch(error => {
      if (active) setError(error.message);
    }).finally(() => {
      if (active) setMessage('');
    });
    return () => { active = false; };
  }, [attempt]);

  async function open(id: string, download: boolean) {
    setBusyId(id);
    setError('');
    setMessage(download ? 'Preparing your download…' : 'Opening your document…');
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
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="portal-heading">Agreements &amp; Documents</h1>
            <p className="mt-2 text-slate-300">View and download the documents attached to your merchant account.</p>
          </div>
          <button type="button" disabled={Boolean(message)} className="portal-button" onClick={() => {
            setError('');
            setMessage('Loading your documents…');
            setAttempt(current => current + 1);
          }}>Refresh documents</button>
        </header>
        {message && <p role="status" className="text-blue-200">{message}</p>}
        {error && <p role="alert" className="portal-panel border-rose-700 p-4 text-rose-200">{error}</p>}
        {documents && <DocumentList documents={documents} emptyMessage="No documents have been attached to your account yet."
          busyId={busyId} disabled={message.startsWith('Loading')} onOpen={(id, download) => void open(id, download)} />}
      </div>
    </PortalWorkspace>
  );
}
