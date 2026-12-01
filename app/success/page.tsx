import Link from "next/link";
import PortalWorkspace from "@/app/components/PortalWorkspace";

export default function SuccessPage() {
  return (
    <PortalWorkspace>
      <section className="portal-panel mx-auto max-w-2xl space-y-5 p-5 sm:p-8">
        <h1 className="portal-heading">Check your enrollment status</h1>
        <p className="portal-muted">Check your portal for payment confirmation and your current enrollment status.</p>
        <div className="flex flex-wrap gap-3">
          <Link className="portal-button portal-button-primary" href="/enroll">View enrollment status</Link>
          <Link className="portal-button" href="/dashboard">Back to dashboard</Link>
        </div>
      </section>
    </PortalWorkspace>
  );
}
