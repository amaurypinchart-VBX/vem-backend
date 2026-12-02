// Condensation dans les parois (diffusion de vapeur, méthode de Glaser — EN ISO 13788:2012 § 7). Pur.
// Une paroi = couches de l'intérieur vers l'extérieur avec leur résistance thermique R et leur épaisseur d'air
// équivalente sd = μ·d. Températures aux interfaces (Rsi, Σ R, Rse), pressions de saturation psat(θ) (annexe E), puis
// la pression de vapeur réelle : la ligne la plus courte de pi à pe (axe = sd cumulé) qui ne passe jamais au-dessus de
// psat — là où elle touche psat, il y a condensation, débit gc = δ0 (Δp/Δsd entrant − Δp/Δsd sortant).
// Calcul en régime permanent aux conditions de calcul, ou mois par mois (accumulation / évaporation) quand le climat
// mensuel du lieu est saisi. Les couches épaisses sont découpées (≤ 20 mm) pour situer la condensation dans l'isolant.

import { psat } from './zones';

export { psat };

/** perméabilité à la vapeur de l'air, kg/(m·s·Pa) (EN ISO 13788) */
export const DELTA0 = 2e-10;
/** sd d'une couche étanche (acier, verre) : très grand, la vapeur ne passe pas (m) */
export const SD_TIGHT = 1e4;
const SLICE = 20;
/**
 * Débit en dessous duquel un plan ne compte pas (kg/(m²·s)) : 1e-11 ≈ 0,9 mg/m² par jour, 0,3 g/m² par an — ce qui
 * passe au travers d'une couche étanche (sd 10 000 m) ; les limites usuelles se comptent en centaines de g/m².
 */
export const MIN_RATE = 1e-11;
export const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export interface VapourLayer {
  name: string;
  /** mm */
  d: number;
  /** m²K/W */
  R: number;
  /** épaisseur d'air équivalente (m) ; absent = donnée manquante (sauf `tight`) */
  sd?: number;
  /** étanche à la vapeur (peaux acier d'un panneau sandwich, tôle, verre) */
  tight?: boolean;
  /** clé de matériau / produit (saisie d'un sd manquant) */
  key?: string;
  /** μ ou sd à vérifier (valeur typique / de la norme non relue) */
  suggested?: boolean;
  /** frein-vapeur hygrovariable : sd selon l'humidité de la couche (T14, voir `core/hygro.ts`) */
  sdCurve?: Array<{ rh: number; sd: number }>;
}

export interface GlaserConditions {
  thetaI: number;
  phiI: number;
  thetaE: number;
  phiE: number;
  rsi: number;
  rse: number;
}

export interface GlaserPoint {
  /** interface : « face intérieure », « entre A et B », « dans A », « face extérieure » */
  name: string;
  /** où : face intérieure / extérieure, entre la couche `layer` et la suivante, dans la couche `layer` */
  at: { kind: 'surface-in' | 'surface-out' | 'between' | 'in'; layer: number };
  /** sd cumulé depuis l'intérieur (m) */
  sd: number;
  /** position depuis la face intérieure (mm) */
  x: number;
  theta: number;
  psat: number;
  /** pression de vapeur réelle (Pa) */
  p: number;
}

export interface GlaserPlane {
  /** index du point (interface) */
  index: number;
  name: string;
  /** kg/(m²·s) ; > 0 = condensation, < 0 = évaporation */
  rate: number;
}

export interface GlaserResult {
  points: GlaserPoint[];
  planes: GlaserPlane[];
  /** g/(m²·jour) de condensation au total */
  perDay: number;
  /** pas de diffusion possible (couche étanche côté intérieur et côté extérieur) */
  sealed: boolean;
  /** couche étanche côté intérieur (pare-vapeur, parement aluminium, peau métallique) : la vapeur du local n'entre pas */
  barrier: boolean;
  missing: string[];
  suggested: boolean;
  pi: number;
  pe: number;
}

interface Iface {
  name: string;
  at: GlaserPoint['at'];
  sd: number;
  x: number;
  R: number;
}

/** Interfaces (couches découpées), positions sd et R cumulés depuis l'intérieur. */
function interfaces(layers: VapourLayer[]): { list: Iface[]; missing: string[]; suggested: boolean } {
  const list: Iface[] = [{ name: 'face intérieure', at: { kind: 'surface-in', layer: 0 }, sd: 0, x: 0, R: 0 }];
  const missing: string[] = [];
  let sd = 0;
  let x = 0;
  let R = 0;
  let suggested = false;
  layers.forEach((l, k) => {
    const lsd = l.tight ? SD_TIGHT : l.sd;
    if (lsd === undefined) missing.push(`sd (ou μ) de « ${l.name} »`);
    if (l.suggested) suggested = true;
    const n = l.tight || l.d <= SLICE ? 1 : Math.min(8, Math.ceil(l.d / SLICE));
    for (let i = 1; i <= n; i++) {
      sd += (lsd ?? 0) / n;
      x += l.d / n;
      R += l.R / n;
      const last = i === n;
      const name = last ? (k === layers.length - 1 ? 'face extérieure' : `entre ${l.name} et ${layers[k + 1].name}`) : `dans ${l.name}`;
      const at: GlaserPoint['at'] = last ? (k === layers.length - 1 ? { kind: 'surface-out', layer: k } : { kind: 'between', layer: k }) : { kind: 'in', layer: k };
      list.push({ name, at, sd, x, R });
    }
  });
  return { list, missing, suggested };
}

