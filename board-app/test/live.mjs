// The live loop: notes that say what became of them, rounds, rules, versions side by side, and the
// buttons that go on to the next step (docs/LIVE.md, "The board").
//
//   node test/live.mjs          (run `npm run build` first; SHOTS=<folder> also saves pictures)
//
// It builds three throwaway labs (first ideas, the live prototype, an older gate) and plays the lab's
// part itself with tools/live-core.mjs: hearing notes, landing rounds, making versions to compare.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import * as core from '../../plugins/design-lab/engine/template/tools/live-core.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ENGINE = join(REPO, 'plugins/design-lab/engine');
const SERVER = process.env.BOARD_SERVER ?? join(ENGINE, 'template/tools/board.mjs');
const APP = process.env.BOARD_APP_DIR ? ['--app', process.env.BOARD_APP_DIR] : [];
const SHOTS = process.env.SHOTS ?? null;
const results = []; let failed = 0;
async function check(name, fn) {
  const t = Date.now();
  try { await fn(); results.push(`ok   ${name} (${Date.now() - t} ms)`); }
  catch (e) { failed++; results.push(`FAIL ${name}\n     ${String(e.message).split('\n').slice(0, 3).join(' ')}`); if (SHOTS) for (const [i, p] of pages.entries()) await p.screenshot({ path: join(SHOTS, `fail-${failed}-${i}.png`) }).catch(() => {}); }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, what, ms = 4000) {
  const end = Date.now() + ms;
  for (;;) { try { if (await fn()) return; } catch { /* retry */ } if (Date.now() > end) throw new Error(`timed out: ${what}`); await sleep(40); }
}
const pages = [], servers = [], labs = [], errors = [];
const browser = await chromium.launch();

/* ---- a lab ---- */
function makeLab(name) {
  const lab = mkdtempSync(join(tmpdir(), 'design-lab-live-'));
  labs.push(lab);
  execFileSync(process.execPath, [join(ENGINE, 'bin/lab.mjs'), 'init', lab, '--name', name, '--no-git']);
  // The hand-written gate stays as it is: nothing here has the folders gate.mjs would read it again from.
  rmSync(join(lab, 'tools/gate.mjs'), { force: true });
  return lab;
}
const write = (lab, p, s) => { mkdirSync(dirname(join(lab, p)), { recursive: true }); writeFileSync(join(lab, p), s); };
async function serve(lab) {
  const port = 5600 + Math.floor(Math.random() * 3000);
  const s = spawn(process.execPath, [SERVER, '--lab', lab, '--port', String(port), ...APP], { stdio: ['ignore', 'pipe', 'pipe'] });
  servers.push(s);
  await new Promise((ok, no) => { s.stdout.once('data', ok); s.once('exit', (c) => no(new Error(`server exited ${c}`))); });
  return `http://127.0.0.1:${port}`;
}
async function open(base, { w = 1440, h = 900, dark = false, touch = false, path = '' } = {}) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: 'reduce', colorScheme: dark ? 'dark' : 'light', ...(touch ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}) });
  page.setDefaultTimeout(5000);
  page.on('pageerror', (e) => errors.push(e.message));
  pages.push(page);
  await page.goto(base + path);
  return page;
}
const shot = async (page, name) => { if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await sleep(250); await page.screenshot({ path: join(SHOTS, `${name}.png`) }); } };
const feedback = (lab, g) => { const p = join(lab, `stages/gates/${g}.feedback.json`); return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : { notes: [], picks: [] }; };
// Someone is listening, for as long as the test runs.
const hear = (lab, g, on = true) => write(lab, `stages/live/${g}/listening.json`, JSON.stringify({ at: new Date(Date.now() + (on ? 3600e3 : -3600e3)).toISOString() }));

