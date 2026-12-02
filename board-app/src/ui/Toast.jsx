import { useEffect } from 'react';
import { Button } from '@ui-sdk/react/button';
import { IconButton } from './IconButton.jsx';

// A short message at the foot of the page, with one action. A deleted note comes back exactly as it
// was (its words, number, region and kind) with Undo (reference m1).
export function Toast({ toast, store, set }) {
  useEffect(() => {
    const t = setTimeout(() => set((v) => (v.toast === toast ? { ...v, toast: null } : v)), 9000);
    return () => clearTimeout(t);
  }, [toast]);
  const undo = () => {
    const { id, ...rest } = toast.undo;
    store.putNote(id, rest);
    set((v) => ({ ...v, toast: null, flash: id }));
  };
  return (
    <div className="btoast" role="status" data-testid="toast">
      <span>{toast.text}</span>
      {toast.undo && <Button onClick={undo} data-testid="undo">Undo</Button>}
      <IconButton icon="close" label="Dismiss" onClick={() => set((v) => ({ ...v, toast: null }))} />
    </div>
  );
}
