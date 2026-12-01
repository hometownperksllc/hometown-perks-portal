import type { AdStatus } from "./ad-workflow";

export type OwnerOverview = {
  initialPayments: Record<"sandbox" | "production", { count: number; netCents: number }>;
  activity: { key: string; label: string; at: string; href: string }[];
  merchants: {
    id: string;
    user_id: string;
    business_name: string;
    contact_name: string | null;
    email: string;
    phone: string | null;
    onboarding_status: string;
    created_at: string;
  }[];
  enrollments: {
    id: string;
    user_id: string;
    merchant_id: string;
    status: string;
    amount_cents: number;
    square_environment: string;
  }[];
  hosts: {
    id: string;
    display_name: string;
    legal_name: string | null;
    address: string | null;
    signed_at: string | null;
    installed_at: string | null;
    active: boolean;
  }[];
  eligibleAds: { id: string; user_id: string; promotion_title: string | null }[];
  billing: {
    enrollment_id: string;
    card_last_four: string | null;
    consent_at: string | null;
    cancellation_requested_at: string | null;
    renewal_start_date: string | null;
    square_subscription_status: string | null;
  }[];
  plates: {
    id: string;
    user_id: string;
    slug: string;
    business_display_name: string;
    status: string;
  }[];
  adCounts: Record<AdStatus, number>;
  stats: { adRequests: number; pageViews: number; linkClicks: number; documents: number };
  enrollmentOpen: boolean;
  recurringEnabled: boolean;
};
