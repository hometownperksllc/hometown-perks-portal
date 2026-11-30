import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "Submit an ad request" };

export default function AdRequestLayout({ children }: { children: ReactNode }) {
  return children;
}
