import { NativeModule, requireNativeModule } from "expo";

export type ProgressEvent = { fileId: string; bytes: number; total: number };

type FileVaultEvents = {
  onProgress: (event: ProgressEvent) => void;
};

declare class FileVaultModule extends NativeModule<FileVaultEvents> {
  /** file:// URI of the already-decrypted file, or null if not in the vault. */
  getCachedUri(fileId: string): Promise<string | null>;
  /** Streams download + decrypt natively into the private vault; returns its file:// URI. */
  downloadAndDecrypt(
    fileId: string,
    fileName: string,
    url: string,
    key: string,
    iv: string,
  ): Promise<string>;
  remove(fileId: string): Promise<boolean>;
  clear(): Promise<boolean>;
  /** Total bytes stored. */
  getSize(): Promise<number>;
  /** Evicts least-recently-used files until under maxBytes; returns the remaining size. */
  prune(maxBytes: number): Promise<number>;
}

export default requireNativeModule<FileVaultModule>("FileVault");
