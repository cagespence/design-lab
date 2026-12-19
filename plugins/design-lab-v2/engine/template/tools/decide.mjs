// Shared zero-dependency System 1 Decision API library + CLI (Jev + Gemini Decision 2).
//
//   node tools/decide.mjs status [--json]
//   node tools/decide.mjs test [--providers auto|jev|gemini|both] [--mock]
//
// Zero npm dependencies: pure Node 20+ built-ins and native fetch.
// Credentials come from environment variables first, with an opt-in macOS Keychain fallback
// only for the orchestrator (never when DESIGN_LAB_MODE is set). Secrets are never printed.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG, LAB, ensureDir, readJson, rel, writeJson } from './lib.mjs';

const JEV_API_URL = 'https://api.typesafe.ai/v1/systemone';
const GEMINI_API_URL = 'https://generativelanguage.googleapis.com/v1beta/decisions';

export const DEFAULT_DECISIONS_CONFIG = {
  enabled: false,
  mode: 'shadow',
  providers: 'auto',
  keychain: true,
  gemini_resolution: 'medium',
  jev_model: 'jev-latest',
  gemini_model: 'gemini-decision-2',
  thresholds: {
    fail: 0.75,
    uncertain_low: 0.40,
    split: 0.30,
    audit_sample: 0.1,
  },
};

export function getDecisionsConfig() {
  const raw = CONFIG.decisions && typeof CONFIG.decisions === 'object' ? CONFIG.decisions : {};
  const rawThresholds = raw.thresholds && typeof raw.thresholds === 'object' ? raw.thresholds : {};
  return {
    ...DEFAULT_DECISIONS_CONFIG,
    ...raw,
    thresholds: {
      ...DEFAULT_DECISIONS_CONFIG.thresholds,
      ...rawThresholds,
    },
  };
}

export function isMockMode(flag = false) {
  return Boolean(flag || process.env.DESIGN_LAB_DECIDE_MOCK === '1');
}

// ---- Auth (env first, macOS Keychain fallback for orchestrator only) ----

function canUseKeychain() {
  if (process.platform !== 'darwin') return false;
  if (process.env.DESIGN_LAB_MODE || process.env.CLAUDE_CODE_SUBAGENT || process.env.AGENT_ID) return false;
  return getDecisionsConfig().keychain !== false;
}

function readKeychain(service) {
  if (!canUseKeychain()) return null;
  try {
    const val = execFileSync('security', ['find-generic-password', '-s', service, '-w'], {
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8',
      timeout: 5000,
    }).trim();
    return val || null;
  } catch {
    return null;
  }
}

function resolveSecret(envNames) {
  for (const name of envNames) {
    const v = process.env[name];
    if (v && v.trim()) return { value: v.trim(), source: `env:${name}` };
  }
  if (canUseKeychain()) {
    for (const name of envNames) {
      const v = readKeychain(name);
      if (v) return { value: v, source: `keychain:${name}` };
    }
  }
  return { value: null, source: null };
}

export function getJevToken() {
  return resolveSecret(['JEV_TOKEN', 'TYPESAFE_API_KEY']).value;
}

export function getGeminiApiKey() {
  return resolveSecret(['GEMINI_API_KEY', 'GOOGLE_API_KEY']).value;
}

export function describeAuth() {
  const jev = resolveSecret(['JEV_TOKEN', 'TYPESAFE_API_KEY']);
  const gemini = resolveSecret(['GEMINI_API_KEY', 'GOOGLE_API_KEY']);
  return {
    keychain_allowed: canUseKeychain(),
    jev: { available: Boolean(jev.value), source: jev.source },
    gemini: { available: Boolean(gemini.value), source: gemini.source },
  };
}

export function availableProviders({ mock = false } = {}) {
  if (isMockMode(mock)) return ['jev', 'gemini'];
  const out = [];
  if (getJevToken()) out.push('jev');
  if (getGeminiApiKey()) out.push('gemini');
  return out;
}

export function resolveProviders(requested = 'auto', { mock = false } = {}) {
  const useMock = isMockMode(mock);
  const avail = availableProviders({ mock: useMock });
  if (Array.isArray(requested)) {
    const list = requested.filter((p) => p === 'jev' || p === 'gemini');
    const missing = list.filter((p) => !avail.includes(p));
    if (missing.length) throw new Error(`Missing credentials for provider(s): ${missing.join(', ')}.`);
    return list;
  }
  if (requested === 'auto' || !requested) return avail;
  if (requested === 'both') {
    const missing = ['jev', 'gemini'].filter((p) => !avail.includes(p));
    if (missing.length) throw new Error(`--providers both requires credentials for both jev and gemini (missing: ${missing.join(', ')}).`);
    return ['jev', 'gemini'];
  }
  if (requested === 'jev' || requested === 'gemini') {
    if (!avail.includes(requested)) throw new Error(`Missing credentials for provider "${requested}".`);
    return [requested];
  }
  throw new Error(`Unknown providers setting "${requested}" (use auto, jev, gemini, or both).`);
}

