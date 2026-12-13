import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Modal,
  AppState,
} from "react-native";
import { useLocalSearchParams, router } from "expo-router";
import { AntDesign } from "@expo/vector-icons";
import * as LocalAuthentication from "expo-local-authentication";
import { useQueryClient } from "@tanstack/react-query";
import {
  bulkUpdateFileFilter,
  useBulkDeleteFiles,
  useBulkUpdateFileFilter,
  useUpdateFileFilter,
  useUserFilesQuery,
  type FileFilterValue,
  type FileItem,
  type FileSort,
} from "@/src/api/links-api";
import { LockApiError, verifyPin } from "@/src/api/lock-api";
import { useLockStore } from "@/src/zustand/lock-store";
import FileSearchSort from "@/src/components/file-search-sort";
import FileCard from "@/src/components/file-card";
import FilesListHeader from "@/src/components/files-list-header";
import FileFilterChips, { type FileFilter } from "@/src/components/file-filter-chips";
import MediaViewer from "@/src/components/media-viewer";
import PinPad from "@/src/components/pin-pad";
import { removeDecrypted } from "@/src/utils/crypto";
import { getFileKind } from "@/src/utils/file-utils";
import { loadLinkKey, saveLinkKey } from "@/src/utils/link-keys";
import { getItem, removeItem } from "@/src/utils/storage";
import { COLORS, LIMIT } from "@/src/constant";
import ScreenView from "@/src/components/safe-area-view-component";

