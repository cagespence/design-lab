import { useLayoutEffect, useRef, useState } from 'react';
import { open, showFrame } from '../model/view.js';
import { Pick } from './Grid.jsx';
import { Icon } from './icons.jsx';
import { SizeControl } from './SizeControl.jsx';
import { FrameImage, GroupPicture } from './Thumb.jsx';

// One scenario in every direction (spec 3.3, C8): a row per direction, its prototype first as a
// larger tile with a play mark, then its frames. Rows wrap, so nothing is cut off at the edge
// (chair defect 2), and the size control makes frames readable (graft 2, walk 2).
export function Across({ g, view, set, doc }) {
  const scn = view.card.scn;
  const ref = useRef(null);
  const [fit, setFit] = useState(220);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    // Fit: about four frames to a row in the room there is.
    const w = el.clientWidth - 48;
    setFit(Math.max(140, Math.min(360, Math.floor((w - 3 * 16) / 4.6))));
  }, []);
  const tw = view.atw ?? fit;
  const dirs = g.dirs.filter((d) => !view.filter.dirs || view.filter.dirs.includes(d.id));
  // A frame or prototype opened from here comes back here (C3, m17).
  const go = (d, patch) => set((v) => open(patch(v), { t: 'item', dir: d.id, scn }, v.card));
  return (
    <div className="across" ref={ref} style={{ '--tw': `${tw}px` }} data-testid="across">
      <div className="across-tools">
        <SizeControl label="Tile size" target=".across" value={tw} min={120} max={640} onChange={(x) => set((v) => ({ ...v, atw: x }))} />
      </div>
      {dirs.map((d) => {
        const gr = d.groups.find((x) => x.scn === scn);
        const notes = doc.notes.filter((n) => n.about?.direction === d.id && n.about?.scenario === scn && ((n.text ?? '').trim() || n.kind));
        return (
          <section key={d.id} className="arow" aria-label={d.name} data-dir={d.id}>
            <div className="arh">
              <button className="an" onClick={() => gr && go(d, (v) => v)} disabled={!gr} title={`Open ${d.name} on this scenario`}>{d.name}</button>
              {d.pick && <Pick />}
              {notes.length > 0 && <span className="cnt-inline">{notes.length} {notes.length === 1 ? 'note' : 'notes'}</span>}
            </div>
            {!gr ? <p className="muted none">Not in this direction.</p> : (
              <div className="atiles">
                {gr.start && (
                  <div className="atile lead">
                    <button className="th" onClick={() => go(d, (v) => ({ ...v, mode: 'proto' }))} aria-label={`Run ${d.name}'s prototype from ${gr.start.caption}`}>
                      <GroupPicture group={gr} />
                      <span className="play-over" aria-hidden="true"><Icon name="play" /></span>
                    </button>
                    <span className="lb"><span className="live-tag"><Icon name="play" />Prototype</span> {gr.start.caption}</span>
                  </div>
                )}
                {gr.start && gr.frames.length > 0 && <span className="adiv" aria-hidden="true" />}
                {gr.frames.map((f) => {
                  const n = doc.notes.filter((x) => x.about?.frame === f.id && ((x.text ?? '').trim() || x.kind)).length;
                  return (
                    <div key={f.id} className="atile">
                      <button className="th" onClick={() => go(d, (v) => showFrame(v, d.id, scn, f.id))} aria-label={`Open ${f.caption}`}>
                        <FrameImage frame={f} fit="cover" />
                        {n > 0 && <span className="cnt">{n}</span>}
                      </button>
                      <span className="lb" title={f.caption}>{f.key && <span className="key">key</span>}{f.caption}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
