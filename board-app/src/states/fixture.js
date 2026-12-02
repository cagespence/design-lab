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

const marking = (v, extra = {}) => ({ ...v, marking: true, ...extra });
const SUM = { x: 0.33, y: 0.095, w: 0.645, h: 0.09 };
const TOT_TEXT = 'This one wins Monday. Watching the total drop is the whole point.';
const HEADLINE = 'I love the headline sentence. Put it in the inbox\'s right pane, above the receipt.';
const LEDGER2 = frames('f0-05-ledger', 's02', 'f0-05-ledger@s02-2');
const SCRATCH = { x: 0.68, y: 0.2, w: 0.31, h: 0.36 };
const REWORK = { x: 0.012, y: 0.11, w: 0.975, h: 0.09 };

const dirNote = (direction, text) => ({ about: { direction }, text });
const answer = (q, question, text, choice = null) => ({ id: `a-${q}`, about: { question: q }, question, text, choice });
const WORDS = [dirNote('f0-01-policy', 'Good instinct, wrong front door.'), dirNote('f0-04-longname', 'Too long. Like its name.'), dirNote('f0-03-calendar', 'No.'), dirNote('f0-07-camera', 'Desk people do the work.')];
const ANSWERS = [
  answer('q1', "Should the approver's waiting total include items waiting on finance?", 'No. Only what is waiting on him; finance items get their own line.'),
  answer('q5', "Is 'Approve with exception' its own button, or a reason on Approve?", '', 'decide'),
  answer('q6', 'Should the summary sentence be written by the system or the employee?', 'Written by the system. The employee can add a line under it.'),
];
// A very long note (edge-longnote): the owner going through a direction scenario by scenario.
const LONG_NOTE = [
  "OK, long one, sorry. I went through the ledger scenario by scenario because I think it's closer than the scores say, and I'd rather the next build had all of this than half of it.",
  'Monday: the totals bar is the best thing at this gate. Watching the number drop as rows clear is the whole point, and nobody else has it. Keep it exactly where it is.',
  "The table itself is too dense for Zoë and Minh. They don't need the policy column, and the flag column shouts. Make the flags quieter and put the reason on hover.",
  'Bulk approve: yes, but skip flagged rows by default and say so in the button. Undo after bulk is non-negotiable; take the desk version of it.',
  "The auditor view is fine. The month-close list is not: it reads like a report, not a list of things to do. Make each row say what's needed and who has it.",
  'Captions read like test names. Write them the way Dario would say them out loud.',
].join('\n\n');

const MONDAY_LEDGER = '#s02-monday:done=x-4101:approve,x-4102:approve,x-4106:approve,x-4107:approve,x-4108:approve';
const G1 = 'gate-1', G2 = 'gate-2', G3 = 'gate-3', CAL = 'calibration';

// gate, seed ('empty' | 'file'), view patch, and flags for the demo store. Comment mode's states
// add `marks` (notes saved on what the card shows, once it has loaded: region, text, kind, part),
// `selMark` / `flashMark` (an index into marks), `comp` (the note card open: region or part, text,
// kind), and view.demo for a live prototype ({ hover: selector } or { pick: selector, text, save }).
// The first three calibration picks, one with its reason (reference loadCal(3)).
const CAL3 = {
  seedPicks: [['p01', 'a'], ['p02', 'b'], ['p03', 'a']],
  seedNotes: [{ id: 'r-p02', about: { pair: 'p02', side: 'b', reason: true }, text: 'Sorting the hard ones to the top is nice but the dots in date order are how I actually work.' }],
};

