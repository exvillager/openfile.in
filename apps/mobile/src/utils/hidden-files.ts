import { useCallback, useEffect, useState } from "react";
import { getItem, setItem } from "./storage";

/**
 * Per-link set of file ids the user marked as hidden. Stored only on this device.
 * Hidden files stay in the list (marked) but are skipped when stepping through the viewer.
 */
export function useHiddenFiles(linkId: string | undefined) {
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!linkId) return;
    let cancelled = false;
    getItem(`hidden:${linkId}`).then((ids: unknown) => {
      if (!cancelled && Array.isArray(ids)) setHidden(new Set(ids as string[]));
    });
    return () => {
      cancelled = true;
    };
  }, [linkId]);

  const toggle = useCallback(
    (fileId: string) => {
      setHidden((prev) => {
        const next = new Set(prev);
        if (next.has(fileId)) next.delete(fileId);
        else next.add(fileId);
        if (linkId) setItem(`hidden:${linkId}`, [...next]).catch(() => {});
        return next;
      });
    },
    [linkId],
  );

  return { hidden, toggle };
}
