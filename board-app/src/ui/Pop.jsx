import { createContext, useContext, useSyncExternalStore } from 'react';
import { Drawer, DrawerBackdrop, DrawerContent, DrawerHandle, DrawerTitle, DrawerTrigger } from '@ui-sdk/react/drawer';
import * as P from '@ui-sdk/react/popover';
import { PHONE, isPhone } from '../model/phone.js';

// A menu or panel: beside its button on a computer; on a phone, a drawer from the bottom, as shadcn
// does it: a handle, a dimmed page behind, dragged down or pressed outside to close.
const query = typeof matchMedia === 'function' ? matchMedia(`(max-width: ${PHONE - 1}px)`) : null;
const listen = (f) => { query?.addEventListener('change', f); return () => query?.removeEventListener('change', f); };
export const usePhone = () => useSyncExternalStore(listen, isPhone);
// It follows the finger in code, as shadcn's does. The library's other way, the browser's own scroll snapping, now and
// then left a drawer open after a full swipe down.
const BY_FINGER = { driver: 'pointer' };
const InDrawer = createContext(false);

export function Popover({ children, ...rest }) {
  const phone = usePhone();
  const Root = phone ? Drawer : P.Popover;
  return <InDrawer.Provider value={phone}><Root {...rest} {...(phone ? BY_FINGER : null)}>{children}</Root></InDrawer.Provider>;
}
export function PopoverTrigger(props) {
  return useContext(InDrawer) ? <DrawerTrigger {...props} /> : <P.PopoverTrigger {...props} />;
}
export function PopoverTitle(props) {
  return useContext(InDrawer) ? <DrawerTitle {...props} /> : <P.PopoverTitle {...props} />;
}
export function PopoverContent({ className, children, align, sideOffset, ...rest }) {
  if (!useContext(InDrawer)) return <P.PopoverContent className={className} align={align} sideOffset={sideOffset} {...rest}>{children}</P.PopoverContent>;
  return <Sheet {...rest}><div className={`dw-b ${className ?? ''}`}>{children}</div></Sheet>;
}

function Sheet({ children, className = '', ...rest }) {
  return (
    <>
      <DrawerBackdrop className="dw-back" container={document.body} />
      <DrawerContent className={`dw ${className}`} container={document.body} {...rest}>
        <DrawerHandle className="dw-h" aria-label="Resize" />
        {children}
      </DrawerContent>
    </>
  );
}

// The notes: beside the work, or on a phone a drawer that opens part way and drags up to full height.
export function SidePanel({ open, onClose, className = '', children, ...rest }) {
  if (!usePhone()) return open ? <aside className={`side ${className}`} {...rest}>{children}</aside> : null;
  return (
    <Drawer {...BY_FINGER} open={open} onOpenChange={(o) => { if (!o) onClose(); }} snapPoints={[0.6, 'content']} container={document.body}>
      <Sheet className="dw-panel" {...rest}>{children}</Sheet>
    </Drawer>
  );
}
