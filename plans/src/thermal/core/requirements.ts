// Exigences (T17) : jeux de valeurs limites d'un pays, d'un canton, d'un client ou d'un projet — U max par paroi,
// U moyen de l'enveloppe, ψ max, fRsi min — chacun avec sa source. Aucune valeur réglementaire n'est tapée de mémoire
// dans le code : le seul jeu de départ est l'objectif donné par A. Pinchart (Berne, 30.11.2026), repris de
// `defaultSettings()` ; les autres sont saisis par les utilisateurs avec leur texte de référence. Pur.
import type { Source, Status } from './types';
import type { Verdict } from './records';
import { num, thermalVerdict, worstVerdict } from './records';
import { DEFAULT_TARGET } from './target';

export type RequirementElement = 'wall' | 'roof' | 'floor' | 'window' | 'door';

export interface RequirementSet {
  id: string;
  name: string;
  /** code pays (CH, BE, FR, DE…) ou canton / région, pour filtrer */
  country?: string;
  source: Source;
  /** known = vérifiée sur le texte ; suggested = à vérifier (plafonne à « limite ») ; missing = texte inconnu (incomplet) */
  status: Status;
  /** U max par paroi (W/m²K) */
  umax?: Partial<Record<RequirementElement, number>>;
  /** U moyen de l'enveloppe, ponts thermiques compris (W/m²K) */
  umean?: number;
  /** ψ max d'une jonction (W/mK) */
  psiMax?: number;
  /** facteur de température minimal (moisissure) */
  fRsiMin?: number;
  note?: string;
}

export interface RequirementValues {
  U: Partial<Record<RequirementElement, number | undefined>>;
  Umean?: number;
  worstPsi?: number;
  worstFRsi?: number;
}

export interface RequirementRow {
  key: string;
  label: string;
  /** valeur calculée (absente = pas calculée) */
  value?: number;
  limit: number;
  /** η = valeur / limite (fRsi : limite / valeur) */
  eta?: number;
  ok: boolean;
  verdict: Verdict;
  unit: string;
}

export interface RequirementCheck {
  set: { id: string; name: string };
  rows: RequirementRow[];
  verdict: Verdict;
  /** texte de l'exigence à vérifier / inconnu */
  quality: 'ok' | 'suggested' | 'incomplete';
}

export const REQUIREMENT_LABEL: Record<RequirementElement, string> = { wall: 'Murs', roof: 'Toiture', floor: 'Plancher', window: 'Fenêtres', door: 'Portes' };

/**
 * Contrôle d'un jeu d'exigences : une ligne par valeur limite donnée ; une valeur non calculée rend la ligne (et le
 * verdict) « incomplet » ; une exigence « à vérifier » plafonne le verdict à « limite ».
 */
export function checkRequirements(set: RequirementSet, v: RequirementValues): RequirementCheck {
  const quality: RequirementCheck['quality'] = set.status === 'missing' ? 'incomplete' : set.status === 'suggested' ? 'suggested' : 'ok';
  const rows: RequirementRow[] = [];
  const row = (key: string, label: string, value: number | undefined, limit: number, unit: string, lowerIsBetter = true) => {
    const has = value !== undefined && Number.isFinite(value);
    const eta = has ? (lowerIsBetter ? (value as number) / limit : value === 0 ? Infinity : limit / (value as number)) : undefined;
    const verdict = thermalVerdict(eta, has ? quality : 'incomplete');
    rows.push({ key, label, value: has ? value : undefined, limit, eta, ok: verdict === 'ok' || verdict === 'limit', verdict, unit });
  };
  for (const e of Object.keys(REQUIREMENT_LABEL) as RequirementElement[]) {
    const lim = set.umax?.[e];
    if (lim !== undefined && lim > 0) row(`umax.${e}`, `${REQUIREMENT_LABEL[e]} : U ≤ ${num(lim, 2)} W/m²K`, v.U[e], lim, 'W/m²K');
  }
  if (set.umean !== undefined && set.umean > 0) row('umean', `U moyen de l’enveloppe ≤ ${num(set.umean, 2)} W/m²K`, v.Umean, set.umean, 'W/m²K');
  if (set.psiMax !== undefined && set.psiMax > 0) row('psiMax', `ψ de chaque jonction ≤ ${num(set.psiMax, 2)} W/mK`, v.worstPsi, set.psiMax, 'W/mK');
  if (set.fRsiMin !== undefined && set.fRsiMin > 0) row('fRsiMin', `fRsi de chaque endroit ≥ ${num(set.fRsiMin, 2)}`, v.worstFRsi, set.fRsiMin, '', false);
  const verdict: Verdict = rows.length ? worstVerdict(rows.map((r) => r.verdict)) : 'incomplete';
  return { set: { id: set.id, name: set.name }, rows, verdict, quality };
}

