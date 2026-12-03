"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

const merchantLinks = [
  { href: "/dashboard", label: "Dashboard", paths: ["/dashboard"] },
  { href: "/ad-timeline", label: "Advertising", paths: ["/ad-timeline", "/ad-request"] },
  { href: "/connect-plate", label: "Connect Plate", paths: ["/connect-plate", "/edit-connect-plate", "/analytics"] },
  { href: "/billing", label: "Billing", paths: ["/billing", "/enroll", "/success"] },
  { href: "/notifications", label: "Notifications", paths: ["/notifications"] },
  { href: "/documents", label: "Documents", paths: ["/documents"] },
];

const ownerLinks = [
  { href: "/admin", label: "Dashboard", paths: ["/admin"] },
  { href: "/admin/ad-requests", label: "Advertising", paths: ["/admin/ad-requests"] },
  { href: "/admin/inquiries", label: "Inquiries", paths: ["/admin/inquiries"] },
  { href: "/admin/billing-setup", label: "Billing", paths: ["/admin/billing-setup", "/admin/sandbox"] },
  { href: "/admin/notifications", label: "Notifications", paths: ["/admin/notifications"] },
  { href: "/admin/documents", label: "Documents", paths: ["/admin/documents"] },
];

export default function PortalNavigation() {
  const pathname = usePathname();
  const owner = pathname === "/admin" || pathname.startsWith("/admin/");
  const visible = owner || merchantLinks.some(link => link.paths.includes(pathname));

  return visible ? <WorkspaceNavigation pathname={pathname} owner={owner} /> : null;
}

function WorkspaceNavigation({ pathname, owner }: { pathname: string; owner: boolean }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [message, setMessage] = useState("");
  const links = owner ? ownerLinks : merchantLinks;

  useEffect(() => {
    let currentUserId: string | undefined;
    try {
      const { data: { subscription } } = getSupabase().auth.onAuthStateChange((event, session) => {
        const nextUserId = session?.user.id;
        const accountChanged = currentUserId && nextUserId && currentUserId !== nextUserId;
        currentUserId = nextUserId;
        setSignedIn(Boolean(session));
        if (event === "SIGNED_OUT") window.location.replace("/login");
        else if (accountChanged) window.location.replace("/dashboard");
      });
      return () => subscription.unsubscribe();
    } catch {
      return;
    }
  }, []);

  async function signOut() {
    setSigningOut(true);
    setMessage("");
    try {
      const { error } = await getSupabase().auth.signOut();
      if (error) throw error;
      window.location.replace("/login");
    } catch {
      setMessage("Unable to sign out. Please try again.");
      setSigningOut(false);
    }
  }

  return (
    <header className="portal-navigation">
      <div className="portal-container portal-navigation-inner">
        <Link className="portal-brand" href={owner ? "/admin" : "/dashboard"}>
          <span className="portal-brand-mark" aria-hidden="true">HP</span>
          <span>Hometown Perks<small>{owner ? "Owner portal" : "Merchant portal"}</small></span>
        </Link>
        <nav className="portal-navigation-links" aria-label={owner ? "Owner navigation" : "Merchant navigation"}>
          {links.map(link => (
            <Link
              className="portal-nav-link"
              key={link.href}
              href={link.href}
              data-active={link.paths.includes(pathname)}
              aria-current={link.href === pathname ? "page" : undefined}
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="portal-session-action">
          {signedIn === true && (
            <button className="portal-button" onClick={() => void signOut()} disabled={signingOut}>
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          )}
          {signedIn === false && <Link className="portal-button" href="/login">Sign in</Link>}
        </div>
        {message && <p className="portal-nav-error" role="alert">{message}</p>}
      </div>
    </header>
  );
}
