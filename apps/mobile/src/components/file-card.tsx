import { useState } from "react";
import {
  View,
  Text,
  Alert,
  TouchableOpacity,
  ActivityIndicator,
  Pressable,
  Image,
} from "react-native";
import * as Haptics from "expo-haptics";
import { useQueryClient } from "@tanstack/react-query";
import type { FileItem } from "@/src/api/links-api";
import { decryptAndSave, isDecryptedSaved, removeDecrypted } from "@/src/utils/crypto";
import {
  formatBytes,
  getFileExt,
  getExtStyle,
  getFileKind,
  isImage,
  isVideo,
} from "@/src/utils/file-utils";
import { useThumbnail } from "@/src/utils/use-thumbnail";
import FileCardActions from "./file-card-actions";
import FileCardMenu from "./file-card-menu";
import { formatProgress, useDecryptProgress } from "@/src/utils/use-decrypt-progress";
import { AntDesign, Entypo, Ionicons } from "@expo/vector-icons";
import { useDeleteFile } from "../api/api";
import { COLORS } from "@/src/constant";

interface Props {
  file: FileItem;
  token: string;
  linkId: string;
  encryptionKey: string;
  iv: string;
  /** Opens the fullscreen viewer at this file. */
  onOpen: () => void;
  /** Hidden files are listed only under the "Hidden" filter. */
  isHidden: boolean;
  isStarred: boolean;
  onToggleHidden: () => void;
  onToggleStar: () => void;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
}

export default function FileCard({
  file,
  token,
  linkId,
  encryptionKey,
  iv,
  onOpen,
  isHidden,
  isStarred,
  onToggleHidden,
  onToggleStar,
  selectionMode = false,
  selected = false,
  onToggleSelect,
}: Props) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [isSaved, setIsSaved] = useState<boolean | null>(null);
  const progress = useDecryptProgress(file.id, isProcessing);

  const queryClient = useQueryClient();
  const { mutateAsync: deleteFile, isPending: isDeleting } = useDeleteFile();

  const ext = getFileExt(file.name);
  const hasKey = !!encryptionKey && !!iv;
  const canPreview = isImage(ext) || isVideo(ext);
  const kind = getFileKind(file.name);
  const thumb = useThumbnail(file.id, kind);

  function handleOpen() {
    if (!hasKey) {
      Alert.alert("No Key/IV", "Add your backup Key/IV to preview this file.");
      return;
    }
    onOpen();
  }

  async function handleDownload() {
    if (!hasKey) {
      Alert.alert("No Key/IV", "Add your backup Key/IV to download this file.");
      return;
    }
    setIsProcessing(true);
    try {
      await decryptAndSave(file.url, file.id, token, file.name, encryptionKey, iv);
    } catch (e) {
      Alert.alert("Download Error", e instanceof Error ? e.message : String(e));
    } finally {
      setIsProcessing(false);
    }
  }

  function handleLongPress() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    openMenu();
  }

  function openMenu() {
    setIsSaved(null);
    setMenuOpen(true);
    isDecryptedSaved(file.id)
      .then(setIsSaved)
      .catch(() => setIsSaved(false));
  }

  async function handleClearSaved() {
    try {
      await removeDecrypted(file.id);
    } catch (e) {
      Alert.alert("Error", e instanceof Error ? e.message : String(e));
    }
  }

  function handleDelete() {
    Alert.alert(
      "Delete file",
      `Are you sure you want to delete "${file.name}"? This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteFile({ link_id: linkId, file_id: file.id });
              removeDecrypted(file.id).catch(() => {});
              queryClient.invalidateQueries({ queryKey: ["files", linkId, token] });
            } catch (e) {
              Alert.alert("Delete Error", e instanceof Error ? e.message : String(e));
            }
          },
        },
      ],
    );
  }

  return (
    // Long-press anywhere on the card opens the same menu as the ⋮ button.
    <Pressable
      onPress={selectionMode ? onToggleSelect : undefined}
      onLongPress={selectionMode ? onToggleSelect : handleLongPress}
      delayLongPress={350}
      className={`bg-zinc-900 rounded-xl overflow-hidden border ${
        selectionMode && selected ? "border-indigo-500" : "border-transparent"
      }`}
      style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
    >
      <View className="p-4" style={{ gap: 12 }}>
        <View className="flex-row items-center" style={{ gap: 12 }}>
          {thumb ? (
            <TouchableOpacity
              onPress={selectionMode ? onToggleSelect : handleOpen}
              activeOpacity={0.8}
            >
              <Image source={{ uri: thumb }} className="w-12 h-12 rounded-xl bg-zinc-800" />
              {kind === "video" && (
                <View className="absolute inset-0 items-center justify-center">
                  <View className="w-5 h-5 rounded-full bg-black/60 items-center justify-center">
                    <Ionicons name="play" size={10} color="#fff" style={{ marginLeft: 1 }} />
                  </View>
                </View>
              )}
            </TouchableOpacity>
          ) : (
            <View
              className={`w-10 h-10 rounded-xl items-center justify-center ${getExtStyle(ext)}`}
            >
              <Text className="text-white text-[9px] font-bold">{ext}</Text>
            </View>
          )}
          <View className="flex-1">
            <View className="flex-row items-center" style={{ gap: 6 }}>
              <Text className="text-zinc-100 font-medium text-sm flex-shrink" numberOfLines={1}>
                {file.name}
              </Text>
              {isStarred && <AntDesign name="star" size={12} color="#fbbf24" />}
            </View>
            <Text className="text-zinc-500 text-xs mt-0.5">{formatBytes(file.size)}</Text>
          </View>
          {selectionMode ? (
            <View
              className={`w-6 h-6 rounded-full items-center justify-center border ${
                selected ? "bg-indigo-600 border-indigo-500" : "border-zinc-600 bg-zinc-800"
              }`}
            >
              {selected && <AntDesign name="check" size={12} color="#fff" />}
            </View>
          ) : isDeleting ? (
            <ActivityIndicator size="small" color="red" />
          ) : (
            <TouchableOpacity onPress={openMenu} hitSlop={10}>
              <Entypo name="dots-three-vertical" size={16} color={COLORS.iconSubtle} />
            </TouchableOpacity>
          )}
        </View>

        {!selectionMode && (
          <FileCardActions
            canPreview={canPreview}
            isProcessing={isProcessing}
            onPreview={handleOpen}
            onDownload={handleDownload}
            progressLabel={formatProgress(progress)}
          />
        )}
      </View>

      <FileCardMenu
        visible={menuOpen}
        fileName={file.name}
        isHidden={isHidden}
        isStarred={isStarred}
        isSaved={isSaved}
        onClose={() => setMenuOpen(false)}
        onToggleHidden={onToggleHidden}
        onToggleStar={onToggleStar}
        onClearSaved={handleClearSaved}
        onDelete={handleDelete}
      />
    </Pressable>
  );
}
