import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.PORT ?? 3000);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./tests/e2e",
  // Test files share sample personas (and their PAN), so they run one at a time.
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL, trace: "off" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  // Needs the local stack (npm run db:up && npm run db:migrate) and a production
  // build (npm run build). The AI is switched off for deterministic results.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `LLM_API_KEY= LOGIN_IP_LIMIT=1000 ADMIN_EMAILS=bootstrap-admin.e2e@example.test npm run start -- --port ${PORT}`,
        url: baseURL,
        reuseExistingServer: true,
        timeout: 120_000,
      },
});
