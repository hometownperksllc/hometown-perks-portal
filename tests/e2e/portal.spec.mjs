import { randomUUID } from "node:crypto";
import { devices, expect, test } from "@playwright/test";
import { accessToken, accountClient, capture, fixtures, observe, origin, password, pdf, png, publicClient, recoverySession, signIn } from "./fixtures.mjs";

let data;

test.beforeAll(async () => {
  data = await fixtures();
});

test.afterAll(async () => {
  await data?.clean();
});

test("sign-in, owner routing, protected pages and cross-tab mobile sessions", async ({ page, browser }, testInfo) => {
  const check = observe(page);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
  await expect(page).toHaveTitle(/Hometown Perks/i);
  const response = await page.request.get("/api/merchant/overview");
  expect(response.status()).toBe(401);
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");

  await signIn(page, data.owner);
  await expect(page.getByRole("heading", { name: "Owner dashboard", exact: true })).toBeVisible();
  await expect(page.getByText(data.merchant.businessName, { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Billing availability" }).getByText("Closed", { exact: true })).toHaveCount(2);
  await capture(page, testInfo, "owner-dashboard-desktop");
  await page.setViewportSize({ width: 820, height: 1180 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(check()).toBe(0);

  const mobile = await browser.newContext({ ...devices["iPhone 13"], baseURL: origin });
  try {
    const merchant = await mobile.newPage();
    const checkMobile = observe(merchant);
    await signIn(merchant, data.merchant);
    await expect(merchant.getByRole("heading", { name: "Merchant dashboard", exact: true })).toBeVisible();
    await expect(merchant.getByText(data.merchant.businessName, { exact: true }).first()).toBeVisible();
    await expect(merchant.getByText(data.otherMerchant.businessName, { exact: true })).toHaveCount(0);
    expect(await merchant.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await capture(merchant, testInfo, "merchant-dashboard-mobile");
    const token = await accessToken(merchant);
    const unauthorized = await merchant.request.get("/api/admin/overview", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(unauthorized.status()).toBe(403);
    const secondTab = await mobile.newPage();
    await signIn(secondTab, data.otherMerchant);
    await expect(merchant.getByText(data.otherMerchant.businessName, { exact: true }).first()).toBeVisible();
    await expect(merchant.getByText(data.merchant.businessName, { exact: true })).toHaveCount(0);
    await secondTab.getByRole("button", { name: /sign out|log out/i }).click();
    await expect(secondTab).toHaveURL(/\/login/);
    await expect(merchant).toHaveURL(/\/login/);
    await merchant.goto("/dashboard");
    await expect(merchant).toHaveURL(/\/login/);
    expect(checkMobile()).toBe(0);
  } finally {
    await mobile.close();
  }
});

test("password recovery is isolated from a regular session and saves the new password", async ({ page }) => {
  const check = observe(page);
  await signIn(page, data.merchant);
  await page.goto("/reset-password");
  await expect(page.getByText(/setup link is missing or has expired/i)).toBeVisible();
  const existingToken = await accessToken(page);
  await page.goto("/dashboard");

  const session = await recoverySession(data.db, data.otherMerchant.email);
  const fragment = new URLSearchParams({
    type: "recovery",
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  });
  try {
    await page.goto("/reset-password#" + fragment);
  } catch {
    throw new Error("The generated recovery session could not be opened.");
  }
  const nextPassword = password();
  try {
    await page.getByLabel("New password", { exact: true }).fill(nextPassword);
    await page.getByLabel("Confirm password", { exact: true }).fill(nextPassword);
  } catch {
    throw new Error("The reset form did not accept the verified recovery session.");
  }
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText(/your password is saved/i)).toBeVisible();
  expect(await accessToken(page) === existingToken).toBe(true);
  data.otherMerchant.password = nextPassword;
  expect(check()).toBe(0);

  await page.getByRole("link", { name: "Go to sign in" }).click();
  await signIn(page, data.otherMerchant);
  await expect(page.getByText(data.otherMerchant.businessName, { exact: true }).first()).toBeVisible();
});

test("Connect Plate setup, public page, click analytics, edits and isolated data", async ({ page, browser }, testInfo) => {
  const check = observe(page);
  await signIn(page, data.merchant);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/connect-plate");
  await page.getByLabel("Public business name").fill(data.merchant.businessName);
  await page.getByLabel(/website/i).fill("https://example.test/shop");
  await page.getByLabel(/facebook/i).fill("https://example.test/facebook");
  await page.getByLabel(/instagram/i).fill("https://example.test/instagram");
  await page.getByRole("textbox", { name: "Google review link" }).fill("https://example.test/review");
  await page.getByLabel(/featured message/i).fill("Welcome from our neighborhood market.");
  const logo = page.locator('input[type="file"]');
  const publish = page.getByRole("button", { name: "Publish Connect Plate" });
  await logo.setInputFiles({ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("synthetic invalid PNG") });
  await expect(page.getByText(/choose a valid jpg, png or webp/i)).toBeVisible();
  await expect(publish).toBeDisabled();
  await page.getByRole("button", { name: "Clear selected logo" }).click();
  await logo.setInputFiles(png("market-logo.png"));
  await expect(page.getByRole("img", { name: "Selected business logo" })).toBeVisible();
  await publish.click();

  const plateQuery = () => data.db.from("connect_plate_setups")
    .select("slug,logo_url").eq("user_id", data.merchant.id).maybeSingle();
  await expect.poll(async () => Boolean((await plateQuery()).data?.slug)).toBe(true);
  const { data: plate } = await plateQuery();
  const guestLogos = await publicClient().storage.from("business-logos").list(data.merchant.id);
  expect(Boolean(guestLogos.error) || guestLogos.data?.length === 0).toBe(true);
  const merchantClient = await accountClient(page);
  const directEdit = await merchantClient.from("connect_plate_setups").update({ slug: `audit-blocked-${data.suffix}` })
    .eq("user_id", data.merchant.id).select("slug");
  expect(directEdit.error?.code).toBe("42501");
  const publicBrowser = await browser.newContext({ baseURL: origin });
  try {
    await publicBrowser.route("https://example.test/**", (route) => route.fulfill({ body: "Synthetic destination" }));
    const publicPage = await publicBrowser.newPage();
    const checkPublic = observe(publicPage);
    const eventResponse = (eventType) => publicPage.waitForResponse((response) => {
      const request = response.request();
      return new URL(response.url()).pathname === "/api/connect-plate/track" &&
        request.method() === "POST" && request.postDataJSON()?.eventType === eventType;
    });
    const viewed = eventResponse("page_view");
    await publicPage.bringToFront();
    await publicPage.goto(`/biz/${plate.slug}`);
    await expect(publicPage.getByRole("heading", { name: data.merchant.businessName })).toBeVisible();
    await expect(publicPage.getByText("Welcome from our neighborhood market.")).toBeVisible();
    await expect(publicPage.getByRole("link", { name: /website/i })).toHaveAttribute("href", "https://example.test/shop");
    await expect(publicPage.getByRole("link", { name: /facebook/i })).toHaveAttribute("href", "https://example.test/facebook");
    await expect(publicPage.getByRole("link", { name: /instagram/i })).toHaveAttribute("href", "https://example.test/instagram");
    await expect.poll(() => publicPage.locator("img").first().evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
    expect((await viewed).status(), "page view recorded").toBe(200);
    await capture(publicPage, testInfo, "public-connect-plate");
    for (const [eventType, name] of [["website", /website/i], ["google_review", /review/i]]) {
      const clicked = eventResponse(eventType);
      await publicPage.getByRole("link", { name }).click();
      expect((await clicked).status(), `${eventType} click recorded`).toBe(200);
    }
    expect(checkPublic()).toBe(0);
  } finally {
    await publicBrowser.close();
  }

  await page.goto("/analytics");
  await expect(page.getByRole("heading", { name: /analytics/i })).toBeVisible();
  for (const [table, type] of [["connect_plate_scans", null], ["connect_plate_link_clicks", "website"], ["connect_plate_link_clicks", "google_review"]]) {
    await expect.poll(async () => {
      const query = data.db.from(table).select("id", { count: "exact", head: true }).eq("user_id", data.merchant.id);
      if (type) query.eq("link_type", type);
      return (await query).count;
    }, { message: `one persisted ${type ?? "page view"} event` }).toBe(1);
  }
  await page.getByRole("button", { name: "Refresh analytics" }).click();
  const activity = page.getByRole("region", { name: "Recorded activity" });
  for (const label of ["Page views", "Website clicks", "Review link clicks"]) {
    const stat = activity.locator("dt").filter({ hasText: new RegExp(`^${label}$`) });
    await expect(stat.locator("..").locator("dd")).toHaveText("1");
  }
  await page.getByLabel("Date range").selectOption("7");
  await page.getByRole("button", { name: "Apply range" }).click();
  await expect(page.getByText("2 total link clicks · 0 in the previous period")).toBeVisible();
  const analyticsDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download CSV" }).click();
  expect((await analyticsDownload).suggestedFilename()).toMatch(/^connect-plate-\d{4}-/);
  await capture(page, testInfo, "connect-plate-analytics");

  await page.goto("/edit-connect-plate");
  await page.getByLabel("Public business name").fill("Audit Market Updated");
  await page.getByRole("button", { name: /save|update/i }).click();
  await expect.poll(async () => {
    const result = await data.db.from("connect_plate_setups").select("slug,business_display_name,logo_url")
      .eq("user_id", data.merchant.id).single();
    return result.data;
  }).toMatchObject({ slug: plate.slug, business_display_name: "Audit Market Updated", logo_url: plate.logo_url });
  await page.goto(`/biz/${plate.slug}`);
  await expect(page.getByRole("heading", { name: "Audit Market Updated" })).toBeVisible();
  await page.goto("/edit-connect-plate");
  await page.getByRole("button", { name: "Remove current logo" }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(async () => (await plateQuery()).data?.logo_url).toBeNull();
  await expect(page.getByRole("button", { name: "Download QR PNG" })).toBeVisible();
  const qrDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download QR PNG" }).click();
  expect((await qrDownload).suggestedFilename()).toBe("connect-plate-development.png");
  await signIn(page, data.otherMerchant);
  const token = await accessToken(page);
  const secondMerchant = await page.request.get("/api/update-connect-plate", {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(secondMerchant.ok()).toBe(true);
  expect(JSON.stringify(await secondMerchant.json())).not.toContain(plate.slug);
  const otherClient = await accountClient(page);
  const privatePlate = await otherClient.from("connect_plate_setups").select("slug")
    .eq("user_id", data.merchant.id).maybeSingle();
  expect(privatePlate.error?.code ?? null).toBeNull();
  expect(privatePlate.data).toBeNull();
  await page.goto("/analytics");
  await expect(page.getByRole("heading", { name: "Your Connect Plate is unpublished" })).toBeVisible();
  expect(check()).toBe(0);
});

test("private agreement upload, merchant download and enrollment safeguards", async ({ page }, testInfo) => {
  const check = observe(page);
  await signIn(page, data.owner);
  await page.goto("/admin/documents");
  await expect(page.getByRole("heading", { name: /agreements.*documents/i })).toBeVisible();
  await page.getByRole("searchbox", { name: "Find a merchant" }).fill(data.merchant.businessName);
  await page.getByLabel("Merchant", { exact: true }).selectOption(data.merchant.merchantId);
  const title = `Synthetic signed agreement ${data.suffix}`;
  await page.getByLabel(/document title/i).fill(title);
  await page.locator('input[type="file"]').setInputFiles(pdf("synthetic-agreement.pdf"));
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: /upload to merchant account/i }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  const savedDocument = await data.db.from("merchant_documents").select("id,storage_path")
    .eq("merchant_id", data.merchant.merchantId).eq("title", title).single();
  expect(savedDocument.error?.code ?? null).toBeNull();

  await signIn(page, data.merchant);
  await page.goto("/documents");
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /download pdf/i }).click();
  expect((await download).suggestedFilename()).toBe("synthetic-agreement.pdf");
  await capture(page, testInfo, "merchant-agreements");
  await page.goto("/billing");
  await expect(page.getByRole("heading", { name: /advertising billing/i })).toBeVisible();
  await expect(page.getByText(/no (advertising )?enrollment|no paid advertising/i)).toBeVisible();
  const signup = await page.request.post("/api/signup");
  expect(signup.status()).toBe(403);
  expect((await (await page.request.get("/api/enrollment/config")).json()).enabled).toBe(false);
  await page.goto("/enroll");
  await expect(page.getByRole("heading", { name: /advertiser enrollment/i })).toBeVisible();
  await expect(page.getByText(/enrollment is (currently )?(closed|unavailable)|not (currently )?open/i)).toBeVisible();
  await expect(page.getByRole("button", { name: /continue to square/i })).toHaveCount(0);

  const enrollment = await data.db.from("paid_enrollments").insert({
    user_id: data.merchant.id,
    merchant_id: data.merchant.merchantId,
    amount_cents: 14900,
    terms_version: "synthetic-testing",
    terms_text: "Synthetic enrollment used to verify portal status.",
    launch_deadline: "2099-12-31",
    confirmed_locations: ["Synthetic host"],
    status: "paid_pending_launch",
    square_environment: "sandbox",
  });
  expect(enrollment.error?.code ?? null).toBeNull();
  await page.goto("/billing");
  await expect(page.getByText("Paid, pending launch", { exact: true })).toBeVisible();
  await expect(page.getByText(/your initial \$149 covers 30 calendar days/i)).toBeVisible();
  await expect(page.getByRole("button", { name: /save payment method/i })).toHaveCount(0);

  await signIn(page, data.otherMerchant);
  await page.goto("/documents");
  await expect(page.getByText(/no documents/i)).toBeVisible();
  await expect(page.getByRole("heading", { name: title })).toHaveCount(0);
  const token = await accessToken(page);
  const forbiddenDocument = await page.request.get(`/api/merchant/documents?id=${savedDocument.data.id}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(forbiddenDocument.status()).toBe(404);
  expect(await forbiddenDocument.json()).toEqual({ error: "Document not found." });
  const otherClient = await accountClient(page);
  const file = await otherClient.storage.from("merchant-documents").createSignedUrl(savedDocument.data.storage_path, 30);
  expect(Boolean(file.error)).toBe(true);
  expect(check()).toBe(0);
});

test("administrator tools show a private inquiry and a closed Sandbox", async ({ page }, testInfo) => {
  const check = observe(page);
  const id = randomUUID();
  const business = `Synthetic inquiry ${data.suffix}`;
  try {
    const intake = await page.request.post("/api/inquiries", {
      headers: { Origin: origin },
      data: {
        requestId: id, business, contact: "Portal Audit", email: `portal-inquiry-${data.suffix}@example.test`,
        phone: "", area: "Synthetic service area", message: "Synthetic inquiry for verification.",
        plate: true, consent: true, website: "",
      },
    });
    expect(intake.status()).toBe(200);
    expect(await intake.json()).toEqual({ saved: true });

    await signIn(page, data.owner);
    await page.goto("/admin/inquiries");
    await expect(page.getByRole("heading", { name: /advertiser inquiries/i })).toBeVisible();
    await expect(page.getByText(business, { exact: true }).first()).toBeVisible();
    await page.getByRole("searchbox", { name: "Business name" }).fill(business);
    await page.getByRole("combobox", { name: /Connect Plate interest/i }).selectOption("yes", { timeout: 12000 });
    await page.getByRole("button", { name: "Search inquiries" }).click();
    await expect(page.getByText("1 inquiry", { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await capture(page, testInfo, "owner-inquiries-mobile");

    await page.goto("/admin/sandbox");
    await expect(page.getByRole("heading", { name: /square sandbox/i })).toBeVisible();
    const ownerToken = await accessToken(page);
    const sandbox = await page.request.get("/api/admin/sandbox-test", {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(sandbox.ok()).toBe(true);
    expect((await sandbox.json()).configured).toBe(false);
    await expect(page.getByRole("button", { name: /run .*test/i })).toBeDisabled();
    expect(check()).toBe(0);

    await page.goto("/admin/billing-setup");
    await expect(page.getByRole("heading", { name: /billing (setup|configuration)/i })).toBeVisible();
    await expect(page.getByText("Production Square billing is unavailable in this environment.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Prepare billing configuration" })).toBeDisabled();
    await signIn(page, data.otherMerchant);
    const merchantToken = await accessToken(page);
    for (const route of ["/api/admin/inquiries", "/api/admin/sandbox-test", "/api/admin/billing-setup"]) {
      const denied = await page.request.get(route, { headers: { Authorization: `Bearer ${merchantToken}` } });
      expect(denied.status(), route).toBe(403);
    }
  } finally {
    const removed = await data.db.from("advertiser_inquiries").delete().eq("id", id);
    expect(removed.error?.code ?? null).toBeNull();
  }
});

test("workspace contrast and responsive layouts in both system themes", async ({ page }, testInfo) => {
  const batches = [
    { account: data.merchant, routes: ["/documents", "/billing", "/enroll", "/success"] },
    { account: data.owner, routes: ["/admin/documents"] },
  ];
  for (const { account, routes } of batches) {
    await signIn(page, account);
    for (const colorScheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme });
      for (const width of [390, 820, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        for (const route of routes) {
          await page.goto(route);
          const main = page.locator("main.portal-workspace");
          await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
          expect(await main.evaluate(element => getComputedStyle(element).backgroundColor)).toBe("rgb(7, 18, 37)");
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
          await expect(page.getByText("Development · Test accounts and data")).toBeVisible();
          if (colorScheme === "light" && (width === 390 || width === 1280)) {
            await capture(page, testInfo, route.slice(1).replaceAll("/", "-") + "-" + width);
          }
        }
      }
    }
  }
});
