import { cleanupQueue } from "../queue/bullmq/queue/cleanup-queue";
import { enqueueFileDeletes } from "../queue/bullmq/queue/delete-files.queue";
import { Job, Worker } from "bullmq";
import { ILinkRepo } from "../interface/link.interface";
import { IDeleteFileRepo } from "../interface/delete-file.interface";
import { deleteFiles } from "../queue/bullmq/workers/delete-files.worker";
import { ICache } from "../interface/cache.interface";
import { IFileRepo } from "../interface/file.interface";
import { redis } from "../config/redis";
import { MAX_DELETE_ATTEMPTS } from "../../constant";
import { logger } from "../utils/logger";

export default class CleanupService {
  private static instance: CleanupService;

  constructor(
    private linkRepository: ILinkRepo,
    private deletedFileRepo: IDeleteFileRepo,
    private fileRepository: IFileRepo,
    private cache: ICache,
  ) {}

  public static getInstance(
    linkRepository: ILinkRepo,
    deletedFileRepo: IDeleteFileRepo,
    fileRepository: IFileRepo,
    cache: ICache,
  ): CleanupService {
    if (!CleanupService.instance) {
      CleanupService.instance = new CleanupService(
        linkRepository,
        deletedFileRepo,
        fileRepository,
        cache,
      );
    }
    return CleanupService.instance;
  }

  /**
   * Executes a task exclusively across distributed server nodes using a Redis lock.
   */
  private async runExclusive(
    lockName: string,
    fn: () => Promise<void>,
    intervalMs: number = 60_000,
  ) {
    const lockKey = `lock:${lockName}`;
    const lockTtlMs = Math.min(Math.floor(intervalMs * 0.9), 10 * 60 * 1000);
    const acquired = await this.cache.setWithOptions(lockKey, "locked", {
      PX: lockTtlMs,
      NX: true,
    });

    if (!acquired) {
      logger.warn({ lockName }, "Cleanup task skipped: lock already held by another instance");
      return;
    }

    try {
      await fn();
    } catch (error) {
      logger.error({ err: error, lockName }, "Error in guarded cleanup execution");
    } finally {
      await this.cache.del(lockKey);
    }
  }

  parseInterval = (value: string): number => {
    const match = value.match(/^(\d+)(s|m|h)$/);
    if (!match) throw new Error("Invalid interval format. Use '10s', '5m', or '1h'.");

    const [, amountStr, unit] = match;
    const amount = parseInt(amountStr, 10);

    switch (unit) {
      case "s":
        return amount * 1000;
      case "m":
        return amount * 60 * 1000;
      case "h":
        return amount * 60 * 60 * 1000;
      default:
        throw new Error("Unsupported time unit.");
    }
  };

  /**
   * Generic runner to schedule any task function on a specified interval with distributed locking.
   */
  public runTaskInterval = (
    taskName: string,
    taskFn: () => Promise<void>,
    interval: string = "10m",
  ): NodeJS.Timeout => {
    const intervalMs = this.parseInterval(interval);
    return setInterval(async () => {
      await this.runExclusive(taskName, taskFn, intervalMs);
    }, intervalMs);
  };

  /**
   * Schedules periodic expired links cleanup.
   */
  public runLinkCleanupInterval = (interval = "10m") => {
    return this.runTaskInterval("cleanup-expired-links", this.cleanupExpiredLinks, interval);
  };

  /**
   * Schedules periodic recovery for pending/failed deleted files.
   */
  public runFileRecoveryInterval = (interval = "10m") => {
    return this.runTaskInterval(
      "requeue-pending-failed-files",
      this.requeuePendingAndFailedFiles,
      interval,
    );
  };

  /**
   * Schedules periodic cleanup of files that were never confirmed.
   */
  public runAbondonedFilesCleanupInterval = (interval = "10m") => {
    return this.runTaskInterval("clean-abondoned-files", this.cleanAbondonedExpiredFiles, interval);
  };

  // Backward compatibility alias for runLinkCleanupInterval
  public runInterval = async (interval = "10m") => {
    this.runLinkCleanupInterval(interval);
  };

  public addQueue = async (minute: number = 10) => {
    await cleanupQueue.add(
      "cleanup-expired-links",
      {},
      {
        repeat: { every: minute * 60 * 1000 },
        removeOnComplete: true,
      },
    );
  };

  public runWorker = async () => {
    new Worker(
      "cleanup",
      async () => {
        await this.runExclusive("cleanup-expired-links", this.cleanupExpiredLinks);
      },
      { connection: redis as any },
    );
  };

  public run_delete_file_worker = () => {
    logger.info("Starting delete file worker");
    new Worker(
      "delete-queue",
      async (job: Job) => {
        try {
          const { data } = job;
          const { linkId, files } = data;
          await deleteFiles(files, linkId);
        } catch (error) {
          logger.error({ err: error, jobId: job.id }, "File deletion job failed");
        }
      },
      {
        connection: redis as any,
        maxStalledCount: 2,
        limiter: { max: 20, duration: 1000 },
        concurrency: 3,
      },
    );
  };

  public LinkCleanup() {
    return {
      runWoker: this.runWorker,
      runInterval: this.runInterval,
      addQueue: this.addQueue,
    };
  }

