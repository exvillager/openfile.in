import { and, eq, inArray, sql } from "drizzle-orm";
import { redis } from "../../../config/redis";
import { storageService } from "@/container";
import { createDBClient } from "../../../config/db";
import { DrizzleClient } from "../../../repository/drizzle-repo/user.drizzle";
import { deletedFiles } from "../../../db";
import { logger } from "@/utils/logger";

interface FileItem {
  id: string;
  url: string;
}

// One DB client for the worker's lifetime (it used to open a new pg pool per job).
// Lazy, so importing this module doesn't open a pool.
let client: DrizzleClient | undefined;
const getDb = () => (client ??= createDBClient("drizzle") as DrizzleClient);

/**
 * Deletes a batch of files: one R2 DeleteObjects call for all of them, then one DB
 * update for the deleted ones and one for the failed ones (retried by the recovery
 * sweep). Jobs queued before batching carry a single file and work the same way.
 */
export async function deleteFiles(files: FileItem[], linkId: string) {
  if (files.length === 0) return;
  const db = getDb();

  // Skip files an earlier (duplicate) job already deleted.
  const done = await db
    .select({ fileId: deletedFiles.fileId })
    .from(deletedFiles)
    .where(
      and(
        inArray(
          deletedFiles.fileId,
          files.map((f) => f.id),
        ),
        eq(deletedFiles.status, "DELETED"),
      ),
    );
  const doneIds = new Set(done.map((row) => row.fileId));
  const todo = files.filter((f) => !doneIds.has(f.id));
  if (todo.length === 0) return;

  const { failedIds } = await storageService.deleteFiles(todo);
  const failed = new Set(failedIds);
  const deletedIds = todo.filter((f) => !failed.has(f.id)).map((f) => f.id);
  const now = new Date();

  await Promise.all([
    deletedIds.length > 0 &&
      db
        .update(deletedFiles)
        .set({ status: "DELETED", deletedAt: now, updatedAt: now })
        .where(inArray(deletedFiles.fileId, deletedIds)),
    failed.size > 0 &&
      db
        .update(deletedFiles)
        .set({ status: "FAILED", attempts: sql`${deletedFiles.attempts} + 1`, updatedAt: now })
        .where(inArray(deletedFiles.fileId, [...failed])),
  ]);

  if (deletedIds.length > 0) {
    redis.del(...deletedIds.map((id) => `signed-url:${id}`)).catch((err) => {
      logger.error({ err, linkId }, "Failed to delete signed-url cache for files");
    });
  }

  logger.info(
    { linkId, deleted: deletedIds.length, failed: failed.size, skipped: doneIds.size },
    "Delete batch processed",
  );
}
