import { expect, test } from "@playwright/test";
import { accountClient, capture, fixtures, observe, origin, pdf, png, publicClient, signIn } from "./fixtures.mjs";

function requestAt(queue, title) {
  return queue.getByRole("article").filter({
    has: queue.getByRole("button", { name: new RegExp(title) }),
  });
}

function currentStage(timeline, title) {
  return timeline.getByRole("list", { name: `${title} progress` }).locator('[aria-current="step"]');
}

async function largeImage(page) {
  const encoded = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 2000;
    canvas.height = 1200;
    const context = canvas.getContext("2d");
    context.fillStyle = "#15335e";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#ffffff";
    context.font = "96px sans-serif";
    context.fillText("Synthetic storefront", 100, 220);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  return { name: "storefront.png", mimeType: "image/png", buffer: Buffer.from(encoded, "base64") };
}

function optionContrast(option) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const style = getComputedStyle(option);

  function luminance(color) {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const channels = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map((value) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  }

  const brightness = [luminance(style.color), luminance(style.backgroundColor)].sort((a, b) => b - a);
  return (brightness[0] + 0.05) / (brightness[1] + 0.05);
}

test("owner and merchant take an advertisement from request through revision and running", async ({ browser, page: queue }, testInfo) => {
  test.setTimeout(180_000);
  const { db, owner, merchant, otherMerchant, suffix, clean } = await fixtures();
  const merchantContext = await browser.newContext({
    baseURL: origin,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const otherContext = await browser.newContext({ baseURL: origin });
  const timeline = await merchantContext.newPage();
  const otherPage = await otherContext.newPage();
  const checkOwner = observe(queue);
  const checkMerchant = observe(timeline);
  const checkOther = observe(otherPage);
  const title = `Synthetic neighborhood offer ${suffix}`;
  const instructions = "Feature the weekend offer and include the attached storefront image.";
  const note = "Your proof is ready to review. Send any requested edits here.";
  const feedback = "Please enlarge the promotion text and change the offer to Saturday only.";
  let savedRequest;
  let firstProof;

  try {
    await Promise.all([signIn(queue, owner), signIn(timeline, merchant), signIn(otherPage, otherMerchant)]);
    const [ownerClient, merchantClient, otherClient] = await Promise.all(
      [queue, timeline, otherPage].map(accountClient),
    );

    await test.step("Merchant submits an image and PDF after invalid file feedback", async () => {
      await timeline.goto("/ad-request");
      await expect(timeline.getByRole("heading", { name: "Submit an ad request" })).toBeVisible();
      await expect(timeline.getByLabel("Business name")).toHaveValue(merchant.businessName);
      await timeline.getByLabel("Promotion title", { exact: false }).fill(title);
      await timeline.getByLabel("Advertisement instructions").fill(instructions);
      await timeline.getByLabel("Requested start (optional)").fill("2099-06-10");
      await timeline.getByLabel("Requested end (optional)").fill("2099-06-12");
      const field = timeline.getByLabel("Upload images or PDFs");
      await field.setInputFiles({ name: "invalid.txt", mimeType: "text/plain", buffer: Buffer.from("Synthetic invalid file.") });
      await expect(timeline.getByRole("main").getByRole("alert")).toContainText(/JPG|PNG|PDF/);
      await field.setInputFiles([await largeImage(timeline), pdf("offer-details.pdf")]);
      await timeline.getByRole("button", { name: "Submit advertisement request" }).click();
      await expect(timeline.getByText(/advertisement request (was )?submitted|request sent/i)).toBeVisible();
      await expect(timeline.getByText(/^AD-[A-F0-9-]+$/)).toBeVisible();
      await timeline.getByRole("link", { name: "Track the request" }).click();
      await expect(timeline).toHaveURL(/#request-/);
      await expect(currentStage(timeline, title)).toContainText("Request Submitted");
      await expect(timeline.getByText(/2099-06-10 to 2099-06-12/)).toBeVisible();

      const { data, error } = await db.from("ad_requests")
        .select("id,status,uploaded_files").eq("user_id", merchant.id).eq("promotion_title", title).single();
      expect(error?.code ?? null).toBeNull();
      expect(data.status).toBe("Request Submitted");
      expect(data.uploaded_files.map((path) => path.substring(path.lastIndexOf(".") + 1)).sort()).toEqual(["pdf", "png"]);
      savedRequest = data;
    });

    await test.step("Row and storage policies isolate the request and protect its submitted attachments", async () => {
      const [ownerRow, merchantRow, otherRow, otherBusiness] = await Promise.all([
        ownerClient.from("ad_requests").select("id").eq("id", savedRequest.id).maybeSingle(),
        merchantClient.from("ad_requests").select("id").eq("id", savedRequest.id).maybeSingle(),
        otherClient.from("ad_requests").select("id").eq("id", savedRequest.id).maybeSingle(),
        otherClient.from("merchants").select("id").eq("id", merchant.merchantId).maybeSingle(),
      ]);
      for (const row of [ownerRow, merchantRow, otherRow, otherBusiness]) expect(row.error?.code ?? null).toBeNull();
      expect(ownerRow.data?.id).toBe(savedRequest.id);
      expect(merchantRow.data?.id).toBe(savedRequest.id);
      expect(otherRow.data).toBeNull();
      expect(otherBusiness.data).toBeNull();

      const attachments = merchantClient.storage.from("ad-request-files");
      const submittedPath = savedRequest.uploaded_files[0];
      const [ownLink, otherLink, guestLink] = await Promise.all([
        attachments.createSignedUrl(submittedPath, 30),
        otherClient.storage.from("ad-request-files").createSignedUrl(submittedPath, 30),
        publicClient().storage.from("ad-request-files").createSignedUrl(submittedPath, 30),
      ]);
      expect(Boolean(ownLink.data?.signedUrl)).toBe(true);
      expect(Boolean(otherLink.error)).toBe(true);
      expect(Boolean(guestLink.error)).toBe(true);
      await attachments.remove([submittedPath]);
      expect(Boolean((await attachments.createSignedUrl(submittedPath, 30)).data?.signedUrl)).toBe(true);

      const stagedPath = `${merchant.id}/audit-staged-${suffix}.png`;
      const upload = await attachments.upload(stagedPath, png().buffer, { contentType: "image/png" });
      expect(Boolean(upload.error)).toBe(false);
      expect(Boolean((await attachments.remove([stagedPath])).error)).toBe(false);
      expect(Boolean((await attachments.createSignedUrl(stagedPath, 30)).error)).toBe(true);
    });

    await test.step("Owner finds the request, checks file access, saves a note and sends a proof", async () => {
      await queue.goto("/admin/ad-requests");
      await expect(queue.getByRole("heading", { name: "Advertisement requests" })).toBeVisible();
      await queue.getByRole("searchbox", { name: "Search requests" }).fill(merchant.businessName);
      const request = requestAt(queue, title);
      await request.getByRole("button", { name: new RegExp(title) }).click();
      await expect(request.getByText(instructions, { exact: true })).toBeVisible();
      const image = request.getByRole("link", { name: "View storefront.png (opens in a new tab)" }).locator("img");
      await expect.poll(() => image.evaluate((element) => element.complete && element.naturalWidth > 0)).toBe(true);
      expect(await image.evaluate((element) => element.naturalWidth)).toBe(2000);
      expect((await image.boundingBox()).height).toBeLessThanOrEqual(112);
      const openImage = queue.context().waitForEvent("page");
      await request.getByRole("link", { name: "View storefront.png (opens in a new tab)" }).click();
      const fullImage = await openImage;
      try {
        await expect.poll(() => fullImage.locator("img").first().evaluate((element) => element.naturalWidth)).toBe(2000);
      } finally {
        await fullImage.close();
      }
      await expect(request.getByText("PDF", { exact: true })).toBeVisible();
      const downloadPromise = queue.waitForEvent("download");
      await request.getByRole("link", { name: "Download offer-details.pdf" }).click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe("offer-details.pdf");
      expect(await download.failure()).toBeNull();

      const stage = request.getByLabel("Advertisement status");
      expect(await stage.locator('option[value="In Design"]').evaluate(optionContrast)).toBeGreaterThan(4.5);
      await expect(stage.locator('option[value="Approved"]')).toBeDisabled();
      await expect(stage.locator('option[value="Scheduled"]')).toBeDisabled();
      await stage.selectOption("In Design");
      await request.getByRole("button", { name: "Save status" }).click();
      await expect(queue.getByText("Status updated to In Design.", { exact: false })).toBeVisible();

      await request.getByLabel("Note to merchant").fill(note);
      await request.getByRole("button", { name: "Save note" }).click();
      await expect(queue.getByText("Merchant note saved.", { exact: false })).toBeVisible();
      await request.getByLabel("Upload an advertisement proof").setInputFiles(png("first-proof.png"));
      await request.getByRole("button", { name: "Send proof for review" }).click();
      await expect(request.getByRole("link", { name: "View first-proof.png (opens in a new tab)" })).toBeVisible();
      await expect(queue.getByText("Proof sent to the merchant for review.", { exact: false })).toBeVisible();
      const current = await db.from("ad_requests").select("preview_url").eq("id", savedRequest.id).single();
      expect(current.error?.code ?? null).toBeNull();
      firstProof = current.data.preview_url;
      expect(Boolean((await merchantClient.storage.from("ad-previews").createSignedUrl(firstProof, 30)).data?.signedUrl)).toBe(true);
      expect(Boolean((await otherClient.storage.from("ad-previews").createSignedUrl(firstProof, 30)).error)).toBe(true);
      await capture(queue, testInfo, "owner-advertisement-queue");
    });

    await test.step("Merchant opens the proof and submits feedback through the revision dialog", async () => {
      await timeline.reload();
      await expect(currentStage(timeline, title)).toContainText("Ready for Review");
      await expect(timeline.getByText(note, { exact: true })).toBeVisible();
      await expect(timeline.getByRole("link", { name: "View first-proof.png (opens in a new tab)" })).toBeVisible();
      await timeline.getByRole("button", { name: "Request changes" }).click();
      const dialog = timeline.getByRole("dialog", { name: "Request design changes" });
      await expect(dialog).toBeVisible();
      await dialog.getByRole("textbox", { name: "Requested changes" }).fill(feedback);
      await capture(timeline, testInfo, "merchant-revision-dialog");
      await dialog.getByRole("button", { name: "Send revision request" }).click();
      await expect(dialog).toBeHidden();
      await expect(timeline.getByText("Your revision request was sent to Hometown Perks.")).toBeVisible();
      await expect(currentStage(timeline, title)).toContainText("Changes Requested");
      await expect(timeline.getByRole("button", { name: "Approve design" })).toHaveCount(0);
      await timeline.reload();
      await expect(currentStage(timeline, title)).toContainText("Changes Requested");
      await expect(timeline.getByText(feedback, { exact: true })).toBeVisible();
      expect(await timeline.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await capture(timeline, testInfo, "merchant-revisions-mobile");

      const { data, error } = await db.from("ad_requests").select("status,merchant_approval_status,merchant_feedback")
        .eq("user_id", merchant.id).eq("promotion_title", title).single();
      expect(error?.code ?? null).toBeNull();
      expect(data).toEqual({ status: "Changes Requested", merchant_approval_status: "Changes Requested", merchant_feedback: feedback });
    });

    await test.step("Owner receives the revision and sends a replacement proof", async () => {
      await queue.goto("/admin/ad-requests?status=Changes%20Requested");
      await expect(queue.getByRole("button", { name: /Changes Requested/, pressed: true })).toBeVisible();
      await requestAt(queue, title).getByRole("button", { name: new RegExp(title) }).click();
      await expect(requestAt(queue, title).getByText(feedback, { exact: true })).toBeVisible();
      await expect(requestAt(queue, title).getByLabel("Advertisement status")).toHaveValue("Changes Requested");
      await capture(queue, testInfo, "owner-revision-queue");
      await queue.getByRole("button", { name: "Clear status filter" }).click();
      await expect(queue).not.toHaveURL(/status=/);
      await requestAt(queue, title).getByLabel("Send a replacement proof").setInputFiles(png("revised-proof.png"));
      await requestAt(queue, title).getByRole("button", { name: "Send proof for review" }).click();
      await expect(requestAt(queue, title).getByRole("link", { name: "View revised-proof.png (opens in a new tab)" })).toBeVisible();
      await requestAt(queue, title).getByRole("button", { name: "Load earlier uploads" }).click();
      await expect(requestAt(queue, title).getByRole("link", { name: "View first-proof.png (opens in a new tab)" })).toBeVisible();
      const oldProof = await merchantClient.storage.from("ad-previews").createSignedUrl(firstProof, 30);
      expect(Boolean(oldProof.error)).toBe(true);
    });

    await test.step("Merchant approves the new proof and owner advances it through scheduling and running", async () => {
      await timeline.reload();
      await expect(currentStage(timeline, title)).toContainText("Ready for Review");
      await expect(timeline.getByRole("link", { name: "View revised-proof.png (opens in a new tab)" })).toBeVisible();
      await timeline.getByRole("button", { name: "Approve design" }).click();
      const dialog = timeline.getByRole("dialog", { name: "Approve design?" });
      await dialog.getByRole("button", { name: "Confirm approval" }).click();
      await expect(currentStage(timeline, title)).toContainText("Approved");

      const request = requestAt(queue, title);
      await queue.getByRole("button", { name: "Refresh queue" }).click();
      await expect(request.getByLabel("Advertisement status")).toHaveValue("Approved");
      for (const stage of ["Scheduled", "Running"]) {
        await request.getByLabel("Advertisement status").selectOption(stage);
        await request.getByRole("button", { name: "Save status" }).click();
        await expect(queue.getByText(`Status updated to ${stage}.`, { exact: false })).toBeVisible();
        await timeline.reload();
        await expect(currentStage(timeline, title)).toContainText(stage);
      }

      await timeline.goto("/dashboard");
      const stats = timeline.getByRole("region", { name: "Advertising activity" });
      for (const name of ["Ad requests", "Approved ads", "Running ads"]) {
        const label = stats.locator("dt").filter({ hasText: new RegExp(`^${name}$`) });
        await expect(label.locator("..").locator("dd")).toHaveText("1");
      }
    });

    await test.step("A separate merchant has an empty timeline and cannot access the owner queue", async () => {
      await otherPage.goto("/ad-timeline");
      await expect(otherPage.getByRole("heading", { name: "No advertisement requests yet" })).toBeVisible();
      await expect(otherPage.getByText(title, { exact: true })).toHaveCount(0);
      await otherPage.goto("/admin/ad-requests");
      await expect(otherPage.getByRole("main").getByRole("alert")).toContainText("Owner access required.");
      await expect(otherPage.getByRole("searchbox", { name: "Search requests" })).toHaveCount(0);
    });

    expect(checkOwner(), "unexpected console errors in the owner workflow").toBe(0);
    expect(checkMerchant(), "unexpected console errors in the merchant workflow").toBe(0);
    checkOther();
  } finally {
    await Promise.all([merchantContext.close(), otherContext.close()]);
    await clean();
  }
});