// ---- Cross-platform image preparation (cached under stages/tmp/img-cache) ----

let cachedImageMagick = undefined;
function detectImageMagick() {
  if (cachedImageMagick !== undefined) return cachedImageMagick;
  for (const probe of [
    { convert: ['magick'], identify: ['magick', 'identify'] },
    { convert: ['convert'], identify: ['identify'] },
  ]) {
    try {
      execFileSync(probe.convert[0], ['-version'], { stdio: 'ignore', timeout: 3000 });
      cachedImageMagick = probe;
      return probe;
    } catch { /* try next */ }
  }
  cachedImageMagick = null;
  return null;
}

function getSipsDimensions(p) {
  const out = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', p], { encoding: 'utf8' });
  const width = Number(out.match(/pixelWidth:\s*(\d+)/)?.[1] ?? 0);
  const height = Number(out.match(/pixelHeight:\s*(\d+)/)?.[1] ?? 0);
  return { width, height };
}

function getMagickDimensions(im, p) {
  const [cmd, ...prefix] = im.identify;
  const out = execFileSync(cmd, [...prefix, '-format', '%w %h', p], { encoding: 'utf8' }).trim();
  const [w, h] = out.split(/\s+/).map(Number);
  return { width: w || 0, height: h || 0 };
}

function sniffRawDimensions(buf, format) {
  if (format === 'png' && buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  return { width: null, height: null };
}

function formatFromExt(p) {
  const e = extname(p).toLowerCase();
  if (e === '.png') return { format: 'png', mimeType: 'image/png' };
  if (e === '.webp') return { format: 'webp', mimeType: 'image/webp' };
  return { format: 'jpg', mimeType: 'image/jpeg' };
}

/**
 * Prepares an image for both Jev Vision (280..1568px each side, <=2.45M px) and Gemini Decisions.
 * Caches resized JPEGs under <LAB>/stages/tmp/img-cache keyed by path + mtime + options.
 */
export function prepareImage(srcPath, { maxSide = 1440, minSide = 280, quality = 82 } = {}) {
  const absPath = resolve(srcPath);
  if (!existsSync(absPath)) throw new Error(`Image not found: ${srcPath}`);
  const { mtimeMs } = statSync(absPath);
  const cacheDir = ensureDir(join(LAB, 'stages/tmp/img-cache'));
  const key = createHash('sha1').update(`${absPath}:${mtimeMs}:${maxSide}:${minSide}:${quality}`).digest('hex').slice(0, 16);
  const outPath = join(cacheDir, `${key}.jpg`);
  const metaPath = join(cacheDir, `${key}.json`);

  if (existsSync(metaPath)) {
    const meta = readJson(metaPath);
    const cachedFile = meta.cachedPath ?? outPath;
    if (existsSync(cachedFile)) {
      return {
        ...meta,
        path: cachedFile,
        base64: readFileSync(cachedFile).toString('base64'),
      };
    }
  }

  if (process.platform === 'darwin') {
    const orig = getSipsDimensions(absPath);
    if (!orig.width || !orig.height) throw new Error(`Could not read image dimensions for ${srcPath}`);

    const sipsArgs = ['-s', 'format', 'jpeg', '-s', 'formatOptions', String(quality)];
    if (Math.max(orig.width, orig.height) > maxSide) sipsArgs.push('-Z', String(maxSide));
    sipsArgs.push(absPath, '--out', outPath);
    execFileSync('sips', sipsArgs, { stdio: 'ignore' });

    let cur = getSipsDimensions(outPath);
    let padded = false;

    if (cur.width < minSide || cur.height < minSide) {
      const maxRatio = Math.min(maxSide / cur.width, maxSide / cur.height);
      const neededScale = Math.max(minSide / cur.width, minSide / cur.height);
      if (neededScale <= maxRatio && neededScale <= 2.5) {
        const newMax = Math.min(maxSide, Math.ceil(Math.max(cur.width, cur.height) * neededScale));
        execFileSync('sips', ['-Z', String(newMax), outPath, '--out', outPath], { stdio: 'ignore' });
        cur = getSipsDimensions(outPath);
      }
      if (cur.width < minSide || cur.height < minSide) {
        const padW = Math.max(cur.width, minSide);
        const padH = Math.max(cur.height, minSide);
        execFileSync('sips', ['-p', String(padH), String(padW), '--padColor', '1A1A1E', outPath, '--out', outPath], { stdio: 'ignore' });
        cur = getSipsDimensions(outPath);
        padded = true;
      }
    }

    if (cur.width > 1568 || cur.height > 1568 || cur.width * cur.height > 2_450_000) {
      const cap = cur.width * cur.height > 2_450_000
        ? Math.min(1568, Math.floor(Math.max(cur.width, cur.height) * Math.sqrt(2_400_000 / (cur.width * cur.height))))
        : 1568;
      execFileSync('sips', ['-Z', String(cap), outPath, '--out', outPath], { stdio: 'ignore' });
      cur = getSipsDimensions(outPath);
    }

    const meta = {
      origWidth: orig.width,
      origHeight: orig.height,
      width: cur.width,
      height: cur.height,
      padded,
      mimeType: 'image/jpeg',
      format: 'jpg',
      cachedPath: outPath,
    };
    writeFileSync(metaPath, JSON.stringify(meta, null, 2));
    return { ...meta, path: outPath, base64: readFileSync(outPath).toString('base64') };
  }

  const im = detectImageMagick();
  if (im) {
    const orig = getMagickDimensions(im, absPath);
    const [cmd, ...prefix] = im.convert;
    const args = [...prefix, absPath, '-auto-orient'];
    if (orig.width && orig.height && Math.max(orig.width, orig.height) > maxSide) {
      args.push('-resize', `${maxSide}x${maxSide}>`);
    }
    args.push('-quality', String(quality), outPath);
    execFileSync(cmd, args, { stdio: 'ignore' });

    let cur = getMagickDimensions(im, outPath);
    let padded = false;
    if (cur.width && cur.height && (cur.width < minSide || cur.height < minSide)) {
      const maxRatio = Math.min(maxSide / cur.width, maxSide / cur.height);
      const neededScale = Math.max(minSide / cur.width, minSide / cur.height);
      if (neededScale <= maxRatio && neededScale <= 2.5) {
        const newMax = Math.min(maxSide, Math.ceil(Math.max(cur.width, cur.height) * neededScale));
        execFileSync(cmd, [...prefix, outPath, '-resize', `${newMax}x${newMax}`, '-quality', String(quality), outPath], { stdio: 'ignore' });
        cur = getMagickDimensions(im, outPath);
      }
      if (cur.width < minSide || cur.height < minSide) {
        const padW = Math.max(cur.width, minSide);
        const padH = Math.max(cur.height, minSide);
        execFileSync(cmd, [...prefix, outPath, '-background', '#1A1A1E', '-gravity', 'center', '-extent', `${padW}x${padH}`, '-quality', String(quality), outPath], { stdio: 'ignore' });
        cur = getMagickDimensions(im, outPath);
        padded = true;
      }
    }
    if (cur.width > 1568 || cur.height > 1568) {
      execFileSync(cmd, [...prefix, outPath, '-resize', '1568x1568>', '-quality', String(quality), outPath], { stdio: 'ignore' });
      cur = getMagickDimensions(im, outPath);
    }

    const meta = {
      origWidth: orig.width || null,
      origHeight: orig.height || null,
      width: cur.width || null,
      height: cur.height || null,
      padded,
      mimeType: 'image/jpeg',
      format: 'jpg',
      cachedPath: outPath,
    };
    writeFileSync(metaPath, JSON.stringify(meta, null, 2));
    return { ...meta, path: outPath, base64: readFileSync(outPath).toString('base64') };
  }

  // Raw fallback when neither sips nor ImageMagick is installed.
  const buf = readFileSync(absPath);
  const { format, mimeType } = formatFromExt(absPath);
  const dims = sniffRawDimensions(buf, format);
  return {
    origWidth: dims.width,
    origHeight: dims.height,
    width: dims.width,
    height: dims.height,
    padded: false,
    mimeType,
    format,
    path: absPath,
    base64: buf.toString('base64'),
  };
}

// ---- HTTP retry helper ----

async function postJsonWithRetry(url, { headers, body, label, backoffMs = 800, maxAttempts = 3, timeoutMs = 60_000 }) {
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const t0 = performance.now();
      const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
      const latencyMs = Math.round(performance.now() - t0);
      const text = await res.text();
      if (!res.ok) {
        const retryable = res.status === 429 || res.status >= 500;
        if (retryable && attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, attempt * backoffMs));
          continue;
        }
        const err = new Error(`${label} HTTP ${res.status}: ${text.slice(0, 400)}`);
        err.retryable = false;
        throw err;
      }
      return { data: JSON.parse(text), latencyMs };
    } catch (err) {
      lastErr = err;
      if (err?.retryable === false || attempt >= maxAttempts) throw err;
      await new Promise((r) => setTimeout(r, attempt * backoffMs));
    }
  }
  throw lastErr;
}

