import type { Metadata } from "next";
import AccountOverview from "./AccountOverview";

export const metadata: Metadata = { title: "Merchant Dashboard" };

export default function DashboardPage() {
  return <AccountOverview />;
}
