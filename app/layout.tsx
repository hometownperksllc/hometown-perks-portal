import { isDevelopmentPortal } from "@/lib/portal-environment";
import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import PortalNavigation from "./components/PortalNavigation";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Hometown Perks Merchant Portal",
    template: "%s | Hometown Perks",
  },
  description: "Manage your Hometown Perks advertising, Connect Plate, agreements, and billing.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {isDevelopmentPortal() && <p className="bg-blue-950 px-4 py-2 text-center text-sm font-medium text-blue-100">Development · Test accounts and data</p>}
        <PortalNavigation />
        {children}
      </body>
    </html>
  );
}
