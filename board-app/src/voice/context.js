import { createContext, useContext, useSyncExternalStore } from 'react';

// Voice, for the controls that sit deep in the tree (a note card's or a field's mic).
export const VoiceContext = createContext(null);
export const useVoiceControl = () => useContext(VoiceContext);

// The fast-moving part (mic level, speaking, words on their way) lives outside React state, so five
// updates a second redraw the meter and nothing else.
export function createMeter() {
  let state = { level: 0, speaking: false, busy: false, line: '' };
  const subs = new Set();
  return {
    get: () => state,
    set(patch) {
      const next = { ...state, ...patch };
      if (Object.keys(patch).every((k) => patch[k] === state[k])) return;
      state = next;
      for (const f of subs) f();
    },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}
const none = { subscribe: () => () => {}, get: () => null };
export function useMeter(voice) {
  const m = voice?.meter ?? none;
  return useSyncExternalStore(m.subscribe, m.get);
}
