// Craft check: narrow questions about each direction's screens, answered by the deterministic
// DOM linter (tools/craft-dom.mjs, Tier 0) and optional Jev element checks (Tier 1).
// Respects lab.json craft.rules, checks_off, AND per-direction craft_exemptions from lenses.json/meta.json.
//
//   node tools/craft.mjs check <stage|dir> [--screens id,id] [--round N] [--dark] [--profiles] [--no-jev] [--jev] [--no-shadow] [--mock]
//   node tools/craft.mjs estimate <stage|dir> [--dark] [--profiles]
//
// --screens checks just those states or frames (a live round). The owner's own rules (stages/rules.json) are
// checked on every screen looked at, whatever the stage, the exemptions or checks_off say.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CONFIG, LAB, DEFAULT_VIEWPORT, VIEWPORTS, craftExemptionsFor, ensureDir, listFiles, playwright, readJson, rel, serve, viewportOptions, writeJson } from './lib.mjs';
import { decide, getDecisionsConfig, mapLimit } from './decide.mjs';
import { DEFAULT_FIDELITIES, DOM_CHECKS, collectInPage, fidelityOf, normText, ownerRules, resolvedRules, scriptFindings, settledIds } from './craft-dom.mjs';
import { NOT_DIRECTIONS, inLive, pickFrames, pickStates } from './captures.mjs';

const C = CONFIG.craft ?? {};
const T = { act: 0.9, maybe: 0.6, ...(C.thresholds ?? {}) };
const STYLE = C.jev?.question_style ?? 'kind';
const KIND = {
  label_or_title: { what: 'A heading, name, title or short label for a part of the screen or an item.', not_for: 'controls; sentences' },
  content: { what: "The product's own data and what users put in: see `content_note`. Quotes, observations, notes someone wrote, ids, counts, timecodes, values.", not_for: 'messages from the software' },
  control: { what: 'Something to click, choose or type into, or one of a set of options.', not_for: 'plain text' },
  instruction: { what: 'Tells the person how to work the interface (tap, drag, press a key, use X to Y).', not_for: 'labels of controls' },
  status: { what: 'Words reporting the state of something: saved, waiting, not set, ready, processing.', not_for: "names; options; a person's own judgement" },
  system_message: { what: 'The software or an assistant talking about itself: what it understood, did, grouped or suggests; agent or tool messages.', not_for: 'content people wrote or said' },
  score_or_estimate: { what: "A computed score, rating, confidence, time estimate, or another reviewer's verdict.", not_for: "counts of things; timecodes; a person's own choice of label" },
  history: { what: 'A past state: change log, older version, renamed from, edited ago, struck-through text.', not_for: 'timecodes inside a recording' },
  explanation: { what: 'A sentence explaining or summarising something the screen could show directly.', not_for: 'content people wrote; titles' },
};
const JARGON_KIND = {
  q: 'Does ‘`word`’ contain a word or term that `audience` would need explained?',
  criteria: {
    true: { what: 'Yes: a technical, statistical or internal term, a system id, or an everyday word used in an unusual sense that this audience would not use themselves.', examples: ['Cosine distance 0.31', 'shard_7', 'Rehydrated', 'Idempotent', 'Flushed (meaning "saved")'] },
    false: { what: "No: everyday words, or words this audience uses in their own work (see `audience`), and the product's own content (see `content_note`).", examples: ['Due date', 'Customer', 'Archived', 'Export', 'The invoice total is wrong'] },
  },
  maybe: 0.4,
};
const J = {
  model: 'jev-latest', crop_max_side: 640, crop_margin_px: 10, token_cap_per_run: 5000000, est_tokens_per_call: 1200, concurrency: 2,
  act_checks: ['status_as_words', 'system_talks', 'history', 'scores_shown'],
  ...(C.jev ?? {}),
};
const MAX_ROUNDS = C.max_rounds ?? 2;
const USAGE_LOG = join(LAB, 'stages/decisions/craft-usage.jsonl');

