import { useState, useEffect, useRef } from "react";

export function usePolling<T>(
  fetcher: () => Promise<T>,
  interval = 1000,
  initialValue: T | null = null
) {
  const [data,    setData]    = useState<T | null>(initialValue);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetch = async () => {
    try {
      const result = await fetcher();
      setData(result);
      setError(null);
    } catch (e: any) {
      setError(e.message || "Connection error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetch();
    timerRef.current = setInterval(fetch, interval);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [interval]);

  return { data, loading, error };
}