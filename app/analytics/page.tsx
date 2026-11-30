import type { Metadata } from "next";
import AccountOverview from "../dashboard/AccountOverview";

export const metadata: Metadata = { title: "Connect Plate Analytics" };

export default function AnalyticsPage() {
  return <AccountOverview analytics />;
}
