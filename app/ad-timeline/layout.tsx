import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "Ad design timeline" };

export default function AdTimelineLayout({ children }: { children: ReactNode }) {
  return children;
}
