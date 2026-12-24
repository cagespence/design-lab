export const meta = {
  name: 'design-lab-v2-claude-batch',
  description: 'Run up to 10 Claude agents from a v2 design lab, each following one lab prompt file',
  whenToUse: 'Every Claude-side step of a design-lab-v2 loop. Args come from the run files tools/jobs.mjs writes.',
  phases: [{ title: 'Run', detail: 'one agent per task, in parallel' }],
}

// args: { lab: "/abs/path/to/lab", count: N, run: "short name", agent_prefix: "design-lab-v2" | null,
//         tasks: [{ label, prompt_file, values: {..}, agent?, effort?, model?, schema? }] }
// agent (reviewer, walker or builder) runs the task as the plugin agent type `<agent_prefix>:<agent>`,
// whose frontmatter fixes its tools and model. schema "json" asks for a bare JSON object.
if (!args || !Array.isArray(args.tasks)) throw new Error('args.tasks is required; build it with tools/jobs.mjs')
if (args.tasks.length > 10) throw new Error(`a run holds at most 10 agents; got ${args.tasks.length}. Split it with tools/jobs.mjs.`)
if (args.count != null && args.count !== args.tasks.length) throw new Error(`the run file lists ${args.count} tasks but ${args.tasks.length} arrived. Pass the whole file as args.`)

const JSON_SCHEMA = { type: 'object', properties: { result: { type: 'object', description: 'The JSON object the lab prompt asks you to return.' } }, required: ['result'] }

phase('Run')
log(`${args.run ?? 'batch'}: ${args.tasks.length} agents`)
const results = await parallel(args.tasks.map((t) => () => {
  const values = Object.entries(t.values ?? {}).map(([k, v]) => `${k}=${v}`).join('\n')
  const prompt = [
    `You are one agent in a design lab at ${args.lab}.`,
    `Read ${args.lab}/AGENTS.md first and follow it. Then read ${args.lab}/prompts/${t.prompt_file} and follow it exactly.`,
    '',
    'Values for this task:',
    `LAB=${args.lab}`,
    values,
  ].join('\n')
  const opts = { label: t.label, phase: 'Run' }
  if (t.agent && args.agent_prefix) opts.agentType = `${args.agent_prefix}:${t.agent}`
  if (t.effort) opts.effort = t.effort
  if (t.model) opts.model = t.model
  if (t.schema === 'json') opts.schema = JSON_SCHEMA
  return agent(prompt, opts).then((r) => ({ label: t.label, ok: r != null, result: r && r.result ? r.result : r }))
}))

const ok = results.filter((r) => r && r.ok).length
log(`${ok} of ${args.tasks.length} finished`)
return results.map((r, i) => r ?? { label: args.tasks[i]?.label ?? `task-${i + 1}`, ok: false, result: null })
