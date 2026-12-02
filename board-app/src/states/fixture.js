// The reference's named states (handoff/reference/states.json), so the lab can run its checklist
// against the built board with the same hashes and fixture data (acceptance F4, lab-side.md).
//
// A state only applies to a fixture lab (gate.json carries "fixture": true; scripts/fixture-lab.mjs
// writes it), and never touches the disk: its feedback lives in memory, seeded empty or from the
// gate's feedback file. Each state says which gate, how the feedback starts, and the view.
//
// Later build steps add their states here (comment mode, the notes panel, questions, calibration).

const item = (dir, scn, extra = {}) => ({ card: { t: 'item', dir, scn }, ...extra });
const frames = (dir, scn, frame) => item(dir, scn, { mode: 'frames', fpos: { [`${dir}|${scn}`]: frame } });
const proto = (dir, scn, screen) => item(dir, scn, { mode: 'proto', ...(screen ? { screens: { [`${dir}|${scn}`]: screen } } : {}) });

const MONDAY_LEDGER = '#s02-monday:done=x-4101:approve,x-4102:approve,x-4106:approve,x-4107:approve,x-4108:approve';
const G1 = 'gate-1', G2 = 'gate-2', G3 = 'gate-3', CAL = 'calibration';

// gate, seed ('empty' | 'file'), view patch, and flags for the demo store.
export const STATES = {
  's01-start': { gate: G1 },
  's01-all': { gate: G1, view: { panelHome: false } },
  's01-open': { gate: G1, view: { card: { t: 'sketch', dir: 'f0-02-inbox' } } },
  's02-start': { gate: G3 },
  's02-overview': { gate: G3, view: { tw: 170 } },
  's02-across': { gate: G3, view: { card: { t: 'across', scn: 's02' } } },
  's02-picked': { gate: G3, view: { card: { t: 'across', scn: 's02' } } },
  's02-compare': { gate: G3, view: { card: { t: 'across', scn: 's02' } } },
  's02-monday': { gate: G3, view: proto('f0-02-inbox', 's02') },
  's02-used': { gate: G3, view: proto('f0-02-inbox', 's02', '#s02-monday:open=x-4102;done=x-4101:approve') },
  's02-ledger': { gate: G3, view: proto('f0-05-ledger', 's02', MONDAY_LEDGER) },
  's02-frames': { gate: G3, view: frames('f0-05-ledger', 's02', 'f0-05-ledger@f2-s02-3') },
  's02-noproto': { gate: G3, view: item('f0-05-ledger', 's05', { mode: 'proto' }) },
  's02-noframes': { gate: G3, view: item('f0-05-ledger', 's10', { mode: 'frames' }) },
  's02-back': { gate: G3, view: { last: 'f0-05-ledger|s02' } },
  's02-panel': { gate: G3, view: { ...proto('f0-02-inbox', 's02'), panelCard: true } },
  's03-start': { gate: G2 },
  's03-thread': { gate: G2, view: frames('f0-06-thread', 's07', 'f0-06-thread@s07-2') },
  's03-info': { gate: G2, view: { ...frames('f0-06-thread', 's07', 'f0-06-thread@s07-2'), info: true } },
  's04-start': { gate: G2, view: frames('f0-02-inbox', 's10', 'f0-02-inbox@s10-1') },
  's05-start': { gate: G2 },
  's06-start': { gate: G3, scrollTo: 's02' },
  's06-ledger': { gate: G3, view: { ...proto('f0-05-ledger', 's02'), panelCard: true } },
  's07-start': { gate: G2, seed: 'file', view: { last: 'f0-06-thread|s02' } },
  's08-start': { gate: G2, seed: 'file' },
  's09-start': { gate: CAL },
  's09-pair': { gate: CAL, view: { card: { t: 'pair', pair: 'p01' } } },
  's10-start': { gate: G2 },
  's10-across': { gate: G2, view: { card: { t: 'across', scn: 's02' } } },
  's10-picked': { gate: G2, view: { card: { t: 'across', scn: 's02' } } },
  's10-compare': { gate: G2, view: { card: { t: 'across', scn: 's02' } } },
  's12-start': { gate: G2, seed: 'file', readOnly: true },
  's12-gallery': { gate: G2, seed: 'file', readOnly: true, view: { card: { t: 'across', scn: 's02' } } },
  'edge-empty': { gate: G3 },
  'edge-nogate': { gate: G2, nogate: true },
  'edge-readonly': { gate: G2, seed: 'file', readOnly: true, view: { ...frames('f0-05-ledger', 's02', 'f0-05-ledger@s02-2'), panelCard: true } },
  'edge-signedout': { gate: G2, seed: 'file', readOnly: true },
  'edge-loadfail': { gate: G2, fail: 'load' },
  'edge-savefail': { gate: G2, seed: 'file', fail: 'save', view: { ...frames('f0-05-ledger', 's02', 'f0-05-ledger@s02-1'), panelCard: true } },
  'edge-notsent': { gate: G2, seed: 'file', fail: 'send' },
  'edge-475': { gate: 'extreme' },
  'edge-longname': { gate: G1, view: { card: { t: 'sketch', dir: 'f0-04-longname' }, info: true } },
  'edge-questions': { gate: G3, view: { panelHome: true } },
  'edge-tie': { gate: G2, view: { card: { t: 'across', scn: 's02' } } },
};

export function stateFromHash(hash = location.hash) {
  const id = String(hash).replace(/^#/, '');
  return STATES[id] ? { id, ...STATES[id] } : null;
}
