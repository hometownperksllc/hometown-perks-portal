"use client";

import { useEffect, useRef, useState } from "react";
import BillingNavigation from "../BillingNavigation";
import { OwnerRequestError, ownerRequest } from "../owner-request";

type Setup = {
  planVariationId: string | null;
  planValid: boolean;
  planConfigured: boolean;
  webhookReady: boolean;
  enrollmentEnabled: boolean;
  recurringEnabled: boolean;
  checkedAt: string;
};

type Notice = { type: "status" | "error"; message: string };
const endpoint = "/api/admin/billing-setup";

const checkedTime = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York", timeZoneName: "short",
});

function SetupDetails({ data }: { data: Setup }) {
  const rows = [
    { label: "Monthly $149 plan", detail: data.planValid ? "Verified in Square" : "Plan needs to be prepared" },
    { label: "Portal plan connection", detail: data.planConfigured ? "Connected to the portal" : "Pending deployment configuration" },
    { label: "Subscription and invoice notifications", detail: data.webhookReady ? "Ready" : "Additional webhook events needed" },
    { label: "Paid enrollment switch", detail: data.enrollmentEnabled ? "Enabled" : "Closed" },
    { label: "Monthly activation switch", detail: data.recurringEnabled ? "Enabled" : "Closed" },
  ];

  return (
    <section className="portal-panel p-5 sm:p-7">
      <h2 className="text-xl font-semibold">Configuration status</h2>
      <dl className="mt-4 divide-y divide-slate-700">
        {rows.map(({ label, detail }) => (
          <div className="grid gap-x-4 gap-y-1 py-3 sm:grid-cols-2" key={label}>
            <dt className="portal-muted text-sm">{label}</dt>
            <dd className="font-medium">{detail}</dd>
          </div>
        ))}
        {data.planVariationId && (
          <div className="grid gap-x-4 gap-y-1 py-3 sm:grid-cols-2">
            <dt className="portal-muted text-sm">Monthly plan variation ID</dt>
            <dd className="break-all"><code>{data.planVariationId}</code></dd>
          </div>
        )}
      </dl>
      <p className="portal-muted mt-4 text-sm">Checked <time dateTime={data.checkedAt}>{checkedTime.format(new Date(data.checkedAt))}</time></p>
    </section>
  );
}

export default function BillingSetup() {
  const [data, setData] = useState<Setup | null>(null);
  const [notice, setNotice] = useState<Notice | null>({ type: "status", message: "Checking production billing configuration…" });
  const [action, setAction] = useState<"refresh" | "prepare" | null>("refresh");
  const confirmation = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    ownerRequest<Setup>(endpoint, { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      setData(result);
      setNotice(null);
    }).catch(error => {
      if (!controller.signal.aborted) {
        setNotice({ type: "error", message: error instanceof OwnerRequestError ? error.message : "Configuration is unavailable. Try again." });
      }
    }).finally(() => {
      if (!controller.signal.aborted) setAction(null);
    });
    return () => controller.abort();
  }, []);

  async function update(nextAction: "refresh" | "prepare") {
    if (action) return;
    setAction(nextAction);
    const preparing = nextAction === "prepare";
    setNotice({ type: "status", message: preparing ? "Preparing the monthly catalog plan and billing notifications…" : "Checking production billing configuration…" });
    try {
      setData(await ownerRequest<Setup>(endpoint, preparing ? { body: { action: "prepare" } } : undefined));
      setNotice({ type: "status", message: preparing ? "Billing configuration prepared. Review the plan and webhook status below." : "Configuration refreshed." });
    } catch (error) {
      setNotice({ type: "error", message: error instanceof OwnerRequestError ? error.message : "Configuration is unavailable. Try again." });
    } finally {
      setAction(null);
    }
  }

  return (
    <main className="portal-workspace">
      <div className="portal-container space-y-6">
        <header>
          <h1 className="portal-heading">Production billing setup</h1>
          <p className="portal-muted mt-2 max-w-3xl">Manage the $149 USD monthly Square catalog plan and the portal webhook for billing notifications.</p>
          <BillingNavigation active="production" />
        </header>
        <section className="portal-panel space-y-4 p-5 sm:p-7" aria-label="Configuration actions">
          <div className="flex flex-wrap gap-2">
            <button className="portal-button portal-button-primary" disabled={!!action || !data} type="button" onClick={() => confirmation.current?.showModal()}>
              {action === "prepare" ? "Preparing configuration…" : "Prepare billing configuration"}
            </button>
            <button className="portal-button" disabled={!!action} type="button" onClick={() => void update("refresh")}>
              {action === "refresh" ? "Checking configuration…" : "Refresh configuration"}
            </button>
          </div>
          {notice && <p role={notice.type === "error" ? "alert" : "status"} className={notice.type === "error" ? "text-red-200" : "portal-muted"}>{notice.message}</p>}
        </section>
        {data && <SetupDetails data={data} />}
      </div>

      <dialog ref={confirmation} className="portal-panel m-auto w-[min(92vw,34rem)] p-5 backdrop:bg-slate-950/75 sm:p-7" aria-labelledby="setup-confirmation-title" aria-describedby="setup-confirmation-body">
        <h2 className="text-xl font-semibold" id="setup-confirmation-title">Prepare production billing configuration?</h2>
        <p className="portal-muted mt-3" id="setup-confirmation-body">This can create the $149 USD monthly catalog plan and add subscription and invoice events to the portal webhook in Square. Enrollment and merchant subscriptions remain controlled by their respective activation settings.</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button className="portal-button" type="button" onClick={() => confirmation.current?.close()}>Cancel</button>
          <button className="portal-button portal-button-primary" type="button" onClick={() => { confirmation.current?.close(); void update("prepare"); }}>Prepare configuration</button>
        </div>
      </dialog>
    </main>
  );
}
