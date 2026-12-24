// Deterministic Tier 0 DOM craft linter — zero API keys, zero network, zero Keychain.
// Shared by tools/capture.mjs (runs automatically during every builder's capture into
// captures/craft-dom.json so builders fix deterministic craft issues on pass 1!) and
// tools/craft.mjs (combines this Tier 0 pass with optional Tier 1 Jev element checks).
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { CONFIG, LAB, craftExemptionsFor, rel } from './lib.mjs';

const C = CONFIG.craft ?? {};

export const BUDGETS = {
  label_words: 3,
  paragraph_words: 25,
  words_per_region: 45,
  controls_per_region: 7,
  height_tolerance_px: 4,
  ...(C.budgets ?? {}),
};

export const DOM_CHECKS = {
  instruction_text: { who: 'script', level: 6, name: 'Instructions on screen' },
  long_label: { who: 'script', level: 6, name: 'Long control labels' },
  word_budget: { who: 'script', level: 6, name: 'Word budget per region' },
  long_paragraph: { who: 'script', level: 6, name: 'Paragraph over the word limit' },
  internal_words: { who: 'script', level: 6, name: "The build's own words on screen" },
  nested_box: { who: 'script', level: 4, name: 'Boxes in boxes' },
  too_many_controls: { who: 'script', level: 4, name: 'Too many controls in one region' },
  mixed_heights: { who: 'script', level: 4, name: 'Controls side by side at different heights' },
  ref_by_number: { who: 'script', level: 4, name: 'Reference by number' },
  timestamp: { who: 'script', level: 2, name: 'Timestamps and relative times', rule: true },
};

export const DEFAULT_RULES = {
  no_system_talk: {
    on: true,
    checks: ['system_talks'],
    rule: "The system doesn't talk about itself on the work surface: no restating the user's words, no 'here's what I understood or did', no agent or tool messages.",
  },
  no_history_on_work_surface: {
    on: true,
    checks: ['history', 'timestamp'],
    rule: 'The work surface shows the current state only: no history lists, change logs, before/after, edited marks or timestamps.',
  },
  no_scores_shown: {
    on: true,
    checks: ['scores_shown'],
    rule: "The owner is the judge: no scores, ratings, time estimates or other judges' verdicts shown.",
  },
};

const WORDING = ['instruction_text', 'long_label', 'word_budget', 'long_paragraph', 'internal_words', 'saying_not_showing', 'status_as_words', 'jargon'];
const RULES_CHECKS = ['timestamp', 'system_talks', 'history', 'scores_shown'];

export const DEFAULT_FIDELITIES = {
  probe: { checks: ['instruction_text', 'internal_words', 'nested_box', ...RULES_CHECKS], word_budget_act_factor: 2.0 },
  sketch: { checks: [...WORDING, 'nested_box', ...RULES_CHECKS], word_budget_act_factor: 1.5 },
  sculpt: { checks: [...WORDING, 'nested_box', 'mixed_heights', 'too_many_controls', 'ref_by_number', ...RULES_CHECKS] },
  harden: { checks: [...WORDING, 'nested_box', 'mixed_heights', 'too_many_controls', 'ref_by_number', 'far_from_subject', 'more_weight_than_main', 'repeats_visible', ...RULES_CHECKS] },
  visual: { checks: ['instruction_text', 'internal_words', 'nested_box', 'mixed_heights', ...RULES_CHECKS] },
  polish: { checks: ['instruction_text', 'internal_words', 'looks_clickable', ...RULES_CHECKS] },
  // Legacy aliases
  frames: { checks: [...WORDING, 'nested_box', 'mixed_heights', ...RULES_CHECKS] },
  prototype: { checks: [...WORDING, 'nested_box', 'mixed_heights', 'too_many_controls', 'ref_by_number', 'far_from_subject', 'more_weight_than_main', 'repeats_visible', ...RULES_CHECKS] },
};

const STAGE_FIDELITY = {
  probes: 'probe',
  F0: 'sketch',
  sculpt: 'sculpt',
  harden: 'harden',
  visual: 'visual',
  F3: 'polish',
  F1: 'frames',
  F2: 'prototype',
  ...(C.stage_fidelity ?? {}),
};

