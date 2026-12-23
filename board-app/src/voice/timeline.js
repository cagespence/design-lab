// Where the owner's words go, by when they were said. Pure: no DOM, no React.
//
// The mouse never decides. Words go to the view the owner is in (a running note on that screen),
// unless they deliberately placed them: a mark they opened (a pin) or a field they put the caret in.
// Transcripts land a second or more after the words were spoken, so each utterance is matched to
// what was open while it was being said, not to what is open when it arrives.
//
// anchor: { kind: 'view' | 'pin' | 'field', key, label, title, … }

export const EARLY = 2.0; // said up to this long before placing the note still belongs to it ("this one… [click]")

export const deliberate = (a) => a?.kind === 'pin' || a?.kind === 'field';

export class Timeline {
  constructor() { this.clear(); }

  clear() { this.entries = []; this.picks = []; }

  last() { return this.entries.at(-1) ?? null; }

  push(t, anchor) { this.entries.push({ t, anchor }); }

  // "This one" on a calibration pair moves on to the next pair straight away; the reason being given
  // still belongs to the pair just picked.
  pick(t, anchor) { this.picks.push({ t, anchor }); }

  resolve(start, end) {
    const list = this.entries;
    if (!list.length) return null;
    const pick = this.picks.findLast((p) => p.t >= start - 1.2 && p.t <= start + EARLY);
    if (pick) return pick.anchor;
    const placed = list.find((e) => deliberate(e.anchor) && e.t > start && e.t <= Math.min(end, start + EARLY));
    if (placed) return placed.anchor;
    // Otherwise whatever was open for most of it. An utterance is normally cut where a note is placed
    // or put away (the worker's flush), so this only settles the odd tail.
    let best = null, most = -1;
    const held = new Map();
    list.forEach((e, i) => {
      const from = i === 0 ? -Infinity : e.t;
      const to = list[i + 1]?.t ?? Infinity;
      const dt = Math.min(end, to) - Math.max(start, from);
      if (dt <= 0) return;
      const sum = (held.get(e.anchor.key) ?? 0) + dt;
      held.set(e.anchor.key, sum);
      if (sum > most) { most = sum; best = e.anchor; }
    });
    return best ?? list.at(-1).anchor;
  }
}

export const join = (a, b, paragraph = false) => {
  const x = String(a ?? '').trimEnd(), y = String(b ?? '').trim();
  if (!x) return y;
  return y ? `${x}${paragraph ? '\n\n' : ' '}${y}` : x;
};
