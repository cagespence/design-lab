import { useEffect, useRef, useState } from 'react';
import { Textarea } from '@ui-sdk/react/textarea';
import { IconButton } from './IconButton.jsx';

// A note's words. Typing goes to the store as it happens (so a save can't miss it), and the field
// tells the store it has focus, so another window's copy never overwrites it mid-sentence (spec 4.9).
// `patch` adds fields to every write (an answer's question). `onEmpty` runs when the field is left
// empty, so nothing empty is left behind (m15). Enter saves and lets go; Shift+Enter is a new line.
export function NoteText({ id, text, store, readOnly, placeholder, label, patch, onEmpty, className, onFocus, onBlur }) {
  const [value, setValue] = useState(text ?? '');
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setValue(text ?? ''); }, [text]);
  return (
    <Textarea
      aria-label={label}
      autoResize
      rows={1}
      className={className}
      value={value}
      readOnly={readOnly}
      placeholder={placeholder}
      data-nid={id}
      onFocus={() => { focused.current = true; store.focus(id); onFocus?.(); }}
      onBlur={() => {
        focused.current = false; store.blur(id);
        if (!value.trim() && onEmpty) onEmpty();
        onBlur?.(value);
      }}
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur(); } }}
      onChange={(e) => { setValue(e.target.value); store.putNote(id, { ...patch, text: e.target.value }); }}
    />
  );
}

// A field for a new note (on a direction, a scenario, the card in view). The note is made on the
// first keystroke and listed when the field lets go; left empty, it goes (reference m4, m5).
// Compact, with its save beside it (parked level 5): one line that grows, and a send button that
// lights once there are words. Enter does the same.
export function NewNoteField({ about, store, placeholder, label, newId, onDone, testid }) {
  const [value, setValue] = useState('');
  const id = useRef(null);
  const done = () => {
    const n = id.current;
    id.current = null;
    if (!n) return;
    store.blur(n);
    if (!value.trim()) store.removeNote(n); else onDone?.(n);
    setValue('');
  };
  const ta = useRef(null);
  return (
    <div className="nf">
    <Textarea
      ref={ta}
      aria-label={label}
      autoResize
      rows={1}
      value={value}
      placeholder={placeholder}
      data-testid={testid}
      onBlur={done}
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur(); } }}
      onChange={(e) => {
        const v = e.target.value;
        setValue(v);
        if (!id.current) { id.current = newId(); store.focus(id.current); }
        store.putNote(id.current, { about, text: v });
      }}
    />
    <IconButton icon="send" label="Save note" className="ib nf-save" disabled={!value.trim()}
      onPointerDown={(e) => e.preventDefault()} onClick={() => ta.current?.blur()} />
    </div>
  );
}