export function fidelityOf(dir) {
  const r = rel(resolve(LAB, dir));
  const m = r.match(/(?:^|\/)stages\/(probes|F0|sculpt|harden|visual|F3|F1|F2)(?:\/|$|-)/);
  return (m && STAGE_FIDELITY[m[1]]) || C.fidelity || 'sketch';
}

export function resolvedRules(exemptions = []) {
  const ex = new Set(exemptions);
  const merged = { ...DEFAULT_RULES, ...(C.rules ?? {}) };
  const out = {};
  for (const [k, v] of Object.entries(merged)) {
    if (k.startsWith('_')) continue;
    const base = { ...(DEFAULT_RULES[k] ?? {}), ...(typeof v === 'object' && v ? v : { on: !!v }) };
    out[k] = { ...base, on: ex.has(k) ? false : base.on !== false, exempted: ex.has(k) };
  }
  return out;
}

export function domChecksFor(dir, fid = fidelityOf(dir)) {
  const exemptions = craftExemptionsFor(dir);
  const rules = resolvedRules(exemptions);
  const fids = { ...DEFAULT_FIDELITIES, ...(C.fidelities ?? {}) };
  const off = new Set([
    ...Object.values(rules).filter((r) => r.on === false).flatMap((r) => r.checks ?? []),
    ...(C.checks_off ?? []),
  ]);
  const list = (fids[fid]?.checks ?? DEFAULT_FIDELITIES.sketch.checks).filter((c) => DOM_CHECKS[c] && !off.has(c));
  return {
    fid,
    exemptions,
    rules,
    checks: new Set(list),
    actFactor: fids[fid]?.word_budget_act_factor ?? 1,
  };
}

