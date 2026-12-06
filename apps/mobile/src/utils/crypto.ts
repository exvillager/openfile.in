import * as Crypto from "expo-crypto";
import * as Sharing from "expo-sharing";
import FileVault from "@/modules/file-vault";
import { API_URL } from "../constant";
import { checkUnauthorized } from "../api/auth-guard";

type VaultListener = (fileId: string) => void;
const vaultListeners = new Set<VaultListener>();

/**
 * Subscribe to "a file was saved to / removed from the vault". fileId is "*" when everything
 * was cleared. Returns the unsubscribe function.
 */
export const onVaultChange = (listener: VaultListener): (() => void) => {
  vaultListeners.add(listener);
  return () => {
    vaultListeners.delete(listener);
  };
};

export const emitVaultChange = (fileId: string) => vaultListeners.forEach((l) => l(fileId));

/** Decrypted files kept on device; least-recently-used ones are evicted past this. */
const VAULT_MAX_BYTES = 1024 * 1024 * 1024;

const toBase64URL = (bytes: Uint8Array): string => {
  const binary = Array.from(bytes, (b) => String.fromCharCode(b)).join("");
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export const generateKeyAndIV = (): { key: string; iv: string } => {
  const keyBytes = Crypto.getRandomBytes(32);
  const ivBytes = Crypto.getRandomBytes(16);
  return { key: toBase64URL(keyBytes), iv: toBase64URL(ivBytes) };
};

const getSignedUrl = async (fileUrl: string, fileId: string, token: string): Promise<string> => {
  const s3key = new URL(fileUrl).pathname.slice(1);
  const res = await fetch(
    `${API_URL}/api/v1/file/signed-url?s3key=${s3key}&token=${token}&fileId=${fileId}`,
    { credentials: "include" },
  );
  checkUnauthorized(res);
  const data = await res.json();
  if (!res.ok || !data?.data?.url) throw new Error(data?.error || "Couldn't get download URL");
  return data.data.url;
};

/**
 * Returns a file:// URI of a temporary decrypted copy. Downloaded once (natively, streamed)
 * into the app-private vault, where it is kept encrypted; later opens only decrypt locally.
 * With `stream` (videos), a saved file is instead returned as a content:// URI that decrypts
 * on demand while playing, so even large videos start at once.
 * Call clearDecryptedViews() when done viewing.
 */
export const getDecryptedUri = async (
  fileUrl: string,
  fileId: string,
  token: string,
  fileName: string,
  keyStr: string,
  ivStr: string,
  opts?: { stream?: boolean },
): Promise<string> => {
  if (opts?.stream) {
    const streamUri = await FileVault.getStreamUri(fileId);
    if (streamUri) return streamUri;
  }
  const cached = await FileVault.getCachedUri(fileId);
  if (cached) return cached;

  const signedUrl = await getSignedUrl(fileUrl, fileId, token);
  const uri = await FileVault.downloadAndDecrypt(fileId, fileName, signedUrl, keyStr, ivStr);
  emitVaultChange(fileId);
  FileVault.prune(VAULT_MAX_BYTES).catch(() => {});
  return uri;
};

export const decryptAndSave = async (
  fileUrl: string,
  fileId: string,
  token: string,
  fileName: string,
  keyStr: string,
  ivStr: string,
): Promise<void> => {
  const uri = await getDecryptedUri(fileUrl, fileId, token, fileName, keyStr, ivStr);
  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) throw new Error("Sharing is not available on this device");
  await Sharing.shareAsync(uri, { dialogTitle: `Save ${fileName}` });
};

export const removeDecrypted = async (fileId: string): Promise<boolean> => {
  const removed = await FileVault.remove(fileId);
  emitVaultChange(fileId);
  return removed;
};

/** Whether a saved copy of this file is stored on the device. */
export const isDecryptedSaved = (fileId: string): Promise<boolean> => FileVault.has(fileId);

/** Deletes the temporary decrypted copies made for viewing/sharing. */
export const clearDecryptedViews = (): Promise<boolean> => FileVault.clearViews();
