import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip';
import { fileUrl } from '../data/api.js';
import { frameById } from '../model/gate.js';
import { Icon } from './icons.jsx';
import { StandIn } from './Thumb.jsx';

// The direction in full, on request: its pitch, its parts as crops, the idea and what it assumes
// (spec 2.4, D10). Never running text over the design.
export function InfoPopover({ g, d, view, set }) {
  const thesis = String(d.thesis ?? '')
    .replace(/(^|\n)#{1,6}\s*Defects[^\n]*\n[\s\S]*?(?=\n#{1,6}\s|$)/i, '$1')
    .replace(/^\*\*Thesis\.\*\*\s*/, '').trim();
  const md = (t) => t.split(/(\*\*[^*]+\*\*)/).map((s, i) => (s.startsWith('**') ? <b key={i}>{s.slice(2, -2)}</b> : s));
  return (
    <Popover open={view.info} onOpenChange={(o) => set((v) => ({ ...v, info: o }))}>
      <Tooltip>
        <TooltipTrigger render={<PopoverTrigger className="ib" aria-label="About this direction: idea, parts and what it assumes" data-testid="info" />}>
          <Icon name="info" />
        </TooltipTrigger>
        <TooltipContent>About this direction: idea, parts and what it assumes</TooltipContent>
      </Tooltip>
      <PopoverContent className="pop info-pop" align="start" sideOffset={6} data-testid="info-pop">
        <PopoverTitle>{d.name}</PopoverTitle>
        <div className="info-scroll">
          {d.pitch && <p className="ipitch">{d.pitch}</p>}
          {d.parts.length > 0 && (
            <>
              <h3>Parts</h3>
              <div className="parts">{d.parts.map((p) => <PartCrop key={p.id} g={g} part={p} />)}</div>
            </>
          )}
          {thesis && <><h3>The idea</h3>{thesis.split(/\n\n+/).map((x, i) => <p key={i}>{md(x)}</p>)}</>}
          {Array.isArray(d.assumes) && (
            <>
              <h3>Assumes</h3>
              {d.assumes.length ? <ul>{d.assumes.map((a, i) => <li key={i}>{typeof a === 'string' ? a : a.needs ?? a.part}</li>)}</ul> : <p className="muted">Nothing outside the brief.</p>}
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// A part as a crop of the frame that shows it best (D36). Without a region, the whole frame.
function PartCrop({ g, part }) {
  const fr = frameById(g, part.frame);
  const r = part.region;
  let pic;
  if (fr?.f.src && r && r.w > 0 && r.h > 0) {
    pic = <span className="pc" style={{ backgroundImage: `url("${fileUrl(fr.f.src)}")`, backgroundSize: `${100 / r.w}% ${100 / r.h}%`, backgroundPosition: `${(r.x / (1 - r.w || 1)) * 100}% ${(r.y / (1 - r.h || 1)) * 100}%`, aspectRatio: `${r.w * 16} / ${r.h * 10}` }} />;
  } else if (fr?.f.src) {
    pic = <span className="pc"><img src={fileUrl(fr.f.src)} alt="" loading="lazy" /></span>;
  } else {
    pic = <span className="pc"><StandIn title={part.name} /></span>;
  }
  return (
    <div className="part">
      {pic}
      <span className="pn">{part.name}</span>
      {fr && <span className="pw muted">{g.scenarioName(fr.f.scenario)}{fr.f.step ? `, step ${fr.f.step}` : ''}</span>}
    </div>
  );
}