/** Le seul jeu de départ : l'objectif de l'étude par défaut (`DEFAULT_TARGET`, celui de `defaultSettings()`, jamais recopié). */
export function seedRequirements(): RequirementSet[] {
  const t = DEFAULT_TARGET;
  return [
    {
      id: 'REQ-OBJECTIF-ENVELOPPE',
      name: `Objectif du projet (Berne) : U moyen de l’enveloppe ≤ ${num(t.value, 2)} W/m²K`,
      country: 'CH',
      source: { kind: 'user', ref: t.source ?? 'A. Pinchart 30.11.2026', date: '2026-11-30', by: 'A. Pinchart' },
      status: 'known',
      umean: t.value,
      note: 'Objectif donné par le client du projet ; le texte réglementaire bernois (MuKEn / SIA 380/1) reste à saisir avec sa source.',
    },
  ];
}

/**
 * Exigence du contrat de Berne (Gymnasium Neufeld, vestiaires provisoires) : cahier des charges LV K02001 de l'AGG,
 * annexe du contrat, p. 5 — texte lu dans le document (dossier G+P du permis, A. Pinchart 16.12.2026). Le texte dit
 * « min. U-Wert » : lu comme un U maximal. Ce que couvre « in allen Bereichen » (portes, fenêtres ? ponts compris ?)
 * n'est pas écrit : lecture retenue = U de chaque paroi opaque, ossature répétitive comprise (U de période 2D), ponts
 * thermiques à part ; statut « à vérifier » (verdict « limite » au mieux) tant que l'AGG ne l'a pas confirmé (question
 * Q1 de `docs/thermique/ANALYSE_Energienachweis_GP_Neufeld.md`).
 */
export const BERNE_LV_REQUIREMENT: RequirementSet = {
  id: 'REQ-BERNE-LV-K02001',
  name: 'Berne (Gymnasium Neufeld) — contrat LV K02001 : U ≤ 0,20 W/m²K murs, toiture, plancher',
  country: 'CH-BE',
  source: {
    kind: 'spec',
    ref: 'LV K02001 (cahier des charges de l’AGG, annexe du contrat), p. 5',
    quote: 'Für die gesamte Gebäudehülle gilt in allen Bereichen ein min. U-Wert von 0.2 W/m2K (Abweichung zum Energiegesetz nur für temporäre Bauten)',
    page: '5',
    date: '2026-12-16',
    note: 'lu dans le dossier du permis transmis par A. Pinchart',
  },
  status: 'suggested',
  umax: { wall: 0.2, roof: 0.2, floor: 0.2 },
  note: 'Lecture retenue, à confirmer par l’AGG (Q1) : U maximal de chaque paroi opaque, ossature répétitive comprise (U de période 2D), ponts thermiques comptés à part ; portes et fenêtres hors de cette exigence (le dossier du permis les prend à U 1,0 et Uw 1,48–2,15).',
};

export const SEED_REQUIREMENTS: RequirementSet[] = [...seedRequirements(), BERNE_LV_REQUIREMENT];

/** Partie du bilan contrôlée par une ligne d'exigence (« parois », « ponts », « portes et vitrages », « ensemble »). */
export type BilanPartKey = 'opaque' | 'bridges' | 'openings' | 'envelope';
export function partOfRequirementRow(key: string): BilanPartKey {
  if (key === 'umax.wall' || key === 'umax.roof' || key === 'umax.floor') return 'opaque';
  if (key === 'umax.window' || key === 'umax.door') return 'openings';
  if (key === 'psiMax' || key === 'fRsiMin') return 'bridges';
  return 'envelope';
}

/** Nettoyage tolérant d'un jeu saisi (bibliothèque `requirement`, réglages d'une étude). */
export function cleanRequirementSet(x: unknown): RequirementSet | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id || typeof o.name !== 'string') return null;
  const src = o.source as Source | undefined;
  if (!src || typeof src.ref !== 'string') return null;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);
  const umax: RequirementSet['umax'] = {};
  const um = (o.umax ?? {}) as Record<string, unknown>;
  for (const e of Object.keys(REQUIREMENT_LABEL) as RequirementElement[]) {
    const v = n(um[e]);
    if (v !== undefined) umax[e] = v;
  }
  const status: Status = o.status === 'known' || o.status === 'missing' ? o.status : 'suggested';
  return {
    id: o.id,
    name: o.name,
    ...(typeof o.country === 'string' && o.country ? { country: o.country } : {}),
    source: src,
    status,
    ...(Object.keys(umax).length ? { umax } : {}),
    ...(n(o.umean) !== undefined ? { umean: n(o.umean) } : {}),
    ...(n(o.psiMax) !== undefined ? { psiMax: n(o.psiMax) } : {}),
    ...(n(o.fRsiMin) !== undefined ? { fRsiMin: n(o.fRsiMin) } : {}),
    ...(typeof o.note === 'string' && o.note ? { note: o.note } : {}),
  };
}
