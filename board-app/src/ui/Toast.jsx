import { useEffect, useLayoutEffect, useRef } from 'react';
import { bindPersistentLayer } from '@ui-sdk/core';
import { Button } from '@ui-sdk/react/button';
import { IconButton } from './IconButton.jsx';
import { usePhone } from './Pop.jsx';

// A short message at the foot of the page, with one action.
// - A deleted note comes back exactly as it was (its words, number, region and kind) with Undo (m1).
// - A calibration pick moves on to the next pair; Undo takes the pick back and returns to it (F1, m13).
export function Toast({ toast, store, set }) {
  useEffect(() => {
    const t = setTimeout(() => set((v) => (v.toast === toast ? { ...v, toast: null } : v)), toast.wait ? 30000 : toast.unpick ? 6000 : toast.news ? 14000 : 9000);
    return () => clearTimeout(t);
  }, [toast]);
  // On a phone the notes are a drawer over the page: what is said goes on top of that too.
  const el = useRef(null), phone = usePhone();
  useLayoutEffect(() => { if (phone) try { el.current.hidePopover(); el.current.showPopover(); } catch { /* an older browser */ } }, [toast, phone]);
  useEffect(() => bindPersistentLayer(el.current), []); // its buttons work while a drawer is open, and leave it open
  const press = (a) => { set((v) => ({ ...v, toast: null })); a.run(); };
  const act = () => {
    if (toast.action) {
      set((v) => ({ ...v, toast: null }));
      toast.action.run();
    } else if (toast.undo) {
      const { id, ...rest } = toast.undo;
      store.putNote(id, rest);
      set((v) => ({ ...v, toast: null, flash: id }));
    } else if (toast.unpick) {
      const { pair, was } = toast.unpick;
      if (was) store.putPick(pair, was); else store.removePick(pair);
      set((v) => ({ ...v, toast: null, card: { t: 'pair', pair } }));
    } else if (toast.restoreNotes) {
      store.batchNotes(toast.restoreNotes);
      set((v) => ({ ...v, toast: null }));
    }
  };
  const label = toast.action ? toast.action.label : toast.undo || toast.unpick || toast.restoreNotes ? 'Undo' : null;
  return (
    <div ref={el} popover={phone ? 'manual' : undefined} className="btoast" role="status" data-testid="toast" data-long={toast.actions ? '' : undefined}>
      <span>{toast.text}</span>
      {toast.actions?.map((a) => <Button key={a.label} onClick={() => press(a)} data-testid="toast-act">{a.label}</Button>)}
      {label && <Button onClick={act} data-testid="undo">{label}</Button>}
      <IconButton icon="close" label="Dismiss" onClick={() => set((v) => ({ ...v, toast: null }))} />
    </div>
  );
}
