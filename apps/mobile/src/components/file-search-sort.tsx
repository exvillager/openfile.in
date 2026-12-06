import { useState } from "react";
import { Modal, Pressable, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { FileSort } from "@/src/api/links-api";
import { COLORS } from "@/src/constant";

const SORTS: { value: FileSort; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "name", label: "Name (A–Z)" },
  { value: "size", label: "Largest first" },
];

interface Props {
  search: string;
  onSearchChange: (value: string) => void;
  sort: FileSort;
  onSortChange: (value: FileSort) => void;
}

/** Name search box plus a sort picker. Both are applied by the server, across all pages. */
export default function FileSearchSort({ search, onSearchChange, sort, onSortChange }: Props) {
  const [picking, setPicking] = useState(false);
  const current = SORTS.find((s) => s.value === sort) ?? SORTS[0];

  return (
    <View className="flex-row items-center mb-3" style={{ gap: 8 }}>
      <View className="flex-1 flex-row items-center bg-zinc-900 border border-zinc-800 rounded-xl px-3">
        <Ionicons name="search" size={15} color="#71717a" />
        <TextInput
          value={search}
          onChangeText={onSearchChange}
          placeholder="Search files"
          placeholderTextColor="#52525b"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          className="flex-1 text-zinc-100 text-sm py-2.5 px-2"
        />
        {search.length > 0 && (
          <TouchableOpacity onPress={() => onSearchChange("")} hitSlop={8}>
            <Ionicons name="close-circle" size={16} color="#71717a" />
          </TouchableOpacity>
        )}
      </View>

      <TouchableOpacity
        onPress={() => setPicking(true)}
        className="flex-row items-center bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5"
        style={{ gap: 4 }}
        accessibilityLabel={`Sort: ${current.label}`}
      >
        <Ionicons name="swap-vertical" size={15} color={COLORS.iconSubtle} />
        <Text className="text-zinc-400 text-xs">{current.label.split(" ")[0]}</Text>
      </TouchableOpacity>

      <Modal
        visible={picking}
        transparent
        animationType="fade"
        onRequestClose={() => setPicking(false)}
      >
        <Pressable
          onPress={() => setPicking(false)}
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" }}
        >
          <Pressable className="bg-zinc-900 rounded-t-2xl border-t border-zinc-800 pb-8 pt-3">
            <View className="items-center mb-2">
              <View className="w-10 h-1 rounded-full bg-zinc-700" />
            </View>
            <Text className="text-zinc-500 text-xs px-5 pb-2">Sort by</Text>
            {SORTS.map((s) => (
              <TouchableOpacity
                key={s.value}
                onPress={() => {
                  onSortChange(s.value);
                  setPicking(false);
                }}
                className="flex-row items-center justify-between px-5 py-3.5"
              >
                <Text
                  className={`text-sm ${s.value === sort ? "text-white font-semibold" : "text-zinc-300"}`}
                >
                  {s.label}
                </Text>
                {s.value === sort && <Ionicons name="checkmark" size={18} color={COLORS.brand} />}
              </TouchableOpacity>
            ))}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
