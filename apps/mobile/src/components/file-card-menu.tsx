import { Modal, Pressable, Text, TouchableOpacity, View } from "react-native";
import { AntDesign } from "@expo/vector-icons";
import { COLORS } from "@/src/constant";

interface Props {
  visible: boolean;
  fileName: string;
  isHidden: boolean;
  isStarred: boolean;
  /** null while checking whether a decrypted copy is on the device. */
  isSaved: boolean | null;
  onClose: () => void;
  onToggleHidden: () => void;
  onToggleStar: () => void;
  onClearSaved: () => void;
  onDelete: () => void;
}

type Item = {
  key: string;
  label: string;
  hint?: string;
  icon: React.ComponentProps<typeof AntDesign>["name"];
  color: string;
  disabled?: boolean;
  onPress: () => void;
};

/** Bottom sheet with the per-file actions behind the card's ⋮ button. */
export default function FileCardMenu({
  visible,
  fileName,
  isHidden,
  isStarred,
  isSaved,
  onClose,
  onToggleHidden,
  onToggleStar,
  onClearSaved,
  onDelete,
}: Props) {
  const items: Item[] = [
    {
      key: "star",
      label: isStarred ? "Unstar" : "Star",
      hint: isStarred ? "Remove from Starred" : "Add to Starred files",
      icon: isStarred ? "star" : "star",
      color: isStarred ? "#fbbf24" : COLORS.iconSubtle,
      onPress: onToggleStar,
    },
    {
      key: "hide",
      label: isHidden ? "Unhide" : "Hide",
      hint: isHidden ? "Show it in the normal lists again" : "Move it to the Hidden filter",
      icon: isHidden ? "eye" : "eye-invisible",
      color: COLORS.iconSubtle,
      onPress: onToggleHidden,
    },
    {
      key: "clear",
      label: "Clear saved copy",
      hint:
        isSaved === null
          ? "Checking…"
          : isSaved
            ? "Free up space; it downloads again next time you open it"
            : "Not saved on device",
      icon: "clear",
      color: COLORS.iconSubtle,
      disabled: !isSaved,
      onPress: onClearSaved,
    },
    {
      key: "delete",
      label: "Delete",
      hint: "Delete the file from the server",
      icon: "delete",
      color: "#f87171",
      onPress: onDelete,
    },
  ];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        onPress={onClose}
        style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" }}
      >
        {/* Inner Pressable swallows taps so they don't close the sheet. */}
        <Pressable className="bg-zinc-900 rounded-t-2xl border-t border-zinc-800 pb-8 pt-3">
          <View className="items-center mb-2">
            <View className="w-10 h-1 rounded-full bg-zinc-700" />
          </View>
          <Text className="text-zinc-400 text-xs px-5 mb-1" numberOfLines={1}>
            {fileName}
          </Text>
          {items.map((it) => (
            <TouchableOpacity
              key={it.key}
              disabled={it.disabled}
              onPress={() => {
                onClose();
                it.onPress();
              }}
              className="flex-row items-center px-5 py-3.5"
              style={{ gap: 14, opacity: it.disabled ? 0.4 : 1 }}
            >
              <AntDesign name={it.icon} size={18} color={it.color} />
              <View className="flex-1">
                <Text style={{ color: it.key === "delete" ? it.color : "#f4f4f5" }}>
                  {it.label}
                </Text>
                {it.hint ? <Text className="text-zinc-500 text-xs mt-0.5">{it.hint}</Text> : null}
              </View>
            </TouchableOpacity>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
