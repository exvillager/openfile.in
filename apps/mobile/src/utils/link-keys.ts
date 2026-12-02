import AsyncStorage from "@react-native-async-storage/async-storage";
import FileVault from "@/modules/file-vault";

/**
 * Remembered encryption key/IV per link token, stored in AsyncStorage as `key:<token>`.
 * Values are sealed with the device's Android Keystore key, so a copy of the app's storage
 * alone doesn't reveal them. Values written by app < 2.2.0 are plaintext JSON; they are still
 * read, and re-sealed on read and by migrateLinkKeys().
 */
export type LinkKey = { key: string; iv: string };

const PREFIX = "key:";
const SEALED = "sealed:";

const parse = (raw: string): LinkKey | null => {
  try {
    const v = JSON.parse(raw);
    return typeof v?.key === "string" && typeof v?.iv === "string"
      ? { key: v.key, iv: v.iv }
      : null;
  } catch {
    return null;
  }
};

export const saveLinkKey = async (token: string, value: LinkKey): Promise<void> => {
  const sealed = await FileVault.seal(JSON.stringify({ key: value.key, iv: value.iv }));
  await AsyncStorage.setItem(PREFIX + token, SEALED + sealed);
};

export const loadLinkKey = async (token: string): Promise<LinkKey | null> => {
  const raw = await AsyncStorage.getItem(PREFIX + token);
  if (!raw) return null;
  if (raw.startsWith(SEALED)) {
    const plain = await FileVault.unseal(raw.slice(SEALED.length));
    return plain ? parse(plain) : null;
  }
  const legacy = parse(raw);
  if (legacy) saveLinkKey(token, legacy).catch(() => {});
  return legacy;
};

/** Seals every legacy plaintext link key. Safe to call on every start. */
export const migrateLinkKeys = async (): Promise<void> => {
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(PREFIX));
  const rows = await AsyncStorage.multiGet(keys);
  for (const [k, raw] of rows) {
    if (!raw || raw.startsWith(SEALED)) continue;
    const legacy = parse(raw);
    if (legacy) await saveLinkKey(k.slice(PREFIX.length), legacy).catch(() => {});
  }
};
