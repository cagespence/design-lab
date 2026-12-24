// The field that has the caret, so speech can go into it like typing does. A field registers itself
// on focus and leaves on blur; words said while it had the caret still reach it if they are
// transcribed after it let go (`say` writes to the note, not to the field).
//
// field: { key, label, say(words, voice) }
let current = null;
let serial = 0;
const subs = new Set();
const tell = () => { for (const f of subs) f(); };

export const dictation = {
  get: () => current,
  focus(field) { current = { key: `field:${++serial}`, ...field }; tell(); return current; },
  blur(field) { if (current === field) { current = null; tell(); } },
  subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
};
