import { useAuth } from "~/zustand/store";
import { REQUEST_ID_HEADER, backendFetch, newRequestId } from "./request-id";

export { REQUEST_ID_HEADER, backendFetch, newRequestId };

const backendUrl = import.meta.env.VITE_BACKEND_APP_URL;

let refreshPromise: Promise<boolean> | null = null;

const PROTECTED_PREFIXES = ["/dashboard"];

export const forceLogout = () => {
  useAuth.getState().logout();
  useAuth.getState().setUser(null);

  const path = window.location.pathname;
  const isProtectedRoute = PROTECTED_PREFIXES.some((p) => path.startsWith(p));
  if (isProtectedRoute && path !== "/auth") {
    window.location.href = "/auth";
  }
};

// dedupe concurrent 401s into a single in-flight refresh call
const refreshAccessToken = (): Promise<boolean> => {
  if (!refreshPromise) {
    refreshPromise = backendFetch(`${backendUrl}/api/v1/auth/refresh-token`, {
      method: "GET",
      credentials: "include",
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
};

// fetch wrapper: on 401, refresh once and retry the request once.
// The retry reuses the same request id: it's the same logical request.
export const apiFetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
  const headers = new Headers(init.headers);
  if (!headers.has(REQUEST_ID_HEADER)) headers.set(REQUEST_ID_HEADER, newRequestId());
  init = { ...init, headers };

  const res = await backendFetch(input, { credentials: "include", ...init });
  if (res.status !== 401) return res;

  const refreshed = await refreshAccessToken();
  if (!refreshed) {
    forceLogout();
    return res;
  }

  const retried = await backendFetch(input, { credentials: "include", ...init });
  if (retried.status === 401) forceLogout();
  return retried;
};

export type FetchApiOptions = RequestInit & {
  // Plain value sent as a JSON body (sets Content-Type for you).
  json?: unknown;
  // On 401, refresh the access token once and retry. Turn off for public endpoints.
  auth?: boolean;
};

// fetch for our backend: cookies included, JSON in/out, throws on non-2xx with the
// backend's error message. Paths starting with "/" are prefixed with the backend URL.
// Any normal fetch option (method, headers, signal, ...) can be passed through.
export const fetchApi = async <T = any>(
  path: string,
  { json, auth = true, ...init }: FetchApiOptions = {},
): Promise<T> => {
  const headers = new Headers(init.headers);
  if (json !== undefined) {
    headers.set("Content-Type", "application/json");
    init.body = JSON.stringify(json);
  }
  const url = path.startsWith("/") ? `${backendUrl}${path}` : path;
  const send = auth ? apiFetch : backendFetch;
  const res = await send(url, { credentials: "include", ...init, headers });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message = typeof data?.error === "string" ? data.error : data?.message;
    throw new Error(message || `Request failed (${res.status})`);
  }
  return data as T;
};
