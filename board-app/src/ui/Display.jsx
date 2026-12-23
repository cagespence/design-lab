import { Button } from '@ui-sdk/react/button';
import { Checkbox, CheckboxIndicator } from '@ui-sdk/react/checkbox';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover';
import { filtered, homeOf } from '../model/view.js';
import { Icon } from './icons.jsx';

// One place for how this gate is laid out and what's in it: the arrangement (one choice, not a
// switch for the view and another for its rows), and which directions and scenarios show (spec 3.4).
export function Display({ g, view, set }) {
  const on = filtered(view);
  const home = homeOf(g, view), group = view.group ?? 'scn';
  const toggle = (key, all, id) => set((v) => {
    const cur = v.filter[key] ?? all;
    let next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    if (!next.length) next = cur; // never filter to nothing
    return { ...v, filter: { ...v.filter, [key]: next.length === all.length ? null : all.filter((x) => next.includes(x)) } };
  });
  const canvas = (group) => ({ home: 'canvas', group });
  const ways = g.kind === 'scenarios' && g.dirs.length > 1
    ? [['by-scn', 'Canvas, by scenario', canvas('scn')], ['by-dir', 'Canvas, by direction', canvas('dir')], ['grid', 'Grid', { home: 'grid' }]]
    : [['canvas', 'Canvas', { home: 'canvas' }], ['grid', 'Grid', { home: 'grid' }]];
  const now = home === 'grid' ? 'grid' : ways.length === 3 ? `by-${group}` : 'canvas';
  const dirIds = g.dirs.map((d) => d.id);
  const shown = [
    view.filter.dirs ? `${view.filter.dirs.length} of ${dirIds.length} directions` : null,
    view.filter.scns ? `${view.filter.scns.length} of ${g.scenarios.length} scenarios` : null,
  ].filter(Boolean).join(', ');
  return (
    <div className="isl">
      <Popover>
        <PopoverTrigger className="dk" aria-label="View: how it's laid out, and what shows" data-testid="display"><Icon name="view" /><span>View</span></PopoverTrigger>
        <PopoverContent className="pop filter-pop" align="start" sideOffset={10}>
          <PopoverTitle className="sr">View</PopoverTitle>
          <div className="ways" role="radiogroup" aria-label="Layout">
            {ways.map(([k, l, to]) => (
              <button key={k} role="radio" aria-checked={now === k} data-testid={`way-${k}`} onClick={() => set((v) => ({ ...v, ...to, cf: null, marking: false }))}>
                <span className="way-c">{now === k && <Icon name="check" />}</span>{l}
              </button>
            ))}
          </div>
          <fieldset>
            <legend>Directions</legend>
            {g.dirs.map((d) => <Check key={d.id} on={!view.filter.dirs || view.filter.dirs.includes(d.id)} onChange={() => toggle('dirs', dirIds, d.id)}>{d.name}</Check>)}
          </fieldset>
          {g.scenarios.length > 1 && (
            <fieldset>
              <legend>Scenarios</legend>
              {g.scenarios.map((s) => <Check key={s} on={!view.filter.scns || view.filter.scns.includes(s)} onChange={() => toggle('scns', g.scenarios, s)}>{g.scenarioShort(s)}</Check>)}
            </fieldset>
          )}
        </PopoverContent>
      </Popover>
      {on && (
        <span className="filter-on">
          <span className="muted">{shown}</span>
          <Button className="link" data-testid="show-everything" onClick={() => set((v) => ({ ...v, filter: { dirs: null, scns: null } }))}>Show everything</Button>
        </span>
      )}
    </div>
  );
}

const Check = ({ on, onChange, children }) => (
  <label className="check"><Checkbox checked={on} onCheckedChange={onChange}><CheckboxIndicator /></Checkbox><span>{children}</span></label>
);
