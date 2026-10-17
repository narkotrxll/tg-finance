import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";

const root = fileURLToPath(new URL(".", import.meta.url));
const coreSrc = resolve(root, "../../packages/core/src");

export default defineConfig({
  plugins: [vue()],
  resolve: {
    // The core sources live outside this package; they must use its database libraries.
    dedupe: ["drizzle-orm", "better-sqlite3"],
    alias: [
      { find: /^@bublik\/core\/(.*)\.js$/, replacement: `${coreSrc}/$1.ts` },
      { find: "@shared", replacement: resolve(root, "src/shared") },
      { find: "@", replacement: resolve(root, "src/renderer/src") },
    ],
  },
  test: {
    include: ["src/**/*.test.ts"],
    // Tests that need a DOM declare it per file: `// @vitest-environment happy-dom`.
    environment: "node",
  },
});
