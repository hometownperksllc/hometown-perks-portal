import type { Metadata } from "next";
import BillingSetup from "./BillingSetup";

export const metadata: Metadata = { title: "Production Billing Setup" };

export default function BillingSetupPage() {
  return <BillingSetup />;
}
