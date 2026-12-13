import { useEffect, useMemo, useRef, useState } from "react";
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
import { clearDecryptedViews, getDecryptedUri } from "@/src/utils/crypto";
import { getFileKind } from "@/src/utils/file-utils";
import { formatProgress, useDecryptProgress } from "@/src/utils/use-decrypt-progress";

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
  starredIds?: Set<string>;
  onToggleHidden?: (fileId: string) => void;
  onToggleStar?: (fileId: string) => void;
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
  starredIds,
  onToggleHidden,
  onToggleStar,
}: Props) {
  const file = files[index];
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // Videos start muted; the choice carries over while stepping through files in this session.
  const [muted, setMuted] = useState(true);

  // Saved files are encrypted at rest; drop the plaintext copies once the viewer closes.
  useEffect(
    () => () => {
      clearDecryptedViews().catch(() => {});
    },
    [],
  );

  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    getDecryptedUri(file.url, file.id, token, file.name, encryptionKey, iv, {
      stream: getFileKind(file.name) === "video",
    })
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
  // Image zoom (pinch / double-tap / pan while zoomed). Animated values drive the transform;
  // `zoom` mirrors them for gesture math (refs are only touched inside gesture handlers/effects).
  const [scale] = useState(() => new Animated.Value(1));
  const [panX] = useState(() => new Animated.Value(0));
  const [panY] = useState(() => new Animated.Value(0));
  const zoom = useRef({
    s: 1,
    x: 0,
    y: 0,
    pinch: null as null | { dist: number; s: number },
    panBase: null as null | { dx: number; dy: number; x: number; y: number },
    moved: false,
    swiping: false,
    lastTap: 0,
  });

  // Every file starts unzoomed.
  useEffect(() => {
    const z = zoom.current;
    Object.assign(z, { s: 1, x: 0, y: 0, pinch: null, panBase: null });
    scale.setValue(1);
    panX.setValue(0);
    panY.setValue(0);
  }, [file?.id, scale, panX, panY]);

  const pan = useMemo(() => {
    const isImage = kind === "image";
    const clampPan = (x: number, y: number, s: number) => {
      const mx = ((s - 1) * width) / 2;
      const my = ((s - 1) * height) / 2;
      return [Math.max(-mx, Math.min(mx, x)), Math.max(-my, Math.min(my, y))];
    };
    const animateZoom = (s: number) => {
      const z = zoom.current;
      Object.assign(z, { s, x: 0, y: 0 });
      Animated.parallel([
        Animated.spring(scale, { toValue: s, useNativeDriver: true }),
        Animated.spring(panX, { toValue: 0, useNativeDriver: true }),
        Animated.spring(panY, { toValue: 0, useNativeDriver: true }),
      ]).start();
    };
    const resetDrag = () => Animated.spring(dragX, { toValue: 0, useNativeDriver: true }).start();

    return PanResponder.create({
      // Images claim every touch (for double-tap and pinch). Videos only claim clearly
      // horizontal swipes that don't start on the bottom seek-bar area.
      onStartShouldSetPanResponder: () => isImage,
      onMoveShouldSetPanResponder: (_, g) =>
        isImage ||
        (Math.abs(g.dx) > 15 &&
          Math.abs(g.dx) > Math.abs(g.dy) * 2 &&
          !(kind === "video" && g.y0 > height - VIDEO_CONTROLS_HEIGHT)),
      onPanResponderGrant: () => {
        Object.assign(zoom.current, { moved: false, swiping: false, pinch: null, panBase: null });
      },
      onPanResponderMove: (e, g) => {
        const z = zoom.current;
        const touches = e.nativeEvent.touches;
        if (Math.abs(g.dx) > 8 || Math.abs(g.dy) > 8) z.moved = true;

        // Two fingers: pinch-zoom (images only).
        if (isImage && touches.length >= 2) {
          z.moved = true;
          z.panBase = null;
          const dist = Math.hypot(
            touches[0].pageX - touches[1].pageX,
            touches[0].pageY - touches[1].pageY,
          );
          if (!z.pinch) z.pinch = { dist, s: z.s };
          z.s = Math.max(1, Math.min(MAX_ZOOM, (z.pinch.s * dist) / z.pinch.dist));
          [z.x, z.y] = clampPan(z.x, z.y, z.s);
          scale.setValue(z.s);
          panX.setValue(z.x);
          panY.setValue(z.y);
          return;
        }
        z.pinch = null;

        // One finger while zoomed: move the image around.
        if (isImage && z.s > 1.01) {
          if (!z.panBase) z.panBase = { dx: g.dx, dy: g.dy, x: z.x, y: z.y };
          [z.x, z.y] = clampPan(
            z.panBase.x + g.dx - z.panBase.dx,
            z.panBase.y + g.dy - z.panBase.dy,
            z.s,
          );
          panX.setValue(z.x);
          panY.setValue(z.y);
          return;
        }

        // Not zoomed: horizontal swipe to the previous/next file.
        if (z.swiping || (Math.abs(g.dx) > 15 && Math.abs(g.dx) > Math.abs(g.dy) * 2)) {
          z.swiping = true;
          // Resist dragging past the first/last file.
          const atEdge = (g.dx > 0 && !hasPrev) || (g.dx < 0 && !hasNext);
          dragX.setValue(atEdge ? g.dx / 4 : g.dx);
        }
      },
      onPanResponderRelease: (_, g) => {
        const z = zoom.current;
        z.pinch = null;
        z.panBase = null;

        // Tap on an image: double-tap toggles zoom.
        if (isImage && !z.moved) {
          const now = Date.now();
          if (now - z.lastTap < DOUBLE_TAP_MS) {
            z.lastTap = 0;
            animateZoom(z.s > 1.01 ? 1 : DOUBLE_TAP_ZOOM);
          } else {
            z.lastTap = now;
          }
          return;
        }
        // Pinched back to (almost) 1x: snap to exactly 1x.
        if (isImage && z.s <= 1.01 && !z.swiping) {
          if (z.s !== 1 || z.x || z.y) animateZoom(1);
          return;
        }
        if (!z.swiping) return;

        const swipe = Math.abs(g.dx) > width * 0.2 || Math.abs(g.vx) > 0.5;
        if (swipe && g.dx < 0 && hasNext) {
          dragX.setValue(0);
          onIndexChange(index + 1);
        } else if (swipe && g.dx > 0 && hasPrev) {
          dragX.setValue(0);
          onIndexChange(index - 1);
        } else {
          resetDrag();
        }
      },
      onPanResponderTerminate: () => {
        resetDrag();
        if (zoom.current.s <= 1.01) animateZoom(1);
      },
    });
  }, [kind, height, width, hasPrev, hasNext, index, onIndexChange, dragX, scale, panX, panY]);

  const progress = useDecryptProgress(file?.id, !(loaded?.fileId === file?.id));
  const progressLabel = formatProgress(progress);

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
            <View className="items-center" style={{ gap: 10 }}>
              <ActivityIndicator size="large" color="#fff" />
              {progressLabel ? (
                <Text className="text-zinc-300 text-sm">Downloading {progressLabel}</Text>
              ) : null}
            </View>
          ) : "error" in current ? (
            <Text className="text-red-400 text-sm px-8 text-center">{current.error}</Text>
          ) : kind === "video" ? (
            <ViewerVideo key={current.uri} uri={current.uri} muted={muted} />
          ) : (
            <Animated.View
              style={{
                width: "100%",
                height: "100%",
                transform: [{ translateX: panX }, { translateY: panY }, { scale }],
              }}
            >
              <Image
                source={{ uri: current.uri }}
                style={{ width: "100%", height: "100%" }}
                resizeMode="contain"
              />
            </Animated.View>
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
          {onToggleStar && (
            <TouchableOpacity onPress={() => onToggleStar(file.id)} style={circle} hitSlop={8}>
              <AntDesign
                name="star"
                size={18}
                color={starredIds?.has(file.id) ? "#fbbf24" : "#fff"}
              />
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

const MAX_ZOOM = 4;
const DOUBLE_TAP_ZOOM = 2.5;
const DOUBLE_TAP_MS = 280;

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
