import {
  type InfiniteData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { API_URL } from "../constant";
import { checkUnauthorized } from "./auth-guard";

export interface Link {
  id: string;
  name?: string;
  token: string;
  maxUploads: number;
  uploadCount: number;
  expiresAt: string;
  expireAfterFirstUpload: boolean;
  createdAt: string;
  isActive: boolean;
}

export type FileFilterValue = "HIDE" | "STAR" | null;

export interface FileItem {
  id: string;
  name: string;
  size: number;
  url: string;
  mimeType?: string;
  filter?: string | null;
  createdAt: string;
}

interface CreateLinkPayload {
  name?: string;
  maxUploads: number;
  expiresAt: string;
  expireAfterFirstUpload: boolean;
  iv: string;
}

interface CreateLinkResponse {
  token: string;
}

export const createLink = async (payload: CreateLinkPayload): Promise<CreateLinkResponse> => {
  const res = await fetch(`${API_URL}/api/v1/link`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(payload),
  });
  checkUnauthorized(res);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || "Failed to create link");
  return data;
};

export function useCreateLink() {
  return useMutation({
    mutationFn: (payload: CreateLinkPayload) => createLink(payload),
  });
}

const getUserLinks = async (page: number, search: string, limit: number) => {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
    query: search,
  });
  const res = await fetch(`${API_URL}/api/v1/link?${params}`, {
    method: "GET",
    credentials: "include",
  });
  checkUnauthorized(res);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || "Failed to fetch links");
  return data as { data: Link[]; page: number; limit: number };
};

export function useUserLinksQuery(search: string, limit: number) {
  return useInfiniteQuery({
    queryKey: ["links", search],
    queryFn: ({ pageParam }) => getUserLinks(pageParam, search, limit),
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.data.length === limit ? lastPage.page + 1 : undefined,
  });
}

export function useLinkCount() {
  return useQuery({
    queryKey: ["linkCount"],
    queryFn: async () => {
      const res = await fetch(`${API_URL}/api/v1/link/count`, {
        credentials: "include",
      });
      checkUnauthorized(res);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error);
      return data as { links: number };
    },
  });
}

const fetchStorageUsed = async () => {
  try {
    const res = await fetch(`${API_URL}/api/v1/file/storage-used`, {
      method: "GET",
      credentials: "include",
    });
    if (!res.ok) {
      throw new Error("Failed to fetch storage used");
    }
    return await res.json();
  } catch (error) {
    console.error("Error fetching storage used:", error);
    throw error;
  }
};

export function useStorageUsedQuery() {
  return useQuery({
    queryKey: ["storage-used"],
    queryFn: fetchStorageUsed,
    staleTime: Infinity,
    gcTime: 1000 * 60 * 10,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

/** Server-side file ordering; see the backend's FILE_SORTS. */
export type FileSort = "newest" | "oldest" | "name" | "size";

export interface FileListOptions {
  sort?: FileSort;
  /** Name contains (case-insensitive). */
  q?: string;
}

interface GetUserFilesParams extends FileListOptions {
  link_id: string;
  token: string;
  page: number;
  limit: number;
}

const getUserFiles = async ({ link_id, token, page, limit, sort, q }: GetUserFilesParams) => {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (sort && sort !== "newest") params.set("sort", sort);
  if (q) params.set("q", q);
  const res = await fetch(`${API_URL}/api/v1/file/${link_id}/${token}/files?${params}`, {
    method: "GET",
    credentials: "include",
  });
  checkUnauthorized(res);
  let data: any;
  try {
    data = await res.json();
  } catch {
    throw new Error("Failed to fetch files: server returned an unexpected response");
  }
  if (!res.ok) throw new Error(data?.error || "Failed to fetch files");
  return data as { data: FileItem[]; page: number };
};

export function useUserFilesQuery(
  link_id: string,
  token: string,
  limit: number,
  opts: FileListOptions = {},
) {
  const { sort = "newest", q = "" } = opts;
  return useInfiniteQuery({
    // ["files", link_id, token] stays the prefix so existing invalidations still match.
    queryKey: ["files", link_id, token, sort, q],
    queryFn: ({ pageParam }) => getUserFiles({ link_id, token, page: pageParam, limit, sort, q }),
    placeholderData: (prev) => prev,
    initialPageParam: 1,
    enabled: !!link_id && !!token,
    getNextPageParam: (lastPage) =>
      lastPage.data.length === limit ? lastPage.page + 1 : undefined,
  });
}

const deleteLinkById = async (id: string) => {
  const res = await fetch(`${API_URL}/api/v1/link/${id}`, {
    method: "DELETE",
    credentials: "include",
  });
  checkUnauthorized(res);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || "Failed to delete link");
  }
};

export function useDeleteLink() {
  return useMutation({
    mutationFn: (id: string) => deleteLinkById(id),
  });
}

type FilesInfiniteData = InfiniteData<{ data: FileItem[]; page: number }>;

function applyFilterOptimistically(
  queryClient: ReturnType<typeof useQueryClient>,
  linkId: string,
  token: string,
  ids: Set<string>,
  filter: FileFilterValue,
) {
  const snapshots = queryClient.getQueriesData<FilesInfiniteData>({
    queryKey: ["files", linkId, token],
  });

  queryClient.setQueriesData<FilesInfiniteData>({ queryKey: ["files", linkId, token] }, (old) => {
    if (!old) return old;
    return {
      ...old,
      pages: old.pages.map((page) => ({
        ...page,
        data: page.data.map((f) => (ids.has(f.id) ? { ...f, filter } : f)),
      })),
    };
  });

  return snapshots;
}

function rollbackSnapshots(
  queryClient: ReturnType<typeof useQueryClient>,
  snapshots: [readonly unknown[], FilesInfiniteData | undefined][] | undefined,
) {
  if (!snapshots) return;
  for (const [key, data] of snapshots) {
    queryClient.setQueryData(key, data);
  }
}

const updateFileFilter = async ({
  linkId,
  fileId,
  filter,
}: {
  linkId: string;
  fileId: string;
  filter: FileFilterValue;
}) => {
  const res = await fetch(`${API_URL}/api/v1/file/${linkId}/files/${fileId}/filter`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ filter }),
  });
  checkUnauthorized(res);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || "Failed to update file filter");
  return data as { data: { id: string; filter: FileFilterValue } };
};

