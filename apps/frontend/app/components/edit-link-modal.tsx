import { useEffect, useState } from "react";
import type { LinkItem } from "types/types";
import { X } from "lucide-react";
import { toast } from "sonner";
import { useUpdateLink } from "~/service/api";
import { NBCard, nbButtonClass, nbInputClass } from "./ui/neobrutal";

interface Props {
  open: boolean;
  link: LinkItem | null;
  onClose: () => void;
  onSaved: () => void;
}

const EXPIRY_PRESETS = [
  { label: "Keep current", days: 0 },
  { label: "+1d", days: 1 },
  { label: "+3d", days: 3 },
  { label: "+7d", days: 7 },
  { label: "+15d", days: 15 },
];

export function EditLinkModal({ open, link, onClose, onSaved }: Props) {
  const [name, setName] = useState("");
  const [maxUploads, setMaxUploads] = useState("1");
  const [extendDays, setExtendDays] = useState(0);
  const { mutateAsync: updateLink, isPending } = useUpdateLink();

  useEffect(() => {
    if (open && link) {
      setName(link.name ?? "");
      setMaxUploads(String(link.maxUploads));
      setExtendDays(0);
    }
  }, [open, link]);

  if (!open || !link) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedMax = parseInt(maxUploads.trim(), 10);
    if (!Number.isFinite(parsedMax) || parsedMax < Math.max(1, link.uploadCount)) {
      toast.error(`Max uploads must be at least ${Math.max(1, link.uploadCount)}.`);
      return;
    }

    const payload: { linkId: string; name?: string; maxUploads?: number; expiresAt?: string } = {
      linkId: link.id,
      name: name.trim(),
      maxUploads: parsedMax,
    };

    if (extendDays > 0) {
      const baseMs = Math.max(Date.now(), new Date(link.expiresAt).getTime());
      payload.expiresAt = new Date(baseMs + extendDays * 24 * 60 * 60 * 1000).toISOString();
    }

    try {
      await updateLink(payload);
      toast.success("Link updated");
      onSaved();
      onClose();
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.message || "Failed to update link.";
      toast.error(msg);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <NBCard
        color="white"
        shadow="md"
        className="w-full max-w-sm p-5"
        onClick={(e: React.MouseEvent) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-black">Edit Link</h3>
          <button
            onClick={onClose}
            className="p-1 rounded-md border border-[#111111]/80 hover:bg-[#FFF8E7]"
            aria-label="Close"
          >
            <X size={14} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div>
            <label className="block text-xs font-semibold text-black/65 mb-1">Link Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Optional name"
              className={nbInputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-black/65 mb-1">
              Max Uploads (currently {link.uploadCount} used)
            </label>
            <input
              type="number"
              min={Math.max(1, link.uploadCount)}
              value={maxUploads}
              onChange={(e) => setMaxUploads(e.target.value)}
              className={nbInputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-black/65 mb-1.5">
              Extend Expiry
            </label>
            <div className="flex flex-wrap gap-1.5">
              {EXPIRY_PRESETS.map((p) => (
                <button
                  key={p.days}
                  type="button"
                  onClick={() => setExtendDays(p.days)}
                  className={nbButtonClass({
                    color: extendDays === p.days ? "yellow" : "white",
                    size: "sm",
                  })}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className={nbButtonClass({ color: "white", size: "sm" })}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isPending}
              className={nbButtonClass({ color: "yellow", size: "sm" })}
            >
              {isPending ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      </NBCard>
    </div>
  );
}
