import { describe, it, expect, mock, beforeEach } from "bun:test";
import type { AppLock, IAppLockRepo } from "@/interface/app-lock.interface";

// No Redis in unit tests: count calls instead, and fail like the real limiter past the limit.
let attempts = 0;
mock.module("@/utils/rate-limit", () => ({
  enforceRateLimit: async (_k: string, limit: number) => {
    attempts++;
    if (attempts > limit) throw Object.assign(new Error("Too many requests"), { statusCode: 429 });
  },
}));

const { AppLockService } = await import("./app-lock.service");

class FakeRepo implements IAppLockRepo {
  row: AppLock | null = null;
  findByUserId = async () => this.row;
  upsertPin = async (userId: string, pinHash: string, shouldLock: boolean) => {
    const now = new Date();
    this.row = { id: "1", userId, pinHash, shouldLock, createdAt: now, updatedAt: now };
    return this.row;
  };
  setShouldLock = async (_u: string, shouldLock: boolean) => {
    if (this.row) this.row = { ...this.row, shouldLock };
    return this.row;
  };
}

const repo = new FakeRepo();
const svc = AppLockService.getInstance(repo);
const U = "user-1";

const status = (e: unknown) => (e as { statusCode?: number }).statusCode;

describe("AppLockService", () => {
  beforeEach(() => {
    attempts = 0;
  });

  it("reports no PIN initially", async () => {
    expect(await svc.getStatus(U)).toEqual({ hasPin: false, shouldLock: false });
  });

  it("sets a first PIN without a current PIN, stores only a hash, enables lock", async () => {
    expect(await svc.setPin(U, "1234")).toEqual({ hasPin: true, shouldLock: true });
    expect(repo.row!.pinHash).not.toContain("1234");
    expect(repo.row!.pinHash.startsWith("$2")).toBe(true);
  });

  it("verifies the right PIN and rejects a wrong one with 403", async () => {
    await svc.verify(U, "1234");
    const err = await svc.verify(U, "9999").catch((e) => e);
    expect(status(err)).toBe(403);
  });

  it("requires the current PIN to change it", async () => {
    expect(status(await svc.setPin(U, "5678").catch((e) => e))).toBe(400);
    expect(status(await svc.setPin(U, "5678", "0000").catch((e) => e))).toBe(403);
    await svc.setPin(U, "5678", "1234");
    await svc.verify(U, "5678");
  });

  it("toggles shouldLock only with the right PIN, keeping it on PIN change", async () => {
    expect(status(await svc.setShouldLock(U, "0000", false).catch((e) => e))).toBe(403);
    expect(await svc.setShouldLock(U, "5678", false)).toEqual({ hasPin: true, shouldLock: false });
    await svc.setPin(U, "2468", "5678");
    expect(repo.row!.shouldLock).toBe(false);
  });

  it("rate-limits PIN checks", async () => {
    for (let i = 0; i < 5; i++) await svc.verify(U, "0000").catch(() => {});
    expect(status(await svc.verify(U, "2468").catch((e) => e))).toBe(429);
  });
});
