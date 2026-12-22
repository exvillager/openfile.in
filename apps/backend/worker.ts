import { redis } from "@/config/redis";
import { cleanupService } from "@/container";
import { startServer } from "./serve";
import { logger } from "@/utils/logger";

export async function pushPendingFilesToQueue() {
  await cleanupService.requeuePendingAndFailedFiles();
}

if (process.env.NODE_ENV === "development") {
  await redis.flushall();
  await redis.flushdb();
}

// 1. Start BullMQ background worker for file deletion jobs
cleanupService.run_delete_file_worker();

// 2. Schedule periodic task intervals (with distributed locking)
cleanupService.runLinkCleanupInterval(process.env.CLEANUP_INTERVAL ?? "10m");
cleanupService.runFileRecoveryInterval(process.env.FILE_RECOVERY_INTERVAL ?? "10m");
cleanupService.runAbondonedFilesCleanupInterval(
  process.env.ABANDONED_FILES_CLEANUP_INTERVAL ?? "10m",
);

// 3. Instant recovery check on server boot
cleanupService
  .requeuePendingAndFailedFiles()
  .catch((err) => logger.error({ err }, "Failed initial requeue on startup"));

cleanupService
  .cleanAbondonedExpiredFiles()
  .catch((err) => logger.error({ err }, "Failed initial abandoned files cleanup on startup"));

startServer().catch((err) => {
  logger.error({ err }, "Server failed to start");
  process.exit(1);
});
