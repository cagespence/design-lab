// Plain words for the stage (D9, spec 1.5): the board never shows F0–F3.
const STAGES = {
  Calibration: { noun: 'calibration', items: 'pairs' },
  F0: { noun: 'sketches', items: 'sketches' },
  F1: { noun: 'storyboards', items: 'scenarios' },
  F2: { noun: 'prototypes', items: 'scenarios' },
  F3: { noun: 'hi-fi prototype', items: 'scenarios' },
  Combine: { noun: 'combine round', items: 'scenarios' },
};
export const stageWords = (stage) => STAGES[stage] ?? { noun: String(stage ?? 'gate').toLowerCase(), items: 'items' };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const tabTitle = (gate) => `${gate?.lab_name ?? 'Lab'} · ${cap(stageWords(gate?.stage).noun)}`;

export function when(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