// Runs inside Playwright page.evaluate(collectInPage, rootSel). Self-contained (no outer closures).
export function collectInPage(rootSel) {
  const root = (rootSel && document.querySelector(rootSel)) || document.body;
  const CONTROL = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], [role=checkbox], [role=switch], [role=menuitem], [role=radio], [onclick], [tabindex]:not([tabindex="-1"])';
  const REGION = 'header, nav, footer, aside, section, article, form, dialog, main, [role=dialog], [role=region], [role=navigation], [role=toolbar], [data-region]';
  const vis = (el) => {
    if (!el || el.nodeType !== 1) return false;
    if (el.closest('[hidden], [aria-hidden="true"], template, script, style')) return false;
    const cs = getComputedStyle(el); const b = el.getBoundingClientRect();
    return b.width >= 2 && b.height >= 2 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05;
  };
  const selOf = (el) => {
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) {
      if (e.id) { parts.unshift('#' + CSS.escape(e.id)); break; }
      const tag = e.tagName.toLowerCase();
      const sibs = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : [];
      parts.unshift(sibs.length > 1 ? `${tag}:nth-of-type(${sibs.indexOf(e) + 1})` : tag);
    }
    return parts.join(' > ');
  };
  const patOf = (el) => {
    const parts = [];
    for (let e = el, i = 0; e && e !== root && i < 4; e = e.parentElement, i++) {
      parts.unshift(e.tagName.toLowerCase() + [...e.classList].slice(0, 2).map((c) => '.' + c).join(''));
    }
    return parts.join('>');
  };
  const boxOf = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) }; };
  const alpha = (c) => {
    const s = String(c ?? '').trim().toLowerCase();
    if (!s || s === 'transparent' || s === 'none') return 0;
    const parseA = (tok) => {
      const t = tok.trim();
      if (t === 'none') return 0;
      const n = t.endsWith('%') ? parseFloat(t) / 100 : Number(t);
      return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1;
    };
    const fn = s.match(/^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(([^)]+)\)$/);
    if (fn) {
      const inner = fn[1].trim();
      if (inner.includes('/')) {
        const after = inner.split('/')[1]?.trim().split(/\s+/)[0];
        return after !== undefined ? parseA(after) : 1;
      }
      const parts = inner.split(/[\s,]+/).filter(Boolean);
      if (/^(?:rgba?|hsla?)\(/.test(s) && parts.length >= 4) return parseA(parts[3]);
      return 1;
    }
    return 1;
  };
  const pointerRoot = (el) => {
    let found = null;
    for (let e = el; e && e !== root; e = e.parentElement) {
      if (getComputedStyle(e).cursor === 'pointer') found = e; else if (found) break;
    }
    return found;
  };
  const ctrlOf = (el) => el.closest(CONTROL) ?? pointerRoot(el);
  const words = (t) => t.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  const norm = (t) => t.replace(/\s+/g, ' ').trim();

  const owners = new Map();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = norm(n.textContent);
    if (!t) continue;
    const p = n.parentElement;
    if (!vis(p) || p.closest('svg, title')) continue;
    const ctrl = ctrlOf(p);
    let owner = ctrl;
    if (!owner) { owner = p; while (owner !== root && getComputedStyle(owner).display === 'inline') owner = owner.parentElement; }
    if (!owners.has(owner)) owners.set(owner, []);
    owners.get(owner).push(t);
  }
  for (const el of root.querySelectorAll(CONTROL)) if (vis(el) && !owners.has(el) && !el.parentElement.closest(CONTROL)) owners.set(el, []);

  const elements = [];
  for (const [el, pieces] of owners) {
    if (!vis(el)) continue;
    const isCtrl = el.matches(CONTROL) || pointerRoot(el) === el;
    const tag = el.tagName.toLowerCase();
    const type = el.getAttribute('type') ?? '';
    const aria = el.getAttribute('aria-label') ?? el.getAttribute('title') ?? '';
    let text = norm(pieces.join(' '));
    if (isCtrl && !text) text = norm(el.innerText || '');
    const isField = ['input', 'textarea', 'select'].includes(tag);
    if (isField && tag !== 'select') text = norm(el.value || '');
    const placeholder = el.getAttribute('placeholder') ?? '';
    const cs = getComputedStyle(el);
    const role = isCtrl ? 'control' : 'text';
    const roleName = el.getAttribute('role') || (tag === 'a' ? 'link' : tag === 'button' ? 'button' : isField ? (type === 'checkbox' ? 'checkbox' : type === 'radio' ? 'radio button' : 'text field') : /^h[1-6]$/.test(tag) ? 'heading' : isCtrl ? 'clickable element' : 'text');
    elements.push({
      sel: selOf(el), pattern: patOf(el), tag, type, role, role_name: roleName, text, aria, placeholder,
      words: words(text), box: boxOf(el), clickable_dom: isCtrl, has_kbd: !isCtrl && !!el.querySelector('kbd'),
      struck: /line-through/.test(cs.textDecorationLine) || !!el.querySelector('s, del, strike'),
      region: (() => { const r = el.closest(REGION); return r ? selOf(r) : 'page'; })(),
      parent: el.parentElement ? selOf(el.parentElement) : null,
      font_px: parseFloat(cs.fontSize), weight: Number(cs.fontWeight) || 400,
    });
  }

  const containers = [];
  for (const el of root.querySelectorAll('*')) {
    if (!vis(el) || el.matches(CONTROL) || el.closest('svg')) continue;
    const cs = getComputedStyle(el);
    const sides = ['Top', 'Right', 'Bottom', 'Left'].filter((s) => parseFloat(cs[`border${s}Width`]) >= 1 && cs[`border${s}Style`] !== 'none' && alpha(cs[`border${s}Color`]) > 0.15).length;
    const shadow = cs.boxShadow && cs.boxShadow !== 'none';
    const modal = el.matches('dialog, [role=dialog]');
    if (!(sides >= 3 || shadow || modal)) continue;
    const b = boxOf(el);
    if (b.w < 60 || b.h < 28 || (!el.firstElementChild && !norm(el.textContent))) continue;
    containers.push({ sel: selOf(el), box: b, frame_kind: modal ? 'dialog' : sides >= 3 ? 'border' : 'shadow', _el: el });
  }
  for (const c of containers) {
    for (let a = c._el.parentElement; a && a !== root; a = a.parentElement) {
      const outer = containers.find((o) => o._el === a);
      if (outer) { c.inside = outer.sel; c.inside_kind = outer.frame_kind; break; }
    }
  }
  containers.forEach((c) => delete c._el);
  return {
    elements,
    containers,
    screen_text: norm(root.innerText || ''),
    page: { w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight },
  };
}

