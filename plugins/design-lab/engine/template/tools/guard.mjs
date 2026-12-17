#!/usr/bin/env node
// The lab's isolation guard: a Claude Code PreToolUse hook (registered in .claude/settings.json).
// Agents in a lab must design from the brief, so they may not see the product, other agents' work
// in a shared browser, or leave files outside the lab. AGENTS.md asks for this; the guard enforces
// it, for every subagent and workflow agent (a call with an `agent_id`). The orchestrator, the main
// session, is not limited: it copies the design system and runs the taste library on purpose.
//
// For a lab agent it refuses:
//   - shared-browser and desktop tools (the browser pane, Chrome, Playwright MCP, computer use);
//   - Read, Glob, Grep and the like on a path outside the lab;
//   - Write, Edit and NotebookEdit outside the lab, or on a file only the orchestrator may change;
//   - Bash commands that name a path outside the lab in the home folder or a temp folder;
//   - Bash commands that call the macOS Keychain (security find-generic-password and the like) or
//     run an orchestrator-only decision script (tools/decide.mjs, screen-gate.mjs, triage.mjs,
//     taste.mjs screen), which call outside model APIs.
// Reads may also reach the paths in lab.json "guard.read_allow" and "design_system.source", and
// "guard.enabled": false turns the guard off (it's read on every call, so no restart is needed).
// The Bash check reads the command's words, so it is a backstop, not a sandbox.
//
// Test it by piping a hook input: echo '{"agent_id":"a1","tool_name":"Read","tool_input":{"file_path":"/etc/hosts"}}' | node tools/guard.mjs
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const LAB = realOr(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
// Files only the orchestrator changes (AGENTS.md "Where you write").
const PROTECTED = ['brief', 'taste.md', 'taste', 'lab.json', 'prompts', 'seats', 'rubrics', 'tools', 'workflows', 'lenses.json', 'AGENTS.md', 'CLAUDE.md', 'RUNBOOK.md', 'PROCESS.md', '.claude', '.engine.json', 'board'];
// macOS Keychain CLI reads (and other secret-touching subcommands). Lab agents never touch the
// Keychain: the orchestrator alone holds the decision-provider keys.
const KEYCHAIN = /(^|[\s;|&(`$'"\/])security\s+(find-generic-password|find-internet-password|find-certificate|find-identity|find-key|dump-keychain|export|unlock-keychain|add-generic-password|add-internet-password|delete-generic-password|delete-internet-password|set-keychain-settings|default-keychain|list-keychains)\b/;
// Orchestrator-only scripts that call outside decision APIs. Matched when run (by node, bun or
// deno, or directly as ./tools/x.mjs), so reading the file with cat or grep still works.
const RUN = String.raw`(?:\b(?:node|bun|deno)\b[^;|&\n]*?|(?:^|[;|&\n(\x60]\s*)(?:\.\/)?)[\w./-]*?`;
const DECISION_SCRIPTS = [
  [new RegExp(`${RUN}\\bdecide\\.mjs\\b`), 'tools/decide.mjs'],
  [new RegExp(`${RUN}\\bscreen-gate\\.mjs\\b`), 'tools/screen-gate.mjs'],
  [new RegExp(`${RUN}\\btriage\\.mjs\\b`), 'tools/triage.mjs'],
  [new RegExp(`${RUN}\\btaste\\.mjs\\b[^;|&\\n]*\\bscreen\\b`), 'tools/taste.mjs screen'],
];
const SHARED_BROWSER = /^mcp__(Claude_Browser|claude-in-chrome|computer-use|playwright|remote-devices)__|^mcp__plugin_[^_]*chrome-devtools|^mcp__.*(browser|chrome|puppeteer|computer)/i;
const READS = { Read: 'file_path', Glob: 'path', Grep: 'path', LS: 'path', NotebookRead: 'notebook_path' };
const WRITES = { Write: 'file_path', Edit: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' };

function realOr(p) {
  // Resolve symlinks (macOS /tmp is /private/tmp) on the longest part of the path that exists.
  let cur = p;
  const rest = [];
  while (!existsSync(cur) && dirname(cur) !== cur) { rest.unshift(cur.slice(dirname(cur).length + 1)); cur = dirname(cur); }
  try { return join(realpathSync(cur), ...rest); } catch { return p; }
}
const inside = (p, root) => { const r = relative(root, p); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };

function labConfig() {
  try { return JSON.parse(readFileSync(join(LAB, 'lab.json'), 'utf8')); } catch { return {}; }
}
function readAllow() {
  const cfg = labConfig();
  return [...(cfg.guard?.read_allow ?? []), cfg.design_system?.source].filter(Boolean).map((p) => realOr(resolve(LAB, p.replace(/^~(?=$|\/)/, homedir()))));
}

export function decide(input) {
  const { agent_id: agentId, tool_name: tool = '', tool_input: args = {}, cwd = LAB } = input ?? {};
  if (!agentId) return null; // the orchestrator
  if (labConfig().guard?.enabled === false) return null; // turned off for a step that needs it (RUNBOOK)
  const abs = (p) => realOr(resolve(cwd, String(p).replace(/^~(?=$|\/)/, homedir())));
  const where = (p) => relative(LAB, p) || '.';

  if (SHARED_BROWSER.test(tool)) {
    return `${tool} is a shared browser or desktop tool, and lab agents never use one: it can show other agents' work. Use the lab's own tools (node tools/capture.mjs, node tools/walker.mjs), which run a private headless browser.`;
  }
  if (READS[tool]) {
    // A Glob pattern can carry its own absolute root; check the part before the first wildcard.
    const pattern = tool === 'Glob' && typeof args.pattern === 'string' && /^(\/|~)/.test(args.pattern) ? args.pattern.split(/[*?[{]/)[0] : null;
    const paths = [args[READS[tool]] ?? cwd, pattern].filter((x) => x != null).map(abs);
    const p = paths.find((x) => !inside(x, LAB) && !readAllow().some((a) => inside(x, a)));
    if (p) {
      return `${p} is outside the lab (${LAB}). Lab agents design from the brief and read only inside the lab; if this path is needed on purpose, the orchestrator adds it to lab.json "guard.read_allow".`;
    }
    return null;
  }
  if (WRITES[tool]) {
    const p = abs(args[WRITES[tool]] ?? '');
    if (!inside(p, LAB)) return `${p} is outside the lab (${LAB}). Write only inside the folder your prompt names, scratch files included.`;
    const hit = PROTECTED.find((f) => inside(p, join(LAB, f)));
    if (hit) return `${where(p)} belongs to the orchestrator (${hit}); lab agents never change it. Write only inside the folder your prompt names.`;
    if (tool === 'Write' && /\.json$/i.test(p) && typeof args.content === 'string') {
      try { JSON.parse(args.content); }
      catch (e) { return `Invalid JSON for ${where(p)} (${e.message}). Fix the JSON syntax (for example, escape inner double quotes) and write it again.`; }
    }
    return null;
  }
  if (tool === 'Bash') {
    const cmd = String(args.command ?? '');
    if (KEYCHAIN.test(cmd)) {
      return 'This command calls the macOS Keychain (security …). Lab agents never read or change the Keychain; only the orchestrator holds provider keys.';
    }
    const script = DECISION_SCRIPTS.find(([re]) => re.test(cmd));
    if (script) {
      return `This command runs ${script[1]}, an orchestrator-only decision script that calls outside model APIs. Lab agents never run it; do the work your prompt names and return your output.`;
    }
    const home = realOr(homedir());
    const temps = [tmpdir(), '/tmp', '/private/tmp', '/var/folders', '/private/var/folders', input.scratchpad_dir].filter(Boolean).map(realOr);
    // Words that are paths: absolute, home-relative, or climbing out with `..`. Splitting on `=`
    // catches --out=/path; file:// URLs count, other URLs don't.
    const words = cmd.split(/[\s'"`;|&()<>=,]+/).map((w) => w.replace(/^file:\/\//, '')).filter((w) => w && !/^[a-z][\w+.-]*:\/\//i.test(w));
    for (const w of words) {
      if (!/^(\/|~|\$HOME|\$\{HOME\})/.test(w) && !/(^|\/)\.\.(\/|$)/.test(w)) continue;
      const p = abs(w.replace(/^\$\{?HOME\}?/, homedir()));
      if (inside(p, LAB) || readAllow().some((a) => inside(p, a))) continue;
      if (inside(p, home) || temps.some((t) => inside(p, t))) {
        return `This command names ${w}, outside the lab (${LAB}). Lab agents keep every file, scratch included, inside the folder their prompt names, and read nothing outside the lab.`;
      }
    }
    return null;
  }
  return null;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let input = {};
  try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { process.exit(0); }
  const reason = decide(input);
  if (reason) {
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `Lab isolation guard: ${reason}` } }));
  }
  process.exit(0);
}
