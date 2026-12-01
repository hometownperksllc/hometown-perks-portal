import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { validateAdUpload } from "./ad-workflow";

export async function isStoredAdFile(
  db: SupabaseClient,
  bucket: "ad-request-files" | "ad-previews",
  path: string,
  approvedAt?: string | null,
): Promise<boolean> {
  const { data, error } = await db.storage.from(bucket).info(path);
  if (error && error.status !== 404 && error.statusCode !== "404" && error.statusCode !== "NoSuchKey") throw error;
  if (!data) return false;
  if (approvedAt !== undefined) {
    const proofTime = Date.parse(data.lastModified ?? data.metadata?.lastModified ?? data.createdAt);
    const approvalTime = Date.parse(approvedAt ?? "");
    if (!Number.isFinite(proofTime) || !Number.isFinite(approvalTime) || proofTime > approvalTime) return false;
  }
  return validateAdUpload({
    size: data.size ?? data.metadata?.size ?? 0,
    type: data.contentType ?? data.metadata?.mimetype ?? "",
  }) === null;
}
