import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/**
 * The demo page has no server of its own: `/api` is forwarded to the VeriHealth API
 * (apps/api, `npm run dev` there), which holds the provider keys and the fallback chain.
 * Override the target with VERIHEALTH_API_URL.
 */
const API_URL = process.env["VERIHEALTH_API_URL"] ?? "http://127.0.0.1:8787";

export default defineConfig({
  root: "demo",
  plugins: [react()],
  server: {
    proxy: { "/api": { target: API_URL, changeOrigin: true } },
  },
  test: {
    root: ".",
    environment: "jsdom",
    include: ["tests/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/helpers/setup.ts"],
    restoreMocks: true,
  },
});
