"use client";

import Link from "next/link";
import LocalAdPreview from "@/app/components/LocalAdPreview";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import styles from "@/app/components/advertising.module.css";
import { AD_ATTACHMENT_LIMIT, AD_FILE_ACCEPT, AD_TEXT_LIMIT, advertisementReference, createAdUploadPath, validRequestedDates, validateAdUpload } from "@/lib/ad-workflow";
import { getSupabase } from "@/lib/supabase";

type Account = { kind: "loading" | "signed-out" | "unconfigured" | "error" } | { kind: "ready"; businessName: string };
type Attachment = { id: string; file: File };
type Submission = { id: string; title: string; notes: string; requestedStart: string; requestedEnd: string; files: string[] };

async function getAccount(): Promise<Account> {
  const supabase = getSupabase();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { kind: "signed-out" };
  const { data, error } = await supabase.from("merchants").select("business_name").eq("user_id", user.id).maybeSingle();
  if (error) return { kind: "error" };
  return data?.business_name ? { kind: "ready", businessName: data.business_name } : { kind: "unconfigured" };
}

async function discardAttachments(paths: string[]) {
  if (paths.length) await getSupabase().storage.from("ad-request-files").remove(paths).catch(() => undefined);
}

export default function AdRequestPage() {
  const [account, setAccount] = useState<Account>({ kind: "loading" });
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [sending, setSending] = useState(false);
  const [staged, setStaged] = useState<Submission | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [requestedStart, setRequestedStart] = useState("");
  const [requestedEnd, setRequestedEnd] = useState("");
  const [error, setError] = useState("");
  const [fileError, setFileError] = useState("");

  useEffect(() => {
    let active = true;
    void getAccount().then((result) => {
      if (active) setAccount(result);
    }).catch(() => {
      if (active) setAccount({ kind: "error" });
    });
    return () => { active = false; };
  }, []);

  function chooseAttachments(event: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = "";
    addAttachments(selected);
  }

  function addAttachments(selected: File[]) {
    if (sending || staged) return;
    const valid = selected.filter((file) => validateAdUpload(file) === null);
    if (valid.length < selected.length) setFileError("Only JPG, PNG, WebP or PDF files up to 10 MB were added.");
    else if (attachments.length + valid.length > AD_ATTACHMENT_LIMIT) setFileError(`Each request can include up to ${AD_ATTACHMENT_LIMIT} files.`);
    else setFileError("");

    const additions = valid.slice(0, AD_ATTACHMENT_LIMIT - attachments.length).map((file) => ({ id: crypto.randomUUID(), file }));
    setAttachments((current) => [...current, ...additions]);
  }

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    setSent(null);
    setError("");
    if (!title.trim() || !validRequestedDates(requestedStart, requestedEnd)) {
      setError("Enter a promotion title and check the requested dates.");
      return;
    }
    if (!notes.trim() && !attachments.length) {
      setError("Add advertisement instructions or attach a file.");
      return;
    }
    setSending(true);
    try {
      const supabase = getSupabase();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setError("Your session expired. Sign in again before submitting a request.");
        return;
      }
      let submission = staged;
      if (!submission) {
        submission = { id: crypto.randomUUID(), title: title.trim(), notes: notes.trim(), requestedStart, requestedEnd, files: [] };
        try {
          for (const { file } of attachments) {
            const path = createAdUploadPath(session.user.id, file.name, submission.id);
            const { error: uploadError } = await supabase.storage.from("ad-request-files").upload(path, file);
            if (uploadError) throw uploadError;
            submission.files.push(path);
          }
        } catch {
          await discardAttachments(submission.files);
          setError("An attachment could not be uploaded. Check the files and try again.");
          return;
        }
        setStaged(submission);
      }

      const response = await fetch("/api/merchant/ad-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify(submission),
      });
      if (!response.ok) {
        if (response.status < 500) {
          setStaged(null);
          await discardAttachments(submission.files);
        }
        const result = await response.json().catch(() => null) as { error?: string } | null;
        setError(result?.error || "Unable to submit your advertisement request. Try again.");
        return;
      }

      setStaged(null);
      setTitle("");
      setNotes("");
      setAttachments([]);
      setFileError("");
      setSent(submission.id);
      setRequestedStart("");
      setRequestedEnd("");
    } catch {
      setError("Unable to confirm your advertisement request. Try again to check its status.");
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="portal-workspace">
      <div className={`portal-container ${styles.workspace} ${styles.requestWorkspace}`}>
        <header className={styles.header}>
          <div>
            <h1>Submit an ad request</h1>
            <p>Share what you want to advertise and upload the photos, logos or documents the design team should use.</p>
          </div>
          <Link href="/ad-timeline" className="portal-button">View ad timeline</Link>
        </header>
        {account.kind === "loading" && <p className={`portal-panel ${styles.panel}`} role="status">Loading your merchant account…</p>}
        {account.kind === "signed-out" && <div className={`portal-panel ${styles.panel}`}><p>Sign in to submit an ad request.</p><Link className="portal-button portal-button-primary" href="/login">Sign in</Link></div>}
        {account.kind === "unconfigured" && <div className={`portal-panel ${styles.panel}`}><p>Complete your merchant account setup before requesting an advertisement.</p><Link className="portal-button" href="/dashboard">Back to dashboard</Link></div>}
        {account.kind === "error" && <p className={`portal-panel ${styles.panel}`} role="alert">Unable to load the merchant account. Refresh this page to try again.</p>}
        {sent && <div className={styles.notice} role="status">Your advertisement request was submitted. <code className="break-all">{advertisementReference(sent)}</code> <Link href={`/ad-timeline#request-${sent}`}>Track the request</Link></div>}
        {account.kind === "ready" && <form className={`portal-panel ${styles.panel} ${styles.form}`} onSubmit={submitRequest}>
          <div className={styles.fieldsGrid}>
            <div className={styles.field}>
              <label htmlFor="ad-business">Business name</label>
              <input id="ad-business" className="portal-field" value={account.businessName} readOnly />
            </div>
            <div className={styles.field}>
              <label htmlFor="ad-title">Promotion title</label>
              <input id="ad-title" className="portal-field" value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={160} disabled={sending || Boolean(staged)} />
            </div>
          </div>
          <div className={styles.field}>
            <label htmlFor="ad-notes">Advertisement instructions</label>
            <textarea id="ad-notes" className="portal-field" rows={5} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={AD_TEXT_LIMIT} disabled={sending || Boolean(staged)} placeholder="Share the offer, dates and wording you’d like on the slide." />
          </div>
          <div className={styles.fieldsGrid}>
            <label className={styles.field}>Requested start (optional)<input className="portal-field" type="date" value={requestedStart} onChange={event => setRequestedStart(event.target.value)} disabled={sending || Boolean(staged)} /></label>
            <label className={styles.field}>Requested end (optional)<input className="portal-field" type="date" min={requestedStart || undefined} value={requestedEnd} onChange={event => setRequestedEnd(event.target.value)} disabled={sending || Boolean(staged)} /></label>
          </div>
          <p className={styles.small}>These dates are preferences. Hometown Perks confirms the schedule separately.</p>
          <div className={styles.field}>
            <label onDragOver={event => event.preventDefault()} onDrop={event => {
              event.preventDefault();
              addAttachments(Array.from(event.dataTransfer.files));
            }} className={styles.uploadControl} htmlFor="ad-files" data-disabled={sending || Boolean(staged)}>
              <span>Upload images or PDFs</span>
              <input id="ad-files" className="sr-only" type="file" multiple accept={AD_FILE_ACCEPT} onChange={chooseAttachments} aria-describedby="ad-file-help" disabled={sending || Boolean(staged)} />
            </label>
            <p className={styles.small} id="ad-file-help">JPG, PNG, WebP or PDF. Up to 10 MB per file and {AD_ATTACHMENT_LIMIT} files per request. You can also drop files onto the upload control.</p>
            {fileError && <p className={styles.error} role="alert">{fileError}</p>}
            {attachments.length > 0 && <ul className={styles.attachments}>
              {attachments.map(({ id, file }) => <li key={id}>
                <LocalAdPreview file={file} />
                <button className="portal-button" type="button" aria-label={`Remove ${file.name}`} disabled={sending || Boolean(staged)} onClick={() => setAttachments((current) => current.filter((entry) => entry.id !== id))}>Remove</button>
              </li>)}
            </ul>}
          </div>
          {error && <p className={styles.error} role="alert">{error}</p>}
          <div className={styles.actions}>
            <button className="portal-button portal-button-primary" type="submit" disabled={sending}>{sending ? "Submitting…" : staged ? "Retry submission" : "Submit advertisement request"}</button>
          </div>
        </form>}
      </div>
    </main>
  );
}
