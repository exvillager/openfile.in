export const REQUEST_ID_HEADER = "X-Request-Id";
// ctx key the id is stored under; read it with ctx.get<string>(REQUEST_ID_CTX_KEY)
export const REQUEST_ID_CTX_KEY = "requestId";

// Client-sent ids are untrusted input that will end up in logs, so only accept a
// short id made of safe characters (uuids and similar). Anything else is replaced.
const VALID_REQUEST_ID = /^[A-Za-z0-9._-]{8,128}$/;

// Use the caller's X-Request-Id when it looks sane, otherwise mint a fresh one.
// Not used for anything yet beyond echoing it back; it's here so future request
// logging can tie a frontend request to its backend log lines and duration.
export function resolveRequestId(incoming: string | null | undefined): string {
  if (incoming && VALID_REQUEST_ID.test(incoming)) return incoming;
  return crypto.randomUUID();
}
