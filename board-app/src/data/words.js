// Plain words for the stage: the board never exposes internal engine codes unnecessarily.
const STAGES = {
  Calibration: { noun: 'calibration', items: 'pairs', singular: 'pair', plural: 'pairs' },
  Probes: { noun: 'framing probes', items: 'probes', singular: 'probe', plural: 'probes' },
  probes: { noun: 'framing probes', items: 'probes', singular: 'probe', plural: 'probes' },
  F0: { noun: 'concepts', items: 'concepts', singular: 'concept', plural: 'concepts' },
  sculpt: { noun: 'backbones', items: 'scenarios', singular: 'backbone', plural: 'backbones' },
  Sculpt: { noun: 'backbones', items: 'scenarios', singular: 'backbone', plural: 'backbones' },
  harden: { noun: 'hardened prototype', items: 'scenarios', singular: 'hardened prototype', plural: 'hardened prototypes' },
  Harden: { noun: 'hardened prototype', items: 'scenarios', singular: 'hardened prototype', plural: 'hardened prototypes' },
  visual: { noun: 'visual directions', items: 'directions', singular: 'visual direction', plural: 'visual directions' },
  Visual: { noun: 'visual directions', items: 'directions', singular: 'visual direction', plural: 'visual directions' },
  F1: { noun: 'storyboards', items: 'scenarios', singular: 'storyboard', plural: 'storyboards' },
  F2: { noun: 'prototypes', items: 'scenarios', singular: 'prototype', plural: 'prototypes' },
  F3: { noun: 'hi-fi takes', items: 'scenarios', singular: 'hi-fi take', plural: 'hi-fi takes' },
  Combine: { noun: 'combine round', items: 'scenarios', singular: 'combined prototype', plural: 'combined prototypes' },
};

export const stageOf = (gate) => (gate?.round === 'combine' ? 'Combine' : gate?.stage);
export const stageWords = (stage) => {
  const s = STAGES[stage];
  if (s) return s;
  const fallback = String(stage ?? 'gate').toLowerCase();
  return { noun: fallback, items: 'items', singular: 'direction', plural: 'directions' };
};
export const countLabel = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const tabTitle = (gate) => `${gate?.lab_name ?? 'Lab'} · ${cap(stageWords(stageOf(gate)).noun)}`;

export function when(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
