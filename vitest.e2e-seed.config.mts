import { defineConfig } from "vitest/config";
import path from "path";

// Seeds the E2E database through the real Mongoose models.
// Run: npx vitest run -c vitest.e2e-seed.config.mts   (CI only; DB name is checked in the seed file)
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/test/e2e-seed/*.seed.ts"],
    testTimeout: 30000,
    hookTimeout: 30000,
  },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },
});
