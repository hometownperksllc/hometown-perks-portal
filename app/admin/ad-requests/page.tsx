"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import AdHistory from "@/app/components/AdHistory";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import LocalAdPreview from "@/app/components/LocalAdPreview";
import { AdAsset } from "@/app/components/AdAsset";
import { previousProofUploads, signedFiles, type AdRequest, type SignedAdRequest } from "@/lib/ad-files";
import {
  AD_FILE_ACCEPT,
  AD_STATUSES,
  adStatus,
  advertisementReference,
  canSetOwnerAdStatus,
  createAdUploadPath,
  validateAdUpload,
  type AdStatus,
} from "@/lib/ad-workflow";
import { getSupabase } from "@/lib/supabase";

const fieldStyle = "portal-field disabled:opacity-60";
const secondaryButton = "portal-button";
const primaryButton = "portal-button portal-button-primary";
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

type UpdateFields = {
  status?: AdStatus;
  expected_status?: string;
  expected_preview_path?: string | null;
  admin_notes?: string;
  expected_admin_notes?: string | null;
  preview_url?: string;
};

class QueueError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function queueRequest<T>(signal?: AbortSignal, body?: UpdateFields & { id: string }): Promise<T> {
  const { data: { session } } = await getSupabase().auth.getSession();
  if (!session) throw new QueueError("Sign in to access the advertising queue.", 401);

  const headers: Record<string, string> = { Authorization: `Bearer ${session.access_token}` };
  if (body) headers["Content-Type"] = "application/json";
  const response = await fetch("/api/admin/ad-requests", {
    method: body ? "POST" : "GET",
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal,
    cache: "no-store",
  });
  const result = await response.json().catch(() => null) as (T & { error?: string }) | null;

  if (!response.ok || !result) {
    throw new QueueError(result?.error ?? "Unable to complete the request. Try again.", response.status);
  }
  return result;
}

function statusStyle(status: string) {
  switch (status) {
    case "Changes Requested":
      return "border-amber-300/25 bg-amber-400/10 text-amber-200";
    case "Ready for Review":
      return "border-blue-300/25 bg-blue-400/10 text-blue-200";
    case "Approved":
    case "Scheduled":
    case "Running":
      return "border-emerald-300/25 bg-emerald-400/10 text-emerald-200";
    default:
      return "border-slate-600 bg-slate-800 text-slate-200";
  }
}

