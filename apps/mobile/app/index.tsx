import { useEffect, useState } from "react";
import { Redirect } from "expo-router";
import { useAuth } from "@/src/zustand/user-store";

/**
 * Logged-in state is the persisted user (AsyncStorage); the session itself is the server's
 * httpOnly cookies, which survive restarts. If they've expired, the first API call gets a 401
 * and the auth guard sends the user back to login.
 */
export default function Index() {
  const user = useAuth((s) => s.user);
  const [hydrated, setHydrated] = useState(() => useAuth.persist.hasHydrated());

  useEffect(() => {
    const unsub = useAuth.persist.onFinishHydration(() => setHydrated(true));
    if (useAuth.persist.hasHydrated()) setHydrated(true);
    return unsub;
  }, []);

  if (!hydrated) return null;
  return <Redirect href={user ? "/(tabs)" : "/(auth)/auth"} />;
}
