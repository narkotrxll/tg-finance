// Serves the built Mini App (webapp/ → dist/webapp) at /app/.
import fs from "node:fs";
import path from "node:path";
import type http from "node:http";
import { fileURLToPath } from "node:url";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

// Telegram's own script is the only outside resource; data goes only to this server
const CSP =
  "default-src 'self'; script-src 'self' https://telegram.org; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'";

/** dist/webapp next to the compiled server, or the built copy when running from src with tsx. */
export function findWebappDir(): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [path.resolve(here, "../webapp"), path.resolve(here, "../../dist/webapp")];
  return candidates.find((dir) => fs.existsSync(path.join(dir, "index.html"))) ?? null;
}

export function createStaticHandler(rootDir: string | null) {
  return function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, url: URL): boolean {
    if (req.method !== "GET" && req.method !== "HEAD") return false;
    if (url.pathname === "/" || url.pathname === "/app") {
      res.writeHead(302, { Location: "/app/" }).end();
      return true;
    }
    if (!url.pathname.startsWith("/app/")) return false;
    if (!rootDir) {
      res
        .writeHead(503, { "Content-Type": "text/plain; charset=utf-8" })
        .end("Mini App is not built: run npm run build");
      return true;
    }

    let relative: string;
    try {
      relative = decodeURIComponent(url.pathname.slice("/app/".length));
    } catch {
      res.writeHead(400).end();
      return true;
    }
    let filePath = path.resolve(rootDir, relative || "index.html");
    // Never leave the build folder
    if (filePath !== rootDir && !filePath.startsWith(rootDir + path.sep)) {
      res.writeHead(404).end();
      return true;
    }
    // Unknown paths are app screens: answer with the app itself
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      if (path.extname(relative)) {
        res.writeHead(404).end();
        return true;
      }
      filePath = path.join(rootDir, "index.html");
    }

    const ext = path.extname(filePath);
    const isHashedAsset = relative.startsWith("assets/");
    res.writeHead(200, {
      "Content-Type": CONTENT_TYPES[ext] || "application/octet-stream",
      "Cache-Control": isHashedAsset ? "public, max-age=31536000, immutable" : "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      ...(ext === ".html" ? { "Content-Security-Policy": CSP } : {}),
    });
    if (req.method === "HEAD") {
      res.end();
    } else {
      fs.createReadStream(filePath).pipe(res);
    }
    return true;
  };
}
