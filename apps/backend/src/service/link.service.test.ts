import { describe, it, expect } from "bun:test";
import type { ILinkRepo, Link } from "@/interface/link.interface";
import type { IDeleteFileRepo } from "@/interface/delete-file.interface";
import type { UserWithPlan } from "@/interface/user.interface";
import LinkService from "./link.service";

function makeLink(overrides: Partial<Link> = {}): Link {
  const now = new Date();
  return {
    id: "link-1",
    token: "tok-1",
    name: "Old Name",
    maxUploads: 10,
    uploadCount: 3,
    expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
    expireAfterFirstUpload: false,
    userId: "user-1",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeUser(planName: "free" | "pro" | "enterprise" = "pro"): UserWithPlan {
  return {
    id: "user-1",
    name: null,
    username: "alice",
    email: null,
    avatar: null,
    linkCount: 1,
    linkCountExpireAt: null,
    subscription: { planName },
  };
}

function makeService(existing: Link | null = makeLink()) {
  const evicted: string[] = [];
  const linkRepo = {
    findLinkDetailsByIdAndUser: async () => existing,
    updateLink: async (
      _id: string,
      _u: string,
      data: { name?: string; expiresAt?: Date; maxUploads?: number },
    ) =>
      existing
        ? {
            ...existing,
            ...(data.name !== undefined ? { name: data.name } : {}),
            ...(data.expiresAt !== undefined ? { expiresAt: data.expiresAt } : {}),
            ...(data.maxUploads !== undefined ? { maxUploads: data.maxUploads } : {}),
          }
        : null,
  } as unknown as ILinkRepo;

  const cache = {
    del: (k: string) => evicted.push(k),
  } as any;

  return {
    svc: new LinkService(linkRepo, {} as IDeleteFileRepo, cache),
    evicted,
  };
}

describe("LinkService.updateLink", () => {
  it("renames, updates maxUploads, clamps expiration to plan limit, and invalidates cache", async () => {
    const { svc, evicted } = makeService();
    const farFuture = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();

    const res: any = await svc.updateLink("link-1", makeUser("pro"), {
      name: "  Renamed  ",
      maxUploads: 50,
      expiresAt: farFuture,
    });

    expect(res.statusCode).toBe(200);
    expect(res.data.name).toBe("Renamed");
    expect(res.data.maxUploads).toBe(50);
    // Clamped to 15 days for pro plan.
    const diffDays = (new Date(res.data.expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000);
    expect(diffDays).toBeLessThanOrEqual(15.01);
    expect(evicted).toEqual(["link:tok-1"]);
  });

  it("rejects maxUploads below current uploadCount", async () => {
    const { svc } = makeService(makeLink({ uploadCount: 5 }));
    const err = await svc.updateLink("link-1", makeUser("pro"), { maxUploads: 4 }).catch((e) => e);
    expect(err.statusCode).toBe(400);
  });

  it("rejects maxUploads above plan limit", async () => {
    const { svc } = makeService(makeLink({ uploadCount: 0 }));
    const err = await svc
      .updateLink("link-1", makeUser("free"), { maxUploads: 10 })
      .catch((e) => e);
    expect(err.statusCode).toBe(400);
  });

  it("rejects past expiration dates", async () => {
    const { svc } = makeService();
    const past = new Date(Date.now() - 60_000).toISOString();
    const err = await svc
      .updateLink("link-1", makeUser("pro"), { expiresAt: past })
      .catch((e) => e);
    expect(err.statusCode).toBe(400);
  });

  it("returns 404 when link is not found", async () => {
    const { svc } = makeService(null);
    const err = await svc.updateLink("missing", makeUser("pro"), { name: "New" }).catch((e) => e);
    expect(err.statusCode).toBe(404);
  });
});
