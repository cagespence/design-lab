import { useEffect, useRef } from 'react';
import { keyOf, orderedSketchGroups } from '../model/gate.js';
import { open } from '../model/view.js';
import { agentNotes, inScenario } from '../model/agentNotes.js';
import { Counts } from './Counts.jsx';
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
    const sections = orderedSketchGroups(g, view.filter);
    const renderTile = (d) => {
      const last = view.last === d.id;
      const n = notesOn((a) => a.direction === d.id);
      const line = d.pitch || d.bet || '';
      return (
        <div key={d.id} className="tile" data-dir={d.id} data-last={last ? '' : undefined}>
          <button className="th" onClick={() => openCard({ t: 'sketch', dir: d.id })} aria-label={`Open ${d.name}`}>
            <FrameImage frame={d.frames[0]} fit="cover" />
            {n > 0 && <span className="cnt" title={`${n} ${n === 1 ? 'note' : 'notes'}`}><Icon name="notes16" />{n}</span>}
            {last && <span className="lasttag">Last viewed</span>}
          </button>
          <div className="nm" title={d.name}>{d.name}</div>
          {d.pick && <Pick />}
          {line && <div className="ol" title={line}>{line}</div>}
          {d.frames.length > 1 && <div className="cf"><span>{d.frames.length} frames</span></div>}
        </div>
      );
    };
    if (g.clusters?.length > 0) {
      body = sections.map((sec, i) => (
        <section key={sec.name ?? `cluster-${i}`} className="csec" data-cluster={sec.name ?? 'other'}>
          {sec.name && (
            <div className="clh">
              <h2 className="cln">{sec.name}</h2>
              {sec.tradeoff && <span className="clt">{sec.tradeoff}</span>}
            </div>
          )}
          <div className="cards">{sec.dirs.map(renderTile)}</div>
        </section>
      ));
    } else {
      body = <div className="cards">{sections.flatMap((sec) => sec.dirs).map(renderTile)}</div>;
    }
  } else {
    const canAcross = g.dirs.length >= 2;
    body = g.dirs.filter(dirOk).map((d) => (
      <section key={d.id} className="dsec" aria-label={d.name} id={`dir-${d.id}`} data-dir={d.id}>
        <div className="colh" title={`${d.name}${d.pitch ? `: ${d.pitch}` : ''}`}>
          <h2 className="cn">{d.name}</h2>
          {d.pick && <Pick />}
          {d.cluster && <span className="cluster-tag">{d.cluster}</span>}
          <span className="cp">{d.pitch}</span>
          {d.base && <span className="cb" data-testid="mix-base">Built on {d.base.name}{d.stance ? ` · ${d.stance}` : ''}</span>}
        </div>
        <div className="dtiles">
          {d.groups.filter((gr) => scnOk(gr.scn)).map((gr) => {
            const card = { t: 'item', dir: d.id, scn: gr.scn };
            const last = view.last === keyOf(card);
            const name = g.scenarioName(gr.scn);
            const n = notesOn((a) => a.direction === d.id && a.scenario === gr.scn);
            const said = agentNotes(g, d).filter((a) => inScenario(a, { scn: gr.scn })).length;
            return (
              <div key={gr.scn} className="tile" data-dir={d.id} data-last={last ? '' : undefined} data-scn={gr.scn}>
                <button className="th" onClick={() => openCard(card)} aria-label={`Open ${d.name}: ${name}`}>
                  <GroupPicture group={gr} />
                  {gr.start && <span className="play-mark" aria-hidden="true"><Icon name="play" /></span>}
                  <Counts mine={n} agents={said} />
                  {last && <span className="lasttag">Last viewed</span>}
                </button>
                {canAcross ? (
                  <button className="sn" onClick={() => openCard({ t: 'across', scn: gr.scn })} title={`${name}: see it in every direction`}
                    aria-label={`${name}: see this scenario in every direction`}>
                    {g.hero.includes(gr.scn) && <Icon name="star" className="hero" />}
                    <span className="sn-t">{name}</span>
                    <Icon name="across" className="sn-ic" />
                  </button>
                ) : (
                  <div className="sn-static" title={name}>
                    {g.hero.includes(gr.scn) && <Icon name="star" className="hero" />}
                    <span className="sn-t">{name}</span>
                  </div>
                )}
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

// Subtle standout indicator surfaced by the synthesizer, never a score or vote.
export const Pick = () => <span className="pick" title="Highlighted by the synthesizer as a distinct standout bet"><Icon name="star" /><span className="pick-t">Standout</span></span>;
export { StandIn };
