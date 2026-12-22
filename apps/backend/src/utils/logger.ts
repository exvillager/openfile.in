import { AsyncLocalStorage } from "node:async_hooks";
import pino from "pino";

export interface LogContext {
  requestId?: string;
  userId?: string;
}

const logContextStorage = new AsyncLocalStorage<LogContext>();

/** Runs `fn` with an isolated request-scoped log context (`requestId`, `userId`). */
export function runWithLogContext<T>(ctx: LogContext, fn: () => T): T {
  return logContextStorage.run(ctx, fn);
}

/** Merges fields (e.g. `userId` after auth) into the active request log context. */
export function setLogContext(fields: Partial<LogContext>): void {
  const store = logContextStorage.getStore();
  if (store) Object.assign(store, fields);
}

export function getLogContext(): LogContext | undefined {
  return logContextStorage.getStore();
}

// Strip query strings from any URLs that appear in error messages (e.g. presigned
// R2/S3 URLs or link `?token=...` endpoints) so secrets never leak in logs.
const URL_WITH_QUERY_RE = /(https?:\/\/[^\s"'?]+)\?[^\s"']+/g;

export function stripUrlQuery(value: string): string {
  return value.replace(URL_WITH_QUERY_RE, "$1?[REDACTED]");
}

function serializeError(err: unknown) {
  if (!(err instanceof Error)) return err;
  const serialized = pino.stdSerializers.err(err);
  if (typeof serialized.message === "string") {
    serialized.message = stripUrlQuery(serialized.message);
  }
  if (typeof serialized.stack === "string") {
    serialized.stack = stripUrlQuery(serialized.stack);
  }
  return serialized;
}

// Paths that must never leave the process unredacted in an E2E-encrypted app.
const REDACT_PATHS = [
  "authorization",
  "Authorization",
  "cookie",
  "Cookie",
  "headers.authorization",
  "headers.cookie",
  "req.headers.authorization",
  "req.headers.cookie",
  "password",
  "passoword",
  "pin",
  "currentPin",
  "token",
  "accessToken",
  "refreshToken",
  "key",
  "iv",
  "url",
  "presignedUrl",
  "signedUrl",
  "s3Key",
  "fileUrl",
  "name",
  "fileName",
  "filename",
  "email",
  "to",
  "*.authorization",
  "*.cookie",
  "*.password",
  "*.passoword",
  "*.pin",
  "*.currentPin",
  "*.token",
  "*.accessToken",
  "*.refreshToken",
  "*.key",
  "*.iv",
  "*.presignedUrl",
  "*.signedUrl",
  "*.fileName",
  "*.filename",
  "*.email",
];

// Write JSON directly to stdout (no pino.transport worker threads, which break
// under `bun build --compile --aot` and add unnecessary overhead in containers).
export function createLogger(destination?: pino.DestinationStream) {
  return pino(
    {
      level: process.env.PINO_LOG_LEVEL || "info",
      base: {
        service: "openfile-backend",
        worker: process.env.OPENFILE_WORKER ?? "solo",
      },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: {
        level: (label) => ({ level: label.toUpperCase() }),
      },
      redact: {
        paths: REDACT_PATHS,
        censor: "[REDACTED]",
      },
      serializers: {
        err: serializeError,
        error: serializeError,
      },
      mixin() {
        const store = logContextStorage.getStore();
        if (!store) return {};
        const fields: LogContext = {};
        if (store.requestId) fields.requestId = store.requestId;
        if (store.userId) fields.userId = store.userId;
        return fields;
      },
    },
    destination,
  );
}

export const logger = createLogger();

export default logger;
