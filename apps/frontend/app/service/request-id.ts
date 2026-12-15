// Request-id helpers. Kept dependency-free (no stores, axios or `~/` imports)
// because it's also bundled into web workers via utils/encrypt-decrypt.ts.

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
