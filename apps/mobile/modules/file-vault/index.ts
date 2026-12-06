import { NativeModule, requireNativeModule } from "expo";

export type ProgressEvent = { fileId: string; bytes: number; total: number };

type FileVaultEvents = {
  onProgress: (event: ProgressEvent) => void;
};

declare class FileVaultModule extends NativeModule<FileVaultEvents> {
  /** Whether the vault holds this file (no decryption). */
  has(fileId: string): Promise<boolean>;
  /**
   * file:// URI of a temporary plaintext copy of a vault file (decrypted locally from the
   * encrypted entry if needed), or null if the file is not in the vault.
   */
  getCachedUri(fileId: string): Promise<string | null>;
  /**
   * Streams download + decrypt natively; stores the file encrypted in the private vault and
   * returns the file:// URI of a temporary plaintext copy.
   */
  downloadAndDecrypt(
    fileId: string,
    fileName: string,
    url: string,
    key: string,
    iv: string,
  ): Promise<string>;
  /**
   * content:// URI that decrypts on demand as the player reads/seeks: playback starts at once
   * and no plaintext is written to disk. Null if not in the vault or on Android < 8.
   */
  getStreamUri(fileId: string): Promise<string | null>;
  /**
   * data: URI of a small square JPEG thumbnail of a saved file, or null if it isn't saved, the
   * format isn't supported, or Android < 8. Never downloads anything.
   */
  getThumbnail(fileId: string, kind: "image" | "video"): Promise<string | null>;
  /** Seals a small secret with the device Keystore key; returns base64. */
  seal(plain: string): Promise<string>;
  /** Opens a value from seal(); null if it isn't one (or the Keystore key is gone). */
  unseal(sealed: string): Promise<string | null>;
  remove(fileId: string): Promise<boolean>;
  clear(): Promise<boolean>;
  /** Deletes the temporary plaintext copies; encrypted vault entries stay. */
  clearViews(): Promise<boolean>;
  /** Total bytes stored (encrypted entries). */
  getSize(): Promise<number>;
  /** Evicts least-recently-used files until under maxBytes; returns the remaining size. */
  prune(maxBytes: number): Promise<number>;
}

export default requireNativeModule<FileVaultModule>("FileVault");
