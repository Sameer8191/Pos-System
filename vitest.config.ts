import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
      "server-only": fileURLToPath(
        new URL("./src/tests/server-only.ts", import.meta.url),
      ),
    },
  },
  test: {
    setupFiles: [fileURLToPath(new URL("./src/tests/setup.ts", import.meta.url))],
  },
});
