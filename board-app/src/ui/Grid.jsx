import { useEffect, useRef } from 'react';
import { keyOf } from '../model/gate.js';
import { open } from '../model/view.js';
import { Icon } from './icons.jsx';
import { FrameImage, GroupPicture, StandIn } from './Thumb.jsx';

// The grid is home (D34): one section per direction, its scenarios as tiles (C1). Sketches and pairs
// are one card each. Opening a tile lays the card over the grid; the grid stays put underneath, so
// coming back is instant (C12) and lands where it was, the tile just viewed marked (C3).
export function Grid({ g, view, set, doc, tw, inert }) {
  const ref = useRef(null);
  const notesOn = (pred) => doc.notes.filter((n) => !n.about?.question && !n.about?.reason && pred(n.about ?? {}) && ((n.text ?? '').trim() || n.kind)).length;

  // Keep the last-viewed tile in view after closing the card.
  useEffect(() => {
    if (view.card || !view.last || !ref.current) return;
    const t = ref.current.querySelector('[data-last]');
    if (!t) return;
    const box = ref.current.getBoundingClientRect(), r = t.getBoundingClientRect();
    if (r.top < box.top + 40 || r.bottom > box.bottom) ref.current.scrollTop += r.top - box.top - 80;
  }, [view.card, view.last]);

  const dirOk = (d) => !view.filter.dirs || view.filter.dirs.includes(d.id);
  const scnOk = (s) => !view.filter.scns || view.filter.scns.includes(s);
  const openCard = (card) => set((v) => open(v, card));
  let body;

  if (g.kind === 'pairs') {
    body = (
      <div className="cards">
        {g.pairs.map((p, i) => {
          const pick = doc.picks.find((x) => x.pair === p.id)?.pick;
          const last = view.last === `pair:${p.id}`;
          return (
            <div key={p.id} className="tile pair-tile" data-pair={p.id} data-last={last ? '' : undefined}>
              <button className="th" onClick={() => openCard({ t: 'pair', pair: p.id })} aria-label={`Open pair ${i + 1}: ${p.question}${pick ? `, picked ${pick.toUpperCase()}` : ''}`}>
                {['a', 'b'].map((s) => (
                  <span key={s} className="half" data-won={pick === s ? '' : undefined}>
                    <FrameImage frame={{ src: p[s]?.src, caption: p[s]?.caption, shows: p[s]?.shows }} fit="cover" />
                    <span className="ab">{s.toUpperCase()}</span>
                  </span>
                ))}
                {last && <span className="lasttag">Last viewed</span>}
              </button>
              <div className="nm">{i + 1}. {p.question}</div>
              <div className="ol">{pick ? <><Icon name="check" />Picked {pick.toUpperCase()}: {p[pick]?.caption}</> : p.area}</div>
            </div>
          );
        })}
      </div>
    );
  } else if (g.kind === 'sketches') {
    body = (
      <div className="cards">
        {g.dirs.filter(dirOk).map((d) => {
          const last = view.last === d.id;
          const n = notesOn((a) => a.direction === d.id);
          return (
            <div key={d.id} className="tile" data-dir={d.id} data-last={last ? '' : undefined}>
              <button className="th" onClick={() => openCard({ t: 'sketch', dir: d.id })} aria-label={`Open ${d.name}`}>
                <FrameImage frame={d.frames[0]} fit="cover" />
                {n > 0 && <span className="cnt" title={`${n} ${n === 1 ? 'note' : 'notes'}`}>{n}</span>}
                {last && <span className="lasttag">Last viewed</span>}
              </button>
              <div className="nm" title={d.name}>{d.name}</div>
              {d.pick && <Pick />}
              <div className="ol" title={d.pitch}>{d.pitch}</div>
            </div>
          );
        })}
      </div>
    );
  } else {
    body = g.dirs.filter(dirOk).map((d) => (
      <section key={d.id} className="dsec" aria-label={d.name} id={`dir-${d.id}`} data-dir={d.id}>
        <div className="colh" title={`${d.name}${d.pitch ? `: ${d.pitch}` : ''}`}>
          <h2 className="cn">{d.name}</h2>
          {d.pick && <Pick />}
          <span className="cp">{d.pitch}</span>
          {d.base && <span className="cb" data-testid="mix-base">Built on {d.base.name}{d.stance ? ` · ${d.stance}` : ''}</span>}
        </div>
        <div className="dtiles">
          {d.groups.filter((gr) => scnOk(gr.scn)).map((gr) => {
            const card = { t: 'item', dir: d.id, scn: gr.scn };
            const last = view.last === keyOf(card);
            const name = g.scenarioName(gr.scn);
            const n = notesOn((a) => a.direction === d.id && a.scenario === gr.scn);
            return (
              <div key={gr.scn} className="tile" data-dir={d.id} data-last={last ? '' : undefined} data-scn={gr.scn}>
                <button className="th" onClick={() => openCard(card)} aria-label={`Open ${d.name}: ${name}`}>
                  <GroupPicture group={gr} />
                  {gr.start && <span className="play-mark" aria-hidden="true"><Icon name="play" /></span>}
                  {n > 0 && <span className="cnt" title={`${n} ${n === 1 ? 'note' : 'notes'}`}>{n}</span>}
                  {last && <span className="lasttag">Last viewed</span>}
                </button>
                <button className="sn" onClick={() => openCard({ t: 'across', scn: gr.scn })} title={`${name}: see it in every direction`}
                  aria-label={`${name}: see this scenario in every direction`}>
                  {g.hero.includes(gr.scn) && <Icon name="star" className="hero" />}
                  <span className="sn-t">{name}</span>
                  <Icon name="across" className="sn-ic" />
                </button>
                <div className="cf">
                  {gr.start && <span className="live-tag"><Icon name="play" />Prototype</span>}
                  {gr.start && gr.frames.length > 0 && <span className="dot">·</span>}
                  {gr.frames.length > 0 && <span>{gr.frames.length} {gr.frames.length === 1 ? 'frame' : 'frames'}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    ));
  }

  return (
    <main className="grid" id="ov" ref={ref} style={{ '--tw': `${tw}px` }} aria-label="Everything at this gate" inert={inert || undefined} data-kind={g.kind}>
      {body}
    </main>
  );
}

// The judges' pick is a small hint, not a button, with no scores (B2, D15).
// The judges show only as a small hint on their pick, never as a button (B2, parked level 7).
export const Pick = () => <span className="pick" title="The judges would carry this one forward"><Icon name="star" /><span className="pick-t">Judges' pick</span></span>;
export { StandIn };
