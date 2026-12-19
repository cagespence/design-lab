// Build step 4 (the notes panel, questions, Submit): the panel from the count, with crops, numbers,
// edit, remove and Undo; questions with words, "You decide" and "Explore both", folding when
// answered; the filter for what has no words yet; Submit, and notes after Submit. Acceptance E1–E6
// and the checklist rows about the panel, by their #state hashes, then the same writing to disk.
//
//   GATE_BOARD_LAB=<a lab with handoff/> node test/step4.mjs
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER = resolve(HERE, '../../plugins/design-lab-v2/engine/template/tools/board.mjs');
const SRC_LAB = process.env.GATE_BOARD_LAB;
if (!SRC_LAB) { console.error('Set GATE_BOARD_LAB to the lab folder that holds handoff/.'); process.exit(2); }
const PORT = 4400 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;

const results = []; let failed = 0;
async function check(name, fn) {
  try { await fn(); results.push(`ok   ${name}`); }
  catch (e) { failed++; results.push(`FAIL ${name}\n     ${String(e.message).split('\n')[0]}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The fixture lab with gate 2 (storyboards, five questions) live and empty.
const lab = mkdtempSync(join(tmpdir(), 'gate-board-step4-'));
execFileSync('node', [join(HERE, '../scripts/fixture-lab.mjs'), join(SRC_LAB, 'handoff'), lab, '--live', 'gate-2']);
const fbFile = join(lab, 'stages/gates/gate-2.feedback.json');
const readFb = () => (existsSync(fbFile) ? JSON.parse(readFileSync(fbFile, 'utf8')) : null);
async function waitFb(pred, what) {
  for (let i = 0; i < 40; i++) { const d = readFb(); if (d && pred(d)) return d; await sleep(100); }
  throw new Error(`not on disk: ${what}`);
}

const server = spawn('node', [SERVER, '--lab', lab, '--port', String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok) => server.stdout.once('data', ok));
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));
const at = async (hash) => { await page.goto(`${BASE}/about:blank`); await page.goto(`${BASE}/${hash}`); await page.locator('.top, .scrim, .empty').first().waitFor(); await sleep(250); };
const T = (id) => page.getByTestId(id);
const home = () => T('home-panel');
const side = () => T('card-panel');
const headCount = async () => Number(await T('count').locator('[data-count=notes]').textContent());

try {
  // ---- The panel (E1, E2, D9) ----
  await check('rows 4 s01-words: words on four sketches, listed beside the grid, counts on their tiles', async () => {
    await at('#s01-words');
    assert(await home().isVisible(), 'panel beside the grid');
    assert(await home().locator('[data-note]').count() === 4, 'four notes');
    assert(await page.locator('.grid .tile .cnt').count() === 4, 'counts on four tiles');
    assert(await headCount() === 4, 'header count 4');
  });

  await check('D9 the whole-gate note sits at the top of the panel (rows 39/40 s05)', async () => {
    await at('#s05-typed');
    const first = home().locator('.grp').first();
    assert((await first.textContent()).startsWith('The whole gate'), 'first group');
    assert((await page.getByLabel('Note on the whole gate').inputValue()).startsWith('Mostly inbox'), 'its words');
    assert(await page.evaluate(() => document.activeElement?.dataset.nid) === 'gate', 'focused');
    assert(await headCount() === 1, 'the gate note counts (E2)');
  });

  await check('rows 88 + E1 s02-count: the count in the card bar opens the panel beside the card, the questions\' count beside it', async () => {
    await at('#s02-monday');
    assert(await side().count() === 0, 'closed');
    assert(/to answer/.test(await T('card-count').locator('[data-count=questions]').textContent()), 'questions count beside');
    await T('card-count').click();
    assert(await side().isVisible(), 'panel beside the card');
    assert(await page.locator('.rail').count() === 0, 'no rail (D39)');
  });

  await check('row 21 s02-panel: this direction\'s questions and notes, and a field for a note on this scenario', async () => {
    await at('#s02-panel');
    assert(await side().locator('[data-testid=question]').count() >= 1, 'its questions');
    assert(await side().locator('[data-note]').count() === 1, 'its note');
    await T('foot-note').fill('The empty inbox is calm.');
    await T('foot-note').press('Enter');
    assert(await side().locator('[data-note]').count() === 2, 'the footer note is listed');
    assert((await T('foot-note').inputValue()) === '', 'the field clears');
    assert((await side().locator('[data-note]').last().getAttribute('data-level')) === 'scenario', 'on this scenario');
  });

  await check('rows 47/48 + E2 s07-panel: numbers match the marks, what each is on, a crop, editable and removable', async () => {
    await at('#s07-panel');
    const nums = await side().locator('[data-note] .num').allTextContents();
    const pins = await page.locator('[data-testid=pin]').allTextContents();
    assert(pins.length >= 1 && pins.every((p) => nums.includes(p)), `pins ${pins} are in the panel ${nums}`);
    const flashed = page.locator('[data-testid=pin].flash');
    assert(await flashed.count() === 1, 'the saved note flashed on its frame');
    const marked = side().locator('[data-note]').filter({ has: page.locator('.num') }).first();
    assert(await marked.locator('[data-testid=crop-go]').count() === 1, 'a crop');
    assert((await marked.locator('.on').textContent()).length > 0, 'says what it is on');
  });

  await check('E2 the header count adds up: every note with words, the gate note and scenario notes', async () => {
    await at('#s08-start');
    await T('count').click();
    const listed = await home().locator('[data-note]').count();
    const gate = (await page.getByLabel('Note on the whole gate').inputValue()).trim() ? 1 : 0;
    assert(await headCount() === listed + gate, `${await headCount()} = ${listed} + ${gate}`);
  });

  await check('E2 a note changed in the panel; removed with Undo bringing it back as it was', async () => {
    await at('#s07-panel');
    const n = side().locator('[data-note]').filter({ has: page.locator('.num') }).first();
    const id = await n.getAttribute('data-note');
    const num = await n.locator('.num').textContent();
    await n.locator('textarea').fill('Changed in the panel.');
    await n.locator('textarea').press('Enter');
    const pin = page.locator(`[data-testid=pin][data-nid=${id}]`);
    assert((await pin.getAttribute('aria-label')).includes('Changed in the panel.'), 'the mark has the new words');
    await n.getByTestId('note-remove').click();
    assert(await side().locator(`[data-note=${id}]`).count() === 0, 'removed');
    assert(await pin.count() === 0, 'its mark went too');
    assert((await T('toast').textContent()).includes(`Note ${num} deleted`), 'toast');
    await T('undo').click();
    assert(await side().locator(`[data-note=${id}]`).count() === 1, 'back');
    assert(await side().locator(`[data-note=${id}] .num`).textContent() === num, 'same number');
    assert(await pin.count() === 1, 'its mark is back');
  });

  await check('an emptied note goes when its field lets go (m15)', async () => {
    await at('#s01-words');
    const n = home().locator('[data-note]').first();
    await n.locator('textarea').fill('');
    await n.locator('textarea').press('Enter');
    assert(await home().locator('[data-note]').count() === 3, 'gone');
  });

  await check('a crop shows the note on its screen: the card opens on its frame, the note beside it', async () => {
    await at('#s08-start');
    await T('count').click();
    const n = home().locator('[data-note]').filter({ has: page.locator('[data-testid=crop-go]') }).filter({ has: page.locator('.num') }).first();
    const id = await n.getAttribute('data-note');
    await n.getByTestId('crop-go').click();
    assert(await T('card').isVisible(), 'card open');
    assert(await page.locator(`[data-testid=pin][data-nid=${id}]`).count() === 1, 'on its frame');
    assert(await side().locator(`[data-note=${id}]`).count() === 1, 'listed beside');
  });

  await check('All notes from the card opens every note beside the grid', async () => {
    await at('#s07-panel');
    await T('all-notes').click();
    assert(await T('card').count() === 0 && await home().isVisible(), 'home with the panel');
  });

  await check('rows 75/76 edge-longnote: a very long note clamped with Show all; open, it shows whole', async () => {
    await at('#edge-longnote');
    const n = home().locator('[data-note]').filter({ has: page.getByTestId('show-all') });
    assert(await n.count() === 1, 'Show all');
    assert(/Show all [\d,]+ words/.test(await n.getByTestId('show-all').textContent()), 'says how many words');
    const h0 = await n.locator('textarea').evaluate((e) => e.clientHeight);
    await n.getByTestId('show-all').click();
    const h1 = await n.locator('textarea').evaluate((e) => e.clientHeight);
    assert(h1 > h0 + 40, `expands ${h0} → ${h1}`);
    await at('#edge-longnote-open');
    assert((await page.getByTestId('show-all').textContent()) === 'Show less', 'open');
  });

  // ---- Questions (E3) ----
  await check('rows 43 + E3 s06-ledger: beside the card, its questions with answer fields, then its notes; never over the design', async () => {
    await at('#s06-ledger');
    const qs = side().locator('[data-testid=question]');
    assert(await qs.count() === 2, `the ledger's two questions, got ${await qs.count()}`);
    assert(await qs.first().locator('textarea').count() === 1, 'a field');
    assert(await qs.first().getByTestId('q-decide').count() === 1 && await qs.first().getByTestId('q-both').count() === 1, 'You decide, Explore both');
    const stage = await T('live-stage').boundingBox(); const p = await side().boundingBox();
    assert(p.x >= stage.x + stage.width, 'beside the design, not over it');
  });

  await check('E3 an answer in words folds to one line; a click opens it again', async () => {
    await at('#s06-ledger');
    const q = side().locator('[data-testid=question]').first();
    const qid = await q.getAttribute('data-q');
    await q.locator('textarea').fill('Only what waits on him.');
    await q.locator('textarea').press('Enter');
    const f = side().locator(`[data-q=${qid}]`);
    assert(await f.getAttribute('data-folded') === '', 'folded');
    assert((await f.textContent()).includes('Only what waits on him.'), 'one line with the answer');
    await f.locator('.qline').click();
    assert((await f.locator('textarea').inputValue()) === 'Only what waits on him.', 'open again');
  });

  await check('E3 "You decide" and "Explore both" are one click and fold; words replace a choice (m8)', async () => {
    await at('#s06-ledger');
    const q = side().locator('[data-testid=question]').nth(1);
    const qid = await q.getAttribute('data-q');
    await q.getByTestId('q-both').click();
    const f = side().locator(`[data-q=${qid}]`);
    assert(await f.getAttribute('data-folded') === '' && (await f.textContent()).includes('Explore both'), 'Explore both, folded');
    await f.locator('.qline').click();
    await f.locator('textarea').fill('Skip them, and say so.');
    await f.locator('textarea').press('Enter');
    assert((await side().locator(`[data-q=${qid}]`).textContent()).includes('Skip them'), 'words now');
    assert(!(await side().locator(`[data-q=${qid}]`).textContent()).includes('Explore both'), 'the choice went');
  });

  await check('rows 42/44 s06-answered, s06-overview: three answered fold to a line each in The judges ask', async () => {
    await at('#s06-answered');
    assert(await home().locator('[data-testid=question][data-folded]').count() === 3, 'three folded');
    assert(await home().locator('[data-testid=question]:not([data-folded])').count() === 5, 'five open');
    assert(/3 answered/.test(await T('count').textContent()), 'header says 3 answered');
    await at('#s06-overview');
    const top = await page.locator('#g-qs').evaluate((e) => e.getBoundingClientRect().top);
    assert(top < 200, `the questions in view (${top})`);
  });

  await check('row 78 edge-questions: every question in the home panel, each with what it is about', async () => {
    await at('#edge-questions');
    assert(await home().locator('[data-testid=question]').count() === 8, 'eight');
    assert(await home().locator('[data-testid=question] .qa').count() === 8, 'about lines');
  });

  await check('a question\'s direction opens that direction with the question in view beside it (m2)', async () => {
    await at('#edge-questions');
    const q = home().locator('[data-testid=question]').filter({ has: page.locator('.qa button') }).first();
    const qid = await q.getAttribute('data-q');
    await q.locator('.qa button').first().click();
    assert(await T('card').isVisible() && await side().isVisible(), 'card with panel');
    assert(await side().locator(`[data-q=${qid}]`).isVisible(), 'the question beside it');
  });

  // ---- What's left (E4) ----
  await check('rows 5 + E4 s01-left: the four sketches without words, each with a field; nothing fades', async () => {
    await at('#s01-left');
    assert((await T('left').textContent()).includes("What's left"), 'short, plain label');
    assert(await T('left').getAttribute('aria-pressed') === 'true', 'on');
    const ws = home().locator('.wl');
    assert(await ws.count() === 4, `four, got ${await ws.count()}`);
    assert(await ws.locator('textarea').count() === 4, 'a field each');
    const op = await page.locator('.grid .tile').evaluateAll((els) => els.map((e) => getComputedStyle(e).opacity));
    assert(op.every((o) => o === '1'), 'the grid does not fade');
  });

  await check('E4 a word on one: it stays in place with a tick, and the count drops', async () => {
    await at('#s01-left');
    const n0 = Number(await T('left-n').textContent());
    const w = home().locator('.wl').first();
    await w.locator('textarea').fill('Keep.');
    await w.locator('textarea').press('Enter');
    assert(await home().locator('.wl').count() === 4, 'the list holds still');
    assert(await w.getAttribute('data-done') === '', 'ticked');
    assert(Number(await T('left-n').textContent()) === n0 - 1, 'count drops');
    await T('left').click();
    assert(await home().locator('[data-note]').count() === 5, 'listed with the rest');
  });

  await check('rows 46/50 s07-left, s08-armed: what\'s left after coming back, and before submitting', async () => {
    await at('#s08-armed');
    assert(await home().locator('[data-testid=left-dirs], [data-testid=left-qs]').count() >= 1, 'something left');
    assert(await home().locator('[data-testid=left-qs] [data-testid=question]').count() === 4, 'four open questions (q3 answered)');
  });

  // ---- Submit (E5) ----
  await check('rows 101 + 51 + E5 s08-submit: Submit at any point; the board says it was sent and more can be added', async () => {
    await at('#s08-start');
    await T('submit').click();
    await T('submitted').waitFor();
    await T('count').click();
    assert((await T('sent').textContent()).includes('You can still add notes'), 'says more can still be added');
  });

  await check('E5 after Submit: a new note is marked added, a changed one keeps the words that were sent', async () => {
    await at('#s08-submitted');
    const n = home().locator('[data-note]').first();
    const was = await n.locator('textarea').inputValue();
    await n.locator('textarea').fill(`${was} And one more thing.`);
    await n.locator('textarea').press('Enter');
    const late = home().locator(`[data-note=${await n.getAttribute('data-note')}] [data-testid=late]`);
    assert((await late.textContent()).includes('Changed after you submitted'), 'changed');
    assert((await late.textContent()).includes(`sent as “${was}”`), 'the sent words kept');
    await page.getByLabel('Note on the whole gate').click();
    await at('#edge-late');
    assert((await side().getByTestId('late').last().textContent()).startsWith('Added after you submitted'), 'row 80 edge-late: added');
  });

  // ---- Errors and read only ----
  await check('row 72 edge-savefail: a note that did not save says so beside it, with Try again', async () => {
    await at('#edge-savefail');
    await T('note-failed').first().waitFor({ timeout: 4000 });
    assert((await T('note-failed').first().textContent()).includes('Try again'), 'retry beside it');
  });

  await check('row 73 edge-notsent: Submit with no connection: a not-sent banner', async () => {
    await at('#edge-notsent');
    await T('save-error').waitFor({ timeout: 4000 });
    assert((await T('save-error').textContent()).startsWith('Not sent'), 'not sent');
  });

  await check('rows 64/66/69 read only: no Submit, no fields, no filter; a number opens a peek', async () => {
    await at('#s12-start');
    assert(await T('submit').count() === 0, 'no Submit');
    await T('count').click();
    assert(await home().locator('textarea').count() === 0, 'no fields');
    assert(await T('left').count() === 0, 'no What\'s left');
    await at('#s12-pin');
    assert(await T('peek').isVisible(), 'a peek of the note');
    await at('#edge-readonly');
    assert(await side().isVisible() && await T('foot-note').count() === 0, 'card panel, no field');
  });

  // ---- On disk ----
  await check('on disk: a scenario note, an answer with its question, a choice, the gate note', async () => {
    await page.goto(BASE); await page.locator('.grid .tile').first().waitFor();
    await T('count').click();
    await page.getByLabel('Note on the whole gate').fill('Calmer, please.');
    const q = home().locator('[data-testid=question]').first();
    const qid = await q.getAttribute('data-q');
    await q.locator('textarea').fill('Yes, the whole week.');
    await q.locator('textarea').press('Enter');
    const q2 = home().locator('[data-testid=question]:not([data-folded])').first();
    const qid2 = await q2.getAttribute('data-q');
    await q2.getByTestId('q-decide').click();
    await page.locator('.grid .tile .th').first().click();
    await T('card-count').click();
    await T('foot-note').fill('This scenario reads well.');
    await T('foot-note').press('Enter');
    const d = await waitFb((x) => x.notes.length >= 4, 'four notes');
    const a = d.notes.find((n) => n.id === `a-${qid}`);
    assert(a && a.text === 'Yes, the whole week.' && a.about.question === qid && a.question && a.choice === null, `answer ${JSON.stringify(a)}`);
    const b = d.notes.find((n) => n.id === `a-${qid2}`);
    assert(b && b.choice === 'decide', `choice ${JSON.stringify(b)}`);
    assert(d.notes.find((n) => n.id === 'gate')?.text === 'Calmer, please.', 'gate note');
    const s = d.notes.find((n) => n.text === 'This scenario reads well.');
    assert(s && s.about.direction && s.about.scenario && !s.number, `scenario note ${JSON.stringify(s?.about)}`);
  });

  await check('no page errors', async () => assert(!errors.length, errors.slice(0, 3).join(' | ')));
} finally {
  await browser.close();
  server.kill();
  rmSync(lab, { recursive: true, force: true });
}
console.log(results.join('\n'));
console.log(failed ? `\n${failed} failed` : `\nall ${results.length} passed`);
process.exit(failed ? 1 : 0);
