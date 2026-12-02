import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { createStore } from './store.js';

export function useFeedbackStore(gate, readOnly) {
  const [store, setStore] = useState(null);
  useEffect(() => {
    if (!gate) return undefined;
    const s = createStore(gate, { readOnly });
    setStore(s);
    return () => s.close();
  }, [gate, readOnly]);
  const subscribe = useCallback((fn) => (store ? store.subscribe(fn) : () => {}), [store]);
  const state = useSyncExternalStore(subscribe, () => store?.get() ?? null);
  return [store, state];
}
