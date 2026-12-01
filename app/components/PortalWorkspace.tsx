import type { ReactNode } from "react";

export default function PortalWorkspace({ children }: { children: ReactNode }) {
  return (
    <main className="portal-workspace flex-1">
      <div className="portal-container">{children}</div>
    </main>
  );
}
