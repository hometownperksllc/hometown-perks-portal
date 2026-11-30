export const minimumPasswordLength = 12;
export const maximumPasswordLength = 128;

export function isNewPassword(value: unknown): value is string {
  return typeof value === "string" && value.length >= minimumPasswordLength && value.length <= maximumPasswordLength;
}

export function normalizeAccountEmail(value: unknown) {
  if (typeof value !== "string") return null;
  const email = value.trim();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}
