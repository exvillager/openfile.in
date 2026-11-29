import { useEffect, useState } from "react";
import FileVault, { type ProgressEvent } from "@/modules/file-vault";
import { formatBytes } from "./file-utils";

/**
 * Live download/decrypt progress for one file, from the native vault's onProgress events.
 * Returns null when inactive or before the first event.
 */
export function useDecryptProgress(fileId: string | undefined, active: boolean) {
  const [progress, setProgress] = useState<ProgressEvent | null>(null);

  useEffect(() => {
    if (!fileId || !active) return;
    const sub = FileVault.addListener("onProgress", (e) => {
      if (e.fileId === fileId) setProgress(e);
    });
    return () => sub.remove();
  }, [fileId, active]);

  return active && progress?.fileId === fileId ? progress : null;
}

/** "42%" when the total size is known, otherwise the amount downloaded so far. */
export function formatProgress(p: ProgressEvent | null): string | null {
  if (!p) return null;
  if (p.total > 0) return `${Math.min(100, Math.floor((p.bytes / p.total) * 100))}%`;
  return formatBytes(p.bytes);
}
