import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import "react-native-gesture-handler";
import "react-native-reanimated";
import "./global.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { COLORS } from "@/src/constant";
import AppLockGate from "@/src/components/app-lock-gate";
import { usePreventScreenCapture } from "expo-screen-capture";
import { useEffect } from "react";
import { migrateLinkKeys } from "@/src/utils/link-keys";

const queryClient = new QueryClient();

export default function RootLayout() {
  // FLAG_SECURE: blocks screenshots/screen recording and blanks the app in the recents screen.
  usePreventScreenCapture();

  // Seal link keys saved in plaintext by app < 2.2.0.
  useEffect(() => {
    migrateLinkKeys().catch(() => {});
  }, []);

  return (
    <>
      <StatusBar style="light" backgroundColor={COLORS.background} />
      <QueryClientProvider client={queryClient}>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="(auth)" />
        </Stack>
        <AppLockGate />
      </QueryClientProvider>
    </>
  );
}
