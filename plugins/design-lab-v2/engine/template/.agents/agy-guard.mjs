#!/usr/bin/env node
// The lab's isolation guard for the Antigravity CLI (agy), which runs the Gemini family.
// Maps agy's PreToolUse calls onto tools/guard.mjs's decide(), plus enforces read-only reviewer mode
// when DESIGN_LAB_MODE=judge (or reviewer). Fails closed on unparseable input.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decide } from '../tools/guard.mjs';

const LAB = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const expandHome = (p) => String(p).replace(/^~(?=$|\/)/, homedir());
const say = (decision, reason) => { process.stdout.write(JSON.stringify(reason ? { decision, reason: `Lab isolation guard: ${reason}` } : { decision })); process.exit(0); };

let input = {};
try {
  const raw = readFileSync(0, 'utf8');
  if (!raw.trim()) throw new Error('empty stdin');
  input = JSON.parse(raw);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('tool call is not a JSON object');
} catch (e) {
  say('deny', `the guard couldn't read this tool call (${e.message}), so it is refused.`);
}
if (input.hookEventName && input.hookEventName !== 'PreToolUse') say('allow');
const name = String(input.toolCall?.name ?? '');
const args = input.toolCall?.args && typeof input.toolCall.args === 'object' ? input.toolCall.args : {};
const CWD_KEY = /^(?:cwd|working_?dir(?:ectory)?|work_?dir)$/i;
const baseCwd = input.cwd ? resolve(LAB, expandHome(input.cwd)) : LAB;
const cwdEntries = Object.entries(args).filter(([k, v]) => CWD_KEY.test(k) && typeof v === 'string' && v.trim());
const rawCwd = cwdEntries.length ? cwdEntries[0][1].trim() : null;
const effCwd = rawCwd ? resolve(baseCwd, expandHome(rawCwd)) : baseCwd;
const mode = process.env.DESIGN_LAB_MODE ?? 'work';
if (process.env.DESIGN_LAB_DEBUG === '1' || (existsSync(join(LAB, 'lab.json')) && !LAB.endsWith('/engine/template') && !LAB.endsWith('\\engine\\template'))) {
  try { mkdirSync(join(LAB, 'stages/tmp'), { recursive: true }); appendFileSync(join(LAB, 'stages/tmp/agy-tools.log'), `${new Date().toISOString()} ${mode} ${name} ${JSON.stringify(args).slice(0, 300)}\n`); } catch { /* best effort */ }
}

// Check actual tool name first so SHARED_BROWSER (and native Claude tool names) are enforced immediately.
let reason = decide({ agent_id: 'agy', tool_name: name, tool_input: args, cwd: effCwd });
if (reason) say('deny', reason);

// Block web/URL/fetch/browse tools outright in both judge and work modes (matching Claude local-only isolation).
const WEB_TOOL = /(?:web|url|http|fetch|browse)/i;
if (WEB_TOOL.test(name)) {
  say('deny', `${name} accesses the web or remote URLs, and lab agents work locally inside the lab only.`);
}

// Verify effective working directory (and any cwd-like args) stay inside the lab / allowed read paths.
for (const dirToCheck of [effCwd, ...cwdEntries.slice(1).map(([, v]) => resolve(baseCwd, expandHome(v.trim())))]) {
  reason = decide({ agent_id: 'agy', tool_name: 'Read', tool_input: { file_path: dirToCheck }, cwd: baseCwd });
  if (reason) say('deny', reason);
}

const CMD_KEY = /^(?:command_?line|command|cmd|script)$/i;
const cmdEntries = Object.entries(args).filter(([k, v]) => CMD_KEY.test(k) && v != null);
const commands = cmdEntries
  .map(([, v]) => (typeof v === 'string' ? v : Array.isArray(v) ? v.map(String).join(' ') : null))
  .filter((v) => v != null && v.trim() !== '');
const isCmdTool = /command|shell|terminal|bash|exec/i.test(name);
const command = commands.length ? commands[0] : null;
const WRITE_VERB = /(?:write|replace|edit|create|delete|remove|move|rename|patch|save|copy|append|mkdir|touch|unlink|apply_diff|put_file|modify)/i;
const READ_ONLY_TOOL = /^(?:read|view|list|ls|glob|grep|find|search|inspect|stat|get_file|cat|head|tail|dir|tree|notebook_?read)(?:_|$)/i;
const isReadOnly = READ_ONLY_TOOL.test(name) && !WRITE_VERB.test(name) && !isCmdTool && command == null;

