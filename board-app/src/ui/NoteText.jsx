import { useEffect, useRef, useState } from 'react';
import { Textarea } from '@ui-sdk/react/textarea';
import { dictation } from '../voice/dictation.js';
import { join } from '../voice/timeline.js';
import { IconButton } from './IconButton.jsx';
import { MicButton } from './VoiceBar.jsx';

// A note's words. Typing goes to the store as it happens (so a save can't miss it), and the field
// tells the store it has focus, so another window's copy never overwrites it mid-sentence (spec 4.9).
// `patch` adds fields to every write (an answer's question). `onEmpty` runs when the field is left
// empty, so nothing empty is left behind (m15). Enter saves and lets go; Shift+Enter is a new line.
// While Talk is on, speech goes into the field with the caret; `mic` adds a button that starts it.
export function NoteText({ id, text, store, readOnly, placeholder, label, patch, onEmpty, className, onFocus, onBlur, mic }) {
  const [value, setValue] = useState(text ?? '');
  const focused = useRef(false);
  const [caret, setCaret] = useState(false);
  const field = useRef(null);
  const ref = useRef(null);
  const live = useRef(value);
  live.current = value;
  useEffect(() => { if (!focused.current) setValue(text ?? ''); }, [text]);

  useEffect(() => () => dictation.blur(field.current), []);

  const say = (about) => (words, session) => {
    const n = store.get().doc.notes.find((x) => x.id === id);
    const cur = focused.current ? live.current : n?.text ?? '';
    const next = join(cur, words);
    if (focused.current) { live.current = next; setValue(next); }
    const spoken = n?.voice && !n.voice.edited;
    store.putNote(id, { ...(n ? {} : { about }), ...patch, text: next, voice: { ...n?.voice, session, targetKey: 'field', edited: !!cur.trim() && !spoken } });
    return id;
  };
  const input = (
    <Textarea
      ref={ref}
      aria-label={label}
      autoResize
      rows={1}
      className={className}
      value={value}
      readOnly={readOnly}
      placeholder={placeholder}
      data-nid={id}
      onFocus={() => {
        focused.current = true; setCaret(true); store.focus(id);
        const about = store.get().doc.notes.find((x) => x.id === id)?.about ?? {};
        if (!readOnly) field.current = dictation.focus({ label, say: say(about) });
        onFocus?.();
      }}
      onBlur={() => {
        focused.current = false; setCaret(false); store.blur(id); dictation.blur(field.current);
        if (!live.current.trim() && onEmpty) onEmpty();
        onBlur?.(live.current);
      }}
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur(); } }}
      onChange={(e) => { live.current = e.target.value; setValue(e.target.value); store.putNote(id, { ...patch, text: e.target.value }); }}
    />
  );
  if (!mic || readOnly) return input;
  return <div className="nf">{input}<MicButton focus={() => ref.current?.focus()} testid="field-mic" here={caret} /></div>;
}

// A field for a new note (on a direction, a scenario, the card in view). The note is made with its
// first words and listed when the field lets go; left empty, it goes (reference m4, m5). One line
// that grows; the mic becomes a send button once there are words. Enter does the same.
export function NewNoteField({ about, extra, store, placeholder, label, newId, onDone, onLeave, testid, autoFocus }) {
  const [value, setValue] = useState('');
  const [caret, setCaret] = useState(false);
  const live = useRef('');
  const entry = useRef(null); // { id, field }: one per time the caret is here
  const ta = useRef(null);
  const show = (v) => { live.current = v; setValue(v); };
  useEffect(() => { if (autoFocus) ta.current?.focus({ preventScroll: true }); return () => { if (entry.current) dictation.blur(entry.current.field); }; }, []);

  const enter = () => {
    const mine = { id: null };
    mine.field = {
      label,
      say(words, session) {
        const here = entry.current === mine;
        if (!mine.id) { mine.id = newId(); if (here) store.focus(mine.id); }
        const n = store.get().doc.notes.find((x) => x.id === mine.id);
        const cur = here ? live.current : n?.text ?? '';
        const next = join(cur, words);
        if (here) show(next);
        const spoken = n?.voice && !n.voice.edited;
        store.putNote(mine.id, { about, ...extra, text: next, voice: { session, targetKey: 'field', edited: !!cur.trim() && !spoken } });
        if (!here) onDone?.(mine.id);
        return mine.id;
      },
    };
    mine.field = dictation.focus(mine.field);
    entry.current = mine;
    setCaret(true);
  };
  const leave = () => {
    const mine = entry.current;
    entry.current = null;
    setCaret(false);
    if (!mine) return;
    dictation.blur(mine.field);
    if (mine.id) {
      store.blur(mine.id);
      if (live.current.trim()) onDone?.(mine.id); else { store.removeNote(mine.id); mine.id = null; }
    }
    show('');
    onLeave?.();
  };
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
        onFocus={enter}
        onBlur={leave}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur(); } }}
        onChange={(e) => {
          const mine = entry.current ?? (enter(), entry.current);
          show(e.target.value);
          if (!mine.id) { mine.id = newId(); store.focus(mine.id); }
          store.putNote(mine.id, { about, ...extra, text: e.target.value });
        }}
      />
      {value.trim()
        ? <IconButton icon="send" label="Save note" className="ib nf-save" onPointerDown={(e) => e.preventDefault()} onClick={() => ta.current?.blur()} />
        : <MicButton focus={() => ta.current?.focus()} testid={testid ? `${testid}-mic` : undefined} here={caret} />}
    </div>
  );
}

// True while the owner is typing into a field on the board, whichever it is.
export function useWriting() {
  const [field, set] = useState(null);
  useEffect(() => {
    const on = (e) => { const t = e.target; set(t.matches?.('textarea, input:not([type="range"])') && t.value.trim() ? t : null); };
    const off = () => set(null);
    addEventListener('input', on); addEventListener('focusout', off);
    return () => { removeEventListener('input', on); removeEventListener('focusout', off); };
  }, []);
  return !!field && document.activeElement === field; // a field that went away with its words doesn't say so
}
