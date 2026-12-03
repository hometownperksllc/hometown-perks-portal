import DocumentLifecycle from "./DocumentLifecycle";
import type { MerchantDocument } from '@/lib/documents/client';

type Props = {
  documents: MerchantDocument[];
  emptyMessage: string;
  busyId: string | null;
  disabled?: boolean;
  owner?: boolean;
  titleLevel?: 'h2' | 'h3';
  onOpen: (id: string, download: boolean) => void;
};

export default function DocumentList({ documents, emptyMessage, busyId, disabled, owner = false, titleLevel: Title = 'h2', onOpen }: Props) {
  if (!documents.length) return <p className="portal-panel p-5 text-slate-300">{emptyMessage}</p>;

  return (
    <ul className="space-y-3">
      {documents.map(document => (
        <li key={document.id} className="portal-panel space-y-3 p-5">
          <div className="flex flex-wrap justify-between gap-4">
          <div className="min-w-0">
            <Title className="break-words font-semibold text-white">{document.title}</Title>
            <p className="mt-1 break-words text-sm text-slate-300">{document.file_name}</p>
            <p className="mt-1 text-sm text-slate-400">
              Added {new Date(document.created_at).toLocaleDateString()} · {Math.max(1, Math.round(document.file_size / 1024))} KB · PDF
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button type="button" disabled={disabled || Boolean(busyId)} className="portal-button portal-button-primary"
              aria-label={`View PDF · ${document.title}`} onClick={() => onOpen(document.id, false)}>View PDF</button>
            <button type="button" disabled={disabled || Boolean(busyId)} className="portal-button"
              aria-label={`Download PDF · ${document.title}`} onClick={() => onOpen(document.id, true)}>Download PDF</button>
          </div>
          </div>
          <DocumentLifecycle id={document.id} owner={owner} />
        </li>
      ))}
    </ul>
  );
}
