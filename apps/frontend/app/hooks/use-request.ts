import { useCallback, useEffect, useRef, useState } from "react";

const toError = (err: unknown) => (err instanceof Error ? err : new Error(String(err)));

// Runs `fn` on mount and whenever `deps` change (when `enabled`).
// Keeps the previous data while refetching, so pages don't flash back to a
// spinner on page/filter/search changes. Responses from superseded calls are ignored.
export function useQuery<T = any>(fn: () => Promise<T>, deps: unknown[], enabled = true) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<Error | null>(null);
  const [isFetching, setIsFetching] = useState(enabled);
  const fnRef = useRef(fn);
  const callId = useRef(0);

  useEffect(() => {
    fnRef.current = fn;
  });

  const refetch = useCallback(async () => {
    const id = ++callId.current;
    setIsFetching(true);
    try {
      const result = await fnRef.current();
      if (id === callId.current) {
        setData(result);
        setError(null);
      }
    } catch (err) {
      if (id === callId.current) setError(toError(err));
    } finally {
      if (id === callId.current) setIsFetching(false);
    }
  }, []);

  useEffect(() => {
    if (enabled) {
      refetch();
    } else {
      callId.current++;
      setIsFetching(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, refetch, ...deps]);

  return {
    data,
    error,
    isError: error !== null,
    isLoading: isFetching && data === undefined,
    isFetching,
    refetch,
  };
}

// Wraps an async action with pending/error state. `mutateAsync` rethrows so callers
// can try/catch. Pending is a counter so parallel calls (e.g. multi-file upload) work.
export function useMutation<A, R>(fn: (args: A) => Promise<R>) {
  const [pendingCount, setPendingCount] = useState(0);
  const [error, setError] = useState<Error | null>(null);
  const fnRef = useRef(fn);

  useEffect(() => {
    fnRef.current = fn;
  });

  const mutateAsync = useCallback(async (args: A) => {
    setPendingCount((c) => c + 1);
    setError(null);
    try {
      return await fnRef.current(args);
    } catch (err) {
      setError(toError(err));
      throw err;
    } finally {
      setPendingCount((c) => c - 1);
    }
  }, []);

  return { mutateAsync, isPending: pendingCount > 0, isError: error !== null, error };
}
