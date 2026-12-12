import { useCallback, useEffect, useMemo, useState } from "react";
import { View, Text, FlatList, TouchableOpacity, Alert, ActivityIndicator } from "react-native";
import { useLocalSearchParams, router } from "expo-router";
import { AntDesign } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import {
  useUpdateFileFilter,
  useUserFilesQuery,
  type FileItem,
  type FileSort,
} from "@/src/api/links-api";
import FileSearchSort from "@/src/components/file-search-sort";
import FileCard from "@/src/components/file-card";
import FilesListHeader from "@/src/components/files-list-header";
import FileFilterChips, { type FileFilter } from "@/src/components/file-filter-chips";
import MediaViewer from "@/src/components/media-viewer";
import { getFileKind } from "@/src/utils/file-utils";
import { loadLinkKey, saveLinkKey } from "@/src/utils/link-keys";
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
  const { mutate: setFileFilter } = useUpdateFileFilter(id, token);

  const files = useMemo(() => data?.pages.flatMap((p) => p.data) ?? [], [data]);
  const hidden = useMemo(() => {
    const set = new Set<string>();
    for (const f of files) {
      if (f.filter === "HIDE") set.add(f.id);
    }
    return set;
  }, [files]);
  const toggleHidden = useCallback(
    (fileId: string) => {
      const nextFilter = hidden.has(fileId) ? null : "HIDE";
      setFileFilter(
        { fileId, filter: nextFilter },
        {
          onError: (e) => {
            Alert.alert("Error", e instanceof Error ? e.message : "Failed to update file");
          },
        },
      );
    },
    [hidden, setFileFilter],
  );
  // Hidden files live only under the "Hidden" filter; all other filters (and counts) skip them.
  const counts = useMemo(() => {
    const c: Record<FileFilter, number> = { all: 0, image: 0, video: 0, other: 0, hidden: 0 };
    for (const f of files) {
      if (hidden.has(f.id)) {
        c.hidden++;
      } else {
        c.all++;
        c[getFileKind(f.name)]++;
      }
    }
    return c;
  }, [files, hidden]);
  const inFilter = useCallback(
    (f: FileItem) =>
      filter === "hidden"
        ? hidden.has(f.id)
        : !hidden.has(f.id) && (filter === "all" || getFileKind(f.name) === filter),
    [filter, hidden],
  );
  const visibleFiles = useMemo(() => files.filter(inFilter), [files, inFilter]);
  // The viewer steps through the previewable files of the current filter, in list order. The file
  // being viewed stays in even if it's hidden/unhidden from the viewer, until the user moves on.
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
        // Remember it for this link so it doesn't have to be pasted again.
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
        <TouchableOpacity
          onPress={() => setShowKeyInput(!showKeyInput)}
          className="flex-row items-center bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-800"
          style={{ gap: 6 }}
        >
          <Text className="text-zinc-400 text-sm">{showKeyInput ? "Cancel" : "Add Key/IV"}</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={visibleFiles}
        extraData={hidden}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 20 }}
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
                <FileFilterChips value={filter} counts={counts} onChange={setFilter} />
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
            onToggleHidden={() => toggleHidden(item.id)}
          />
        )}
        ListEmptyComponent={
          !isFetching ? (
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
          onToggleHidden={toggleHidden}
          onNearEnd={() => {
            if (hasNextPage && !isFetchingNextPage) fetchNextPage();
          }}
        />
      )}
    </ScreenView>
  );
}
