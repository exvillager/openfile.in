import { Queue } from "bullmq";
import { redis } from "../../../config/redis";
import { MAX_KEYS_PER_DELETE } from "../../../utils/delete-objects";

export const deleteQueue = new Queue("delete-queue", {
  connection: redis,
  // Completed jobs are not needed once the DeletedFile row records the outcome.
  defaultJobOptions: { removeOnComplete: true, removeOnFail: 1000 },
});

/**
 * Queues the files in batches of up to 1000 (the DeleteObjects limit): one job, one R2
 * call and two DB updates per batch, instead of one of each per file.
 *
 * No per-file dedup id: a batch can't carry one. Duplicate jobs (e.g. the recovery sweep
 * requeuing rows that are still waiting in the queue) are harmless: the worker skips
 * files whose DeletedFile row is already DELETED, and deleting a missing object is a no-op.
 */
export const enqueueFileDeletes = async (linkId: string, files: { id: string; url: string }[]) => {
  if (files.length === 0) return [];

  const batches: { id: string; url: string }[][] = [];
  for (let i = 0; i < files.length; i += MAX_KEYS_PER_DELETE) {
    batches.push(files.slice(i, i + MAX_KEYS_PER_DELETE).map(({ id, url }) => ({ id, url })));
  }
  return deleteQueue.addBulk(
    batches.map((batch) => ({ name: "delete-queue", data: { linkId, files: batch } })),
  );
};
