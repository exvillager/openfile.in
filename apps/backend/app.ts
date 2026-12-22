import { Diesel } from "diesel-core";
import { cors } from "diesel-core/cors";
import { httpRequestsCounter, httpResponseTime, registry } from "./metrics";
import { diesel_auth_router } from "@/api/routes/auth.routes";
import { diesel_link_router } from "@/api/routes/link.routes";
import { diesel_file_router } from "@/api/routes/file.routes";
import { diesel_app_lock_router } from "@/api/routes/app-lock.routes";
import { CONFIG } from "@/config";
import { REQUEST_ID_CTX_KEY, REQUEST_ID_HEADER, resolveRequestId } from "@/utils/request-id";
import { getLogContext, logger, runWithLogContext } from "@/utils/logger";

// Turns a raw request URL into a low-cardinality, secret-free metric & log path.
// Drops the query string (upload/validate endpoints carry `?token=...`, which
// must never land in /metrics or access logs) and collapses dynamic path segments
// (ids, uuids, tokens) so labels stay bounded.
function sanitizePath(rawUrl: string): string {
  let path = rawUrl;
  try {
    path = new URL(rawUrl, "http://local").pathname;
  } catch {
    path = rawUrl.split("?")[0];
  }
  return (
    path
      .split("/")
      .map((seg) => {
        if (!seg) return seg;
        if (/^\d+$/.test(seg)) return ":id";
        if (/^[0-9a-fA-F-]{16,}$/.test(seg)) return ":id";
        if (seg.length > 24) return ":token";
        return seg;
      })
      .join("/") || "/"
  );
}

function applyResponseHeaders(res: Response, requestId: string): Response {
  const setHeaders = (headers: Headers) => {
    headers.set(REQUEST_ID_HEADER, requestId);
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
    headers.set("X-Frame-Options", "DENY");
    headers.set("Referrer-Policy", "no-referrer");
    headers.set("X-XSS-Protection", "0");
    headers.set("X-Content-Type-Options", "nosniff");
  };

  try {
    setHeaders(res.headers);
    return res;
  } catch {
    const headers = new Headers(res.headers);
    setHeaders(headers);
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  }
}

export function createApp() {
  const app = new Diesel({});

  const allowedOrigins = CONFIG.CORS_ORIGINS?.split(",") || [];

  app
    // CORS
    .use(
      cors({
        origin: allowedOrigins,
        credentials: true,
        allowedHeaders: ["Content-Type", "Authorization", REQUEST_ID_HEADER],
        exposedHeaders: [REQUEST_ID_HEADER],
      }),
    )

    // Make request id available via ctx for any route/middleware that reads it
    .addHooks("onRequest", (ctx) => {
      const requestId =
        getLogContext()?.requestId ?? resolveRequestId(ctx.req.headers.get(REQUEST_ID_HEADER));
      ctx.set(REQUEST_ID_CTX_KEY, requestId);
    })

    // Health & monitoring
    .get("/", () => new Response("Welcome to openfile"))
    .get("/health", (c: any) => c.text("i'm good lady boy!"))
    .get("/metrics", async (c: any) => {
      const metrics = await registry.metrics();
      return c.text(metrics, 200, { "Content-Type": registry.contentType });
    });

  // API routes
  app.sub("/api/v1/auth/*", diesel_auth_router);
  app.sub("/api/v1/link/*", diesel_link_router);
  app.sub("/api/v1/file/*", diesel_file_router);
  app.sub("/api/v1/lock/*", diesel_app_lock_router);

  // Wrap app.fetch so every request runs in an AsyncLocalStorage context
  // (`requestId` + `userId`), and every response—including sub-routers,
  // middleware rejections, HTTPExceptions, and 404s—gets headers, metrics,
  // and a structured access log.
  const originalFetch = app.fetch.bind(app);
  app.fetch = ((req: Request, ...rest: unknown[]) => {
    const requestId = resolveRequestId(req.headers.get(REQUEST_ID_HEADER));
    const start = Date.now();

    return runWithLogContext({ requestId }, async () => {
      let res: Response;
      try {
        res = await (originalFetch as any)(req, ...rest);
      } catch (err) {
        const durationMs = Date.now() - start;
        const path = sanitizePath(req.url);
        httpRequestsCounter.labels(req.method, path, "500").inc();
        httpResponseTime.labels(req.method, path, "500").observe(durationMs / 1000);
        logger.error(
          { err, method: req.method, path, status: 500, duration_ms: durationMs },
          "http request",
        );
        throw err;
      }

      const durationMs = Date.now() - start;
      const path = sanitizePath(req.url);
      const status = res.status;

      httpRequestsCounter.labels(req.method, path, status.toString()).inc();
      httpResponseTime.labels(req.method, path, status.toString()).observe(durationMs / 1000);

      const accessFields = {
        method: req.method,
        path,
        status,
        duration_ms: durationMs,
      };
      if (status >= 500) {
        logger.error(accessFields, "http request");
      } else if (status >= 400) {
        logger.warn(accessFields, "http request");
      } else if (path === "/metrics") {
        logger.debug(accessFields, "http request");
      } else {
        logger.info(accessFields, "http request");
      }

      return applyResponseHeaders(res, requestId);
    });
  }) as typeof app.fetch;

  return app;
}
