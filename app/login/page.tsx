"use client";

import { useState } from "react";
import { getSupabase } from "@/lib/supabase";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");

    try {
      const { error } = await getSupabase().auth.signInWithPassword({ email, password });
      if (error) {
        setMessage(error.message);
        return;
      }
      window.location.assign("/dashboard");
    } catch {
      setMessage("Sign-in is temporarily unavailable.");
    }
  }

  return (
    <main className="min-h-screen bg-[#050816] text-white">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,#1d7cff,transparent_35%),radial-gradient(circle_at_bottom_right,#7c3aed,transparent_30%)] opacity-40" />

      <div className="relative flex min-h-screen items-center justify-center px-6 py-12">
        <div className="w-full max-w-md rounded-[2rem] border border-white/10 bg-white/10 p-8 shadow-2xl backdrop-blur">
          <div className="mb-8 text-center">
            <h1 className="text-3xl font-bold">
              Hometown <span className="text-blue-400">Perks</span>
            </h1>

            <p className="mt-3 text-white/60">
              Sign in to your merchant dashboard.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-5">
            <div>
              <label className="mb-2 block text-sm text-white/70">
                Email Address
              </label>

              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-white outline-none placeholder:text-white/30 focus:border-blue-400"
                placeholder="merchant@example.com"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm text-white/70">
                Password
              </label>

              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-white outline-none placeholder:text-white/30 focus:border-blue-400"
                placeholder="Enter your password"
              />
            </div>

            {message && (
              <div className="rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                {message}
              </div>
            )}

            <button
              type="submit"
              className="w-full rounded-xl bg-white px-5 py-3 font-semibold text-[#050816] transition hover:bg-blue-100"
            >
              Sign In
            </button>
          </form>

          <div className="mt-6 text-center text-sm text-white/50">
            <a href="/forgot-password" className="block text-blue-300 hover:text-blue-200">
              Set up or reset your password
            </a>
            <a href="/signup" className="mt-3 block text-blue-300 hover:text-blue-200">
              Create Merchant Account
            </a>
          </div>

          <div className="mt-8 border-t border-white/10 pt-6 text-center">
            <a
              href="https://www.hometownperksusa.com"
              className="text-sm text-blue-300 hover:text-blue-200"
            >
              Back to Hometown Perks
            </a>
          </div>
        </div>
      </div>
    </main>
  );
}