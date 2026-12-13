import { useMemo, useState } from "react";
import { Modal, Pressable, Text, TouchableOpacity, View } from "react-native";
import { AntDesign } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import QRCode from "qrcode";

interface Props {
  visible: boolean;
  url: string | null;
  title: string;
  onClose: () => void;
}

const QR_PX = 216;

export default function QrModal({ visible, url, title, onClose }: Props) {
  const [copied, setCopied] = useState(false);

  const matrix = useMemo(() => {
    if (!url) return null;
    try {
      const qr = QRCode.create(url, { errorCorrectionLevel: "M" });
      const size = qr.modules.size;
      const rows: boolean[][] = [];
      for (let r = 0; r < size; r++) {
        const row: boolean[] = [];
        for (let c = 0; c < size; c++) {
          row.push(Boolean(qr.modules.get(r, c)));
        }
        rows.push(row);
      }
      return { size, rows };
    } catch {
      return null;
    }
  }, [url]);

  async function handleCopy() {
    if (!url) return;
    await Clipboard.setStringAsync(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  const cellSize = matrix ? Math.floor(QR_PX / matrix.size) : 0;
  const gridPx = matrix ? cellSize * matrix.size : QR_PX;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        onPress={onClose}
        style={{
          flex: 1,
          backgroundColor: "rgba(0,0,0,0.7)",
          justifyContent: "center",
          alignItems: "center",
          padding: 24,
        }}
      >
        <Pressable className="w-full max-w-xs bg-zinc-900 border border-zinc-800 rounded-2xl p-5 items-center">
          <View className="w-full flex-row items-center justify-between mb-4">
            <Text className="text-zinc-100 font-semibold text-base flex-1 mr-2" numberOfLines={1}>
              {title}
            </Text>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <AntDesign name="close" size={18} color="#a1a1aa" />
            </TouchableOpacity>
          </View>

          {matrix ? (
            <View className="bg-white p-3.5 rounded-xl mb-4">
              <View style={{ width: gridPx, height: gridPx }}>
                {matrix.rows.map((row, r) => (
                  <View key={r} style={{ flexDirection: "row", height: cellSize }}>
                    {row.map((dark, c) => (
                      <View
                        key={c}
                        style={{
                          width: cellSize,
                          height: cellSize,
                          backgroundColor: dark ? "#000000" : "#ffffff",
                        }}
                      />
                    ))}
                  </View>
                ))}
              </View>
            </View>
          ) : (
            <Text className="text-zinc-400 text-sm text-center my-6">
              Encryption key for this link was not found on this device.
            </Text>
          )}

          {url && (
            <TouchableOpacity
              onPress={handleCopy}
              className="w-full flex-row items-center justify-center bg-indigo-600 py-2.5 rounded-xl"
              style={{ gap: 8 }}
            >
              <AntDesign name={copied ? "check" : "copy"} size={15} color="#fff" />
              <Text className="text-white font-semibold text-sm">
                {copied ? "Copied!" : "Copy upload link"}
              </Text>
            </TouchableOpacity>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
