import { describe, expect, it } from "bun:test";
import { Writable } from "node:stream";
import {
  createLogger,
  getLogContext,
  logger,
  runWithLogContext,
  setLogContext,
  stripUrlQuery,
} from "../src/utils/logger";

describe("logger", () => {
  it("strips query strings from URLs in error messages", () => {
    const raw =
      "Failed PUT https://bucket.r2.cloudflarestorage.com/obj?X-Amz-Signature=secret123&token=abc";
    expect(stripUrlQuery(raw)).toBe(
      "Failed PUT https://bucket.r2.cloudflarestorage.com/obj?[REDACTED]",
    );
  });

  it("propagates requestId and userId via AsyncLocalStorage", () => {
    expect(getLogContext()).toBeUndefined();

    const result = runWithLogContext({ requestId: "req-123" }, () => {
      expect(getLogContext()).toEqual({ requestId: "req-123" });
      setLogContext({ userId: "user-456" });
      expect(getLogContext()).toEqual({ requestId: "req-123", userId: "user-456" });
      return "ok";
    });

    expect(result).toBe("ok");
    expect(getLogContext()).toBeUndefined();
  });

  it("redacts sensitive E2E/auth fields and strips query strings from errors", () => {
    const chunks: string[] = [];
    const sink = new Writable({
      write(chunk, _enc, cb) {
        chunks.push(chunk.toString());
        cb();
      },
    });

    const testLogger = createLogger(sink);

    runWithLogContext({ requestId: "req-xyz", userId: "u-1" }, () => {
      testLogger.info(
        {
          authorization: "Bearer secret",
          password: "pw",
          pin: "1234",
          token: "tok",
          key: "enc-key",
          iv: "enc-iv",
          presignedUrl: "https://example.com?sig=1",
          fileName: "secret-doc.pdf",
          email: "user@example.com",
          safeField: "visible",
          err: new Error("fetch failed https://api.openfile.test/upload?token=secret-link-token"),
        },
        "test event",
      );
    });

    expect(chunks.length).toBe(1);
    const parsed = JSON.parse(chunks[0]);
    expect(parsed.level).toBe("INFO");
    expect(parsed.service).toBe("openfile-backend");
    expect(parsed.requestId).toBe("req-xyz");
    expect(parsed.userId).toBe("u-1");
    expect(parsed.safeField).toBe("visible");
    expect(parsed.authorization).toBe("[REDACTED]");
    expect(parsed.password).toBe("[REDACTED]");
    expect(parsed.pin).toBe("[REDACTED]");
    expect(parsed.token).toBe("[REDACTED]");
    expect(parsed.key).toBe("[REDACTED]");
    expect(parsed.iv).toBe("[REDACTED]");
    expect(parsed.presignedUrl).toBe("[REDACTED]");
    expect(parsed.fileName).toBe("[REDACTED]");
    expect(parsed.email).toBe("[REDACTED]");
    expect(parsed.err.message).toBe("fetch failed https://api.openfile.test/upload?[REDACTED]");
  });

  it("exports configured logger instance", () => {
    expect(typeof logger.info).toBe("function");
    expect(typeof logger.error).toBe("function");
  });
});