  /**
   * Sweeps deleted_files DB table for PENDING or FAILED records and requeues them to BullMQ.
   */
  public requeuePendingAndFailedFiles = async () => {
    await this.requeueFilesByStatus("PENDING");
    await this.requeueFilesByStatus("FAILED", MAX_DELETE_ATTEMPTS);
    try {
      const capped = await this.deletedFileRepo.countRetryCapped(MAX_DELETE_ATTEMPTS);
      if (capped > 0) {
        logger.warn(
          { cappedCount: capped, maxAttempts: MAX_DELETE_ATTEMPTS },
          "Deleted files reached retry cap and are no longer retried",
        );
      }
    } catch (error) {
      logger.error({ err: error }, "Error counting retry-capped files");
    }
  };

  private requeueFilesByStatus = async (status: "PENDING" | "FAILED", maxAttempts?: number) => {
    try {
      let total = await this.deletedFileRepo.findExpiredLinkCount(status, maxAttempts);
      if (total === 0) return;

      logger.info({ status, total }, "Found deleted files to requeue");
      let offset = 0;
      const BATCH_SIZE = 100;

      while (total > 0) {
        const limit = Math.min(BATCH_SIZE, total);
        const files = await this.deletedFileRepo.findExpiredFiles(
          status,
          limit,
          offset,
          maxAttempts,
        );

        if (files.length === 0) break;

        const grouped = new Map<string, { id: string; url: string }[]>();
        for (const file of files) {
          const group = grouped.get(file.linkId) || [];
          group.push({ id: file.fileId, url: file.fileUrl });
          grouped.set(file.linkId, group);
        }

        for (const [linkId, groupedFiles] of grouped) {
          await enqueueFileDeletes(linkId, groupedFiles);
        }

        total = total - limit;
        offset = offset + limit;
        logger.info({ status, count: files.length }, "Requeued deleted files");
      }
    } catch (error) {
      logger.error({ err: error, status }, "Error requeuing deleted files");
    }
  };

  /**
   * Deletes files that were reserved for an upload but never confirmed.
   *
   * /upload-url creates the row as PENDING with an expiresAt, /notify-upload
   * flips it to CONFIRMED. If the client uploads to S3 and never notifies,
   * nothing confirms it and the object would sit in the bucket forever. Once
   * expiresAt has passed we drop the row and queue the object for deletion.
   */
  public cleanAbondonedExpiredFiles = async () => {
    try {
      const BATCH_SIZE = 100;

      while (true) {
        const abondonedFiles = await this.fileRepository.find_expired_pending_files(BATCH_SIZE);

        if (abondonedFiles.length === 0) break;

        const grouped = new Map<string, { id: string; url: string }[]>();
        for (const file of abondonedFiles) {
          const group = grouped.get(file.uploadLinkId) || [];
          group.push({ id: file.id, url: file.url });
          grouped.set(file.uploadLinkId, group);
        }

        for (const [linkId, groupedFiles] of grouped) {
          // Create deletedFile first so we can have source of truth for the files that needs to be Deleted.
          await this.deletedFileRepo.createMany(groupedFiles, linkId);

          // Delete from the actual file table.
          await this.fileRepository.delete_pending_files_by_ids(
            groupedFiles.map((file) => file.id),
          );

          // Now delete the Actual file Object. Not awaited: the deletedFile rows above
          // are the source of truth, and the recovery sweep requeues them if this fails.
          enqueueFileDeletes(linkId, groupedFiles).catch((err) =>
            logger.error({ err, linkId }, "Cleanup enqueue failed, recovery will retry"),
          );
        }

        logger.info({ count: abondonedFiles.length }, "Removed abandoned pending files");

        if (abondonedFiles.length < BATCH_SIZE) break;
      }
    } catch (error) {
      logger.error({ err: error }, "Error while cleaning abandoned files");
    }
  };

  /**
   * Sweeps database for expired links, records files into deleted_files, enqueues the file deletes, and deletes link.
   */
  public cleanupExpiredLinks = async () => {
    const BATCH_SIZE = 50;
    // Fixed cutoff so links that expire mid-run don't keep extending it.
    const now = new Date();
    let afterId: string | undefined;
    let cleaned = 0;

    try {
      while (true) {
        const expiredLinks = await this.linkRepository.find_expired_links(BATCH_SIZE, afterId, now);
        if (expiredLinks.length === 0) break;
        afterId = expiredLinks[expiredLinks.length - 1].id;

        // Record each link's files before deleting the link: the delete cascades to its
        // File rows, so a link whose files weren't recorded would leak its objects. Such a
        // link is skipped and retried next run. Sequential to stay within the DB pool.
        const recordedIds: string[] = [];
        for (const link of expiredLinks) {
          try {
            if (link.files.length > 0) {
              await this.deletedFileRepo.createMany(link.files, link.id);
              // Not awaited: the deletedFile rows are the source of truth and the
              // recovery sweep requeues them if this fails.
              enqueueFileDeletes(link.id, link.files).catch((err) =>
                logger.error(
                  { err, linkId: link.id },
                  "Cleanup enqueue failed, recovery will retry",
                ),
              );
            }
            recordedIds.push(link.id);
          } catch (err) {
            logger.error(
              { err, linkId: link.id },
              "Failed to record files of expired link, retrying next run",
            );
          }
        }

        await this.linkRepository.delete_links_by_ids(recordedIds);
        cleaned += recordedIds.length;

        if (expiredLinks.length < BATCH_SIZE) break;
      }
    } catch (error) {
      logger.error({ err: error }, "Error while cleaning up expired links");
    }

    if (cleaned > 0) logger.info({ cleaned }, "Cleaned up expired links");
  };
}
