import { configDefaults, defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Needs a real MongoDB: CI runs it in the integration job, which sets this variable.
    exclude: [
      ...configDefaults.exclude,
      ...(process.env.CART_INTEGRATION_MONGODB_URI ? [] : ["src/lib/cart/get-or-create-cart.integration.test.ts"]),
    ],
    setupFiles: ["./vitest.setup.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
});
