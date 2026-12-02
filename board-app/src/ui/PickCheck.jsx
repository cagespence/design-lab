import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { Toggle } from '@ui-sdk/react/toggle';
import { protoUrl } from '../data/api.js';
import { nextNoteId } from '../data/feedback.js';
import { attachPicker, canReach } from '../pick/picker.js';
import { NoteText } from './NoteText.jsx';

// Step 1's proof of the main technical risk: pick an element inside a real prototype the server
// serves on the board's origin (D37). Step 3 turns this into comment mode on the fullscreen view.
// The prototype comes from the gate's directions, or from ?proto=<lab path> for any other one.
export function PickCheck({ gate, state, store }) {
  const options = useMemo(() => {
    const out = [];
    const extra = new URLSearchParams(location.search).get('proto');
    if (extra) out.push({ label: extra, src: protoUrl(extra), direction: null });
    for (const it of gate.items ?? []) if (it.prototype) out.push({ label: it.name, src: protoUrl(it.prototype), direction: it.id, starts: it.prototype_starts ?? [] });
    return out;
  }, [gate]);
  const [which, setWhich] = useState(0);
  const proto = options[which];
  const [start, setStart] = useState('');
  const [mode, setMode] = useState(false);
  const [hover, setHover] = useState(null);
  const [picked, setPicked] = useState(null);
  const [reach, setReach] = useState(null);
  const frame = useRef(null);
  const draftId = useRef(null);

  // Comment mode: hover outlines, click picks. Escape closes the card first, then the mode (D1).
  useEffect(() => {
    if (!mode || !frame.current) return undefined;
    return attachPicker(frame.current, { onHover: setHover, onPick: (info) => { setPicked(info); draftId.current = null; } });
  }, [mode, proto?.src, start]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (picked) setPicked(null); else if (mode) setMode(false);
    };
    addEventListener('keydown', onKey);
    const f = frame.current;
    const inner = () => { try { f?.contentWindow?.addEventListener('keydown', onKey); } catch { /* other origin */ } };
    f?.addEventListener('load', inner); inner();
    return () => { removeEventListener('keydown', onKey); f?.removeEventListener('load', inner); try { f?.contentWindow?.removeEventListener('keydown', onKey); } catch { /* gone */ } };
  }, [mode, picked]);

  if (!options.length) return null;
  const src = proto.src + (start || '');

  function save(text) {
    if (!picked) return;
    const id = draftId.current ?? nextNoteId(store.get().doc);
    draftId.current = id;
    store.putNote(id, {
      about: {
        ...(proto.direction ? { direction: proto.direction } : {}),
        ...(start ? { state: start } : {}),
        url: picked.about.url,
        region: picked.about.region,
        element: picked.about.element,
        ...(picked.about.screen ? { screen: picked.about.screen } : {}),
      },
      text,
    });
    setPicked(null);
  }

  return (
    <section className="block pick-check">
      <h2>Element picking</h2>
      <p className="muted">The prototype runs from the board's own server, so comment mode can read what's under the pointer. Turn on Comment, hover, click.</p>
      <div className="row">
        {options.map((o, i) => (
          <Button key={o.src} aria-pressed={i === which} onClick={() => { setWhich(i); setStart(''); setPicked(null); }}>{o.label}</Button>
        ))}
        {proto.starts?.length > 0 && proto.starts.map((s) => (
          <Button key={s.hash} aria-pressed={start === s.hash} onClick={() => setStart(s.hash)}>{s.caption}</Button>
        ))}
        <Toggle data-testid="comment" pressed={mode} onPressedChange={(p) => { setMode(p); setPicked(null); }} disabled={state.readOnly}>Comment</Toggle>
        {reach === false && <span className="status" data-tone="error">Can't read this prototype: it isn't on the board's origin</span>}
      </div>
      <div className="stage" data-comment={mode ? '' : undefined}>
        <iframe ref={frame} key={src} src={src} title={`Prototype: ${proto.label}`} data-testid="proto"
          onLoad={() => setReach(canReach(frame.current))} />
      </div>
      {mode && hover && !picked && <Outline rect={hover.rect} />}
      {picked && (
        <>
          <Outline rect={picked.rect} picked />
          <div className="note-card" role="dialog" aria-label="Note on the picked element" data-testid="note-card"
            style={{ left: Math.min(picked.rect.left, innerWidth - 340), top: Math.min(picked.rect.top + picked.rect.height + 8, innerHeight - 160) }}>
            <div className="note-card-on" data-testid="picked-label">{picked.about.element.label}</div>
            <PickedNote onSave={save} store={store} />
            <code className="muted small" data-testid="picked-selector">{picked.about.element.selector}</code>
          </div>
        </>
      )}
    </section>
  );
}

function PickedNote({ onSave }) {
  const [text, setText] = useState('');
  return (
    <form className="note-field" onSubmit={(e) => { e.preventDefault(); onSave(text); }}>
      <textarea data-slot="textarea" autoFocus rows={1} aria-label="Your note" value={text} placeholder="Say what you think"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onSave(text); } }} />
      <Button type="submit" data-variant="solid">Save</Button>
    </form>
  );
}

function Outline({ rect, picked }) {
  return <div className="outline" data-picked={picked ? '' : undefined} data-testid={picked ? 'picked-outline' : 'hover-outline'}
    style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }} />;
}

export { NoteText };
