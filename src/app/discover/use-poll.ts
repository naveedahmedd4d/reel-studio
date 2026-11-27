"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Fetch a JSON endpoint now and then. `fastWhen` picks a quicker pace while something is happening. */
export function usePoll<T>(url: string, fastWhen: (d: T) => boolean = () => false) {
  const [data, setData] = useState<T | null>(null);
  const fast = useRef(fastWhen);
  fast.current = fastWhen;
  const load = useCallback(async () => {
    const res = await fetch(url, { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return null;
    const d = (await res.json()) as T;
    setData(d);
    return d;
  }, [url]);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const d = await load();
      if (!stop) timer = setTimeout(tick, d && fast.current(d) ? 1500 : 8000);
    };
    tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [load]);
  return { data, reload: load };
}
