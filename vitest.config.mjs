import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname) } },
  test: {
    include: ["tests/**/*.test.js"],
    fileParallelism: false,            // all files share one test database
    globalSetup: ["tests/globalSetup.js"],
    env: { PAYSTACK_SECRET_KEY: "sk_test_unit_secret", SITE_URL: "http://localhost:3000", DATABASE_URL: process.env.TEST_DATABASE_URL || "postgres://postgres@localhost:54329/xtensions_test" },
    testTimeout: 20000,
  },
});