const RX = {
  instruction: [
    /(^|[.!?·:;(—–]\s*)(click|tap|double[- ]?(click|tap)|drag|press|type|hover|swipe|scroll|pinch|long[- ]press)\b/i,
    /\b(you can|you could|then|or|and|just)\s+(click|tap|drag|press|hover|swipe|scroll|type)\b(\s+\S+){0,4}?\s+(to|for)\s/i,
    /\buse\b[^.!?]{1,40}?\bto\b/i,
  ],
  keyLegend: /(^|[\s·|,(])([Ss]pace|[Ee]nter|[Rr]eturn|[Ee]sc|[Ee]scape|[Tt]ab|[Ss]hift|⌘|[Cc]md|[Cc]trl|[Aa]lt|[←→↑↓↵⏎/]|\d\s*[–-]\s*\d|[A-Z0-9](\s*[/,]?\s*[A-Z0-9])?)\s+(to\s+)?(play|pause|move|open|close|select|save|undo|redo|next|prev|previous|skip|go|toggle|search|severity|tag|filter|expand|collapse|delete|edit|file|place|take|add|back|jump)\b/,
  timestamp: [
    /\b\d{1,2}:\d{2}\s?(am|pm)?\b/i,
    /\b\d+\s?(s|sec|secs|seconds?|m|min|mins|minutes?|h|hr|hrs|hours?|d|days?|w|wks?|weeks?|mo|months?|y|yrs?|years?)\s+ago\b/i,
    /\b(just now|yesterday|today at|tomorrow at|last (edited|updated|seen|changed|modified)|edited|updated)\b/i,
    /\b(mon|tue|wed|thu|fri|sat|sun)(day|s|nes|rs|ur|urday)?\.?,?\s+\d{1,2}\b/i,
    /\b\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b/i,
    /\b(jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b/i,
    /\b\d{1,2}\/\d{1,2}\/(\d{2}|\d{4})\b/,
  ],
  ref: [/\b(note|line|item|question|step|row|comment|task|card|section|part|option)\s+#?\d+\b/i, /\b[QS]\d{1,2}\b/, /(^|\s)#\d+\b/],
};

const internalRx = (C.internal_words ?? []).map((w) => ({ w, rx: new RegExp(`(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}]|$)`, 'iu') }));
export const normText = (t) => String(t ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

export function scriptFindings(frame, data, only, { actFactor = 1, budgets = BUDGETS } = {}) {
  const out = [];
  const add = (check, el, detail, extra = {}) => {
    if (!only.has(check)) return;
    const text = (el.text || el.placeholder || el.aria || '').slice(0, 160);
    const id = createHash('sha1').update(`${frame.id}|${check}||${normText(text) || el.sel}`).digest('hex').slice(0, 10);
    out.push({
      id,
      check,
      who: 'script',
      level: DOM_CHECKS[check].level,
      frame: frame.id,
      sel: el.sel,
      box: el.box,
      text,
      detail,
      p: 1,
      status: 'act',
      ...extra,
    });
  };

  const els = data.elements ?? [];
  const patCount = {};
  for (const e of els) patCount[e.pattern] = (patCount[e.pattern] ?? 0) + 1;
  const seenPat = new Set();
  const firstOfPat = (e) => { if (patCount[e.pattern] < 3) return true; if (seenPat.has(e.pattern)) return false; seenPat.add(e.pattern); return true; };
  const firsts = new Set(els.filter(firstOfPat));

  for (const e of els) {
    const t = e.text;
    const unquoted = t.replace(/[“"‘][^”"’]*[”"’]/g, ' ').replace(/^\s*(P\d+|\d{1,2}:\d{2})(\s*[·:]?\s*(P\d+|\d{1,2}:\d{2}))*\s*/, '');
    const ins = (s) => RX.instruction.map((rx) => s.match(rx)).find(Boolean);
    const leg = t.match(RX.keyLegend);
    const textOk = e.role === 'text' || e.words > 2;
    if (textOk && unquoted && ins(unquoted)) add('instruction_text', e, `says how to work the interface: "${ins(unquoted)[0].trim()}"`);
    else if (leg) add('instruction_text', e, `keyboard legend: "${leg[0].trim()}"`);
    else if (e.placeholder && ins(e.placeholder)) add('instruction_text', e, `placeholder says how to work it: "${e.placeholder}"`);
    if (e.role === 'control' && ['button', 'tab', 'menuitem', 'switch', 'checkbox', 'radio'].includes(e.role_name) && e.words > budgets.label_words) {
      add('long_label', e, `${e.words}-word label (limit ${budgets.label_words})`);
    }
    if (e.role === 'text' && e.words > budgets.paragraph_words) {
      add('long_paragraph', e, `${e.words} words in one block (limit ${budgets.paragraph_words})`);
    }
    const ts = RX.timestamp.find((rx) => rx.test(t));
    const bare = ts && ts === RX.timestamp[0] && !/\b\d{1,2}:\d{2}\s?(am|pm)\b/i.test(t) && !RX.timestamp.slice(1).some((rx) => rx.test(t));
    if (t && ts) add('timestamp', e, `time or date: "${t.match(ts)[0]}"`, bare ? { status: 'maybe', p: 0.7 } : {});
    const rf = RX.ref.find((rx) => rx.test(t));
    if (t && rf) add('ref_by_number', e, `refers by number: "${t.match(rf)[0].trim()}"`);
    const iw = internalRx.filter(({ rx }) => rx.test(`${t} ${e.placeholder} ${e.aria}`)).map(({ w }) => w);
    if (iw.length) add('internal_words', e, `build vocabulary on screen: ${iw.join(', ')}`);
  }

  const regions = {};
  for (const e of els) {
    const r = (regions[e.region] ??= { words: 0, controls: new Set(), box: null, sel: e.region });
    if (firsts.has(e)) r.words += e.words;
    if (e.role === 'control') r.controls.add(patCount[e.pattern] >= 3 ? e.pattern : e.sel);
    const b = e.box;
    r.box = r.box
      ? { x: Math.min(r.box.x, b.x), y: Math.min(r.box.y, b.y), w: Math.max(r.box.x + r.box.w, b.x + b.w) - Math.min(r.box.x, b.x), h: Math.max(r.box.y + r.box.h, b.y + b.h) - Math.min(r.box.y, b.y) }
      : { ...b };
  }
  for (const r of Object.values(regions)) {
    if (r.words > budgets.words_per_region) {
      add('word_budget', { sel: r.sel, box: r.box, text: '' },
        `${r.words} words in this region, repeated items counted once (limit ${budgets.words_per_region})`,
        r.words > budgets.words_per_region * actFactor ? {} : { status: 'maybe', p: 0.75 });
    }
    if (r.controls.size > budgets.controls_per_region) {
      add('too_many_controls', { sel: r.sel, box: r.box, text: '' }, `${r.controls.size} kinds of control in this region (limit ${budgets.controls_per_region})`);
    }
  }

  for (const c of data.containers ?? []) {
    if (c.inside) add('nested_box', { sel: c.sel, box: c.box, text: '' }, `${c.frame_kind} box directly inside a ${c.inside_kind} box (${c.inside})`, { outer: c.inside });
  }

  const ctrls = els.filter((e) => e.role === 'control' && !['checkbox', 'radio'].includes(e.type));
  const byParent = {};
  for (const e of ctrls) (byParent[e.parent] ??= []).push(e);
  for (const group of Object.values(byParent)) {
    for (let i = 0; i < group.length; i++) {
      for (let k = i + 1; k < group.length; k++) {
        const [a, b] = [group[i], group[k]];
        const overlap = Math.min(a.box.y + a.box.h, b.box.y + b.box.h) - Math.max(a.box.y, b.box.y);
        if (overlap > 0 && Math.abs(a.box.h - b.box.h) > budgets.height_tolerance_px) {
          const small = a.box.h < b.box.h ? a : b;
          const big = small === a ? b : a;
          add('mixed_heights', small, `${small.box.h}px tall next to "${(big.text || big.aria).slice(0, 30)}" at ${big.box.h}px`);
        }
      }
    }
  }
  return out;
}
