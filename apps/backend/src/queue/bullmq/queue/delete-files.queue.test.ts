import { describe, it, expect, mock } from "bun:test";

const added: any[][] = [];
mock.module("bullmq", () => ({
  Queue: class {
    addBulk = async (jobs: any[]) => {
      added.push(jobs);
      return jobs;
    };
  },
}));
mock.module("../../../config/redis", () => ({ redis: {} }));

const { enqueueFileDeletes } = await import("./delete-files.queue");

const files = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `id-${i}`, url: `https://x/${i}`, extra: 1 }));

describe("enqueueFileDeletes", () => {
  it("queues one job for a small link instead of one per file", async () => {
    added.length = 0;
    await enqueueFileDeletes("link-1", files(100));
    expect(added).toHaveLength(1);
    expect(added[0]).toHaveLength(1);
    expect(added[0][0].data.linkId).toBe("link-1");
    expect(added[0][0].data.files).toHaveLength(100);
    // only id + url go into the job payload
    expect(added[0][0].data.files[0]).toEqual({ id: "id-0", url: "https://x/0" });
  });

  it("splits into jobs of at most 1000 files", async () => {
    added.length = 0;
    await enqueueFileDeletes("link-1", files(2500));
    expect(added[0].map((job: any) => job.data.files.length)).toEqual([1000, 1000, 500]);
  });

  it("queues nothing for an empty list", async () => {
    added.length = 0;
    await enqueueFileDeletes("link-1", []);
    expect(added).toHaveLength(0);
  });
});