// ---- Native fetch Jev adapter ----

export async function callJev({ state, questions, images = {}, model, maxSide = 1440, minSide = 280, quality = 82, token } = {}) {
  const cfg = getDecisionsConfig();
  const apiToken = token ?? getJevToken();
  if (!apiToken) {
    throw new Error('Missing JEV_TOKEN (set env JEV_TOKEN or TYPESAFE_API_KEY, or store in macOS Keychain).');
  }
  const useModel = model ?? cfg.jev_model ?? 'jev-latest';
  const hasImages = Object.keys(images).length > 0;
  const hasBox = Object.values(questions).some((q) => q.type === 'box');

  const assets = {};
  const imageMeta = {};
  for (const [key, filePath] of Object.entries(images)) {
    const prep = prepareImage(filePath, { maxSide, minSide, quality });
    assets[key] = { type: 'image', format: prep.format, data_base64: prep.base64 };
    imageMeta[key] = { width: prep.width, height: prep.height, padded: prep.padded };
  }

  // Normalize noul criteria to Jev's { true, false } schema; preserve choice images-in-criteria verbatim.
  const normalizedQuestions = {};
  for (const [qid, q] of Object.entries(questions)) {
    const copy = { ...q };
    if (copy.type === 'noul' && copy.criteria && typeof copy.criteria === 'object') {
      const c = {};
      const t = copy.criteria.true ?? copy.criteria.true_description;
      const f = copy.criteria.false ?? copy.criteria.false_description;
      const hasVal = (v) => (typeof v === 'string' && v.trim()) || (v != null && typeof v === 'object' && Object.keys(v).length > 0);
      if (hasVal(t)) c.true = t;
      if (hasVal(f)) c.false = f;
      if (Object.keys(c).length) copy.criteria = c;
      else delete copy.criteria;
    }
    normalizedQuestions[qid] = copy;
  }

  const body = {
    model: useModel,
    state,
    questions: normalizedQuestions,
    ...(hasImages ? { assets } : {}),
  };

  const headers = {
    Authorization: `Bearer ${apiToken}`,
    'Content-Type': 'application/json',
  };
  if (hasImages || hasBox) headers['TypeSafe-Danger-Zone-Images'] = 'true';

  const { data, latencyMs } = await postJsonWithRetry(JEV_API_URL, {
    headers,
    body,
    label: 'Jev API',
    backoffMs: 800,
  });

  return {
    provider: 'jev',
    model: data.model ?? useModel,
    latencyMs,
    usage: data.usage ?? null,
    imageMeta,
    answers: data.answers ?? {},
    skipped: [],
  };
}

