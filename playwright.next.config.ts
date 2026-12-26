import { defineConfig } from "@playwright/test";
import { randomUUID } from "node:crypto";

// Synthetic preview password only. No real account, provider key or external API.
process.env.NEXT_UI_TEST_PASSWORD ||= randomUUID();
const host = "http://127.0.0.1:4317";
export default defineConfig({
  testDir:"./tests/smoke",
  testMatch:"next-ui.spec.ts",
  timeout:45000,
  workers:1,
  reporter:"list",
  use:{baseURL:host, trace:"retain-on-failure", screenshot:"only-on-failure",
    launchOptions:process.env.NEXT_UI_BROWSER ? {executablePath:process.env.NEXT_UI_BROWSER}:{}},
  webServer:{command:"npm exec --workspace frontend -- vite --host 127.0.0.1 --port 4317 --strictPort",
    url:host, reuseExistingServer:process.env.NEXT_UI_REUSE_SERVER==="1",
    env:{VITE_PREVIEW_PASSWORD:process.env.NEXT_UI_TEST_PASSWORD,VITE_API_URL:"http://127.0.0.1:48999",VITE_CLERK_PUBLISHABLE_KEY:""},
    timeout:60000}
});
