import { AD_STATUSES, adStatus, isAdStatus, type AdStatus } from "@/lib/ad-workflow";
import { recurringEnabled } from "@/lib/billing/recurring";
import { adminFor, database, launchReady, squareCheckoutConfiguration } from "@/lib/billing/server";
import type { OwnerOverview } from "@/lib/owner-overview";

type PageQuery<T> = (start: number, end: number) => PromiseLike<{ data: T[] | null; error: unknown }>;

async function allRows<T>(page: PageQuery<T>): Promise<T[]> {
  const size = 200;
  const rows: T[] = [];
  for (let start = 0; ; start += size) {
    const { data, error } = await page(start, start + size - 1);
    if (error || !data) throw new Error("Owner directory is unavailable.");
    rows.push(...data);
    if (data.length < size) return rows;
  }
}

function exactCount(result: { count: number | null; error: unknown }): number {
  if (result.error || result.count === null) throw new Error("Owner activity totals are unavailable.");
  return result.count;
}

function availableEnrollment(config: Parameters<typeof launchReady>[0]) {
  if (!launchReady(config)) return false;
  try {
    squareCheckoutConfiguration();
    return true;
  } catch {
    return false;
  }
}

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    if (!await adminFor(request)) return Response.json({ error: "Owner access required." }, { status: 403, headers });
    const db = database();
    const count = (table: string) => db.from(table).select("id", { count: "exact", head: true });
    const [merchants, enrollments, config, hosts, ads, billing, plates, views, clicks, documents, payments] = await Promise.all([
      allRows((start, end) => db.from("merchants").select("id,user_id,business_name,contact_name,email,phone,onboarding_status,created_at")
        .order("business_name").order("id").range(start, end)),
      allRows((start, end) => db.from("paid_enrollments").select("id,user_id,merchant_id,status,amount_cents,square_environment")
        .order("id").range(start, end)),
      db.from("enrollment_settings").select("enabled,terms_version,terms_text,launch_deadline,confirmed_locations").eq("id", true).single(),
      allRows((start, end) => db.from("screen_hosts").select("id,display_name,legal_name,address,signed_at,installed_at,active")
        .order("display_name").order("id").range(start, end)),
      allRows((start, end) => db.from("ad_requests").select("id,user_id,promotion_title,status,merchant_approval_status,preview_url,created_at,approved_at")
        .order("id").range(start, end)),
      allRows((start, end) => db.from("enrollment_billing").select("enrollment_id,card_last_four,consent_at,cancellation_requested_at,renewal_start_date,square_subscription_status")
        .order("enrollment_id").range(start, end)),
      allRows((start, end) => db.from("connect_plate_setups").select("id,user_id,slug,business_display_name,status")
        .order("business_display_name").order("id").range(start, end)),
      count("connect_plate_scans"),
      count("connect_plate_link_clicks"),
      count("merchant_documents"),
      allRows((start, end) => db.from("merchant_payments").select("enrollment_id,amount_cents,refunded_cents")
        .eq("status", "COMPLETED").order("square_payment_id").range(start, end)),
    ]);
    if (config.error || !config.data) throw new Error("Enrollment settings are unavailable.");

    const adCounts = Object.fromEntries(AD_STATUSES.map(status => [status, 0])) as Record<AdStatus, number>;
    const eligibleAds: OwnerOverview["eligibleAds"] = [];
    for (const ad of ads) {
      const status = adStatus(ad);
      if (isAdStatus(status)) adCounts[status]++;
      if (ad.merchant_approval_status === "Approved" && ["Approved", "Scheduled", "Running"].includes(ad.status)) {
        eligibleAds.push({ id: ad.id, user_id: ad.user_id, promotion_title: ad.promotion_title });
      }
    }

    const merchantName = new Map(merchants.map(merchant => [merchant.user_id, merchant.business_name]));
    const activity: OwnerOverview["activity"] = merchants.filter(merchant => merchant.created_at).map(merchant => ({
      key: merchant.id, label: `Merchant registered · ${merchant.business_name}`, at: merchant.created_at, href: "#merchants",
    }));
    for (const ad of ads) {
      const name = ad.promotion_title || merchantName.get(ad.user_id) || "Advertisement";
      const href = `/admin/ad-requests?q=${encodeURIComponent(ad.id)}`;
      if (ad.created_at) activity.push({ key: `request-${ad.id}`, label: `Request submitted · ${name}`, at: ad.created_at, href });
      if (ad.approved_at) activity.push({ key: `approval-${ad.id}`, label: `Proof approved · ${name}`, at: ad.approved_at, href });
    }
    activity.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

    const enrollmentEnvironment = new Map<string, string>(enrollments.map(row => [row.id, row.square_environment]));
    const initialPayments = { sandbox: { count: 0, netCents: 0 }, production: { count: 0, netCents: 0 } };
    for (const payment of payments) {
      const environment = enrollmentEnvironment.get(payment.enrollment_id);
      if (environment !== "sandbox" && environment !== "production") continue;
      initialPayments[environment].count++;
      initialPayments[environment].netCents += payment.amount_cents - payment.refunded_cents;
    }

    const overview: OwnerOverview = {
      initialPayments,
      activity: activity.slice(0, 8),
      merchants,
      enrollments,
      hosts,
      eligibleAds,
      billing,
      plates,
      adCounts,
      stats: { adRequests: ads.length, pageViews: exactCount(views), linkClicks: exactCount(clicks), documents: exactCount(documents) },
      recurringEnabled: recurringEnabled(),
      enrollmentOpen: availableEnrollment(config.data),
    };
    return Response.json(overview, { headers });
  } catch {
    return Response.json({ error: "Unable to load merchant management." }, { status: 503, headers });
  }
}
