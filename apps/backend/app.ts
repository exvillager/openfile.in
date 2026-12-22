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

    // Stamp request start time for metrics/access logs, and pick up the request id
    // (client-sent X-Request-Id, or a fresh one) for tracing
    .addHooks("onRequest", (ctx) => {
      ctx.set("_start", Date.now());
      const requestId =
        getLogContext()?.requestId ?? resolveRequestId(ctx.req.headers.get(REQUEST_ID_HEADER));
      ctx.set(REQUEST_ID_CTX_KEY, requestId);
    })

    // Echo the request id back so client and server can correlate the request
    .addHooks("onSend", async (ctx, res) => {
      if (!res) return;
      const requestId = ctx.get<string>(REQUEST_ID_CTX_KEY);
      if (requestId) res.headers.set(REQUEST_ID_HEADER, requestId);
      return res;
    })

    // Prometheus metrics & structured access log
    .addHooks("onSend", async (ctx, res): Promise<undefined> => {
      if (!res) return;
      const durationMs = Date.now() - (ctx.get<number>("_start") ?? Date.now());
      const path = sanitizePath(ctx.req.url);
      const status = res.status;
      httpRequestsCounter.labels(ctx.req.method, path, status.toString()).inc();
      httpResponseTime.labels(ctx.req.method, path, status.toString()).observe(durationMs / 1000);

      const accessFields = {
        method: ctx.req.method,
        path,
        status,
        duration_ms: durationMs,
      };
      if (status >= 500) {
        logger.error(accessFields, "http request");
      } else if (status >= 400) {
        logger.warn(accessFields, "http request");
      } else if (path === "/metrics" || path === "/health") {
        logger.debug(accessFields, "http request");
      } else {
        logger.info(accessFields, "http request");
      }
    })

    // Security headers
    .addHooks("onSend", async (_ctx, res) => {
      if (!res) return;
      res.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
      res.headers.set("X-Frame-Options", "DENY");
      res.headers.set("Referrer-Policy", "no-referrer");
      res.headers.set("X-XSS-Protection", "0");
      res.headers.set("X-Content-Type-Options", "nosniff");
      return res;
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

  // Wrap app.fetch so every log emitted during a request shares the same
  // AsyncLocalStorage context (requestId + authenticated userId).
  const originalFetch = app.fetch.bind(app);
  app.fetch = ((req: Request, ...rest: unknown[]) => {
    const requestId = resolveRequestId(req.headers.get(REQUEST_ID_HEADER));
    return runWithLogContext({ requestId }, () => (originalFetch as any)(req, ...rest));
  }) as typeof app.fetch;

  return app;
}
