import Link from "next/link";
import type { ReactNode } from "react";

export const authInput = "mt-2 w-full rounded-xl border border-slate-700 bg-slate-950/70 px-4 py-3 text-white outline-none placeholder:text-slate-500 focus:border-blue-400 focus:ring-2 focus:ring-blue-500/25";
export const authButton = "w-full rounded-xl bg-blue-600 px-4 py-3 font-semibold text-white transition hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 disabled:cursor-wait disabled:opacity-60";
export const authLink = "font-medium text-blue-300 underline decoration-blue-300/40 underline-offset-4 hover:text-blue-200";

export function AuthCard({ title, description, children }: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <main className="grid min-h-screen place-items-center bg-slate-950 bg-[radial-gradient(ellipse_at_top,#142753,transparent_62%)] px-4 py-10 text-slate-100 sm:px-6">
      <section className="w-full max-w-md rounded-3xl border border-slate-700/80 bg-slate-900/90 p-6 shadow-2xl shadow-slate-950/60 sm:p-8">
        <Link href="/" className="inline-block text-lg font-bold tracking-tight text-white">
          Hometown <span className="text-blue-400">Perks</span>
        </Link>
        <h1 className="mt-6 text-2xl font-semibold tracking-tight text-white sm:text-3xl">{title}</h1>
        {description && <p className="mt-2 text-sm leading-relaxed text-slate-300">{description}</p>}
        <div className="mt-6">{children}</div>
      </section>
    </main>
  );
}

export function AuthFeedback({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return (
    <p role={error ? "alert" : "status"} className={`rounded-xl border px-4 py-3 text-sm leading-relaxed ${error ? "border-rose-500/40 bg-rose-950/40 text-rose-100" : "border-blue-500/40 bg-blue-950/55 text-blue-100"}`}>
      {children}
    </p>
  );
}
