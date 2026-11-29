import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useLockStore } from "./lock-store";

export interface User {
  id: string;
  username: string;
  email?: string | null;
  name?: string | null;
  avatar?: string | null;
  subscription: {
    planName: string;
  };
}

type AuthStore = {
  user: User | null;
  setUser: (user: User | null) => void;
  logout: () => void;
};

export const useAuth = create<AuthStore>()(
  persist(
    (set) => ({
      user: null,
      setUser: (user) => set({ user }),
      logout: () => {
        // Forget cached lock state/unlock window so the next login starts locked.
        useLockStore.getState().reset();
        set({ user: null });
      },
    }),
    {
      name: "auth-store",
      storage: createJSONStorage(() => AsyncStorage),
    },
  ),
);
