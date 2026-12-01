import Link from "next/link";

export default function BillingNavigation({ active }: { active: "production" | "sandbox" }) {
  return (
    <nav className="mt-5 flex flex-wrap gap-2" aria-label="Owner billing tools">
      <Link href="/admin/billing-setup" className="portal-nav-link" data-active={active === "production"} aria-current={active === "production" ? "page" : undefined}>
        Production setup
      </Link>
      <Link href="/admin/sandbox" className="portal-nav-link" data-active={active === "sandbox"} aria-current={active === "sandbox" ? "page" : undefined}>
        Square sandbox
      </Link>
    </nav>
  );
}
