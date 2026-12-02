// Couches et humidité (T14) — ce que l'étude dit de la vapeur au-delà du « condense / ne condense pas » de Glaser :
// frein-vapeur hygrovariable (sd selon l'humidité), réserve de séchage (combien d'eau accidentelle la paroi peut
// évacuer), plage de sd du pare-vapeur (assez fermé pour ne pas condenser, pas plus fermé que ce que le séchage
// supporte), règle des ⅔ – ⅓, rapport sd intérieur / extérieur, et les cas où Glaser ne suffit pas (EN 15026).
// A. Pinchart 01.12.2026 : « quel type de pare-vapeur, pour qu'il ne soit pas trop pare-vapeur ni trop perméable ; il
// faut encore que l'humidité puisse partir quelque part ». Tout est calculé avec Glaser (EN ISO 13788) ; les
// conditions de la réserve de séchage et les seuils sont des règles de l'art à confirmer sur les textes. Pur.
import type { GlaserResult, MonthCondition, VapourLayer } from './glaser';
import { DELTA0, SD_TIGHT, glaser, glaserMonthly, psat } from './glaser';

/** Une couche avec son sd courant (le sd d'une couche hygrovariable dépend de son humidité). */
export type HygroLayer = VapourLayer;

/** sd d'une courbe hygrovariable à l'humidité rh (0–1) : interpolation log-linéaire entre les points de la fiche. */
export function sdAt(curve: Array<{ rh: number; sd: number }>, rh: number): number {
  const c = [...curve].filter((p) => p.sd > 0).sort((a, b) => a.rh - b.rh);
  if (!c.length) return NaN;
  if (rh <= c[0].rh) return c[0].sd;
  if (rh >= c[c.length - 1].rh) return c[c.length - 1].sd;
  for (let i = 1; i < c.length; i++)
    if (rh <= c[i].rh) {
      const t = (rh - c[i - 1].rh) / (c[i].rh - c[i - 1].rh || 1);
      return Math.exp(Math.log(c[i - 1].sd) * (1 - t) + Math.log(c[i].sd) * t);
    }
  return c[c.length - 1].sd;
}

/** Indice (dans `points`) de la face intérieure et de la face extérieure de chaque couche. */
function layerFaces(r: GlaserResult, n: number): Array<[number, number]> {
  const ends: number[] = new Array(n).fill(-1);
  r.points.forEach((p, i) => {
    if (p.at.kind === 'between' || p.at.kind === 'surface-out') ends[p.at.layer] = i;
  });
  return ends.map((e, k) => [k === 0 ? 0 : ends[k - 1], e]);
}

/** Humidité relative moyenne d'une couche (faces) d'après un résultat de Glaser. */
function layerRh(r: GlaserResult, faces: [number, number]): number {
  const v = faces.map((i) => r.points[i]).filter((p) => p && Number.isFinite(p.p) && p.psat > 0).map((p) => Math.min(1, p.p / p.psat));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN;
}

/**
 * Glaser avec les couches hygrovariables à leur sd réel : point fixe (sd ← sd(humidité de la couche), au plus 12
 * tours, écart < 1 %). Renvoie les couches au sd retenu et le résultat.
 */
export function glaserHygro(layers: HygroLayer[], c: Parameters<typeof glaser>[1]): { layers: HygroLayer[]; result: GlaserResult; rh: Array<number | undefined> } {
  if (!layers.some((l) => l.sdCurve?.length)) return { layers, result: glaser(layers, c), rh: [] };
  let cur = layers.map((l) => (l.sdCurve?.length ? { ...l, sd: sdAt(l.sdCurve, (c.phiI + c.phiE) / 2) } : l));
  let res = glaser(cur, c);
  let rh: Array<number | undefined> = [];
  for (let it = 0; it < 12; it++) {
    const faces = layerFaces(res, cur.length);
    rh = cur.map((l, k) => (l.sdCurve?.length ? layerRh(res, faces[k]) : undefined));
    let change = 0;
    const next = cur.map((l, k) => {
      if (!l.sdCurve?.length || !Number.isFinite(rh[k] as number)) return l;
      const sd = sdAt(l.sdCurve, rh[k] as number);
      // amortissement : la moitié du chemin (le point fixe oscille sinon entre un sd fermé et un sd ouvert)
      const nsd = Math.exp((Math.log(sd) + Math.log(l.sd ?? sd)) / 2);
      change = Math.max(change, Math.abs(nsd - (l.sd ?? nsd)) / Math.max(1e-6, l.sd ?? nsd));
      return { ...l, sd: nsd };
    });
    cur = next;
    res = glaser(cur, c);
    if (change < 0.01) break;
  }
  return { layers: cur, result: res, rh };
}

