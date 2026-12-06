import { useCallback, useState } from "react";
import { Alert, Text, TouchableOpacity, View } from "react-native";
import { useFocusEffect } from "expo-router";
import FileVault from "@/modules/file-vault";
import { emitVaultChange } from "@/src/utils/crypto";
import { formatBytes } from "@/src/utils/file-utils";

/** Profile section: space used by decrypted files saved on the phone, with a clear-all button. */
export default function StorageSettings() {
  const [size, setSize] = useState<number | null>(null);

  useFocusEffect(
    useCallback(() => {
      FileVault.getSize()
        .then(setSize)
        .catch(() => setSize(null));
    }, []),
  );

  function handleClear() {
    Alert.alert(
      "Clear saved files?",
      "Decrypted copies are removed from this phone. Files stay on the server and download again when you open them.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear",
          style: "destructive",
          onPress: async () => {
            await FileVault.clear().catch(() => {});
            emitVaultChange("*");
            setSize(0);
          },
        },
      ],
    );
  }

  return (
    <View
      className="mx-5 mt-4 bg-zinc-900 rounded-xl border border-zinc-800 p-4"
      style={{ gap: 14 }}
    >
      <View className="flex-row items-center justify-between">
        <Text className="text-zinc-100 font-semibold">Saved files</Text>
        <Text className="text-zinc-400 text-sm">{size === null ? "…" : formatBytes(size)}</Text>
      </View>
      <Text className="text-zinc-500 text-sm">
        Files you open are kept decrypted on this phone so they open instantly next time.
      </Text>
      <TouchableOpacity
        onPress={handleClear}
        disabled={!size}
        className="bg-zinc-800 py-2.5 rounded-lg items-center border border-zinc-700"
        style={{ opacity: size ? 1 : 0.4 }}
      >
        <Text className="text-zinc-300 text-sm">Clear all saved files</Text>
      </TouchableOpacity>
    </View>
  );
}
