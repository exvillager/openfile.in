import { ScrollView, Text, TouchableOpacity } from "react-native";
import type { FileKind } from "@/src/utils/file-utils";

/** "hidden" lists only files the user hid; "star" lists starred files; every other filter skips hidden files. */
export type FileFilter = "all" | "star" | FileKind | "hidden";

const FILTERS: { value: FileFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "star", label: "Starred" },
  { value: "image", label: "Images" },
  { value: "video", label: "Videos" },
  { value: "other", label: "Other" },
  { value: "hidden", label: "Hidden" },
];

interface Props {
  value: FileFilter;
  counts: Record<FileFilter, number>;
  onChange: (value: FileFilter) => void;
}

export default function FileFilterChips({ value, counts, onChange }: Props) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8 }}
      className="mb-4"
    >
      {FILTERS.map((f) => {
        const active = f.value === value;
        return (
          <TouchableOpacity
            key={f.value}
            onPress={() => onChange(f.value)}
            className={`px-3 py-1.5 rounded-full border ${
              active ? "bg-indigo-600 border-indigo-500" : "bg-zinc-900 border-zinc-800"
            }`}
          >
            <Text className={`text-xs ${active ? "text-white font-semibold" : "text-zinc-400"}`}>
              {f.label} · {counts[f.value]}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}
