import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { AntDesign } from "@expo/vector-icons";
import { useUpdateLink, type Link } from "@/src/api/links-api";
import { COLORS } from "@/src/constant";

interface Props {
  visible: boolean;
  link: Link;
  onClose: () => void;
}

const EXPIRY_PRESETS = [
  { label: "Keep", days: 0 },
  { label: "+1d", days: 1 },
  { label: "+3d", days: 3 },
  { label: "+7d", days: 7 },
  { label: "+15d", days: 15 },
];

export default function EditLinkModal({ visible, link, onClose }: Props) {
  const [name, setName] = useState(link.name ?? "");
  const [maxUploads, setMaxUploads] = useState(String(link.maxUploads));
  const [extendDays, setExtendDays] = useState(0);
  const { mutateAsync: updateLink, isPending } = useUpdateLink();

  useEffect(() => {
    if (visible) {
      setName(link.name ?? "");
      setMaxUploads(String(link.maxUploads));
      setExtendDays(0);
    }
  }, [visible, link]);

  async function handleSave() {
    const parsedMax = parseInt(maxUploads.trim(), 10);
    if (!Number.isFinite(parsedMax) || parsedMax < Math.max(1, link.uploadCount)) {
      Alert.alert(
        "Invalid max uploads",
        `Max uploads must be at least ${Math.max(1, link.uploadCount)}.`,
      );
      return;
    }

    const payload: { linkId: string; name?: string; maxUploads?: number; expiresAt?: string } = {
      linkId: link.id,
      name: name.trim(),
      maxUploads: parsedMax,
    };

    if (extendDays > 0) {
      const baseMs = Math.max(Date.now(), new Date(link.expiresAt).getTime());
      payload.expiresAt = new Date(baseMs + extendDays * 24 * 60 * 60 * 1000).toISOString();
    }

    try {
      await updateLink(payload);
      onClose();
    } catch (e) {
      Alert.alert("Update failed", e instanceof Error ? e.message : "Could not update link.");
    }
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        onPress={onClose}
        style={{
          flex: 1,
          backgroundColor: "rgba(0,0,0,0.7)",
          justifyContent: "center",
          alignItems: "center",
          padding: 20,
        }}
      >
        <Pressable className="w-full max-w-sm bg-zinc-900 border border-zinc-800 rounded-2xl p-5">
          <View className="flex-row items-center justify-between mb-4">
            <Text className="text-zinc-100 font-semibold text-base">Edit link</Text>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <AntDesign name="close" size={18} color="#a1a1aa" />
            </TouchableOpacity>
          </View>

          <Text className="text-zinc-400 text-xs mb-1.5">Link name</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Optional name"
            placeholderTextColor={COLORS.placeholder}
            className="bg-zinc-800 text-zinc-100 text-sm px-3 py-2.5 rounded-xl border border-zinc-700 mb-4"
          />

          <Text className="text-zinc-400 text-xs mb-1.5">
            Max uploads (currently {link.uploadCount} used)
          </Text>
          <TextInput
            value={maxUploads}
            onChangeText={setMaxUploads}
            keyboardType="number-pad"
            className="bg-zinc-800 text-zinc-100 text-sm px-3 py-2.5 rounded-xl border border-zinc-700 mb-4"
          />

          <Text className="text-zinc-400 text-xs mb-2">Extend expiry</Text>
          <View className="flex-row flex-wrap mb-5" style={{ gap: 8 }}>
            {EXPIRY_PRESETS.map((p) => {
              const active = extendDays === p.days;
              return (
                <TouchableOpacity
                  key={p.days}
                  onPress={() => setExtendDays(p.days)}
                  className={`px-3 py-1.5 rounded-lg border ${
                    active ? "bg-indigo-600 border-indigo-500" : "bg-zinc-800 border-zinc-700"
                  }`}
                >
                  <Text
                    className={`text-xs ${active ? "text-white font-semibold" : "text-zinc-300"}`}
                  >
                    {p.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity
            disabled={isPending}
            onPress={handleSave}
            className="bg-indigo-600 py-2.5 rounded-xl items-center"
            style={{ opacity: isPending ? 0.6 : 1 }}
          >
            {isPending ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <Text className="text-white font-semibold text-sm">Save changes</Text>
            )}
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
