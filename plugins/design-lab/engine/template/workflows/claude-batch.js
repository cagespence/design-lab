export const meta = {
  name: 'design-lab-claude-batch',
  description: 'Run up to 10 Claude agents from a design lab, each following one lab prompt file',
  whenToUse: 'Every Claude-side step of a design lab loop. Args come from the run files tools/jobs.mjs writes.',
  phases: [{ title: 'Run', detail: 'one agent per task, in parallel' }],
}

// args: { lab: "/abs/path/to/lab", count: N, run: "short name", tasks: [{ label, prompt_file, values: {..}, effort?, model?, schema? }] }
// schema "json" asks the agent for a bare JSON object; anything else returns text.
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
  if (t.effort) opts.effort = t.effort
  if (t.model) opts.model = t.model
  if (t.schema === 'json') opts.schema = JSON_SCHEMA
  return agent(prompt, opts).then((r) => ({ label: t.label, ok: r != null, result: r && r.result ? r.result : r }))
}))

const ok = results.filter((r) => r && r.ok).length
log(`${ok} of ${args.tasks.length} finished`)
return results.map((r, i) => r ?? { label: args.tasks[i].label, ok: false, result: null })
