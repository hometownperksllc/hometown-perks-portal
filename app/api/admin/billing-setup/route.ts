import { adminFor, square } from "@/lib/billing/server";
import { billingSetup } from "@/lib/billing/setup";

export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };

async function handle(request: Request, prepare: boolean) {
  try {
    if (!await adminFor(request)) {
      return Response.json({ error: "Owner access required." }, { status: 403, headers });
    }

    const token = process.env.SQUARE_ACCESS_TOKEN;
    if (process.env.SQUARE_ENVIRONMENT !== "production" || !token || token === process.env.SQUARE_SANDBOX_ACCESS_TOKEN || token.startsWith("sandbox-")) {
      return Response.json({ error: "Production Square billing is unavailable in this environment." }, { status: 503, headers });
    }

    if (prepare) {
      const body = await request.json().catch(() => null);
      if (body?.action !== "prepare") return Response.json({ error: "Invalid setup action." }, { status: 400, headers });
    }

    return Response.json(await billingSetup(square(), prepare), { headers });
  } catch (error) {
    const code = (error as { errors?: { code?: string }[] } | null)?.errors?.[0]?.code;
    console.error("[billing_setup] failed", { code: code && /^[A-Z0-9_]{1,40}$/.test(code) ? code : null });
    return Response.json({ error: "Billing configuration could not be verified. Check the production Square application permissions and callback settings." }, { status: 503, headers });
  }
}

export function GET(request: Request) { return handle(request, false); }
export function POST(request: Request) { return handle(request, true); }
