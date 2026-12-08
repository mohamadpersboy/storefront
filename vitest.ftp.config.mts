import { defineConfig } from "vitest/config";
import path from "path";

// Real-FTP tests (local/CI test server only). Run: npm run test:ftp
// Needs FTP_TEST_HOST, FTP_TEST_PORT, FTP_TEST_USER, FTP_TEST_PASSWORD, FTP_TEST_ROOT_DIR.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.ftptest.ts"],
    setupFiles: ["./vitest.setup.ts"],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 30000,
  },
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
});
