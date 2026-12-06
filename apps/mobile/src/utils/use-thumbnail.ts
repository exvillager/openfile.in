import { useEffect, useState } from "react";
import FileVault from "@/modules/file-vault";
import { onVaultChange } from "./crypto";
import type { FileKind } from "./file-utils";

/**
 * data: URI thumbnail for a saved image/video, or null. Only saved files get one (nothing is
 * downloaded for it); it appears as soon as the file is saved and goes away when it's cleared.
 */
export function useThumbnail(fileId: string, kind: FileKind): string | null {
  const [uri, setUri] = useState<string | null>(null);

  useEffect(() => {
    if (kind === "other") return;
    let alive = true;
    const load = () =>
      FileVault.getThumbnail(fileId, kind)
        .then((u) => alive && setUri(u))
        .catch(() => alive && setUri(null));
    load();
    const off = onVaultChange((id) => {
      if (id === fileId || id === "*") load();
    });
    return () => {
      alive = false;
      off();
    };
  }, [fileId, kind]);

  return uri;
}
