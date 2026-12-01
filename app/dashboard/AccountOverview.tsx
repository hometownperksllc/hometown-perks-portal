"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Overview = {
  businessName: string | null;
  enrollmentStatus: string | null;
  isOwner: boolean;
  plateSlug: string | null;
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

        const response = await fetch("/api/merchant/overview", {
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
  }, [analytics, attempt, router]);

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
            {hasAnalytics ? (
              <>
                <Statistics heading="Recorded activity" stats={analyticsStats} />
                <p className="portal-muted max-w-2xl text-sm">All-time activity for your business. Page views and link clicks can include repeat visits and automated traffic and exclude screen-ad impressions.</p>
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