/* ---- the prototype: an approvals inbox, in the version its words say ---- */
const proto = ({ approve = 'Approve', badge = '', note = true, accent = '#1f6f54', bulk = false, title = 'Approvals' } = {}) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><style>
  *{box-sizing:border-box} body{margin:0;font:15px/1.45 system-ui;color:#1d2321;background:#f7f8f6} header{position:sticky;top:0;display:flex;align-items:center;gap:12px;padding:18px 28px;background:#fff;border-bottom:1px solid #e3e6e2}
  h1{font-size:20px;margin:0} main{max-width:820px;margin:0 auto;padding:20px 28px 60px} .row{display:grid;grid-template-columns:1fr auto auto;gap:18px;align-items:center;padding:16px 4px;border-bottom:1px solid #e3e6e2} .row small{display:block;color:#6b746f}
  button{font:600 14px system-ui;padding:9px 16px;border:0;border-radius:8px;background:${accent};color:#fff} .sum{font-variant-numeric:tabular-nums} .b{padding:2px 8px;border-radius:9px;background:#fde8c8;font-size:12px}
</style></head><body><header><h1></h1>${badge ? `<span class="b" id="badge">${badge}</span>` : ''}${bulk ? '<button id="all" style="margin-left:auto">Approve all 24</button>' : ''}</header><main id="list"></main><script>{
  const people=['Ines Marić','Tom Okafor','Lena Brandt','Sam Rivera','Noor Haddad','Karel Novák'];
  const screens={'s01-inbox':['Waiting for you',24],'s01-one':['Travel, Ines Marić',3],'s01-done':['Approved today',5]};
  let data='typical';
  const draw=()=>{const k=(location.hash||'#s01-inbox').slice(1);const [t,n]=screens[k]||screens['s01-inbox'];document.querySelector('h1').textContent=t;document.body.dataset.screen=k;
    document.getElementById('list').innerHTML=Array.from({length:data==='empty'?0:n},(_,i)=>'<div class="row"><div>'+people[i%6]+${note ? "'<small>Travel, '+(i+2)+' receipts</small>'" : "''"}+'</div><span class="sum">€'+(40+i*13)+'.00</span><button id="go-'+i+'">${approve}</button></div>').join('')||'<p>Nothing waiting.</p>';};
  window.gateScreen=()=>location.hash||'#s01-inbox';window.gateApplyScreen=(s)=>{location.hash=s;draw()};
  window.gateDataProfiles=()=>[{id:'typical',label:'Typical'},{id:'empty',label:'Empty'}];window.gateDataProfile=()=>data;window.gateSetDataProfile=(p)=>{data=p;draw()};
  addEventListener('hashchange',draw);document.getElementById('list').addEventListener('click',(e)=>{if(e.target.matches('button'))location.hash='s01-one'});draw();}
</script></body></html>`;

const shooter = await browser.newPage({ viewport: { width: 1200, height: 760 } });
const STATES = [['s01-inbox', 'What is waiting'], ['s01-one', 'One request'], ['s01-done', 'Approved']];
async function design(lab, dir, v = {}) {
  write(lab, `${dir}/app/index.html`, proto(v));
  mkdirSync(join(lab, dir, 'captures'), { recursive: true });
  const states = [];
  for (const [id, caption] of STATES) {
    await shooter.setContent(proto(v).replace("(location.hash||'#s01-inbox')", `('#${id}')`));
    await shooter.screenshot({ path: join(lab, dir, 'captures', `${id}.png`) });
    states.push({ id, caption, scenario: 's01', hash: `#${id}`, file: `${dir}/captures/${id}.png` });
  }
  write(lab, `${dir}/captures/manifest.json`, JSON.stringify(states));
}

/* ---- the live prototype ---- */
const L = makeLab('Expenses'), G = 'gate-live', D = 'main', DIR = 'stages/sculpt/main';
const lead = (fn) => core.update(L, G, fn);
const live = () => core.readLive(L, G);
await design(L, DIR);
write(L, `board/gates/${G}/gate.json`, JSON.stringify({
  gate_id: G, lab_name: 'Expenses', stage: 'sculpt', status: 'live', published_at: '2026-12-20T10:00:00Z', revision: 1, title: 'The prototype', live: { mode: 'rounds' },
  scenarios: [{ id: 's01', person: 'Ines', goal: 'Clear the inbox' }],
  items: [{
    kind: 'direction', id: D, name: 'Inbox first', one_liner: 'Everything waiting for you, in one list.', recommended: false, prototype: `${DIR}/app/index.html`,
    prototype_starts: STATES.map(([id, caption]) => ({ hash: `#${id}`, caption, scenario: 's01' })),
    frames: STATES.map(([id, caption], i) => ({ id, src: `${DIR}/captures/${id}.png`, scenario: 's01', step: i + 1, caption, key: true })), images: [],
  }],
}));
core.update(L, G, (l, put) => { l.targets.push({ id: D, name: 'Inbox first', dir: DIR }); core.addRound(l, put, { kind: 'start', title: 'Where it started', from: { [D]: DIR } }); }, { create: () => core.newLive(G, 'rounds') });
hear(L, G);
// The lab lands a round: a new version, and what became of the entries it was for.
async function land({ v, title, changed, entries = [], screens = ['s01-inbox'], kind = 'change', by }) {
  const work = `stages/live/${G}/work/next-${Math.random().toString(36).slice(2)}`;
  await design(L, work, v);
  return lead((l, put) => {
    const r = core.addRound(l, put, { kind, title, changed, entries, screens: { [D]: screens }, from: { [D]: work }, ...(by ? { by } : {}) });
    for (const id of entries) Object.assign(core.entryOf(l, id), { status: 'done', round: r.id, changed: core.entryOf(l, id).changed.length ? core.entryOf(l, id).changed : changed, done_at: core.nowIso() });
    return r.id;
  });
}
const entry = (f) => lead((l) => core.addEntry(l, { target: D, ...f }).id);
const notes = () => feedback(L, G).notes;

try {
  const base = await serve(L);
  const page = await open(base);
  const T = (id) => page.getByTestId(id);
  const inside = () => page.frameLocator('[data-testid="proto"]');
  const say = async (text) => { await T('foot-note').fill(text); await page.keyboard.press('Enter'); };
  const noteId = async (text) => { let n; await waitFor(() => (n = notes().find((x) => x.text === text)), `saved: ${text}`); return n.id; };
  const loopOf = (id) => page.locator(`.note[data-note="${id}"]`).getByTestId('note-loop');
  const toast = () => T('toast');

  await check('the prototype opens with "Listening" beside where you are and no Submit', async () => {
    await T('card').waitFor(); await inside().locator('#go-0').waitFor();
    await waitFor(async () => (await T('presence').textContent()) === 'Listening', 'listening');
    assert(await T('submit').count() === 0, 'no Submit here');
    assert(await T('approve').textContent().then((t) => t.startsWith('Approve the flow')), 'Approve the flow');
    assert(!/Standout|Recommended/i.test(await page.locator('body').textContent()), 'nothing recommended');
    await shot(page, 'open-1440');
  });

  let n1, e1;
  await check('nothing listening: the board says the notes are kept and how to go on, and takes it back by itself', async () => {
    hear(L, G, false); lead((l) => { l.targets[0].name = 'Inbox first '; });
    await waitFor(async () => /Notes are saved.*design-lab:run/.test(await T('presence').textContent()), 'says so');
    await shot(page, 'not-listening-1440');
    await T('presence').click();
    assert(/say “continue”/.test(await page.locator('.pres-pop').textContent()), 'both ways to go on');
    await page.keyboard.press('Escape');
    hear(L, G); lead((l) => { l.targets[0].name = 'Inbox first'; });
    await waitFor(async () => (await T('presence').textContent()) === 'Listening', 'listening again');
  });

  await check('a note says what was heard, that it is being built, and what changed', async () => {
    if (!await T('notes-panel').count()) await T('card-count').click();
    await say('Approving takes too many steps');
    n1 = await noteId('Approving takes too many steps');
    await waitFor(async () => /Up next/.test(await page.locator(`[data-note="${n1}"]`).first().textContent()), 'waits to be read');
    lead((l) => { l.reading[n1] = { hash: 'x', at: core.nowIso() }; });
    await waitFor(async () => (await T('presence').textContent()) === 'Reading your note', 'reading');
    e1 = entry({ notes: [n1], said: 'Approving takes too many steps', heard: 'Approve from the list, in one tap.', status: 'building', assumed: 'Undo stays for ten seconds, so there is no “Are you sure?”.' });
    lead((l) => { l.reading = {}; l.open_round = { id: 'r01', kind: 'change', entries: [e1], targets: [D] }; });
    await waitFor(async () => (await T('presence').textContent()) === 'Building: “Approving takes too many steps”', 'building');
    await waitFor(async () => /Heard: Approve from the list, in one tap\..*Building/.test(await loopOf(n1).textContent()), 'heard, on the note');
    lead((l) => { l.open_round = null; });
  });

  await check('a round lands: the design changes in place, on the same screen, data and scroll, and a toast says so', async () => {
    await inside().locator('body').evaluate(() => { location.hash = '#s01-done'; });
    await page.waitForTimeout(80);
    await inside().locator('body').evaluate(() => { location.hash = '#s01-inbox'; });
    await waitFor(async () => (await inside().locator('.row').count()) === 24, 'the long list');
    await inside().locator('body').evaluate(() => scrollTo(0, 420));
    await land({ v: { approve: 'Approve now' }, title: 'One-tap approve', changed: ['Approve is on every row of the list'], entries: [e1] });
    await waitFor(async () => (await toast().textContent()).startsWith('Round 1: One-tap approve'), 'the toast');
    await waitFor(async () => (await inside().locator('#go-0').textContent()) === 'Approve now', 'the new version');
    const at = await inside().locator('body').evaluate(() => ({ y: scrollY, s: document.body.dataset.screen }));
    assert(at.s === 's01-inbox' && Math.abs(at.y - 420) < 3, `kept the place: ${JSON.stringify(at)}`);
    await waitFor(async () => (await T('proto').count()) === 1 && (await T('proto-next').count()) === 0, 'one frame left');
    await waitFor(async () => /Changed.*Round 1.*Approve is on every row.*Assumed: Undo stays/.test(await loopOf(n1).textContent()), 'the note says what changed');
    await shot(page, 'round-landed-1440');
  });

  await check('"See what changed" flips the two versions in place, with keys, saying which one shows', async () => {
    await toast().getByText('See what changed').click();
    await T('flipbar').waitFor();
    assert(await T('flipbar').getAttribute('data-now') === 'after', 'starts at after');
    await page.keyboard.press('[');
    await waitFor(async () => (await inside().locator('#go-0').textContent()) === 'Approve', 'before');
    assert(await page.locator('.seg [aria-checked="true"]').textContent() === 'Before', 'says Before');
    const y = await inside().locator('body').evaluate(() => scrollY);
    assert(Math.abs(y - 420) < 3, `same scroll, not ${y}`);
    await page.keyboard.press('ArrowRight');
    await waitFor(async () => (await inside().locator('#go-0').textContent()) === 'Approve now', 'after');
    const [st, fb] = [await page.locator('.live-box').boundingBox(), await T('flipbar').boundingBox()];
    assert(fb.y >= st.y + st.height, 'the bar has its own row and never covers the design');
    await shot(page, 'before-after-1440');
    await page.keyboard.press('Escape');
    await waitFor(async () => (await T('flipbar').count()) === 0, 'Esc puts it away');
  });

  await check('Undo takes a round out and can be taken back; the note says so', async () => {
    await loopOf(n1).getByTestId('entry-undo').click();
    await waitFor(async () => /Round 1 undone/.test(await toast().textContent()), 'said');
    await waitFor(async () => (await inside().locator('#go-0').textContent()) === 'Approve', 'as before');
    await waitFor(async () => /Undone/.test(await loopOf(n1).textContent()), 'on the note');
    await toast().getByText('Bring it back').click();
    await waitFor(async () => (await inside().locator('#go-0').textContent()) === 'Approve now', 'and back');
  });

  await check('one note can hold several things; a repeat, an answer and what could not be done each read plainly', async () => {
    await say('Same badge again. Why euros first? And print it');
    const n = await noteId('Same badge again. Why euros first? And print it');
    const rule = core.updateRules(L, (d) => core.addRule(d, { text: 'No badges next to titles', said: 'I never want badges there' }).id);
    const a = entry({ notes: [n], said: 'Same badge again.', heard: 'No badges next to titles, anywhere.', rule, repeat_of: e1, places: 4, reach: 'everywhere' });
    entry({ notes: [n], said: 'Why euros first?', heard: 'You want to know why amounts lead.', status: 'answered', answer: 'People scan amounts to spot what looks odd.' });
    entry({ notes: [n], said: 'And print it', heard: 'A printed list.', status: 'blocked', why_blocked: 'Printing needs a paper size. Which one do you use?' });
    const id = await land({ v: { approve: 'Approve now', note: false }, title: 'Badges gone', changed: ['The badge beside each title is gone'], entries: [a] });
    core.updateRules(L, (d) => { d.rules[0].applied.push({ gate: G, round: id, places: 4 }); d.rules[0].repeats = 1; });
    await waitFor(async () => (await loopOf(n).getByTestId('entry').count()) === 3, 'three entries');
    await waitFor(async () => (await loopOf(n).textContent()).includes("You'd said this before. Fixed in 4 places."), 'the repeat');
    const t = await loopOf(n).textContent();
    assert(/Answered.*spot what looks odd/.test(t) && /Couldn't do this.*paper size/.test(t), 'answer and blocked');
    await shot(page, 'notes-1440');
  });

  await check('what the lab raised itself is there too, in plain words', async () => {
    entry({ source: 'fresh_eyes', heard: 'The amount and the button are far apart on a wide screen.' });
    entry({ source: 'tool:claude-design', heard: 'Rows are a little taller.', status: 'answered', answer: 'Kept.' });
    await waitFor(async () => /From the lab.*From Claude design.*A fresh look at it/.test(await T('lab-raised').textContent()), 'both');
  });

  await check('what came from the chat and from the step before is listed like the rest, with why something went', async () => {
    const at = core.nowIso(), p = join(L, `stages/gates/${G}.feedback.json`), doc = feedback(L, G);
    const add = [{ id: 'chat-1', from: 'chat', about: {}, kind: 'note', text: 'Said in the chat', written_at: at, updated_at: at },
      { id: 'chat-2', from: 'gate-1', about: { direction: D, frame: 'idea-1@sketch', region: { x: 0.1, y: 0.1, w: 0.3, h: 0.2 } }, kind: 'keep', text: 'Keep this list', written_at: at, updated_at: at }];
    writeFileSync(p, JSON.stringify({ ...doc, notes: [...doc.notes, ...add], saved_at: at }));
    entry({ notes: ['chat-1'], said: 'Said in the chat', heard: 'Quieter rows.', status: 'undone', why_blocked: 'You changed your mind: what you said later takes its place.' });
    entry({ notes: ['chat-2'], heard: 'Keep the list.', repeat_of: 'gate-1:e3', status: 'answered' });
    entry({ from: 'gate-1:e3', said: 'Names before amounts', heard: 'Names come first.', status: 'queued' });
    await waitFor(async () => /Heard: Quieter rows\..*Undone.*You changed your mind/.test(await loopOf('chat-1').textContent()), 'why it went');
    await waitFor(async () => /You'd said this before\./.test(await loopOf('chat-2').textContent()), 'the carried note');
    await waitFor(async () => /You said earlier.*Names before amounts.*Up next/.test(await T('said-before').textContent()), 'from the step before');
    const all = await T('notes-panel').innerText();
    assert(!/undefined|null|NaN|gate-1|chat-\d|\be\d+\b|\br\d\d\b/.test(all), `no ids: ${all.match(/.*(undefined|null|NaN|gate-1|chat-\d|\be\d+\b|\br\d\d\b).*/)?.[0]}`);
    await T('said-before').scrollIntoViewIfNeeded();
    await shot(page, 'carried-1440');
  });

  await check('"Not what I meant" sends a note back with a word or two, or none', async () => {
    const b = page.locator('[data-testid="entry"]', { hasText: 'You want to know why amounts lead' });
    await b.getByTestId('entry-wrong').click();
    await T('wrong-words').fill('I want names first');
    await page.keyboard.press('Enter');
    await waitFor(() => live().actions.some((a) => a.type === 'not_that' && a.words === 'I want names first'), 'sent');
    await waitFor(async () => /Not what you meant/.test(await b.textContent()), 'and said on the note');
  });

  await check('rounds: newest first, with going back, and undone ones marked', async () => {
    await T('tab-rounds').click();
    const names = () => page.locator('[data-testid="round"] .rd-h > b').allTextContents();
    await waitFor(async () => (await names())[0] === 'Badges gone', 'newest first');
    assert((await names()).at(-1) === 'Where it started', 'down to the start');
    await page.locator('[data-testid="round"]', { hasText: 'Where it started' }).getByTestId('round-restore').click();
    await waitFor(async () => (await inside().locator('#go-0').textContent()) === 'Approve', 'the first version');
    await waitFor(async () => (await page.locator('[data-testid="round"][data-undone]').count()) >= 1, 'undone is marked');
    await shot(page, 'rounds-1440');
    await toast().getByText('Undo').click();
    await waitFor(async () => (await inside().locator('#go-0').textContent()) === 'Approve now', 'taken back');
  });

  await check('rules: what was said, where it holds, and Turn off with a way back', async () => {
    await T('tab-rules').click();
    await waitFor(async () => /No badges next to titles.*Applied: 4 places in Round \d+, Badges gone/.test(await T('rule').textContent()), 'the rule and where');
    await T('rule-off').click();
    await waitFor(async () => /Off/.test(await T('rule').textContent()), 'off');
    await toast().getByText('Undo').click();
    await waitFor(async () => (await T('rule-off').count()) === 1, 'on again');
    assert(core.readRules(L).rules[0].on && !live().actions.some((a) => a.type === 'rule_off'), 'the lab never heard of it');
    await shot(page, 'rules-1440');
    await T('tab-notes').click();
  });

  /* two versions to choose between */
  async function offer(question, opts, state = 's01-inbox') {
    const out = [];
    for (const [key, name, gives_up, v] of opts) { const dir = `stages/live/${G}/options/${Math.random().toString(36).slice(2)}/${key}`; await design(L, dir, v); out.push({ key, name, gives_up, dir, changed: [name], changed_screens: [state] }); }
    return lead((l) => { const e = core.addEntry(l, { target: D, heard: question, status: 'choose' }), id = core.nextId(l, 'option', 'o'); e.option = id; l.options.push({ id, entry: e.id, target: D, question, state, options: out, base: core.versionRound(l, D).id, status: 'ready', choice: null, words: null }); return id; });
  }
  let set1;
  await check('versions to compare show in place under the design, and say what each gives up', async () => {
    await inside().locator('body').evaluate(() => scrollTo(0, 300));
    set1 = await offer('How should approving many at once work?', [['a', 'One button', 'Checking each one', { approve: 'Approve now', bulk: true }], ['b', 'Tick, then approve', 'A little speed', { approve: 'Tick' }]]);
    await T('flipbar').waitFor();
    assert(/How should approving many/.test(await T('flipbar').textContent()) && await T('flipbar').getAttribute('data-now') === 'now', 'the question, at Now');
    await page.locator('.seg [data-key="a"]').click();
    await inside().locator('#all').waitFor();
    assert(await T('flip-sub').textContent() === 'Gives up: checking each one', await T('flip-sub').textContent());
    assert(Math.abs(await inside().locator('body').evaluate(() => scrollY) - 300) < 3, 'same place');
    await shot(page, 'options-1440');
  });

  await check('a note written on a version says which one', async () => {
    await say('This one feels risky');
    await noteId('This one feels risky');
    const o = notes().find((n) => n.text === 'This one feels risky').about.option;
    assert(o?.set === set1 && o.key === 'a', JSON.stringify(o));
  });

  await check('a round that lands meanwhile leaves the comparison and a note being typed alone', async () => {
    await page.keyboard.press('Escape');
    await waitFor(async () => (await T('flipbar').count()) === 0, 'put away');
    await T('to-compare').waitFor();
    await T('comment').click();
    await T('hit').click({ position: { x: 300, y: 300 } });
    const field = page.locator('.notecard textarea');
    await field.fill('Half a thou');
    await land({ v: { approve: 'Approve', accent: '#5b3df0' }, title: 'Calmer buttons', changed: ['Buttons are one colour'] });
    await sleep(500);
    assert(await field.inputValue() === 'Half a thou', 'the words are still there');
    assert(await inside().locator('#go-0').textContent() === 'Approve now', 'the design has not moved under the note');
    await field.fill('Half a thought, finished');
    await page.keyboard.press('Enter');
    await waitFor(async () => (await inside().locator('#go-0').textContent()) === 'Approve', 'then the new version shows');
  });

  await check('the note open at its mark says what became of it too', async () => {
    const id = await noteId('Half a thought, finished');
    entry({ notes: [id], heard: 'Leave the rows as they are.', status: 'answered', answer: 'They stay.' });
    if (await T('notecard').count()) await page.keyboard.press('Escape');
    await T('pin').first().click();
    await waitFor(async () => /Heard: Leave the rows.*Answered.*They stay\./.test(await T('notecard').getByTestId('note-loop').textContent()), 'on the card');
    await shot(page, 'note-card-1440');
    await page.keyboard.press('Escape');
    if (await T('notecard').count()) await page.keyboard.press('Escape');
  });

  await check('"1 to compare" brings them back; "Use this" with a few words goes to the lab', async () => {
    if (await T('hit').count()) await T('comment').click();
    await T('to-compare').click();
    await T('flipbar').waitFor();
    await page.locator('.seg [data-key="b"]').click();
    await T('flip-words').fill('keep the total in view');
    await T('flip-use').click();
    await waitFor(() => { const a = live().actions.findLast((x) => x.type === 'choose'); return a?.choice === 'b' && a.words === 'keep the total in view'; }, 'chosen');
    await waitFor(async () => (await T('flipbar').count()) === 0 && (await T('to-compare').count()) === 0, 'nothing left to compare');
    await waitFor(async () => /“Tick, then approve” is next, with your change/.test(await toast().textContent()), 'said');
  });

  await check('a version used as it is goes in at once, and Undo takes it out', async () => {
    lead((l) => { l.entries.filter((e) => e.status === 'queued').forEach((e) => { e.status = 'answered'; }); });
    await offer('Where does the total go?', [['a', 'On top', 'A row', { approve: 'Total on top' }]]);
    await T('flipbar').waitFor();
    await page.locator('.seg [data-key="a"]').click();
    await T('flip-use').click();
    await waitFor(async () => /Using “On top”/.test(await toast().textContent()), 'said');
    await waitFor(async () => (await inside().locator('#go-0').textContent()) === 'Total on top', 'in place');
    await toast().getByText('Undo').click();
    await waitFor(async () => (await inside().locator('#go-0').textContent()) === 'Approve', 'and out');
  });

  await check('it stays readable at 1024, in the dark and on a phone', async () => {
    const set = await offer('How dense should the list be?', [['a', 'Roomy', 'Seeing more at once', { approve: 'Go' }], ['b', 'Tight', 'Room to breathe', { approve: 'OK' }]]);
    const small = await open(base, { w: 1024, h: 768, dark: true });
    await small.getByTestId('flipbar').waitFor();
    const fits = (p) => p.evaluate(() => {
      const out = [], all = [...document.querySelectorAll('.top .isl, .top .pres, .flipbar, .flipbar > *, .dock .isl')].map((e) => [e.className, e.getBoundingClientRect()]).filter(([, r]) => r.width);
      for (const [c, r] of all) if (r.left < -1 || r.right > innerWidth + 1) out.push(`${c} is cut off`);
      const rows = [...document.querySelectorAll('.top .isl, .top .pres')].map((e) => [e.className || e.tagName, e.getBoundingClientRect()]).filter(([, r]) => r.width);
      rows.forEach(([a, x], i) => rows.slice(i + 1).forEach(([b, y]) => { if (x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1 && !a.includes(b)) out.push(`${a} over ${b}`); }));
      return out;
    });
    await sleep(300);
    await shot(small, 'options-1024-dark');
    await small.getByTestId('card-count').click(); await small.getByTestId('note-loop').first().waitFor(); await shot(small, 'notes-1024-dark');
    const cut = await small.locator('.seg > button').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).length);
    assert(!cut && !(await fits(small)).length, `1024 beside the notes: ${cut} names cut, ${(await fits(small)).join('; ')}`); await small.getByTestId('card-count').click();
    assert(!(await fits(small)).length, `1024: ${(await fits(small)).join('; ')}`);
    const ph = await open(base, { w: 390, h: 844, touch: true });
    await ph.getByTestId('flipbar').waitFor();
    await sleep(300);
    await shot(ph, 'options-390');
    assert(!(await fits(ph)).length, `390: ${(await fits(ph)).join('; ')}`);
    await ph.locator('.seg [data-key="a"]').tap();
    await waitFor(async () => (await ph.frameLocator('[data-testid="proto"]').locator('#go-0').textContent()) === 'Go', 'flips on a phone');
    await ph.getByTestId('flip-close').tap();
    await ph.getByTestId('card-count').tap();
    await ph.getByTestId('note-loop').first().waitFor();
    await shot(ph, 'notes-390');
    await sleep(400); // the drawer has finished sliding up
    await ph.getByTestId('tab-rounds').tap(); await ph.getByTestId('rounds').waitFor(); await shot(ph, 'rounds-390');
    await small.close(); await ph.close();
    await waitFor(async () => (await T('flipbar').count()) === 1, 'still there on the first');
    await T('flip-use').click();
    await waitFor(() => live().options.find((o) => o.id === set).choice === 'now', 'kept as it is');
  });

  await check('Approve the flow says what comes next, then that it is on its way; Finish follows the look', async () => {
    await T('approve').click();
    assert(/design system goes on next.*keep giving notes/i.test(await T('approve-ask').textContent()), 'what happens next');
    assert(await T('approve-other').textContent() === 'Skip the look', 'the small way past the look');
    await shot(page, 'approve-1440');
    await T('approve-yes').click();
    await waitFor(() => !!live().flow_approved_at, 'approved');
    await waitFor(async () => (await T('presence').textContent()) === 'Design system on its way', 'said');
    lead((l) => core.lookIsOn(l));
    await T('finish').click();
    await T('finish-yes').click();
    await waitFor(() => !!live().finish_asked_at, 'finish asked');
    await waitFor(async () => (await T('said-done').textContent()) === 'Finishing', 'said');
  });

  await check('the board catches up by itself after the connection drops', async () => {
    await page.context().setOffline(true); await sleep(100);
    await land({ v: { approve: 'After the gap' }, title: 'Back again', changed: ['One more'] });
    await page.context().setOffline(false);
    await waitFor(async () => (await inside().locator('#go-0').textContent()) === 'After the gap', 'the newest version', 8000);
  });

  const seenRound = (title) => page.locator('[data-testid="round"]', { has: page.getByText(title, { exact: true }) });
  const now = (words) => waitFor(async () => (await inside().locator('#go-0').textContent()) === words, `shows ${words}`);
  const quietly = async () => { if (await T('toast').count()) await page.getByLabel('Dismiss').click(); };

  await check('a note just written comes into view with its answer under it, and so does an edited one that waits', async () => {
    if (!await T('notes-panel').count()) await T('card-count').click();
    await T('tab-notes').click(); await quietly();
    await say('Say who is waiting longest');
    const id = await noteId('Say who is waiting longest'), n = page.locator(`.note[data-note="${id}"]`), list = page.locator('.pscroll');
    const whole = async () => { const a = await n.boundingBox(), b = await list.boundingBox(); return a.y >= b.y - 1 && a.y + a.height <= b.y + b.height + 1; };
    await waitFor(whole, 'the note is in view');
    entry({ notes: [id], said: 'Say who is waiting longest', heard: 'The oldest request should be plain at a glance, before anything else in the list is read.', status: 'answered', answer: 'They are in order already, oldest first. The age of each now needs a place of its own.' });
    await waitFor(async () => /Answered/.test(await n.textContent()) && await whole(), 'and its answer');
    await n.locator('textarea').fill('Say who is waiting longest, in days'); await page.keyboard.press('Enter');
    await waitFor(async () => /Up next/.test(await n.textContent()), 'changed since: it waits to be read');
  });

  await check('a round waits for words being typed into the notes, not only on the design', async () => {
    await T('foot-note').click(); await page.keyboard.type('The amounts are');
    await land({ v: { approve: 'While typing' }, title: 'Landed quietly', changed: ['Something else'] });
    await sleep(900);
    assert((await inside().locator('#go-0').textContent()) === 'After the gap' && await T('toast').count() === 0, 'nothing moved and nothing was said');
    await page.keyboard.type(' too small'); await page.keyboard.press('Enter');
    await now('While typing'); await waitFor(async () => /Landed quietly/.test(await toast().textContent()), 'then it is said');
    await noteId('The amounts are too small');
  });

  await check('an undone round can always be brought back, without losing what landed since; nothing offers the version there already is', async () => {
    await T('tab-rounds').click();
    const offers = (title) => seenRound(title).getByTestId('round-restore').textContent();
    await seenRound('Landed quietly').getByTestId('round-undo').click(); await now('After the gap');
    assert(await seenRound('Back again').getByTestId('round-restore').count() === 0, 'the version there is now has no way back to it');
    assert(await offers('Landed quietly') === 'Bring it back', 'brought back');
    await seenRound('Landed quietly').getByTestId('round-restore').click(); await now('While typing');
    await waitFor(async () => await seenRound('Landed quietly').getByTestId('round-restore').count() === 0, 'it is what shows now');
    await page.locator('[data-testid="round"]').first().getByTestId('round-undo').click(); await now('After the gap');
    await land({ v: { approve: 'On top' }, title: 'Built since', changed: ['Another thing'] }); await now('On top');
    await waitFor(async () => await offers('Landed quietly') === 'Bring it back', 'still, with a round on top');
    await quietly();
    await seenRound('Landed quietly').getByTestId('round-restore').click();
    await waitFor(async () => /^Round \d+ comes back next\.$/.test((await toast().locator('span').first().textContent())), 'said');
    await waitFor(async () => await seenRound('Landed quietly').getByTestId('round-wait').textContent() === 'Coming back next', 'on the round');
    assert(await seenRound('Built since').getAttribute('data-undone') === null, 'what landed since stays');
    const back = live().rounds.find((r) => r.title === 'Landed quietly').id, e = live().entries.find((x) => x.brings_back === back);
    lead((l) => { core.entryOf(l, e.id).status = 'building'; });
    await waitFor(async () => await seenRound('Landed quietly').getByTestId('round-wait').textContent() === 'Being brought back', 'while it is built');
    await quietly();
    const work = `stages/live/${G}/work/both`; await design(L, work, { approve: 'Both of them' });
    lead((l, put) => {
      const r = core.addRound(l, put, { kind: 'restore', title: 'Both are in', changed: ['The first one sits beside the second'], restored: back, brought_back: back, entries: [e.id], from: { [D]: work }, holds: { [D]: [...core.holdsOf(core.versionRound(l, D), D), back] } });
      Object.assign(core.entryOf(l, e.id), { status: 'done', round: r.id, changed: r.changed, done_at: core.nowIso() });
    });
    await now('Both of them'); await waitFor(async () => /Both are in/.test(await toast().textContent()), 'it took a while, so it is said');
    await waitFor(async () => await seenRound('Landed quietly').getAttribute('data-undone') === null && await seenRound('Built since').getAttribute('data-undone') === null, 'both stand');
    assert(/sits beside the second/.test(await seenRound('Both are in').textContent()), 'what was built to do it');
  });

  await check('an undo that has to wait says so on its round and its note, and says when it could not be done', async () => {
    const id = await noteId('The amounts are too small');
    const e = entry({ notes: [id], said: 'The amounts are too small', heard: 'Bigger amounts.' });
    await land({ v: { approve: 'Bigger' }, title: 'Bigger amounts', changed: ['Amounts are bigger'], entries: [e] }); await now('Bigger');
    lead((l) => { l.open_round = { id: 'r90', kind: 'change', entries: [], targets: [D] }; });
    await seenRound('Bigger amounts').getByTestId('round-undo').click();
    await waitFor(async () => await seenRound('Bigger amounts').getByTestId('round-wait').textContent() === 'Comes out next', 'on the round');
    await T('tab-notes').click();
    await waitFor(async () => await loopOf(id).getByTestId('entry-out').textContent() === 'Comes out next', 'on the note');
    lead((l) => { l.open_round = null; const u = l.entries.find((x) => x.undoes && x.status === 'queued'); Object.assign(u, { status: 'blocked', why_blocked: 'Later rounds are built on it.' }); });
    await waitFor(async () => /Take out Round \d+: Bigger amounts.*Couldn't do this.*Later rounds are built on it/.test(await T('lab-raised').textContent()), 'never silently');
  });

  await check('a rule says only what is still true: not a round taken out, not "the next round" once one has landed', async () => {
    const rule = core.updateRules(L, (d) => core.addRule(d, { text: 'Amounts always end in two digits', said: 'two digits please' }).id);
    lead((l) => { l.phase = l.phase; });
    await T('tab-rules').click(); const r = page.locator(`[data-rule="${rule}"]`), says = (re, what) => waitFor(async () => re.test(await r.getByTestId('rule-applied').textContent()), what);
    await says(/^Holds from the next round on$/, 'nothing has landed since');
    const id = await land({ v: { approve: 'Two digits' }, title: 'Two digits', changed: ['Two digits'] });
    core.updateRules(L, (d) => { d.rules.find((x) => x.id === rule).applied.push({ gate: G, round: id, places: 2 }); });
    await says(/^Applied: 2 places in Round \d+, Two digits$/, 'where it was applied');
    core.act(L, G, { type: 'undo', round: id }); await now('Bigger');
    await waitFor(async () => !/Two digits$/.test(await r.getByTestId('rule-applied').textContent()), 'not where it no longer is');
    await quietly();
    await r.getByTestId('rule-off').click(); await sleep(7600);
    await toast().getByText('Undo').click(); await sleep(300);
    assert(core.readRules(L).rules.find((x) => x.id === rule).on && await r.getByTestId('rule-off').count() === 1, 'Undo works for as long as it shows');
    const again = await land({ v: { approve: 'Digits again' }, title: 'Digits again', changed: ['Two digits again'] }); await now('Digits again');
    core.updateRules(L, (d) => { d.rules.find((x) => x.id === rule).applied.push({ gate: G, round: again, places: 1 }); });
    core.act(L, G, { type: 'rule_off', rule });
    await says(/^What it changed is put back next$/, 'off, and what follows');
    await T('tab-notes').click();
  });

  await check('a press lands even when the board redraws in the middle of it', async () => {
    const x = T('notes-panel').getByLabel('Hide the notes'), b = await x.boundingBox();
    await page.mouse.move(b.x + b.width / 2 + 3, b.y + b.height / 2 + 3); await page.mouse.down();
    lead((l) => { l.status = { ...l.status, since: core.nowIso() }; l.targets[0].name += ' '; }); await sleep(500);
    await page.mouse.up();
    await waitFor(async () => await T('notes-panel').count() === 0, 'the notes closed');
    lead((l) => { l.targets[0].name = l.targets[0].name.trim(); });
  });

  await check('on a phone, what is said shows over the open notes', async () => {
    const ph = await open(base, { w: 390, h: 844, touch: true });
    await ph.getByTestId('card-count').tap(); await ph.getByTestId('note-loop').first().waitFor(); await sleep(500);
    await land({ v: { approve: 'On a phone' }, title: 'Seen on a phone', changed: ['One thing'] });
    await ph.getByTestId('toast').waitFor(); await shot(ph, 'toast-over-notes-390');
    await ph.getByTestId('toast').getByText('See what changed').tap();
    await ph.getByTestId('flipbar').waitFor(); await ph.close();
  });

  await check('once the gate has passed, the same record is there without its buttons', async () => {
    const p = join(L, `board/gates/${G}/gate.json`), g = JSON.parse(readFileSync(p, 'utf8'));
    writeFileSync(p, JSON.stringify({ ...g, status: 'closed' }));
    const old = await open(base, { path: `/?gate=${G}` });
        if (!await old.getByTestId('notes-panel').count()) await old.getByTestId('count').click();
    await old.getByTestId('note-loop').first().waitFor();
    for (const id of ['entry-undo', 'entry-wrong', 'approve', 'finish', 'presence', 'flip-use']) assert(await old.getByTestId(id).count() === 0, `no ${id}`);
    await old.getByTestId('tab-rounds').click();
    assert(await old.getByTestId('round').count() > 3 && await old.getByTestId('round-restore').count() === 0, 'the rounds, to read');
    assert(await old.getByTestId('round-compare').count() > 0, 'before and after still flip');
    await old.close();
  });
  await page.close();

  await check('the full prototype: the same loop, and "Sign off" at the end of it', async () => {
    const g = JSON.parse(readFileSync(join(L, `board/gates/${G}/gate.json`), 'utf8')), GF = 'gate-final';
    core.update(L, GF, (l, put) => { l.targets.push({ id: D, name: 'Inbox first', dir: DIR }); core.addRound(l, put, { kind: 'start', title: 'Where it started', from: { [D]: DIR } }); }, { create: () => core.newLive(GF, 'final') });
    hear(L, GF);
    write(L, `board/gates/${GF}/gate.json`, JSON.stringify({ ...g, gate_id: GF, stage: 'final', status: 'live', published_at: '2026-12-22T10:00:00Z', title: 'The full prototype', live: { mode: 'final' } }));
    const fin = await open(base);
    await fin.getByTestId('proto').waitFor();
    await waitFor(async () => (await fin.getByTestId('submit').getAttribute('aria-label')) === 'Sign off', 'Sign off');
    await fin.getByTestId('submit').click();
    assert(/written up for building/.test(await fin.getByTestId('submit-ask').textContent()), 'what happens next');
    await fin.getByTestId('submit-yes').click();
    await waitFor(() => feedback(L, GF).submitted, 'signed off');
    await waitFor(async () => (await fin.getByTestId('submitted').textContent()) === 'Signed off', 'said');
    await fin.close();
  });

  /* ---- a flow of three scenarios: a version that differs somewhere the owner isn't ---- */
  const S = makeLab('Shifts'), SD = 'week-2', SDIR = 'stages/sculpt/week-2';
  const KEYS = ['s01-start', 's02-start', 's02-done', 's03-start', 's03-done'], WHO = { s01: 'Ines', s02: 'Tomasz', s03: 'Priya' };
  // The lab names a screen by its picture, at a size: "week-2-s03-start-desktop".
  const pics = (...keys) => keys.flatMap((k) => (/-(desktop|phone)$/.test(k) ? [`${SD}-${k}`] : [`${SD}-${k}-desktop`, `${SD}-${k}-phone`]));
  const shift = (dir, words = {}) => write(S, `${dir}/app/index.html`, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Shifts</title><style>body{margin:0;padding:48px;font:22px/1.4 system-ui;color:#1d2321;background:#f7f8f6}h1{font-size:44px}</style><h1></h1><p></p><script>
    const w=${JSON.stringify(words)},who=${JSON.stringify(WHO)};const draw=()=>{const k=(location.hash||'#s01-start').slice(1);document.body.dataset.screen=k;document.querySelector('h1').textContent=who[k.slice(0,3)]+(k.endsWith('done')?', all set':'');document.querySelector('p').textContent=w[k]||'As it was'};
    window.gateScreen=()=>location.hash||'#s01-start';window.gateApplyScreen=(h)=>{location.hash=h;draw()};addEventListener('hashchange',draw);draw();</script>`);
  const sizes = { desktop: [1200, 760], phone: [390, 780] }, scn = (k) => k.slice(0, 3), frames = [];
  shift(SDIR); mkdirSync(join(S, SDIR, 'captures'), { recursive: true });
  for (const k of KEYS) for (const [size, [width, height]] of Object.entries(sizes)) {
    await shooter.setViewportSize({ width, height }); await shooter.setContent(`<h1>${WHO[scn(k)]}</h1><p>${k.slice(4)}</p>`);
    const src = `${SDIR}/captures/${k}-${size}.png`; await shooter.screenshot({ path: join(S, src) });
    frames.push({ id: `${SD}-${k}-${size}`, src, scenario: scn(k), step: KEYS.filter((x) => scn(x) === scn(k)).indexOf(k) + 1, caption: `${WHO[scn(k)]}, ${k.slice(4)}`, viewport: size, key: true });
  }
  write(S, `board/gates/${G}/gate.json`, JSON.stringify({ gate_id: G, lab_name: 'Shifts', stage: 'sculpt', status: 'live', published_at: '2026-12-20T10:00:00Z', revision: 1, title: 'The prototype', live: { mode: 'rounds' },
    scenarios: Object.entries(WHO).map(([id, person]) => ({ id, person, goal: `${person} is asked` })),
    items: [{ kind: 'direction', id: SD, name: 'The week', one_liner: 'One week, three people.', prototype: `${SDIR}/app/index.html`, prototype_starts: KEYS.map((k) => ({ hash: `#${k}`, caption: k.slice(4) })), frames, images: [] }] }));
  core.update(S, G, (l, put) => { l.targets.push({ id: SD, name: 'The week', dir: SDIR }); core.addRound(l, put, { kind: 'start', title: 'Where it started', from: { [SD]: SDIR } }); }, { create: () => core.newLive(G, 'rounds') });
  hear(S, G);
  let made = 0;
  // Each option: its key, its name, the words it changes on which screens, and the screens the lab says differ.
  const ask = (question, state, opts) => {
    const options = opts.map(([key, name, words, screens]) => { const dir = `stages/live/${G}/options/x${++made}/${key}`; shift(dir, words); return { key, name, gives_up: 'A little room', dir, changed: [name], changed_screens: screens }; });
    return core.update(S, G, (l) => { const e = core.addEntry(l, { target: SD, heard: question, status: 'choose' }), id = core.nextId(l, 'option', 'o'); e.option = id; l.options.push({ id, entry: e.id, target: SD, question, state: `${SD}-${state}-desktop`, options, base: core.versionRound(l, SD).id, status: 'ready', choice: null, words: null }); return id; });
  };
  const first = ask('What should Ines see first?', 's01-start', [['a', 'The day', { 's01-start': 'The day first' }, pics('s01-start')], ['b', 'The week', { 's01-start': 'The week first' }, pics('s01-start')]]);
  const second = ask('What should Priya see first?', 's03-start', [
    ['a', 'Six over', { 's03-start': 'Six over' }, pics('s03-start')],
    ['b', 'Inside the week', { 's03-done': 'Decided', 's03-start': 'In the week' }, pics('s03-done', 's03-start')]]);
  const sbase = await serve(S), sp = await open(sbase), ST = (id) => sp.getByTestId(id), sin = (p = sp) => p.frameLocator('[data-testid="proto"]');
  const seen = (p = sp) => sin(p).locator('body').evaluate(() => `${document.body.dataset.screen}: ${document.querySelector('p').textContent}`);
  const shows = async (want, msg, p = sp) => { let was; await waitFor(async () => (was = await seen(p)) === want, `${msg}: ${want}`).catch((e) => { throw new Error(`${e.message}, not ${was}`); }); };
  const stays = async (want, msg, p = sp) => { await shows(want, msg, p); await sleep(400); assert(await seen(p) === want, `${msg}: ${await seen(p)}, not ${want}`); };
  const pick = (k, p = sp) => p.locator(`.seg [data-key="${k}"]`).click();
  const walk = async (h, p = sp) => { await sin(p).locator('body').evaluate((_, x) => { location.hash = x; }, h); await sleep(120); }; // the board has heard where they are

  await check('two questions waiting: the bar says which of the two this is, and choosing leaves the owner where they are', async () => {
    await ST('flipbar').waitFor(); await stays('s01-start: As it was', 'opens at Now');
    assert(await ST('flip-nth').textContent() === '1 of 2', 'one of two');
    await pick('a'); await stays('s01-start: The day first', 'a difference in view: no move');
    await shot(sp, 'one-of-two-1440');
    await ST('flip-use').click();
    await waitFor(async () => /What should Priya see first/.test(await ST('flipbar').textContent()), 'the next one follows');
    assert(await ST('flip-nth').count() === 0, 'the last one has no count');
    assert(core.readLive(S, G).options.find((o) => o.id === first).choice === 'a', 'the first is chosen');
    await stays('s01-start: The day first', 'still with Ines');
  });

  await check('a choice that differs elsewhere goes there and stays; so does Now, and walking on is left alone', async () => {
    await pick('a'); await stays('s03-start: Six over', 'to Priya');
    assert(await ST('flipbar').getAttribute('data-now') === 'a', 'the choice holds');
    await shot(sp, 'goes-to-the-difference-1440');
    await pick('b'); await stays('s03-start: In the week', 'already where it differs');
    await walk('#s03-done'); await stays('s03-done: Decided', 'walked on');
    await pick('now'); await stays('s03-done: As it was', 'Now is looked at from here too');
    await pick('a'); await stays('s03-start: Six over', 'not different at the end, so back to where it is');
    await walk('#s02-start'); await stays('s02-start: As it was', 'left alone after walking away');
    assert(await ST('flipbar').getAttribute('data-now') === 'a', 'and the choice still holds');
    await pick('a'); await stays('s03-start: Six over', 'pressing it again goes back');
    await walk('#s02-start'); await shows('s02-start: As it was', 'away again');
    await pick('now'); await stays('s03-start: As it was', 'Now goes there too');
    await walk('#s02-done'); await shows('s02-done: As it was', 'away once more');
    await sp.keyboard.press(']'); await stays('s03-start: Six over', 'and so do the keys');
  });

  await check('putting it away stays on the screen; "to compare" goes back to the difference', async () => {
    await walk('#s02-done'); await shows('s02-done: As it was', 'on another screen');
    await ST('flip-close').click();
    await waitFor(async () => (await ST('flipbar').count()) === 0, 'put away');
    await stays('s02-done: As it was', 'still here');
    await ST('to-compare').click(); await ST('flipbar').waitFor(); await stays('s03-start: As it was', 'to the difference, at Now');
    await pick('b'); await stays('s03-start: In the week', 'second version');
    await ST('flip-use').click();
    await waitFor(async () => (await ST('flipbar').count()) === 0, 'chosen');
    await stays('s03-start: As it was', 'stays; a round landed since these were made, so what was chosen is built on it next');
    assert(core.readLive(S, G).options.find((o) => o.id === second).choice === 'b', 'chosen');
  });

  await check('"Later" on one comparison keeps the others behind their button too; one made afterwards still opens', async () => {
    const one = (name, words) => [['a', name, { 's03-start': words }, pics('s03-start')]];
    const ids = [ask('Big or small?', 's03-start', one('Big', 'Big'))]; ids.push(ask('Left or right?', 's03-start', one('Left', 'Left')));
    await ST('flipbar').waitFor(); await waitFor(async () => await ST('flip-nth').count() && /of 2/.test(await ST('flip-nth').textContent()), 'two of them');
    await ST('flip-close').click();
    await sleep(600); assert(await ST('flipbar').count() === 0, 'the next one stays away');
    assert(/^2 to compare$/.test((await ST('to-compare').textContent()).trim()), await ST('to-compare').textContent());
    await ST('to-compare').click(); await waitFor(async () => /Big or small/.test(await ST('flipbar').textContent()), 'back when asked for');
    await ST('to-compare').click(); await waitFor(async () => /Left or right/.test(await ST('flipbar').textContent()), 'and the other');
    await sp.keyboard.press('Escape'); await sleep(600); assert(await ST('flipbar').count() === 0, 'the same with Escape');
    ids.push(ask('Loud or quiet?', 's03-start', one('Loud', 'Loud')));
    await waitFor(async () => /Loud or quiet/.test(await ST('flipbar').textContent()), 'a new question opens by itself');
    core.update(S, G, (l) => { for (const o of l.options) if (ids.includes(o.id)) { o.status = 'dropped'; core.entryOf(l, o.entry).status = 'undone'; } });
    await waitFor(async () => await ST('flipbar').count() === 0, 'gone');
  });

  await check('it goes to the difference at this size, in the scenario in view when there is one', async () => {
    ask('How is it said?', 's02-done', [['a', 'Plainly', { 's01-start': 'Plain', 's02-done': 'Plain', 's03-done': 'Plain' }, pics('s01-start-phone', 's02-done-desktop', 's03-done')]]);
    await ST('flipbar').waitFor();
    await pick('a'); await stays('s03-done: Plain', 'the same scenario first');
    const ph = await open(sbase, { w: 390, h: 844, touch: true });
    await ph.getByTestId('flipbar').waitFor(); await walk('#s02-done', ph); await shows('s02-done: As it was', 'on a phone', ph);
    await ph.locator('.seg [data-key="a"]').tap(); await stays('s01-start: Plain', 'where it differs on a phone', ph);
    await ph.close();
    await ST('flip-use').click(); await waitFor(async () => (await ST('flipbar').count()) === 0, 'chosen');
  });

  await check('"See what changed" and "Before / after" on a note go to a screen that changed, in any scenario', async () => {
    if (!await ST('notes-panel').count()) await ST('card-count').click();
    await ST('foot-note').fill('Say who asked'); await sp.keyboard.press('Enter');
    let n; await waitFor(() => (n = feedback(S, G).notes.find((x) => x.text === 'Say who asked')), 'saved');
    await walk('#s01-start'); await shows('s01-start: Plain', 'with Ines');
    const work = `stages/live/${G}/work/asked`; shift(work, { 's02-start': 'Ines asked', 's02-done': 'Ines asked' });
    core.update(S, G, (l, put) => {
      const e = core.addEntry(l, { target: SD, notes: [n.id], heard: 'Say who asked.', screens: pics('s02-done') });
      const r = core.addRound(l, put, { kind: 'change', title: 'Says who asked', changed: ['The name is there'], entries: [e.id], screens: { [SD]: pics('s02-start', 's02-done') }, from: { [SD]: work } });
      Object.assign(core.entryOf(l, e.id), { status: 'done', round: r.id, changed: ['The name is there'], done_at: core.nowIso() });
    });
    await waitFor(async () => /Says who asked/.test(await ST('toast').textContent()), 'landed, once the last Undo has had its time', 12000);
    await ST('toast').getByText('See what changed').click();
    await stays('s02-start: Ines asked', 'to a changed screen');
    await walk('#s03-start'); await shows('s03-start: As it was', 'walked on');
    await pick('before'); await stays('s02-start: As it was', 'Before goes there too');
    await ST('flip-close').click(); await stays('s02-start: Ines asked', 'Done stays');
    await walk('#s01-start'); await shows('s01-start: As it was', 'with Ines');
    await sp.locator(`.note[data-note="${n.id}"]`).getByText('Before / after').click();
    await stays('s02-done: Ines asked', 'to the one the note was about');
    await shot(sp, 'before-after-elsewhere-1440');
  });
  await sp.close();

  /* ---- the first ideas ---- */
  const I = makeLab('Ideas'), GI = 'gate-1';
  const NAMES = [['idea-1', 'Inbox first'], ['idea-2', 'One at a time'], ['idea-3', 'By trip'], ['idea-4', 'Just the odd ones'], ['idea-5', 'Inbox by trip'], ['idea-6', 'Odd ones first'], ['idea-7', 'Say yes by voice'], ['idea-8', 'No inbox at all']];
  const items = [];
  for (const [i, [id, name]] of NAMES.entries()) {
    const src = `stages/F0/${id}/captures/home.png`;
    await shooter.setContent(proto({ approve: name, accent: ['#1f6f54', '#5b3df0', '#b3541e', '#1d4e89'][i % 4], title: name }));
    mkdirSync(join(I, dirname(src)), { recursive: true });
    await shooter.screenshot({ path: join(I, src) });
    items.push({ kind: 'direction', id, name, one_liner: ['Everything waiting, in one list.', 'One request fills the screen.', 'Receipts grouped by where you were.', 'Only what looks wrong.'][i % 4], recommended: i === 0, rank: i + 1, set: i < 4 ? 1 : 2, role: i < 4 ? null : ['builds_on', 'combines', 'combines', 'ignores'][i - 4], ...(i === 4 ? { base: 'idea-1' } : {}), gives_up: 'Seeing the whole day', images: [{ src, caption: 'Home' }], frames: [{ id: `${id}-home`, src, caption: 'Home', key: true }] });
  }
  const gateI = { gate_id: GI, lab_name: 'Ideas', stage: 'F0', status: 'live', published_at: '2026-12-19T10:00:00Z', revision: 1, title: 'First ideas', live: { mode: 'ideas' }, items: items.slice(0, 4) };
  write(I, `board/gates/${GI}/gate.json`, JSON.stringify(gateI));
  core.update(I, GI, (l) => { for (const x of items.slice(0, 4)) l.targets.push({ id: x.id, name: x.name, dir: `stages/F0/${x.id}` }); }, { create: () => core.newLive(GI, 'ideas') });
  hear(I, GI);
  const ip = await open(await serve(I)), IT = (id) => ip.getByTestId(id);

  await check('first ideas: four, nothing recommended, and Submit waits for a pick', async () => {
    await ip.locator('#ov').waitFor();
    await waitFor(async () => (await ip.locator('.tile').count()) === 4, 'four ideas');
    assert(!/Standout|Recommended/i.test(await ip.locator('body').textContent()), 'nothing recommended');
    await waitFor(async () => await IT('submit').isDisabled() && (await IT('submit').textContent()) === 'Pick one to go on', 'waits, and says for what');
    await shot(ip, 'ideas-1440');
  });

  await check('"Show me four more" says they are on their way and leaves the rest usable; then two groups with their roles', async () => {
    await IT('more-ideas').click();
    await waitFor(() => !!core.readLive(I, GI).more_ideas, 'asked');
    await waitFor(async () => /On their way\. Carry on/.test(await IT('more-coming').textContent()), 'said');
    assert(await IT('more-ideas').count() === 0, 'asked once');
    await shot(ip, 'ideas-coming-1440');
    write(I, `board/gates/${GI}/gate.json`, JSON.stringify({ ...gateI, revision: 2, items }));
    core.update(I, GI, (l) => { l.more_ideas.done_at = core.nowIso(); });
    await waitFor(async () => (await ip.locator('.tile').count()) === 8, 'eight ideas');
    assert((await ip.locator('.csec .cln').allTextContents()).join() === 'First four,Next four', 'two groups');
    assert((await IT('role').allTextContents()).join('|') === 'Builds on Inbox first|Combines your favourite parts|Combines your favourite parts|Ignores your reactions', (await IT('role').allTextContents()).join('|'));
    await shot(ip, 'ideas-eight-1440');
  });

  await check('an idea that changed flips between its two pictures; a mark on it can say "Keep"', async () => {
    const dir = 'stages/F0/idea-1', next = `stages/live/${GI}/work/idea-1`;
    const shoot = async (to, approve) => { await shooter.setContent(proto({ approve })); mkdirSync(join(I, to, 'captures'), { recursive: true }); await shooter.screenshot({ path: join(I, to, 'captures/home.png') }); };
    await shoot(next, 'Approve in one tap');
    core.update(I, GI, (l, put) => { core.addRound(l, put, { kind: 'start', title: 'The first four', from: { 'idea-1': dir } }); });
    core.update(I, GI, (l, put) => { core.addRound(l, put, { kind: 'change', title: 'One tap', changed: ['Approve takes one tap'], screens: { 'idea-1': ['home'] }, from: { 'idea-1': next } }); });
    await IT('toast').getByText('See what changed').click();
    await waitFor(async () => (await IT('flip-stage').getAttribute('data-side')) === 'after', 'after');
    await waitFor(async () => (await ip.locator('.flip-p:not([hidden]) img').getAttribute('src')).includes('/r01/'), 'the new picture');
    await ip.keyboard.press('ArrowLeft');
    await waitFor(async () => (await ip.locator('.flip-p:not([hidden]) img').getAttribute('src')).includes('/r00/'), 'the one before');
    await shot(ip, 'idea-before-1440');
    await ip.keyboard.press('Escape');
    await IT('frame-stage').waitFor();
    await IT('comment').click();
    const b = await IT('hit').boundingBox();
    await ip.mouse.move(b.x + 300, b.y + 200); await ip.mouse.down(); await ip.mouse.move(b.x + 600, b.y + 330, { steps: 4 }); await ip.mouse.up();
    await ip.locator('.notecard').getByRole('button', { name: 'Keep' }).click();
    await ip.keyboard.press('Enter');
    await waitFor(() => feedback(I, GI).notes.some((n) => n.kind === 'keep' && n.about.direction === 'idea-1' && n.about.region), 'saved as keep');
    await ip.keyboard.press('Escape'); await ip.keyboard.press('Escape'); if (await IT('card').count()) await ip.keyboard.press('Escape');
  });

  await check('picking one is saved, can be changed, and Submit says where it goes', async () => {
    await ip.locator('.tile', { hasText: 'By trip' }).first().getByTestId('pick-this').click();
    await waitFor(async () => (await IT('submit').textContent()).startsWith('Go with By trip'), 'named');
    await ip.locator('.tile', { hasText: 'Odd ones first' }).getByTestId('pick-this').click();
    await waitFor(() => { const p = feedback(I, GI).picks; return p.length === 1 && p[0].pair === 'direction' && p[0].pick === 'idea-6'; }, 'one pick, saved');
    await ip.locator('.tile', { hasText: 'Odd ones first' }).locator('.th, img').first().click();
    await IT('card').waitFor();
    assert(await ip.locator('.dock').getByTestId('pick-this').getAttribute('aria-pressed') === 'true', 'and on the idea itself');
    await shot(ip, 'idea-1440');
    await ip.keyboard.press('Escape');
    const ph = await open(ip.url(), { w: 390, h: 844, touch: true });
    await ph.getByTestId('pick-this').first().waitFor(); await shot(ph, 'ideas-390'); await ph.close();
    await IT('submit').click();
    assert(/working prototype next/.test(await IT('submit-ask').textContent()), 'what happens next');
    await IT('submit-yes').click();
    await waitFor(() => feedback(I, GI).submitted, 'submitted');
    await waitFor(async () => /Going with Odd ones first/.test(await IT('submitted').textContent()), 'said');
  });
  await ip.close();

  await check('an older gate looks as it did: Submit, the notes, no tabs and no status', async () => {
    const O = makeLab('Older');
    const { live: _, ...plain } = gateI;
    for (const x of items.slice(0, 4)) { mkdirSync(join(O, `stages/F0/${x.id}/captures`), { recursive: true }); writeFileSync(join(O, x.images[0].src), readFileSync(join(I, x.images[0].src))); }
    write(O, `board/gates/${GI}/gate.json`, JSON.stringify({ ...plain, items: items.slice(0, 4).map(({ set, role, ...x }) => x) }));
    const op = await open(await serve(O));
    await op.locator('#ov').waitFor();
    await waitFor(async () => (await op.getByTestId('submit').textContent()) === 'Submit', 'Submit');
    await op.getByTestId('count').click();
    await op.getByTestId('notes-panel').waitFor();
    for (const id of ['tab-rounds', 'presence', 'pick-this', 'more-ideas', 'not-read']) assert(await op.getByTestId(id).count() === 0, `no ${id}`);
    assert(!/Standout/.test(await op.locator('body').textContent()), 'no standouts either');
    await op.close();
  });
  await check('no errors in the page', async () => assert(!errors.length, errors.slice(0, 3).join(' | ')));
} finally {
  await browser.close();
  for (const s of servers) s.kill();
  for (const l of labs) rmSync(l, { recursive: true, force: true });
}
console.log(results.join('\n'));
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
