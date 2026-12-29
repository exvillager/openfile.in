import type { createLinkArgs } from "types/types";
import { useAuth } from "~/zustand/store";
import { useMutation, useQuery } from "~/hooks/use-request";
import { apiFetch, fetchApi } from "./http";
import { useUploadProgressStore } from "~/zustand/progress-store";
import { useUploadStatusStore } from "~/zustand/upload-status-store";

const backendUrl = import.meta.env.VITE_BACKEND_APP_URL;

// Google OAuth disabled
// export function useGoogleLoginHandler() { ... }

// ---------- auth ----------

export const signup = async (username: string, password: string) => {
  const data = await fetchApi("/api/v1/auth/signup", {
    method: "POST",
    json: { username, password },
    auth: false,
  });
  useAuth.getState().setUser(data.user);
  return data;
};

export const login = async (username: string, password: string) => {
  const data = await fetchApi("/api/v1/auth/login", {
    method: "POST",
    json: { username, password },
    auth: false,
  });
  useAuth.getState().setUser(data.user);
  return data;
};

export const authCheck = async () => {
  try {
    const res = await apiFetch(`${backendUrl}/api/v1/auth/check`);
    if (!res.ok) {
      useAuth.getState().logout();
      useAuth.getState().setUser(null);
      return;
    }
    const data = await res.json();
    useAuth.getState().setUser(data.user);
  } catch (err) {
    console.error("Auth check error:", err);
  }
};

export const logout = async () => {
  try {
    await fetchApi("/api/v1/auth/logout", { auth: false });
    useAuth.getState().logout();
    useAuth.getState().setUser(null);
  } catch (err) {
    console.error("Logout error:", err);
  }
};

// ---------- links ----------

export function useValidateTokenQuery(token: string) {
  return useQuery(
    () =>
      fetchApi(`/api/v1/link/validate?token=${encodeURIComponent(token)}`, { auth: false }).catch(
        () => {
          throw new Error("Invalid or expired token");
        },
      ),
    [token],
    !!token,
  );
}

export function useUserLinksQuery(page: number, searchQuery: string, limit: number = 50) {
  return useQuery(() => {
    const params = new URLSearchParams({
      page: String(page),
      limit: String(limit),
      query: searchQuery,
    });
    return fetchApi(`/api/v1/link?${params}`);
  }, [page, searchQuery, limit]);
}

export function useCreateLinkMutation() {
  return useMutation(({ payload }: createLinkArgs) =>
    fetchApi("/api/v1/link", { method: "POST", json: payload }),
  );
}

export function useUpdateLink() {
  return useMutation(
    ({
      linkId,
      ...body
    }: {
      linkId: string;
      name?: string;
      expiresAt?: string;
      maxUploads?: number;
    }) => fetchApi(`/api/v1/link/${linkId}`, { method: "PUT", json: body }),
  );
}

export function useDeleteLink() {
  return useMutation((id: string) => fetchApi(`/api/v1/link/${id}`, { method: "DELETE" }));
}

export function useBulkDeleteLinks() {
  return useMutation((ids: string[]) =>
    fetchApi("/api/v1/link/bulk-delete", { method: "POST", json: { ids } }),
  );
}

export function useLinkCount() {
  return useQuery(() => fetchApi("/api/v1/link/count"), []);
}

// ---------- files ----------

export type WebFileSort = "newest" | "oldest" | "name" | "size";
export type WebFileFilterQuery = "HIDE" | "STAR" | "VISIBLE";

export function useUserFilesQuery(
  linkId: string,
  token: string,
  page: number,
  limit: number,
  filter?: WebFileFilterQuery,
  sort: WebFileSort = "newest",
  q: string = "",
) {
  return useQuery(
    () => {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (filter) params.set("filter", filter);
      if (sort !== "newest") params.set("sort", sort);
      if (q) params.set("q", q);
      return fetchApi(`/api/v1/file/${linkId}/${token}/files?${params}`);
    },
    [linkId, token, page, limit, filter, sort, q],
    !!linkId && !!token,
  );
}

export function useStorageUsedQuery() {
  return useQuery(() => fetchApi("/api/v1/file/storage-used"), []);
}

export function useDeleteFileFromLink() {
  return useMutation(({ linkId, fileId }: { linkId: string; fileId: string }) =>
    fetchApi(`/api/v1/file/${linkId}/files/${fileId}`, { method: "DELETE" }),
  );
}

type FileFilter = "HIDE" | "STAR" | null;

export function useUpdateFileFilter() {
  return useMutation(
    ({ linkId, fileId, filter }: { linkId: string; fileId: string; filter: FileFilter }) =>
      fetchApi(`/api/v1/file/${linkId}/files/${fileId}/filter`, {
        method: "PUT",
        json: { filter },
      }),
  );
}

// backend accepts at most 100 ids per bulk call
const chunk100 = (ids: string[]) => {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
  return chunks;
};

export function useBulkUpdateFileFilter() {
  return useMutation(
    async ({
      linkId,
      fileIds,
      filter,
    }: {
      linkId: string;
      fileIds: string[];
      filter: FileFilter;
    }) => {
      await Promise.all(
        chunk100(fileIds).map((ids) =>
          fetchApi(`/api/v1/file/${linkId}/files/filter`, {
            method: "PUT",
            json: { fileIds: ids, filter },
          }),
        ),
      );
    },
  );
}

export function useBulkDeleteFiles() {
  return useMutation(async ({ linkId, fileIds }: { linkId: string; fileIds: string[] }) => {
    await Promise.all(
      chunk100(fileIds).map((ids) =>
        fetchApi(`/api/v1/file/${linkId}/files/bulk-delete`, {
          method: "POST",
          json: { fileIds: ids },
        }),
      ),
    );
  });
}

// ---------- upload ----------

export const getUploadUrl = async (mimeType: string, token: string | null, fileSize: number) => {
  try {
    return await fetchApi(`/api/v1/file/upload-url?token=${token}`, {
      method: "POST",
      json: { mimeType, fileSize },
      auth: false,
    });
  } catch (error) {
    console.log("got error during getting upload pre-signed url", error);
    throw error;
  }
};

export const useUpdateS3UploadDB = () => {
  return useMutation(
    ({
      s3Key,
      size,
      token,
      filename,
    }: {
      s3Key: string;
      size: number;
      token: string | null;
      filename: string;
    }) =>
      fetchApi(`/api/v1/file/notify-upload?token=${token}`, {
        method: "POST",
        json: { s3Key, fileSize: size, name: filename },
        auth: false,
      }),
  );
};

// axios stays here only because fetch can't report upload progress.
// Loaded lazily so it isn't part of the initial bundle.
const uploadToS3 = async ({
  encryptFile,
  url,
  type,
  name,
}: {
  encryptFile: Blob;
  url: string;
  type: string;
  name: string;
}) => {
  const { updateProgress, updateStatus } = useUploadStatusStore.getState();
  const { default: axios } = await import("axios");

  try {
    await axios.put(url, encryptFile, {
      headers: { "Content-Type": type },
      onUploadProgress: (progressEvent) => {
        const percentCompleted = Math.round(
          (progressEvent.loaded * 100) / (progressEvent?.total || 1),
        );
        useUploadProgressStore.getState().setProgress(percentCompleted);
        updateProgress(name, percentCompleted);
        updateStatus(name, "uploading");
      },
    });
    return true;
  } catch (error) {
    console.error("Error uploading to S3:", error);
    throw error;
  }
};

export function useUploadS3Mutation() {
  return useMutation(uploadToS3);
}