/** Glaser mois par mois avec les couches hygrovariables au sd de chaque mois. */
export function glaserMonthlyHygro(layers: HygroLayer[], rs: { rsi: number; rse: number }, months: MonthCondition[]) {
  if (!layers.some((l) => l.sdCurve?.length)) return glaserMonthly(layers, rs, months);
  const per = months.map((m) => glaserHygro(layers, { ...m, ...rs }).layers);
  return glaserMonthly(layers, rs, months, (mi) => per[mi]);
}

// ─── réserve de séchage ─────────────────────────────────────────────────────────────────────────────────────────

/**
 * Conditions de la réserve de séchage — inspirées de DIN 4108-3 (période de condensation / période d'évaporation de
 * 90 jours) et de DIN 68800-2 (réserve de séchage minimale des parois en bois) : **saisies sans relecture des
 * textes, à confirmer** avant d'en faire un critère réglementaire. Ici, c'est un indicateur : combien d'eau
 * accidentelle (fuite d'air, pluie au montage, bois humide) la paroi peut évacuer en un été.
 */
export const DRYING = {
  winter: { thetaI: 20, phiI: 0.5, thetaE: -5, phiE: 0.8, days: 90 },
  summer: { thetaI: 20, phiI: 0.5, thetaE: 12, phiE: 0.7, days: 90 },
  /** g/m² par an (ordre de grandeur de DIN 68800-2 : murs ≈ 100, toitures ≈ 250 — à confirmer) */
  target: { wall: 100, roof: 250, floor: 100 } as Record<'wall' | 'roof' | 'floor', number>,
  source: 'Indicateur inspiré de DIN 4108-3 (90 jours à −5 °C / 80 % puis 90 jours à 12 °C / 70 %, intérieur 20 °C / 50 %) et DIN 68800-2 (réserve minimale ≈ 100 g/m²·an pour un mur, 250 pour une toiture) — conditions et seuils saisis sans relecture des textes, à confirmer',
};

/** épaisseur d'air équivalente de la couche limite contre une face (m) */
const SD_SURFACE = 0.02;
/** au-delà, la réserve s'affiche « ≥ 10 000 g/m² » (la paroi sèche librement) */
export const RESERVE_CAP = 10000;

export interface DryingReserve {
  /** interface où l'eau est supposée (face froide de l'isolant principal) */
  plane: number;
  planeName: string;
  /** g/m² condensés pendant la période d'hiver (Glaser) */
  condensed: number;
  /** g/m² évaporables pendant la période d'été, vers l'intérieur et vers l'extérieur */
  evapIn: number;
  evapOut: number;
  /** évaporable − condensé (g/m² par an) */
  reserve: number;
  target: number;
  ok: boolean;
  /** la paroi est fermée des deux côtés : rien ne sèche */
  sealed: boolean;
}

/** Interface « face froide de l'isolant principal » : après la dernière couche d'isolant (ou la plus épaisse). */
export function coldPlane(layers: HygroLayer[], isInsulation: (k: number) => boolean): number {
  let k = -1;
  layers.forEach((_, i) => {
    if (isInsulation(i)) k = i;
  });
  if (k < 0) k = layers.reduce((b, l, i) => (l.R > (layers[b]?.R ?? -1) ? i : b), 0);
  return k; // couche dont la face extérieure porte l'eau
}

/** sd cumulé (m) de l'intérieur jusqu'à la face extérieure de la couche k, et de là jusqu'à l'extérieur. */
function sdSplit(layers: HygroLayer[], k: number): { inner: number; outer: number; tightIn: boolean; tightOut: boolean } {
  let inner = 0;
  let outer = 0;
  let tightIn = false;
  let tightOut = false;
  layers.forEach((l, i) => {
    const sd = l.tight ? SD_TIGHT : (l.sd ?? 0);
    if (i <= k) {
      inner += sd;
      if (l.tight) tightIn = true;
    } else {
      outer += sd;
      if (l.tight) tightOut = true;
    }
  });
  return { inner, outer, tightIn, tightOut };
}

