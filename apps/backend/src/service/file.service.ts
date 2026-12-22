import { redis } from "../config/redis";
import { ApiError } from "../utils/apiError";
import ApiResponse from "../utils/apiRespone";
import {
  FileFilterValue,
  IFileRepo,
  IFileService,
  NotifyUploadParams,
} from "../interface/file.interface";
import { IStorage } from "../interface/storage.interface";
import { ILinkRepo, Link } from "../interface/link.interface";
import { IDeleteFileRepo } from "../interface/delete-file.interface";
import { enqueueFileDeletes } from "../queue/bullmq/queue/delete-files.queue";
import { PENDING_UPLOAD_GRACE, UPLOAD_URL_TTL } from "../../constant";
import { logger } from "../utils/logger";

export default class FileService implements IFileService {
  private static instance: FileService;

  constructor(
    private fileRepository: IFileRepo,
    private storageService: IStorage,
    private link_repository: ILinkRepo,
    private deletedFileRepository: IDeleteFileRepo,
  ) {}

  static getInstance(
    fileRepository: IFileRepo,
    storageService: IStorage,
    link_repository: ILinkRepo,
    deletedFileRepository: IDeleteFileRepo,
  ) {
    if (!FileService.instance) {
      FileService.instance = new FileService(
        fileRepository,
        storageService,
        link_repository,
        deletedFileRepository,
      );
    }
    return FileService.instance;
  }

  uploadPreSignedUrl = async (link: Link, mimeType: string, fileSize: number) => {
    const presigned = await this.storageService.generatePresignedUploadUrl(mimeType, fileSize);
    if (!presigned) {
      throw new ApiError("Failed to generate upload URL.", 500);
    }

    const { url, key } = presigned;

    // create expiresAt so later we can delete pending files if they are expired.
    const expiresAt = new Date(Date.now() + (UPLOAD_URL_TTL + PENDING_UPLOAD_GRACE) * 1000);

    const pendingFile = await this.fileRepository.createPendingFile({
      linkId: link.id,
      userId: link.userId,
      url: this.storageService.getObjectUrl(key),
      key,
      size: BigInt(fileSize),
      expiresAt,
    });

    // Refuse to leak an untracked key into the bucket.
    if (!pendingFile) {
      throw new ApiError("Failed to reserve the upload.", 500);
    }

    return new ApiResponse(200, "URL generated successfully", { url, key });
  };

  /**
   * Confirms the reservation created by uploadPreSignedUrl. This is the only place a
   * file becomes visible to the rest of the app.
   */
  notifyUpload = async ({ link, s3Key, fileSize, name }: NotifyUploadParams) => {
    const [fileRes, linkRes] = await this.fileRepository.confirmUpload({
      key: s3Key,
      linkId: link.id,
      userId: link.userId,
      name: name ?? "",
      size: BigInt(fileSize),
    });

    // No PENDING row for this key on this link: the key was never issued here, it was
    // already confirmed, or the sweep reclaimed it after the deadline passed.
    if (!fileRes) {
      throw new ApiError("No pending upload found for this key.", 404);
    }

    if (!linkRes) {
      throw new ApiError("Partial failure updating DB.", 500);
    }

    return new ApiResponse(201, "File metadata stored and link updated.", {});
  };

  getDownloadPreSignedUrl = async (userId: string, token: string, fileId: string) => {
    const link = await this.fileRepository.findLinkByTokenAndUserId(token, userId);
    if (!link) {
      throw new ApiError("Invalid link or unauthorized", 404);
    }

    const file = await this.fileRepository.findFileByIdUserIdAndLinkId(fileId, userId, link.id);
    if (!file) {
      throw new ApiError("File not found or unauthorized", 404);
    }

    const cacheKey = `signed-url:${fileId}`;
    const cached = await redis.get(cacheKey);
    if (cached) {
      const cachedStr = cached.toString();
      const { url } = JSON.parse(cachedStr);
      return new ApiResponse(200, "URL generated successfully", { url });
    }

    const url = await this.storageService.generateSignedDownloadUrl(file.key);
    // The signed URL itself is valid for 3600s, so cache it for less than that.
    // Caching for the full 3600 handed the last callers a URL about to expire.
    await redis.set(cacheKey, JSON.stringify({ url }), "EX", 3000);

    return new ApiResponse(200, "URL generated successfully", { url });
  };

  storageUsed = async (userId: string) => {
    const storageUsed = await this.fileRepository.storageUsed(userId);
    if (!storageUsed) throw new ApiError("Failed to get storage used", 500);
    return new ApiResponse(200, "Storage used fetched successfully", {
      storageUsed: Number(storageUsed.totalSize),
    });
  };

