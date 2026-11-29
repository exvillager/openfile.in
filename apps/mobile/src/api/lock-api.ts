import { API_URL } from "../constant";
import { useLockStore } from "../zustand/lock-store";
import { checkUnauthorized } from "./auth-guard";

export type LockStatus = { hasPin: boolean; shouldLock: boolean };

/** Error from the lock API; `status` lets the UI tell a wrong PIN (403) from rate limiting (429). */
export class LockApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}/api/v1/lock${path}`, {
    credentials: "include",
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  checkUnauthorized(res);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const fallback = res.status === 429 ? "Too many attempts. Try again in a few minutes." : "";
    throw new LockApiError(data?.error || fallback || "Something went wrong", res.status);
  }
  return data as T;
}

const post = <T>(path: string, body: unknown) =>
  call<T>(path, { method: "POST", body: JSON.stringify(body) });

/** Fetches the server state and caches it locally. */
export async function refreshLockStatus(): Promise<LockStatus> {
  const status = await call<LockStatus>("/");
  useLockStore.getState().setStatus(status);
  return status;
}

export async function verifyPin(pin: string): Promise<void> {
  await post("/verify", { pin });
  useLockStore.getState().markUnlocked();
}

export async function setPin(pin: string, currentPin?: string): Promise<LockStatus> {
  const status = await post<LockStatus>("/pin", { pin, currentPin });
  useLockStore.getState().setStatus(status);
  useLockStore.getState().markUnlocked();
  return status;
}

export async function setLockEnabled(pin: string, shouldLock: boolean): Promise<LockStatus> {
  const status = await post<LockStatus>("/enabled", { pin, shouldLock });
  useLockStore.getState().setStatus(status);
  useLockStore.getState().markUnlocked();
  return status;
}
