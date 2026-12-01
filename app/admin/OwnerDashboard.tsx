"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AD_STATUSES, type AdStatus } from "@/lib/ad-workflow";
import type { OwnerOverview } from "@/lib/owner-overview";
import { getSupabase } from "@/lib/supabase";
import { OwnerRequestError, ownerRequest } from "./owner-request";

type Activation = { enrollmentId: string; adRequestId: FormDataEntryValue | null; confirmAdLive: boolean };
type Notice = { type: "success" | "error"; message: string };
type LoadState = "loading" | "ready" | "signed-out" | "denied" | "error";

const number = new Intl.NumberFormat("en-US");
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const stageLabels: Record<AdStatus, string> = {
  "Request Submitted": "New requests",
  "Info Received": "Awaiting design",
  "In Design": "In design",
  "Ready for Review": "Awaiting merchant approval",
  "Changes Requested": "Revisions requested",
  "Approved": "Approved",
  "Scheduled": "Scheduled",
  "Running": "Running",
};
const enrollmentLabels: Record<string, string> = {
  awaiting_payment: "Awaiting payment",
  paid_pending_launch: "Paid · awaiting launch",
  active: "Active",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
};
const managementLinks = [
  { href: "#merchants", label: "Merchant directory" },
  { href: "/admin/inquiries", label: "Advertiser inquiries" },
  { href: "#connect-plates", label: "Connect Plates" },
  { href: "/admin/documents", label: "Agreements and documents" },
  { href: "/admin/billing-setup", label: "Billing configuration" },
  { href: "/admin/sandbox", label: "Square sandbox verification" },
  { href: "#screen-hosts", label: "Screen hosts" },
];

