// A neutral lab for looking at the board: two directions, two scenarios, variations and agents'
// notes, about an invented trip planner. Nothing in it comes from a real project, so its
// screenshots can go to an outside judge.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const ENGINE = join(REPO, 'plugins/design-lab-v2/engine');

const CSS = `*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;font:15px/1.5 system-ui;color:#1c1c1e;background:#fff}
header{display:flex;align-items:center;gap:24px;padding:14px 32px;border-bottom:1px solid #e4e4e7}header b{font-size:16px}nav{display:flex;gap:16px;color:#6b6b70}
main{display:grid;grid-template-columns:1fr 340px;gap:40px;padding:32px;max-width:1280px;margin:0 auto}h1{font-size:26px;margin:0 0 4px}p{margin:0 0 16px;color:#55555a}
button{font:inherit;padding:7px 14px;border:1px solid #c8c8cd;border-radius:8px;background:#fff;color:inherit;cursor:pointer}button.go{background:#0f766e;border-color:#0f766e;color:#fff}
.day{display:flex;gap:16px;padding:14px 0;border-bottom:1px solid #ececef}.day b{width:64px}.day span{color:#55555a}aside{border-left:1px solid #ececef;padding-left:28px;display:grid;gap:14px;align-content:start}
.cards{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}.cards div{padding:16px;background:#f5f5f6;border-radius:10px}.bar{height:10px;border-radius:5px;background:#0f766e;margin-top:6px}`;
const DAYS = [['Mon', 'Arrive, walk the harbour, early dinner'], ['Tue', 'Museum in the morning, ferry after lunch'], ['Wed', 'Hill walk, five hours with two stops'], ['Thu', 'Market, cooking class, free evening'], ['Fri', 'Train along the coast'], ['Sat', 'Home on the noon flight']];
const app = (name) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${name}</title><style>${CSS}</style><body><div id="app"></div><script>
const DAYS=${JSON.stringify(DAYS)};
const opt=(id,label,list)=>'<div data-var-slot="'+id+'" data-var-slot-label="'+label+'" data-var-scope="global">'+list.map((o,i)=>'<div data-var-opt="'+o[0]+'" data-var-label="'+o[1]+'"'+(i?' hidden':'')+'>'+o[2]+'</div>').join('')+'</div>';
function draw(){const at=(location.hash||'#s01-start').slice(1);const early=/start/.test(at);
const list=DAYS.map(d=>'<div class="day"><b>'+d[0]+'</b><span>'+d[1]+'</span></div>').join('');
const cards='<div class="cards">'+DAYS.map(d=>'<div><b>'+d[0]+'</b><br>'+d[1]+'</div>').join('')+'</div>';
const cost=(w)=>'<div>Budget<div class="bar" style="width:'+w+'%"></div></div>';
document.getElementById('app').innerHTML='<header><b>Wayfare</b><nav><span>Trips</span><span>Places</span></nav></header><main><section><h1>'+(early?'Where to next?':/shared/.test(at)?'Shared with four people':'Six days by the sea')+'</h1><p>'+(early?'Say how long you have and what you like.':'A first plan. Change any day.')+'</p>'
+(early?'<button class="go" id="plan">Plan a trip</button>':opt('days','How days show',[['list','List',list],['cards','Cards',cards],['short','First three',DAYS.slice(0,3).map(d=>'<div class="day"><b>'+d[0]+'</b><span>'+d[1]+'</span></div>').join('')]]))+'</section><aside><b>Trip</b><button id="share">Share trip</button><button id="swap">Swap a day</button>'
+opt('cost','Budget',[['bar','Bar',cost(62)],['words','In words','<p>About two thirds of the budget is planned.</p>']])+'</aside></main>';
const p=document.getElementById('plan');if(p)p.onclick=()=>{location.hash='#s01-draft'};document.getElementById('share').onclick=()=>{location.hash='#s01-shared'};}
window.gateScreen=()=>location.hash||'#s01-start';window.gateApplyScreen=(s)=>{if(s)location.hash=s;draw()};addEventListener('hashchange',draw);draw();
</script></body></html>`;
const STATES = [['s01-start', 's01', 'An empty planner asks where to next'], ['s01-draft', 's01', 'A first plan for six days'], ['s01-swap', 's01', 'One day swapped for another'], ['s01-shared', 's01', 'Shared with four people'], ['s02-start', 's02', 'Coming back a week later'], ['s02-draft', 's02', 'The plan with changes marked']];
const CRITICS = [
  { critic: 'first-time-user', points: [
    { where: 's01-draft', issue: 'The button "Share trip" looks as important as "Swap a day", so I hesitate over which to press.', suggestion: 'Make one of them the main step.', severity: 'high' },
    { where: 's01-draft', issue: 'The "Budget" bar has no amount beside it.', suggestion: 'Write the amount.' }] },
  { critic: 'power-user', points: [
    { where: 's01-draft', issue: 'Every day needs its own click to change.', suggestion: 'Let several days be moved at once.' },
    { where: 's01-start', issue: '"Plan a trip" asks for nothing first, so the first plan is a guess.', suggestion: 'Ask for the dates.' }] },
  { critic: 'simplifier', points: [{ where: 's01-draft', issue: 'The side column repeats what the heading says.', suggestion: 'Drop the word "Trip".' }] },
];

export async function makeLab(lab, browser) {
  execFileSync(process.execPath, [join(ENGINE, 'bin/lab.mjs'), 'init', lab, '--name', 'Trip planner', '--no-git']);
  const W = (p, s) => { mkdirSync(dirname(join(lab, p)), { recursive: true }); writeFileSync(join(lab, p), s); };
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const items = [];
  for (const [id, name] of [['f2-plan', 'Plan first'], ['f2-ask', 'Ask first']]) {
    const file = `stages/F2/${id}/app/index.html`;
    W(file, app(name));
    const frames = [];
    for (const [key, scenario, caption] of STATES) {
      const src = `stages/F2/${id}/captures/${key}.png`;
      await page.goto(`file://${join(lab, file)}#${key}`);
      await page.evaluate(() => window.gateApplyScreen());
      mkdirSync(dirname(join(lab, src)), { recursive: true });
      await page.screenshot({ path: join(lab, src) });
      frames.push({ id: `${id}-${key}-desktop`, src, scenario, step: frames.filter((f) => f.scenario === scenario).length + 1, caption, key: true });
    }
    items.push({
      kind: 'direction', id, name, one_liner: `${name}, then adjust`, recommended: id === 'f2-plan', prototype: file,
      prototype_starts: STATES.map(([key, scenario, caption]) => ({ hash: `#${key}`, caption, scenario })),
      slots: [{ id: 'days', label: 'How days show' }, { id: 'cost', label: 'Budget' }],
      images: frames.map((f) => ({ src: f.src, caption: f.caption })), frames, critics: CRITICS,
    });
  }
  await page.close();
  W('board/gates/gate-2/gate.json', JSON.stringify({
    gate_id: 'gate-2', lab_name: 'Trip planner', stage: 'F2', status: 'live', published_at: '2026-01-05T10:00:00Z', title: 'Prototypes', ask: 'Which way of starting a trip feels right?',
    scenarios: [{ id: 's01', person: 'Robin', title: 'Plan a first trip', goal: '“Plan six days away for me.” Robin has dates and a budget, but no idea where to go.' }, { id: 's02', person: 'Robin', title: 'Return to a plan', goal: '“Where was I?” Robin comes back a week later, and two prices have changed.' }], items,
  }));
  W('stages/gates/gate-2.feedback.json', JSON.stringify({ gate_id: 'gate-2', notes: [
    { id: 'n1', number: 1, text: 'I like that a plan is there straight away.', kind: 'note', about: { direction: 'f2-plan', scenario: 's01', screen: '#s01-draft' }, written_at: '2026-01-05T11:00:00Z' }] }));
}
