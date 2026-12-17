import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createStore } from './store.js';

export function useFeedbackStore(gate, readOnly, io, { onGate, onVariations } = {}) {
  const [store, setStore] = useState(null);
  const cbRef = useRef({ onGate, onVariations });
  cbRef.current = { onGate, onVariations };
  useEffect(() => {
    if (!gate) return undefined;
    const s = createStore(gate, {
      readOnly,
      ...(io ? { io } : {}),
      onGate: (d) => cbRef.current.onGate?.(d),
      onVariations: (v) => cbRef.current.onVariations?.(v),
    });
    setStore(s);
    return () => s.close();
  }, [gate, readOnly, io]);
  const subscribe = useCallback((fn) => (store ? store.subscribe(fn) : () => {}), [store]);
  const state = useSyncExternalStore(subscribe, () => store?.get() ?? null);
  return [store, state];
}
