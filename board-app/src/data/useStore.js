import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { createStore } from './store.js';

export function useFeedbackStore(gate, readOnly, io) {
  const [store, setStore] = useState(null);
  useEffect(() => {
    if (!gate) return undefined;
    const s = createStore(gate, { readOnly, ...(io ? { io } : {}) });
    setStore(s);
    return () => s.close();
  }, [gate, readOnly, io]);
  const subscribe = useCallback((fn) => (store ? store.subscribe(fn) : () => {}), [store]);
  const state = useSyncExternalStore(subscribe, () => store?.get() ?? null);
  return [store, state];
}
