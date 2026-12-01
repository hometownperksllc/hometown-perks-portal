"use client";

import Link from "next/link";
import { isDevelopmentPortal } from "@/lib/portal-environment";
import { analyticsPeriod, recentAnalyticsDates } from "@/lib/analytics-period";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Overview = {
  businessName: string | null;
  enrollmentStatus: string | null;
  isOwner: boolean;
  plateSlug: string | null;
  recent: { id: string; promotion_title: string | null; status: string; created_at: string }[];
  review: { id: string; promotion_title: string | null }[];
  previousClicks: number | null;
  counts: {
    requests: number;
    approved: number;
    running: number;
    views: number;
    website: number;
    facebook: number;
    instagram: number;
    reviews: number;
    phone: number;
  };
};

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: Overview };

const enrollmentLabels: Record<string, string> = {
  awaiting_payment: "Awaiting payment",
  paid_pending_launch: "Paid · awaiting launch",
  active: "Active",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
};

const formatter = new Intl.NumberFormat("en-US");

function Statistics({ stats, heading }: {stats: { label: string; value: number }[]; heading: string }) {
  return (
    <section aria-label={heading}>
      <h2 className="mb-4 text-xl font-semibold">{heading}</h2>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 sm:gap-4">
        {stats.map(({ label, value }) => (
          <div className="portal-panel p-4 sm:p-5" key={label}>
            <dt className="portal-muted text-sm font-medium">{label}</dt>
            <dd className="mt-2 text-3xl font-semibold tabular-nums sm:text-4xl">{formatter.format(value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export default function AccountOverview({ analytics = false }: { analytics?: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const [range, setRange] = useState({ from: "", to: "" });
  const [periodOption, setPeriodOption] = useState("all");
  const [manualDates, setManualDates] = useState({ from: "", to: "" });
  const [rangeError, setRangeError] = useState("");
  const [refreshedAt, setRefreshedAt] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const { data: { session } } = await getSupabase().auth.getSession();
        if (controller.signal.aborted) return;
        if (!session) {
          router.replace("/login");
          return;
        }

        const response = await fetch("/api/merchant/overview" + (analytics && range.from ? `?${new URLSearchParams(range)}` : ""), {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store",
          signal: controller.signal,
        });
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          router.replace("/login");
          return;
        }
        if (!response.ok) {
          setState({ status: "error", message: result.error ?? "Account data unavailable." });
          return;
        }
        const data = result as Overview;
        if (data.isOwner && !analytics) {
          router.replace("/admin");
          return;
        }
        setState({ status: "ready", data });
        if (analytics) setRefreshedAt(new Date().toLocaleString());
      } catch {
        if (!controller.signal.aborted) {
          setState({ status: "error", message: "Account data could not be loaded. Please try again." });
        }
      } finally {
        if (!controller.signal.aborted) setRefreshing(false);
      }
    }

    void load();
    return () => controller.abort();
  }, [analytics, attempt, range, router]);

  const data = state.status === "ready" ? state.data : null;
  const plateHref = data?.plateSlug ? `/biz/${encodeURIComponent(data.plateSlug)}` : null;
  const plateEditorHref = plateHref ? "/edit-connect-plate" : "/connect-plate";
  const analyticsStats = data && analytics ? [
    { label: "Page views", value: data.counts.views },
    { label: "Website clicks", value: data.counts.website },
    { label: "Review link clicks", value: data.counts.reviews },
    { label: "Facebook clicks", value: data.counts.facebook },
    { label: "Instagram clicks", value: data.counts.instagram },
    { label: "Phone link clicks", value: data.counts.phone },
  ] : null;
  const clicks = analyticsStats?.slice(1).reduce((total, item) => total + item.value, 0) ?? 0;
  function exportAnalytics() {
    if (!analyticsStats) return;
    const csv = ["Metric,Count", ...analyticsStats.map(stat => `${stat.label},${stat.value}`), `Total link clicks,${clicks}`];
    if (data?.previousClicks != null) csv.push(`Previous period link clicks,${data.previousClicks}`);
    const url = URL.createObjectURL(new Blob([csv.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `connect-plate-${range.from ? range.from + "-to-" + range.to : "all-time"}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const hasAnalytics = !!analyticsStats && (!!plateHref || analyticsStats.some(stat => stat.value > 0));
  const plateActions = (
    <div className="flex flex-wrap gap-2">
      <Link href={plateEditorHref} className="portal-button">{plateHref ? "Edit Connect Plate" : "Set up Connect Plate"}</Link>
      {plateHref && <Link href={plateHref} className="portal-button" target="_blank" rel="noopener noreferrer">Open public page <span aria-hidden="true">↗</span></Link>}
      {hasAnalytics && (
        <button className="portal-button" disabled={refreshing} onClick={() => { setRefreshing(true); setAttempt(value => value + 1); }}>
          {refreshing ? "Refreshing…" : "Refresh analytics"}
        </button>
      )}
    </div>
  );

  return (
    <main className="portal-workspace">
      <div className="portal-container space-y-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="portal-heading">{analytics ? "Connect Plate analytics" : "Merchant dashboard"}</h1>
            {data?.businessName && <p className="portal-muted mt-2 text-lg">{data.businessName}</p>}
          </div>
          {data && (analytics ? plateActions : (
            <Link href="/ad-request" className="portal-button portal-button-primary">Submit ad request</Link>
          ))}
        </header>

        {state.status === "loading" && (
          <section className="portal-panel p-5 sm:p-7" role="status">
            <p className="portal-muted">Loading your account…</p>
          </section>
        )}

        {state.status === "error" && (
          <section className="portal-panel space-y-4 p-5 sm:p-7" role="alert">
            <p>{state.message}</p>
            <button className="portal-button" onClick={() => { setState({ status: "loading" }); setAttempt(value => value + 1); }}>Retry</button>
          </section>
        )}

        {data && analyticsStats && (
          <>
            {(hasAnalytics || range.from) && <form className="portal-panel flex flex-wrap items-end gap-3 p-4" onSubmit={event => {
              event.preventDefault();
              const next = periodOption === "custom" ? manualDates : periodOption === "all" ? {from:"",to:""} : recentAnalyticsDates(Number(periodOption));
              if (periodOption === "custom" && !analyticsPeriod(next.from, next.to)) {
                setRangeError("Enter a date range of up to one year.");
                return;
              }
              setRangeError("");
              setState({ status: "loading" });
              setRange({ ...next });
            }}>
              <label className="text-sm">Date range<select className="portal-field mt-1" value={periodOption} onChange={event => setPeriodOption(event.target.value)}>
                <option value="all">All time</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="custom">Custom</option>
              </select></label>
              {periodOption === "custom" && <>
                <label className="text-sm">Start date (UTC)<input className="portal-field mt-1" type="date" required value={manualDates.from} onChange={event => setManualDates({...manualDates,from:event.target.value})} /></label>
                <label className="text-sm">End date (UTC)<input className="portal-field mt-1" type="date" required value={manualDates.to} onChange={event => setManualDates({...manualDates,to:event.target.value})} /></label>
              </>}
              <button className="portal-button">Apply range</button>
              {rangeError && <p role="alert" className="text-rose-200">{rangeError}</p>}
            </form>}
            {hasAnalytics ? (
              <>
                <Statistics heading="Recorded activity" stats={analyticsStats} />
                <section className="portal-panel space-y-3 p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-xl font-semibold">Link performance</h2>
                    <button type="button" className="portal-button" onClick={exportAnalytics}>Download CSV</button>
                  </div>
                  <p>{clicks} total link clicks{data.previousClicks != null ? ` · ${data.previousClicks} in the previous period` : ""}</p>
                  <ul className="space-y-2">{analyticsStats.slice(1).map(({label,value}) => <li key={label} className="flex flex-wrap items-center gap-x-3">
                    <span className="w-40">{label}</span><meter aria-label={label} min={0} max={Math.max(1,clicks)} value={value} className="w-32" /><span>{value}</span>
                  </li>)}</ul>
                  <p className="portal-muted text-sm">{range.from ? `${range.from} to ${range.to} UTC` : "All time"} · refreshed {refreshedAt}</p>
                </section>
                <p className="portal-muted max-w-2xl text-sm">Recorded activity for your business. Page views and link clicks can include repeat visits and automated traffic and exclude screen-ad impressions.</p>
              </>
            ) : (
              <section className="portal-panel space-y-2 p-5 sm:p-7">
                <h2 className="text-xl font-semibold">Your Connect Plate is unpublished</h2>
                <p className="portal-muted">Publish your page to start recording visits and link clicks.</p>
              </section>
            )}
            {data.isOwner && <Link className="portal-button" href="/admin">Owner dashboard</Link>}
          </>
        )}

        {data && !analytics && (
          <>
            <section className="portal-panel space-y-3 p-5 sm:p-6">
              <h2 className="text-xl font-semibold">Action required</h2>
              {data.review.length ? <ul className="space-y-2">
                {data.review.map(ad => <li key={ad.id}><Link className="text-blue-200 hover:underline" href={`/ad-timeline#request-${ad.id}`}>Review proof · {ad.promotion_title || "Advertisement request"}</Link></li>)}
              </ul> : <p className="portal-muted">No proofs are waiting for your review.</p>}
            </section>
            {data.recent.length > 0 && <section className="portal-panel space-y-3 p-5 sm:p-6">
              <h2 className="text-xl font-semibold">Recent advertisement requests</h2>
              <ul className="divide-y divide-slate-700">
                {data.recent.map(ad => <li key={ad.id} className="flex flex-wrap justify-between gap-2 py-2">
                  <Link className="text-blue-200 hover:underline" href={`/ad-timeline#request-${ad.id}`}>{ad.promotion_title || "Advertisement request"}</Link>
                  <span className="portal-muted text-sm">{ad.status} · {new Date(ad.created_at).toLocaleDateString()}</span>
                </li>)}
              </ul>
            </section>}
            <section className="portal-panel flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
              <h2 className="text-xl font-semibold">Account and support</h2>
              <div className="flex flex-wrap gap-2">
                <Link href="/forgot-password" className="portal-button">Manage password</Link>
                {!isDevelopmentPortal() && <a href="mailto:michael@hometownperksusa.com" className="portal-button">Contact support</a>}
              </div>
            </section>
            <Statistics heading="Advertising activity" stats={[
              { label: "Ad requests", value: data.counts.requests },
              { label: "Approved ads", value: data.counts.approved },
              { label: "Running ads", value: data.counts.running },
            ]} />
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
              <section className="portal-panel space-y-4 p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xl font-semibold">Connect Plate</h2>
                  {plateHref && <Link className="font-semibold text-blue-300 hover:underline" href="/analytics">View analytics</Link>}
                </div>
                {plateHref ? (
                  <dl className="grid grid-cols-3 gap-3 border-y border-slate-700 py-4">
                    {[
                      ["Page views", data.counts.views],
                      ["Website clicks", data.counts.website],
                      ["Review clicks", data.counts.reviews],
                    ].map(([label, value]) => (
                      <div key={label}>
                        <dt className="portal-muted text-xs sm:text-sm">{label}</dt>
                        <dd className="mt-1 text-2xl font-semibold tabular-nums">{formatter.format(Number(value))}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="portal-muted">Create a page that puts your business links and customer reviews within reach.</p>
                )}
                {plateActions}
              </section>
              <section className="portal-panel space-y-4 p-5 sm:p-6">
                <h2 className="text-xl font-semibold">Advertising enrollment</h2>
                <p className="inline-flex rounded-full border border-blue-400/30 bg-blue-950 px-3 py-1.5 text-sm font-medium text-blue-100">
                  {data.enrollmentStatus ? enrollmentLabels[data.enrollmentStatus] ?? data.enrollmentStatus.replaceAll("_", " ") : "No paid enrollment"}
                </p>
                <p className="portal-muted">View payment information and manage your renewal preferences.</p>
                <Link className="portal-button" href="/billing">Manage billing</Link>
              </section>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <section className="portal-panel p-5 sm:p-6">
                <h2 className="text-lg font-semibold">Advertisement timeline</h2>
                <p className="portal-muted mt-2 mb-4">Track your requests and review proofs when they’re ready.</p>
                <Link className="portal-button" href="/ad-timeline">Review ad timeline</Link>
              </section>
              <section className="portal-panel p-5 sm:p-6">
                <h2 className="text-lg font-semibold">Agreements and documents</h2>
                <p className="portal-muted mt-2 mb-4">Open or download the documents shared with your business.</p>
                <Link className="portal-button" href="/documents">View documents</Link>
              </section>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
