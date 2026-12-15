import axios from "axios";
import { useAuth } from "~/zustand/store";

const backendUrl = import.meta.env.VITE_BACKEND_APP_URL;

let refreshPromise: Promise<boolean> | null = null;

// Every request to our backend carries a client-generated id so a single request
// can later be traced end to end (frontend -> backend logs -> timing). The backend
// echoes it back in the response's X-Request-Id header. Only send this to our own
// backend: third-party hosts (e.g. S3 presigned URLs) would reject the unknown
// header in their CORS preflight.
export const REQUEST_ID_HEADER = "X-Request-Id";

export const newRequestId = (): string => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // randomUUID needs a secure context; fall back for plain-http dev hosts
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
};

// fetch to our backend with an X-Request-Id attached (kept if the caller set one)
export const backendFetch = (input: string, init: RequestInit = {}): Promise<Response> => {
  const headers = new Headers(init.headers);
  if (!headers.has(REQUEST_ID_HEADER)) headers.set(REQUEST_ID_HEADER, newRequestId());
  return fetch(input, { ...init, headers });
};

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

export const axiosInstance = axios.create({
  baseURL: backendUrl,
  withCredentials: true,
});

// Attach a request id; set only when missing so a 401 retry keeps the same id
axiosInstance.interceptors.request.use((config) => {
  if (!config.headers.has(REQUEST_ID_HEADER)) {
    config.headers.set(REQUEST_ID_HEADER, newRequestId());
  }
  return config;
});

axiosInstance.interceptors.response.use(
  (res) => res,
  async (error) => {
    const originalRequest = error?.config;
    if (error?.response?.status !== 401 || !originalRequest || originalRequest._retried) {
      return Promise.reject(error);
    }
    originalRequest._retried = true;

    const refreshed = await refreshAccessToken();
    if (!refreshed) {
      forceLogout();
      return Promise.reject(error);
    }

    return axiosInstance(originalRequest);
  },
);
