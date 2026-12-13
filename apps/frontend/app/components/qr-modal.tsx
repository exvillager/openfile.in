import { useMemo } from "react";
import QRCode from "qrcode";
import { Copy, X } from "lucide-react";
import { toast } from "sonner";
import { NBCard, nbButtonClass } from "./ui/neobrutal";

interface Props {
  open: boolean;
  url: string | null;
  title: string;
  onClose: () => void;
}

export function QrModal({ open, url, title, onClose }: Props) {
  const qr = useMemo(() => {
    if (!open || !url) return null;
    try {
      const code = QRCode.create(url, { errorCorrectionLevel: "M" });
      const size = code.modules.size;
      const cells: { x: number; y: number }[] = [];
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (code.modules.get(y, x)) cells.push({ x, y });
        }
      }
      return { size, cells };
    } catch {
      return null;
    }
  }, [open, url]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <NBCard
        color="white"
        shadow="md"
        className="w-full max-w-xs p-5 flex flex-col items-center gap-4"
        onClick={(e: React.MouseEvent) => e.stopPropagation()}
      >
        <div className="w-full flex items-center justify-between">
          <h3 className="text-sm font-bold text-black truncate">{title}</h3>
          <button
            onClick={onClose}
            className="p-1 rounded-md border border-[#111111]/80 hover:bg-[#FFF8E7]"
            aria-label="Close"
          >
            <X size={14} />
          </button>
        </div>

        {qr ? (
          <div className="p-3 bg-white border border-[#111111] rounded-xl">
            <svg
              viewBox={`0 0 ${qr.size} ${qr.size}`}
              className="w-48 h-48 block"
              shapeRendering="crispEdges"
            >
              <rect width={qr.size} height={qr.size} fill="#ffffff" />
              {qr.cells.map((c) => (
                <rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width={1} height={1} fill="#000000" />
              ))}
            </svg>
          </div>
        ) : (
          <p className="text-xs font-bold text-black/60 text-center py-6">
            Encryption key for this link was not found in this browser.
          </p>
        )}

        {url && (
          <button
            onClick={() => {
              navigator.clipboard.writeText(url);
              toast.success("Copied to clipboard");
            }}
            className={nbButtonClass({ color: "yellow", size: "sm", className: "w-full gap-2" })}
          >
            <Copy size={13} />
            Copy Upload Link
          </button>
        )}
      </NBCard>
    </div>
  );
}
