"use client";

import { useEffect, useState } from "react";
import BillingNavigation from "../BillingNavigation";
import { OwnerRequestError, ownerRequest } from "../owner-request";

type Run = {
  id: string;
  stage: string;
  live_date: string;
  renewal_start_date: string;
  can_retry: boolean;
  payment_status?: string;
  refund_status?: string;
  subscription_status?: string;
  webhook_payment_seen_at?: string;
  webhook_refund_seen_at?: string;
  last_error_code?: string;
  card_removed?: boolean;
  cancellation_scheduled?: boolean;
  cancellation_date?: string;
  provider_checked_at?: string;
  provider_check_error?: boolean;
};

type Sandbox = { configured: boolean; runs: Run[] };
type Notice = { type: "status" | "error"; message: string };
const endpoint = "/api/admin/sandbox-test";

const checkedTime = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York", timeZoneName: "short",
});

function title(value: string) {
  const label = value.toLowerCase().replaceAll("_", " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function ran(value: boolean | undefined) {
  if (value === undefined) return "Not tested";
  return value ? "Yes" : "No";
}

function RunCard({ run, canRun, onRetry }: { run: Run; canRun: boolean; onRetry: () => void }) {
  const rows = [
    { label: "Test launch date", value: run.live_date },
    { label: "First renewal", value: run.renewal_start_date },
    { label: "Payment", value: run.payment_status ? title(run.payment_status) : "Not tested" },
    { label: "Refund", value: run.refund_status ? title(run.refund_status) : "Not tested" },
    { label: "Subscription", value: run.subscription_status ? title(run.subscription_status) : "Not tested" },
    { label: "Signed payment webhook", value: run.webhook_payment_seen_at ? "Received" : "Not yet received" },
    { label: "Signed refund webhook", value: run.webhook_refund_seen_at ? "Received" : "Not yet received" },
  ];
  if (run.provider_checked_at) {
    rows.push(
      { label: "Test card removed", value: ran(run.card_removed) },
      { label: "Cancellation scheduled or complete", value: run.cancellation_date ? `Yes · ${run.cancellation_date}` : ran(run.cancellation_scheduled) },
    );
  }

  return (
    <article className="portal-panel space-y-4 p-5 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold">{title(run.stage)}</h3>
          <p className="portal-muted mt-1 break-all text-xs">Run <code>{run.id}</code></p>
        </div>
        {run.can_retry && <button className="portal-button" type="button" disabled={!canRun} onClick={onRetry}>Retry this run</button>}
      </header>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-slate-700 bg-slate-950/35 p-4 sm:grid-cols-3 xl:grid-cols-5">
        {rows.map(({ label, value }) => (
          <div key={label} className="min-w-0">
            <dt className="portal-muted text-sm">{label}</dt>
            <dd className="mt-1 break-words font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      {run.provider_checked_at && <p className="portal-muted text-sm">Square records checked <time dateTime={run.provider_checked_at}>{checkedTime.format(new Date(run.provider_checked_at))}</time></p>}
      {run.provider_check_error && <p className="rounded-lg border border-amber-400/30 bg-amber-950/40 p-3 text-sm text-amber-100">Square could not be reached. The payment, refund, and subscription labels show the last saved values.</p>}
      {run.refund_status === "PENDING" && <p className="rounded-lg border border-amber-400/30 bg-amber-950/40 p-3 text-sm text-amber-100">The refund is still pending. Its webhook confirms that Square reported an update.</p>}
      {run.last_error_code && run.stage !== "completed" && <p className="break-all text-sm text-red-200">Last error <code>{run.last_error_code}</code></p>}
    </article>
  );
}

export default function SandboxVerification() {
  const [data, setData] = useState<Sandbox | null>(null);
  const [notice, setNotice] = useState<Notice | null>({ type: "status", message: "Checking sandbox configuration…" });
  const [action, setAction] = useState<"refresh" | "run" | null>("refresh");
  const [retryId, setRetryId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    ownerRequest<Sandbox>(endpoint, { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      setData(result);
      setNotice(null);
    }).catch(error => {
      if (!controller.signal.aborted) {
        setNotice({ type: "error", message: error instanceof OwnerRequestError ? error.message : "Sandbox status is unavailable. Try again." });
      }
    }).finally(() => {
      if (!controller.signal.aborted) setAction(null);
    });
    return () => controller.abort();
  }, []);

  async function refresh() {
    const result = await ownerRequest<Sandbox>(endpoint);
    setData(result);
    return result;
  }

  async function refreshResults() {
    if (action) return;
    setAction("refresh");
    setNotice({ type: "status", message: "Checking current Square sandbox records…" });
    try {
      const result = await refresh();
      if (result.runs.some(run => run.id === retryId && run.stage === "completed")) setRetryId(null);
      setNotice({ type: "status", message: "Results refreshed. Review the saved run and webhook statuses below." });
    } catch (error) {
      setNotice({ type: "error", message: error instanceof OwnerRequestError ? error.message : "Results could not be refreshed. Try again." });
    } finally {
      setAction(null);
    }
  }

  async function runTest(id: string) {
    if (action || !data?.configured) return;
    setAction("run");
    setNotice({ type: "status", message: "Running a Square sandbox test…" });

    let failure: { message: string; retryable: boolean } | null = null;
    try {
      await ownerRequest(endpoint, { body: { runId: id } });
    } catch (error) {
      failure = error instanceof OwnerRequestError
        ? { message: error.message, retryable: error.status >= 500 }
        : { message: "The test response was unavailable. Retry the same run.", retryable: true };
    }

    const refreshed = await refresh().catch(() => null);
    if (failure && !refreshed?.runs.some(run => run.id === id && run.stage === "completed")) {
      setRetryId(failure.retryable ? id : null);
      setNotice({ type: "error", message: failure.message });
    } else {
      setRetryId(null);
      setNotice({ type: "status", message: refreshed
        ? "Sandbox API steps completed. Refresh to check for signed payment and refund webhooks."
        : "Sandbox API steps completed. Refresh results to view the saved test." });
    }
    setAction(null);
  }

  const retryWithoutRecord = retryId && !data?.runs.some(run => run.id === retryId && run.can_retry) ? retryId : null;
  const canRun = !!data?.configured && !action;

  return (
    <main className="portal-workspace">
      <div className="portal-container space-y-6">
        <header>
          <h1 className="portal-heading">Square Sandbox Verification</h1>
          <p className="portal-muted mt-2 max-w-3xl">Verify a $149 test payment, payment replay, stored card, subscription after 30 days, cancellation, and refund using fictional records in Square Sandbox.</p>
          <BillingNavigation active="sandbox" />
        </header>
        <section className="portal-panel space-y-4 p-5 sm:p-7" aria-label="Sandbox actions">
          <div className="flex flex-wrap gap-2">
            <button className="portal-button portal-button-primary" type="button" disabled={!canRun} onClick={() => void runTest(retryWithoutRecord ?? crypto.randomUUID())}>
              {action === "run" ? "Running sandbox test…" : retryWithoutRecord ? "Retry last run" : "Run sandbox test"}
            </button>
            <button className="portal-button" type="button" disabled={!!action} onClick={() => void refreshResults()}>
              {action === "refresh" ? "Checking results…" : "Refresh results"}
            </button>
          </div>
          {data && !data.configured && <p className="portal-muted">Square sandbox credentials have not been connected yet.</p>}
          {notice && <p role={notice.type === "error" ? "alert" : "status"} className={notice.type === "error" ? "text-red-200" : "portal-muted"}>{notice.message}</p>}
        </section>
        {data && (
          <section className="space-y-4" aria-labelledby="latest-runs">
            <h2 className="text-xl font-semibold" id="latest-runs">Recent sandbox runs</h2>
            {data.runs.length ? data.runs.map(run => <RunCard key={run.id} run={run} canRun={canRun} onRetry={() => void runTest(run.id)} />) : (
              <p className="portal-panel portal-muted p-5">No sandbox runs recorded.</p>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
