import { useEffect, useRef, useState } from 'react';
import { errorMessage, recheckAccess } from './studioApi';
import { SignInLink } from './useStudioLoads';

// Key the rendered value as well as aborting superseded requests. A previous
// week's content must never appear under a new selection, even for one render.
export function useDetail<T>(key: string | null, read: (signal: AbortSignal) => Promise<T>) {
  const load = useRef(read);
  load.current = read;
  const [attempt, setAttempt] = useState<{ key: string | null; n: number }>({ key: null, n: 0 });
  const [result, setResult] = useState<{ key: string; value?: T; error?: string } | null>(null);
  useEffect(() => {
    setResult(null);
    if (!key) return;
    const controller = new AbortController();
    const { signal } = controller;
    const request = load.current;
    (async () => {
      try {
        if (attempt.key === key && attempt.n) await recheckAccess();
        signal.throwIfAborted();
        const value = await request(signal);
        if (!signal.aborted) setResult({ key, value });
      } catch (e) {
        if (!signal.aborted) setResult({ key, error: errorMessage(e) });
      }
    })();
    return () => controller.abort();
  }, [key, attempt]);
  const active = key && result?.key === key ? result : null;
  return {
    data: active?.value,
    error: active?.error,
    loading: !!key && !active,
    retry: () => {
      setResult(null);
      setAttempt((prev) => ({ key, n: prev.n + 1 }));
    },
  };
}

export function DetailNotice({
  label,
  request,
}: {
  label: string;
  request: { loading: boolean; error?: string; retry: () => void };
}) {
  if (request.loading)
    return (
      <p className="studio-recovery" role="status">
        Loading {label}…
      </p>
    );
  if (!request.error) return null;
  return (
    <div className="studio-recovery problem" role="alert">
      <p>{request.error}</p>
      <div className="recovery-actions">
        <SignInLink />
        <button type="button" onClick={request.retry}>
          Retry {label}
        </button>
      </div>
    </div>
  );
}