/** Température de la face extérieure de la couche k en régime permanent. */
function planeTheta(layers: HygroLayer[], k: number, c: { thetaI: number; thetaE: number; rsi: number; rse: number }) {
  const RT = c.rsi + layers.reduce((s, l) => s + l.R, 0) + c.rse;
  const R = c.rsi + layers.slice(0, k + 1).reduce((s, l) => s + l.R, 0);
  return c.thetaI - ((c.thetaI - c.thetaE) * R) / RT;
}

/** sd d'une couche hygrovariable pendant l'été : à l'humidité du côté mouillé (l'eau est au plan) — fixé à 80 %. */
const SUMMER_RH_AT_MEMBRANE = 0.8;
const WINTER_RH_AT_MEMBRANE = 0.4;

export function dryingReserve(layers: HygroLayer[], rs: { rsi: number; rse: number }, element: 'wall' | 'roof' | 'floor', isInsulation: (k: number) => boolean): DryingReserve | null {
  if (!layers.length || layers.some((l) => !l.tight && l.sd === undefined && !l.sdCurve?.length)) return null;
  const k = coldPlane(layers, isInsulation);
  const w = DRYING.winter;
  const s = DRYING.summer;
  const winterLayers = layers.map((l) => (l.sdCurve?.length ? { ...l, sd: sdAt(l.sdCurve, WINTER_RH_AT_MEMBRANE) } : l));
  const summerLayers = layers.map((l) => (l.sdCurve?.length ? { ...l, sd: sdAt(l.sdCurve, SUMMER_RH_AT_MEMBRANE) } : l));
  // hiver : condensation totale de Glaser (tous plans) pendant la période
  const gw = glaserHygro(winterLayers, { thetaI: w.thetaI, phiI: w.phiI, thetaE: w.thetaE, phiE: w.phiE, ...rs }).result;
  const condensed = gw.perDay * w.days;
  // été : l'eau est au plan (pression = psat), elle part des deux côtés
  const th = planeTheta(summerLayers, k, { thetaI: s.thetaI, thetaE: s.thetaE, ...rs });
  const pp = psat(th);
  const pi = s.phiI * psat(s.thetaI);
  const pe = s.phiE * psat(s.thetaE);
  const sp = sdSplit(summerLayers, k);
  const secs = s.days * 86400;
  // couche limite d'air contre une face (≈ 0,02 m d'air) : une eau en surface ne s'évapore pas infiniment vite
  const evapIn = sp.tightIn ? 0 : Math.max(0, (DELTA0 * (pp - pi)) / (sp.inner + SD_SURFACE)) * secs * 1000;
  const evapOut = sp.tightOut ? 0 : Math.max(0, (DELTA0 * (pp - pe)) / (sp.outer + SD_SURFACE)) * secs * 1000;
  const reserve = Math.min(RESERVE_CAP, evapIn + evapOut - condensed);
  const target = DRYING.target[element];
  const names = gw.points;
  const plane = names.findIndex((p) => (p.at.kind === 'between' || p.at.kind === 'surface-out') && p.at.layer === k);
  return {
    plane: k,
    planeName: plane >= 0 ? names[plane].name : '',
    condensed,
    evapIn,
    evapOut,
    reserve,
    target,
    ok: reserve >= target,
    sealed: sp.tightIn && sp.tightOut,
  };
}

// ─── plage de sd du pare-vapeur ─────────────────────────────────────────────────────────────────────────────────

export const SD_STEPS = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 3, 5, 10, 20, 50, 100, 200, 1000];