function RequestDetails({
  request,
  disabled,
  onBusy,
  onUpdated,
}: {
  request: AdRequest;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onUpdated: (request: AdRequest, message: string) => void;
}) {
  const [newStatus, setNewStatus] = useState<AdStatus | null>(null);
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadedProof, setUploadedProof] = useState<string | null>(null);
  const [pending, setPending] = useState<"status" | "notes" | "proof" | null>(null);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<{ source: string | null; files: Awaited<ReturnType<typeof previousProofUploads>> } | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState("");

  async function loadHistory() {
    setLoadingHistory(true);
    setHistoryError("");
    try {
      setHistory({ source: request.preview_url, files: await previousProofUploads(request) });
    } catch {
      setHistoryError("Earlier proof uploads could not be loaded.");
    } finally {
      setLoadingHistory(false);
    }
  }

  function selectProof(file: File | null) {
    setUploadFile(file);
    setUploadedProof(null);
    setError("");
  }
  const [signed, setSigned] = useState<{ request: AdRequest; files: SignedAdRequest | null } | null>(null);
  const files = signed?.request === request ? signed.files : undefined;
  const sourceCount = request.uploaded_files?.length ?? 0;
  const status = adStatus(request);
  const proposedStatus = newStatus ?? status;
  const note = noteDraft ?? request.admin_notes ?? "";
  const isBusy = disabled || pending !== null;
  const hasProof = Boolean(request.preview_url);

  useEffect(() => {
    if (!sourceCount && !hasProof) return;
    let current = true;
    void signedFiles([request]).then(([files]) => {
      if (current) setSigned({ request, files });
    }).catch(() => {
      if (current) setSigned({ request, files: null });
    });
    return () => { current = false; };
  }, [request, sourceCount, hasProof]);

  async function save(action: NonNullable<typeof pending>, changes: () => Promise<UpdateFields>, message: string) {
    setPending(action);
    onBusy(true);
    setError("");
    try {
      const updates = await changes();
      const result = await queueRequest<{ request: AdRequest }>(undefined, { id: request.id, ...updates });
      onUpdated(result.request, message);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to save this request. Try again.");
      return false;
    } finally {
      setPending(null);
      onBusy(false);
    }
  }

  async function saveStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newStatus || !canSetOwnerAdStatus(request, newStatus)) return;
    const saved = await save("status", async () => ({
      status: newStatus,
      expected_status: status,
      expected_preview_path: request.preview_url,
    }), `Status updated to ${newStatus}.`);
    if (saved) setNewStatus(null);
  }

  async function saveNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const saved = await save("notes", async () => ({
      admin_notes: note.trim(),
      expected_admin_notes: request.admin_notes,
    }), note.trim() ? "Merchant note saved." : "Merchant note cleared.");
    if (saved) setNoteDraft(null);
  }

  async function uploadProof(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!uploadFile) return;
    const invalidFile = validateAdUpload(uploadFile);
    if (invalidFile) {
      setError(invalidFile);
      return;
    }
    const saved = await save("proof", async () => {
      let path = uploadedProof;
      if (!path) {
        path = createAdUploadPath(request.user_id, uploadFile.name, request.id);
        const { error: uploadError } = await getSupabase().storage
          .from("ad-previews")
          .upload(path, uploadFile);
        if (uploadError) throw new Error("Unable to upload this proof. Check the file and try again.");
        setUploadedProof(path);
      }
      return {
        preview_url: path,
        expected_status: status,
        expected_preview_path: request.preview_url,
      };
    }, "Proof sent to the merchant for review.");
    if (saved) {
      form.reset();
      setUploadFile(null);
      setUploadedProof(null);
    }
  }

  return (
    <div className="grid gap-6 border-t border-slate-800 px-4 py-5 sm:px-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-6">
        <section>
          <h3 className="text-sm font-semibold text-white">Request details</h3>
          <p className="break-all text-xs text-slate-300">{advertisementReference(request.id)}</p>
          {(request.start_date || request.end_date) && <p className="text-sm text-slate-300">Requested dates · {request.start_date || "Open start"} to {request.end_date || "Open end"}</p>}
          <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-300">
            {request.promotion_details || "No details were provided."}
          </p>
        </section>

        <section>
          <h3 className="text-sm font-semibold text-white">Merchant files</h3>
          {!!files?.assets.length && (
            <div className="mt-3 grid grid-cols-2 gap-3 xl:grid-cols-3">
              {files.assets.map((asset) => <AdAsset key={asset.url} asset={asset} />)}
            </div>
          )}
          {sourceCount === 0 && <p className="mt-2 text-sm text-slate-400">No files attached.</p>}
          {sourceCount > 0 && files === undefined && <p role="status" className="mt-2 text-sm text-slate-400">Loading merchant files…</p>}
          {files !== undefined && sourceCount > (files?.assets.length ?? 0) && <p className="mt-2 text-sm text-amber-200">Some files are unavailable. Refresh the queue to try again.</p>}
        </section>

        <section>
          <h3 className="text-sm font-semibold text-white">Current proof</h3>
          {files?.preview ? (
            <div className="mt-3">
              <AdAsset asset={files.preview} label="Advertisement proof" />
            </div>
          ) : (
            <p className="mt-2 text-sm text-slate-400">
              {!hasProof ? "No proof has been sent." : files === undefined ? "Loading proof…" : "The proof is unavailable. Refresh the queue to try again."}
            </p>
          )}
        </section>

        {hasProof && <section className="space-y-2">
          <h3 className="text-sm font-semibold">Earlier proof uploads</h3>
          <p className="text-xs text-slate-300">Up to 20 stored files, including drafts. The current proof is shown above.</p>
          <button type="button" className={secondaryButton} onClick={() => void loadHistory()} disabled={loadingHistory}>
            {loadingHistory ? "Loading uploads…" : "Load earlier uploads"}
          </button>
          {historyError && <p role="alert" className="text-sm text-rose-200">{historyError}</p>}
          {history && history.source === request.preview_url && (history.files.length ? (
            <ul className="grid grid-cols-2 gap-3">{history.files.map(file => <li key={file.key} className="min-w-0">
              {file.asset ? <AdAsset asset={file.asset} /> : <p className="text-sm text-slate-300">File unavailable</p>}
              {file.uploadedAt && <time className="text-xs text-slate-300" dateTime={file.uploadedAt}>{dateFormat.format(new Date(file.uploadedAt))}</time>}
            </li>)}</ul>
          ) : <p className="text-sm text-slate-300">No earlier uploads in this request’s folder.</p>)}
        </section>}
        {(request.merchant_approval_status || request.merchant_feedback) && (
          <section className="rounded-xl border border-slate-700 bg-slate-950/60 p-4">
            <h3 className="text-sm font-semibold text-white">Latest merchant feedback</h3>
            {request.merchant_approval_status && <p className="mt-2 text-sm font-medium text-blue-200">{request.merchant_approval_status}</p>}
            {request.merchant_feedback && <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-300">{request.merchant_feedback}</p>}
          </section>
        )}
      </div>

      <div className="min-w-0 space-y-4">
        {error && <p role="alert" className="rounded-lg border border-red-300/25 bg-red-400/10 p-3 text-sm text-red-100">{error}</p>}

        <form onSubmit={saveStatus} className="rounded-xl border border-slate-700 bg-slate-950/60 p-4">
          <label htmlFor={`status-${request.id}`} className="block text-sm font-semibold text-white">Advertisement status</label>
          <select
            id={`status-${request.id}`}
            value={proposedStatus}
            className={`${fieldStyle} mt-2`}
            onChange={(event) => setNewStatus(event.target.value as AdStatus)}
            disabled={isBusy}
          >
            {!AD_STATUSES.some((option) => option === status) && <option value={status} disabled>{status}</option>}
            {AD_STATUSES.map((option) => (
              <option key={option} value={option} disabled={option !== status && !canSetOwnerAdStatus(request, option)}>
                {option}
              </option>
            ))}
          </select>
          <button type="submit" className={`${secondaryButton} mt-3`} disabled={isBusy || !newStatus || newStatus === status || !canSetOwnerAdStatus(request, newStatus)}>
            {pending === "status" ? "Saving status…" : "Save status"}
          </button>
        </form>

        <form onSubmit={uploadProof} onDragOver={event => event.preventDefault()} onDrop={event => {
          event.preventDefault();
          if (!isBusy && event.dataTransfer.files.length === 1) selectProof(event.dataTransfer.files[0]);
        }} className="rounded-xl border border-slate-700 bg-slate-950/60 p-4">
          <label htmlFor={`proof-${request.id}`} className="block text-sm font-semibold text-white">
            {hasProof ? "Send a replacement proof" : "Upload an advertisement proof"}
          </label>
          <p id={`proof-hint-${request.id}`} className="mt-1 text-xs leading-relaxed text-slate-400">JPG, PNG, WebP or PDF, up to 10 MB. {hasProof ? "A replacement starts a new merchant review." : "The merchant can review the proof after it is sent."}</p>
          <input
            id={`proof-${request.id}`}
            type="file"
            accept={AD_FILE_ACCEPT}
            disabled={isBusy}
            aria-describedby={`proof-hint-${request.id}`}
            onChange={event => selectProof(event.target.files?.[0] ?? null)}
            className={`${fieldStyle} mt-3 min-w-0 border-dashed text-sm`}
          />
          {uploadFile && validateAdUpload(uploadFile) === null && <div className="mt-3"><LocalAdPreview key={uploadFile.name + uploadFile.lastModified} file={uploadFile} /></div>}
          <button type="submit" className={`${primaryButton} mt-3`} disabled={isBusy || !uploadFile}>
            {pending === "proof" ? "Uploading proof…" : "Send proof for review"}
          </button>
        </form>

        <form onSubmit={saveNote} className="rounded-xl border border-slate-700 bg-slate-950/60 p-4">
          <label htmlFor={`note-${request.id}`} className="block text-sm font-semibold text-white">Note to merchant</label>
          <textarea
            id={`note-${request.id}`}
            value={note}
            onChange={(event) => setNoteDraft(event.target.value)}
            placeholder="Share a progress update or next steps"
            className={`${fieldStyle} mt-2 min-h-24 resize-y`}
            maxLength={5000}
            rows={3}
            disabled={isBusy}
          />
          <button type="submit" className={`${secondaryButton} mt-2`} disabled={isBusy || note.trim() === (request.admin_notes ?? "")}>
            {pending === "notes" ? "Saving note…" : "Save note"}
          </button>
        </form>
        <AdHistory id={request.id} owner />
      </div>
    </div>
  );
}

