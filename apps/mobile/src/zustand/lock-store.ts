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
  /** Local device preferences for biometrics and gating the Hidden files tab. */
  biometricsEnabled: boolean;
  lockHiddenTab: boolean;
  /** Epoch ms until which the app counts as unlocked. In memory only (never persisted). */
  unlockedUntil: number;
  /** Epoch ms until which the Hidden files tab stays unlocked. In memory only. */
  hiddenUnlockedUntil: number;
  setStatus: (s: { hasPin: boolean; shouldLock: boolean }) => void;
  setBiometricsEnabled: (v: boolean) => void;
  setLockHiddenTab: (v: boolean) => void;
  markUnlocked: () => void;
  markHiddenUnlocked: () => void;
  clearHiddenUnlock: () => void;
  reset: () => void;
};

export const useLockStore = create<LockStore>()(
  persist(
    (set) => ({
      hasPin: false,
      shouldLock: false,
      biometricsEnabled: false,
      lockHiddenTab: true,
      unlockedUntil: 0,
      hiddenUnlockedUntil: 0,
      setStatus: ({ hasPin, shouldLock }) => set({ hasPin, shouldLock }),
      setBiometricsEnabled: (biometricsEnabled) => set({ biometricsEnabled }),
      setLockHiddenTab: (lockHiddenTab) => set({ lockHiddenTab }),
      markUnlocked: () => set({ unlockedUntil: Date.now() + UNLOCK_TTL_MS }),
      markHiddenUnlocked: () => set({ hiddenUnlockedUntil: Date.now() + UNLOCK_TTL_MS }),
      clearHiddenUnlock: () => set({ hiddenUnlockedUntil: 0 }),
      reset: () =>
        set({
          hasPin: false,
          shouldLock: false,
          biometricsEnabled: false,
          lockHiddenTab: true,
          unlockedUntil: 0,
          hiddenUnlockedUntil: 0,
        }),
    }),
    {
      name: "lock-store",
      storage: createJSONStorage(() => AsyncStorage),
      // Persist only flags/preferences. Unlock windows must not survive an app restart.
      partialize: (s) => ({
        hasPin: s.hasPin,
        shouldLock: s.shouldLock,
        biometricsEnabled: s.biometricsEnabled,
        lockHiddenTab: s.lockHiddenTab,
      }),
      // Older builds persisted unlockedUntil; ignore it if it's still in storage.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<LockStore>;
        return {
          ...current,
          hasPin: !!p.hasPin,
          shouldLock: !!p.shouldLock,
          biometricsEnabled: !!p.biometricsEnabled,
          lockHiddenTab: p.lockHiddenTab ?? true,
        };
      },
    },
  ),
);