export interface VapourRange {
  /** plus petit sd sans condensation (Glaser, conditions de l'étude ; mois par mois si le climat est là) */
  sdMin?: number;
  /** plus grand sd qui garde la réserve de séchage (été et hiver au même sd) */
  sdMax?: number;
  /** frein-vapeur hygrovariable : sd « l'été » maximal qui garde la réserve quand l'hiver est à sdMin */
  sdSummerMax?: number;
  /** ce que l'outil conseille */
  advice: 'none-needed' | 'range' | 'hygrovariable' | 'open-outside' | 'tight-both' | 'missing';
  /** sd actuel de la couche (fiche / bibliothèque) */
  current?: number;
  /** la couche actuelle convient-elle ? */
  currentOk?: boolean;
  /** rapport sd côté chaud / sd côté froid de l'isolant (règle de l'art : ≥ 5 à 10, à confirmer) */
  ratio?: number;
}

interface RangeContext {
  rs: { rsi: number; rse: number };
  /** conditions de calcul (local le plus humide, θe de calcul) */
  design: { thetaI: number; phiI: number; thetaE: number; phiE: number };
  months?: MonthCondition[];
  element: 'wall' | 'roof' | 'floor';
  isInsulation: (k: number) => boolean;
}

/** Pas de condensation (ou séchée dans l'année) avec la couche `vi` à ce sd. */
function noCondensation(layers: HygroLayer[], ctx: RangeContext): boolean {
  if (ctx.months?.length === 12) {
    const m = glaserMonthlyHygro(layers, ctx.rs, ctx.months);
    if (m.missing.length) return false;
    return m.none || m.dries;
  }
  return glaserHygro(layers, { ...ctx.design, ...ctx.rs }).result.planes.length === 0;
}

const withSd = (layers: HygroLayer[], vi: number, sd: number, curve?: HygroLayer['sdCurve']): HygroLayer[] =>
  layers.map((l, k) => (k === vi ? { ...l, tight: false, sd, sdCurve: curve } : l));

/**
 * Plage de sd de la couche `vi` (pare-vapeur / frein-vapeur côté chaud) : sd minimal sans condensation, sd maximal
 * qui garde la réserve de séchage, et ce qu'il faut acheter.
 */
export function vapourRange(layers: HygroLayer[], vi: number, ctx: RangeContext): VapourRange {
  if (vi < 0 || vi >= layers.length) return { advice: 'missing' };
  const others = layers.filter((_, k) => k !== vi);
  if (others.some((l) => !l.tight && l.sd === undefined && !l.sdCurve?.length)) return { advice: 'missing' };
  const cur = layers[vi];
  const current = cur.tight ? SD_TIGHT : cur.sdCurve?.length ? sdAt(cur.sdCurve, WINTER_RH_AT_MEMBRANE) : cur.sd;
  const k = coldPlane(layers, ctx.isInsulation);
  const split = sdSplit(layers.map((l, i) => (i === vi ? { ...l, sd: 0, tight: false } : l)), k);
  // l'extérieur est étanche : rien ne sèche dehors, l'intérieur doit l'être aussi
  if (split.tightOut) {
    const okTight = noCondensation(withSd(layers, vi, SD_TIGHT), ctx);
    return { advice: 'tight-both', sdMin: okTight ? SD_TIGHT : undefined, current, currentOk: !!cur.tight || (current ?? 0) >= 1000 };
  }
  const sdMin = SD_STEPS.find((sd) => noCondensation(withSd(layers, vi, sd), ctx));
  const reserveAt = (sd: number, summer?: number) => {
    const ls = withSd(layers, vi, sd, summer !== undefined ? [{ rh: WINTER_RH_AT_MEMBRANE, sd }, { rh: SUMMER_RH_AT_MEMBRANE, sd: summer }] : undefined);
    return dryingReserve(ls, ctx.rs, ctx.element, ctx.isInsulation);
  };
  const okReserve = (sd: number) => reserveAt(sd)?.ok ?? false;
  let sdMax: number | undefined;
  for (const sd of SD_STEPS) if (okReserve(sd)) sdMax = sd;
  const ratio = split.outer > 0 ? (current ?? 0) / split.outer : undefined;
  if (sdMin === undefined) return { advice: 'open-outside', sdMax, current, currentOk: false, ratio };
  const currentOk = current !== undefined && current >= sdMin && (sdMax === undefined || current <= sdMax || okReserve(current));
  if (sdMax !== undefined && sdMin <= sdMax) {
    // la couche actuelle (OSB, plaque…) suffit déjà ?
    const own = current !== undefined && current >= sdMin && current <= sdMax;
    return { advice: own && cur.sdCurve === undefined && !/pare-vapeur|frein/i.test(cur.name) ? 'none-needed' : 'range', sdMin, sdMax, current, currentOk, ratio };
  }
  // pas de valeur fixe qui convienne : un hygrovariable fermé l'hiver (≥ sdMin) et ouvert l'été
  let sdSummerMax: number | undefined;
  for (const s of SD_STEPS) if (s < sdMin && (reserveAt(sdMin, s)?.ok ?? false)) sdSummerMax = s;
  if (sdSummerMax !== undefined) return { advice: 'hygrovariable', sdMin, sdMax, sdSummerMax, current, currentOk, ratio };
  return { advice: 'open-outside', sdMin, sdMax, current, currentOk: false, ratio };
}

