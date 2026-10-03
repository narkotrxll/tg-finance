// Builds the Mini App into dist/webapp; the bot serves it at /app/.
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  root,
  base: "/app/",
  oxc: {
    jsx: { runtime: "automatic", importSource: "preact" },
  },
  build: {
    outDir: fileURLToPath(new URL("../dist/webapp", import.meta.url)),
    emptyOutDir: true,
    target: "es2020",
  },
  server: {
    // `npm run dev:webapp`: the API comes from the running bot
    proxy: { "/api": "http://127.0.0.1:8787" },
  },
});