const clean = (t) => (t && !/TODO/.test(t) ? t.replace(/\s+/g, ' ').trim() : null);
export function briefField(name) {
  if (name === 'Product') return clean(C.product) ?? clean([CONFIG.name, CONFIG.subject].filter(Boolean).join(': '));
  if (name === 'Audience') {
    if (clean(C.audience)) return clean(C.audience);
    const p = join(LAB, 'brief/people-and-scenarios.md');
    if (!existsSync(p)) return null;
    const md = readFileSync(p, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const sec = md.match(/^##\s+People\s*\n([\s\S]*?)(?=^##\s|$(?![\s\S]))/m)?.[1] ?? '';
    const rows = sec.split('\n').filter((l) => /^\|/.test(l) && !/^\|\s*-|Person\s*\|/.test(l))
      .map((l) => l.split('|').map((c) => c.replace(/\*\*/g, '').trim()).filter(Boolean).join(', '));
    return clean(rows.join('; ')) ?? null;
  }
  return null;
}

const CONTENT_NOTE = clean(C.content_note);
const yes = CONTENT_NOTE
  ? { true: 'Yes, clearly.', false: "No, or not clearly. The kinds of content described in `content_note` are the product's content and do not count." }
  : { true: 'Yes, clearly.', false: 'No, or not clearly.' };

export const CHECKS = {
  ...DOM_CHECKS,
  saying_not_showing: { who: 'jev', kind: 'explanation', level: 6, name: 'Saying instead of showing',
    q: 'Is `element` a sentence or paragraph describing something the screen could show as a picture, colour, chip or control?', criteria: yes,
    applies: (e) => e.role === 'text' && e.words >= 6 },
  status_as_words: { who: 'jev', kind: 'status', level: 6, name: 'Status written as words',
    q: 'Is `element` a status written as words where a colour, icon or shape would say it?', criteria: yes,
    applies: (e) => e.role === 'text' && e.words >= 1 && e.words <= 12 },
  jargon: { who: 'jev', level: 6, name: 'Jargon for this audience', inverted: true,
    q: 'Would `audience` know what ‘`word`’ means without explanation?', criteria: { true: 'Yes, they would know it.', false: 'No, they would need it explained.' },
    applies: (e) => e.words >= 1 && !/^\s*[“"‘'«].*[”"’'»]\s*$/.test(e.text ?? '') },
  system_talks: { who: 'jev', kind: 'system_message', level: 2, name: 'The system talking about itself', rule: true,
    q: "Is `element` the system talking about itself: restating the user's words, saying what it understood or did, or agent or tool messages?", criteria: yes,
    applies: (e) => e.role === 'text' && e.words >= 2 },
  history: { who: 'jev', kind: 'history', level: 2, name: 'History on the work surface', rule: true,
    q: 'Does `element` show past states: a history list, change log, before and after, struck-through or ‘edited’ marks?', criteria: yes,
    applies: (e) => e.role === 'text' },
  scores_shown: { who: 'jev', kind: 'score_or_estimate', level: 2, name: 'Scores and verdicts shown', rule: true,
    q: "Does `element` show a score, rating, time estimate or another judge's opinion?", criteria: yes,
    applies: (e) => e.role === 'text' },
  far_from_subject: { who: 'jev', level: 4, name: "Far from what it's about", screen: true,
    q: 'Is `element` about something in a different part of the screen?', criteria: { true: 'Yes: what it is about sits elsewhere in `screen` (the element is outlined in red there).', false: 'No: it sits next to what it is about, or it is about the whole screen.' },
    applies: (e) => e.words >= 1 },
  more_weight_than_main: { who: 'jev', level: 4, name: "More weight than the screen's main thing",
    q: 'Does `element` draw more attention than `main_thing`?', criteria: yes,
    applies: (e, ctx) => Boolean(ctx.main) && !e.is_main },
  repeats_visible: { who: 'jev', level: 4, name: 'Repeats something already visible',
    q: 'Does `element` repeat information already visible elsewhere on the screen, such as a count of things you can see?', criteria: yes,
    applies: (e) => e.role === 'text' && e.words >= 1 },
  looks_clickable: { who: 'jev', level: 5, name: 'Looks clickable vs is clickable', mismatch: true,
    q: 'Does `element` look like something you can click?', criteria: { true: 'Yes, it looks clickable.', false: 'No, it looks like plain content.' },
    applies: (e) => e.words >= 1 || e.role === 'control' },
};

export function scopes(fid = C.fidelity ?? 'sketch', exemptions = []) {
  const rules = resolvedRules(exemptions);
  const fids = { ...DEFAULT_FIDELITIES, ...(C.fidelities ?? {}) };
  const off = new Set([
    ...Object.values(rules).filter((r) => r.on === false).flatMap((r) => r.checks ?? []),
    ...(C.checks_off ?? []),
  ]);
  const inScope = new Set((fids[fid]?.checks ?? DEFAULT_FIDELITIES.sketch.checks).filter((c) => CHECKS[c] && !off.has(c)));
  inScope.add('owner_rule');
  const sh = { script: true, jev: true, jev_screen_image: false, ...(C.shadow ?? {}) };
  const shadow = new Set(Object.keys(CHECKS).filter((c) => !inScope.has(c) && !off.has(c)
    && ((CHECKS[c].who === 'script' && sh.script) || (CHECKS[c].who === 'jev' && sh.jev && (!CHECKS[c].screen || sh.jev_screen_image)))));
  return { fid, rules, inScope, shadow, off, actFactor: fids[fid]?.word_budget_act_factor ?? 1 };
}

function peekFrame(file) {
  const head = readFileSync(file, 'utf8').slice(0, 65536);
  const tag = head.match(/<(?:html|body)\b[^>]*\bdata-frame\s*=\s*["']([^"']+)["'][^>]*>/i);
  if (!tag) return null;
  const vp = tag[0].match(/\bdata-viewport\s*=\s*["']([^"']+)["']/i)?.[1] ?? DEFAULT_VIEWPORT;
  const caption = tag[0].match(/\bdata-caption\s*=\s*["']([^"']*)["']/i)?.[1] ?? '';
  const isDark = /<(?:html|body)\b[^>]*\bdata-theme\s*=\s*["']dark["']/i.test(head) || /-dark\.html$/i.test(file);
  return { id: tag[1], viewport: VIEWPORTS[vp] ? vp : DEFAULT_VIEWPORT, caption, theme: isDark ? 'dark' : 'light' };
}

const hash = (buf) => createHash('sha1').update(buf).digest('hex').slice(0, 16);
let dictWords = null;
function unusualWords(text) {
  if (!dictWords) {
    dictWords = new Set();
    try { for (const w of readFileSync('/usr/share/dict/words', 'utf8').split('\n')) dictWords.add(w.toLowerCase()); } catch { /* no dictionary */ }
  }
  const internal = new Set((C.internal_words ?? []).map((w) => w.toLowerCase()));
  return [...new Set(text.split(/[^\p{L}'-]+/u).filter((w) => w.length > 2))]
    .filter((w) => internal.has(w.toLowerCase()) || (dictWords.size && !dictWords.has(w.toLowerCase()) && !dictWords.has(w.toLowerCase().replace(/(s|es|ed|ing)$/, ''))))
    .slice(0, 2);
}

function questionsFor(e, ctx, checks) {
  const qs = {};
  for (const id of checks) {
    const c = CHECKS[id];
    if (c.who !== 'jev' || !c.applies(e, ctx)) continue;
    if (id === 'jargon') {
      const label = e.text || e.aria;
      const words = e.words <= 6 ? [label] : unusualWords(label);
      words.forEach((w, i) => { qs[`jargon_${i}`] = { check: id, word: w }; });
      continue;
    }
    qs[id] = { check: id };
  }
  return qs;
}

function jevPayload(e, ctx, qs) {
  const questions = {};
  const state = {
    element: 'crop',
    element_text: e.text || e.aria || '(no visible text)',
    element_role: e.role_name + (e.clickable_dom ? ' (a control)' : ''),
    product: briefField('Product'),
    audience: briefField('Audience'),
    screen_name: ctx.caption || ctx.frame,
    ...(CONTENT_NOTE ? { content_note: CONTENT_NOTE } : {}),
  };
  for (const [qid, q] of Object.entries(qs)) {
    const c = CHECKS[q.check];
    let instructions = c.q;
    if (q.word !== undefined) { state[`word_${qid.split('_')[1]}`] = q.word; instructions = instructions.replace('`word`', `\`word_${qid.split('_')[1]}\``); }
    if (q.check === 'more_weight_than_main') state.main_thing = ctx.main;
    if (q.check === 'repeats_visible') state.rest_of_screen_text = ctx.screen_text.replace(e.text, '').slice(0, 700);
    if (q.check === 'far_from_subject') state.screen = 'screen';
    if (STYLE === 'kind' && c.kind) { questions.kind ??= { type: 'choice', instructions: 'What is `element` mainly?', criteria: KIND }; continue; }
    if (STYLE === 'kind' && q.check === 'jargon') { questions[qid] = { type: 'noul', instructions: JARGON_KIND.q.replace('`word`', `\`word_${qid.split('_')[1]}\``), criteria: JARGON_KIND.criteria }; continue; }
    questions[qid] = { type: 'noul', instructions, criteria: c.criteria };
  }
  return { state, questions };
}

function problemP(check, p, e) {
  const c = CHECKS[check];
  if (STYLE === 'kind' && (c.kind || check === 'jargon')) return p;
  if (c.inverted) return 1 - p;
  if (c.mismatch) return e.clickable_dom ? 1 - p : p;
  return p;
}
const statusOf = (pp, check) => {
  const maybe = STYLE === 'kind' && check === 'jargon' ? JARGON_KIND.maybe : T.maybe;
  const act = STYLE === 'kind' && check === 'jargon' ? Infinity : T.act;
  return pp >= act ? 'act' : pp >= maybe ? 'maybe' : 'pass';
};

async function jevCall(payload, images) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      return await decide({ ...payload, images, providers: 'jev', maxSide: J.crop_max_side, minSide: 280, jevModel: J.model });
    } catch (err) {
      const msg = String(err.message);
      if (attempt === 5 || !/HTTP (429|5\d\d)|fetch failed|timeout|socket|ECONN|HTTP2/i.test(`${msg} ${err.cause?.code ?? ''}`)) throw err;
      await new Promise((r) => setTimeout(r, (Number(msg.match(/retry in (\d+)s/)?.[1]) || 3 * 2 ** attempt) * 1000));
    }
  }
}

function readMeta(dir) {
  const p = join(dir, 'meta.json');
  return existsSync(p) ? readJson(p) : {};
}
const CSS_escape = (s) => String(s).replace(/["\\]/g, '\\$&');
const safeSlug = (s) => String(s ?? '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'x';

function normalizeProfiles(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const p of raw) {
    let id = null;
    let label = null;
    if (typeof p === 'string') { id = p.trim(); label = id; }
    else if (p && typeof p === 'object' && typeof p.id === 'string' && p.id.trim()) {
      id = p.id.trim();
      label = typeof p.label === 'string' && p.label.trim() ? p.label.trim() : id;
    }
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, label });
  }
  return out;
}

const pageLocks = new WeakMap();
function withPageLock(page, fn) {
  const prev = pageLocks.get(page) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  pageLocks.set(page, next.catch(() => {}));
  return next;
}

// `only`: { ids: Set, dark } from pickStates or pickFrames. Every state or frame without it.
export async function collectDirection(dir, { cropDir, dark = false, profiles = false, keepPages = true, only = null, rules = [] } = {}) {
  const { chromium } = playwright();
  const browser = await chromium.launch();
  const meta = readMeta(dir);
  const frames = [];
  let server = null;
  const newPage = (vpName, colorScheme = 'light') => browser.newPage({ ...viewportOptions(VIEWPORTS[vpName] ? vpName : DEFAULT_VIEWPORT), colorScheme, deviceScaleFactor: 2 });
  const take = async (page, { id, viewport, caption, file, rootSel = null, theme = 'light', profile = null, hasProfiles = false }) => {
    const data = await page.evaluate(collectInPage, { rootSel, rules });
    if (cropDir) {
      ensureDir(cropDir);
      const m = J.crop_margin_px;
      for (const e of data.elements) {
        const clip = { x: Math.max(0, e.box.x - m), y: Math.max(0, e.box.y - m), width: Math.min(data.page.w, e.box.x + e.box.w + m) - Math.max(0, e.box.x - m), height: Math.min(data.page.h, e.box.y + e.box.h + m) - Math.max(0, e.box.y - m) };
        if (clip.width < 4 || clip.height < 4) continue;
        const buf = await page.screenshot({ clip, fullPage: true });
        e.crop_hash = hash(buf);
        e.crop = join(cropDir, `${id}--${e.crop_hash}.png`);
        if (!existsSync(e.crop)) writeFileSync(e.crop, buf);
      }
    }
    const mainSels = await page.evaluate((rs) => {
      const root = (rs && document.querySelector(rs)) || document;
      return [...root.querySelectorAll('[data-main], [data-main] *')].map((el) => {
        const parts = [];
        for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) {
          if (e.id) { parts.unshift('#' + CSS.escape(e.id)); break; }
          const tag = e.tagName.toLowerCase();
          const sibs = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : [];
          parts.unshift(sibs.length > 1 ? `${tag}:nth-of-type(${sibs.indexOf(e) + 1})` : tag);
        }
        return parts.join(' > ');
      });
    }, rootSel);
    const mainSet = new Set(mainSels);
    for (const e of data.elements) e.is_main = mainSet.has(e.sel);
    const frame = { id, file, viewport, caption, theme, ...(profile ? { profile } : {}), main: meta.screens?.[id]?.main ?? null, data, _page: keepPages ? page : null, _hasProfiles: hasProfiles };
    frames.push(frame);
    return frame;
  };
  try {
    const statesFile = join(dir, 'states.json');
    if (existsSync(statesFile)) {
      const appDir = existsSync(join(dir, 'app')) ? join(dir, 'app') : dir;
      server = await serve(appDir);
      const themes = dark || only?.dark ? ['light', 'dark'] : ['light'];
      for (const theme of themes) {
        for (const st of readJson(statesFile).filter((x) => !only || only.ids.has(x.id))) {
          const page = await newPage(st.viewport ?? DEFAULT_VIEWPORT, theme);
          let failed = false;
          try {
            await page.goto(`${server.url}/index.html${st.hash ?? ''}`, { waitUntil: 'load' });
            await page.waitForTimeout(250);
            for (const a of st.actions ?? []) {
              if (a.click) await page.click(a.click, { timeout: 3000 });
              else if (a.fill) await page.fill(a.fill[0], a.fill[1], { timeout: 3000 });
              else if (a.press) await page.keyboard.press(a.press);
              else if (a.wait) await page.waitForTimeout(a.wait);
              await page.waitForTimeout(120);
            }
            const id = theme === 'dark' ? `${st.id}-dark` : st.id;
            const baseFrame = await take(page, { id, viewport: st.viewport ?? DEFAULT_VIEWPORT, caption: st.caption ?? '', file: `${rel(statesFile)}#${st.id}`, theme });
            if (profiles && !String(st.id ?? '').includes('edge-')) {
              const rawProfiles = await page.evaluate(() => (
                typeof window.gateDataProfiles === 'function' && typeof window.gateSetDataProfile === 'function'
                  ? window.gateDataProfiles()
                  : null
              )).catch(() => null);
              const norm = normalizeProfiles(rawProfiles);
              const baseProfile = norm.find((p) => p.id === 'typical' || p.id === 'default')?.id ?? norm[0]?.id ?? 'typical';
              const extraProfiles = norm.filter((p) => p.id !== baseProfile && p.id !== 'typical' && p.id !== 'default');
              if (extraProfiles.length) {
                baseFrame._hasProfiles = true;
                baseFrame._baseProfile = baseProfile;
                for (const prof of extraProfiles) {
                  await page.evaluate((p) => { window.gateSetDataProfile(p); }, prof.id);
                  await page.waitForTimeout(150);
                  const pid = `${id}--${safeSlug(prof.id)}`;
                  const pf = await take(page, {
                    id: pid,
                    viewport: st.viewport ?? DEFAULT_VIEWPORT,
                    caption: `${st.caption ?? ''} (${prof.label} data)`.trim(),
                    file: `${rel(statesFile)}#${st.id}`,
                    theme,
                    profile: prof.id,
                    hasProfiles: true,
                  });
                  pf._baseProfile = baseProfile;
                }
                if (keepPages) {
                  await page.evaluate((bp) => { window.gateSetDataProfile(bp); }, baseProfile).catch(() => {});
                }
              }
            }
          } catch (err) {
            failed = true;
            console.log(`    ${basename(dir)} ${st.id}: could not open (${String(err.message).split('\n')[0]})`);
            await page.close();
          }
          if (!failed && !keepPages) await page.close();
        }
      }
    } else {
      for (const file of listFiles(dir, (p) => p.endsWith('.html'), new Set(['captures', 'node_modules', 'scratch', 'craft', 'packs']))) {
        if (only && !only.files.has(file)) continue;
        const f = peekFrame(file);
        if (f) {
          const page = await newPage(f.viewport, f.theme);
          await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
          await page.waitForTimeout(150);
          const domDark = await page.evaluate(() => /^dark$/i.test(document.documentElement.getAttribute('data-theme') || document.body?.getAttribute('data-theme') || ''));
          const isDark = f.theme === 'dark' || domDark;
          if (isDark && f.theme !== 'dark') {
            await page.emulateMedia({ colorScheme: 'dark' });
            await page.waitForTimeout(80);
          }
          await take(page, { id: f.id, viewport: f.viewport, caption: f.caption, file: rel(file), theme: isDark ? 'dark' : 'light' });
          if (!keepPages) await page.close();
          continue;
        }
        const head = readFileSync(file, 'utf8').slice(0, 65536);
        const fileDark = /<(?:html|body)\b[^>]*\bdata-theme\s*=\s*["']dark["']/i.test(head) || /-dark\.html$/i.test(file);
        const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, colorScheme: fileDark ? 'dark' : 'light', deviceScaleFactor: 2 });
        await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
        await page.waitForTimeout(150);
        const sheet = await page.evaluate(() => {
          const pageTheme = document.documentElement.getAttribute('data-theme') || document.body?.getAttribute('data-theme') || '';
          return [...document.querySelectorAll('[data-frame]')].map((el) => ({
            id: el.getAttribute('data-frame'),
            viewport: el.getAttribute('data-viewport'),
            caption: el.getAttribute('data-caption') ?? '',
            isDark: /^dark$/i.test(el.getAttribute('data-theme') || pageTheme),
          }));
        });
        if (!sheet.length) { await page.close(); continue; }
        for (const fr of sheet.filter((x) => !only || only.ids.has(x.id))) {
          const theme = fr.isDark || fileDark ? 'dark' : 'light';
          await take(page, { id: fr.id, viewport: VIEWPORTS[fr.viewport] ? fr.viewport : DEFAULT_VIEWPORT, caption: fr.caption, file: rel(file), rootSel: `[data-frame="${CSS_escape(fr.id)}"]`, theme });
        }
        if (!keepPages) await page.close();
      }
    }
    return { meta, frames, browser, server };
  } catch (err) {
    server?.close();
    await browser.close();
    throw err;
  }
}

export function planJev(frames, checks, { prevByKey = new Map() } = {}) {
  const calls = [];
  const reused = [];
  const seen = new Map();
  for (const fr of frames) {
    const patCount = {};
    for (const e of fr.data.elements) patCount[e.pattern] = (patCount[e.pattern] ?? 0) + 1;
    const keptPerPat = {};
    const ordered = [...fr.data.elements].sort((a, b) => (patCount[b.pattern] >= 3) - (patCount[a.pattern] >= 3) || b.words - a.words);
    for (const e of ordered) {
      if (!e.crop || e.box.w < 8 || e.box.h < 8) continue;
      if (patCount[e.pattern] >= 3) { keptPerPat[e.pattern] = (keptPerPat[e.pattern] ?? 0) + 1; if (keptPerPat[e.pattern] > 2) { e.rep_skipped = true; continue; } }
      const ctx = { frame: fr.id, caption: fr.caption, main: fr.main, screen_text: fr.data.screen_text };
      const qs = questionsFor(e, ctx, checks);
      if (!Object.keys(qs).length) continue;
      const key = `${fr.theme ?? 'light'}|${e.role}|${e.tag}|${normText(e.text || e.aria)}`;
      e.key = key;
      if (seen.has(key)) { reused.push({ frame: fr.id, el: e, from: seen.get(key), why: 'same element on another screen' }); continue; }
      const prev = prevByKey.get(`${fr.id}|${key}`);
      if (prev && prev.crop_hash === e.crop_hash && prev.jev) { reused.push({ frame: fr.id, el: e, prev, why: 'unchanged since last round' }); seen.set(key, { prev }); continue; }
      const call = { frame: fr.id, ctx, el: e, qs };
      seen.set(key, call);
      calls.push(call);
    }
  }
  return { calls, reused };
}

export function estimateTokens(calls) {
  const hist = existsSync(USAGE_LOG) ? readFileSync(USAGE_LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((u) => u.input_tokens) : [];
  const perQ = 60;
  const base = hist.length >= 10 ? Math.round(hist.reduce((s, u) => s + u.input_tokens - perQ * (u.questions ?? 0), 0) / hist.length) : J.est_tokens_per_call - 6 * perQ;
  const total = calls.reduce((s, c) => s + base + perQ * Object.keys(c.qs).length + (Object.values(c.qs).some((q) => q.check === 'far_from_subject') ? base : 0), 0);
  return { calls: calls.length, per_call_base: base, input_tokens: total, from_history: hist.length >= 10 };
}

function earlierFixes(dir) {
  const cd = join(dir, 'craft');
  if (!existsSync(cd)) return [];
  return readdirSync(cd).filter((x) => /^fixed-r\d+\.json$/.test(x)).sort().flatMap((f) => {
    try { const j = readJson(join(cd, f)); return (j.items ?? []).map((it) => ({ round: j.round, frame: it.frame, element_text: it.element_text, action: it.action, change: it.change })); } catch { return []; }
  });
}

export async function checkDirection(dir, { round = 0, dark = false, profiles = false, screens = null, prev, jev = getDecisionsConfig().enabled, shadow = true, runId = `craft-${new Date().toISOString().slice(0, 16)}`, tokenCap = J.token_cap_per_run, spent = { input: 0 } } = {}) {
  dir = resolve(dir);
  if (inLive(dir)) jev = false; // the paid checks never run inside a live round
  const owner = ownerRules();
  const only = screens?.length ? (existsSync(join(dir, 'states.json')) ? pickStates(readJson(join(dir, 'states.json')), screens) : pickFrames(dir, screens)) : null;
  if (only?.unknown.length) throw Object.assign(new Error(`${rel(dir)} has no ${only.unknown.join(', ')}. It has: ${only.known.join(', ')}`), { code: 'UNKNOWN_SCREEN' });
  const fid = fidelityOf(dir);
  const exemptions = craftExemptionsFor(dir);
  const { rules, inScope, shadow: shadowSet, actFactor } = scopes(fid, exemptions);
  if (prev === undefined) { const pp = join(dir, 'craft', `check-r${round - 1}.json`); prev = round > 0 && existsSync(pp) ? readJson(pp) : null; }
  const useShadow = shadow && round === 0 && !only;
  const checks = new Set([...inScope, ...(useShadow ? shadowSet : [])]);
  const cropDir = jev ? join(dir, 'craft', 'crops') : null;
  const keepPages = Boolean(jev && checks.has('far_from_subject'));
  const { meta, frames, browser, server } = await collectDirection(dir, { cropDir, dark, profiles, keepPages, only, rules: owner.checked });
  const findings = [];
  const usage = { calls: 0, input_tokens: 0, output_tokens: 0, reused: 0 };
  try {
    for (const fr of frames) findings.push(...scriptFindings(fr, fr.data, checks, { actFactor, rules: owner.checked }));
    const badRules = new Map(frames.flatMap((fr) => fr.data.rule_errors ?? []).map((e) => [e.rule, e.why]));
    for (const w of [...owner.warnings, ...[...badRules].map(([id, why]) => `${id}: ${why}`)]) console.warn(`  warning: ${w}`);
    const look = [...owner.look, ...owner.checked.filter((r) => badRules.has(r.id)).map(({ id, text }) => ({ id, text }))];

    const prevByKey = new Map();
    if (prev) for (const el of prev.elements ?? []) if (el.key) prevByKey.set(`${el.frame}|${el.key}`, el);
    const { calls, reused } = jev ? planJev(frames, checks, { prevByKey }) : { calls: [], reused: [] };
    const est = estimateTokens(calls);
    if (spent.input + est.input_tokens > tokenCap) {
      const err = new Error(`Jev estimate ${est.input_tokens} tokens for ${basename(dir)} round ${round} would exceed cap (${spent.input}/${tokenCap}).`);
      err.code = 'OVER_CAP'; err.estimate = est;
      throw err;
    }
    console.log(`  ${basename(dir)} r${round}: ${frames.length} screens, ${frames.reduce((s, f) => s + f.data.elements.length, 0)} elements, ${calls.length} Jev calls (est. ${est.input_tokens} tokens), ${reused.length} reused${exemptions.length ? ` (exempt: ${exemptions.join(', ')})` : ''}`);

    const answersByKey = new Map();
    await mapLimit(calls, J.concurrency, async (call) => {
      const { state, questions } = jevPayload(call.el, call.ctx, call.qs);
      const images = { crop: call.el.crop };
      if (Object.values(call.qs).some((q) => q.check === 'far_from_subject')) {
        const fr = frames.find((f) => f.id === call.frame);
        if (fr?._page) {
          const shot = join(cropDir, `${call.frame}--screen-${call.el.crop_hash}.png`);
          await withPageLock(fr._page, async () => {
            if (fr._hasProfiles) {
              await fr._page.evaluate((p) => { if (typeof window.gateSetDataProfile === 'function') window.gateSetDataProfile(p); }, fr.profile ?? fr._baseProfile ?? 'typical');
              await fr._page.waitForTimeout(100);
            }
            await fr._page.evaluate((sel) => {
              const el = document.querySelector(sel);
              if (el) {
                el.style.outline = '4px solid red';
                el.scrollIntoView({ block: 'center', inline: 'nearest' });
              }
            }, call.el.sel);
            try {
              await fr._page.screenshot({ path: shot, fullPage: true });
            } finally {
              await fr._page.evaluate((sel) => { const el = document.querySelector(sel); if (el) el.style.outline = ''; }, call.el.sel);
            }
          });
          images.screen = shot;
        }
      }
      let res;
      try {
        res = await jevCall({ state, questions }, images);
      } catch (err) {
        usage.errors = (usage.errors ?? 0) + 1;
        call.el.jev_error = String(err.message).slice(0, 160);
        console.log(`    jev failed on ${call.frame} ${call.el.sel}: ${call.el.jev_error}`);
        return;
      }
      const u = res.usage?.jev ?? {};
      usage.calls++; usage.input_tokens += u.input_tokens ?? 0; usage.output_tokens += u.output_tokens ?? 0;
      spent.input += u.input_tokens ?? 0;
      ensureDir(dirname(USAGE_LOG));
      appendFileSync(USAGE_LOG, JSON.stringify({ at: new Date().toISOString(), run: runId, dir: basename(dir), round, frame: call.frame, sel: call.el.sel, questions: Object.keys(questions).length, input_tokens: u.input_tokens ?? null, output_tokens: u.output_tokens ?? null, latency_ms: res.latencyMs }) + '\n');
      const ans = {};
      for (const [qid, q] of Object.entries(call.qs)) {
        const kind = STYLE === 'kind' && CHECKS[q.check].kind;
        const p = kind ? res.answers.kind?.probabilities?.[kind] : res.answers[qid]?.p;
        if (p == null) continue;
        ans[qid] = { check: q.check, word: q.word, p, problem_p: Number(problemP(q.check, p, call.el).toFixed(3)) };
      }
      call.el.jev = ans;
      answersByKey.set(call.el.key, ans);
    });
    for (const r of reused) {
      r.el.jev = r.prev ? r.prev.jev : (r.from.el?.jev ?? r.from.prev?.jev ?? answersByKey.get(r.el.key));
      r.el.jev_reused = r.why;
      usage.reused++;
    }

    for (const fr of frames) for (const e of fr.data.elements) {
      for (const a of Object.values(e.jev ?? {})) {
        let st = statusOf(a.problem_p, a.check);
        if (st === 'pass') continue;
        if (st === 'act' && !J.act_checks.includes(a.check)) st = 'maybe';
        findings.push({ check: a.check, who: 'jev', frame: fr.id, sel: e.sel, box: e.box, text: (e.text || e.aria).slice(0, 160), p: a.problem_p, raw_p: a.p, status: st, ...(a.word !== undefined ? { word: a.word } : {}), ...(e.jev_reused ? { reused: e.jev_reused } : {}), crop: e.crop ? rel(e.crop) : null });
      }
    }
    for (const f of findings) {
      f.status ??= 'act';
      f.level = CHECKS[f.check].level;
      f.scope = inScope.has(f.check) ? 'in' : 'shadow';
      f.id ??= createHash('sha1').update(`${f.frame}|${f.check}|${f.word ?? ''}|${normText(f.text) || f.sel}`).digest('hex').slice(0, 10);
    }

    const result = {
      dir: rel(dir), round, ...(only ? { screens: [...only.ids] } : {}), fidelity: fid, exemptions, checked_at: new Date().toISOString(),
      thresholds: T, checks_in_scope: [...inScope], checks_shadow: useShadow ? [...shadowSet] : [],
      frames: frames.map((f) => ({ id: f.id, file: f.file, caption: f.caption, theme: f.theme, main: f.main, elements: f.data.elements.length, containers: f.data.containers.length })),
      usage, findings,
      elements: frames.flatMap((f) => f.data.elements.map((e) => ({ frame: f.id, sel: e.sel, key: e.key, role: e.role, role_name: e.role_name, text: e.text.slice(0, 200), aria: e.aria, box: e.box, clickable_dom: e.clickable_dom, crop_hash: e.crop_hash, crop: e.crop ? rel(e.crop) : null, jev: e.jev ?? null, jev_error: e.jev_error ?? null, jev_reused: e.jev_reused ?? null, rep_skipped: e.rep_skipped ?? false }))),
      meta: { name: meta.name, screens: meta.screens ?? {} },
    };
    const settled = settledIds(dir);
    for (const f of findings) if (settled.has(f.id) && f.check !== 'owner_rule') f.settled = settled.get(f.id);
    const outFile = join(dir, 'craft', only ? 'check-screens.json' : `check-r${round}.json`);
    writeJson(outFile, result);

    const toFix = findings.filter((x) => x.scope === 'in' && x.status === 'act' && !x.settled);
    writeJson(join(dir, 'craft-check.json'), {
      _what: 'Craft check findings for prompts/craft-fix.md. Orchestrator and fixer only: the board, reviewers and owner never see this file.',
      round, max_rounds: MAX_ROUNDS, ...(only ? { screens: [...only.ids] } : {}), fidelity: fid, exemptions, checked_at: result.checked_at,
      to_fix: round < MAX_ROUNDS ? toFix : [],
      left_after_last_round: round >= MAX_ROUNDS ? toFix : [],
      maybe: findings.filter((x) => x.scope === 'in' && x.status === 'maybe' && !x.settled),
      settled: [...settled].map(([id, action]) => ({ id, action })),
      rules: Object.fromEntries(Object.entries(rules).filter(([, r]) => r.on !== false).map(([k, r]) => [k, r.rule])),
      rules_off: Object.entries(rules).filter(([, r]) => r.on === false).map(([k]) => k),
      rules_to_look_at: look,
      earlier: earlierFixes(dir),
      full: rel(outFile),
    });
    return { ...result, outFile };
  } finally {
    server?.close();
    await browser.close();
  }
}

export function targetDirs(target) {
  for (const c of [resolve(target), join(LAB, target)]) if (existsSync(join(c, 'captures/manifest.json'))) return [c];
  for (const base of [join(LAB, 'stages', target), resolve(target), join(LAB, target)]) {
    if (inLive(base) || !existsSync(base) || !statSync(base).isDirectory()) continue;
    const dirs = [];
    for (const d of readdirSync(base).sort()) {
      if (NOT_DIRECTIONS.has(d)) continue;
      const p = join(base, d);
      if (!statSync(p).isDirectory()) continue;
      if (existsSync(join(p, 'captures/manifest.json'))) {
        dirs.push(p);
      } else {
        for (const child of readdirSync(p).sort()) {
          if (NOT_DIRECTIONS.has(child)) continue;
          const cp = join(p, child);
          if (statSync(cp).isDirectory() && existsSync(join(cp, 'captures/manifest.json'))) dirs.push(cp);
        }
      }
    }
    if (dirs.length) return dirs;
  }
  return [];
}

const isMain = process.argv[1] && (() => {
  try { return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return resolve(process.argv[1]) === fileURLToPath(import.meta.url); }
})();
if (isMain) {
  const argv = process.argv.slice(2);
  const flag = (n) => { const i = argv.indexOf(n); if (i < 0) return null; const v = argv[i + 1]; argv.splice(i, 2); return v; };
  const has = (n) => { const i = argv.indexOf(n); if (i < 0) return false; argv.splice(i, 1); return true; };
  const round = Number(flag('--round') ?? 0);
  const noJev = has('--no-jev');
  const forceJev = has('--jev');
  const noShadow = has('--no-shadow');
  const dark = has('--dark');
  const profiles = has('--profiles');
  const screens = flag('--screens')?.split(',').map((s) => s.trim()).filter(Boolean) ?? null;
  if (has('--mock')) process.env.DESIGN_LAB_DECIDE_MOCK = '1';
  const [cmd, target] = argv;
  const dirs = target ? targetDirs(target) : [];
  if (!['check', 'estimate'].includes(cmd) || !dirs.length) {
    console.error('usage: craft.mjs check|estimate <stage|dir> [--screens id,id] [--round N] [--dark] [--profiles] [--no-jev] [--jev] [--no-shadow] [--mock]');
    process.exit(2);
  }
  const jev = noJev ? false : forceJev || getDecisionsConfig().enabled;
  if (cmd === 'estimate') {
    let total = 0;
    for (const d of dirs) {
      const { inScope, shadow } = scopes(fidelityOf(d), craftExemptionsFor(d));
      let server = null;
      let browser = null;
      try {
        const collected = await collectDirection(d, { cropDir: join(d, 'craft', 'crops'), dark, profiles, keepPages: false });
        server = collected.server;
        browser = collected.browser;
        const { calls, reused } = planJev(collected.frames, new Set([...inScope, ...(round === 0 && !noShadow ? shadow : [])]));
        const est = estimateTokens(calls);
        total += est.input_tokens;
        console.log(`${rel(d)}: ${calls.length} Jev calls, ${reused.length} reused, est. ${est.input_tokens} input tokens`);
      } finally {
        server?.close();
        await browser?.close();
      }
    }
    console.log(`total est. ${total} input tokens (cap ${J.token_cap_per_run}${jev ? '' : '; Jev is off: decisions.enabled is false'})`);
  } else {
    const spent = { input: 0 };
    const toFix = [];
    for (const d of dirs) {
      try {
        const res = await checkDirection(d, { round, dark, profiles, screens, jev, shadow: !noShadow && round === 0, spent });
        const n = readJson(join(d, 'craft-check.json')).to_fix.length;
        if (n) toFix.push(basename(d));
        console.log(`${rel(d)} r${round}: ${n} to fix, ${res.findings.filter((f) => f.status === 'maybe' && f.scope === 'in').length} maybe, ${res.findings.filter((f) => f.scope === 'shadow').length} shadow; jev ${res.usage.calls} calls, ${res.usage.input_tokens} tokens`);
      } catch (err) {
        if (err.code === 'OVER_CAP') { console.error(err.message); process.exit(3); }
        if (err.code === 'UNKNOWN_SCREEN') { console.error(err.message); process.exit(2); }
        throw err;
      }
    }
    if (!screens) console.log(toFix.length && round < MAX_ROUNDS
      ? `next: node tools/jobs.mjs craft-fix ${target} --round ${round + 1} (${toFix.join(', ')}), re-capture, then craft.mjs check ${target} --round ${round + 1}`
      : `done: nothing left for the craft fixer${round >= MAX_ROUNDS ? ` (round ${MAX_ROUNDS} is the last)` : ''}.`);
  }
}
