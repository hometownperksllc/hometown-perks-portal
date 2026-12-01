import type { Metadata } from "next";
import SandboxVerification from "./SandboxVerification";

export const metadata: Metadata = { title: "Square Sandbox Verification" };

export default function SandboxPage() {
  return <SandboxVerification />;
}
