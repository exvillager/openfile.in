import { useEffect, useState } from "react";
import { AppState, Modal, StatusBar, View } from "react-native";
import { useAuth } from "@/src/zustand/user-store";
import { useLockStore } from "@/src/zustand/lock-store";
import { LockApiError, refreshLockStatus, verifyPin } from "@/src/api/lock-api";
import { COLORS } from "@/src/constant";
import PinPad from "./pin-pad";

function useHydrated() {
  const [hydrated, setHydrated] = useState(
    () => useLockStore.persist.hasHydrated() && useAuth.persist.hasHydrated(),
  );
  useEffect(() => {
    const check = () =>
      setHydrated(useLockStore.persist.hasHydrated() && useAuth.persist.hasHydrated());
    const a = useLockStore.persist.onFinishHydration(check);
    const b = useAuth.persist.onFinishHydration(check);
    check();
    return () => {
      a();
      b();
    };
  }, []);
  return hydrated;
}

/**
 * Full-screen PIN lock shown on app open/resume when the user enabled it (server-side flag).
 * The PIN is checked by the server. Every cold start asks (the unlock window is memory-only);
 * after unlocking, switching away and back within 5 minutes doesn't ask again (the window is
 * extended each time the app goes to the background).
 */
export default function AppLockGate() {
  const user = useAuth((s) => s.user);
  const shouldLock = useLockStore((s) => s.shouldLock);
  const unlockedUntil = useLockStore((s) => s.unlockedUntil);
  const hydrated = useHydrated();
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const locked = !!user && shouldLock && now > unlockedUntil;

  // Re-evaluate on resume; extend the unlock window when leaving while unlocked.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      const t = Date.now();
      if (state === "active") {
        setNow(t);
        if (useAuth.getState().user) refreshLockStatus().catch(() => {});
      } else if (t <= useLockStore.getState().unlockedUntil) {
        useLockStore.getState().markUnlocked();
      }
    });
    return () => sub.remove();
  }, []);

  // Sync the server flag on launch / login (cached value is used if offline).
  useEffect(() => {
    if (user) refreshLockStatus().catch(() => {});
  }, [user]);

  async function handleSubmit(pin: string) {
    setBusy(true);
    setError(null);
    try {
      await verifyPin(pin);
      setNow(Date.now());
    } catch (e) {
      if (e instanceof LockApiError) setError(e.status === 403 ? "Wrong PIN" : e.message);
      else setError("Can't reach the server. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  // Until stored state is loaded, cover the app if someone is logged in, so content never flashes.
  if (!hydrated && !user) return null;
  if (hydrated && !locked) return null;

  return (
    <Modal visible animationType="none" onRequestClose={() => {}} statusBarTranslucent>
      <StatusBar barStyle="light-content" />
      <View style={{ flex: 1, backgroundColor: COLORS.background }}>
        {hydrated && (
          <PinPad
            title="Enter PIN"
            subtitle="OpenFile is locked"
            error={error}
            busy={busy}
            onSubmit={handleSubmit}
          />
        )}
      </View>
    </Modal>
  );
}
