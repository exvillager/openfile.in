import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * After a correct PIN, switching away and back within this long doesn't ask again.
 * The unlock window lives in memory only, so killing and reopening the app always asks.
 */
export const UNLOCK_TTL_MS = 5 * 60 * 1000;

type LockStore = {
  /** Last known server state, cached so the lock still shows when offline. */
  hasPin: boolean;
  shouldLock: boolean;
  /** Epoch ms until which the app counts as unlocked. In memory only (never persisted). */
  unlockedUntil: number;
  setStatus: (s: { hasPin: boolean; shouldLock: boolean }) => void;
  markUnlocked: () => void;
  reset: () => void;
};

export const useLockStore = create<LockStore>()(
  persist(
    (set) => ({
      hasPin: false,
      shouldLock: false,
      unlockedUntil: 0,
      setStatus: ({ hasPin, shouldLock }) => set({ hasPin, shouldLock }),
      markUnlocked: () => set({ unlockedUntil: Date.now() + UNLOCK_TTL_MS }),
      reset: () => set({ hasPin: false, shouldLock: false, unlockedUntil: 0 }),
    }),
    {
      name: "lock-store",
      storage: createJSONStorage(() => AsyncStorage),
      // Persist only the cached server flags. The unlock window must not survive an app restart.
      partialize: (s) => ({ hasPin: s.hasPin, shouldLock: s.shouldLock }),
      // Older builds persisted unlockedUntil; ignore it if it's still in storage.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<LockStore>;
        return { ...current, hasPin: !!p.hasPin, shouldLock: !!p.shouldLock };
      },
    },
  ),
);
