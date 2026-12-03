import { getSupabase } from "@/lib/supabase";

export class OwnerRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function ownerRequest<T>(url: string, options?: { body?: unknown; signal?: AbortSignal; signInMessage?: string }): Promise<T> {
  const { data: { session } } = await getSupabase().auth.getSession();
  if (!session) throw new OwnerRequestError(options?.signInMessage ?? "Sign in with your Hometown Perks owner account.", 401);

  const posting = options?.body !== undefined;
  const response = await fetch(url, {
    method: posting ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      ...(posting ? { "Content-Type": "application/json" } : {}),
    },
    body: posting ? JSON.stringify(options.body) : undefined,
    signal: options?.signal,
    cache: "no-store",
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result === null) {
    const message = typeof result?.error === "string" ? result.error : "Unable to complete request.";
    throw new OwnerRequestError(message, response.status);
  }
  return result as T;
}
