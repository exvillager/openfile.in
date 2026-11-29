import React from "react";
import { ScrollView, Text } from "react-native";
import Constants from "expo-constants";
import ScreenView from "@/src/components/safe-area-view-component";
import { ProfileHeader } from "@/src/components/profile-header";
import AppLockSettings from "@/src/components/app-lock-settings";
import StorageSettings from "@/src/components/storage-settings";

// From app.config.js (apps/mobile/package.json version), i.e. what this APK was built as.
const version = Constants.expoConfig?.version ?? "?";
const versionCode = Constants.expoConfig?.android?.versionCode;

export default function ProfileScreen() {
  return (
    <ScreenView>
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        <ProfileHeader />
        <AppLockSettings />
        <StorageSettings />
        <Text className="text-zinc-600 text-xs text-center mt-6">
          OpenFile v{version}
          {versionCode ? ` (${versionCode})` : ""}
        </Text>
      </ScrollView>
    </ScreenView>
  );
}