// ─── règles de l'art calculées ──────────────────────────────────────────────────────────────────────────────────

/** Part de la résistance thermique côté chaud de la couche `vi` (règle des ⅔ – ⅓ : au plus ⅓, à confirmer). */
export function warmSideShare(layers: HygroLayer[], vi: number): number {
  const RT = layers.reduce((s, l) => s + l.R, 0);
  if (!(RT > 0)) return 0;
  return layers.slice(0, vi).reduce((s, l) => s + l.R, 0) / RT;
}

/** Cas où Glaser ne suffit pas : une simulation dynamique (EN 15026, type WUFI) est conseillée. */
export type DynamicReason = 'hygroscopic-tight-outside' | 'interior-insulation-massive' | 'hygrovariable' | 'humid-room' | 'timber-flat-roof';

export function dynamicReasons(
  layers: HygroLayer[],
  opts: { isInsulation: (k: number) => boolean; family: (k: number) => string | undefined; element: 'wall' | 'roof' | 'floor'; rhInside: number },
): DynamicReason[] {
  const out: DynamicReason[] = [];
  const k = coldPlane(layers, opts.isInsulation);
  const outerTight = layers.slice(k + 1).some((l) => l.tight || (l.sd ?? 0) >= 2);
  const hygroscopic = (i: number) => {
    const f = opts.family(i);
    return f === 'timber' || f === 'board';
  };
  const hygroscopicInside = layers.some((_, i) => hygroscopic(i) && i <= k + 1 && i >= Math.max(0, layers.findIndex((_, j) => opts.isInsulation(j)) - 1));
  if (outerTight && layers.some((_, i) => i > 0 && i <= k + 1 && hygroscopic(i))) out.push(opts.element === 'roof' ? 'timber-flat-roof' : 'hygroscopic-tight-outside');
  else if (outerTight && hygroscopicInside && opts.element === 'roof') out.push('timber-flat-roof');
  const massive = layers.findIndex((_, i) => opts.family(i) === 'concrete');
  if (massive > 0 && layers.slice(0, massive).some((_, i) => opts.isInsulation(i))) out.push('interior-insulation-massive');
  if (layers.some((l) => l.sdCurve?.length)) out.push('hygrovariable');
  if (opts.rhInside >= 0.6) out.push('humid-room');
  return [...new Set(out)];
}

/** « 40 % = 10 ; 80 % = 0,3 » ↔ courbe sd(humidité) (saisie de la fiche d'un frein-vapeur hygrovariable). */
export function sdCurveText(c: Array<{ rh: number; sd: number }> | undefined): string {
  return (c ?? []).map((p) => `${Math.round(p.rh * 100)} % = ${String(p.sd).replace('.', ',')}`).join(' ; ');
}
export function parseSdCurve(t: string): Array<{ rh: number; sd: number }> | undefined {
  const pts = t
    .split(/[;\n]/)
    .map((x) => x.match(/(\d+(?:[.,]\d+)?)\s*%?\s*[=:→]\s*(\d+(?:[.,]\d+)?)/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => ({ rh: Number(m[1].replace(',', '.')) / 100, sd: Number(m[2].replace(',', '.')) }))
    .filter((p) => p.rh > 0 && p.rh <= 1 && p.sd > 0)
    .sort((a, b) => a.rh - b.rh);
  return pts.length >= 2 ? pts : undefined;
}
