import type { Metadata } from "next";
import OwnerDashboard from "./OwnerDashboard";

export const metadata: Metadata = { title: "Owner Dashboard" };

export default function AdminPage() {
  return <OwnerDashboard />;
}