function Metrics({ data }: { data: OwnerOverview }) {
  return (
    <dl aria-label="Business activity totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4 sm:gap-4">
      {[
        { label: "Merchant accounts", value: data.merchants.length },
        { label: "Advertisement requests", value: data.stats.adRequests },
        { label: "Active enrollments", value: data.enrollments.filter(enrollment => enrollment.status === "active").length },
        { label: "Merchant documents", value: data.stats.documents },
        { label: "Confirmed hosts", value: data.hosts.filter(host => host.signed_at).length },
        { label: "Hosts with installation recorded", value: data.hosts.filter(host => host.installed_at).length },
        { label: "Active host locations", value: data.hosts.filter(host => host.active).length },
        { label: "Active subscriptions on record", value: data.billing.filter(record => record.square_subscription_status?.toUpperCase() === "ACTIVE").length },
      ].map(({ label, value }) => (
        <div className="portal-panel p-4 sm:p-6" key={label}>
          <dt className="portal-muted text-sm font-medium">{label}</dt>
          <dd className="mt-2 text-3xl font-semibold tabular-nums sm:text-4xl">{number.format(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function WorkQueues({ data }: { data: OwnerOverview }) {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
      <section className="portal-panel p-5 sm:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Advertising pipeline</h2>
          <Link href="/admin/ad-requests" className="portal-button">All ad requests</Link>
        </div>
        <ul className="grid grid-cols-2 gap-2 xl:grid-cols-4 sm:gap-3">
          {AD_STATUSES.map(status => (
            <li key={status}>
              <Link
                href={`/admin/ad-requests?status=${encodeURIComponent(status)}`}
                className="flex h-full min-h-24 flex-col justify-between gap-2 rounded-xl border border-slate-700 bg-slate-950/40 p-3 hover:border-blue-400/75 hover:bg-blue-950 sm:p-4"
              >
                <span className="portal-muted text-sm">{stageLabels[status]}</span>
                <span className="flex items-center justify-between gap-2 text-2xl font-semibold tabular-nums">
                  {number.format(data.adCounts[status])}
                  <span className="text-base text-blue-300" aria-hidden="true">→</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <section className="portal-panel p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Management tools</h2>
        <ul className="mt-3 divide-y divide-slate-700/80">
          {managementLinks.map(({ href, label }) => (
            <li key={href}>
              <Link className="flex items-center justify-between gap-3 py-2.5 text-sm font-medium text-blue-200 hover:text-white" href={href}>
                {label}<span aria-hidden="true">→</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function MerchantDirectory({ data, workingOn, onReconcile, onActivate }: {
  data: OwnerOverview;
  workingOn: string | null;
  onReconcile: (enrollmentId: string) => void;
  onActivate: (event: FormEvent<HTMLFormElement>, enrollmentId: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(12);
  const query = search.trim().toLowerCase();
  const matches = data.merchants.filter(merchant => [merchant.business_name, merchant.contact_name, merchant.email, merchant.phone]
    .some(value => value?.toLowerCase().includes(query)));

  return (
    <section className="portal-panel scroll-mt-4 p-5 sm:p-6" id="merchants">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Merchant directory</h2>
          <p className="portal-muted mt-1 text-sm">Find a business to view its contact, enrollment, and subscription information.</p>
        </div>
        <label className="w-full max-w-sm text-sm font-medium">
          Search merchants
          <input type="search" className="portal-field mt-2" value={search} placeholder="Business, contact, email, or phone" onChange={event => { setSearch(event.currentTarget.value); setLimit(12); }} />
        </label>
      </div>
      {!matches.length && <p className="portal-muted rounded-xl border border-dashed border-slate-600 p-5 text-sm">{data.merchants.length ? "No merchants match your search." : "No merchant accounts have been created."}</p>}
      {!!matches.length && (
        <div className="divide-y divide-slate-700 rounded-xl border border-slate-700 bg-slate-950/35">
          {matches.slice(0, limit).map(merchant => {
            const enrollments = data.enrollments.filter(enrollment => enrollment.merchant_id === merchant.id);
            const plate = data.plates.find(record => record.user_id === merchant.user_id);

            return (
              <details className="group" key={merchant.id}>
                <summary className="grid cursor-pointer list-none grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 p-4 transition hover:bg-slate-900/70 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,.65fr)_auto] [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0 break-words font-semibold">{merchant.business_name}</span>
                  <span className="portal-muted order-3 min-w-0 break-words text-sm md:order-0">{merchant.email}</span>
                  <span className="portal-muted order-4 text-sm md:order-0">{merchant.onboarding_status}</span>
                  <span className="rounded-lg bg-blue-950 px-2 py-1 text-blue-200 group-open:rotate-180" aria-hidden="true">⌄</span>
                </summary>
                <div className="space-y-4 border-t border-slate-700 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="portal-muted text-sm">{[merchant.contact_name, merchant.email, merchant.phone].filter(Boolean).join(" · ")}</p>
                    {plate && <Link href={`/biz/${encodeURIComponent(plate.slug)}`} target="_blank" rel="noopener noreferrer" className="portal-button">Open Connect Plate <span aria-hidden="true">↗</span></Link>}
                  </div>
                  {!enrollments.length && <p className="portal-muted text-sm">No advertising enrollment recorded.</p>}
                  {enrollments.map(enrollment => {
                    const billing = data.billing.find(record => record.enrollment_id === enrollment.id);
                    const ads = data.eligibleAds.filter(ad => ad.user_id === enrollment.user_id);
                    const canActivate = data.recurringEnabled && !!billing?.consent_at && !billing.cancellation_requested_at && ads.length > 0;
                    return (
                      <div className="rounded-xl border border-slate-700 bg-slate-950/40 p-4" key={enrollment.id}>
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div>
                            <p className="font-semibold">{enrollmentLabels[enrollment.status] ?? enrollment.status.replaceAll("_", " ")}</p>
                            <p className="portal-muted mt-1 text-sm">{currency.format(enrollment.amount_cents / 100)} · Square {enrollment.square_environment}</p>
                          </div>
                          <button className="portal-button" type="button" disabled={!!workingOn} onClick={() => onReconcile(enrollment.id)}>
                            {workingOn === `payment:${enrollment.id}` ? "Refreshing payment…" : "Refresh payment from Square"}
                          </button>
                        </div>
                        <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
                          <div><dt className="portal-muted">Autopay</dt><dd>{billing?.cancellation_requested_at ? "Cancellation requested" : billing?.consent_at ? ["Authorized", billing.card_last_four ? `card ending in ${billing.card_last_four}` : null].filter(Boolean).join(" · ") : "Not authorized"}</dd></div>
                          <div><dt className="portal-muted">Subscription</dt><dd>{billing?.square_subscription_status?.replaceAll("_", " ").toLowerCase() ?? "No subscription recorded"}</dd></div>
                          <div><dt className="portal-muted">First renewal</dt><dd>{billing?.renewal_start_date ?? "Unscheduled"}</dd></div>
                        </dl>
                        {enrollment.status === "paid_pending_launch" && (
                          <form className="mt-4 space-y-3 border-t border-slate-700 pt-4" onSubmit={event => onActivate(event, enrollment.id)}>
                            <label className="block max-w-lg text-sm font-medium">Approved advertisement
                              <select className="portal-field mt-2" name="adRequestId" required disabled={!ads.length} defaultValue="">
                                <option value="">{ads.length ? "Select approved creative" : "No eligible creative"}</option>
                                {ads.map(ad => <option key={ad.id} value={ad.id}>{ad.promotion_title ?? "Untitled advertisement"}</option>)}
                              </select>
                            </label>
                            <label className="flex items-start gap-2 text-sm"><input className="mt-1 accent-blue-500" type="checkbox" required name="confirmAdLive" /> This ad is live at every contracted host.</label>
                            <button className="portal-button portal-button-primary" disabled={!!workingOn || !canActivate} type="submit">
                              {workingOn === `activation:${enrollment.id}` ? "Activating service…" : "Activate service and schedule renewal"}
                            </button>
                          </form>
                        )}
                      </div>
                    );
                  })}
                </div>
              </details>
            );
          })}
        </div>
      )}
      {matches.length > limit && <button type="button" className="portal-button mt-4" onClick={() => setLimit(value => value + 12)}>Show more merchants</button>}
    </section>
  );
}

function ConnectPlates({ data }: { data: OwnerOverview }) {
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(12);
  const query = search.trim().toLowerCase();
  const plates = data.plates.filter(plate => [plate.business_display_name, plate.slug].some(value => value.toLowerCase().includes(query)));

  return (
    <section className="portal-panel scroll-mt-4 space-y-5 p-5 sm:p-6" id="connect-plates">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Connect Plates</h2>
          <p className="portal-muted mt-1 text-sm">Recorded viewing and link activity across all businesses.</p>
        </div>
        <label className="w-full max-w-sm text-sm font-medium">Search Connect Plates
          <input type="search" className="portal-field mt-2" value={search} placeholder="Business or page address" onChange={event => { setSearch(event.currentTarget.value); setLimit(12); }} />
        </label>
      </div>
      <dl className="flex flex-wrap gap-x-8 gap-y-4 rounded-xl border border-slate-700 bg-slate-950/35 p-4">
        {[
          { label: "Connect Plates", value: data.plates.length },
          { label: "All-time page views", value: data.stats.pageViews },
          { label: "All-time link clicks", value: data.stats.linkClicks },
        ].map(({ label, value }) => (
          <div key={label}><dt className="portal-muted text-sm">{label}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">{number.format(value)}</dd></div>
        ))}
      </dl>
      {!plates.length ? (
        <p className="portal-muted rounded-xl border border-dashed border-slate-600 p-5 text-sm">{data.plates.length ? "No Connect Plates match your search." : "No Connect Plates have been set up."}</p>
      ) : (
        <ul className="divide-y divide-slate-700/80">
          {plates.slice(0, limit).map(plate => (
            <li className="flex flex-wrap items-center justify-between gap-2 py-3" key={plate.id}>
              <span className="min-w-0 break-words font-medium">{plate.business_display_name}</span>
              <Link className="text-sm font-semibold text-blue-300 hover:underline" href={`/biz/${encodeURIComponent(plate.slug)}`} target="_blank" rel="noopener noreferrer">Open public page <span aria-hidden="true">↗</span></Link>
            </li>
          ))}
        </ul>
      )}
      {plates.length > limit && <button type="button" className="portal-button" onClick={() => setLimit(value => value + 12)}>Show more Connect Plates</button>}
    </section>
  );
}

function ScreenHosts({ hosts, workingOn, onSave }: {
  hosts: OwnerOverview["hosts"];
  workingOn: string | null;
  onSave: (event: FormEvent<HTMLFormElement>, hostId: string) => void;
}) {
  return (
    <section id="screen-hosts" className="portal-panel scroll-mt-4 p-5 sm:p-6">
      <h2 className="text-xl font-semibold">Screen hosts</h2>
      <p className="portal-muted mt-1 mb-5 text-sm">Record signed host agreements and installation status before activating advertiser service.</p>
      {!hosts.length && <p className="portal-muted rounded-xl border border-dashed border-slate-600 p-5 text-sm">No screen hosts have been added.</p>}
      <div className="space-y-3">
        {hosts.map(host => (
          <details key={host.id} className="rounded-xl border border-slate-700 bg-slate-950/35">
            <summary className="cursor-pointer p-4 font-semibold">
              {host.display_name}
              <span className="portal-muted mt-1 block text-sm font-normal sm:ml-3 sm:inline">{host.signed_at ? "Agreement recorded" : "Agreement pending"} · {host.active && host.installed_at ? "Installed" : "Installation pending"}</span>
            </summary>
            <form className="grid gap-4 border-t border-slate-700 p-4 sm:grid-cols-2" onSubmit={event => onSave(event, host.id)}>
              <label className="text-sm font-medium">Host legal entity<input className="portal-field mt-2" name="legalName" defaultValue={host.legal_name ?? ""} required maxLength={200} /></label>
              <label className="text-sm font-medium">Installation address<input className="portal-field mt-2" name="address" defaultValue={host.address ?? ""} required maxLength={500} /></label>
              <label className="text-sm font-medium sm:col-span-2">Signed agreement<input className="portal-field mt-2 max-w-lg" type="file" name="agreement" required accept="application/pdf,image/jpeg,image/png" /><span className="portal-muted mt-2 block text-xs">PDF, JPG, or PNG up to 10 MB</span></label>
              <label className="flex items-start gap-2 text-sm sm:col-span-2"><input className="mt-1 accent-blue-500" type="checkbox" name="confirmSigned" required /> I verified the agreement is signed by the authorized host and Hometown Perks.</label>
              <label className="flex items-start gap-2 text-sm sm:col-span-2"><input className="mt-1 accent-blue-500" type="checkbox" name="confirmInstalled" defaultChecked={!!host.installed_at} /> The screen is installed and operating at this location.</label>
              <button type="submit" className="portal-button portal-button-primary justify-self-start sm:col-span-2" disabled={!!workingOn}>{workingOn === `host:${host.id}` ? "Recording agreement…" : "Record agreement and installation status"}</button>
            </form>
          </details>
        ))}
      </div>
    </section>
  );
}

export default function OwnerDashboard() {
  const [data, setData] = useState<OwnerOverview | null>(null);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [workingOn, setWorkingOn] = useState<string | null>(null);
  const [activation, setActivation] = useState<Activation | null>(null);
  const activationDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    ownerRequest<OwnerOverview>("/api/admin/overview", { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) {
        setData(result);
        setLoadState("ready");
      }
    }).catch(error => {
      if (controller.signal.aborted) return;
      const status = error instanceof OwnerRequestError ? error.status : 0;
      setLoadState(status === 401 ? "signed-out" : status === 403 ? "denied" : "error");
    });
    return () => controller.abort();
  }, [attempt]);

  async function runAction(key: string, action: () => Promise<string>) {
    setWorkingOn(key);
    setNotice(null);
    try {
      const message = await action();
      try {
        setData(await ownerRequest<OwnerOverview>("/api/admin/overview"));
        setNotice({ type: "success", message });
      } catch {
        setNotice({ type: "success", message: `${message} Reload the dashboard to refresh the displayed records.` });
      }
    } catch (error) {
      setNotice({ type: "error", message: error instanceof OwnerRequestError ? error.message : "Unable to complete the request. Please try again." });
    } finally {
      setWorkingOn(null);
    }
  }

  function saveHost(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    if (workingOn) return;
    const fields = new FormData(event.currentTarget);
    const file = fields.get("agreement");
    if (!(file instanceof File) || !file.size || file.size > 10 * 1024 * 1024 || !["application/pdf", "image/jpeg", "image/png"].includes(file.type)) {
      setNotice({ type: "error", message: "Choose a signed PDF, JPG, or PNG agreement up to 10 MB." });
      return;
    }
    void runAction(`host:${id}`, async () => {
      const filename = file.name.replace(/[^a-zA-Z0-9.-]/g, "_").slice(0, 160);
      const signedPath = `${id}/${crypto.randomUUID()}-${filename}`;
      const { error } = await getSupabase().storage.from("host-agreements").upload(signedPath, file);
      if (error) throw new OwnerRequestError("The host agreement could not be uploaded. Try again with a PDF, JPG, or PNG up to 10 MB.", 400);
      await ownerRequest("/api/admin/hosts", { body: {
        id, signedPath, legalName: fields.get("legalName"), address: fields.get("address"),
        confirmSigned: fields.get("confirmSigned") === "on", confirmInstalled: fields.get("confirmInstalled") === "on",
      } });
      return "Signed host agreement recorded.";
    });
  }

  function reconcile(enrollmentId: string) {
    if (workingOn) return;
    void runAction(`payment:${enrollmentId}`, async () => {
      await ownerRequest("/api/admin/reconcile", { body: { enrollmentId } });
      return "Payment records refreshed from Square.";
    });
  }

  function requestActivation(event: FormEvent<HTMLFormElement>, enrollmentId: string) {
    event.preventDefault();
    if (workingOn) return;
    const fields = new FormData(event.currentTarget);
    setActivation({ enrollmentId, adRequestId: fields.get("adRequestId"), confirmAdLive: fields.get("confirmAdLive") === "on" });
    activationDialog.current?.showModal();
  }

  function confirmActivation() {
    if (!activation || workingOn) return;
    const body = activation;
    activationDialog.current?.close();
    void runAction(`activation:${body.enrollmentId}`, async () => {
      const result = await ownerRequest<{ firstRenewalDate: string }>("/api/admin/activate", { body });
      return `Service activation recorded. First renewal is ${result.firstRenewalDate}.`;
    });
  }

  return (
    <main className="portal-workspace">
      <div className="portal-container space-y-6 sm:space-y-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="portal-heading">Owner dashboard</h1>
            <p className="portal-muted mt-2 text-lg">Advertising, merchants, and screen operations.</p>
          </div>
          {data && <Link className="portal-button portal-button-primary" href="/admin/ad-requests">Review ad requests</Link>}
        </header>

        {loadState === "loading" && <section role="status" className="portal-panel p-5 text-blue-100">Checking owner access…</section>}
        {loadState === "signed-out" && <section role="alert" className="portal-panel space-y-4 p-5"><p>Sign in with your Hometown Perks owner account.</p><Link href="/login" className="portal-button portal-button-primary">Sign in</Link></section>}
        {loadState === "denied" && <section role="alert" className="portal-panel space-y-4 p-5"><p>Owner access required.</p><Link href="/dashboard" className="portal-button">Merchant dashboard</Link></section>}
        {loadState === "error" && <section role="alert" className="portal-panel space-y-4 p-5"><p>Unable to load merchant management.</p><button type="button" className="portal-button" onClick={() => { setLoadState("loading"); setAttempt(value => value + 1); }}>Retry</button></section>}

        {data && (
          <>
            <Metrics data={data} />
            <WorkQueues data={data} />
            <section className="portal-panel space-y-3 p-5 sm:p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="text-xl font-semibold">Recent activity</h2>
                <Link href="/admin/ad-requests?status=Changes%20Requested" className="text-sm font-semibold text-blue-300">
                  Revisions awaiting attention ({data.adCounts["Changes Requested"]})
                </Link>
              </div>
              {data.activity.length ? <ul className="divide-y divide-slate-700">
                {data.activity.map(item => <li key={item.key} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
                  <Link href={item.href} className="text-blue-200 hover:underline">{item.label}</Link>
                  <time className="portal-muted text-sm" dateTime={item.at}>{new Date(item.at).toLocaleString()}</time>
                </li>)}
              </ul> : <p className="portal-muted">No recent account or advertising activity.</p>}
            </section>
            <section className="portal-panel flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6" aria-label="Billing availability">
              <div className="flex flex-wrap gap-x-8 gap-y-3">
                <p><span className="portal-muted mr-2 text-sm">Paid enrollment</span><strong>{data.enrollmentOpen ? "Open" : "Closed"}</strong></p>
                <p><span className="portal-muted mr-2 text-sm">Monthly billing activation</span><strong>{data.recurringEnabled ? "Enabled" : "Closed"}</strong></p>
              </div>
              <Link className="font-semibold text-blue-300 hover:underline" href="#merchants">View merchant enrollments</Link>
            </section>
            {(data.initialPayments.sandbox.count > 0 || data.initialPayments.production.count > 0) && <section className="portal-panel space-y-2 p-5 sm:p-6">
              <h2 className="text-xl font-semibold">Recorded initial payments</h2>
              <p className="portal-muted text-sm">Completed initial payments less recorded refunds, by environment.</p>
              {(["production", "sandbox"] as const).filter(environment => data.initialPayments[environment].count > 0).map(environment => (
                <p key={environment}><strong>{environment === "sandbox" ? "Square Sandbox" : "Production"}</strong> · {new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(data.initialPayments[environment].netCents / 100)}</p>
              ))}
            </section>}
            <MerchantDirectory data={data} workingOn={workingOn} onReconcile={reconcile} onActivate={requestActivation} />
            <ConnectPlates data={data} />
            <ScreenHosts hosts={data.hosts} workingOn={workingOn} onSave={saveHost} />
          </>
        )}
      </div>

      {notice && (
        <section className="portal-panel fixed inset-x-4 bottom-4 z-10 flex items-center justify-between gap-4 p-4 shadow-xl sm:left-auto sm:max-w-md" role={notice.type === "error" ? "alert" : "status"}>
          <p className={notice.type === "error" ? "text-red-200" : "text-emerald-200"}>{notice.message}</p>
          <button className="portal-button" type="button" onClick={() => setNotice(null)}>Dismiss</button>
        </section>
      )}

      <dialog ref={activationDialog} onClose={() => setActivation(null)} aria-labelledby="activation-title" aria-describedby="activation-description" className="portal-panel m-auto w-[min(92vw,32rem)] p-5 backdrop:bg-slate-950/75 sm:p-7">
        <h2 id="activation-title" className="text-xl font-semibold">Activate advertising service?</h2>
        <p id="activation-description" className="portal-muted mt-3">Confirm the approved advertisement is live at every contracted location. Activating starts the prepaid service period and schedules the $149 monthly renewal after 30 days.</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" className="portal-button" onClick={() => activationDialog.current?.close()}>Cancel</button>
          <button type="button" className="portal-button portal-button-primary" onClick={confirmActivation}>Confirm activation</button>
        </div>
      </dialog>
    </main>
  );
}