/**
 * Ligne de pression la plus courte de (sd0, p0) à (sd1, p1) qui reste sous psat aux interfaces entre les deux : à
 * chaque pas, le point de plus petite pente (là où elle touche psat = plan de condensation). Renvoie les indices touchés.
 */
function tautString(pts: Array<{ sd: number; ps: number }>, from: number, to: number, pFrom: number, pTo: number): number[] {
  const touched: number[] = [];
  let cur = from;
  let pc = pFrom;
  for (let guard = 0; guard < pts.length + 2 && cur < to; guard++) {
    let best = to;
    let bestSlope = (pTo - pc) / Math.max(1e-12, pts[to].sd - pts[cur].sd);
    for (let k = cur + 1; k < to; k++) {
      const dsd = pts[k].sd - pts[cur].sd;
      if (dsd <= 1e-12) {
        // pas de résistance entre les deux interfaces : même pression ; touché si au-dessus de psat
        if (pc > pts[k].ps + 1e-9) {
          best = k;
          bestSlope = -Infinity;
          break;
        }
        continue;
      }
      const s = (pts[k].ps - pc) / dsd;
      if (s < bestSlope - 1e-12) {
        bestSlope = s;
        best = k;
      }
    }
    if (best === to) break;
    touched.push(best);
    cur = best;
    pc = pts[best].ps;
  }
  return touched;
}

/** Pressions aux interfaces pour une ligne passant par des points fixés (indices croissants, pressions). */
function pressures(pts: Array<{ sd: number }>, fixed: Array<{ i: number; p: number }>): number[] {
  const out = new Array<number>(pts.length).fill(0);
  for (let s = 0; s + 1 < fixed.length; s++) {
    const a = fixed[s];
    const b = fixed[s + 1];
    const dsd = pts[b.i].sd - pts[a.i].sd;
    for (let k = a.i; k <= b.i; k++) out[k] = dsd > 1e-12 ? a.p + ((b.p - a.p) * (pts[k].sd - pts[a.i].sd)) / dsd : a.p;
  }
  return out;
}

/** Débit net en un point de la ligne (entrant − sortant), kg/(m²·s). */
function netFlux(pts: Array<{ sd: number }>, fixed: Array<{ i: number; p: number }>, j: number): number {
  const a = fixed[j - 1];
  const c = fixed[j];
  const b = fixed[j + 1];
  const inF = (DELTA0 * (a.p - c.p)) / Math.max(1e-12, pts[c.i].sd - pts[a.i].sd);
  const outF = (DELTA0 * (c.p - b.p)) / Math.max(1e-12, pts[b.i].sd - pts[c.i].sd);
  return inF - outF;
}

function profile(list: Iface[], c: GlaserConditions) {
  const RT = c.rsi + list[list.length - 1].R + c.rse;
  return list.map((f) => {
    const theta = c.thetaI - ((c.thetaI - c.thetaE) * (c.rsi + f.R)) / RT;
    return { ...f, theta, ps: psat(theta) };
  });
}

/** Glaser en régime permanent (conditions de calcul). */
export function glaser(layers: VapourLayer[], c: GlaserConditions): GlaserResult {
  const { list, missing, suggested } = interfaces(layers);
  const pts = profile(list, c);
  const pi = c.phiI * psat(c.thetaI);
  const pe = c.phiE * psat(c.thetaE);
  const last = pts.length - 1;
  const barrier = layers.length > 0 && !!layers[0].tight;
  const sealed = barrier && !!layers[layers.length - 1].tight;
  if (missing.length || !layers.length) return { points: pts.map((q) => ({ name: q.name, at: q.at, sd: q.sd, x: q.x, theta: q.theta, psat: q.ps, p: NaN })), planes: [], perDay: 0, sealed, barrier, missing, suggested, pi, pe };
  const touched = tautString(pts, 0, last, pi, pe);
  const fixed = [{ i: 0, p: pi }, ...touched.map((i) => ({ i, p: pts[i].ps })), { i: last, p: pe }];
  const p = pressures(pts, fixed);
  const planes: GlaserPlane[] = touched.map((i, j) => ({ index: i, name: pts[i].name, rate: netFlux(pts, fixed, j + 1) })).filter((x) => x.rate >= MIN_RATE);
  const perDay = planes.reduce((s, x) => s + x.rate, 0) * 86400 * 1000;
  return { points: pts.map((q, k) => ({ name: q.name, at: q.at, sd: q.sd, x: q.x, theta: q.theta, psat: q.ps, p: p[k] })), planes, perDay, sealed, barrier, missing, suggested, pi, pe };
}

