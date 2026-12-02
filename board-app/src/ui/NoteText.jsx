import { useEffect, useRef, useState } from 'react';
import { Textarea } from '@ui-sdk/react/textarea';

// A note's words. Typing goes to the store as it happens (so a save can't miss it), and the field
// tells the store it has focus, so another window's copy never overwrites it mid-sentence (spec 4.9).
export function NoteText({ id, text, store, readOnly, placeholder, label, onCommit }) {
  const [value, setValue] = useState(text ?? '');
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setValue(text ?? ''); }, [text]);
  return (
    <Textarea
      aria-label={label}
      autoResize
      rows={1}
      value={value}
      readOnly={readOnly}
      placeholder={placeholder}
      onFocus={() => { focused.current = true; store.focus(id); }}
      onBlur={() => { focused.current = false; store.blur(id); onCommit?.(value); }}
      onChange={(e) => { setValue(e.target.value); onCommit ? null : store.putNote(id, { text: e.target.value }); }}
    />
  );
}
