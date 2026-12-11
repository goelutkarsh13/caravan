import "dotenv/config";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "sync-server/**/*.test.ts"],
    // DB-backed tests share one database; run files one at a time.
    fileParallelism: false,
    testTimeout: 15_000,
  },
});
