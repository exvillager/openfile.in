import AsyncStorage from "@react-native-async-storage/async-storage";
import FileVault from "@/modules/file-vault";
import { emitVaultChange } from "./crypto";

/**
 * Deletes everything sensitive this app keeps on the phone: decrypted files in the vault,
 * remembered link keys (`key:<token>`) and any legacy hidden-file marks (`hidden:<linkId>`).
 * Used on an explicit logout; an expired session (401) does not wipe.
 */
export async function wipeLocalData(): Promise<void> {
  await FileVault.clear().catch(() => {});
  emitVaultChange("*");
  const keys = await AsyncStorage.getAllKeys();
  const sensitive = keys.filter((k) => k.startsWith("key:") || k.startsWith("hidden:"));
  if (sensitive.length) await AsyncStorage.multiRemove(sensitive);
}
