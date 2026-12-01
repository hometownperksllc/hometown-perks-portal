import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect } from "@playwright/test";

export const origin = `http://localhost:${Number(process.env.PORTAL_E2E_PORT ?? 3100)}`;
export const projectOrigin = "https://xmugwsvdzdjywpejoprh.supabase.co";
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const options = { auth: { persistSession: false, autoRefreshToken: false } };

function database() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  if (url !== projectOrigin) throw new Error("Refusing to provision accounts outside development.");
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  return createClient(url, key, options);
}

function requireData(result, operation) {
  if (result.error) {
    throw new Error(`${operation} failed (${result.error.code || result.error.status || "unknown"}).`);
  }
  return result.data;
}

export function password() {
  return `Hpa!${randomBytes(18).toString("base64url")}9`;
}

export async function fixtures() {
  const db = database();
  const suffix = randomUUID().slice(0, 8);
  const users = [];

  async function createAccount(role, businessName) {
    const email = `portal-audit-${role}-${suffix}@example.test`;
    const secret = password();
    const { user } = requireData(await db.auth.admin.createUser({
      email, password: secret, email_confirm: true,
    }), `create synthetic ${role}`);
    const account = { id: user.id, email, password: secret, businessName };
    users.push(account);
    if (role === "owner") {
      requireData(await db.from("portal_admin_users").insert({ user_id: account.id }), "grant fixture owner membership");
    } else {
      const merchant = requireData(await db.from("merchants").insert({
        user_id: account.id,
        business_name: businessName,
        contact_name: "Portal Audit",
        email,
        onboarding_status: "Pending",
      }).select("id").single(), "create fixture merchant");
      account.merchantId = merchant.id;
    }
    return account;
  }

  async function removeFolder(bucket, prefix) {
    const storage = db.storage.from(bucket);
    const entries = requireData(await storage.list(prefix), `list fixture assets in ${bucket}`);
    const paths = [];
    for (const entry of entries) {
      const path = `${prefix}/${entry.name}`;
      if (entry.id) paths.push(path);
      else await removeFolder(bucket, path);
    }
    if (paths.length) requireData(await storage.remove(paths), `remove fixture assets in ${bucket}`);
  }

  async function clean() {
    const errors = [];
    for (const user of users.toReversed()) {
      try {
        if (user.merchantId) {
          await removeFolder("merchant-documents", user.merchantId);
          requireData(await db.from("merchant_documents").delete().eq("merchant_id", user.merchantId), "remove synthetic documents");
          requireData(await db.from("paid_enrollments").delete().eq("user_id", user.id), "remove synthetic enrollment");
        }
        for (const bucket of ["ad-request-files", "ad-previews", "business-logos"]) {
          await removeFolder(bucket, user.id);
        }
        requireData(await db.from("portal_admin_users").delete().eq("user_id", user.id), "remove synthetic owner membership");
        requireData(await db.auth.admin.deleteUser(user.id), "remove synthetic auth account");
      } catch (error) {
        errors.push(error.message);
      }
    }
    if (errors.length) throw new Error(errors.join(" "));
  }

  try {
    const owner = await createAccount("owner");
    const merchant = await createAccount("merchant", `Audit Corner Market ${suffix}`);
    const otherMerchant = await createAccount("other", `Audit Trail Coffee ${suffix}`);
    return { db, owner, merchant, otherMerchant, suffix, clean };
  } catch (error) {
    await clean();
    throw error;
  }
}

export async function recoverySession(db, email) {
  const { properties } = requireData(await db.auth.admin.generateLink({ type: "recovery", email,
    options: { redirectTo: origin + "/reset-password" } }), "generate synthetic recovery link");
  const client = createClient(projectOrigin, publishableKey, options);
  const { session } = requireData(await client.auth.verifyOtp({
    token_hash: properties.hashed_token, type: "recovery",
  }), "verify synthetic recovery token");
  return session;
}

export async function signIn(page, account, secret = account.password) {
  await page.goto("/login");
  await page.locator('input[type="email"]').fill(account.email);
  try {
    await page.locator('input[type="password"]').fill(secret);
  } catch {
    throw new Error("The password field was unavailable.");
  }
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/(dashboard|admin)(?:[/?#]|$)/);
}

export async function accessToken(page) {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => name.startsWith("sb-") && name.endsWith("-auth-token"));
    return key ? JSON.parse(localStorage.getItem(key))?.access_token : undefined;
  });
}

export function publicClient() {
  return createClient(projectOrigin, publishableKey, options);
}

export async function accountClient(page) {
  const token = await accessToken(page);
  if (!token) throw new Error("The browser has no authenticated session.");
  return createClient(projectOrigin, publishableKey, {
    ...options,
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

export const png = (name = "creative.png") => ({
  name, mimeType: "image/png",
  buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAEAAAAAoCAIAAADBrGu+AAAAS0lEQVR4nO3PQQ3AIADAQMAKjnCG44ngcVnSU9DOfe74s6UDXjWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgNaA1oDWgfbDrAVafl/h5AAAAAElFTkSuQmCC", "base64"),
});

export function pdf(name = "details.pdf") {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = Buffer.byteLength(body);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = Buffer.byteLength(body);
  body += "xref\n0 4\n0000000000 65535 f \n";
  for (const offset of offsets) body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return { name, mimeType: "application/pdf", buffer: Buffer.from(body) };
}

export function observe(page) {
  const problems = [];
  const errors = [];
  const failed = [];
  const resource = (request) => {
    const url = new URL(request.url());
    return url.origin === origin || url.origin === projectOrigin
      ? `${request.method()} ${url.pathname.replace(/\/[0-9a-f-]{36}(?=[/.]|$)/ig, "/:id")}` : null;
  };
  page.on("pageerror", () => problems.push("Uncaught browser exception."));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push("Browser console error.");
  });
  page.on("response", (response) => {
    const path = resource(response.request());
    if (path && response.status() >= 500) problems.push(`${response.status()} ${path}`);
  });
  page.on("requestfailed", (request) => {
    const path = resource(request);
    const reason = request.failure()?.errorText;
    if (path && reason && reason !== "net::ERR_ABORTED") failed.push(`${reason} ${path}`);
  });
  return () => {
    expect(problems, "unexpected portal or development API faults").toEqual([]);
    expect(failed, "unexpected network failures").toEqual([]);
    return errors.length;
  };
}

export async function capture(page, testInfo, name) {
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true, animations: "disabled" });
  await testInfo.attach(name, { path, contentType: "image/png" });
}
