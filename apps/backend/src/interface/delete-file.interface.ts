export interface IDeleteFileRepo {
  createMany(files: any, linkId: string): Promise<any[]>;
  /** maxAttempts: only rows with attempts below it. */
  findExpiredLinkCount(
    type: "PENDING" | "DELETED" | "FAILED",
    maxAttempts?: number,
  ): Promise<number>;
  findExpiredFiles(
    type: "PENDING" | "DELETED" | "FAILED",
    limit: number,
    offset: number,
    maxAttempts?: number,
  ): Promise<{ linkId: string; fileUrl: string; fileId: string }[]>;
  /** FAILED rows that reached maxAttempts and are no longer retried. */
  countRetryCapped(maxAttempts: number): Promise<number>;
}

export interface IDeleteFileService {}
