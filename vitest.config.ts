import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const coreSrc = fileURLToPath(new URL("./packages/core/src/", import.meta.url));

export default defineConfig({
  resolve: {
    // Tests run against the core sources, so no build is needed first
    alias: [{ find: /^@bublik\/core\/(.*)\.js$/, replacement: `${coreSrc}$1.ts` }],
  },
  test: {
    // The desktop app has its own test setup in apps/desktop
    include: ["tests/**/*.test.ts"],
  },
});
