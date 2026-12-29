import { describe, it, expect, mock, beforeEach } from "bun:test";

let alreadyDeleted: string[] = [];
let failedIds: string[] = [];
let storageCalls: { id: string; url: string }[][] = [];
let updates: { status: string }[] = [];
let redisDel: string[][] = [];
let dbClientsCreated = 0;

const fakeDb = {
  select: () => ({
    from: () => ({ where: async () => alreadyDeleted.map((fileId) => ({ fileId })) }),
  }),
  update: () => ({
    set: (set: any) => ({
      where: async () => {
        updates.push({ status: set.status });
      },
    }),
  }),
};

mock.module("../../../config/db", () => ({
  createDBClient: () => {
    dbClientsCreated++;
    return fakeDb;
  },
}));
mock.module("@/container", () => ({
  storageService: {
    deleteFiles: async (files: any[]) => {
      storageCalls.push(files);
      return { failedIds };
    },
  },
}));
mock.module("../../../config/redis", () => ({
  redis: {
    del: async (...keys: string[]) => {
      redisDel.push(keys);
      return keys.length;
    },
  },
}));

const { deleteFiles } = await import("./delete-files.worker");

const file = (n: number) => ({ id: `id-${n}`, url: `https://x/${n}` });

describe("deleteFiles worker", () => {
  beforeEach(() => {
    alreadyDeleted = [];
    failedIds = [];
    storageCalls = [];
    updates = [];
    redisDel = [];
  });

  it("deletes the whole batch with one storage call and one DB update", async () => {
    await deleteFiles([file(1), file(2), file(3)], "link-1");
    expect(storageCalls).toHaveLength(1);
    expect(storageCalls[0].map((f) => f.id)).toEqual(["id-1", "id-2", "id-3"]);
    expect(updates).toEqual([{ status: "DELETED" }]);
    expect(redisDel).toEqual([["signed-url:id-1", "signed-url:id-2", "signed-url:id-3"]]);
  });

  it("marks only the failed files FAILED", async () => {
    failedIds = ["id-2"];
    await deleteFiles([file(1), file(2)], "link-1");
    expect(updates.map((u) => u.status).sort()).toEqual(["DELETED", "FAILED"]);
    expect(redisDel).toEqual([["signed-url:id-1"]]);
  });

  it("skips files a previous job already deleted", async () => {
    alreadyDeleted = ["id-1"];
    await deleteFiles([file(1), file(2)], "link-1");
    expect(storageCalls[0].map((f) => f.id)).toEqual(["id-2"]);
  });

  it("does nothing when every file is already deleted (duplicate job)", async () => {
    alreadyDeleted = ["id-1", "id-2"];
    await deleteFiles([file(1), file(2)], "link-1");
    expect(storageCalls).toHaveLength(0);
    expect(updates).toHaveLength(0);
  });

  it("reuses one DB client across jobs", async () => {
    await deleteFiles([file(1)], "link-1");
    await deleteFiles([file(2)], "link-1");
    expect(dbClientsCreated).toBe(1);
  });
});