// ---- Native fetch Gemini Decision 2 adapter ----

export async function callGemini({ state, questions, images = {}, model, resolution, maxSide = 1440, minSide = 280, quality = 82, apiKey } = {}) {
  const cfg = getDecisionsConfig();
  const key = apiKey ?? getGeminiApiKey();
  if (!key) {
    throw new Error('Missing GEMINI_API_KEY (set env GEMINI_API_KEY or GOOGLE_API_KEY, or store in macOS Keychain).');
  }
  const useModel = model ?? cfg.gemini_model ?? 'gemini-decision-2';
  const useRes = resolution ?? cfg.gemini_resolution ?? 'medium';

  const inputBlocks = [
    { type: 'text', text: typeof state === 'string' ? state : JSON.stringify(state, null, 2) },
  ];
  const imageMeta = {};
  for (const [imgKey, filePath] of Object.entries(images)) {
    const prep = prepareImage(filePath, { maxSide, minSide, quality });
    imageMeta[imgKey] = { width: prep.width, height: prep.height, padded: prep.padded };
    inputBlocks.push({ type: 'text', text: `Image "${imgKey}":` });
    inputBlocks.push({
      type: 'image',
      data: prep.base64,
      mime_type: prep.mimeType,
      resolution: useRes,
    });
  }

  // Filter out Jev-only `box` questions; map noul criteria to true_description/false_description;
  // flatten structured object criteria uniformly for both noul and choice.
  const imgKeys = new Set(Object.keys(images));
  const flattenCriterion = (v) => {
    if (typeof v === 'string') return v.trim();
    if (v && typeof v === 'object') {
      const parts = [];
      const main = String(v.what ?? v.description ?? '').trim();
      if (main) parts.push(main);
      const notFor = typeof v.not_for === 'string'
        ? v.not_for.trim()
        : Array.isArray(v.not_for) && v.not_for.length
          ? v.not_for.map((x) => String(x).trim()).filter(Boolean).join('; ')
          : '';
      if (notFor) parts.push(`Not for: ${notFor}.`);
      if (Array.isArray(v.examples) && v.examples.length) {
        const list = v.examples.map((x) => String(x).trim()).filter(Boolean);
        if (list.length) parts.push(`Examples: ${list.join(', ')}.`);
      }
      if (v.example != null && String(v.example).trim()) {
        const ex = String(v.example).trim();
        parts.push(imgKeys.has(ex) ? `(see Image "${ex}")` : `Example: ${ex}.`);
      }
      if (parts.length) return parts.join(' ');
      try {
        const s = JSON.stringify(v);
        return s && s !== '{}' && s !== '[]' ? s : '';
      } catch {
        return '';
      }
    }
    return v != null ? String(v).trim() : '';
  };

  const geminiQuestions = {};
  const skipped = [];
  for (const [qid, q] of Object.entries(questions)) {
    if (q.type === 'box') {
      skipped.push(qid);
      continue;
    }
    const copy = { ...q };
    if (copy.type === 'noul' && copy.criteria && typeof copy.criteria === 'object') {
      const c = {};
      const t = flattenCriterion(copy.criteria.true_description ?? copy.criteria.true);
      const f = flattenCriterion(copy.criteria.false_description ?? copy.criteria.false);
      if (t) c.true_description = t;
      if (f) c.false_description = f;
      if (Object.keys(c).length) copy.criteria = c;
      else delete copy.criteria;
    } else if (copy.type === 'choice' && copy.criteria && typeof copy.criteria === 'object') {
      const flat = {};
      for (const [opt, val] of Object.entries(copy.criteria)) {
        flat[opt] = flattenCriterion(val) || opt;
      }
      copy.criteria = flat;
    }
    geminiQuestions[qid] = copy;
  }

  if (Object.keys(geminiQuestions).length === 0) {
    return { provider: 'gemini', model: useModel, latencyMs: 0, usage: null, imageMeta, answers: {}, skipped };
  }

  const { data, latencyMs } = await postJsonWithRetry(GEMINI_API_URL, {
    headers: {
      'x-goog-api-key': key,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: {
      model: useModel,
      input: inputBlocks,
      questions: geminiQuestions,
    },
    label: 'Gemini Decisions API',
    backoffMs: 1000,
  });

  return {
    provider: 'gemini',
    model: useModel,
    latencyMs,
    usage: data.usage ?? null,
    imageMeta,
    answers: data.answers ?? {},
    skipped,
  };
}

// ---- Deterministic offline mock provider (for --mock and smoke tests) ----

function hashUnit(seed) {
  const n = createHash('sha256').update(seed).digest().readUInt32BE(0);
  return n / 0xffffffff;
}

function mockCallProvider(provider, { state, questions, images = {} }) {
  const answers = {};
  const skipped = [];
  const stateStr = typeof state === 'string' ? state : JSON.stringify(state);
  const imgKeys = Object.keys(images).map((k) => `${k}:${images[k]}`).join('|');
  const baseSeed = `${stateStr}|${imgKeys}`;
  const lower = stateStr.toLowerCase();

  for (const [qid, q] of Object.entries(questions)) {
    if (q.type === 'box' && provider === 'gemini') {
      skipped.push(qid);
      continue;
    }
    const u = hashUnit(`${baseSeed}|${qid}`);
    const jitter = (hashUnit(`${provider}|${baseSeed}|${qid}`) - 0.5) * 0.08;

    if (q.type === 'noul') {
      let p = 0.08 + u * 0.36; // mostly clean pass unless triggered
      if (qid === 'wants_cut_or_simplify') {
        p = /\b(cut|drop|remove|fewer|simplify|too much|unnecessary|scrap|hide)\b/.test(lower) ? 0.84 : 0.14;
      } else if (qid === 'should_park_for_later_stage') {
        const earlyStage = /"stage"\s*:\s*"f[01]/i.test(stateStr);
        p = earlyStage && /\b(color|font|icon|border|wording|label|polish|spacing)\b/.test(lower) ? 0.80 : 0.16;
      } else if (qid.endsWith('_present') || qid === 'is_editor_or_modal') {
        p = 0.25 + u * 0.65;
      } else if (u > 0.86) {
        p = 0.78 + (u - 0.86) * 1.1; // occasional deterministic fail
      } else if (u > 0.68) {
        p = 0.44 + (u - 0.68) * 1.4; // occasional deterministic uncertain
      }
      const clamped = Number(Math.min(0.99, Math.max(0.01, p + jitter)).toFixed(4));
      answers[qid] = { type: 'noul', noul: clamped, confidence: Number(Math.max(clamped, 1 - clamped).toFixed(4)) };
    } else if (q.type === 'choice') {
      const opts = Object.keys(q.criteria ?? {});
      if (!opts.length) continue;
      let pickIdx = Math.floor(u * opts.length) % opts.length;
      if (qid === 'suggested_verdict' && opts.includes('keep') && opts.includes('nudge') && opts.includes('drop')) {
        if (/\b(drop|scrap|remove|hate|unnecessary|no)\b/.test(lower)) pickIdx = opts.indexOf('drop');
        else if (/\b(fewer|change|tweak|move|graft|simplify|but|instead|maybe)\b/.test(lower)) pickIdx = opts.indexOf('nudge');
        else if (/\b(yes|love|great|good|keep|nice|clear)\b/.test(lower)) pickIdx = opts.indexOf('keep');
      } else if (qid === 'note_kind' && opts.includes('cut_request')) {
        if (/\b(cut|remove|drop|fewer|simplify)\b/.test(lower)) pickIdx = opts.indexOf('cut_request');
        else if (/\?/.test(lower)) pickIdx = opts.indexOf('open_question');
        else if (/\b(only for|always|never|must|users?)\b/.test(lower)) pickIdx = opts.indexOf('domain_fact');
      } else if (qid === 'taste_alignment' && opts.includes('keep') && opts.includes('drop')) {
        pickIdx = u > 0.72 ? opts.indexOf('drop') : opts.indexOf('keep');
      }
      const topP = Number(Math.min(0.94, Math.max(0.55, 0.76 + jitter)).toFixed(4));
      const rem = 1 - topP;
      const weights = opts.map((o, i) => (i === pickIdx ? 0 : 0.2 + hashUnit(`${provider}|${qid}|${o}`)));
      const wSum = weights.reduce((a, b) => a + b, 0) || 1;
      const probabilities = {};
      opts.forEach((o, i) => {
        probabilities[o] = i === pickIdx ? topP : Number(((rem * weights[i]) / wSum).toFixed(4));
      });
      const choice = opts[pickIdx];
      // Intentionally simulate different raw confidence scales between Jev and Gemini so normalization is exercised.
      const rawConfidence = provider === 'jev' ? Number((topP * 0.85).toFixed(4)) : topP;
      answers[qid] = { type: 'choice', choice, probabilities, confidence: rawConfidence };
    } else if (q.type === 'score') {
      const levels = Array.isArray(q.criteria) ? q.criteria.length : 4;
      const center = Math.min(levels - 1, Math.max(0, u * (levels - 0.5) + jitter));
      const raw = Array.from({ length: levels }, (_, i) => Math.exp(-2.2 * (i - center) ** 2));
      const sum = raw.reduce((a, b) => a + b, 0) || 1;
      const probabilities = {};
      let expected = 0;
      let maxP = 0;
      raw.forEach((v, i) => {
        const pr = Number((v / sum).toFixed(4));
        probabilities[String(i)] = pr;
        expected += i * pr;
        if (pr > maxP) maxP = pr;
      });
      answers[qid] = {
        type: 'score',
        score: Number(expected.toFixed(4)),
        confidence: Number(maxP.toFixed(4)),
        probabilities,
      };
    } else if (q.type === 'box') {
      const left = Number((0.08 + hashUnit(`${baseSeed}|${qid}|l`) * 0.55).toFixed(4));
      const top = Number((0.08 + hashUnit(`${baseSeed}|${qid}|t`) * 0.55).toFixed(4));
      const w = Number((0.12 + hashUnit(`${baseSeed}|${qid}|w`) * 0.22).toFixed(4));
      const h = Number((0.06 + hashUnit(`${baseSeed}|${qid}|h`) * 0.14).toFixed(4));
      answers[qid] = {
        type: 'box',
        box: {
          left,
          top,
          right: Number(Math.min(0.98, left + w).toFixed(4)),
          bottom: Number(Math.min(0.98, top + h).toFixed(4)),
        },
        confidence: Number((0.76 + u * 0.18).toFixed(4)),
      };
    }
  }

  return {
    provider,
    model: provider === 'jev' ? 'jev-mock' : 'gemini-decision-2-mock',
    latencyMs: provider === 'jev' ? 12 : 18,
    usage: { input_tokens: 120, output_tokens: Object.keys(answers).length * 4 },
    imageMeta: {},
    answers,
    skipped,
  };
}

// ---- Probability-normalized answer combination (never mix raw confidence scales) ----

const r4 = (n) => Number(Number(n).toFixed(4));
const clamp01 = (n) => Math.min(1, Math.max(0, n));

function roundProbs(probs) {
  const out = {};
  for (const [k, v] of Object.entries(probs ?? {})) {
    const num = Number(v);
    if (Number.isFinite(num)) out[k] = r4(num);
  }
  return out;
}

export function normalizeAnswer(question, rawAns) {
  if (!rawAns || typeof rawAns !== 'object') return null;
  const type = question?.type ?? rawAns.type;

  if (type === 'noul') {
    const p = Number(rawAns.noul);
    if (!Number.isFinite(p)) return null;
    const cp = clamp01(p);
    return { type: 'noul', p: r4(cp), confidence: r4(Math.max(cp, 1 - cp)) };
  }

  if (type === 'choice') {
    const probabilities = roundProbs(rawAns.probabilities);
    const sorted = Object.entries(probabilities).sort((a, b) => b[1] - a[1]);
    const choice = rawAns.choice ?? sorted[0]?.[0] ?? null;
    const p_max = sorted.length ? r4(sorted[0][1]) : null;
    const second = sorted.length >= 2 ? sorted[1][1] : 0;
    const margin = p_max != null ? r4(p_max - second) : null;
    return { type: 'choice', choice, p_max, margin, probabilities };
  }

  if (type === 'score') {
    const score = rawAns.score != null && Number.isFinite(Number(rawAns.score)) ? r4(Number(rawAns.score)) : null;
    const confidence = rawAns.confidence != null && Number.isFinite(Number(rawAns.confidence)) ? r4(Number(rawAns.confidence)) : null;
    const probabilities = rawAns.probabilities ? roundProbs(rawAns.probabilities) : null;
    return { type: 'score', score, confidence, probabilities };
  }

  if (type === 'box') {
    const b = rawAns.box;
    let box = null;
    let region = null;
    if (b && ['left', 'top', 'right', 'bottom'].every((k) => Number.isFinite(Number(b[k])))) {
      const left = clamp01(Number(b.left));
      const top = clamp01(Number(b.top));
      const right = clamp01(Number(b.right));
      const bottom = clamp01(Number(b.bottom));
      box = { left: r4(left), top: r4(top), right: r4(right), bottom: r4(bottom) };
      region = { x: r4(left), y: r4(top), w: r4(Math.max(0, right - left)), h: r4(Math.max(0, bottom - top)) };
    }
    const confidence = rawAns.confidence != null && Number.isFinite(Number(rawAns.confidence)) ? r4(Number(rawAns.confidence)) : null;
    return { type: 'box', box, region, confidence };
  }

  return rawAns;
}

export function combineAnswers(questions, providerResults) {
  const combined = {};
  for (const [qid, q] of Object.entries(questions)) {
    const by_provider = {};
    const present = [];
    for (const res of providerResults) {
      const norm = normalizeAnswer(q, res.answers?.[qid]);
      if (norm) {
        by_provider[res.provider] = norm;
        present.push([res.provider, norm]);
      }
    }

    if (!present.length) {
      combined[qid] = { type: q.type, missing: true, by_provider };
      continue;
    }

    if (q.type === 'noul') {
      const ps = present.map(([, a]) => a.p);
      const avg_p = r4(ps.reduce((s, v) => s + v, 0) / ps.length);
      const split = ps.length >= 2 ? r4(Math.max(...ps) - Math.min(...ps)) : 0;
      const providers_agree = ps.length >= 2 ? ps.every((v) => (v >= 0.5) === (ps[0] >= 0.5)) : true;
      combined[qid] = { type: 'noul', p: avg_p, avg_p, split, providers_agree, by_provider };
    } else if (q.type === 'choice') {
      if (present.length === 1) {
        const [, a] = present[0];
        combined[qid] = {
          type: 'choice',
          choice: a.choice,
          p_max: a.p_max,
          margin: a.margin,
          probabilities: a.probabilities,
          providers_agree: true,
          by_provider,
        };
      } else {
        const keys = new Set([
          ...Object.keys(q.criteria ?? {}),
          ...present.flatMap(([, a]) => Object.keys(a.probabilities ?? {})),
        ]);
        const avgProbs = {};
        for (const k of keys) {
          const sum = present.reduce((s, [, a]) => s + (a.probabilities?.[k] ?? 0), 0);
          avgProbs[k] = r4(sum / present.length);
        }
        const sorted = Object.entries(avgProbs).sort((a, b) => b[1] - a[1]);
        const choice = sorted[0]?.[0] ?? present[0][1].choice;
        const p_max = sorted.length ? r4(sorted[0][1]) : null;
        const margin = sorted.length >= 2 ? r4(sorted[0][1] - sorted[1][1]) : p_max;
        const providers_agree = present.every(([, a]) => a.choice === present[0][1].choice);
        combined[qid] = {
          type: 'choice',
          choice,
          p_max,
          margin,
          probabilities: avgProbs,
          providers_agree,
          by_provider,
        };
      }
    } else if (q.type === 'score') {
      const scores = present.map(([, a]) => a.score).filter((v) => v != null);
      const avg_score = scores.length ? r4(scores.reduce((s, v) => s + v, 0) / scores.length) : null;
      const split = scores.length >= 2 ? r4(Math.max(...scores) - Math.min(...scores)) : 0;
      const providers_agree = scores.length >= 2 ? split < 1.0 : true;
      let probabilities = null;
      if (present.every(([, a]) => a.probabilities)) {
        const keys = new Set(present.flatMap(([, a]) => Object.keys(a.probabilities)));
        probabilities = {};
        for (const k of keys) {
          probabilities[k] = r4(present.reduce((s, [, a]) => s + (a.probabilities[k] ?? 0), 0) / present.length);
        }
      }
      combined[qid] = { type: 'score', score: avg_score, avg_score, split, providers_agree, probabilities, by_provider };
    } else if (q.type === 'box') {
      const [, a] = present[0];
      combined[qid] = {
        type: 'box',
        box: a.box,
        region: a.region,
        confidence: a.confidence,
        providers_agree: true,
        by_provider,
      };
    } else {
      combined[qid] = { type: q.type, value: present[0][1], by_provider };
    }
  }
  return combined;
}

/**
 * Evaluate decision questions across configured provider(s) in parallel and return normalized ensemble answers.
 */
export async function decide({
  state,
  questions,
  images = {},
  providers,
  mock = false,
  resolution,
  maxSide = 1440,
  minSide = 280,
  quality = 82,
  jevModel,
  geminiModel,
} = {}) {
  const cfg = getDecisionsConfig();
  const useMock = isMockMode(mock);
  const active = resolveProviders(providers ?? cfg.providers ?? 'auto', { mock: useMock });
  if (!active.length) {
    throw new Error('No decision providers configured. Set JEV_TOKEN and/or GEMINI_API_KEY (or pass --mock).');
  }

  const results = useMock
    ? active.map((p) => mockCallProvider(p, { state, questions, images }))
    : await Promise.all(
        active.map((p) =>
          p === 'jev'
            ? callJev({ state, questions, images, model: jevModel, maxSide, minSide, quality })
            : callGemini({ state, questions, images, model: geminiModel, resolution, maxSide, minSide, quality })
        )
      );

  const answers = combineAnswers(questions, results);
  return {
    mock: useMock,
    providers: active,
    latencyMs: Math.max(0, ...results.map((r) => r.latencyMs ?? 0)),
    providerLatencyMs: Object.fromEntries(results.map((r) => [r.provider, r.latencyMs ?? 0])),
    usage: Object.fromEntries(results.map((r) => [r.provider, r.usage ?? null])),
    skipped: Object.fromEntries(results.filter((r) => r.skipped?.length).map((r) => [r.provider, r.skipped])),
    answers,
  };
}

// Bounded-concurrency async mapper preserving input order.
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// ---- CLI ----

const isMain = process.argv[1] && (() => {
  try { return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return resolve(process.argv[1]) === fileURLToPath(import.meta.url); }
})();

if (isMain) {
  const argv = process.argv.slice(2);
  const takeFlag = (name, dflt = null) => {
    const i = argv.indexOf(name);
    if (i < 0) return dflt;
    const v = argv[i + 1];
    argv.splice(i, 2);
    return v;
  };
  const hasFlag = (name) => {
    const i = argv.indexOf(name);
    if (i < 0) return false;
    argv.splice(i, 1);
    return true;
  };

  const asJson = hasFlag('--json');
  const mock = hasFlag('--mock');
  const providersFlag = takeFlag('--providers');
  const [cmd] = argv;

  if (cmd === 'status') {
    const cfg = getDecisionsConfig();
    const auth = describeAuth();
    const avail = availableProviders();
    const status = {
      lab: rel(LAB) || '.',
      checked_at: new Date().toISOString(),
      enabled: Boolean(cfg.enabled),
      mode: cfg.mode,
      providers_config: cfg.providers,
      gemini_resolution: cfg.gemini_resolution,
      thresholds: cfg.thresholds,
      available_providers: avail,
      auth,
    };
    // Save key sources only (never key values) so tools/check.mjs can verify Keychain-backed setups.
    if (existsSync(join(LAB, 'lab.json'))) {
      writeJson(join(LAB, 'stages/decisions/status.json'), status);
    }
    if (asJson) {
      console.log(JSON.stringify(status, null, 2));
    } else {
      console.log(`Decision engine: ${status.enabled ? 'enabled' : 'disabled'} (mode: ${status.mode}, providers: ${status.providers_config})`);
      console.log(`  jev:    ${auth.jev.available ? `ready (${auth.jev.source})` : 'not configured'}`);
      console.log(`  gemini: ${auth.gemini.available ? `ready (${auth.gemini.source})` : 'not configured'}`);
      console.log(`  keychain fallback: ${auth.keychain_allowed ? 'allowed (macOS orchestrator)' : 'off'}`);
      console.log(`  thresholds: fail>=${cfg.thresholds.fail}, uncertain>=${cfg.thresholds.uncertain_low}, split>=${cfg.thresholds.split}`);
    }
  } else if (cmd === 'test') {
    try {
      const res = await decide({
        providers: providersFlag ?? undefined,
        mock,
        state: {
          ui_excerpt: 'A clean confirmation modal with a clear "Save changes" primary button and a "Cancel" button. No extra borders or status badges.',
        },
        questions: {
          has_clutter: {
            type: 'noul',
            instructions: 'Does `ui_excerpt` describe cluttered or redundant UI chrome?',
            criteria: {
              true: 'Describes redundant chrome, unnecessary badges, or visual clutter.',
              false: 'Describes a clean, minimal, self-explanatory interface.',
            },
          },
          verdict: {
            type: 'choice',
            instructions: 'How would a reviewer classify the UI craft described in `ui_excerpt`?',
            criteria: {
              clean: 'Clean and clear with no obvious friction.',
              rough: 'Has minor rough edges or unclear controls.',
              broken: 'Has serious usability or visual defects.',
            },
          },
        },
      });
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        console.log(`decide test (${res.mock ? 'mock' : 'live'}): providers=${res.providers.join(',')} latency=${res.latencyMs}ms`);
        for (const [p, ms] of Object.entries(res.providerLatencyMs)) {
          const u = res.usage[p];
          const tok = u ? ` tokens(in=${u.input_tokens ?? u.total_input_tokens ?? '?'}, out=${u.output_tokens ?? u.total_output_tokens ?? '?'})` : '';
          console.log(`  ${p}: ${ms}ms${tok}`);
        }
        const hc = res.answers.has_clutter;
        const vd = res.answers.verdict;
        console.log(`  has_clutter (noul):   p=${hc.avg_p} split=${hc.split} agree=${hc.providers_agree}`);
        console.log(`  verdict (choice):     choice=${vd.choice} p_max=${vd.p_max} margin=${vd.margin} agree=${vd.providers_agree}`);
      }
    } catch (err) {
      console.error(`decide test failed: ${err.message}`);
      process.exit(1);
    }
  } else {
    console.error('usage: decide.mjs status [--json] | test [--providers auto|jev|gemini|both] [--mock] [--json]');
    process.exit(2);
  }
}
