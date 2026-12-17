// Les quatre statuts en tête du bilan (lot 1, 16.12.2026) : la cible (objectif interne ou exigence du contrat de
// cette affaire), la qualité des entrées, l'humidité, la procédure réglementaire — séparés, jamais fondus en un seul
// « atteint ». La conclusion globale n'est favorable que si la cible est atteinte, les entrées vérifiées et aucun
// endroit sous le minimum de facteur de température : un η de 0,90 avec sept endroits à risque reste défavorable.
// Écran, PDF et Excel lisent la même chose (`studyStatuses`). Pur ; sert aussi au bâtiment saisi.
import type { Verdict } from './records';
import type { ProjectRef } from './audit';
import type { Jurisdiction, JurisdictionStatus } from './jurisdiction';
import { jurisdictionStatus } from './jurisdiction';

export type StatusLevel = 'favourable' | 'reserved' | 'unfavourable' | 'undetermined' | 'not-checked';

export interface StatusInput {
  verdict: Verdict;
  verdictBasis?: 'requirement' | 'target';
  targetVerdict?: Verdict;
  eta?: number;
  quality: 'ok' | 'suggested' | 'incomplete';
  missing: string[];
  toVerify: string[];
  /** lignes « à vérifier » dont dépend le bilan énergétique (absent = toutes celles qui ne touchent pas l'humidité) */
  energyToVerify?: string[];
  moistureToVerify?: string[];
  /** lot 6 : données manquantes qui ne touchent que l'humidité (eau par douche…) : l'humidité est indéterminée,
   *  le bilan énergétique ne l'est pas */
  moistureMissing?: string[];
  outOfScope?: string[];
  notVerified?: string[];
  locations?: Array<{ mould?: { ok: boolean } }>;
  fields?: Array<{ mould?: { ok: boolean } }>;
  /** lot 8 : juridiction choisie (n'influence aucun autre statut : la procédure reste « non vérifiée ») */
  jurisdiction?: Jurisdiction;
  project?: ProjectRef;
}

export interface StudyStatuses {
  target: { level: StatusLevel; verdict: Verdict; basis: 'requirement' | 'target'; eta?: number; exceeded: boolean };
  inputs: { level: StatusLevel; missing: number; toVerify: number; outOfScope: number; notVerified: number };
  moisture: { level: StatusLevel; risky: number; checked: number; toVerify: number; missing: number };
  regulatory: { level: StatusLevel; jurisdiction: JurisdictionStatus; annualValue?: { value: number; unit: string; label: string; source: string } };
  global: { level: Exclude<StatusLevel, 'not-checked'>; because: Array<'target' | 'inputs' | 'moisture'> };
}

const LEVEL_OF: Record<Verdict, StatusLevel> = { ok: 'favourable', limit: 'reserved', fail: 'unfavourable', incomplete: 'undetermined' };

export function studyStatuses(r: StatusInput): StudyStatuses {
  const basis = r.verdictBasis ?? 'target';
  const tv = basis === 'requirement' ? r.verdict : (r.targetVerdict ?? r.verdict);
  const target = { level: LEVEL_OF[tv], verdict: tv, basis, ...(r.eta !== undefined ? { eta: r.eta } : {}), exceeded: tv === 'fail' };
  const moistureList = r.moistureToVerify ?? [];
  const energy = r.energyToVerify ?? r.toVerify.filter((t) => !moistureList.includes(t));
  const inputs = {
    level: (r.missing.length || r.quality === 'incomplete' ? 'undetermined' : energy.length ? 'reserved' : 'favourable') as StatusLevel,
    missing: r.missing.length,
    toVerify: energy.length,
    outOfScope: r.outOfScope?.length ?? 0,
    notVerified: r.notVerified?.length ?? 0,
  };
  const checked = [...(r.locations ?? []), ...(r.fields ?? [])].filter((x) => x.mould);
  const risky = checked.filter((x) => !x.mould?.ok).length;
  const mMissing = r.moistureMissing?.length ?? 0;
  const moisture = {
    level: (risky ? 'unfavourable' : mMissing || !checked.length ? 'undetermined' : moistureList.length ? 'reserved' : 'favourable') as StatusLevel,
    risky,
    checked: checked.length,
    toVerify: moistureList.length,
    missing: mMissing,
  };
  const because: StudyStatuses['global']['because'] = [];
  let level: StudyStatuses['global']['level'];
  if (target.level === 'undetermined' || inputs.level === 'undetermined' || (mMissing > 0 && !risky)) {
    level = 'undetermined';
    if (target.level === 'undetermined') because.push('target');
    if (inputs.level === 'undetermined') because.push('inputs');
    if (mMissing > 0 && !risky) because.push('moisture');
  } else if (target.level === 'unfavourable' || moisture.level === 'unfavourable') {
    level = 'unfavourable';
    if (target.level === 'unfavourable') because.push('target');
    if (moisture.level === 'unfavourable') because.push('moisture');
  } else if (target.level === 'reserved' || inputs.level === 'reserved' || moisture.level !== 'favourable') {
    level = 'reserved';
    if (target.level === 'reserved') because.push('target');
    if (inputs.level === 'reserved') because.push('inputs');
    if (moisture.level !== 'favourable') because.push('moisture');
  } else level = 'favourable';
  const js = jurisdictionStatus(r.jurisdiction, r.project);
  const a = r.jurisdiction?.annual;
  const regulatory: StudyStatuses['regulatory'] = {
    level: 'not-checked',
    jurisdiction: js,
    ...(js.annual === 'external' && a ? { annualValue: { value: a.value, unit: a.unit, label: a.label, source: `${a.file}, ${a.where}` } } : {}),
  };
  return { target, inputs, moisture, regulatory, global: { level, because } };
}

/** Repère visuel d'un niveau (écran, Excel). */
export const STATUS_ICON: Record<StatusLevel, string> = { favourable: '✅', reserved: '⚠️', unfavourable: '❌', undetermined: '⛔', 'not-checked': '◻' };
