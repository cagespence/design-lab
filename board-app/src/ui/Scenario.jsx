import { useEffect, useRef, useState } from 'react';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover';
import { onBridge } from '../pick/bridge.js';
import { Icon } from './icons.jsx';

// Who it is and how far along you are, in a few words; pressing it reads the whole scenario and
// offers the others. `others`: the scenarios to go to from here; `go(scn)` goes to one.
export function Scenario({ g, scn, at, unit, others = [], go, tell = true }) {
  const [open, setOpen] = useState(false);
  useEffect(() => onBridge((e) => { if (e.type === 'click') setOpen(false); }), []);
  const s = g.scenarioText(scn);
  const rest = others.filter((id) => id !== scn);
  return (
    <span className="scn">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger className="scn-b" data-testid="where-scn" aria-label={`Scenario: ${g.scenarioName(scn)}`}>
          <b>{s.title ?? s.who}</b>{at && <span className="pos"><span data-testid="pos">{at}</span>{unit && <span className="unit">{` ${unit}`}</span>}</span>}<Icon name="down" />
        </PopoverTrigger>
        <PopoverContent className="pop scn-pop" align="center" sideOffset={10} data-testid="scenario">
          <PopoverTitle className="sr">Scenario</PopoverTitle>
          <Told s={s} />
          {rest.length > 0 && (
            <div className="scn-l" role="group" aria-label="Other scenarios">
              <span className="scn-h">Other scenarios</span>
              {rest.map((id) => {
                const o = g.scenarioText(id);
                return (
                  <button key={id} data-scn={id} onClick={() => { setOpen(false); go(id); }}><b>{o.title ?? o.who}</b><span>{o.title ? `${o.who}: ${o.lead}` : o.lead}</span></button>
                );
              })}
            </div>
          )}
        </PopoverContent>
      </Popover>
      {!open && tell && <Arrival key={scn} g={g} scn={scn} s={s} />}
    </span>
  );
}

// What they said, then what else is true of them.
export function Told({ s }) {
  return <div className="told">{s.title && <p className="told-w"><b>{s.title}</b> {s.who}</p>}<p className="told-l">{s.lead}</p>{s.rest && <p className="told-r">{s.rest}</p>}</div>;
}

const keyOf = (g, scn) => `gate-board:told:${g.id}:${scn}`;
const seen = (k) => { try { return !!sessionStorage.getItem(k); } catch { return true; } };

// The first time a scenario (or the gate itself, `scn` null) opens, it is told in full under its name. Clicks go straight through it,
// and it leaves on the first one, or once there has been time to read it.
export function Arrival({ g, scn, s }) {
  const [on, setOn] = useState(() => !seen(keyOf(g, scn)));
  const born = useRef(Date.now());
  useEffect(() => {
    if (!on) return undefined;
    const done = () => { try { sessionStorage.setItem(keyOf(g, scn), '1'); } catch { /* private mode */ } setOn(false); };
    const act = () => { if (Date.now() - born.current > 400) done(); }; // not the press that opened it
    const id = setTimeout(done, 3000 + `${s.lead} ${s.rest ?? ''}`.split(/\s+/).length * 280);
    addEventListener('pointerdown', act, true); addEventListener('keydown', act, true);
    const un = onBridge((e) => { if (e.type === 'click' || e.type === 'key') act(); });
    return () => { clearTimeout(id); removeEventListener('pointerdown', act, true); removeEventListener('keydown', act, true); un(); };
  }, [on]);
  return on ? <div className="arrival" role="status" data-testid="arrival"><Told s={s} /></div> : null;
}