function RequestQueue() {
  const params = useSearchParams();
  const requestedStatus = params.get("status");
  const filter = AD_STATUSES.find((status) => status === requestedStatus) ?? "";
  const [requests, setRequests] = useState<AdRequest[] | null>(null);
  const [search, setSearch] = useState(() => params.get("q") ?? "");
  const [sort, setSort] = useState("priority");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ text: string; access: boolean } | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void queueRequest<{ requests: AdRequest[] }>(controller.signal)
      .then(({ requests }) => {
        if (!controller.signal.aborted) setRequests(requests);
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        const access = failure instanceof QueueError && (failure.status === 401 || failure.status === 403);
        if (access) setRequests(null);
        setLoadError({ access, text: failure instanceof QueueError ? failure.message : "Unable to load the advertising queue. Try again." });
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [refresh]);

  function reload() {
    setLoadError(null);
    setLoading(true);
    setNotice("");
    setRefresh((count) => count + 1);
  }

  function filterBy(status: string) {
    const next = new URLSearchParams(params.toString());
    if (status) next.set("status", status);
    else next.delete("status");
    const query = next.toString();
    window.history.replaceState(null, "", query ? `?${query}` : "/admin/ad-requests");
  }

  function updateRow(request: AdRequest, message: string) {
    setRequests((current) => current?.map((row) => row.id === request.id ? request : row) ?? null);
    setNotice(`${request.business_name}: ${message}`);
  }

  const searchTerm = search.trim().toLowerCase();
  const counts = new Map<string, number>();
  for (const request of requests ?? []) {
    const status = adStatus(request);
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  const matching = requests?.filter((request) => {
    if (filter && adStatus(request) !== filter) return false;
    return !searchTerm || request.business_name.toLowerCase().includes(searchTerm) || request.promotion_title?.toLowerCase().includes(searchTerm) || advertisementReference(request.id).toLowerCase().includes(searchTerm);
  }) ?? [];
  const priority: Record<string, number> = { "Changes Requested": 0, "Request Submitted": 1 };
  matching.sort((a, b) => {
    const order = sort === "priority" ? (priority[adStatus(a)] ?? 2) - (priority[adStatus(b)] ?? 2) : 0;
    return order || (sort === "oldest" ? a.created_at.localeCompare(b.created_at) : b.created_at.localeCompare(a.created_at));
  });

  return (
    <>
      {loadError && (
        <div role="alert" className="mb-5 rounded-xl border border-red-300/25 bg-red-400/10 p-4 text-sm text-red-100">
          <p>{loadError.text}</p>
          {loadError.access ? (
            <Link href="/login" className="mt-2 inline-block font-semibold underline underline-offset-2">Sign in with an owner account</Link>
          ) : (
            <button type="button" onClick={reload} className={`${secondaryButton} mt-3`}>Retry</button>
          )}
        </div>
      )}
      {loading && !requests && <p role="status" className="rounded-xl border border-slate-800 bg-slate-900 p-5 text-slate-300">Loading advertising requests…</p>}

      {requests && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
            {AD_STATUSES.map((status) => (
              <button
                type="button"
                key={status}
                aria-pressed={filter === status}
                onClick={() => filterBy(filter === status ? "" : status)}
                className={`flex min-w-0 flex-col gap-1 rounded-xl border p-3 text-left focus-visible:outline-2 focus-visible:outline-blue-300 ${filter === status ? "border-blue-400 bg-blue-500/15" : "border-slate-800 bg-slate-900 hover:border-slate-600"}`}
              >
                <span className="text-xs font-medium leading-snug text-slate-300">{status}</span>
                <span className="text-2xl font-semibold tabular-nums text-white">{counts.get(status) ?? 0}</span>
              </button>
            ))}
          </div>

          <div className="my-5 flex flex-wrap items-end gap-3">
            <label className="w-full min-w-0 max-w-xs text-sm font-semibold text-white sm:flex-1">
              Search requests
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Business, promotion or reference"
                className={`${fieldStyle} mt-2`}
              />
            </label>
            <label className="text-sm font-semibold">Sort requests
              <select className={`${fieldStyle} mt-2`} value={sort} onChange={event => setSort(event.target.value)}>
                <option value="priority">Needs attention first</option><option value="newest">Newest first</option><option value="oldest">Oldest first</option>
              </select>
            </label>
            {filter && <button type="button" onClick={() => filterBy("")} className={secondaryButton}>Clear status filter</button>}
            <button type="button" onClick={reload} className={`${secondaryButton} sm:ml-auto`} disabled={loading || busy}>
              {loading ? "Refreshing…" : "Refresh queue"}
            </button>
          </div>

          {notice && <p role="status" className="mb-4 rounded-lg border border-emerald-300/25 bg-emerald-400/10 p-3 text-sm text-emerald-100">{notice}</p>}

          <section aria-label="Advertisement requests" aria-busy={loading}>
            <p className="mb-3 text-sm text-slate-300">{matching.length} {matching.length === 1 ? "request" : "requests"}{filter ? ` · ${filter}` : ""}</p>
            {matching.length === 0 ? (
              <p className="rounded-xl border border-slate-800 bg-slate-900 p-5 text-sm text-slate-300">
                {requests.length === 0 ? "Merchant advertisement requests will appear here." : "No requests match these filters."}
              </p>
            ) : (
              <div className="space-y-3">
                {matching.map((request) => {
                  const status = adStatus(request);
                  const isExpanded = expanded === request.id;
                  const createdAt = new Date(request.created_at);
                  return (
                    <article key={request.id} className="portal-panel overflow-hidden">
                      <h2>
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          aria-controls={isExpanded ? `request-${request.id}` : undefined}
                          onClick={() => setExpanded(isExpanded ? null : request.id)}
                          disabled={busy}
                          className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 p-4 text-left hover:bg-slate-800/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-400 disabled:cursor-wait sm:flex-nowrap sm:px-6"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-base font-semibold text-white">{request.promotion_title || request.business_name}</span>
                            <span className="block truncate text-sm font-normal text-slate-400">
                              {request.promotion_title ? request.business_name : "Advertisement request"}
                            </span>
                          </span>
                          {Number.isFinite(createdAt.getTime()) && <time dateTime={request.created_at} className="hidden whitespace-nowrap text-sm text-slate-400 md:block">{dateFormat.format(createdAt)}</time>}
                          <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${statusStyle(status)}`}>{status}</span>
                          <span aria-hidden="true" className={`h-2 w-2 shrink-0 border-r-2 border-b-2 border-slate-400 ${isExpanded ? "rotate-225" : "rotate-45"}`} />
                        </button>
                      </h2>

                      {isExpanded && (
                        <div id={`request-${request.id}`}>
                          <RequestDetails request={request} disabled={loading || busy} onBusy={setBusy} onUpdated={updateRow} />
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}

export default function AdminAdRequestsPage() {
  return (
    <main className="portal-workspace">
      <div className="portal-container">
        <header className="mb-6">
          <h1 className="portal-heading">Advertisement requests</h1>
          <p className="portal-muted mt-2 text-sm sm:text-base">Review merchant requests, send proofs, and manage advertisement progress.</p>
        </header>
        <Suspense fallback={<p className="text-slate-300">Loading advertising requests…</p>}>
          <RequestQueue />
        </Suspense>
      </div>
    </main>
  );
}