export const STATES = {
  's01-start': { gate: G1 },
  's01-all': { gate: G1, view: { panelHome: false } },
  's01-words': { gate: G1, view: { panelHome: true }, seedNotes: WORDS },
  's01-left': { gate: G1, view: { panelHome: true, left: true }, seedNotes: WORDS },
  's01-open': { gate: G1, view: { card: { t: 'sketch', dir: 'f0-02-inbox' } } },
  's01-mark': { gate: G1, view: { card: { t: 'sketch', dir: 'f0-01-policy' }, marking: true }, comp: { region: { x: 0.42, y: 0.3, w: 0, h: 0 }, text: 'Good instinct, wrong front door.' } },
  's02-start': { gate: G3 },
  's02-overview': { gate: G3, view: { tw: 170 } },
  's02-across': { gate: G3, view: { card: { t: 'across', scn: 's02' } } },
  's02-picked': { gate: G3, view: { card: { t: 'across', scn: 's02' } } },
  's02-compare': { gate: G3, view: { card: { t: 'across', scn: 's02' } } },
  's02-monday': { gate: G3, view: proto('f0-02-inbox', 's02') },
  's02-used': { gate: G3, view: proto('f0-02-inbox', 's02', '#s02-monday:open=x-4102;done=x-4101:approve') },
  's02-ledger': { gate: G3, view: proto('f0-05-ledger', 's02', MONDAY_LEDGER) },
  's02-comment': { gate: G3, view: marking(proto('f0-05-ledger', 's02', MONDAY_LEDGER)) },
  's02-hover': { gate: G3, view: marking(proto('f0-05-ledger', 's02', MONDAY_LEDGER), { demo: { hover: '.tot' } }) },
  's02-pick': { gate: G3, view: marking(proto('f0-05-ledger', 's02', MONDAY_LEDGER), { demo: { pick: '.tot', text: TOT_TEXT } }) },
  's02-note': { gate: G3, view: marking(proto('f0-05-ledger', 's02', MONDAY_LEDGER), { panelCard: true, demo: { pick: '.tot', text: TOT_TEXT, save: true } }) },
  's02-frames': { gate: G3, view: frames('f0-05-ledger', 's02', 'f0-05-ledger@f2-s02-3') },
  's02-noproto': { gate: G3, view: item('f0-05-ledger', 's05', { mode: 'proto' }) },
  's02-noframes': { gate: G3, view: item('f0-05-ledger', 's10', { mode: 'frames' }) },
  's02-back': { gate: G3, view: { last: 'f0-05-ledger|s02' } },
  's02-panel': { gate: G3, view: { ...proto('f0-02-inbox', 's02'), panelCard: true }, seedNotes: [dirNote('f0-02-inbox', 'Clearer for Zoë and Minh. The summary sentence earns its place.')] },
  's03-start': { gate: G2 },
  's03-thread': { gate: G2, view: frames('f0-06-thread', 's07', 'f0-06-thread@s07-2') },
  's03-info': { gate: G2, view: { ...frames('f0-06-thread', 's07', 'f0-06-thread@s07-2'), info: true } },
  's03-part': { gate: G2, view: marking(frames('f0-06-thread', 's07', 'f0-06-thread@s07-2')), comp: { part: 'p2', text: HEADLINE } },
  's03-box': { gate: G2, view: marking(frames('f0-06-thread', 's07', 'f0-06-thread@s07-2')), comp: { region: SUM, text: HEADLINE } },
  's03-pinned': { gate: G2, view: marking(frames('f0-06-thread', 's07', 'f0-06-thread@s07-2')), marks: [{ region: SUM, text: HEADLINE, part: 'p2' }], flashMark: 0 },
  's04-start': { gate: G2, view: frames('f0-02-inbox', 's10', 'f0-02-inbox@s10-1') },
  's04-comment': { gate: G2, view: marking(frames('f0-02-inbox', 's10', 'f0-02-inbox@s10-1')) },
  's04-typing': { gate: G2, view: marking(frames('f0-02-inbox', 's10', 'f0-02-inbox@s10-1')), comp: { region: { x: 0.62, y: 0.15, w: 0, h: 0 }, text: 'This empty state is great.' } },
  's04-pinned': { gate: G2, view: marking(frames('f0-02-inbox', 's10', 'f0-02-inbox@s10-1')), marks: [{ region: { x: 0.62, y: 0.15, w: 0, h: 0 }, text: 'This empty state is great.' }], flashMark: 0 },
  's04-kinds': { gate: G2, view: marking(LEDGER2), comp: { region: { x: 0.75, y: 0.215, w: 0.235, h: 0.53 }, text: '', kind: 'note' } },
  's04-scratch': { gate: G2, view: marking(LEDGER2), marks: [{ region: { x: 0.75, y: 0.215, w: 0.235, h: 0.53 }, text: '', kind: 'remove' }], flashMark: 0 },
  's04-rework': { gate: G2, view: marking(LEDGER2), comp: { region: REWORK, text: 'Say it the way Dario would, not as a list of rows.', kind: 'rework' } },
  's04-variations': { gate: G2, view: marking(frames('f0-08-desk', 's02', 'f0-08-desk@s02-3')), marks: [{ region: { x: 0.17, y: 0.16, w: 0.66, h: 0.56 }, text: 'The one-card idea is right. Show me three other ways to lay out the card.', kind: 'variations' }], flashMark: 0 },
  's04-select': { gate: G2, view: marking(LEDGER2), marks: [{ region: SCRATCH, text: '', kind: 'remove' }], selMark: 0 },
  's04-resize': { gate: G2, view: marking(LEDGER2), marks: [{ region: SCRATCH, text: '', kind: 'remove' }], selMark: 0 },
  's04-off': { gate: G2, view: LEDGER2, marks: [{ region: SCRATCH, text: '', kind: 'remove' }, { region: REWORK, text: 'Say it the way Dario would, not as a list of rows.', kind: 'rework' }] },
  's05-start': { gate: G2 },
  's05-typed': { gate: G2, view: { panelHome: true }, seedNotes: [{ id: 'gate', about: {}, text: "Mostly inbox, but calmer, and less chrome everywhere. Ledger's money strip somewhere for Dario." }], focusGate: true },
  's06-start': { gate: G3, scrollTo: 's02' },
  's06-answered': { gate: G3, view: { panelHome: true }, seedNotes: ANSWERS },
  's06-overview': { gate: G3, view: { panelHome: true, scrollTo: 'g-qs' }, seedNotes: ANSWERS },
  's06-ledger': { gate: G3, view: { ...proto('f0-05-ledger', 's02'), panelCard: true } },
  's07-start': { gate: G2, seed: 'file', view: { last: 'f0-06-thread|s02' } },
  's07-left': { gate: G2, seed: 'file', view: { last: 'f0-06-thread|s02', panelHome: true, left: true } },
  's07-folded': { gate: G2, seed: 'file', view: frames('f0-06-thread', 's02', 'f0-06-thread@s02-3'), flashOn: 'f0-06-thread@s02-3' },
  's07-panel': { gate: G2, seed: 'file', view: { ...frames('f0-06-thread', 's02', 'f0-06-thread@s02-3'), panelCard: true }, flashOn: 'f0-06-thread@s02-3' },
  's08-start': { gate: G2, seed: 'file' },
  's08-armed': { gate: G2, seed: 'file', view: { panelHome: true, left: true } },
  's08-submitted': { gate: G2, seed: 'file', submit: true, view: { panelHome: true } },
  's09-start': { gate: CAL },
  's09-pair': { gate: CAL, view: { card: { t: 'pair', pair: 'p01' } } },
  's09-picked': { gate: CAL, ...CAL3, view: { card: { t: 'pair', pair: 'p02' } } },
  's09-overview': { gate: CAL, ...CAL3, view: { last: 'pair:p02', panelHome: true } },
  's09-reason': { gate: CAL, ...CAL3, view: { card: { t: 'pair', pair: 'p04' } }, seedNotes: [...CAL3.seedNotes, { id: 'r-p04', about: { pair: 'p04', side: null, reason: true }, text: 'The edge detection saves a step on the train.' }] },
  's10-start': { gate: G2 },
  's10-across': { gate: G2, view: { card: { t: 'across', scn: 's02' } } },
  's10-picked': { gate: G2, view: { card: { t: 'across', scn: 's02' } } },
  's10-compare': { gate: G2, view: { card: { t: 'across', scn: 's02' } } },
  's12-start': { gate: G2, seed: 'file', readOnly: true },
  's12-pin': { gate: G2, seed: 'file', readOnly: true, view: LEDGER2, peekOn: 'f0-05-ledger@s02-2' },
  's12-gallery': { gate: G2, seed: 'file', readOnly: true, view: { card: { t: 'across', scn: 's02' } } },
  'edge-empty': { gate: G3 },
  'edge-nogate': { gate: G2, nogate: true },
  'edge-readonly': { gate: G2, seed: 'file', readOnly: true, view: { ...LEDGER2, panelCard: true } },
  'edge-signedout': { gate: G2, seed: 'file', readOnly: true },
  'edge-loadfail': { gate: G2, fail: 'load' },
  'edge-savefail': { gate: G2, seed: 'file', fail: 'save', view: { ...frames('f0-05-ledger', 's02', 'f0-05-ledger@s02-1'), panelCard: true, marking: true }, marks: [{ region: { x: 0.5, y: 0.955, w: 0, h: 0 }, text: 'The totals bar is the best thing at this gate.' }], flashMark: 0 },
  'edge-notsent': { gate: G2, seed: 'file', fail: 'send' },
  'edge-475': { gate: 'extreme' },
  // Not in the reference: a combine round (F2), made by scripts/fixture-lab.mjs from gate 3.
  'edge-combine': { gate: 'gate-3b' },
  'edge-combine-open': { gate: 'gate-3b', view: { card: { t: 'item', dir: 'mix-07-inbox', scn: 's02' } } },
  'edge-longnote': { gate: G2, seed: 'file', view: { panelHome: true, scrollTo: 'g-f0-05-ledger' }, seedNotes: [dirNote('f0-05-ledger', LONG_NOTE)] },
  'edge-longnote-open': { gate: G2, seed: 'file', view: { panelHome: true, scrollTo: 'g-f0-05-ledger' }, seedNotes: [dirNote('f0-05-ledger', LONG_NOTE)], longNote: 'open' },
  'edge-late': { gate: G1, seed: 'file', view: { card: { t: 'sketch', dir: 'f0-07-camera' }, panelCard: true }, seedNotes: [dirNote('f0-07-camera', 'One more thought: the camera is right for Zoë, just not as the front door.')] },
  'edge-longname': { gate: G1, view: { card: { t: 'sketch', dir: 'f0-04-longname' }, info: true } },
  'edge-questions': { gate: G3, view: { panelHome: true, scrollTo: 'g-qs' } },
  'edge-tie': { gate: G2, view: { card: { t: 'across', scn: 's02' } } },
};

export function stateFromHash(hash = location.hash) {
  const id = String(hash).replace(/^#/, '');
  return STATES[id] ? { id, ...STATES[id] } : null;
}
