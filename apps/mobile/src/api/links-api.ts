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

export type FileFilterValue = "HIDE" | null;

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

export function useUpdateFileFilter(linkId: string, token: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ fileId, filter }: { fileId: string; filter: FileFilterValue }) =>
      updateFileFilter({ linkId, fileId, filter }),
    onMutate: async ({ fileId, filter }) => {
      await queryClient.cancelQueries({ queryKey: ["files", linkId, token] });
      const snapshots = queryClient.getQueriesData<
        InfiniteData<{ data: FileItem[]; page: number }>
      >({ queryKey: ["files", linkId, token] });

      queryClient.setQueriesData<InfiniteData<{ data: FileItem[]; page: number }>>(
        { queryKey: ["files", linkId, token] },
        (old) => {
          if (!old) return old;
          return {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              data: page.data.map((f) => (f.id === fileId ? { ...f, filter } : f)),
            })),
          };
        },
      );

      return { snapshots };
    },
    onError: (_err, _vars, ctx) => {
      if (!ctx?.snapshots) return;
      for (const [key, data] of ctx.snapshots) {
        queryClient.setQueryData(key, data);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["files", linkId, token] });
    },
  });
}
