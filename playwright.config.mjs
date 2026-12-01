import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.PORTAL_E2E_PORT ?? 3100);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid test port.");
const baseURL = `http://localhost:${port}`;
const developmentOrigin = "https://xmugwsvdzdjywpejoprh.supabase.co";

if (process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") !== developmentOrigin) {
  throw new Error("Browser tests require the Hometown Perks development Supabase project.");
}
if (!process.env.SUPABASE_SECRET_KEY && !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error("Browser tests require a server key to provision synthetic accounts.");
}

const proxy = process.env.PORTAL_E2E_PROXY === "1" && process.env.HTTPS_PROXY
  ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" }
  : undefined;
const executablePath = process.env.PORTAL_E2E_CHROMIUM || undefined;
const trustedSpki = process.env.PORTAL_E2E_TRUSTED_SPKI;
if (trustedSpki && !/^[A-Za-z0-9+/]{43}=$/.test(trustedSpki)) {
  throw new Error("The browser certificate key pin must be a base64-encoded SHA-256 digest.");
}
const args = trustedSpki ? [`--ignore-certificate-errors-spki-list=${trustedSpki}`] : [];

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 12_000 },
  reporter: "list",
  outputDir: process.env.PORTAL_E2E_OUTPUT || "test-results",
  use: { baseURL, trace: "off", screenshot: "off", video: "off" },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], launchOptions: { executablePath, proxy, args } },
    },
  ],
  webServer: {
    command: process.env.PORTAL_E2E_BUILD === "1"
      ? `npm start -- --hostname localhost --port ${port}`
      : `npm run dev -- --hostname localhost --port ${port}`,
    url: baseURL,
    timeout: 90_000,
    reuseExistingServer: false,
    env: {
      PORTAL_ORIGIN: baseURL,
      INQUIRY_PUBLIC_ORIGIN: baseURL,
      PAID_ENROLLMENT_ENABLED: "false",
      RECURRING_BILLING_ENABLED: "false",
      SQUARE_ENVIRONMENT: "sandbox",
      SQUARE_ACCESS_TOKEN: "",
      SQUARE_SANDBOX_ACCESS_TOKEN: "",
      RESEND_API_KEY: "",
    },
  },
});