  getFilesByLinkAndToken = async (
    token: string,
    userId: string,
    page: number,
    limit: number,
    skip: number,
  ) => {
    const link = await this.fileRepository.findLinkByTokenAndUserId(token, userId);

    if (!link) {
      throw new ApiError("Link not found or Unauthorized", 404);
    }

    const files = await this.fileRepository.getFiles(link.id, userId, skip, limit);

    if (!files) {
      throw new ApiError("No files found or Unauthorized", 404);
    }

    const safeFiles = files.map((file) => ({
      ...file,
      size: Number(file.size),
    }));

    return new ApiResponse(200, "Files fetched successfully", {
      files: safeFiles,
      pagination: {
        page,
        limit,
      },
    });
  };

  delete_a_file_from_a_link = async (link_id: string, file_id: string, user_id: string) => {
    const link = await this.link_repository.findLinkByIdAndUser(link_id, user_id);
    if (!link) {
      throw new ApiError("Link is expired or doesn't exist.", 404);
    }
    const file = await this.fileRepository.get_file_by_id_and_userid(file_id, user_id);
    if (!file) {
      throw new ApiError("File doesn't exist or Unauthorized", 404);
    }

    if (file.uploadLinkId !== link.id) {
      throw new ApiError("Unauthorized", 403);
    }

    // 1. Create tracking record in deleted_files table so recovery worker can track status
    await this.deletedFileRepository.createMany([{ id: file.id, url: file.url }], link.id);

    // 2. Delete file row from files table (fail-safe: if DB delete fails, no S3 queue job is dispatched)
    const deleted = await this.fileRepository.delete_file_from_link(file.id, link.id, user_id);
    if (!deleted) {
      throw new ApiError("Failed to delete file.", 500);
    }

    // 3. Dispatch background worker job for S3 cleanup (if this fails, recovery worker will retry PENDING state)
    await enqueueFileDeletes(link.id, [{ id: file.id, url: file.url }]);

    // 4. Safely clear redis cache
    redis.del(`signed-url:${file.id}`).catch((err) => {
      logger.error({ err, fileId: file.id }, "Failed to delete redis cache for file");
    });

    return new ApiResponse(200, "File deleted successfully", {});
  };

  bulk_delete_files_from_a_link = async (link_id: string, file_ids: string[], user_id: string) => {
    const link = await this.link_repository.findLinkByIdAndUser(link_id, user_id);
    if (!link) {
      throw new ApiError("Link is expired or doesn't exist.", 404);
    }

    const uniqueIds = Array.from(new Set(file_ids));
    const matching = await this.fileRepository.findFilesByIdsAndLink(uniqueIds, link.id, user_id);
    if (matching.length === 0) {
      return new ApiResponse(200, "0 file(s) deleted successfully", { deleted: 0, deletedIds: [] });
    }

    // Create tracking records first so the recovery worker can still clean S3 if a later step fails.
    await this.deletedFileRepository.createMany(matching, link.id);

    const deleted = await this.fileRepository.bulk_delete_files_from_link(
      matching.map((f) => f.id),
      link.id,
      user_id,
    );

    if (deleted.length > 0) {
      await enqueueFileDeletes(link.id, deleted);
      await Promise.allSettled(deleted.map((f) => redis.del(`signed-url:${f.id}`)));
    }

    return new ApiResponse(200, `${deleted.length} file(s) deleted successfully`, {
      deleted: deleted.length,
      deletedIds: deleted.map((f) => f.id),
    });
  };

  updateFileFilter = async (
    link_id: string,
    file_id: string,
    user_id: string,
    filter: FileFilterValue,
  ) => {
    const link = await this.link_repository.findLinkByIdAndUser(link_id, user_id);
    if (!link) {
      throw new ApiError("Link doesn't exist or unauthorized.", 404);
    }

    const updated = await this.fileRepository.updateFileFilter(file_id, link.id, user_id, filter);
    if (!updated) {
      throw new ApiError("File doesn't exist or unauthorized.", 404);
    }

    return new ApiResponse(200, "File filter updated successfully", {
      id: updated.id,
      filter: updated.filter,
    });
  };

  bulkUpdateFileFilter = async (
    link_id: string,
    file_ids: string[],
    user_id: string,
    filter: FileFilterValue,
  ) => {
    const link = await this.link_repository.findLinkByIdAndUser(link_id, user_id);
    if (!link) {
      throw new ApiError("Link doesn't exist or unauthorized.", 404);
    }

    const updated = await this.fileRepository.bulkUpdateFileFilter(
      file_ids,
      link.id,
      user_id,
      filter,
    );

    return new ApiResponse(200, "File filters updated successfully", {
      updatedIds: updated.map((f) => f.id),
      filter,
    });
  };
}
