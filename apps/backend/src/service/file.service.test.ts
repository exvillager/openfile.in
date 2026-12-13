import { describe, it, expect, mock } from "bun:test";
import type { IFileRepo, FileRow } from "@/interface/file.interface";
import type { ILinkRepo } from "@/interface/link.interface";
import type { IStorage } from "@/interface/storage.interface";
import type { IDeleteFileRepo } from "@/interface/delete-file.interface";

mock.module("../config/redis", () => ({
  redis: { get: async () => null, set: async () => "OK", del: async () => 1 },
}));
mock.module("../queue/bullmq/queue/delete-files.queue", () => ({
  enqueueFileDeletes: async () => {},
}));

const { default: FileService } = await import("./file.service");

function makeFile(overrides: Partial<FileRow> = {}): FileRow {
  const now = new Date();
  return {
    id: "file-1",
    url: "https://example.com/file",
    key: "uploads/file-1",
    name: "photo.jpg",
    size: BigInt(1024),
    keyUsed: false,
    status: "CONFIRMED",
    filter: null,
    expiresAt: null,
    uploadLinkId: "link-1",
    userId: "user-1",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeService(opts: { hasLink?: boolean; updatedFile?: FileRow | null }) {
  const linkRepo = {
    findLinkByIdAndUser: async () =>
      opts.hasLink === false ? null : { id: "link-1", token: "tok-1", files: [] },
  } as unknown as ILinkRepo;

  const fileRepo = {
    updateFileFilter: async (_f: string, _l: string, _u: string, filter: "HIDE" | null) =>
      opts.updatedFile === undefined ? makeFile({ filter }) : opts.updatedFile,
    bulkUpdateFileFilter: async (
      fileIds: string[],
      _l: string,
      _u: string,
      filter: "HIDE" | null,
    ) => fileIds.map((id) => ({ id, filter })),
  } as unknown as IFileRepo;

  return new FileService(fileRepo, {} as IStorage, linkRepo, {} as IDeleteFileRepo);
}

describe("FileService.updateFileFilter", () => {
  it("marks a file as HIDE and clears it back to null", async () => {
    const svc = makeService({});

    const hidden = await svc.updateFileFilter("link-1", "file-1", "user-1", "HIDE");
    expect(hidden.statusCode).toBe(200);
    expect(hidden.data).toEqual({ id: "file-1", filter: "HIDE" });

    const unhidden = await svc.updateFileFilter("link-1", "file-1", "user-1", null);
    expect(unhidden.statusCode).toBe(200);
    expect(unhidden.data).toEqual({ id: "file-1", filter: null });
  });

  it("throws 404 when link is missing or unauthorized", async () => {
    const svc = makeService({ hasLink: false });
    const err = await svc.updateFileFilter("link-1", "file-1", "user-1", "HIDE").catch((e) => e);
    expect(err.statusCode).toBe(404);
  });

  it("throws 404 when file is missing or not confirmed", async () => {
    const svc = makeService({ updatedFile: null });
    const err = await svc.updateFileFilter("link-1", "file-1", "user-1", "HIDE").catch((e) => e);
    expect(err.statusCode).toBe(404);
  });
});

describe("FileService.bulkUpdateFileFilter", () => {
  it("updates multiple files to HIDE or null", async () => {
    const svc = makeService({});
    const res = await svc.bulkUpdateFileFilter("link-1", ["f-1", "f-2"], "user-1", "HIDE");
    expect(res.statusCode).toBe(200);
    expect(res.data).toEqual({ updatedIds: ["f-1", "f-2"], filter: "HIDE" });
  });

  it("throws 404 when link is missing or unauthorized", async () => {
    const svc = makeService({ hasLink: false });
    const err = await svc.bulkUpdateFileFilter("link-1", ["f-1"], "user-1", "HIDE").catch((e) => e);
    expect(err.statusCode).toBe(404);
  });
});
