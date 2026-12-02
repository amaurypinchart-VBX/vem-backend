// Baies (T17) : U d'une fenêtre ou d'une porte à partir de ses composants — EN ISO 10077-1, formule simplifiée
//   Uw = (Ag·Ug + Af·Uf + lg·ψg) / (Ag + Af)
//   Ud = (Ag·Ug + Ap·Up + Af·Uf + lg·ψg + lp·ψp) / (Ag + Ap + Af)
// Géométrie : dormant + ouvrant comptés ensemble comme un cadre de largeur vue uniforme `frame` sur les 4 côtés,
// meneaux / traverses de la même largeur. Formule tapée sans relecture du texte de la norme ⇒ clause « à vérifier sur
// le texte ». Aucune valeur par défaut : une donnée absente (Ug, Uf, ψg, Up…) = `missing`, Uw non calculé. Pur.
import type { CalcRecord } from './records';
import { num } from './records';
import { DOOR_CLASSES } from './study';
import { GLAZING_CLASSES } from './levers';

export const NORM_10077 = 'EN ISO 10077-1:2017 § 5 (formule simplifiée — à vérifier sur le texte)';

/**
 * Classes de performance déjà proposées par l'étude (portes : `DOOR_CLASSES`, vitrages : `GLAZING_CLASSES`) — lues
 * à la demande (getters) : pas de copie des valeurs, et pas de problème si `study.ts` importe un jour ce module.
 */
export const OPENING_CLASSES = {
  get door(): readonly number[] {
    return DOOR_CLASSES;
  },
  get window(): readonly number[] {
    return GLAZING_CLASSES;
  },
};

export interface WindowInput {
  /** largeur et hauteur hors tout du dormant (mm) */
  w: number;
  h: number;
  /** largeur vue du cadre (dormant + ouvrant), uniforme sur les 4 côtés (mm) */
  frame: number;
  /** meneaux verticaux / traverses horizontales, même largeur vue que le cadre */
  mullions?: number;
  transoms?: number;
  /** W/m²K, W/m²K, W/mK (fiche du vitrage / du profilé / de l'intercalaire) */
  Ug?: number;
  Uf?: number;
  psiG?: number;
}

export interface OpeningResult {
  /** m² : vitrage, cadre, panneau opaque (portes), total */
  Ag: number;
  Af: number;
  Ap: number;
  A: number;
  /** m : périmètre visible du vitrage, du panneau */
  lg: number;
  lp: number;
  /** part du cadre (Af / A) */
  frameShare: number;
  /** W/m²K ; absent = donnée manquante (voir `missing`) */
  U?: number;
  missing: string[];
  warnings: string[];
  record?: CalcRecord;
}

const pos = (v: number | undefined): v is number => v !== undefined && Number.isFinite(v) && v >= 0;

/** Fenêtre / châssis vitré. */
export function windowU(inp: WindowInput): OpeningResult {
  const m = Math.max(0, Math.round(inp.mullions ?? 0));
  const t = Math.max(0, Math.round(inp.transoms ?? 0));
  const W = inp.w / 1000;
  const H = inp.h / 1000;
  const f = inp.frame / 1000;
  const warnings: string[] = [];
  const missing: string[] = [];
  // largeur / hauteur totales de verre (somme des carreaux)
  const gw = Math.max(0, W - (2 + m) * f);
  const gh = Math.max(0, H - (2 + t) * f);
  if (gw <= 0 || gh <= 0) warnings.push('cadre plus large que la baie : pas de vitrage');
  const A = W * H;
  const Ag = gw * gh;
  const Af = A - Ag;
  // chaque carreau a son périmètre : colonnes de carreaux (m + 1) sur la hauteur, rangées (t + 1) sur la largeur
  const lg = gw > 0 && gh > 0 ? 2 * ((t + 1) * gw + (m + 1) * gh) : 0;
  if (!pos(inp.Ug) && Ag > 0) missing.push('Ug du vitrage (fiche du vitrage)');
  if (!pos(inp.Uf) && Af > 0) missing.push('Uf du cadre (fiche du profilé)');
  if (!pos(inp.psiG) && lg > 0) missing.push('ψg de l’intercalaire (fiche ou tableau du fabricant)');
  if (!(A > 0)) missing.push('dimensions de la baie');
  const base: OpeningResult = { Ag, Af, Ap: 0, A, lg, lp: 0, frameShare: A > 0 ? Af / A : 0, missing, warnings };
  if (missing.length) return base;
  const Ug = Ag > 0 ? (inp.Ug as number) : 0;
  const Uf = Af > 0 ? (inp.Uf as number) : 0;
  const psiG = lg > 0 ? (inp.psiG as number) : 0;
  const U = (Ag * Ug + Af * Uf + lg * psiG) / A;
  return {
    ...base,
    U,
    record: {
      key: 'thermal.Uw',
      title: `Fenêtre ${num(inp.w, 0)} × ${num(inp.h, 0)} mm${m || t ? ` (${m} meneau${m > 1 ? 'x' : ''}, ${t} traverse${t > 1 ? 's' : ''})` : ''}`,
      clause: NORM_10077,
      formula: 'Uw = (Ag·Ug + Af·Uf + lg·ψg) / (Ag + Af)',
      withValues: `Uw = (${num(Ag, 3)} × ${num(Ug, 2)} + ${num(Af, 3)} × ${num(Uf, 2)} + ${num(lg, 2)} × ${num(psiG, 3)}) / ${num(A, 3)} = ${num(U, 3)} W/m²K`,
      result: U,
    },
  };
}

