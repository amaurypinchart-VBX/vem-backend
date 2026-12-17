// Lot 7 (17.12.2026) — scénarios comparés à un état initial figé. Appliquer un levier modifie l'étude : sans état figé,
// chaque comparaison se fait contre l'état du moment et le gain des leviers déjà appliqués disparaît. « Figer l'état
// initial » garde une copie des réglages et des chiffres clés ; chaque scénario (l'étude courante, un plan) est ensuite
// comparé à cette copie, jamais à l'état précédent. Pur.
import type { StudyResult, ThermalStudySettings } from './study';

export interface BaselineFigures {
  H?: number;
  Umean?: number;
  eta?: number;
  verdict: StudyResult['verdict'];
  /** endroits sous le minimum de facteur de température */
  risky: number;
  Hbridges?: number;
}

export interface FrozenBaseline {
  at: string;
  by?: string;
  label?: string;
  /** réglages au moment du gel (sans l'état figé lui-même) */
  settings: Omit<ThermalStudySettings, 'baseline'>;
  figures: BaselineFigures;
}

export function figuresOf(r: Pick<StudyResult, 'H' | 'Umean' | 'eta' | 'verdict' | 'locations' | 'bridges'>): BaselineFigures {
  const Hb = r.bridges.reduce((a, b) => a + (b.H ?? NaN), 0);
  return {
    ...(r.H !== undefined ? { H: r.H } : {}),
    ...(r.Umean !== undefined ? { Umean: r.Umean } : {}),
    ...(r.eta !== undefined ? { eta: r.eta } : {}),
    verdict: r.verdict,
    risky: r.locations.filter((l) => l.mould && !l.mould.ok).length,
    ...(Number.isFinite(Hb) ? { Hbridges: Hb } : {}),
  };
}

/** Fige l'état courant (réglages + chiffres) comme état initial des scénarios. */
export function freezeBaseline(s: ThermalStudySettings, r: Parameters<typeof figuresOf>[0], at: string, by?: string, label?: string): ThermalStudySettings {
  const { baseline: _old, ...rest } = s;
  void _old;
  return { ...s, baseline: { at, ...(by ? { by } : {}), ...(label ? { label } : {}), settings: JSON.parse(JSON.stringify(rest)), figures: figuresOf(r) } };
}

/** Retire l'état figé. */
export function clearBaseline(s: ThermalStudySettings): ThermalStudySettings {
  const { baseline: _b, ...rest } = s;
  void _b;
  return rest;
}

export interface ScenarioRow {
  key: 'H' | 'Umean' | 'Hbridges' | 'risky';
  before?: number;
  after?: number;
  /** after − before */
  delta?: number;
  /** delta / before */
  rel?: number;
}

/** Scénario (étude courante, plan) comparé à l'état figé. */
export function compareToBaseline(base: FrozenBaseline, after: BaselineFigures): ScenarioRow[] {
  const row = (key: ScenarioRow['key'], b?: number, a?: number): ScenarioRow => {
    const ok = b !== undefined && a !== undefined && Number.isFinite(b) && Number.isFinite(a);
    return { key, ...(b !== undefined ? { before: b } : {}), ...(a !== undefined ? { after: a } : {}), ...(ok ? { delta: (a as number) - (b as number), ...(b !== 0 ? { rel: ((a as number) - (b as number)) / (b as number) } : {}) } : {}) };
  };
  return [row('H', base.figures.H, after.H), row('Umean', base.figures.Umean, after.Umean), row('Hbridges', base.figures.Hbridges, after.Hbridges), row('risky', base.figures.risky, after.risky)];
}

/** Les réglages ont-ils changé depuis le gel (hors état figé) ? */
export function changedSinceBaseline(s: ThermalStudySettings): boolean {
  if (!s.baseline) return false;
  const { baseline: _b, ...rest } = s;
  void _b;
  return JSON.stringify(rest) !== JSON.stringify(s.baseline.settings);
}
