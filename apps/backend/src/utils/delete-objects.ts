import { DeleteObjectsCommand, type S3Client } from "@aws-sdk/client-s3";
import { extractKeyFromUrl, type DeleteFilesResult } from "../interface/storage.interface";
import { logger } from "./logger";

// S3/R2 DeleteObjects accepts at most 1000 keys per call.
export const MAX_KEYS_PER_DELETE = 1000;

/**
 * Deletes the files' objects with as few DeleteObjects calls as possible and reports
 * which file ids failed, so the caller can mark exactly those for retry. A missing
 * object counts as deleted (S3 doesn't report it as an error anyway).
 */
export async function deleteObjects(
  client: Pick<S3Client, "send">,
  bucket: string,
  files: { id: string; url: string }[],
): Promise<DeleteFilesResult> {
  const failed = new Set<string>();

  for (let i = 0; i < files.length; i += MAX_KEYS_PER_DELETE) {
    const batch = files.slice(i, i + MAX_KEYS_PER_DELETE);

    const idsByKey = new Map<string, string[]>();
    for (const file of batch) {
      try {
        const key = extractKeyFromUrl(file.url);
        idsByKey.set(key, [...(idsByKey.get(key) ?? []), file.id]);
      } catch {
        logger.warn({ fileId: file.id, url: file.url }, "Invalid file URL, cannot delete object");
        failed.add(file.id);
      }
    }
    if (idsByKey.size === 0) continue;

    try {
      // Sequential on purpose: a 1000-key call is already big; don't fire several at once.
      // eslint-disable-next-line no-await-in-loop
      const res = await client.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          // Quiet: the response lists only the keys that failed.
          Delete: { Objects: [...idsByKey.keys()].map((Key) => ({ Key })), Quiet: true },
        }),
      );

      const errors = (res.Errors ?? []).filter((err) => err.Code !== "NoSuchKey");
      if (errors.length > 0) {
        logger.warn({ errors, count: errors.length }, "Some objects failed to delete");
      }
      for (const err of errors) {
        const ids = idsByKey.get(err.Key ?? "");
        // An error we can't map to a key: fail the whole batch rather than wrongly mark it deleted.
        for (const id of ids ?? [...idsByKey.values()].flat()) failed.add(id);
      }
    } catch (err) {
      logger.error({ err, count: idsByKey.size }, "DeleteObjects call failed");
      for (const ids of idsByKey.values()) for (const id of ids) failed.add(id);
    }
  }

  return { failedIds: [...failed] };
}
