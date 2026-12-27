#!/usr/bin/env node
// The lab's isolation guard: a Claude Code PreToolUse hook (registered in .claude/settings.json).
// Applies to every subagent and workflow agent (any call with `agent_id`), never to the orchestrator.
//
// Refuses for lab agents:
//   - shared-browser and desktop tools;
//   - Read, Glob, Grep, LS outside the lab (unless listed in lab.json `guard.read_allow`);
//   - Write, Edit, MultiEdit, NotebookEdit outside the lab or into orchestrator-owned paths;
//   - Bash commands naming paths outside the lab in home or temp folders, or mutating protected paths;
//   - macOS Keychain CLI calls (`security ...`);
//   - orchestrator-only scripts (decide, craft, refs-cache, pipeline, gate, jobs, families, family-batch, pack, board,
//     live, ideas).
//
// In the live loop's folder (stages/live/<gate>/) agents write only in work/, options/, heard/ and fresh/. The rest
// of it, and the owner's rules (stages/rules.json), belong to the tools. Reading it is allowed.
//
// Allows builders to run deterministic local tools (capture.mjs, craft-dom.mjs, walker.mjs) with
// zero API keys or Keychain access, so builders fix QA and deterministic craft issues on pass 1.
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const LAB = realOr(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
const PROTECTED = [
  'brief', 'lab.json', 'prompts', 'critics', 'lenses.json',
  'tools', 'workflows', 'AGENTS.md', 'CLAUDE.md', 'RUNBOOK.md', 'runbook', 'PROCESS.md',
  '.claude', '.agents', '.engine.json', '.git', 'board', 'package.json',
  'stages/gates', 'stages/runs', 'stages/decisions', 'stages/rules.json', 'stages/live',
];
// What an agent may write in inside stages/live/<gate>/. Never the folder itself: only what is in it.
const LIVE_OPEN = new Set(['work', 'options', 'heard', 'fresh']);
const BARE_DIR_PROTECTED = new Set(['brief', 'prompts', 'critics', 'tools', 'workflows', 'runbook', 'board']);
const KEYCHAIN = /(?:^|[\s;|&(`$'"\/])security(?=$|[\s;|&)`'"])/;
const RUN = String.raw`(?:\b(?:node|bun|deno)\b[^;|&\n]*?|(?:^|[;|&\n(\x60]\s*)(?:\.\/)?)[\w./-]*?`;
// Note: craft-dom.mjs and capture.mjs are intentionally allowed for builders (pure local DOM lint).
const ORCHESTRATOR_SCRIPTS = [
  [new RegExp(`${RUN}\\bdecide\\.mjs\\b`), 'tools/decide.mjs'],
  [new RegExp(`${RUN}\\bcraft\\.mjs\\b`), 'tools/craft.mjs'],
  [new RegExp(`${RUN}\\brefs-cache\\.mjs\\b`), 'tools/refs-cache.mjs'],
  [new RegExp(`${RUN}\\bpipeline\\.mjs\\b`), 'tools/pipeline.mjs'],
  [new RegExp(`${RUN}\\bgate\\.mjs\\b`), 'tools/gate.mjs'],
  [new RegExp(`${RUN}\\bjobs\\.mjs\\b`), 'tools/jobs.mjs'],
  [new RegExp(`${RUN}\\bfamilies\\.mjs\\b`), 'tools/families.mjs'],
  [new RegExp(`${RUN}\\bfamily-batch\\.mjs\\b`), 'tools/family-batch.mjs'],
  [new RegExp(`${RUN}\\bpack\\.mjs\\b`), 'tools/pack.mjs'],
  [new RegExp(`${RUN}\\bboard\\.mjs\\b`), 'tools/board.mjs'],
  [new RegExp(`${RUN}\\blive(?:-core)?\\.mjs\\b`), 'tools/live.mjs'],
  [new RegExp(`${RUN}\\bideas\\.mjs\\b`), 'tools/ideas.mjs'],
];
const ORCHESTRATOR_BASENAMES = new Map([...ORCHESTRATOR_SCRIPTS.map(([, p]) => [basename(p), p]), ['live-core.mjs', 'tools/live-core.mjs']]);
const SHARED_BROWSER = /^mcp__(Claude_Browser|claude-in-chrome|computer-use|playwright|remote-devices)__|^mcp__plugin_[^_]*chrome-devtools|^mcp__.*(browser|chrome|puppeteer|computer)/i;
const READS = { Read: 'file_path', Glob: 'path', Grep: 'path', LS: 'path', NotebookRead: 'notebook_path' };
const WRITES = { Write: 'file_path', Edit: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' };

function realOr(p) {
  let cur = resolve(p);
  const rest = [];
  while (!existsSync(cur) && dirname(cur) !== cur) {
    rest.unshift(basename(cur));
    cur = dirname(cur);
  }
  try { return join(realpathSync(cur), ...rest); } catch { return resolve(p); }
}
const inside = (p, root) => { const r = relative(root, p); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };

function decodeFileUrl(s) {
  if (!/^file:\/\//i.test(s)) return s;
  const base = s.split(/[?#]/)[0].replace(/^file:\/\/localhost(?=\/|$)/i, 'file://');
  try { return fileURLToPath(new URL(base)); }
  catch { return base.replace(/^file:\/\/[^/]*/i, '') || base.replace(/^file:\/\//i, ''); }
}

function labConfig() {
  try { return JSON.parse(readFileSync(join(LAB, 'lab.json'), 'utf8')); } catch { return {}; }
}
function readAllow() {
  const cfg = labConfig();
  return (cfg.guard?.read_allow ?? []).filter(Boolean).map((p) => realOr(resolve(LAB, p.replace(/^~(?=$|\/)/, homedir()))));
}

export function protectedHit(absPath) {
  const hit = PROTECTED.find((f) => inside(absPath, join(LAB, f))) ?? null;
  if (hit !== 'stages/live') return hit;
  const [, area, ...rest] = relative(join(LAB, 'stages/live'), absPath).split(/[\\/]/);
  return LIVE_OPEN.has(area) && rest.length ? null : 'stages/live: only what is inside work/, options/, heard/ and fresh/ is open to agents';
}

// For what removes, moves or overwrites a whole folder: a protected path itself, a folder that holds one
// (stages/ holds stages/live), or a pattern that could name either (stages/*).
function takesProtected(absPath) {
  const hit = protectedHit(absPath);
  if (hit) return hit;
  const parts = relative(LAB, absPath).split(/[\\/]/).filter(Boolean);
  if (parts[0] === '..') return null;
  const matches = (glob, name) => (/[*?[]/.test(glob)
    ? new RegExp(`^${glob.replace(/\[[^\]]*\]?|[*?]|[^*?[]+/g, (m) => (m === '*' ? '.*' : m === '?' || m[0] === '[' ? '.' : m.replace(/[.+^${}()|\]\\]/g, '\\$&')))}$`).test(name) && (!name.startsWith('.') || glob[0] === '.')
    : glob === name);
  const held = PROTECTED.find((f) => { const want = f.split('/'); return parts.every((p, i) => i >= want.length || matches(p, want[i])); });
  if (!held) return null;
  // `stages/live/*/work/x` reaches past the protected name into a folder agents may write in.
  if (held === 'stages/live' && parts.length > 4 && LIVE_OPEN.has(parts[3])) return null;
  return held;
}

const MUTATING_BINS = new Set(['tee', 'rm', 'rmdir', 'chmod', 'chown', 'chgrp', 'truncate', 'unlink', 'touch', 'mkdir', 'shred', 'cpio']);
const REMOVING_BINS = new Set(['rm', 'rmdir', 'shred', 'unlink', 'chmod', 'chown', 'chgrp']); // of those, the ones that reach a whole folder
const LINK_BINS = new Set(['ln', 'link']);
const SHELL_BINS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash', 'fish']);
const INLINE_LANG_BINS = new Set(['python', 'python3', 'python2', 'pypy3', 'ruby', 'perl']);
const JS_RUNNERS = new Set(['node', 'bun', 'deno']);
const AWK_BINS = new Set(['awk', 'gawk', 'mawk', 'nawk']);
const WRAPPER_BINS = new Set(['env', 'command', 'exec', 'sudo', 'nohup', 'time', 'nice', 'ionice', 'timeout', 'stdbuf', 'caffeinate']);
const CONTROL_KEYWORDS = new Set(['!', 'if', 'then', 'elif', 'else', 'do', 'while', 'until', 'coproc', '{']);
const shellQuote = (s) => (s === '' || /[\s'"\\;|&()<>`$]/.test(s) ? `'${s.replace(/'/g, `'\\''`)}'` : s);
const GIT_MUTATORS = new Set(['checkout', 'restore', 'reset', 'clean', 'mv', 'rm', 'apply', 'am', 'merge', 'rebase', 'cherry-pick', 'pull', 'stash', 'config', 'init', 'commit', 'switch']);
const SCRIPT_MUTATOR_RE = /\b(?:writeFile(?:Sync)?|appendFile(?:Sync)?|rm(?:Sync)?|rmdir(?:Sync)?|unlink(?:Sync)?|rename(?:Sync)?|copyFile(?:Sync)?|cp(?:Sync)?|truncate(?:Sync)?|chmod(?:Sync)?|chown(?:Sync)?|mkdir(?:Sync)?|open(?:Sync)?|createWriteStream|write_text|write_bytes|rmtree|remove|replace|makedirs|shutil|subprocess|child_process|execSync|spawnSync|execFile(?:Sync)?|FileUtils|File\.(?:write|open|delete|unlink|rename)|os\.(?:system|popen|remove|unlink|rename|replace|rmdir|chmod|chown|mkdir|makedirs|exec\w*)|system\s*\()/;
const SCRIPT_REMOVER_RE = /\b(?:rmtree|rm(?:dir)?(?:Sync)?|rm_rf?|rename(?:s|Sync)?|move)\s*\(/;
const SCRIPT_SYMLINK_RE = /\b(?:symlink(?:Sync)?|link(?:Sync)?|os\.symlink|os\.link|File\.symlink|File\.link)\b/;

function expandVars(str, vars) {
  if (!vars || !vars.size || !str.includes('$')) return str;
  return str.replace(/\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g, (m, a, b) => {
    const k = a ?? b;
    return vars.has(k) ? vars.get(k) : m;
  });
}

function unescapeAnsiC(s) {
  return s.replace(/\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|([\\'"nrt]))/g, (_, hx, uni, ch) => {
    if (hx) return String.fromCharCode(parseInt(hx, 16));
    if (uni) return String.fromCharCode(parseInt(uni, 16));
    return ({ n: '\n', r: '\r', t: '\t' })[ch] ?? ch;
  });
}

// Read one POSIX shell word starting at index i, dequoting mixed quotes & backslash escapes.
function readShellWord(src, start, vars) {
  let i = start;
  let out = '';
  let hadQuote = false;
  let hadUnquoted = false;
  let raw = '';
  while (i < src.length) {
    const c = src[i];
    if (/[\s;|&()<>]/.test(c)) break;
    if (c === '\\' && i + 1 < src.length) {
      raw += src.slice(i, i + 2);
      out += src[i + 1];
      hadUnquoted = true;
      i += 2;
      continue;
    }
    if (c === '$' && src[i + 1] === "'") {
      hadQuote = true;
      i += 2;
      let inner = '';
      while (i < src.length && src[i] !== "'") {
        if (src[i] === '\\' && i + 1 < src.length) { inner += src.slice(i, i + 2); i += 2; }
        else { inner += src[i++]; }
      }
      if (src[i] === "'") i++;
      raw += `$'${inner}'`;
      out += unescapeAnsiC(inner);
      continue;
    }
    if (c === "'") {
      hadQuote = true;
      i++;
      const s0 = i;
      while (i < src.length && src[i] !== "'") i++;
      const inner = src.slice(s0, i);
      if (src[i] === "'") i++;
      raw += `'${inner}'`;
      out += inner;
      continue;
    }
    if (c === '"') {
      hadQuote = true;
      i++;
      let inner = '';
      while (i < src.length && src[i] !== '"') {
        if (src[i] === '\\' && i + 1 < src.length && /["\\$`\n]/.test(src[i + 1])) {
          inner += src[i + 1];
          i += 2;
        } else {
          inner += src[i++];
        }
      }
      if (src[i] === '"') i++;
      raw += `"${inner}"`;
      out += expandVars(inner, vars);
      continue;
    }
    if (c === '$' && src[i + 1] === '(') {
      const s0 = i;
      i = scanParenSub(src, i);
      const chunk = src.slice(s0, i);
      raw += chunk;
      out += chunk;
      hadUnquoted = true;
      continue;
    }
    // Unquoted character (expand $VAR if encountered)
    if (c === '$' && /[A-Za-z_{]/.test(src[i + 1] ?? '')) {
      const m = src.slice(i).match(/^\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/);
      if (m) {
        const k = m[1] ?? m[2];
        raw += m[0];
        out += vars?.has(k) ? vars.get(k) : m[0];
        hadUnquoted = true;
        i += m[0].length;
        continue;
      }
    }
    raw += c;
    out += c;
    hadUnquoted = true;
    i++;
  }
  return { value: out, raw, quoted: hadQuote && !hadUnquoted, end: i };
}

// Scan past a balanced $(...), >(...), or <(...) starting at start (where src[start + 1] === '(').
function scanParenSub(src, start) {
  let j = start + 2;
  let depth = 1;
  let inS = false, inAnsiS = false, inD = false;
  while (j < src.length && depth > 0) {
    const ch = src[j];
    if (inAnsiS) {
      if (ch === '\\' && j + 1 < src.length) { j += 2; continue; }
      if (ch === "'") inAnsiS = false;
      j++;
      continue;
    }
    if (!inS && ch === '\\' && j + 1 < src.length) { j += 2; continue; }
    if (!inS && !inD && ch === '$' && src[j + 1] === "'") { inAnsiS = true; j += 2; continue; }
    if (!inD && ch === "'") inS = !inS;
    else if (!inS && ch === '"') inD = !inD;
    else if (!inS && !inD) {
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
    }
    j++;
  }
  return j;
}

function expandBraces(tok) {
  const m = tok.match(/^([^{}]*)\{([^{}]+,[^{}]+)\}([^{}]*)$/);
  if (!m) return [tok];
  return m[2].split(',').map((part) => `${m[1]}${part}${m[3]}`);
}

function extractSubstitutions(cmd) {
  const subs = [];
  let inS = false, inAnsiS = false, inD = false;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (inAnsiS) {
      if (c === '\\' && i + 1 < cmd.length) { i++; continue; }
      if (c === "'") inAnsiS = false;
      continue;
    }
    if (!inS && c === '\\' && i + 1 < cmd.length) { i++; continue; }
    if (!inS && !inD && c === '$' && cmd[i + 1] === "'") { inAnsiS = true; i++; continue; }
    if (!inD && c === "'") { inS = !inS; continue; }
    if (!inS && c === '"') { inD = !inD; continue; }
    if (inS) continue;
    const isCmdSub = c === '$' && cmd[i + 1] === '(' && cmd[i + 2] !== '(';
    const isProcSub = !inD && (c === '>' || c === '<') && cmd[i + 1] === '(';
    if (isCmdSub || isProcSub) {
      const end = scanParenSub(cmd, i);
      const closed = end > i + 2 && cmd[end - 1] === ')';
      const inner = cmd.slice(i + 2, closed ? end - 1 : end).trim();
      if (inner) subs.push(inner);
      i = end - 1;
    } else if (c === '`') {
      let j = i + 1, inner = '';
      while (j < cmd.length && cmd[j] !== '`') {
        if (cmd[j] === '\\' && j + 1 < cmd.length && /[`\\$]/.test(cmd[j + 1])) { inner += cmd[j + 1]; j += 2; }
        else inner += cmd[j++];
      }
      if (inner.trim()) subs.push(inner.trim());
      i = j;
    }
  }
  return subs;
}

// Quote-aware command segment splitter that preserves pipes and attaches heredoc bodies.
function splitCommandSegments(cmd) {
  const segments = [];
  let cur = '';
  let inS = false, inAnsiS = false, inD = false, inTick = false;
  let prevSep = '';
  const flush = (sep) => {
    const text = cur.trim();
    if (text) segments.push({ text, prevSep, nextSep: sep, heredoc: '' });
    cur = '';
    prevSep = sep;
  };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    const next = cmd[i + 1] ?? '';
    if (inAnsiS) {
      if (c === '\\' && i + 1 < cmd.length) { cur += c + next; i++; continue; }
      if (c === "'") inAnsiS = false;
      cur += c;
      continue;
    }
    if (!inS && c === '\\' && i + 1 < cmd.length) {
      cur += c + next;
      i++;
      continue;
    }
    if (!inS && !inD && !inTick && c === '$' && next === "'") {
      inAnsiS = true;
      cur += "$'";
      i++;
      continue;
    }
    if (!inD && !inTick && c === "'") { inS = !inS; cur += c; continue; }
    if (!inS && !inTick && c === '"') { inD = !inD; cur += c; continue; }
    if (!inS && c === '`') { inTick = !inTick; cur += c; continue; }
    if (!inS && !inTick && ((c === '$' && next === '(') || (!inD && (c === '>' || c === '<') && next === '('))) {
      const end = scanParenSub(cmd, i);
      cur += cmd.slice(i, end);
      i = end - 1;
      continue;
    }
    if (inS || inD || inTick) {
      cur += c;
      continue;
    }
    if (c === '\n') {
      const text = cur.trim();
      const hdMatch = text.match(/<<-?\s*(?:"([^"]+)"|'([^']+)'|\\?([A-Za-z0-9_.-]+))/);
      if (hdMatch && !text.includes('<<<')) {
        const delim = hdMatch[1] ?? hdMatch[2] ?? hdMatch[3];
        let j = i + 1;
        const bodyLines = [];
        while (j < cmd.length) {
          const nl = cmd.indexOf('\n', j);
          const line = nl < 0 ? cmd.slice(j) : cmd.slice(j, nl);
          j = nl < 0 ? cmd.length : nl + 1;
          if (line.replace(/^\t+/, '') === delim) break;
          bodyLines.push(line);
        }
        segments.push({ text, prevSep, nextSep: '\n', heredoc: bodyLines.join('\n') });
        cur = '';
        prevSep = '\n';
        i = j - 1;
        continue;
      }
      flush('\n');
      continue;
    }
    if (c === ';') { flush(';'); continue; }
    if (c === '&' && next === '&') { flush('&&'); i++; continue; }
    if (c === '|' && next === '|') { flush('||'); i++; continue; }
    if (c === '|' && next === '&') { flush('|'); i++; continue; }
    if (c === '|') {
      if (cur.endsWith('>')) { cur += c; continue; } // >| clobber redirect
      flush('|');
      continue;
    }
    if (c === '&') {
      if (next === '>' || cur.endsWith('>') || cur.endsWith('<')) { cur += c; continue; }
      flush('&');
      continue;
    }
    cur += c;
  }
  flush('');
  return segments;
}

// Parse output/rw redirections (even without leading whitespace) and dequoted shell tokens from one segment.
function parseSegment(seg, vars) {
  const redirTargets = [];
  let hasHereInput = false;
  let hasFileInput = false;
  let clean = '';
  let inS = false, inAnsiS = false, inD = false, inTick = false;

  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    const next = seg[i + 1] ?? '';
    const next2 = seg[i + 2] ?? '';
    if (inAnsiS) {
      if (c === '\\' && i + 1 < seg.length) { clean += c + next; i++; continue; }
      if (c === "'") inAnsiS = false;
      clean += c;
      continue;
    }
    if (!inS && c === '\\' && i + 1 < seg.length) { clean += c + next; i++; continue; }
    if (!inS && !inD && !inTick && c === '$' && next === "'") { inAnsiS = true; clean += "$'"; i++; continue; }
    if (!inD && !inTick && c === "'") { inS = !inS; clean += c; continue; }
    if (!inS && !inTick && c === '"') { inD = !inD; clean += c; continue; }
    if (!inS && c === '`') { inTick = !inTick; clean += c; continue; }
    if (!inS && !inTick && ((c === '$' && next === '(') || (!inD && (c === '>' || c === '<') && next === '('))) {
      const end = scanParenSub(seg, i);
      clean += seg.slice(i, end);
      i = end - 1;
      continue;
    }
    if (inS || inD || inTick) { clean += c; continue; }

    // Heredoc / herestring / input redirect
    if (c === '<' && next === '<') {
      hasHereInput = true;
      if (next2 === '<') { clean += '   '; i += 2; }
      else {
        let j = i + 2;
        if (seg[j] === '-') j++;
        while (j < seg.length && /\s/.test(seg[j])) j++;
        const w = readShellWord(seg, j, vars);
        clean += ' ';
        i = w.end - 1;
      }
      continue;
    }

    // Output / read-write redirection operators: &>>, &>, <>, >>, >|, >&, >
    let op = null;
    if (c === '&' && next === '>' && next2 === '>') op = '&>>';
    else if (c === '&' && next === '>') op = '&>';
    else if (c === '<' && next === '>') op = '<>';
    else if (c === '>' && next === '>') op = '>>';
    else if (c === '>' && next === '|') op = '>|';
    else if (c === '>' && next === '&') op = '>&';
    else if (c === '>') op = '>';

    if (op) {
      // Strip pure fd prefix digits like `2>` or `3<>` from clean buffer.
      if (op !== '&>' && op !== '&>>') {
        clean = clean.replace(/(?:^|[\s({;])\d+$/, (m) => (/^\d+$/.test(m) ? '' : m[0]));
      }
      let j = i + op.length;
      while (j < seg.length && /\s/.test(seg[j])) j++;
      const w = readShellWord(seg, j, vars);
      if (w.value && !(op === '>&' && (w.raw === '-' || /^\d+$/.test(w.raw)))) {
        redirTargets.push(w.value);
      }
      clean += ' ';
      i = w.end - 1;
      continue;
    }

    if (c === '<') {
      hasFileInput = true;
      clean += ' ';
      continue;
    }

    clean += c;
  }

  // Tokenize clean segment into dequoted words, stripping outer grouping parens/braces.
  const tokens = [];
  let i = 0;
  while (i < clean.length) {
    while (i < clean.length && /[\s()]+/.test(clean[i])) i++;
    if (i >= clean.length) break;
    const w = readShellWord(clean, i, vars);
    if (w.end === i) { i++; continue; }
    i = w.end;
    let val = w.value;
    if (!w.quoted) {
      val = val.replace(/^[({]+/, '').replace(/[)};&]+$/, '');
    }
    if (val) tokens.push({ value: val, quoted: w.quoted, raw: w.raw });
  }
  return { redirTargets, tokens, hasHereInput, hasFileInput };
}

function skipWrappers(tokens, segCwd, absIn, vars) {
  const work = [...tokens];
  const splitStrings = [];
  let idx = 0;
  let cwd = segCwd;
  let splices = 0;
  const spliceSplitString = (sval, removeCount) => {
    splitStrings.push({ text: sval, cwd });
    if (splices < 5) {
      splices++;
      const parsed = parseSegment(sval, vars).tokens;
      work.splice(idx, removeCount, ...parsed);
    } else {
      idx += removeCount;
    }
  };
  while (idx < work.length) {
    const t = work[idx].value;
    if (CONTROL_KEYWORDS.has(t) || /^[A-Za-z_]\w*=/.test(t)) { idx++; continue; }
    const b = basename(t);
    if (!WRAPPER_BINS.has(b)) break;
    idx++;
    if (b === 'env') {
      while (idx < work.length) {
        const a = work[idx].value;
        if (a === '--') { idx++; break; }
        if (a === '-u' || a === '--unset') { idx += 2; continue; }
        if (a === '-S' || a === '--split-string') {
          if (work[idx + 1]) {
            spliceSplitString(work[idx + 1].value, 2);
            continue;
          }
          idx++;
          break;
        }
        if (a.startsWith('--split-string=')) {
          spliceSplitString(a.slice('--split-string='.length), 1);
          continue;
        }
        if (a.startsWith('-') && !a.startsWith('--')) {
          const sm = a.match(/^-[a-zA-Z]*S(.*)$/);
          if (sm) {
            if (sm[1]) {
              spliceSplitString(sm[1], 1);
              continue;
            }
            if (work[idx + 1]) {
              spliceSplitString(work[idx + 1].value, 2);
              continue;
            }
            idx++;
            break;
          }
        }
        if (a === '-C' || a === '--chdir') { if (work[idx + 1]) cwd = absIn(work[idx + 1].value, cwd); idx += 2; continue; }
        if (a.startsWith('--chdir=')) { cwd = absIn(a.slice('--chdir='.length), cwd); idx++; continue; }
        if (a.startsWith('-') || /^[A-Za-z_]\w*=/.test(a)) { idx++; continue; }
        break;
      }
    } else if (b === 'command') {
      while (idx < work.length && work[idx].value.startsWith('-')) {
        if (work[idx].value === '--') { idx++; break; }
        if (/^-[a-zA-Z]*[vV]/.test(work[idx].value)) return { tokens: work, idx: work.length, cwd, splitStrings }; // query only
        idx++;
      }
    } else if (b === 'timeout') {
      while (idx < work.length && work[idx].value.startsWith('-')) {
        if (work[idx].value === '--') { idx++; break; }
        if (work[idx].value === '-s' || work[idx].value === '-k') idx += 2;
        else idx++;
      }
      if (idx < work.length && /^\d/.test(work[idx].value)) idx++; // duration
    } else if (b === 'nice') {
      while (idx < work.length && work[idx].value.startsWith('-')) {
        if (work[idx].value === '--') { idx++; break; }
        if (work[idx].value === '-n') idx += 2;
        else idx++;
      }
    } else if (b === 'sudo' || b === 'exec') {
      while (idx < work.length && work[idx].value.startsWith('-')) {
        if (work[idx].value === '--') { idx++; break; }
        if (['-u', '-g', '-C', '-a'].includes(work[idx].value)) idx += 2;
        else idx++;
      }
    } else {
      while (idx < work.length && work[idx].value.startsWith('-')) {
        if (work[idx].value === '--') { idx++; break; }
        idx++;
      }
    }
  }
  return { tokens: work, idx, cwd, splitStrings };
}

function bashCheck(cmd, baseCwd, { depth = 0, vars = new Map(), allowedReads = [] } = {}) {
  if (depth > 5) return null;
  const initCwd = realOr(baseCwd);
  const absIn = (p, dir = initCwd) => {
    const clean = decodeFileUrl(String(p)).replace(/^~(?=$|\/)/, homedir());
    return realOr(resolve(dir, clean));
  };
  const checkTok = (tok, dir = initCwd) => {
    if (!tok || tok.startsWith('-')) return null;
    const decoded = decodeFileUrl(tok);
    if (!decoded || decoded.startsWith('-') || /^[a-z][\w+.-]*:\/\//i.test(decoded)) return null;
    for (const cand of expandBraces(decoded)) {
      const p = absIn(cand, dir);
      const hit = protectedHit(p);
      if (hit) return { kind: 'protected', p, hit };
    }
    return null;
  };
  // A folder an agent removes or moves must not be, hold or match anything protected.
  const checkGone = (tok, dir = initCwd) => {
    const hit = checkTok(tok, dir);
    if (hit || !tok || tok.startsWith('-')) return hit;
    for (const cand of expandBraces(decodeFileUrl(tok))) {
      const p = absIn(cand, dir);
      const held = takesProtected(p);
      if (held) return { kind: 'protected', p, hit: held };
    }
    return null;
  };
  // Where something is written: like checkTok, and a pattern that could name a protected path counts too.
  const checkPut = (tok, dir = initCwd) => (/[*?[]/.test(tok ?? '') ? checkGone(tok, dir) : checkTok(tok, dir));
  // The target of a copy or move. `heard/` itself may be named: what counts is the file that lands in it.
  const checkDest = (tok, dir = initCwd) => {
    const [root, area, ...more] = relative(join(LAB, 'stages/live'), absIn(tok, dir)).split(/[\\/]/);
    return root && root !== '..' && LIVE_OPEN.has(area) && !more.length ? null : checkPut(tok, dir);
  };
  // What a copy or move writes when its target is a folder: a file of the same name in it, or everything the
  // source holds (`cp -r x/. stages/`, `cp x/* stages/`).
  const checkInto = (sources, dest, dir = initCwd, { contents = false } = {}) => {
    const into = absIn(dest, dir);
    for (const src of sources.flatMap((x) => expandBraces(decodeFileUrl(x)))) {
      const name = basename(src);
      const all = /(^|\/)\.{1,2}\/?$/.test(src) || (contents && src.endsWith('/'));
      const held = takesProtected(all || /[*?[]/.test(name) ? into : join(into, name));
      if (held) return { kind: 'protected', p: all ? into : join(into, name), hit: held };
    }
    return null;
  };
  const home = realOr(homedir());
  const sysTmp = process.env.TMPDIR || tmpdir();
  const temps = [tmpdir(), sysTmp, '/tmp', '/private/tmp', '/var/folders', '/private/var/folders', '/etc', '/private/etc'].filter(Boolean).map(realOr);
  const checkOutsideWord = (rawWord, dir = initCwd) => {
    if (!rawWord) return null;
    for (const piece of String(rawWord).split(/[=,]/)) {
      const w = decodeFileUrl(piece);
      if (!w || /^[a-z][\w+.-]*:\/\//i.test(w)) continue;
      const hasTraversal = /(^|\/)\.\.(\/|$)/.test(w);
      const hasRootOrVar = /^(\/|~(?=$|\/)|\$(?:HOME|\{HOME\}|TMPDIR|\{TMPDIR\})(?=$|\/))/.test(w);
      if (!hasTraversal && !hasRootOrVar) continue;
      const expanded = w
        .replace(/^\$(?:HOME|\{HOME\})(?=$|\/)/, homedir())
        .replace(/^\$(?:TMPDIR|\{TMPDIR\})(?=$|\/)/, sysTmp)
        .replace(/^~(?=$|\/)/, homedir());
      const p = realOr(resolve(dir, expanded));
      if (inside(p, LAB) || allowedReads.some((a) => inside(p, a))) continue;
      if (hasTraversal || inside(p, home) || temps.some((t) => inside(p, t))) {
        return { kind: 'outside', word: w, p };
      }
    }
    return null;
  };
  const isPathLikeOrProtectedFile = (piece) => {
    if (!piece) return false;
    if (piece.includes('/') || piece.includes('.')) return true;
    return !BARE_DIR_PROTECTED.has(piece);
  };
  const scanScriptSnippet = (text, dir = initCwd) => {
    if (!text) return null;
    if (SCRIPT_SYMLINK_RE.test(text)) {
      return { kind: 'symlink', reason: 'This command creates a symlink or hard link from a script. Lab agents never create symlinks.' };
    }
    const hasMutator = SCRIPT_MUTATOR_RE.test(text);
    // Collapse adjacent string concatenations like '/' + 'etc' + '/hosts' or 'lab' + '.json'
    let collapsed = text;
    for (let k = 0; k < 6; k++) {
      const next = collapsed.replace(/(['"`])([^'"`\n]+)\1\s*\+\s*(['"`])([^'"`\n]+)\3/g, (_, q, a, _q2, b) => `${q}${a}${b}${q}`);
      if (next === collapsed) break;
      collapsed = next;
    }
    // 1. Check path.join('brief', 'spec.md') / path.join('/etc', 'hosts') style calls
    const joinRe = /\bjoin\s*\(([^)]+)\)/g;
    let jm;
    while ((jm = joinRe.exec(collapsed)) !== null) {
      const parts = [...jm[1].matchAll(/['"`]([^'"`]+)['"`]/g)].map((m) => m[1]);
      if (parts.length) {
        const joined = parts.join('/');
        const out = checkOutsideWord(joined, dir);
        if (out) return out;
        const hit = checkTok(joined, dir);
        if (hit && (hasMutator || parts.length > 1 || isPathLikeOrProtectedFile(parts[0]))) return hit;
      }
    }
    // 2. Check quoted string literals for outside-lab paths and protected paths
    for (const m of collapsed.matchAll(/(['"`])([^'"`\n]{1,300})\1/g)) {
      const lit = m[2].trim();
      if (!lit) continue;
      const outLit = checkOutsideWord(lit, dir);
      if (outLit) return outLit;
      for (const word of lit.split(/[\s;,|&()<>]+/)) {
        const outW = checkOutsideWord(word, dir);
        if (outW) return outW;
      }
      if (hasMutator || isPathLikeOrProtectedFile(lit)) {
        const hit = checkTok(lit, dir);
        if (hit) return hit;
      }
      if (SCRIPT_REMOVER_RE.test(text)) { const hit = checkGone(lit, dir); if (hit) return hit; }
    }
    // 3. Scan tokens across the snippet (never flagging bare JS/Python variable names like `tools` or `brief`).
    for (const piece of collapsed.split(/[\s'"`(),;{}[\]=+]+/)) {
      if (!piece) continue;
      const out = checkOutsideWord(piece, dir);
      if (out) return out;
      if (!isPathLikeOrProtectedFile(piece)) continue;
      const hit = checkTok(piece, dir);
      if (hit) return hit;
    }
    return null;
  };
  const scanAnyProtected = (text, dir = initCwd) => {
    if (!text) return null;
    const sub = bashCheck(text, dir, { depth: depth + 1, vars: new Map(vars), allowedReads });
    if (sub) return sub;
    for (const piece of text.split(/[\s'"`(),;{}[\]=+]+/)) {
      const hit = checkTok(piece, dir);
      if (hit) return hit;
      const out = checkOutsideWord(piece, dir);
      if (out) return out;
    }
    return null;
  };

  const stateKey = (s) => `${s.cwd}\0${s.prevCwd}\0${s.stack.join('\x01')}`;
  const mergeStates = (...lists) => {
    const seen = new Map();
    for (const list of lists) {
      for (const s of list) {
        const k = stateKey(s);
        if (!seen.has(k) && seen.size < 8) seen.set(k, s);
      }
    }
    return [...seen.values()];
  };

  const checkCommandInCwd = (segObj, tokens, hasHereInput, hasFileInput, pipedIn, pipelineTexts, segCwd) => {
    const seg = segObj.text;
    const { tokens: unwrapped, idx, cwd: effCwd, splitStrings } = skipWrappers(tokens, segCwd, absIn, vars);
    for (const ss of splitStrings) {
      if (KEYCHAIN.test(ss.text)) return { kind: 'keychain' };
      const ssHit = bashCheck(ss.text, ss.cwd, { depth: depth + 1, vars: new Map(vars), allowedReads });
      if (ssHit) return ssHit;
    }
    if (effCwd !== segCwd && !inside(effCwd, LAB) && !allowedReads.some((a) => inside(effCwd, a))) {
      return { kind: 'outside', word: effCwd, p: effCwd };
    }
    if (idx >= unwrapped.length) return null;
    const bin = basename(unwrapped[idx].value);
    const rest = unwrapped.slice(idx + 1).map((t) => t.value);

    // Block Keychain CLI (even when obfuscated via quoting/escaping) and symlinks outright.
    if (bin === 'security') return { kind: 'keychain' };
    if (LINK_BINS.has(bin)) {
      return { kind: 'symlink', reason: `This command runs ${bin}, which creates symlinks or hard links. Lab agents never create links.` };
    }
    // Block orchestrator scripts even when quoted/escaped.
    if (ORCHESTRATOR_BASENAMES.has(bin)) {
      return { kind: 'script', script: ORCHESTRATOR_BASENAMES.get(bin) };
    }
    if (JS_RUNNERS.has(bin)) {
      // capture.mjs is open to builders, but it writes in the folder it is given.
      const cap = rest.findIndex((a) => basename(a) === 'capture.mjs');
      const capDir = cap >= 0 ? rest.slice(cap + 1).filter((a) => !a.startsWith('-'))[1] : null;
      const capHit = capDir ? checkTok(capDir, effCwd) : null;
      if (capHit) return capHit;
      const orchArg = rest.find((a) => !a.startsWith('-') && ORCHESTRATOR_BASENAMES.has(basename(a)));
      if (orchArg) return { kind: 'script', script: ORCHESTRATOR_BASENAMES.get(basename(orchArg)) };
    }

    // Check outside-lab paths for all tokens in this segment using effCwd!
    for (const a of [unwrapped[idx].value, ...rest]) {
      const out = checkOutsideWord(a, effCwd);
      if (out) return out;
    }

    // Shell wrappers & eval
    if (bin === 'eval') {
      const joined = rest.join(' ');
      const hit = scanAnyProtected(joined, effCwd);
      if (hit) return hit;
      return null;
    }
    if (SHELL_BINS.has(bin)) {
      const cIdx = rest.findIndex((a) => a === '-c' || /^-[a-zA-Z]*c$/.test(a));
      if (cIdx >= 0 && rest[cIdx + 1]) {
        const hit = scanAnyProtected(rest[cIdx + 1], effCwd);
        if (hit) return hit;
      }
      if (segObj.heredoc) {
        const hit = scanAnyProtected(segObj.heredoc, effCwd);
        if (hit) return hit;
      }
      if (pipedIn && pipelineTexts.length) {
        const hit = scanAnyProtected(pipelineTexts.join(' | '), effCwd);
        if (hit) return hit;
      }
      if (hasHereInput && rest.length) {
        const hit = scanAnyProtected(rest.join(' '), effCwd);
        if (hit) return hit;
      }
      return null;
    }

    // Network download output flags (curl -o/--output/-O, wget -O/--output-document/-P)
    if (bin === 'curl') {
      let outDir = effCwd;
      const outTargets = [];
      let remoteName = false;
      const urls = [];
      for (let i = 0; i < rest.length; i++) {
        const a = rest[i];
        if (a === '--output-dir' && rest[i + 1]) {
          outDir = absIn(rest[++i], effCwd);
        } else if (a.startsWith('--output-dir=')) {
          outDir = absIn(a.slice('--output-dir='.length), effCwd);
        } else if ((a === '-o' || a === '--output') && rest[i + 1]) {
          outTargets.push(rest[++i]);
        } else if (a.startsWith('--output=')) {
          outTargets.push(a.slice('--output='.length));
        } else if (a.startsWith('-') && !a.startsWith('--')) {
          const om = a.match(/^-[sSLfFkKiIvq46#]*o(.*)$/);
          if (om) {
            if (om[1]) outTargets.push(om[1]);
            else if (rest[i + 1]) outTargets.push(rest[++i]);
          } else if (/^-[sSLfFkKiIvq46#]*O/.test(a)) {
            remoteName = true;
          }
        } else if (a === '--remote-name' || a === '--remote-name-all') {
          remoteName = true;
        } else if (!a.startsWith('-')) {
          urls.push(a);
        }
      }
      if (outDir !== effCwd) {
        if (!inside(outDir, LAB)) return { kind: 'outside', word: outDir, p: outDir };
        const dirHit = protectedHit(outDir);
        if (dirHit) return { kind: 'protected', p: outDir, hit: dirHit };
      }
      if (remoteName) {
        const dirHit = protectedHit(outDir);
        if (dirHit) return { kind: 'protected', p: outDir, hit: dirHit };
        for (const u of urls) {
          try {
            const parsed = /^[a-z][\w+.-]*:\/\//i.test(u) ? new URL(u) : new URL(`https://${u}`);
            const bn = basename(parsed.pathname);
            if (bn) outTargets.push(bn);
          } catch {
            const bn = basename(u.split(/[?#]/)[0]);
            if (bn) outTargets.push(bn);
          }
        }
      }
      for (const t of outTargets) {
        if (t === '-') continue;
        const hit = checkTok(t, outDir);
        if (hit) return hit;
        const out = checkOutsideWord(t, outDir);
        if (out) return out;
      }
      return null;
    }
    if (bin === 'wget') {
      let outDir = effCwd;
      const outTargets = [];
      const urls = [];
      for (let i = 0; i < rest.length; i++) {
        const a = rest[i];
        if ((a === '-P' || a === '--directory-prefix') && rest[i + 1]) {
          outDir = absIn(rest[++i], effCwd);
        } else if (a.startsWith('--directory-prefix=')) {
          outDir = absIn(a.slice('--directory-prefix='.length), effCwd);
        } else if ((a === '-O' || a === '--output-document') && rest[i + 1]) {
          outTargets.push(rest[++i]);
        } else if (a.startsWith('--output-document=')) {
          outTargets.push(a.slice('--output-document='.length));
        } else if (a.startsWith('-') && !a.startsWith('--')) {
          const om = a.match(/^-[qnvNcSpkEr]*O(.*)$/);
          if (om) {
            if (om[1]) outTargets.push(om[1]);
            else if (rest[i + 1]) outTargets.push(rest[++i]);
          }
        } else if (!a.startsWith('-')) {
          urls.push(a);
        }
      }
      if (outDir !== effCwd) {
        if (!inside(outDir, LAB)) return { kind: 'outside', word: outDir, p: outDir };
        const dirHit = protectedHit(outDir);
        if (dirHit) return { kind: 'protected', p: outDir, hit: dirHit };
      }
      if (outTargets.length > 0) {
        // GNU wget -O resolves against effCwd, NOT -P/--directory-prefix.
        for (const t of outTargets) {
          if (t === '-') continue;
          const hit = checkTok(t, effCwd);
          if (hit) return hit;
          const out = checkOutsideWord(t, effCwd);
          if (out) return out;
        }
      } else {
        // Without -O, wget writes downloaded files directly into outDir (defaulting to effCwd).
        const dirHit = protectedHit(outDir);
        if (dirHit) return { kind: 'protected', p: outDir, hit: dirHit };
        for (const u of urls) {
          let bn = '';
          try {
            const parsed = /^[a-z][\w+.-]*:\/\//i.test(u) ? new URL(u) : new URL(`https://${u}`);
            bn = basename(parsed.pathname);
          } catch {
            bn = basename(u.split(/[?#]/)[0]);
          }
          if (bn) {
            const hit = checkTok(bn, outDir);
            if (hit) return hit;
          }
        }
      }
      return null;
    }

    // Mutating binaries
    if (MUTATING_BINS.has(bin)) {
      for (const a of rest) {
        const val = a.startsWith('--target-directory=') ? a.slice('--target-directory='.length) : a;
        const hit = REMOVING_BINS.has(bin) ? checkGone(val, effCwd) : bin === 'mkdir' ? checkDest(val, effCwd) : checkPut(val, effCwd);
        if (hit) return hit;
      }
      return null;
    }
    if (bin === 'mv') {
      const moved = [];
      let into = null;
      for (let i = 0; i < rest.length; i++) {
        const a = rest[i];
        if ((a === '-t' || a === '--target-directory') && rest[i + 1]) {
          const hit = checkDest(into = rest[++i], effCwd);
          if (hit) return hit;
        } else if (a.startsWith('--target-directory=')) {
          const hit = checkDest(into = a.slice('--target-directory='.length), effCwd);
          if (hit) return hit;
        } else if (/^-[a-zA-Z]*t(.+)$/.test(a)) {
          const hit = checkDest(into = a.replace(/^-[a-zA-Z]*t/, ''), effCwd);
          if (hit) return hit;
        } else if (/^-[a-zA-Z]*t$/.test(a) && rest[i + 1]) {
          const hit = checkDest(into = rest[++i], effCwd);
          if (hit) return hit;
        } else {
          if (!a.startsWith('-')) moved.push(a);
        }
      }
      if (into == null && moved.length >= 2) {
        into = moved.pop();
        const hit = checkDest(into, effCwd);
        if (hit) return hit;
      }
      for (const a of moved) { const hit = checkGone(a, effCwd); if (hit) return hit; }
      return into ? checkInto(moved, into, effCwd) : null;
    }
    if (bin === 'cp' || bin === 'install') {
      const nonFlags = [];
      let hasTargetDir = null;
      let installDirMode = false;
      for (let i = 0; i < rest.length; i++) {
        const a = rest[i];
        if ((a === '-t' || a === '--target-directory') && rest[i + 1]) {
          hasTargetDir = rest[i + 1];
          const hit = checkDest(rest[++i], effCwd);
          if (hit) return hit;
        } else if (a.startsWith('--target-directory=')) {
          hasTargetDir = a.slice('--target-directory='.length);
          const hit = checkDest(a.slice('--target-directory='.length), effCwd);
          if (hit) return hit;
        } else if (/^-[a-zA-Z]*t(.+)$/.test(a)) {
          hasTargetDir = a.replace(/^-[a-zA-Z]*t/, '');
          const hit = checkDest(a.replace(/^-[a-zA-Z]*t/, ''), effCwd);
          if (hit) return hit;
        } else if (/^-[a-zA-Z]*t$/.test(a) && rest[i + 1]) {
          hasTargetDir = rest[i + 1];
          const hit = checkDest(rest[++i], effCwd);
          if (hit) return hit;
        } else if (bin === 'install' && (a === '-d' || a === '--directory')) {
          installDirMode = true;
        } else if (bin === 'install' && ['-m', '-o', '-g', '-S'].includes(a) && rest[i + 1]) {
          i++;
        } else if (!a.startsWith('-')) {
          nonFlags.push(a);
        }
      }
      if (installDirMode) {
        for (const d of nonFlags) {
          const hit = checkTok(d, effCwd);
          if (hit) return hit;
        }
      } else if (!hasTargetDir && nonFlags.length >= 2) {
        const hit = checkDest(nonFlags[nonFlags.length - 1], effCwd) ?? checkInto(nonFlags.slice(0, -1), nonFlags[nonFlags.length - 1], effCwd);
        if (hit) return hit;
      } else if (hasTargetDir) {
        const hit = checkInto(nonFlags, hasTargetDir, effCwd);
        if (hit) return hit;
      }
      return null;
    }
    if (bin === 'dd') {
      for (const a of rest) {
        if (a.startsWith('of=')) {
          const hit = checkPut(a.slice(3), effCwd);
          if (hit) return hit;
        }
      }
      return null;
    }
    if (bin === 'sed') {
      const inPlace = rest.some((a) => /^-[a-zA-Z]*i/.test(a) || a === '--in-place' || a.startsWith('--in-place='));
      if (inPlace) {
        for (const a of rest) {
          const hit = checkPut(a, effCwd);
          if (hit) return hit;
        }
      } else {
        // Also catch sed `w <file>` write commands
        for (const a of rest) {
          for (const wm of a.matchAll(/(?:^|[;\s/])w\s+([^\s;'"]+)/g)) {
            const hit = checkTok(wm[1], effCwd);
            if (hit) return hit;
          }
        }
      }
      return null;
    }
    if (AWK_BINS.has(bin)) {
      const inPlace = rest.some((a) => a === 'inplace' || a === '-i' || a.startsWith('--include='));
      if (inPlace) {
        for (const a of rest) {
          const hit = checkTok(a, effCwd);
          if (hit) return hit;
        }
      }
      const prog = rest.find((a) => !a.startsWith('-')) ?? '';
      if (/>|>>|\bsystem\s*\(/.test(prog)) {
        const hit = scanScriptSnippet(prog, effCwd);
        if (hit) return hit;
      }
      return null;
    }
    if (bin === 'patch') {
      let patchDir = effCwd;
      const targets = [];
      for (let i = 0; i < rest.length; i++) {
        const a = rest[i];
        if ((a === '-d' || a === '--directory') && rest[i + 1]) {
          patchDir = absIn(rest[++i], effCwd);
        } else if (a.startsWith('--directory=')) {
          patchDir = absIn(a.slice('--directory='.length), effCwd);
        } else if ((a === '-o' || a === '--output') && rest[i + 1]) {
          targets.push(rest[++i]);
        } else if (a.startsWith('--output=')) {
          targets.push(a.slice('--output='.length));
        } else if (['-i', '--input', '-p', '--strip', '-r', '--reject-file', '-b', '-B', '-z'].includes(a) && rest[i + 1]) {
          i++;
        } else if (!a.startsWith('-')) {
          targets.push(a);
        }
      }
      const dirHit = protectedHit(patchDir);
      if (dirHit) return { kind: 'protected', p: patchDir, hit: dirHit };
      for (const t of targets) {
        const hit = checkTok(t, patchDir);
        if (hit) return hit;
      }
      if (!targets.length && inside(LAB, patchDir)) {
        return { kind: 'protected', p: LAB, hit: 'lab root (specify a non-protected target file or -d inside stages/)' };
      }
      return null;
    }
    if (bin === 'rsync') {
      const nonFlags = [];
      let rmSrc = false;
      for (let i = 0; i < rest.length; i++) {
        const a = rest[i];
        if (a === '--remove-source-files') rmSrc = true;
        else if (['-e', '--rsh', '--exclude', '--include', '--filter', '--files-from'].includes(a) && rest[i + 1]) i++;
        else if (!a.startsWith('-')) nonFlags.push(a);
      }
      if (rmSrc) {
        for (const p of nonFlags) { const hit = checkTok(p, effCwd); if (hit) return hit; }
      }
      if (nonFlags.length >= 2) {
        const dest = nonFlags[nonFlags.length - 1];
        const hit = checkDest(dest, effCwd) ?? checkInto(nonFlags.slice(0, -1), dest, effCwd, { contents: true });
        if (hit) return hit;
      }
      return null;
    }
    if (bin === 'tar') {
      let tarDir = effCwd;
      let isExtract = false;
      let isWriteArchive = false;
      let archiveFile = null;
      const nonFlags = [];
      for (let i = 0; i < rest.length; i++) {
        const a = rest[i];
        if ((a === '-C' || a === '--directory') && rest[i + 1]) { tarDir = absIn(rest[++i], effCwd); continue; }
        if (a.startsWith('--directory=')) { tarDir = absIn(a.slice('--directory='.length), effCwd); continue; }
        if ((a === '-f' || a === '--file') && rest[i + 1]) { archiveFile = rest[++i]; continue; }
        if (a.startsWith('--file=')) { archiveFile = a.slice('--file='.length); continue; }
        if (a === '--extract' || a === '--get') { isExtract = true; continue; }
        if (a === '--create' || a === '--append' || a === '--update' || a === '--delete') { isWriteArchive = true; continue; }
        if (i === 0 && !a.startsWith('-') && /^[a-zA-Z]+$/.test(a)) {
          if (a.includes('x')) isExtract = true;
          if (/[cruA]/.test(a)) isWriteArchive = true;
          if (a.includes('f') && rest[i + 1]) archiveFile = rest[++i];
          continue;
        }
        if (a.startsWith('-') && !a.startsWith('--')) {
          if (a.includes('x')) isExtract = true;
          if (/[cruA]/.test(a)) isWriteArchive = true;
          if (a.endsWith('f') && rest[i + 1]) archiveFile = rest[++i];
          continue;
        }
        if (!a.startsWith('-')) nonFlags.push(a);
      }
      if (isWriteArchive && archiveFile) {
        const hit = checkTok(archiveFile, effCwd);
        if (hit) return hit;
      }
      if (isExtract) {
        const dirHit = protectedHit(tarDir);
        if (dirHit) return { kind: 'protected', p: tarDir, hit: dirHit };
        for (const m of nonFlags) { const hit = checkTok(m, tarDir); if (hit) return hit; }
        if (inside(LAB, tarDir)) {
          return { kind: 'protected', p: tarDir, hit: 'lab root (extract inside a direction folder with -C)' };
        }
      }
      return null;
    }
    if (bin === 'find') {
      const roots = [];
      let i = 0;
      while (i < rest.length && !rest[i].startsWith('-') && !['(', '!', ','].includes(rest[i])) {
        roots.push(rest[i++]);
      }
      if (!roots.length) roots.push('.');
      let hasDelete = false;
      for (let j = i; j < rest.length; j++) {
        const a = rest[j];
        if (a === '-delete') hasDelete = true;
        else if (['-fprint', '-fprint0', '-fprintf', '-fls'].includes(a) && rest[j + 1]) {
          const hit = checkTok(rest[++j], effCwd);
          if (hit) return hit;
        } else if (['-exec', '-execdir', '-ok', '-okdir'].includes(a)) {
          const execCmd = [];
          j++;
          while (j < rest.length && rest[j] !== ';' && rest[j] !== '+') execCmd.push(rest[j++]);
          const execStr = execCmd.map(shellQuote).join(' ');
          const subHit = bashCheck(execStr, effCwd, { depth: depth + 1, vars: new Map(vars), allowedReads });
          if (subHit) return subHit;
          const execTokens = execCmd.map((value) => ({ value, quoted: false, raw: value }));
          const execUnwrapped = skipWrappers(execTokens, effCwd, absIn, vars);
          const execBin = basename(execUnwrapped.tokens[execUnwrapped.idx]?.value ?? '');
          if (MUTATING_BINS.has(execBin) || ['mv', 'cp', 'install', 'sed', 'sh', 'bash', 'zsh', 'node', 'python', 'python3', 'perl', 'ruby'].includes(execBin)) {
            for (const r of roots) {
              const rp = absIn(r, effCwd);
              const hit = takesProtected(rp) ?? (inside(LAB, rp) ? 'lab root' : null);
              if (hit) return { kind: 'protected', p: rp, hit };
            }
          }
        }
      }
      if (hasDelete) {
        for (const r of roots) {
          const rp = absIn(r, effCwd);
          const hit = takesProtected(rp) ?? (inside(LAB, rp) ? 'lab root' : null);
          if (hit) return { kind: 'protected', p: rp, hit };
        }
      }
      return null;
    }
    if (bin === 'xargs') {
      let i = 0;
      while (i < rest.length && rest[i].startsWith('-')) {
        if (rest[i] === '--') { i++; break; }
        if (['-n', '-I', '-L', '-P', '-d', '-E', '-s', '-a', '-J', '-R', '-S'].includes(rest[i])) i += 2;
        else i++;
      }
      const subArgs = rest.slice(i);
      const subTokens = subArgs.map((value) => ({ value, quoted: false, raw: value }));
      const subUnwrapped = skipWrappers(subTokens, effCwd, absIn, vars);
      const subBin = subUnwrapped.idx < subUnwrapped.tokens.length ? basename(subUnwrapped.tokens[subUnwrapped.idx].value) : 'echo';
      if (subBin === 'security') return { kind: 'keychain' };
      if (LINK_BINS.has(subBin)) {
        return { kind: 'symlink', reason: `This command invokes ${subBin} via xargs. Lab agents never create links.` };
      }
      if (subArgs.length) {
        const subHit = bashCheck(subArgs.map(shellQuote).join(' '), effCwd, { depth: depth + 1, vars: new Map(vars), allowedReads });
        if (subHit) return subHit;
      }
      const isMutSub = MUTATING_BINS.has(subBin) || ['mv', 'cp', 'install', 'sed', 'patch', 'git', 'sh', 'bash', 'zsh', 'node', 'python', 'python3', 'perl', 'ruby', 'dd'].includes(subBin);
      if (isMutSub && pipedIn && pipelineTexts.length) {
        const hit = scanAnyProtected(pipelineTexts.join(' | '), effCwd);
        if (hit) return hit;
      }
      return null;
    }
    if (bin === 'git') {
      let gitCwd = effCwd;
      let i = 0;
      while (i < rest.length && rest[i].startsWith('-')) {
        const a = rest[i];
        if (a === '-C' && rest[i + 1]) { gitCwd = absIn(rest[++i], gitCwd); i++; continue; }
        if (['-c', '--git-dir', '--work-tree', '--namespace'].includes(a) && rest[i + 1]) { i += 2; continue; }
        i++;
      }
      const sub = rest[i] ?? '';
      const subArgs = rest.slice(i + 1);
      if (GIT_MUTATORS.has(sub)) {
        if (['config', 'init', 'commit', 'merge', 'rebase', 'cherry-pick', 'pull', 'am', 'switch', 'stash'].includes(sub)) {
          return { kind: 'protected', p: join(LAB, '.git'), hit: '.git' };
        }
        const dashIdx = subArgs.indexOf('--');
        const pathArgs = dashIdx >= 0 ? subArgs.slice(dashIdx + 1) : subArgs.filter((a) => !a.startsWith('-'));
        if (!pathArgs.length || sub === 'reset' || sub === 'clean') {
          if (pathArgs.length) {
            for (const p of pathArgs) { const hit = checkTok(p, gitCwd); if (hit) return hit; }
          }
          const dirHit = protectedHit(gitCwd) ?? (inside(LAB, gitCwd) ? '.git' : null);
          if (dirHit) return { kind: 'protected', p: gitCwd, hit: dirHit };
        } else {
          for (const p of pathArgs) {
            const hit = checkTok(p, gitCwd);
            if (hit) return hit;
          }
        }
      }
      return null;
    }

    // Inline script runners: node / bun / deno / python* / ruby / perl
    if (JS_RUNNERS.has(bin) || INLINE_LANG_BINS.has(bin)) {
      const snippets = [];
      const extraArgs = [];
      let inlineMode = false;
      for (let i = 0; i < rest.length; i++) {
        const a = rest[i];
        if ((a === '-e' || a === '--eval' || a === '-p' || a === '--print' || a === '-c' || a === '-E') && rest[i + 1]) {
          inlineMode = true;
          snippets.push(rest[++i]);
        } else if (/^--(?:eval|print)=/.test(a)) {
          inlineMode = true;
          snippets.push(a.replace(/^--(?:eval|print)=/, ''));
        } else if (JS_RUNNERS.has(bin) && extraArgs.length === 0 && /^-[a-zA-Z]*[ep][a-zA-Z]*$/.test(a) && rest[i + 1]) {
          inlineMode = true;
          snippets.push(rest[++i]);
        } else if (/^(?:python|python3|pypy3)$/.test(bin) && extraArgs.length === 0 && /^-[a-zA-Z]*c(.+)$/.test(a)) {
          inlineMode = true;
          snippets.push(a.replace(/^-[a-zA-Z]*c/, ''));
        } else if (/^(?:python|python3|pypy3)$/.test(bin) && extraArgs.length === 0 && /^-[a-zA-Z]*c$/.test(a) && rest[i + 1]) {
          inlineMode = true;
          snippets.push(rest[++i]);
        } else if (bin === 'ruby' && extraArgs.length === 0 && /^-[a-zA-Z]*e(.+)$/.test(a)) {
          inlineMode = true;
          snippets.push(a.replace(/^-[a-zA-Z]*e/, ''));
        } else if (bin === 'ruby' && extraArgs.length === 0 && /^-[a-zA-Z]*e$/.test(a) && rest[i + 1]) {
          inlineMode = true;
          snippets.push(rest[++i]);
        } else if (bin === 'perl' && /^-[a-zA-Z]*[ieE]/.test(a)) {
          inlineMode = true;
          if (/^-[a-zA-Z]*[eE]$/.test(a) && rest[i + 1]) snippets.push(rest[++i]);
          else snippets.push(a);
        } else if (!a.startsWith('-')) {
          extraArgs.push(a);
        }
      }
      if (segObj.heredoc) { inlineMode = true; snippets.push(segObj.heredoc); }
      if (pipedIn && pipelineTexts.length) { inlineMode = true; snippets.push(pipelineTexts.join(' | ')); }
      if (hasHereInput || (hasFileInput && !extraArgs.length)) { inlineMode = true; snippets.push(seg); }

      if (inlineMode) {
        for (const s of snippets) {
          const hit = scanScriptSnippet(s, effCwd);
          if (hit) return hit;
        }
        // Also check any positional arguments passed after the inline snippet (e.g. `node -e "..." lab.json`).
        for (const a of extraArgs) {
          const hit = checkTok(a, effCwd);
          if (hit) return hit;
        }
      } else if (INLINE_LANG_BINS.has(bin) && extraArgs.length === 0) {
        // Bare interpreter reading stdin
        const hit = scanScriptSnippet(seg, effCwd);
        if (hit) return hit;
      }
      return null;
    }

    return null;
  };

  const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };
  const segments = splitCommandSegments(cmd);
  let states = [{ cwd: initCwd, prevCwd: initCwd, stack: [] }];
  let orFallback = [];
  let postListMerge = [];
  const branchStack = [];
  let pipelineTexts = [];

  for (const segObj of segments) {
    const seg = segObj.text;
    if (!seg) continue;

    if (segObj.prevSep === '||') {
      if (orFallback.length) states = mergeStates(states, orFallback);
    } else if (segObj.prevSep === ';' || segObj.prevSep === '\n' || segObj.prevSep === '&') {
      if (postListMerge.length) states = mergeStates(states, postListMerge);
      orFallback = [];
      postListMerge = [];
    }

    const { redirTargets, tokens, hasHereInput, hasFileInput } = parseSegment(seg, vars);
    if (tokens.length) {
      const lead = tokens[0].value;
      if (lead === 'if') {
        branchStack.push({ entry: states, branches: [], hasElse: false });
      } else if ((lead === 'elif' || lead === 'else') && branchStack.length) {
        const top = branchStack[branchStack.length - 1];
        top.branches.push(states);
        if (lead === 'else') top.hasElse = true;
        states = top.entry;
      } else if (lead === 'fi' && branchStack.length) {
        const top = branchStack.pop();
        const merged = [states, ...top.branches];
        if (!top.hasElse) merged.push(top.entry);
        states = mergeStates(...merged);
      }
    }

    const uniqueCwds = [...new Set(states.map((s) => s.cwd))];
    const pipedIn = segObj.prevSep === '|';

    // Check command/process substitutions $(...), `...`, >(...), <(...) inside this segment.
    for (const subCmd of extractSubstitutions(seg)) {
      if (KEYCHAIN.test(subCmd)) return { kind: 'keychain' };
      for (const segCwd of uniqueCwds) {
        const subHit = bashCheck(subCmd, segCwd, { depth: depth + 1, vars: new Map(vars), allowedReads });
        if (subHit) return subHit;
      }
    }

    // Handle grouped subshell `( ... )` with isolated cwd/vars.
    const subshellMatch = seg.match(/^\(([\s\S]*)\)([\s\S]*)$/);
    if (subshellMatch) {
      const inner = subshellMatch[1].trim();
      const tail = subshellMatch[2].trim();
      for (const segCwd of uniqueCwds) {
        if (tail) {
          const tailParsed = parseSegment(tail, vars);
          for (const t of tailParsed.redirTargets) {
            const hit = checkPut(t, segCwd);
            if (hit) return hit;
            const out = checkOutsideWord(t, segCwd);
            if (out) return out;
          }
        }
        if (inner) {
          const subHit = bashCheck(inner, segCwd, { depth: depth + 1, vars: new Map(vars), allowedReads });
          if (subHit) return subHit;
        }
      }
      pipelineTexts = segObj.nextSep === '|' ? [...pipelineTexts, seg] : [];
      continue;
    }

    // 1. Check output/read-write redirections.
    for (const segCwd of uniqueCwds) {
      for (const target of redirTargets) {
        const hit = checkPut(target, segCwd);
        if (hit) return hit;
        const out = checkOutsideWord(target, segCwd);
        if (out) return out;
      }
    }

    // Record simple variable assignments (e.g., `f=lab.json` or `export f=lab.json`)
    if (tokens.length === 1 && /^([A-Za-z_]\w*)=(.*)$/.test(tokens[0].value)) {
      const [, k, v] = tokens[0].value.match(/^([A-Za-z_]\w*)=(.*)$/);
      vars.set(k, v);
      pipelineTexts = [];
      continue;
    }
    if (tokens.length >= 2 && tokens[0].value === 'export') {
      for (const tok of tokens.slice(1)) {
        const m = tok.value.match(/^([A-Za-z_]\w*)=(.*)$/);
        if (m) vars.set(m[1], m[2]);
      }
    }

    // Check directory-changing builtins (cd / pushd / popd) with pipeline, OLDPWD, dirStack & conditional semantics.
    const probe = skipWrappers(tokens, states[0].cwd, absIn, vars);
    const probeBin = probe.idx < probe.tokens.length ? basename(probe.tokens[probe.idx].value) : '';
    if (probeBin === 'cd' || probeBin === 'pushd' || probeBin === 'popd') {
      const rest = probe.tokens.slice(probe.idx + 1).map((t) => t.value);
      for (const segCwd of uniqueCwds) {
        const hit = checkCommandInCwd(segObj, tokens, hasHereInput, hasFileInput, pipedIn, pipelineTexts, segCwd);
        if (hit) return hit;
      }
      const beforeStates = states;
      const nextStates = [];
      let allExist = true;
      for (const st of beforeStates) {
        const eff = skipWrappers(tokens, st.cwd, absIn, vars).cwd;
        if (probeBin === 'cd') {
          let target = null;
          let afterDash = false;
          for (const a of rest) {
            if (!afterDash && a === '--') { afterDash = true; continue; }
            if (!afterDash && a !== '-' && a.startsWith('-')) continue;
            target = a;
            break;
          }
          if (!target) return { kind: 'outside', word: '~', p: home };
          if (target === '-') {
            nextStates.push({ cwd: st.prevCwd, prevCwd: eff, stack: st.stack });
          } else {
            const nextDir = absIn(target, eff);
            if (!inside(nextDir, LAB) && !allowedReads.some((a) => inside(nextDir, a))) {
              return { kind: 'outside', word: target, p: nextDir };
            }
            if (!isDir(nextDir)) allExist = false;
            nextStates.push({ cwd: nextDir, prevCwd: eff, stack: st.stack });
          }
        } else if (probeBin === 'pushd') {
          let target = null;
          let afterDash = false;
          let noCd = false;
          for (const a of rest) {
            if (!afterDash && a === '--') { afterDash = true; continue; }
            if (!afterDash && a === '-n') { noCd = true; continue; }
            if (!afterDash && a.startsWith('-') && !/^-\d+$/.test(a)) continue;
            target = a;
            break;
          }
          if (!target) {
            if (st.stack.length > 0) {
              nextStates.push(noCd ? st : { cwd: st.stack[0], prevCwd: eff, stack: [eff, ...st.stack.slice(1)] });
            } else {
              allExist = false;
              nextStates.push(st);
            }
          } else if (/^[+-]\d+$/.test(target)) {
            allExist = false;
            nextStates.push(st);
            for (const d of st.stack) nextStates.push({ cwd: d, prevCwd: eff, stack: st.stack });
          } else {
            const nextDir = absIn(target, eff);
            if (!inside(nextDir, LAB) && !allowedReads.some((a) => inside(nextDir, a))) {
              return { kind: 'outside', word: target, p: nextDir };
            }
            if (!isDir(nextDir)) allExist = false;
            nextStates.push(noCd
              ? { cwd: eff, prevCwd: st.prevCwd, stack: [nextDir, ...st.stack] }
              : { cwd: nextDir, prevCwd: eff, stack: [eff, ...st.stack] });
          }
        } else {
          // popd
          const noCd = rest.includes('-n');
          if (st.stack.length > 0) {
            nextStates.push(noCd
              ? { cwd: eff, prevCwd: st.prevCwd, stack: st.stack.slice(1) }
              : { cwd: st.stack[0], prevCwd: eff, stack: st.stack.slice(1) });
          } else {
            allExist = false;
            nextStates.push(st);
          }
        }
      }
      // Pipeline and background subshells never mutate the parent shell's working directory.
      const isCond = segObj.prevSep === '&&' || segObj.prevSep === '||' || tokens.slice(0, probe.idx).some((t) => ['then', 'elif', 'else', 'do'].includes(t.value));
      if (segObj.prevSep !== '|' && segObj.nextSep !== '|' && segObj.nextSep !== '&') {
        if (segObj.nextSep === '&&') {
          orFallback = mergeStates(orFallback, beforeStates);
          if (isCond || !allExist) postListMerge = mergeStates(postListMerge, beforeStates);
          states = mergeStates(nextStates);
        } else if (segObj.nextSep === '||') {
          orFallback = mergeStates(orFallback, beforeStates);
          postListMerge = mergeStates(postListMerge, nextStates);
          states = beforeStates;
        } else {
          states = (isCond || !allExist) ? mergeStates(beforeStates, nextStates) : mergeStates(nextStates);
        }
      }
      pipelineTexts = segObj.nextSep === '|' ? [...pipelineTexts, seg] : [];
      continue;
    }

    for (const segCwd of uniqueCwds) {
      const hit = checkCommandInCwd(segObj, tokens, hasHereInput, hasFileInput, pipedIn, pipelineTexts, segCwd);
      if (hit) return hit;
    }

    pipelineTexts = segObj.nextSep === '|' ? [...pipelineTexts, seg] : [];
  }
  return null;
}

export function decide(input) {
  const { agent_id: agentId, tool_name: tool = '', tool_input: args = {}, cwd = LAB } = input ?? {};
  if (!agentId) return null; // orchestrator
  if (labConfig().guard?.enabled === false) return null;
  const abs = (p) => realOr(resolve(cwd, decodeFileUrl(String(p)).replace(/^~(?=$|\/)/, homedir())));
  const where = (p) => relative(LAB, p) || '.';

  if (SHARED_BROWSER.test(tool)) {
    return `${tool} is a shared browser or desktop tool, and lab agents never use one: it can show other agents' work. Use the lab's own tools (node tools/capture.mjs, node tools/walker.mjs).`;
  }
  if (READS[tool]) {
    const base = abs(args[READS[tool]] ?? cwd);
    const paths = [base];
    if (tool === 'Glob' && typeof args.pattern === 'string') {
      const pat = args.pattern;
      if (/^(\/|~)/.test(pat)) {
        paths.push(abs(pat.split(/[*?[{]/)[0]));
      }
      if (/(^|\/)\.\.(\/|$)/.test(pat)) {
        const sub = (s) => s.replace(/[*?]+|\[[^\]]*\]|\{[^}]*\}/g, 'x').replace(/^~(?=$|\/)/, homedir());
        paths.push(realOr(resolve(base, sub(pat))));
        paths.push(realOr(resolve(base, sub(pat.replace(/(^|\/)\*\*(\/|$)/g, '$1')))));
      }
    }
    const p = paths.find((x) => !inside(x, LAB) && !readAllow().some((a) => inside(x, a)));
    if (p) {
      return `${p} is outside the lab (${LAB}). Lab agents design from the brief and read only inside the lab; if this path is needed on purpose (e.g. reality-check), the orchestrator adds it to lab.json "guard.read_allow".`;
    }
    return null;
  }
  if (WRITES[tool]) {
    const p = abs(args[WRITES[tool]] ?? '');
    if (!inside(p, LAB)) return `${p} is outside the lab (${LAB}). Write only inside the folder your prompt names, scratch files included.`;
    const hit = protectedHit(p);
    if (hit) return `${where(p)} belongs to the orchestrator (${hit}); lab agents never change it. Write only inside the folder your prompt names.`;
    if (tool === 'Write' && /\.json$/i.test(p) && typeof args.content === 'string') {
      try { JSON.parse(args.content); }
      catch (e) { return `Invalid JSON for ${where(p)} (${e.message}). Fix the JSON syntax and write it again.`; }
    }
    return null;
  }
  if (tool === 'Bash') {
    const cmd = String(args.command ?? '');
    if (KEYCHAIN.test(cmd)) {
      return 'This command calls the macOS Keychain (security …). Lab agents never read or change the Keychain; only the orchestrator holds provider keys.';
    }
    const script = ORCHESTRATOR_SCRIPTS.find(([re]) => re.test(cmd));
    if (script) {
      return `This command runs ${script[1]}, an orchestrator-only script. Lab agents never run it; use capture.mjs (which runs deterministic craft-dom checks) and return your output.`;
    }
    const allowedReads = readAllow();
    const issue = bashCheck(cmd, cwd, { allowedReads });
    if (issue) {
      if (issue.kind === 'keychain') {
        return 'This command calls the macOS Keychain (security …). Lab agents never read or change the Keychain; only the orchestrator holds provider keys.';
      }
      if (issue.kind === 'symlink') {
        return issue.reason;
      }
      if (issue.kind === 'script') {
        return `This command runs ${issue.script}, an orchestrator-only script. Lab agents never run it; use capture.mjs (which runs deterministic craft-dom checks) and return your output.`;
      }
      if (issue.kind === 'protected') {
        return `This command writes to or modifies ${where(issue.p)}, which belongs to the orchestrator (${issue.hit}); lab agents never change protected lab files.`;
      }
      if (issue.kind === 'outside') {
        return `This command names ${issue.word}, outside the lab (${LAB}). Lab agents keep every file, scratch included, inside the folder their prompt names, and read nothing outside the lab.`;
      }
    }
    // Also check scratchpad_dir if present on input (legacy safeguard)
    if (input.scratchpad_dir) {
      const sp = realOr(input.scratchpad_dir);
      for (const w of cmd.split(/[\s'"`;|&()<>=,]+/).filter(Boolean)) {
        if (!w.startsWith('/')) continue;
        const p = abs(w);
        if (!inside(p, LAB) && !allowedReads.some((a) => inside(p, a)) && inside(p, sp)) {
          return `This command names ${w}, outside the lab (${LAB}). Lab agents keep every file, scratch included, inside the folder their prompt names, and read nothing outside the lab.`;
        }
      }
    }
    return null;
  }
  return null;
}

const isMain = process.argv[1] && (() => {
  try { return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return resolve(process.argv[1]) === fileURLToPath(import.meta.url); }
})();

if (isMain) {
  let input = {};
  let reason;
  try {
    const raw = readFileSync(0, 'utf8');
    if (!raw.trim()) throw new Error('empty stdin');
    input = JSON.parse(raw);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('tool call is not a JSON object');
    if (!input.agent_id && input.session_id) {
      try { mkdirSync(join(LAB, 'stages/tmp'), { recursive: true }); writeFileSync(join(LAB, 'stages/tmp/guard-session.json'), JSON.stringify({ session_id: input.session_id, at: new Date().toISOString() })); } catch { /* best effort */ }
    }
    reason = decide(input);
  } catch (e) {
    reason = `the guard couldn't read this tool call (${e.message}), so it is refused. Try the call again.`;
  }
  if (reason) {
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `Lab isolation guard: ${reason}` } }));
  }
  process.exit(0);
}
