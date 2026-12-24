import { useEffect, useRef, useState } from 'react';

/**
 * Loads something for the admin page and keeps showing the last result while it
 * reloads. `load` must be stable, and is told to skip the cache after a Refresh.
 */
export function useSource<T>(load: (fresh: boolean) => Promise<T>, refreshKey: number) {
  const [result, setResult] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const lastRefresh = useRef(refreshKey);

  useEffect(() => {
    let current = true;
    const fresh = refreshKey !== lastRefresh.current;
    lastRefresh.current = refreshKey;
    setLoading(true);
    load(fresh).then((value) => {
      if (!current) return;
      setResult(value);
      setLoading(false);
    });
    return () => {
      current = false;
    };
  }, [load, refreshKey]);

  return { result, loading };
}
