// HTTP server of the bot: Monobank's webhook, the Mini App and its API. Only needed when the
// computer is reachable from the internet over HTTPS (PUBLIC_URL), e.g. through Tailscale Funnel.
import http from "node:http";
import { deriveSecret } from "@bublik/core/security/secrets.js";

export interface HttpServerOptions {
  host: string;
  port: number;
  onMonobankWebhook: (payload: unknown) => Promise<void>;
  /** Mini App JSON API: returns false when the path is not an API route. */
  handleApi?: (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => Promise<boolean>;
  /** Mini App files: returns false when the path is not an app file. */
  serveStatic?: (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => boolean;
}

const MAX_BODY_BYTES = 256 * 1024;

/** Hidden path of the webhook: knowing it is what lets a request in. */
export function monobankWebhookPath(): string {
  return `/mono/${deriveSecret("monobank-webhook")}`;
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("BODY_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export function createHttpServer(options: HttpServerOptions): http.Server {
  const webhookPath = monobankWebhookPath();

  return http.createServer(async (req, res) => {
    let url: URL;
    try {
      url = new URL(req.url || "/", "http://localhost");
    } catch {
      res.writeHead(400).end();
      return;
    }

    if (url.pathname === "/health") {
      res.writeHead(200, { "Content-Type": "text/plain" }).end("ok");
      return;
    }

    if (url.pathname === webhookPath) {
      // Monobank checks the address with a GET before enabling the webhook
      if (req.method === "GET") {
        res.writeHead(200).end("ok");
        return;
      }
      if (req.method === "POST") {
        let payload: unknown;
        try {
          payload = JSON.parse(await readBody(req));
        } catch {
          res.writeHead(400).end();
          return;
        }
        // Answer right away: Monobank waits only a few seconds and retries otherwise
        res.writeHead(200).end("ok");
        options.onMonobankWebhook(payload).catch((err) => console.error("Monobank webhook handling failed:", err));
        return;
      }
    }

    if (options.handleApi && (await options.handleApi(req, res, url))) return;
    if (options.serveStatic && options.serveStatic(req, res, url)) return;

    res.writeHead(404).end();
  });
}

export function startHttpServer(options: HttpServerOptions): Promise<http.Server> {
  const server = createHttpServer(options);
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, options.host, () => resolve(server));
  });
}
