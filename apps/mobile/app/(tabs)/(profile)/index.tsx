import React from "react";
import ScreenView from "@/src/components/safe-area-view-component";
import { ProfileHeader } from "@/src/components/profile-header";
import AppLockSettings from "@/src/components/app-lock-settings";
import StorageSettings from "@/src/components/storage-settings";

export default function ProfileScreen() {
  return (
    <ScreenView>
      <ProfileHeader />
      <AppLockSettings />
      <StorageSettings />
    </ScreenView>
  );
}
