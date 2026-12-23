import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip';
import { fileUrl } from '../data/api.js';
import { agentNotes } from '../model/agentNotes.js';
import { frameById } from '../model/gate.js';
import { Icon } from './icons.jsx';
import { StandIn } from './Thumb.jsx';

function inlineMd(text) {
  return String(text ?? '')
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .map((s, i) => {
      if (s.startsWith('**') && s.endsWith('**')) return <b key={i}>{s.slice(2, -2)}</b>;
      if (s.startsWith('`') && s.endsWith('`')) return <code key={i}>{s.slice(1, -1)}</code>;
      return s;
    });
}

function renderMdBlocks(text) {
  const out = [];
  const blocks = String(text ?? '').split(/\n\n+/);
  let key = 0;
  for (const rawBlock of blocks) {
    const lines = rawBlock.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    let idx = 0;
    while (idx < lines.length) {
      const hm = /^#{1,6}\s+(.+)$/.exec(lines[idx]);
      if (hm) {
        out.push(<h4 key={key++}>{inlineMd(hm[1])}</h4>);
        idx++;
        continue;
      }
      if (/^[-*]\s+/.test(lines[idx])) {
        const items = [];
        while (idx < lines.length && /^[-*]\s+/.test(lines[idx])) {
          items.push(lines[idx].replace(/^[-*]\s+/, ''));
          idx++;
        }
        out.push(<ul key={key++}>{items.map((it, j) => <li key={j}>{inlineMd(it)}</li>)}</ul>);
        continue;
      }
      const para = [];
      while (idx < lines.length && !/^#{1,6}\s+/.test(lines[idx]) && !/^[-*]\s+/.test(lines[idx])) {
        para.push(lines[idx]);
        idx++;
      }
      out.push(<p key={key++}>{inlineMd(para.join(' '))}</p>);
    }
  }
  return out;
}

// The direction in full, on request: its pitch, its parts as crops, the idea and what it assumes
// (spec 2.4, D10). Never running text over the design.
export function InfoPopover({ g, d, view, set }) {
  const thesis = String(d.thesis ?? '')
    .replace(/(^|\n)#{1,6}\s*Defects[^\n]*\n[\s\S]*?(?=\n#{1,6}\s|$)/i, '$1')
    .replace(/^\*\*Thesis\.\*\*\s*/, '').trim();
  const agents = agentNotes(g, d);
  const auditGaps = d.audit?.gaps ?? [];
  const auditMsg = d.audit
    ? (d.audit.pass
      ? (auditGaps.length === 0 ? 'All checked brief rules covered.' : `Passed with ${auditGaps.length} ${auditGaps.length === 1 ? 'note' : 'notes'}.`)
      : `${auditGaps.length} brief ${auditGaps.length === 1 ? 'gap' : 'gaps'} flagged.`)
    : null;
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
          {d.stance && (
            <p className="ist" data-testid="dir-stance">{d.base ? `Built on ${d.base.name} · ` : ''}{d.stance}</p>
          )}
          {(d.cluster || d.bet || d.tradeoff) && (
            <div className="bet-meta" data-testid="bet-meta">
              {d.cluster && <span className="bet-cluster">{d.cluster}</span>}
              {d.bet && <p><b>Bet:</b> {d.bet}</p>}
              {d.tradeoff && <p><b>Trade-off:</b> {d.tradeoff}</p>}
            </div>
          )}
          {d.parts.length > 0 && (
            <>
              <h3>Parts</h3>
              <div className="parts">{d.parts.map((p) => <PartCrop key={p.id} g={g} part={p} />)}</div>
            </>
          )}
          {agents.length > 0 && (
            <p className="iag">
              <button className="lnk" data-testid="info-agents" onClick={() => set((v) => ({ ...v, info: false, panelCard: true, ptab: 'agents' }))}>What the agents said ({agents.length})</button>
              {auditMsg && <span className="muted" data-testid="audit-status">{auditMsg}</span>}
            </p>
          )}
          {thesis && <><h3>The idea</h3>{renderMdBlocks(thesis)}</>}
          {!thesis && d.summary && <><h3>Summary</h3><p data-testid="dir-summary">{d.summary}</p></>}
          {!thesis && d.strengths?.length > 0 && <><h3>Strengths</h3><ul>{d.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul></>}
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

// A crop in the frame's own shape around the part, so a thin or tall one still shows what it's in.
function roomy(r) {
  if (!r || !(r.w > 0 && r.h > 0)) return null;
  const k = Math.min(1, Math.max(r.w, r.h, 0.3) * 1.05);
  const at = (p, s) => Math.max(0, Math.min(1 - k, p + s / 2 - k / 2));
  return { x: at(r.x, r.w), y: at(r.y, r.h), w: k, h: k };
}

// A part as a crop of the frame that shows it best (D36). Without a region, the whole frame.
function PartCrop({ g, part }) {
  const fr = frameById(g, part.frame);
  const src = fr?.f.src ?? part.src ?? null;
  const r = roomy(part.region);
  let pic;
  if (src && r) {
    pic = <span className="pc" style={{ backgroundImage: `url("${fileUrl(src)}")`, backgroundSize: `${100 / r.w}% ${100 / r.h}%`, backgroundPosition: `${(r.x / (1 - r.w || 1)) * 100}% ${(r.y / (1 - r.h || 1)) * 100}%`, aspectRatio: '16 / 10' }} />;
  } else if (src) {
    pic = <span className="pc"><img src={fileUrl(src)} alt="" loading="lazy" /></span>;
  } else {
    pic = <span className="pc"><StandIn title={part.name} /></span>;
  }
  const where = fr?.f.scenario
    ? fr.f.caption ?? g.scenarioShort(fr.f.scenario)
    : null;
  return (
    <div className="part">
      {pic}
      <span className="pn">{part.name}</span>
      {where && <span className="pw muted">{where}</span>}
    </div>
  );
}
