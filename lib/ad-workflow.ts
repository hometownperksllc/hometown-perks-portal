export const AD_STATUSES = [
  "Request Submitted",
  "Info Received",
  "In Design",
  "Ready for Review",
  "Changes Requested",
  "Approved",
  "Scheduled",
  "Running",
] as const;

export type AdStatus = (typeof AD_STATUSES)[number];
export type AdDecision = "Approved" | "Changes Requested";

export const AD_FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
export const AD_FILE_ACCEPT = ".jpg,.jpeg,.png,.webp,.pdf";
export const AD_FILE_LIMIT = 10 * 1024 * 1024;
export const AD_ATTACHMENT_LIMIT = 20;
export const AD_TEXT_LIMIT = 5000;

type ReviewState = {
  status: string;
  merchant_approval_status: string | null;
  preview_url?: string | null;
};

export function isAdStatus(status: unknown): status is AdStatus {
  return typeof status === "string" && AD_STATUSES.some((value) => value === status);
}

export function isAdDecision(decision: unknown): decision is AdDecision {
  return decision === "Approved" || decision === "Changes Requested";
}

export function adStatus(request: ReviewState): string {
  // Older clients saved the decision in a separate column while the request stayed in review.
  if (request.status === "Ready for Review" && request.preview_url !== null && request.merchant_approval_status === "Changes Requested") {
    return request.merchant_approval_status;
  }
  return request.status;
}

export function canSetOwnerAdStatus(request: ReviewState, status: string): boolean {
  if (!isAdStatus(status)) return false;
  if (status === adStatus(request)) return true;
  if (isAdDecision(status)) return false;
  if (status === "Ready for Review") return Boolean(request.preview_url) && request.merchant_approval_status === null;
  if (status === "Scheduled" || status === "Running") {
    return Boolean(request.preview_url) && request.merchant_approval_status === "Approved";
  }
  return true;
}

export function canReviewAd(request: ReviewState, previewPath: string): boolean {
  return request.status === "Ready for Review" && request.merchant_approval_status === null &&
    Boolean(previewPath) && request.preview_url === previewPath;
}

export function adProgress(status: string, hasRevision = false) {
  const reviewedStages = ["Approved", "Scheduled", "Running"];
  const stages: readonly AdStatus[] = status === "Changes Requested" || (hasRevision && reviewedStages.includes(status))
    ? AD_STATUSES
    : AD_STATUSES.filter((stage) => stage !== "Changes Requested");
  const activeIndex = stages.findIndex((stage) => stage === status);
  return stages.map((stage, index) => ({
    stage,
    state: index === activeIndex ? "current" : index < activeIndex ? "completed" : "upcoming",
  }));
}

export function validateAdUpload(file: Pick<File, "size" | "type">): string | null {
  if (!AD_FILE_TYPES.includes(file.type) || file.size <= 0 || file.size > AD_FILE_LIMIT) {
    return "Choose a JPG, PNG, WebP or PDF file up to 10 MB.";
  }
  return null;
}

const uploadName = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}-[a-zA-Z0-9._-]{1,160}$/i;

export function createAdUploadPath(userId: string, fileName: string, requestId?: string): string {
  const clean = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const suffix = clean.match(/\.(?:jpe?g|png|webp|pdf)$/i)?.[0] ?? "";
  const name = clean.length <= 160 ? clean : `${clean.slice(0, 160 - suffix.length)}${suffix}`;
  const folder = requestId ? `${userId}/${requestId}` : userId;
  return `${folder}/${crypto.randomUUID()}-${name || "attachment"}`;
}

export function isOwnedAdPath(path: unknown, userId: string, requestId?: string): path is string {
  const folder = requestId ? `${userId}/${requestId}/` : `${userId}/`;
  return typeof path === "string" && path.startsWith(folder) && uploadName.test(path.slice(folder.length));
}

export function advertisementReference(id: string) {
  return `AD-${id.toUpperCase()}`;
}

export function validRequestedDates(start: unknown, end: unknown) {
  function valid(value: unknown) {
    if (value == null || value === "") return true;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + "T00:00:00Z");
    return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value && value >= "0001-01-01";
  }
  return valid(start) && valid(end) && (!start || !end || String(start) <= String(end));
}