export interface DoorInput {
  w: number;
  h: number;
  /** largeur vue du dormant + ouvrant sur les 4 côtés (seuil compté comme cadre) (mm) */
  frame: number;
  /** U du panneau opaque (W/m²K) */
  Up?: number;
  Uf?: number;
  /** ψ du bord du panneau (W/mK) ; absent = 0 (non compté, signalé) */
  psiP?: number;
  /** partie vitrée dans le vantail (mm), avec son Ug et son ψg */
  glazed?: { w: number; h: number; Ug?: number; psiG?: number };
}

/** Porte (vantail opaque, éventuellement avec une partie vitrée). */
export function doorU(inp: DoorInput): OpeningResult {
  const W = inp.w / 1000;
  const H = inp.h / 1000;
  const f = inp.frame / 1000;
  const warnings: string[] = [];
  const missing: string[] = [];
  const A = W * H;
  const inner = Math.max(0, W - 2 * f) * Math.max(0, H - 2 * f);
  const Af = A - inner;
  const gwm = inp.glazed ? Math.max(0, inp.glazed.w / 1000) : 0;
  const ghm = inp.glazed ? Math.max(0, inp.glazed.h / 1000) : 0;
  let Ag = gwm * ghm;
  if (Ag > inner) {
    warnings.push('partie vitrée plus grande que le vantail : ramenée au vantail');
    Ag = inner;
  }
  const lg = Ag > 0 ? 2 * (gwm + ghm) : 0;
  const Ap = inner - Ag;
  const lp = Ap > 0 ? 2 * (Math.max(0, W - 2 * f) + Math.max(0, H - 2 * f)) : 0;
  if (!pos(inp.Up) && Ap > 0) missing.push('Up du panneau de porte (fiche du fabricant)');
  if (!pos(inp.Uf) && Af > 0) missing.push('Uf du cadre de porte (fiche du fabricant)');
  if (Ag > 0 && !pos(inp.glazed?.Ug)) missing.push('Ug de la partie vitrée');
  if (Ag > 0 && !pos(inp.glazed?.psiG)) missing.push('ψg de l’intercalaire de la partie vitrée');
  if (!(A > 0)) missing.push('dimensions de la porte');
  if (inp.psiP === undefined && lp > 0) warnings.push('ψ du bord du panneau non saisi : compté 0');
  const base: OpeningResult = { Ag, Af, Ap, A, lg, lp, frameShare: A > 0 ? Af / A : 0, missing, warnings };
  if (missing.length) return base;
  const Up = Ap > 0 ? (inp.Up as number) : 0;
  const Uf = Af > 0 ? (inp.Uf as number) : 0;
  const Ug = Ag > 0 ? (inp.glazed?.Ug as number) : 0;
  const psiG = Ag > 0 ? (inp.glazed?.psiG as number) : 0;
  const psiP = inp.psiP ?? 0;
  const U = (Ag * Ug + Ap * Up + Af * Uf + lg * psiG + lp * psiP) / A;
  const parts = [`${num(Ap, 3)} × ${num(Up, 2)}`, `${num(Af, 3)} × ${num(Uf, 2)}`];
  if (Ag > 0) parts.unshift(`${num(Ag, 3)} × ${num(Ug, 2)}`, `${num(lg, 2)} × ${num(psiG, 3)}`);
  if (psiP) parts.push(`${num(lp, 2)} × ${num(psiP, 3)}`);
  return {
    ...base,
    U,
    record: {
      key: 'thermal.Ud',
      title: `Porte ${num(inp.w, 0)} × ${num(inp.h, 0)} mm`,
      clause: NORM_10077,
      formula: 'Ud = (Ag·Ug + Ap·Up + Af·Uf + lg·ψg + lp·ψp) / (Ag + Ap + Af)',
      withValues: `Ud = (${parts.join(' + ')}) / ${num(A, 3)} = ${num(U, 3)} W/m²K`,
      result: U,
    },
  };
}