if (['judge', 'reviewer'].includes(mode) && !isReadOnly) {
  say('deny', `${name || '(unknown tool)'} isn't open to a read-only reviewer: read the files and return your answer as your final message without modifying files or running commands.`);
}

if (isCmdTool && !commands.length) {
  say('deny', `${name} is a command tool, but no command string was found in its arguments, so it is refused.`);
}

// In work mode, any non-command tool not explicitly in the read-only allowlist is write-checked.
const isWrite = !isCmdTool && command == null && !isReadOnly;

const CONTENT_KEY = /^(?:(?:target|replacement|code|new|old)_?)?(?:content|string|text|body)$/i;
const PATTERN_KEY = /^(?:search_?pattern|pattern|glob_?pattern|include_?pattern|exclude_?pattern)$/i;
const NON_PATH_KEY = /^(?:search_?query|query|regex|regexp)$/i;
const PATH_KEY = /(?:file|path|dir|target|uri|search_?(?:path|dir|root|directory)|^(?:src|source|dest|destination|from|to)$)/i;
const IS_GLOB_TOOL = /^(?:glob|find_by_name)$/i.test(name);
const TRAVERSAL = /(^|\/)\.\.(\/|$)/;
const stripFileScheme = (s) => {
  if (!/^file:\/\//i.test(s)) return s;
  const base = s.split(/[?#]/)[0].replace(/^file:\/\/localhost(?=\/|$)/i, 'file://');
  try { return fileURLToPath(new URL(base)); }
  catch {
    const p = base.replace(/^file:\/\/[^/]*/i, '') || base.replace(/^file:\/\//i, '');
    try { return decodeURIComponent(p); } catch { return p; }
  }
};

const paths = [];
const walk = (v, k = '', topLevel = false) => {
  if (CMD_KEY.test(k)) return;
  if (topLevel && CWD_KEY.test(k)) return;
  if (typeof v === 'string') {
    const trimmed = v.trim();
    if (!trimmed) return;
    if (CONTENT_KEY.test(k) || NON_PATH_KEY.test(k)) return;
    if (PATTERN_KEY.test(k)) {
      if (IS_GLOB_TOOL && (/^(\/|~)/.test(trimmed) || TRAVERSAL.test(trimmed))) {
        const cleaned = trimmed.replace(/[*?]+|\[[^\]]*\]|\{[^}]*\}/g, 'x');
        paths.push(stripFileScheme(cleaned));
      }
      return;
    }
    if (PATH_KEY.test(k)) {
      if (!/^[a-z][\w+.-]*:\/\//i.test(trimmed) || /^file:\/\//i.test(trimmed)) {
        paths.push(stripFileScheme(trimmed));
      } else if (TRAVERSAL.test(trimmed)) {
        paths.push(trimmed);
      }
    } else if (TRAVERSAL.test(trimmed)) {
      paths.push(stripFileScheme(trimmed));
    }
  } else if (Array.isArray(v)) {
    v.forEach((x) => walk(x, k, false));
  } else if (v && typeof v === 'object') {
    for (const [kk, x] of Object.entries(v)) walk(x, kk, v === args);
  }
};
walk(args, '', false);

for (const c of commands) {
  if (reason) break;
  reason = decide({ agent_id: 'agy', tool_name: 'Bash', tool_input: { command: c }, cwd: effCwd });
}
const rawContent = args.Content ?? args.content ?? args.CodeContent ?? args.text ?? null;
const isWholeWrite = isWrite && !/replace|edit|patch|multi|append|diff|modify|delete|remove|unlink|mkdir|copy|move|rename/i.test(name);
const content = isWholeWrite && typeof rawContent === 'string' ? rawContent : undefined;
for (const p of paths) {
  if (reason) break;
  reason = decide({ agent_id: 'agy', tool_name: isWrite ? 'Write' : 'Read', tool_input: { file_path: p, ...(content !== undefined ? { content } : {}) }, cwd: effCwd });
}
say(reason ? 'deny' : 'allow', reason);
