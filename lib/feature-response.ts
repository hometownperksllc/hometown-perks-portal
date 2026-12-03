export const privateHeaders = { "Cache-Control": "private, no-store" };

export function featureError(error: string, status: number) {
  return Response.json({ error }, { status, headers: privateHeaders });
}

export function databaseFeatureError(error: { code?: string }, fallback: string) {
  if (error.code === "40001") return featureError("This record changed. Reload it and try again.", 409);
  if (error.code === "42501") return featureError("You don’t have access to this action.", 403);
  if (error.code === "P0002") return featureError("Record not found.", 404);
  if (["23503", "23514", "22007", "22008", "22023"].includes(error.code ?? "")) {
    return featureError("Check the values and the current state of this record.", 400);
  }
  return featureError(fallback, 503);
}

export function revisionNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < 2147483647;
}