export default function LinkDetailScreen() {
  const { id, token } = useLocalSearchParams<{ id: string; token: string }>();

  const [key, setKey] = useState("");
  const [iv, setIv] = useState("");
  const [showKeyInput, setShowKeyInput] = useState(false);
  const [keyInputValue, setKeyInputValue] = useState("");

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sort, setSort] = useState<FileSort>("newest");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const queryClient = useQueryClient();
  const { data, isFetching, isFetchingNextPage, isError, error, fetchNextPage, hasNextPage } =
    useUserFilesQuery(id, token, LIMIT, { sort, q: debouncedSearch });

  const [filter, setFilter] = useState<FileFilter>("all");
  const [viewerFileId, setViewerFileId] = useState<string | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const migratedRef = useRef<string | null>(null);

  // Hidden-tab lock state
  const hasPin = useLockStore((s) => s.hasPin);
  const lockHiddenTab = useLockStore((s) => s.lockHiddenTab);
  const biometricsEnabled = useLockStore((s) => s.biometricsEnabled);
  const [hiddenPromptOpen, setHiddenPromptOpen] = useState(false);
  const [hiddenPinError, setHiddenPinError] = useState<string | null>(null);
  const [hiddenPinBusy, setHiddenPinBusy] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);

  const { mutate: setFileFilter } = useUpdateFileFilter(id, token);
  const { mutate: bulkSetFileFilter, isPending: isBulkUpdating } = useBulkUpdateFileFilter(
    id,
    token,
  );
  const { mutateAsync: bulkDeleteFiles, isPending: isBulkDeleting } = useBulkDeleteFiles(id, token);

  useEffect(() => {
    if (!biometricsEnabled) {
      setBiometricAvailable(false);
      return;
    }
    Promise.all([LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync()])
      .then(([hasHw, enrolled]) => setBiometricAvailable(hasHw && enrolled))
      .catch(() => setBiometricAvailable(false));
  }, [biometricsEnabled]);

  // If the app goes to background and the hidden unlock expires, leave the Hidden tab.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active" && filter === "hidden") {
        const st = useLockStore.getState();
        if (st.hasPin && st.lockHiddenTab && Date.now() > st.hiddenUnlockedUntil) {
          setFilter("all");
        }
      }
    });
    return () => sub.remove();
  }, [filter]);

  // One-time migration of legacy local-only `hidden:<linkId>` marks to the backend.
  useEffect(() => {
    if (!id || !token || migratedRef.current === id) return;
    migratedRef.current = id;
    const storageKey = `hidden:${id}`;
    getItem(storageKey)
      .then(async (ids: unknown) => {
        if (!Array.isArray(ids) || ids.length === 0) return;
        const fileIds = ids.filter((v): v is string => typeof v === "string" && v.length > 0);
        if (fileIds.length === 0) {
          await removeItem(storageKey).catch(() => {});
          return;
        }
        await bulkUpdateFileFilter({ linkId: id, fileIds, filter: "HIDE" });
        await removeItem(storageKey).catch(() => {});
        queryClient.invalidateQueries({ queryKey: ["files", id, token] });
      })
      .catch(() => {
        migratedRef.current = null;
      });
  }, [id, token, queryClient]);

  const files = useMemo(() => data?.pages.flatMap((p) => p.data) ?? [], [data]);
  const hidden = useMemo(() => {
    const set = new Set<string>();
    for (const f of files) {
      if (f.filter === "HIDE") set.add(f.id);
    }
    return set;
  }, [files]);
  const starred = useMemo(() => {
    const set = new Set<string>();
    for (const f of files) {
      if (f.filter === "STAR") set.add(f.id);
    }
    return set;
  }, [files]);

  const applySingleFilter = useCallback(
    (fileId: string, nextFilter: FileFilterValue) => {
      setFileFilter(
        { fileId, filter: nextFilter },
        {
          onError: (e) => {
            Alert.alert("Error", e instanceof Error ? e.message : "Failed to update file");
          },
        },
      );
    },
    [setFileFilter],
  );

  const toggleHidden = useCallback(
    (fileId: string) => applySingleFilter(fileId, hidden.has(fileId) ? null : "HIDE"),
    [applySingleFilter, hidden],
  );

  const toggleStar = useCallback(
    (fileId: string) => applySingleFilter(fileId, starred.has(fileId) ? null : "STAR"),
    [applySingleFilter, starred],
  );

  // Hidden files live only under the "Hidden" filter; starred files appear in both Starred and normal tabs.
  const counts = useMemo(() => {
    const c: Record<FileFilter, number> = {
      all: 0,
      star: 0,
      image: 0,
      video: 0,
      other: 0,
      hidden: 0,
    };
    for (const f of files) {
      if (hidden.has(f.id)) {
        c.hidden++;
      } else {
        c.all++;
        c[getFileKind(f.name)]++;
        if (starred.has(f.id)) c.star++;
      }
    }
    return c;
  }, [files, hidden, starred]);

  const inFilter = useCallback(
    (f: FileItem) => {
      if (filter === "hidden") return hidden.has(f.id);
      if (filter === "star") return starred.has(f.id);
      return !hidden.has(f.id) && (filter === "all" || getFileKind(f.name) === filter);
    },
    [filter, hidden, starred],
  );
  const visibleFiles = useMemo(() => files.filter(inFilter), [files, inFilter]);

  useEffect(() => {
    if (
      visibleFiles.length === 0 &&
      files.length > 0 &&
      hasNextPage &&
      !isFetching &&
      !isFetchingNextPage
    ) {
      fetchNextPage();
    }
  }, [
    visibleFiles.length,
    files.length,
    hasNextPage,
    isFetching,
    isFetchingNextPage,
    fetchNextPage,
  ]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [filter, debouncedSearch]);

  const tryUnlockHiddenWithBiometrics = useCallback(async () => {
    try {
      const res = await LocalAuthentication.authenticateAsync({
        promptMessage: "Unlock Hidden files",
        cancelLabel: "Use PIN",
        disableDeviceFallback: true,
      });
      if (res.success) {
        useLockStore.getState().markHiddenUnlocked();
        setHiddenPromptOpen(false);
        setHiddenPinError(null);
        setFilter("hidden");
      }
    } catch {
      // User can enter PIN.
    }
  }, []);

  function handleSelectFilterChip(next: FileFilter) {
    if (next === "hidden") {
      const st = useLockStore.getState();
      if (hasPin && lockHiddenTab && Date.now() > st.hiddenUnlockedUntil) {
        setHiddenPinError(null);
        setHiddenPromptOpen(true);
        if (biometricAvailable) {
          tryUnlockHiddenWithBiometrics();
        }
        return;
      }
    }
    setFilter(next);
  }

  async function handleHiddenPinSubmit(pin: string) {
    setHiddenPinBusy(true);
    setHiddenPinError(null);
    try {
      await verifyPin(pin);
      useLockStore.getState().markHiddenUnlocked();
      setHiddenPromptOpen(false);
      setFilter("hidden");
    } catch (e) {
      if (e instanceof LockApiError) setHiddenPinError(e.status === 403 ? "Wrong PIN" : e.message);
      else setHiddenPinError("Can't reach the server. Check your connection.");
    } finally {
      setHiddenPinBusy(false);
    }
  }

  const toggleSelect = useCallback((fileId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(fileId)) next.delete(fileId);
      else next.add(fileId);
      return next;
    });
  }, []);

  function exitSelectionMode() {
    setSelectionMode(false);
    setSelectedIds(new Set());
  }

  function handleBulkFilter(nextFilter: FileFilterValue) {
    const fileIds = [...selectedIds];
    if (fileIds.length === 0) return;
    exitSelectionMode();
    bulkSetFileFilter(
      { fileIds, filter: nextFilter },
      {
        onError: (e) => {
          Alert.alert("Error", e instanceof Error ? e.message : "Failed to update files");
        },
      },
    );
  }

  function handleBulkDelete() {
    const fileIds = [...selectedIds];
    if (fileIds.length === 0) return;
    Alert.alert(
      "Delete files",
      `Are you sure you want to delete ${fileIds.length} file${fileIds.length > 1 ? "s" : ""}? This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            exitSelectionMode();
            try {
              await bulkDeleteFiles(fileIds);
              await Promise.allSettled(fileIds.map((fid) => removeDecrypted(fid)));
            } catch (e) {
              Alert.alert("Delete Error", e instanceof Error ? e.message : String(e));
            }
          },
        },
      ],
    );
  }

  // The viewer steps through the previewable files of the current filter, in list order.
  const mediaFiles = useMemo(
    () =>
      files.filter(
        (f) => getFileKind(f.name) !== "other" && (inFilter(f) || f.id === viewerFileId),
      ),
    [files, inFilter, viewerFileId],
  );
  const viewerIndex = viewerFileId ? mediaFiles.findIndex((f) => f.id === viewerFileId) : -1;

  useEffect(() => {
    if (!token) return;
    loadLinkKey(token).then((saved) => {
      if (saved?.key && saved?.iv) {
        setKey(saved.key);
        setIv(saved.iv);
      }
    });
  }, [token]);

  function handleSetKeyIv() {
    try {
      const parsed = JSON.parse(keyInputValue.trim());
      if (parsed.key && parsed.iv) {
        setKey(parsed.key);
        setIv(parsed.iv);
        if (token) saveLinkKey(token, { key: parsed.key, iv: parsed.iv }).catch(() => {});
        setShowKeyInput(false);
        setKeyInputValue("");
      } else {
        Alert.alert("Invalid", 'JSON must contain "key" and "iv" fields.');
      }
    } catch {
      Alert.alert("Invalid", "Please paste valid JSON format.");
    }
  }

  function handleRefresh() {
    queryClient.resetQueries({ queryKey: ["files", id, token] });
  }

  const bulkDisabled = selectedIds.size === 0 || isBulkUpdating || isBulkDeleting;

  return (
    <ScreenView>
      <View className="flex-row items-center justify-between px-5 py-4 border-b border-zinc-800">
        <TouchableOpacity
          onPress={() => router.navigate("/(tabs)/links")}
          className="flex-row items-center"
          style={{ gap: 6 }}
        >
          <AntDesign name="arrow-left" size={15} color={COLORS.iconSubtle} />
          <Text className="text-zinc-400 text-sm">Back</Text>
        </TouchableOpacity>
        <View className="flex-row items-center" style={{ gap: 8 }}>
          {files.length > 0 && (
            <TouchableOpacity
              onPress={() => (selectionMode ? exitSelectionMode() : setSelectionMode(true))}
              className={`flex-row items-center px-3 py-1.5 rounded-lg border ${
                selectionMode ? "bg-indigo-600 border-indigo-500" : "bg-zinc-900 border-zinc-800"
              }`}
              style={{ gap: 6 }}
            >
              <Text
                className={`text-sm ${selectionMode ? "text-white font-semibold" : "text-zinc-400"}`}
              >
                {selectionMode ? "Done" : "Select"}
              </Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            onPress={() => setShowKeyInput(!showKeyInput)}
            className="flex-row items-center bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-800"
            style={{ gap: 6 }}
          >
            <Text className="text-zinc-400 text-sm">{showKeyInput ? "Cancel" : "Add Key/IV"}</Text>
          </TouchableOpacity>
        </View>
      </View>

      <FlatList
        data={visibleFiles}
        extraData={{ hidden, starred, selectionMode, selectedIds }}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 20, paddingBottom: selectionMode ? 96 : 20 }}
        onRefresh={handleRefresh}
        refreshing={isFetching && !isFetchingNextPage}
        onEndReached={() => {
          if (hasNextPage && !isFetchingNextPage) fetchNextPage();
        }}
        onEndReachedThreshold={0.4}
        ItemSeparatorComponent={() => <View className="h-3" />}
        ListHeaderComponent={
          <FilesListHeader
            hasKey={!!key}
            showKeyInput={showKeyInput}
            keyInputValue={keyInputValue}
            isError={isError}
            errorMessage={error?.message}
            onKeyInputChange={setKeyInputValue}
            onSetKeyIv={handleSetKeyIv}
            onCancelKeyInput={() => setShowKeyInput(false)}
            filters={
              <>
                <FileSearchSort
                  search={search}
                  onSearchChange={setSearch}
                  sort={sort}
                  onSortChange={setSort}
                />
                <FileFilterChips value={filter} counts={counts} onChange={handleSelectFilterChip} />
              </>
            }
          />
        }
        renderItem={({ item }) => (
          <FileCard
            file={item}
            token={token}
            linkId={id}
            encryptionKey={key}
            iv={iv}
            onOpen={() => setViewerFileId(item.id)}
            isHidden={hidden.has(item.id)}
            isStarred={starred.has(item.id)}
            onToggleHidden={() => toggleHidden(item.id)}
            onToggleStar={() => toggleStar(item.id)}
            selectionMode={selectionMode}
            selected={selectedIds.has(item.id)}
            onToggleSelect={() => toggleSelect(item.id)}
          />
        )}
        ListEmptyComponent={
          !isFetching && !isFetchingNextPage ? (
            <View className="items-center mt-20">
              <View className="w-14 h-14 rounded-2xl bg-zinc-900 border border-zinc-800 items-center justify-center mb-4">
                <AntDesign name="folder-open" size={22} color={COLORS.iconDim} />
              </View>
              <Text className="text-zinc-400 font-medium">
                {!files.length && debouncedSearch
                  ? `No files match "${debouncedSearch}"`
                  : !files.length
                    ? "No files uploaded yet"
                    : filter === "hidden"
                      ? "No hidden files"
                      : filter === "star"
                        ? "No starred files"
                        : "No files match this filter"}
              </Text>
              {!files.length && !debouncedSearch && (
                <Text className="text-zinc-600 text-sm mt-1">
                  Share the link to receive encrypted files.
                </Text>
              )}
            </View>
          ) : null
        }
        ListFooterComponent={
          isFetchingNextPage ? (
            <View className="py-6 items-center">
              <ActivityIndicator color={COLORS.brand} />
            </View>
          ) : null
        }
      />

      {selectionMode && (
        <View className="flex-row items-center justify-between px-4 py-3 bg-zinc-900 border-t border-zinc-800">
          <TouchableOpacity
            onPress={() =>
              setSelectedIds(
                selectedIds.size === visibleFiles.length
                  ? new Set()
                  : new Set(visibleFiles.map((f) => f.id)),
              )
            }
          >
            <Text className="text-zinc-300 text-xs font-medium">
              {selectedIds.size === visibleFiles.length && visibleFiles.length > 0
                ? "Clear all"
                : `All (${visibleFiles.length})`}
            </Text>
          </TouchableOpacity>
          <View className="flex-row items-center" style={{ gap: 8 }}>
            {filter !== "hidden" && (
              <TouchableOpacity
                disabled={bulkDisabled}
                onPress={() => handleBulkFilter(filter === "star" ? null : "STAR")}
                className="bg-amber-500/20 border border-amber-500/40 px-3 py-2 rounded-lg"
                style={{ opacity: bulkDisabled ? 0.4 : 1 }}
              >
                <Text className="text-amber-300 text-xs font-semibold">
                  {filter === "star"
                    ? `Unstar (${selectedIds.size})`
                    : `Star (${selectedIds.size})`}
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              disabled={bulkDisabled}
              onPress={() => handleBulkFilter(filter === "hidden" ? null : "HIDE")}
              className="bg-indigo-600 px-3 py-2 rounded-lg"
              style={{ opacity: bulkDisabled ? 0.4 : 1 }}
            >
              <Text className="text-white text-xs font-semibold">
                {filter === "hidden"
                  ? `Unhide (${selectedIds.size})`
                  : `Hide (${selectedIds.size})`}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={bulkDisabled}
              onPress={handleBulkDelete}
              className="bg-red-600 px-3 py-2 rounded-lg"
              style={{ opacity: bulkDisabled ? 0.4 : 1 }}
            >
              <Text className="text-white text-xs font-semibold">Delete ({selectedIds.size})</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {viewerIndex >= 0 && (
        <MediaViewer
          files={mediaFiles}
          index={viewerIndex}
          token={token}
          encryptionKey={key}
          iv={iv}
          onIndexChange={(i) => setViewerFileId(mediaFiles[i]?.id ?? null)}
          onClose={() => setViewerFileId(null)}
          hiddenIds={hidden}
          starredIds={starred}
          onToggleHidden={toggleHidden}
          onToggleStar={toggleStar}
          onNearEnd={() => {
            if (hasNextPage && !isFetchingNextPage) fetchNextPage();
          }}
        />
      )}

      <Modal
        visible={hiddenPromptOpen}
        animationType="slide"
        onRequestClose={() => setHiddenPromptOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: COLORS.background }}>
          <PinPad
            title="Unlock Hidden Files"
            subtitle="Enter your PIN to view hidden files"
            error={hiddenPinError}
            busy={hiddenPinBusy}
            onSubmit={handleHiddenPinSubmit}
            onCancel={() => setHiddenPromptOpen(false)}
            onBiometric={biometricAvailable ? tryUnlockHiddenWithBiometrics : undefined}
          />
        </View>
      </Modal>
    </ScreenView>
  );
}