export interface MonthCondition {
  thetaI: number;
  phiI: number;
  thetaE: number;
  phiE: number;
}

export interface GlaserMonth {
  month: number;
  /** g/m² condensés (> 0) ou évaporés (< 0) dans le mois, par plan */
  flow: Record<string, number>;
  /** g/m² accumulés en fin de mois, par plan */
  acc: Record<string, number>;
}

export interface GlaserMonthly {
  /** aucun mois ne condense */
  none: boolean;
  /** mois de départ du calcul (premier mois de condensation), 0 = janvier */
  start: number;
  months: GlaserMonth[];
  /** plus grande quantité accumulée (g/m²), son plan et son mois */
  max: number;
  maxPlane: string;
  /** où est le plan du maximum (noms traduisibles) */
  maxAt?: GlaserPoint['at'];
  maxMonth: number;
  /** tout s'est évaporé à la fin des 12 mois */
  dries: boolean;
  /** quantité restante après 12 mois (g/m²) */
  left: number;
  missing: string[];
}

/**
 * Glaser mois par mois (EN ISO 13788 § 7) : départ au premier mois qui condense après un mois sans condensation ; un
 * plan mouillé reste à psat (la ligne passe par lui) jusqu'à ce que son eau soit évaporée ; accumulation ≥ 0.
 */
export function glaserMonthly(
  layers: VapourLayer[],
  rs: { rsi: number; rse: number },
  months: MonthCondition[],
  /** couches du mois (frein-vapeur hygrovariable : sd du mois) ; mêmes couches et épaisseurs, seuls les sd changent */
  layersOf?: (month: number) => VapourLayer[],
): GlaserMonthly {
  const { list: list0, missing } = interfaces(layers);
  const listOf = (mi: number) => (layersOf ? interfaces(layersOf(mi)).list : list0);
  const list = list0;
  const empty: GlaserMonthly = { none: true, start: 0, months: [], max: 0, maxPlane: '', maxMonth: 0, dries: true, left: 0, missing };
  if (missing.length || months.length !== 12 || !layers.length) return { ...empty, none: !missing.length && months.length === 12 };
  const condenses = months.map((m, mi) => glaser(layersOf ? layersOf(mi) : layers, { ...m, ...rs }).planes.length > 0);
  if (!condenses.some(Boolean)) return empty;
  let start = condenses.findIndex((c, i) => c && !condenses[(i + 11) % 12]);
  if (start < 0) start = 0;
  const wet = new Map<number, number>(); // index d'interface → kg/m²
  const out: GlaserMonth[] = [];
  let max = 0;
  let maxPlane = '';
  let maxAt: GlaserPoint['at'] | undefined;
  let maxMonth = start;
  const atOf = new Map(list.map((f) => [f.name, f.at]));
  for (let n = 0; n < 12; n++) {
    const mi = (start + n) % 12;
    const m = months[mi];
    const pts = profile(listOf(mi), { ...m, ...rs });
    const last = pts.length - 1;
    const pi = m.phiI * psat(m.thetaI);
    const pe = m.phiE * psat(m.thetaE);
    const secs = MONTH_DAYS[mi] * 86400;
    // plans mouillés forcés à psat, puis ligne tendue entre eux (nouveaux plans éventuels)
    const forced = [...wet.keys()].filter((i) => (wet.get(i) ?? 0) > 0).sort((a, b) => a - b);
    const anchors = [{ i: 0, p: pi }, ...forced.map((i) => ({ i, p: pts[i].ps })), { i: last, p: pe }];
    const fixed: Array<{ i: number; p: number }> = [anchors[0]];
    for (let s = 0; s + 1 < anchors.length; s++) {
      const a = anchors[s];
      const b = anchors[s + 1];
      for (const i of tautString(pts, a.i, b.i, a.p, b.p)) fixed.push({ i, p: pts[i].ps });
      fixed.push(b);
    }
    const flow: Record<string, number> = {};
    for (let j = 1; j + 1 < fixed.length; j++) {
      const i = fixed[j].i;
      const g = netFlux(pts, fixed, j) * secs;
      const before = wet.get(i) ?? 0;
      // un plan sec qui n'est touché que par la tangente sans condensation nette (ou négligeable) ne compte pas
      if (before <= 0 && g < MIN_RATE * secs) continue;
      const after = Math.max(0, before + g);
      wet.set(i, after);
      flow[pts[i].name] = (flow[pts[i].name] ?? 0) + (after - before) * 1000;
    }
    const acc: Record<string, number> = {};
    for (const [i, v] of wet) if (v > 0) acc[pts[i].name] = v * 1000;
    for (const [name, v] of Object.entries(acc))
      if (v > max) {
        max = v;
        maxPlane = name;
        maxAt = atOf.get(name);
        maxMonth = mi;
      }
    out.push({ month: mi, flow, acc });
  }
  const left = [...wet.values()].reduce((s, v) => s + v, 0) * 1000;
  return { none: false, start, months: out, max, maxPlane, ...(maxAt ? { maxAt } : {}), maxMonth, dries: left <= 1e-6, left, missing };
}
