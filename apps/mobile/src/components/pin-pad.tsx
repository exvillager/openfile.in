import { useState } from "react";
import { ActivityIndicator, Text, TouchableOpacity, View } from "react-native";
import { AntDesign, Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { COLORS } from "@/src/constant";

const MIN = 4;
const MAX = 6;

interface Props {
  title: string;
  subtitle?: string;
  error?: string | null;
  busy?: boolean;
  /** Called with a 4-6 digit PIN when the user taps the check key (or enters 6 digits). */
  onSubmit: (pin: string) => void | Promise<void>;
  onCancel?: () => void;
  onBiometric?: () => void;
}

/** Numeric PIN pad (4-6 digits). Clears itself after each submit. */
export default function PinPad({
  title,
  subtitle,
  error,
  busy,
  onSubmit,
  onCancel,
  onBiometric,
}: Props) {
  const [pin, setPin] = useState("");

  function submit(value: string) {
    if (value.length < MIN || busy) return;
    setPin("");
    onSubmit(value);
  }

  function press(d: string) {
    if (busy || pin.length >= MAX) return;
    Haptics.selectionAsync().catch(() => {});
    const next = pin + d;
    setPin(next);
    if (next.length === MAX) submit(next);
  }

  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "back", "0", "ok"];

  return (
    <View className="flex-1 items-center justify-center px-8" style={{ gap: 28 }}>
      <View className="items-center" style={{ gap: 6 }}>
        <AntDesign name="lock" size={28} color={COLORS.brand} />
        <Text className="text-zinc-100 text-xl font-semibold">{title}</Text>
        {subtitle ? <Text className="text-zinc-500 text-sm text-center">{subtitle}</Text> : null}
      </View>

      <View className="flex-row" style={{ gap: 14, height: 16 }}>
        {Array.from({ length: Math.max(MIN, pin.length) }).map((_, i) => (
          <View
            key={i}
            style={{
              width: 14,
              height: 14,
              borderRadius: 7,
              backgroundColor: i < pin.length ? COLORS.brand : "transparent",
              borderWidth: 1.5,
              borderColor: i < pin.length ? COLORS.brand : COLORS.placeholder,
            }}
          />
        ))}
      </View>

      <View style={{ height: 20 }}>
        {busy ? (
          <ActivityIndicator color={COLORS.brand} />
        ) : error ? (
          <Text className="text-red-400 text-sm text-center">{error}</Text>
        ) : null}
      </View>

      <View className="flex-row flex-wrap justify-center" style={{ width: 264, gap: 12 }}>
        {keys.map((k) => {
          const isOk = k === "ok";
          const isBack = k === "back";
          const disabled = busy || (isOk && pin.length < MIN) || (isBack && !pin.length);
          return (
            <TouchableOpacity
              key={k}
              disabled={disabled}
              onPress={() => (isOk ? submit(pin) : isBack ? setPin(pin.slice(0, -1)) : press(k))}
              onLongPress={isBack ? () => setPin("") : undefined}
              className={`items-center justify-center rounded-full ${
                isOk ? "bg-indigo-600" : isBack ? "" : "bg-zinc-900 border border-zinc-800"
              }`}
              style={{ width: 80, height: 64, opacity: disabled && isOk ? 0.4 : 1 }}
            >
              {isOk ? (
                <AntDesign name="check" size={22} color="#fff" />
              ) : isBack ? (
                <AntDesign name="arrow-left" size={22} color={COLORS.iconSubtle} />
              ) : (
                <Text className="text-zinc-100 text-2xl">{k}</Text>
              )}
            </TouchableOpacity>
          );
        })}
      </View>

      <View className="items-center" style={{ gap: 12 }}>
        {onBiometric && (
          <TouchableOpacity
            onPress={onBiometric}
            disabled={busy}
            className="flex-row items-center px-4 py-2 rounded-full bg-zinc-900 border border-zinc-800"
            style={{ gap: 8 }}
          >
            <Ionicons name="finger-print" size={18} color={COLORS.brand} />
            <Text className="text-zinc-300 text-sm">Use biometrics</Text>
          </TouchableOpacity>
        )}
        {onCancel ? (
          <TouchableOpacity onPress={onCancel} hitSlop={8}>
            <Text className="text-zinc-400 text-sm">Cancel</Text>
          </TouchableOpacity>
        ) : (
          <View style={{ height: 20 }} />
        )}
      </View>
    </View>
  );
}
