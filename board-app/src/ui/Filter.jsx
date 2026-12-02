import { Button } from '@ui-sdk/react/button';
import { Checkbox, CheckboxIndicator } from '@ui-sdk/react/checkbox';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip';
import { filtered } from '../model/view.js';
import { Icon } from './icons.jsx';

// Narrow the grid and the across view to some directions or scenarios, and widen again with
// "Show everything" (spec 3.4, graft 1). Plain checkboxes, not a select (D24).
export function Filter({ g, view, set }) {
  const on = filtered(view);
  const toggle = (key, all, id) => set((v) => {
    const cur = v.filter[key] ?? all;
    let next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    if (!next.length) next = cur; // never filter to nothing
    return { ...v, filter: { ...v.filter, [key]: next.length === all.length ? null : all.filter((x) => next.includes(x)) } };
  });
  const dirIds = g.dirs.map((d) => d.id);
  const shown = [
    view.filter.dirs ? `${view.filter.dirs.length} of ${dirIds.length} directions` : null,
    view.filter.scns ? `${view.filter.scns.length} of ${g.scenarios.length} scenarios` : null,
  ].filter(Boolean).join(', ');
  return (
    <span className="filter">
      <Popover>
        <Tooltip>
          <TooltipTrigger render={<PopoverTrigger className="ib" aria-label="Show only some directions or scenarios" aria-pressed={on} data-testid="filter" />}>
            <Icon name="filter" />
          </TooltipTrigger>
          <TooltipContent>Show only some directions or scenarios</TooltipContent>
        </Tooltip>
        <PopoverContent className="pop filter-pop" align="end" sideOffset={6}>
          <PopoverTitle>Show</PopoverTitle>
          <fieldset>
            <legend>Directions</legend>
            {g.dirs.map((d) => (
              <label key={d.id} className="check">
                <Checkbox checked={!view.filter.dirs || view.filter.dirs.includes(d.id)} onCheckedChange={() => toggle('dirs', dirIds, d.id)}>
                  <CheckboxIndicator aria-hidden="true">✓</CheckboxIndicator>
                </Checkbox>
                {d.name}
              </label>
            ))}
          </fieldset>
          {g.scenarios.length > 1 && (
            <fieldset>
              <legend>Scenarios</legend>
              {g.scenarios.map((s) => (
                <label key={s} className="check">
                  <Checkbox checked={!view.filter.scns || view.filter.scns.includes(s)} onCheckedChange={() => toggle('scns', g.scenarios, s)}>
                    <CheckboxIndicator aria-hidden="true">✓</CheckboxIndicator>
                  </Checkbox>
                  {g.scenarioName(s)}
                </label>
              ))}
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
    </span>
  );
}
