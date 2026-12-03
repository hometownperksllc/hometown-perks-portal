"use client";

import Link from "next/link";
import AdHistory from "@/app/components/AdHistory";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AdAsset } from "@/app/components/AdAsset";
import styles from "@/app/components/advertising.module.css";
import { signedFiles, type AdRequest, type SignedAdRequest } from "@/lib/ad-files";
import { AD_TEXT_LIMIT, adProgress, adStatus, advertisementReference, AD_STATUSES, canReviewAd, type AdDecision } from "@/lib/ad-workflow";
import { getSupabase } from "@/lib/supabase";

type Review = { request: SignedAdRequest; decision: AdDecision };
type ReviewIssue = { message: string; canRefresh?: boolean };
type PageState = { kind: "loading" | "signed-out" | "error" } | { kind: "ready"; requests: SignedAdRequest[] };

const dateFormatter = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

async function getTimeline(): Promise<PageState> {
  try {
    const supabase = getSupabase();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { kind: "signed-out" };
    const { data, error } = await supabase.from("ad_requests").select("*")
      .eq("user_id", user.id).order("created_at", { ascending: false });
    if (error) throw error;
    return { kind: "ready", requests: await signedFiles(data) };
  } catch {
    return { kind: "error" };
  }
}

export default function AdTimelinePage() {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState<PageState>({ kind: "loading" });
  const [review, setReview] = useState<Review | null>(null);
  const [feedback, setFeedback] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [reviewIssue, setReviewIssue] = useState<ReviewIssue | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    let active = true;
    void getTimeline().then((state) => {
      if (active) setPage(state);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (review && !dialog.current?.open) dialog.current?.showModal();
  }, [review]);

  useEffect(() => {
    if (page.kind !== "ready" || !window.location.hash.startsWith("#request-")) return;
    const request = document.getElementById(window.location.hash.slice(1));
    const details = request?.querySelector("details");
    if (details) details.open = true;
    request?.scrollIntoView({ block: "start" });
  }, [page]);

  async function refresh() {
    setPage({ kind: "loading" });
    setPage(await getTimeline());
  }

  function openReview(request: SignedAdRequest, decision: AdDecision) {
    setFeedback("");
    setReviewIssue(null);
    setMessage("");
    setReview({ request, decision });
  }

  async function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!review || saving || reviewIssue?.canRefresh) return;
    if (review.decision === "Changes Requested" && !feedback.trim()) {
      setReviewIssue({ message: "Enter a description of the changes you need." });
      return;
    }
    setSaving(true);
    setReviewIssue(null);
    try {
      const { data: { session } } = await getSupabase().auth.getSession();
      if (!session) {
        setReviewIssue({ message: "Your session expired. Sign in again before submitting your review." });
        return;
      }
      const response = await fetch("/api/merchant/ad-requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ id: review.request.id, preview_path: review.request.preview_path, decision: review.decision, feedback }),
      });
      const result = await response.json() as { request?: AdRequest; error?: string };
      if (!response.ok || !result.request) {
        setReviewIssue({ message: result.error || "Unable to save your review. Try again.", canRefresh: response.status === 409 });
        return;
      }
      const updated = result.request;
      setPage((current) => current.kind === "ready" ? {
        kind: "ready",
        requests: current.requests.map((request) => request.id === updated.id ? {
          ...request,
          status: updated.status,
          merchant_approval_status: updated.merchant_approval_status,
          merchant_feedback: updated.merchant_feedback,
          approved_at: updated.approved_at,
        } : request),
      } : current);
      setMessage(review.decision === "Approved" ? "Your design approval was saved." : "Your revision request was sent to Hometown Perks.");
      dialog.current?.close();
    } catch {
      setReviewIssue({ message: "Unable to save your review. Try again." });
    } finally {
      setSaving(false);
    }
  }

  const search = query.trim().toLowerCase();
  const matchingRequests = page.kind === "ready" ? page.requests.filter(request =>
    (!statusFilter || adStatus({ ...request, preview_url: request.preview_path }) === statusFilter) &&
    `${request.promotion_title ?? ""} ${advertisementReference(request.id)}`.toLowerCase().includes(search)
  ) : [];

  return (
    <main className="portal-workspace">
      <div className={`portal-container ${styles.workspace}`}>
      <header className={styles.header}>
        <div>
          <h1>Ad Design Timeline</h1>
          <p>Review proofs, follow revisions and see when your advertisements are scheduled.</p>
        </div>
        <div className={styles.actions}>
          {page.kind === "ready" && <button className="portal-button" type="button" onClick={refresh}>Refresh</button>}
          <Link className="portal-button portal-button-primary" href="/ad-request">New ad request</Link>
        </div>
      </header>

      {message && <p className={styles.notice} role="status">{message}</p>}
      {page.kind === "loading" && <p className={`portal-panel ${styles.panel}`} role="status">Loading your ad requests…</p>}
      {page.kind === "signed-out" && <div className={`portal-panel ${styles.panel}`}><p>Sign in to view your ad timeline.</p><Link className="portal-button portal-button-primary" href="/login">Sign in</Link></div>}
      {page.kind === "error" && <div className={`portal-panel ${styles.panel}`}><p role="alert">Unable to load your ad requests.</p><button className="portal-button" type="button" onClick={refresh}>Try again</button></div>}
      {page.kind === "ready" && !page.requests.length && (
        <section className={`portal-panel ${styles.panel} ${styles.empty}`}>
          <h2>No advertisement requests yet</h2>
          <p>After you submit a request, its proofs and updates will appear here.</p>
          <Link className="portal-button portal-button-primary" href="/ad-request">Submit your first request</Link>
        </section>
      )}
      {page.kind === "ready" && page.requests.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label>Search your advertisements <input className="portal-field" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Promotion or reference" /></label>
          <label>Advertisement status <select className="portal-field" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="">All statuses</option>{AD_STATUSES.map(status => <option key={status}>{status}</option>)}</select></label>
        </div>
      )}
      {page.kind === "ready" && page.requests.length > 0 && matchingRequests.length === 0 && (
        <section className={`portal-panel ${styles.panel} ${styles.empty}`}>
          <p role="status">No advertisements match your filters.</p>
          <button className="portal-button" type="button" onClick={() => { setQuery(""); setStatusFilter(""); }}>Clear filters</button>
        </section>
      )}
      {matchingRequests.map((request, index) => {
        const status = adStatus({ ...request, preview_url: request.preview_path });
        const canReview = Boolean(request.preview && request.preview_path && canReviewAd({ ...request, preview_url: request.preview_path }, request.preview_path));
        const title = request.promotion_title || "Advertisement request";
        return (
          <article id={`request-${request.id}`} key={request.id} className={`portal-panel ${styles.panel} ${styles.timelineCard}`}>
            <header className={styles.requestHeading}>
              <div>
                <p className={styles.small}>Submitted {dateFormatter.format(new Date(request.created_at))}</p>
                <h2>{title}</h2>
                <p className="break-all text-xs text-slate-300">{advertisementReference(request.id)}</p>
                {(request.start_date || request.end_date) && <p className={styles.small}>Requested dates · {request.start_date || "Open start"} to {request.end_date || "Open end"}</p>}
                {request.promotion_details && <p className={styles.bodyText}>{request.promotion_details}</p>}
              </div>
              <span className={styles.badge} data-status={status}>{status}</span>
            </header>

            <details open={index === 0 || canReview || status === "Changes Requested"} className="space-y-4">
            <summary className="cursor-pointer font-medium text-blue-200">Proof and timeline</summary>
            <ol className={styles.timeline} role="list" aria-label={`${title} progress`}>
              {adProgress(status, Boolean(request.merchant_feedback)).map(({ stage, state }) => (
                <li key={stage} data-state={state} aria-current={state === "current" ? "step" : undefined}>
                  <span className={styles.stepDot} aria-hidden="true" />
                  <span><strong>{stage}</strong><small>{state}</small></span>
                </li>
              ))}
            </ol>

            <div className={styles.detailsGrid}>
              <section className={styles.detail}>
                <h3>Advertisement proof</h3>
                {request.preview ? <AdAsset asset={request.preview} label="Current proof" /> : (
                  <p>{request.preview_path ? "The current proof could not be loaded. Refresh the timeline to try again." : "Your proof will appear here when it’s ready."}</p>
                )}
                {canReview && <div className={styles.actions}>
                  <button type="button" className="portal-button portal-button-primary" onClick={() => openReview(request, "Approved")}>Approve design</button>
                  <button type="button" className="portal-button" onClick={() => openReview(request, "Changes Requested")}>Request changes</button>
                </div>}
                {status === "Changes Requested" && <p>Hometown Perks has your feedback. You can review the next proof here.</p>}
                {request.merchant_approval_status === "Approved" && <p>This proof was approved{request.approved_at ? ` on ${dateFormatter.format(new Date(request.approved_at))}` : ""}.</p>}
              </section>
              <section className={styles.detail}>
                <h3>Request details</h3>
                {request.admin_notes && <div className={styles.note}><h4>Update from Hometown Perks</h4><p className={styles.bodyText}>{request.admin_notes}</p></div>}
                {request.merchant_feedback && <div className={styles.note}><h4>Most recent revision feedback</h4><p className={styles.bodyText}>{request.merchant_feedback}</p></div>}
                {request.assets.length > 0 && <div><h4>Your attachments</h4><div className={styles.assets}>{request.assets.map((asset) => <AdAsset key={asset.url} asset={asset} />)}</div></div>}
                {request.hasUnavailableFiles && <p>Some files couldn’t be loaded. Refresh to try again.</p>}
                {!request.admin_notes && !request.merchant_feedback && !request.assets.length && !request.hasUnavailableFiles && <p>Updates and files attached to your request will appear here.</p>}
              </section>
            </div>
            <AdHistory id={request.id} />
            </details>
          </article>
        );
      })}

      <dialog ref={dialog} className={styles.dialog} aria-labelledby="ad-review-title" aria-describedby="ad-review-description"
        onCancel={(event) => { if (saving) event.preventDefault(); }}
        onClose={() => { setReview(null); setFeedback(""); setReviewIssue(null); }}>
        <form onSubmit={submitReview} className={styles.form}>
          <div>
            <h2 id="ad-review-title">{review?.decision === "Approved" ? "Approve design?" : "Request design changes"}</h2>
            <p id="ad-review-description">{review?.decision === "Approved" ? "Confirm that you’re happy with the current proof so Hometown Perks can schedule your advertisement." : "Tell Hometown Perks what you’d like updated in the current proof."}</p>
          </div>
          {review?.decision === "Changes Requested" && <div className={styles.field}>
            <label htmlFor="revision-feedback">Requested changes</label>
            <textarea className="portal-field" id="revision-feedback" rows={5} value={feedback} onChange={(event) => setFeedback(event.target.value)} maxLength={AD_TEXT_LIMIT} required disabled={saving} />
          </div>}
          {reviewIssue && <p className={styles.error} role="alert">{reviewIssue.message}</p>}
          <div className={`${styles.actions} ${styles.dialogActions}`}>
            <button className="portal-button" type="button" onClick={() => dialog.current?.close()} disabled={saving}>Cancel</button>
            {reviewIssue?.canRefresh ? (
              <button className="portal-button portal-button-primary" type="button" onClick={() => { dialog.current?.close(); void refresh(); }}>Refresh timeline</button>
            ) : (
              <button className="portal-button portal-button-primary" type="submit" disabled={saving}>
                {saving ? "Saving…" : review?.decision === "Approved" ? "Confirm approval" : "Send revision request"}
              </button>
            )}
          </div>
        </form>
      </dialog>
      </div>
    </main>
  );
}
