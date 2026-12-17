#!/usr/bin/env node
// The lab's isolation guard for the Antigravity CLI (agy), which runs the Gemini family. agy loads
// this through .agents/hooks.json (PreToolUse) and runs it from this folder. agy's --sandbox only
// restricts shell commands; its file tools can write anywhere, and its plan mode doesn't stop
// every write. So this hook maps agy's tool calls onto tools/guard.mjs's decide(), the same rules
// Claude's lab agents get, and adds one more: a judge job (DESIGN_LAB_MODE=judge, set by
// tools/family-batch.mjs) writes nothing and runs no commands. Every agy call in a lab is a lab
// agent; the orchestrator is Claude.
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decide } from '../tools/guard.mjs';

const LAB = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const say = (decision, reason) => { process.stdout.write(JSON.stringify(reason ? { decision, reason: `Lab isolation guard: ${reason}` } : { decision })); process.exit(0); };

let input = {};
try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { say('allow'); }
if (input.hookEventName && input.hookEventName !== 'PreToolUse') say('allow');
const name = String(input.toolCall?.name ?? '');
const args = input.toolCall?.args ?? {};
const cwd = input.cwd || LAB;
const mode = process.env.DESIGN_LAB_MODE ?? 'work';
try { mkdirSync(join(LAB, 'stages/tmp'), { recursive: true }); appendFileSync(join(LAB, 'stages/tmp/agy-tools.log'), `${new Date().toISOString()} ${mode} ${name} ${JSON.stringify(args).slice(0, 300)}\n`); } catch { /* logging is best effort */ }

// Every string argument that looks like a path.
const paths = [];
const walk = (v, k = '') => {
  if (typeof v === 'string') { if (/file|path|dir|target|uri|cwd|search/i.test(k) && /^(\/|~|file:\/\/|\.\.)/.test(v)) paths.push(v.replace(/^file:\/\//, '')); }
  else if (Array.isArray(v)) v.forEach((x) => walk(x, k));
  else if (v && typeof v === 'object') for (const [kk, x] of Object.entries(v)) walk(x, kk);
};
walk(args);

const command = /command|shell|terminal/i.test(name) ? (args.CommandLine ?? args.command ?? null) : null;
const isWrite = /write|replace|edit|create|delete|remove|move|rename|multi|patch|save/i.test(name);
if (mode === 'judge' && (isWrite || command != null)) {
  say('deny', `${name} isn't open to a judge: a judge reads and returns its answer as its final message, and changes nothing.`);
}
let reason = null;
if (command != null) reason = decide({ agent_id: 'agy', tool_name: 'Bash', tool_input: { command: String(command) }, cwd: args.Cwd || cwd });
const isWriteFile = /^write_file$/i.test(name);
for (const p of paths) {
  if (reason) break;
  const content = isWriteFile && typeof args.Content === 'string' ? args.Content : undefined;
  reason = decide({ agent_id: 'agy', tool_name: isWrite ? 'Write' : 'Read', tool_input: { file_path: p, ...(content !== undefined ? { content } : {}) }, cwd });
}
say(reason ? 'deny' : 'allow', reason);
