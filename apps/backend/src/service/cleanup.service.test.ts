import { describe, it, expect, mock } from "bun:test";

mock.module("../config/redis", () => ({ redis: {} }));
mock.module("../queue/bullmq/queue/cleanup-queue", () => ({ cleanupQueue: {} }));
mock.module("../queue/bullmq/workers/delete-files.worker", () => ({ deleteFiles: async () => {} }));
const enqueued: string[] = [];
mock.module("../queue/bullmq/queue/delete-files.queue", () => ({
  enqueueFileDeletes: async (linkId: string) => {
    enqueued.push(linkId);
  },
}));

const { default: CleanupService } = await import("./cleanup.service");

// In-memory Link table: expired links with one file each, ids sortable like uuidv7.
function makeRepos(total: number, failRecordFor: string[] = []) {
  let rows = Array.from({ length: total }, (_, i) => {
    const id = `link-${String(i).padStart(4, "0")}`;
    return { id, files: [{ id: `file-${i}`, url: `https://x/${i}` }] };
  });
  const recorded: string[] = [];

  const linkRepo = {
    find_expired_links: async (limit: number, afterId?: string) =>
      rows.filter((r) => !afterId || r.id > afterId).slice(0, limit),
    delete_links_by_ids: async (ids: string[]) => {
      rows = rows.filter((r) => !ids.includes(r.id));
      return ids.map((id) => ({ id }));
    },
  };
  const deletedFileRepo = {
    createMany: async (_files: unknown[], linkId: string) => {
      if (failRecordFor.includes(linkId)) throw new Error("db down");
      recorded.push(linkId);
      return [];
    },
  };

  return { linkRepo, deletedFileRepo, recorded, remaining: () => rows.map((r) => r.id) };
}

const service = (r: ReturnType<typeof makeRepos>) =>
  new CleanupService(r.linkRepo as any, r.deletedFileRepo as any, {} as any, {} as any);

describe("cleanupExpiredLinks", () => {
  it("cleans every expired link in one run (OFFSET used to skip about half)", async () => {
    const repos = makeRepos(120);
    await service(repos).cleanupExpiredLinks();
    expect(repos.remaining()).toEqual([]);
    expect(repos.recorded).toHaveLength(120);
  });

  it("keeps a link whose files could not be recorded and still finishes the rest", async () => {
    const repos = makeRepos(120, ["link-0003", "link-0070"]);
    await service(repos).cleanupExpiredLinks();
    expect(repos.remaining()).toEqual(["link-0003", "link-0070"]);
    expect(repos.recorded).toHaveLength(118);
  });

  it("enqueues file deletes for each recorded link", async () => {
    enqueued.length = 0;
    const repos = makeRepos(3);
    await service(repos).cleanupExpiredLinks();
    expect(enqueued).toEqual(["link-0000", "link-0001", "link-0002"]);
  });
});