export const bulkUpdateFileFilter = async ({
  linkId,
  fileIds,
  filter,
}: {
  linkId: string;
  fileIds: string[];
  filter: FileFilterValue;
}) => {
  // Backend accepts up to 100 ids per call; chunk so large selections or legacy migrations succeed.
  const chunks: string[][] = [];
  for (let i = 0; i < fileIds.length; i += 100) {
    chunks.push(fileIds.slice(i, i + 100));
  }
  await Promise.all(
    chunks.map(async (chunk) => {
      const res = await fetch(`${API_URL}/api/v1/file/${linkId}/files/filter`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ fileIds: chunk, filter }),
      });
      checkUnauthorized(res);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Failed to update file filters");
    }),
  );
};

export function useUpdateFileFilter(linkId: string, token: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ fileId, filter }: { fileId: string; filter: FileFilterValue }) =>
      updateFileFilter({ linkId, fileId, filter }),
    onMutate: async ({ fileId, filter }) => {
      await queryClient.cancelQueries({ queryKey: ["files", linkId, token] });
      const snapshots = applyFilterOptimistically(
        queryClient,
        linkId,
        token,
        new Set([fileId]),
        filter,
      );
      return { snapshots };
    },
    onError: (_err, _vars, ctx) => rollbackSnapshots(queryClient, ctx?.snapshots),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["files", linkId, token] });
    },
  });
}

export function useBulkUpdateFileFilter(linkId: string, token: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ fileIds, filter }: { fileIds: string[]; filter: FileFilterValue }) =>
      bulkUpdateFileFilter({ linkId, fileIds, filter }),
    onMutate: async ({ fileIds, filter }) => {
      await queryClient.cancelQueries({ queryKey: ["files", linkId, token] });
      const snapshots = applyFilterOptimistically(
        queryClient,
        linkId,
        token,
        new Set(fileIds),
        filter,
      );
      return { snapshots };
    },
    onError: (_err, _vars, ctx) => rollbackSnapshots(queryClient, ctx?.snapshots),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["files", linkId, token] });
    },
  });
}

const bulkDeleteFiles = async ({ linkId, fileIds }: { linkId: string; fileIds: string[] }) => {
  const chunks: string[][] = [];
  for (let i = 0; i < fileIds.length; i += 100) {
    chunks.push(fileIds.slice(i, i + 100));
  }
  await Promise.all(
    chunks.map(async (chunk) => {
      const res = await fetch(`${API_URL}/api/v1/file/${linkId}/files/bulk-delete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ fileIds: chunk }),
      });
      checkUnauthorized(res);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Failed to delete files");
    }),
  );
};

export function useBulkDeleteFiles(linkId: string, token: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (fileIds: string[]) => bulkDeleteFiles({ linkId, fileIds }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["files", linkId, token] });
      queryClient.invalidateQueries({ queryKey: ["storage-used"] });
    },
  });
}

export interface UpdateLinkPayload {
  linkId: string;
  name?: string;
  expiresAt?: string;
  maxUploads?: number;
}

const updateLink = async ({ linkId, ...body }: UpdateLinkPayload) => {
  const res = await fetch(`${API_URL}/api/v1/link/${linkId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(body),
  });
  checkUnauthorized(res);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || "Failed to update link");
  return data;
};

export function useUpdateLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateLink,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["links"] });
    },
  });
}
