import { useEffect, useRef, useState } from 'react';

// Remembers a screen's filters / page / selection so that Back shows it exactly as it was left.
const store = new Map<string, unknown>();
let returning = false;

export const markNavigation = (isBack: boolean) => { returning = isBack; };
export const clearScreenMemory = () => { store.clear(); returning = false; };

/** Returns what `snapshot` held when the screen was left, but only when it is reached again with Back. */
export function useScreenMemory<T>(key: string): { saved: Partial<T>; remember: (snapshot: T) => void } {
  const [saved] = useState<Partial<T>>(() => ((returning && store.get(key)) || {}) as Partial<T>);
  const latest = useRef<T | null>(null);
  useEffect(() => () => { if (latest.current) store.set(key, latest.current); }, [key]);
  return { saved, remember: (snapshot: T) => { latest.current = snapshot; } };
}

/** Like an effect on `deps`, but silent on the first render (so a restored page number is kept). */
export function useOnChange(deps: unknown[], effect: () => void) {
  const key = JSON.stringify(deps);
  const previous = useRef(key);
  useEffect(() => {
    if (previous.current === key) return;
    previous.current = key;
    effect();
  }, [key]);
}
