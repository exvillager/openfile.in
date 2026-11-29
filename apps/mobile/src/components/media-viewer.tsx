import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Image,
  Modal,
  PanResponder,
  StatusBar,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { AntDesign, Ionicons } from "@expo/vector-icons";
import { useVideoPlayer, VideoView } from "expo-video";
import type { FileItem } from "@/src/api/links-api";
import { getDecryptedUri } from "@/src/utils/crypto";
import { getFileKind } from "@/src/utils/file-utils";

interface Props {
  files: FileItem[];
  index: number;
  token: string;
  encryptionKey: string;
  iv: string;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  /** Called when the viewer is near the end of the loaded files, to load the next page. */
  onNearEnd?: () => void;
  hiddenIds?: Set<string>;
  onToggleHidden?: (fileId: string) => void;
}

type Loaded = { fileId: string; uri: string } | { fileId: string; error: string };

/**
 * Fullscreen viewer that steps through images/videos with ‹ › buttons or left/right swipes.
 * Every file goes through the on-device vault: decrypted once, instant afterwards.
 */
export default function MediaViewer({
  files,
  index,
  token,
  encryptionKey,
  iv,
  onIndexChange,
  onClose,
  onNearEnd,
  hiddenIds,
  onToggleHidden,
}: Props) {
  const file = files[index];
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // Videos start muted; the choice carries over while stepping through files in this session.
  const [muted, setMuted] = useState(true);

  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    getDecryptedUri(file.url, file.id, token, file.name, encryptionKey, iv)
      .then((uri) => !cancelled && setLoaded({ fileId: file.id, uri }))
      .catch(
        (e) =>
          !cancelled &&
          setLoaded({ fileId: file.id, error: e instanceof Error ? e.message : String(e) }),
      );

    // Warm the vault for the next image so stepping forward is instant.
    // Videos are skipped: they can be large and the user may never get to them.
    const next = files[index + 1];
    if (next && getFileKind(next.name) === "image") {
      getDecryptedUri(next.url, next.id, token, next.name, encryptionKey, iv).catch(() => {});
    }
    if (index >= files.length - 2) onNearEnd?.();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file?.id, token, encryptionKey, iv]);

  const kind = file ? getFileKind(file.name) : "other";
  const hasPrev = index > 0;
  const hasNext = index < files.length - 1;

  const { width, height } = useWindowDimensions();
  const [dragX] = useState(() => new Animated.Value(0));
  const pan = useMemo(
    () =>
      PanResponder.create({
        // Only claim clearly horizontal drags, so taps and vertical moves pass through.
        // On videos, ignore drags starting in the bottom area where the seek bar lives.
        onMoveShouldSetPanResponder: (_, g) =>
          Math.abs(g.dx) > 15 &&
          Math.abs(g.dx) > Math.abs(g.dy) * 2 &&
          !(kind === "video" && g.y0 > height - VIDEO_CONTROLS_HEIGHT),
        onPanResponderMove: (_, g) => {
          // Resist dragging past the first/last file.
          const atEdge = (g.dx > 0 && !hasPrev) || (g.dx < 0 && !hasNext);
          dragX.setValue(atEdge ? g.dx / 4 : g.dx);
        },
        onPanResponderRelease: (_, g) => {
          const swipe = Math.abs(g.dx) > width * 0.2 || Math.abs(g.vx) > 0.5;
          if (swipe && g.dx < 0 && hasNext) {
            dragX.setValue(0);
            onIndexChange(index + 1);
          } else if (swipe && g.dx > 0 && hasPrev) {
            dragX.setValue(0);
            onIndexChange(index - 1);
          } else {
            Animated.spring(dragX, { toValue: 0, useNativeDriver: true }).start();
          }
        },
        onPanResponderTerminate: () =>
          Animated.spring(dragX, { toValue: 0, useNativeDriver: true }).start(),
      }),
    [kind, height, width, hasPrev, hasNext, index, onIndexChange, dragX],
  );

  if (!file) return null;

  const current = loaded?.fileId === file.id ? loaded : null;

  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <StatusBar hidden />
      <View style={{ flex: 1, backgroundColor: "black" }}>
        <Animated.View
          {...pan.panHandlers}
          style={{
            flex: 1,
            justifyContent: "center",
            alignItems: "center",
            transform: [{ translateX: dragX }],
          }}
        >
          {!current ? (
            <ActivityIndicator size="large" color="#fff" />
          ) : "error" in current ? (
            <Text className="text-red-400 text-sm px-8 text-center">{current.error}</Text>
          ) : kind === "video" ? (
            <ViewerVideo key={current.uri} uri={current.uri} muted={muted} />
          ) : (
            <Image
              source={{ uri: current.uri }}
              style={{ width: "100%", height: "100%" }}
              resizeMode="contain"
            />
          )}
        </Animated.View>

        <View
          style={{ position: "absolute", top: 40, left: 16, right: 16, gap: 12 }}
          className="flex-row items-center"
        >
          <View className="flex-1">
            <Text className="text-white text-sm font-medium" numberOfLines={1}>
              {file.name}
            </Text>
            <Text className="text-zinc-400 text-xs">
              {index + 1} / {files.length}
            </Text>
          </View>
          {kind === "video" && (
            <TouchableOpacity onPress={() => setMuted((m) => !m)} style={circle} hitSlop={8}>
              <Ionicons name={muted ? "volume-mute" : "volume-high"} size={18} color="#fff" />
            </TouchableOpacity>
          )}
          {onToggleHidden && (
            <TouchableOpacity onPress={() => onToggleHidden(file.id)} style={circle} hitSlop={8}>
              <AntDesign
                name={hiddenIds?.has(file.id) ? "eye-invisible" : "eye"}
                size={18}
                color={hiddenIds?.has(file.id) ? "#fbbf24" : "#fff"}
              />
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={onClose} style={circle} hitSlop={8}>
            <AntDesign name="close" size={18} color="#fff" />
          </TouchableOpacity>
        </View>

        {hasPrev && (
          <TouchableOpacity
            onPress={() => onIndexChange(index - 1)}
            style={[circle, { position: "absolute", left: 12, top: "50%" }]}
            hitSlop={12}
          >
            <AntDesign name="left" size={20} color="#fff" />
          </TouchableOpacity>
        )}
        {hasNext && (
          <TouchableOpacity
            onPress={() => onIndexChange(index + 1)}
            style={[circle, { position: "absolute", right: 12, top: "50%" }]}
            hitSlop={12}
          >
            <AntDesign name="right" size={20} color="#fff" />
          </TouchableOpacity>
        )}
      </View>
    </Modal>
  );
}

function ViewerVideo({ uri, muted }: { uri: string; muted: boolean }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = muted;
    p.play();
  });
  useEffect(() => {
    player.muted = muted;
  }, [player, muted]);
  return (
    <VideoView
      player={player}
      style={{ width: "100%", height: "100%" }}
      contentFit="contain"
      nativeControls
    />
  );
}

/** Bottom strip where expo-video's native seek bar/controls are; swipes there are left to it. */
const VIDEO_CONTROLS_HEIGHT = 140;

const circle = {
  width: 40,
  height: 40,
  borderRadius: 20,
  backgroundColor: "rgba(255,255,255,0.15)",
  alignItems: "center" as const,
  justifyContent: "center" as const,
};
