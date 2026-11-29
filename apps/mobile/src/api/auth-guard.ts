import { Alert } from "react-native";
import { router } from "expo-router";
import { useAuth } from "../zustand/user-store";

/**
 * 401 = session expired/invalid (server already decides this): drop the local user and go to
 * login. 403 = logged in but not allowed. Everything else is left to the caller.
 */
export function checkUnauthorized(res: Response) {
  if (res.status === 401) {
    // Several queries can 401 at once; only redirect the first time.
    if (useAuth.getState().user) {
      useAuth.getState().logout();
      router.replace("/(auth)/auth");
    }
  } else if (res.status === 403) {
    Alert.alert("Unauthorized", "You're not authorized to do this.");
  }
}
