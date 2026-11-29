import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";

/** After a correct PIN, don't ask (or hit the server) again for this long. */
export const UNLOCK_TTL_MS = 5 * 60 * 1000;

type LockStore = {
  /** Last known server state, cached so the lock still shows when offline. */
  hasPin: boolean;
  shouldLock: boolean;
  /** Epoch ms until which the app counts as unlocked. */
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
    { name: "lock-store", storage: createJSONStorage(() => AsyncStorage) },
  ),
);
