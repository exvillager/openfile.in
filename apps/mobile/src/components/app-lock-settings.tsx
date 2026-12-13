import { useEffect, useState } from "react";
import { Alert, Modal, Switch, Text, TouchableOpacity, View } from "react-native";
import * as LocalAuthentication from "expo-local-authentication";
import { useLockStore } from "@/src/zustand/lock-store";
import {
  LockApiError,
  refreshLockStatus,
  setLockEnabled,
  setPin as savePin,
  verifyPin,
} from "@/src/api/lock-api";
import { COLORS } from "@/src/constant";
import PinPad from "./pin-pad";

/** Steps of the PIN dialog. "current" asks for the existing PIN before a change/toggle. */
type Flow =
  | { kind: "set"; step: "new" | "confirm"; newPin?: string }
  | { kind: "change"; step: "current" | "new" | "confirm"; currentPin?: string; newPin?: string }
  | { kind: "toggle"; shouldLock: boolean }
  | { kind: "toggleBiometrics"; enabled: boolean }
  | { kind: "toggleHiddenLock"; enabled: boolean };

function messageOf(e: unknown) {
  if (e instanceof LockApiError) return e.status === 403 ? "Wrong PIN" : e.message;
  return "Can't reach the server. Check your connection.";
}

export default function AppLockSettings() {
  const hasPin = useLockStore((s) => s.hasPin);
  const shouldLock = useLockStore((s) => s.shouldLock);
  const biometricsEnabled = useLockStore((s) => s.biometricsEnabled);
  const lockHiddenTab = useLockStore((s) => s.lockHiddenTab);
  const setBiometricsEnabled = useLockStore((s) => s.setBiometricsEnabled);
  const setLockHiddenTab = useLockStore((s) => s.setLockHiddenTab);
  const clearHiddenUnlock = useLockStore((s) => s.clearHiddenUnlock);

  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [flow, setFlow] = useState<Flow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    refreshLockStatus().catch(() => {});
    Promise.all([LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync()])
      .then(([hasHw, enrolled]) => setBiometricAvailable(hasHw && enrolled))
      .catch(() => setBiometricAvailable(false));
  }, []);

  function open(f: Flow) {
    setError(null);
    setFlow(f);
  }

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      setFlow(null);
      Alert.alert("App lock", done);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  function handlePin(pin: string) {
    if (!flow) return;
    if (flow.kind === "toggle") {
      run(
        () => setLockEnabled(pin, flow.shouldLock),
        flow.shouldLock ? "App lock turned on." : "App lock turned off.",
      );
      return;
    }
    if (flow.kind === "toggleBiometrics") {
      run(
        async () => {
          await verifyPin(pin);
          setBiometricsEnabled(flow.enabled);
        },
        flow.enabled ? "Biometric unlock turned on." : "Biometric unlock turned off.",
      );
      return;
    }
    if (flow.kind === "toggleHiddenLock") {
      run(
        async () => {
          await verifyPin(pin);
          setLockHiddenTab(flow.enabled);
          if (flow.enabled) clearHiddenUnlock();
        },
        flow.enabled ? "Hidden tab lock turned on." : "Hidden tab lock turned off.",
      );
      return;
    }
    if (flow.kind === "change" && flow.step === "current") {
      setFlow({ ...flow, step: "new", currentPin: pin });
      return;
    }
    if (flow.step === "new") {
      setError(null);
      setFlow({ ...flow, step: "confirm", newPin: pin } as Flow);
      return;
    }
    // confirm
    if (pin !== flow.newPin) {
      setFlow({ ...flow, step: "new", newPin: undefined } as Flow);
      setError("PINs didn't match. Try again.");
      return;
    }
    const currentPin = flow.kind === "change" ? flow.currentPin : undefined;
    run(() => savePin(pin, currentPin), hasPin ? "PIN changed." : "App lock is on.");
  }

  const isPinPromptFlow =
    flow?.kind === "toggle" ||
    flow?.kind === "toggleBiometrics" ||
    flow?.kind === "toggleHiddenLock";

  const title = !flow
    ? ""
    : isPinPromptFlow
      ? "Enter your PIN"
      : flow.step === "current"
        ? "Enter current PIN"
        : flow.step === "new"
          ? "Choose a new PIN"
          : "Confirm new PIN";

  return (
    <View
      className="mx-5 mt-6 bg-zinc-900 rounded-xl border border-zinc-800 p-4"
      style={{ gap: 14 }}
    >
      <Text className="text-zinc-100 font-semibold">App lock</Text>

      {!hasPin ? (
        <>
          <Text className="text-zinc-500 text-sm">
            Ask for a PIN every time the app opens. The PIN is checked by the server.
          </Text>
          <TouchableOpacity
            onPress={() => open({ kind: "set", step: "new" })}
            className="bg-indigo-600 py-2.5 rounded-lg items-center"
          >
            <Text className="text-white font-semibold text-sm">Set PIN</Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <View className="flex-row items-center justify-between">
            <Text className="text-zinc-300 text-sm">Lock when app opens</Text>
            <Switch
              value={shouldLock}
              onValueChange={(v) => open({ kind: "toggle", shouldLock: v })}
              trackColor={{ true: COLORS.brand, false: COLORS.border }}
            />
          </View>
          <View className="flex-row items-center justify-between">
            <Text className="text-zinc-300 text-sm">Lock Hidden files tab</Text>
            <Switch
              value={lockHiddenTab}
              onValueChange={(v) => {
                if (v) {
                  setLockHiddenTab(true);
                  clearHiddenUnlock();
                } else {
                  open({ kind: "toggleHiddenLock", enabled: false });
                }
              }}
              trackColor={{ true: COLORS.brand, false: COLORS.border }}
            />
          </View>
          {biometricAvailable && (
            <View className="flex-row items-center justify-between">
              <Text className="text-zinc-300 text-sm">Use fingerprint / Face ID</Text>
              <Switch
                value={biometricsEnabled}
                onValueChange={(v) => {
                  if (v) {
                    open({ kind: "toggleBiometrics", enabled: true });
                  } else {
                    setBiometricsEnabled(false);
                  }
                }}
                trackColor={{ true: COLORS.brand, false: COLORS.border }}
              />
            </View>
          )}
          <TouchableOpacity
            onPress={() => open({ kind: "change", step: "current" })}
            className="bg-zinc-800 py-2.5 rounded-lg items-center border border-zinc-700"
          >
            <Text className="text-zinc-300 text-sm">Change PIN</Text>
          </TouchableOpacity>
        </>
      )}

      <Modal visible={!!flow} animationType="slide" onRequestClose={() => setFlow(null)}>
        <View style={{ flex: 1, backgroundColor: COLORS.background }}>
          <PinPad
            title={title}
            subtitle={
              flow && !isPinPromptFlow && flow.step !== "current" ? "4 to 6 digits" : undefined
            }
            error={error}
            busy={busy}
            onSubmit={handlePin}
            onCancel={() => setFlow(null)}
          />
        </View>
      </Modal>
    </View>
  );
}
