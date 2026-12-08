// Détail 2D d'un pont thermique (EN ISO 10211) : description dessinée (régions, points d'air intérieur / extérieur,
// parois de part et d'autre) → maillage → calcul numérique (fv2d.ts) → L2D, ψ, U équivalent d'une période, fRsi.
// Pur : le même code tourne dans le Worker du navigateur et dans les tests.
import type { CalcRecord } from './records';
import { num } from './records';
import type { MaterialFamily, Source } from './types';
import type { FlowDirection } from './surface';
import { RS, RSI_CONDENSATION, RSI_CONDENSATION_SOURCE, cavityLambda } from './surface';
import type { FvProblem, GridOptions } from './fv2d';
import { DEFAULT_GRID, axisLines, solveFv } from './fv2d';

export type JunctionType =
  | 'roof-edge'
  | 'floor-edge'
  | 'box-junction'
  | 'corner-out'
  | 'corner-in'
  | 't-junction'
  | 'stack-edge'
  | 'opening-head'
  | 'opening-jamb'
  | 'opening-sill'
  | 'partition'
  | 'roof-junction'
  | 'floor-junction'
  | 'period'
  | 'custom';

/** Matériau « vide » : la cellule est de l'air (intérieur, extérieur, ou cavité fermée selon le remplissage). */
export const VOID = 'VOID';

export interface DetailRegion {
  id: string;
  name?: string;
  /** rectangle (mm) ou polygone (mm) */
  rect?: { x: number; y: number; w: number; h: number };
  poly?: Array<[number, number]>;
  /** clé de matériau ou de produit ; VOID = air */
  material: string;
  /** λ imposé (W/mK), prioritaire : couche équivalente d'une paroi type, lame d'air… */
  lambda?: number;
  from?: 'drawn' | 'declared' | 'cavity' | 'edit' | 'preset';
}

/**
 * Élément dessiné mais pas calculé : membrane mince (pare-vapeur, pare-pluie : résistance négligée, EN ISO 6946),
 * bardage et couches au-delà d'une lame d'air fortement ventilée (ignorés, Rse = Rsi, EN ISO 6946 § 6.9.4).
 */
export interface DetailDisplay {
  name: string;
  /** clé de matériau (couleur) */
  material?: string;
  /** zone (mm) */
  rect?: { x: number; y: number; w: number; h: number };
  /** trait (mm) : membrane mince */
  line?: Array<[number, number]>;
  /** outside = couche dehors hors calcul (bardage) ; batten = lattes d'un lattage (compté dans le λ de sa couche, ou hors calcul dans une lame ventilée) */
  style: 'outside' | 'vapour' | 'membrane' | 'batten';
}

export interface DetailFlank {
  name: string;
  /** U de la paroi (W/m²K) */
  U?: number;
  /** paroi type de la bibliothèque (U calculé en 1D) */
  construction?: string;
  /** longueur prise en compte (mm), dimensions extérieures */
  lengthExt: number;
  /** longueur en dimensions intérieures (mm) */
  lengthInt?: number;
}

export interface DetailSpec {
  key: string;
  name: string;
  /** pont linéaire (ψ) ou période d'une paroi répétitive (U équivalent) */
  kind: 'linear' | 'period';
  /** coupe horizontale (plan : toutes les faces intérieures en flux horizontal) ou verticale */
  section: 'plan' | 'vertical';
  junction?: JunctionType;
  regions: DetailRegion[];
  /**
   * un point dans l'air intérieur et un dans l'air extérieur (mm) ; `inMore` = autres locaux chauffés de la coupe
   * (jonction entre niveaux : l'étage du bas et l'étage du haut), à la même température intérieure
   */
  seeds: { in: [number, number]; out: [number, number]; inMore?: Array<[number, number]> };
  /** températures de projet pour l'affichage (le calcul se fait pour 1 K) */
  theta?: { in: number; out: number; rh?: number };
  /** résistances superficielles imposées (sinon EN ISO 6946 selon l'orientation de chaque face) */
  rsi?: number;
  rse?: number;
  /** Rsi pour le facteur de température (défaut 0,25, EN ISO 13788) */
  rsiCondensation?: number;
  flanks: DetailFlank[];
  convention: 'external' | 'internal';
  /** période : largeur entre les coupures adiabatiques (mm) ; défaut = largeur du dessin en travers du flux */
  periodWidth?: number;
  mesh?: Partial<GridOptions>;
  /** émissivité des faces des cavités fermées (défaut 0,9) */
  emissivity?: number;
  /** zone à montrer à l'ouverture (x0, y0, x1, y1 en mm) : l'élément central, pas toute la coupe */
  focus?: [number, number, number, number];
  /** dessiné, pas calculé (membranes, bardage ventilé) */
  display?: DetailDisplay[];
  note?: string;
  source?: Source;
}

/** λ et famille d'une clé de matériau (fournis par la bibliothèque). */
export type MaterialLookup = (key: string) => { lambda?: number; family?: MaterialFamily; name?: string; status?: string } | undefined;

/**
 * Matériaux d'un ou plusieurs détails tels que la bibliothèque les donne maintenant (λ, famille, statut), pour les
 * clés de cache : un λ corrigé ou une valeur « vérifiée sur la source » recalcule le détail (sinon le résultat gardé
 * en mémoire garde l'ancien λ et ses « à vérifier »).
 */
export function materialsSig(lookup: MaterialLookup, ...lists: DetailRegion[][]): Array<[string, number | undefined, string | undefined, string | undefined]> {
  const keys = [...new Set(lists.flatMap((l) => l.map((r) => r.material)))].sort();
  return keys.map((k) => {
    const m = lookup(k);
    return [k, m?.lambda, m?.family, m?.status];
  });
}

export interface DetailResult {
  /** coefficient de couplage 2D (W/mK) */
  L2D: number;
  /** ψ en dimensions extérieures / intérieures (W/mK) */
  psiE?: number;
  psiI?: number;
  /** période : U équivalent (W/m²K) */
  Ueq?: number;
  periodWidth?: number;
  /** facteur de température au point le plus froid (Rsi 0,25) et sa position (mm) */
  fRsi?: number;
  coldPoint?: [number, number];
  /** facteur de température au Rsi du calcul (même maillage) */
  fRsiCalc?: number;
  /** température de surface la plus froide aux conditions de projet (°C) */
  thetaSiMin?: number;
  flanks: Array<DetailFlank & { Uused?: number }>;
  balance: number;
  iterations: number;
  cells: number;
  grid: { xs: number[]; ys: number[] };
  /** par cellule : indice de matériau (≥ 0), −1 air intérieur, −2 air extérieur, −(3 + n) cavité n */
  cellMat: Int32Array;
  /** température par cellule (°C, conditions de projet) ; NaN dans l'air */
  temps: Float32Array;
  materials: Array<{ key: string; lambda: number; name: string }>;
  cavities: Array<{ lambda: number; d: number; b: number; flow: FlowDirection }>;
  records: CalcRecord[];
  warnings: string[];
  missing: string[];
  quality: 'ok' | 'suggested' | 'incomplete';
  /** clés des matériaux « à vérifier » comptés avec le λ de la bibliothèque (questions du Bilan) */
  verifyKeys?: string[];
}

const ROUND = (v: number) => Math.round(v * 10) / 10;

function pointInPoly(x: number, y: number, pts: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function bboxOf(r: DetailRegion): [number, number, number, number] | null {
  if (r.rect) {
    const { x, y, w, h } = r.rect;
    return [Math.min(x, x + w), Math.min(y, y + h), Math.max(x, x + w), Math.max(y, y + h)];
  }
  if (r.poly?.length) {
    const xs = r.poly.map((p) => p[0]);
    const ys = r.poly.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  return null;
}

/** Index de la première valeur ≥ v dans un tableau trié. */
function lowerBound(a: ArrayLike<number>, v: number): number {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (a[m] < v) lo = m + 1;
    else hi = m;
  }
  return lo;
}

export interface PreparedDetail {
  xs: number[];
  ys: number[];
  cellMat: Int32Array;
  materials: Array<{ key: string; lambda: number; name: string; family?: MaterialFamily; status?: string }>;
  cavityCells: number[][];
  missing: string[];
  warnings: string[];
  verifyKeys: string[];
}

/** Maillage + matériau de chaque cellule + remplissage de l'air depuis les points intérieur / extérieur. */
export function prepareDetail(spec: DetailSpec, lookup: MaterialLookup, grid: Partial<GridOptions> = {}): PreparedDetail {
  const opt: GridOptions = { ...DEFAULT_GRID, ...spec.mesh, ...grid };
  const missing: string[] = [];
  const warnings: string[] = [];
  const bx: number[] = [];
  const by: number[] = [];
  for (const r of spec.regions) {
    const bb = bboxOf(r);
    if (!bb) continue;
    if (r.rect) {
      bx.push(bb[0], bb[2]);
      by.push(bb[1], bb[3]);
    } else for (const [x, y] of r.poly ?? []) bx.push(x), by.push(y);
  }
  if (bx.length < 2) throw new Error('Détail vide : aucune région dessinée');
  // le domaine s'étend jusqu'aux points d'air (+ 20 mm) : l'air entoure les faces exposées ; les bords du dessin
  // qui ne touchent que de la matière restent adiabatiques (coupures)
  for (const p of [spec.seeds.in, spec.seeds.out, ...(spec.seeds.inMore ?? [])]) {
    bx.push(p[0] - 20, p[0] + 20);
    by.push(p[1] - 20, p[1] + 20);
  }
  const xs = axisLines(bx, opt);
  const ys = axisLines(by, opt);
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  const cx = xs.slice(0, nx).map((v, i) => (v + xs[i + 1]) / 2);
  const cy = ys.slice(0, ny).map((v, j) => (v + ys[j + 1]) / 2);
  const cellMat = new Int32Array(nx * ny).fill(-100); // −100 = vide
  const materials: PreparedDetail['materials'] = [];
  const verifyKeys = new Set<string>();
  const matIndex = new Map<string, number>();
  const idxOf = (r: DetailRegion): number => {
    if (r.material === VOID) return -100;
    const id = r.lambda !== undefined ? `${r.material}@${r.lambda}` : r.material;
    let k = matIndex.get(id);
    if (k !== undefined) return k;
    const m = lookup(r.material);
    const lambda = r.lambda ?? m?.lambda;
    if (!lambda || !(lambda > 0)) missing.push(`λ de « ${m?.name ?? r.material} »${r.name ? ` (${r.name})` : ''}`);
    else if (m?.status === 'suggested' && r.lambda === undefined) {
      warnings.push(`λ à vérifier : ${m.name ?? r.material}`);
      verifyKeys.add(r.material);
    }
    k = materials.length;
    materials.push({ key: r.material, lambda: lambda && lambda > 0 ? lambda : 1, name: m?.name ?? r.material, family: m?.family, status: m?.status });
    matIndex.set(id, k);
    return k;
  };
  for (const r of spec.regions) {
    const bb = bboxOf(r);
    if (!bb) continue;
    const mi = idxOf(r);
    const i0 = lowerBound(cx, ROUND(bb[0]) - 1e-6);
    const i1 = lowerBound(cx, ROUND(bb[2]) + 1e-6);
    const j0 = lowerBound(cy, ROUND(bb[1]) - 1e-6);
    const j1 = lowerBound(cy, ROUND(bb[3]) + 1e-6);
    for (let j = j0; j < j1; j++)
      for (let i = i0; i < i1; i++) {
        if (r.poly && !pointInPoly(cx[i], cy[j], r.poly)) continue;
        cellMat[j * nx + i] = mi;
      }
  }
  // remplissage de l'air depuis les points
  const cellAt = (p: [number, number]) => {
    const i = Math.min(nx - 1, Math.max(0, lowerBound(xs, p[0]) - 1));
    const j = Math.min(ny - 1, Math.max(0, lowerBound(ys, p[1]) - 1));
    return j * nx + i;
  };
  const inside = (p: [number, number]) => p[0] >= xs[0] && p[0] <= xs[nx] && p[1] >= ys[0] && p[1] <= ys[ny];
  const fill = (start: number, label: number) => {
    const stack = [start];
    cellMat[start] = label;
    while (stack.length) {
      const k = stack.pop() as number;
      const i = k % nx;
      const j = (k - i) / nx;
      const nb = [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, j > 0 ? k - nx : -1, j < ny - 1 ? k + nx : -1];
      for (const q of nb)
        if (q >= 0 && cellMat[q] === -100) {
          cellMat[q] = label;
          stack.push(q);
        }
    }
  };
  const seedList: Array<['in' | 'out', -1 | -2, [number, number]]> = [['in', -1, spec.seeds.in], ...(spec.seeds.inMore ?? []).map((p) => ['in', -1, p] as ['in', -1, [number, number]]), ['out', -2, spec.seeds.out]];
  for (const [which, label, p] of seedList) {
    if (!inside(p)) {
      missing.push(`point d’air ${which === 'in' ? 'intérieur' : 'extérieur'} hors du dessin`);
      continue;
    }
    const k = cellAt(p);
    const v = cellMat[k];
    if (v === -100) fill(k, label);
    else if ((v === -1 && label === -2) || (v === -2 && label === -1)) missing.push('l’air intérieur et l’air extérieur communiquent : fermer le dessin');
    else if (v >= 0) missing.push(`point d’air ${which === 'in' ? 'intérieur' : 'extérieur'} placé dans un matériau (${materials[v]?.name})`);
  }
  // cavités fermées : composantes restantes
  const cavityCells: number[][] = [];
  for (let k = 0; k < cellMat.length; k++) {
    if (cellMat[k] !== -100) continue;
    const label = -(3 + cavityCells.length);
    const cells: number[] = [];
    const stack = [k];
    cellMat[k] = label;
    while (stack.length) {
      const c = stack.pop() as number;
      cells.push(c);
      const i = c % nx;
      const j = (c - i) / nx;
      const nb = [i > 0 ? c - 1 : -1, i < nx - 1 ? c + 1 : -1, j > 0 ? c - nx : -1, j < ny - 1 ? c + nx : -1];
      for (const q of nb)
        if (q >= 0 && cellMat[q] === -100) {
          cellMat[q] = label;
          stack.push(q);
        }
    }
    cavityCells.push(cells);
  }
  return { xs, ys, cellMat, materials, cavityCells, missing, warnings, verifyKeys: [...verifyKeys] };
}

/** Sens principal du flux d'après les points : vers l'extérieur. */
function seedFlow(spec: DetailSpec): { axis: 'x' | 'y'; flow: FlowDirection } {
  const dx = spec.seeds.out[0] - spec.seeds.in[0];
  const dy = spec.seeds.out[1] - spec.seeds.in[1];
  if (spec.section === 'plan' || Math.abs(dx) >= Math.abs(dy)) return { axis: Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y', flow: 'horizontal' };
  return { axis: 'y', flow: dy > 0 ? 'up' : 'down' };
}

/** Dimensions d'une cavité : épaisseur d dans le sens du flux, largeur b en travers (m). */
function cavityDims(cells: number[], xs: number[], ys: number[], axis: 'x' | 'y') {
  const nx = xs.length - 1;
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const c of cells) {
    const i = c % nx;
    const j = (c - i) / nx;
    x0 = Math.min(x0, xs[i]);
    x1 = Math.max(x1, xs[i + 1]);
    y0 = Math.min(y0, ys[j]);
    y1 = Math.max(y1, ys[j + 1]);
  }
  const w = (x1 - x0) / 1000;
  const h = (y1 - y0) / 1000;
  return axis === 'x' ? { d: w, b: h } : { d: h, b: w };
}

/** Rsi d'une face intérieure selon sa normale (de la matière vers l'air). */
function rsiFor(spec: DetailSpec, nyv: number): number {
  if (spec.rsi !== undefined) return spec.rsi;
  if (spec.section === 'plan' || nyv === 0) return RS.si.horizontal;
  // air au-dessus de la matière (sol) : flux descendant ; air en dessous (plafond) : flux montant
  return nyv > 0 ? RS.si.down : RS.si.up;
}

export interface DetailOptions {
  grid?: Partial<GridOptions>;
  /** U des parois de part et d'autre données par une paroi type (clé → U) */
  constructionU?: (key: string) => number | undefined;
  /** ne pas calculer le facteur de température (Rsi 0,25) : plus rapide */
  skipCondensation?: boolean;
}

/** Calcule un détail : L2D, ψ (ou U équivalent), fRsi, champ de températures. */
export function computeDetail(spec: DetailSpec, lookup: MaterialLookup, opts: DetailOptions = {}): DetailResult {
  const prep = prepareDetail(spec, lookup, opts.grid);
  const { xs, ys, cellMat, materials, cavityCells } = prep;
  const missing = [...prep.missing];
  const warnings = [...prep.warnings];
  const records: CalcRecord[] = [];
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  const n = nx * ny;
  const eps = spec.emissivity ?? 0.9;
  const sf = seedFlow(spec);
  const cav = cavityCells.map((cells) => {
    const dims = cavityDims(cells, xs, ys, sf.axis);
    return { cells, axis: sf.axis, flow: sf.flow, ...dims, lambda: cavityLambda(dims.d, dims.b, sf.flow, [eps, eps]) };
  });
  const lambda = new Float64Array(n);
  const air = new Uint8Array(n);
  const fillLambda = () => {
    for (let k = 0; k < n; k++) {
      const m = cellMat[k];
      if (m >= 0) lambda[k] = materials[m].lambda;
      else if (m === -1) air[k] = 1;
      else if (m === -2) air[k] = 2;
      else lambda[k] = cav[-m - 3].lambda;
    }
  };
  fillLambda();
  const flanks = spec.flanks.map((f) => ({ ...f, Uused: f.U ?? (f.construction ? opts.constructionU?.(f.construction) : undefined) }));
  const empty = (): DetailResult => ({
    L2D: NaN,
    flanks,
    balance: NaN,
    iterations: 0,
    cells: n,
    grid: { xs, ys },
    cellMat,
    temps: new Float32Array(n).fill(NaN),
    materials,
    cavities: cav.map((c) => ({ lambda: c.lambda, d: c.d, b: c.b, flow: c.flow })),
    records,
    warnings,
    missing,
    quality: 'incomplete',
    verifyKeys: prep.verifyKeys,
  });
  if (missing.length) return empty();
  if (!cellMat.some((m) => m === -1) || !cellMat.some((m) => m === -2)) {
    missing.push('il faut de l’air intérieur et de l’air extérieur au contact du dessin');
    return empty();
  }
  const rse = spec.rse ?? RS.se;
  const pb = (rsiOf: (nxv: number, nyv: number) => number): FvProblem => ({ xs, ys, lambda, air, rsiOf, rse });
  const rsiCalc = (_nx: number, nyv: number) => rsiFor(spec, nyv);
  let sol = solveFv(pb(rsiCalc));
  // cavités : sens du flux réel (gradient moyen de température), puis nouveau calcul si λ change
  if (cav.length) {
    let changed = false;
    for (const c of cav) {
      let sx = 0, sy = 0, st = 0, sxx = 0, syy = 0, sxt = 0, syt = 0;
      const m = c.cells.length;
      for (const k of c.cells) {
        const i = k % nx;
        const j = (k - i) / nx;
        const x = (xs[i] + xs[i + 1]) / 2;
        const y = (ys[j] + ys[j + 1]) / 2;
        const t = sol.T[k];
        sx += x; sy += y; st += t; sxx += x * x; syy += y * y; sxt += x * t; syt += y * t;
      }
      const vx = sxx / m - (sx / m) ** 2;
      const vy = syy / m - (sy / m) ** 2;
      const gx = vx > 1e-9 ? (sxt / m - (sx / m) * (st / m)) / vx : 0;
      const gy = vy > 1e-9 ? (syt / m - (sy / m) * (st / m)) / vy : 0;
      if (gx === 0 && gy === 0) continue;
      const axis: 'x' | 'y' = Math.abs(gx) >= Math.abs(gy) ? 'x' : 'y';
      const flow: FlowDirection = spec.section === 'plan' || axis === 'x' ? 'horizontal' : gy < 0 ? 'up' : 'down';
      if (axis !== c.axis || flow !== c.flow) {
        const dims = cavityDims(c.cells, xs, ys, axis);
        Object.assign(c, { axis, flow, ...dims, lambda: cavityLambda(dims.d, dims.b, flow, [eps, eps]) });
        changed = true;
      }
    }
    if (changed) {
      fillLambda();
      sol = solveFv(pb(rsiCalc));
    }
  }
  if (sol.balance > 1e-6) warnings.push(`Bilan d’énergie imparfait : écart ${num(sol.balance * 100, 4)} %`);
  const L2D = sol.phiIn;
  const theta = spec.theta ?? { in: 20, out: -10 };
  const dT = theta.in - theta.out;
  const temps = new Float32Array(n);
  for (let k = 0; k < n; k++) temps[k] = Number.isNaN(sol.T[k]) ? NaN : theta.out + sol.T[k] * dT;

  const res: DetailResult = {
    L2D,
    flanks,
    balance: sol.balance,
    iterations: sol.iterations,
    cells: n,
    grid: { xs, ys },
    cellMat,
    temps,
    materials,
    cavities: cav.map((c) => ({ lambda: c.lambda, d: c.d, b: c.b, flow: c.flow })),
    records,
    warnings,
    missing,
    quality: warnings.some((w) => w.startsWith('λ à vérifier')) ? 'suggested' : 'ok',
    verifyKeys: prep.verifyKeys,
    fRsiCalc: sol.coldest?.f,
  };
  records.push({
    key: 'thermal.L2D',
    title: `Coefficient de couplage 2D — ${spec.name}`,
    clause: 'EN ISO 10211:2017 § 10 (calcul numérique)',
    formula: 'L2D = Φ / (θi − θe)',
    withValues: `L2D = ${num(L2D, 4)} W/mK (${n} cellules, bilan ${num(sol.balance * 100, 5)} %)`,
    result: L2D,
  });
  if (spec.kind === 'period') {
    const span = sf.axis === 'x' ? ys[ny] - ys[0] : xs[nx] - xs[0];
    const w = spec.periodWidth ?? span;
    res.periodWidth = w;
    res.Ueq = L2D / (w / 1000);
    records.push({
      key: 'thermal.Ueq',
      title: `U équivalent d’une période — ${spec.name}`,
      clause: 'EN ISO 10211:2017 / EN ISO 6946:2017 § 6.7.1 (calcul numérique)',
      formula: 'U = L2D / b',
      withValues: `U = ${num(L2D, 4)} / ${num(w / 1000, 3)} = ${num(res.Ueq, 3)} W/m²K`,
      result: res.Ueq,
    });
  } else {
    const withU = flanks.filter((f) => f.Uused !== undefined);
    if (withU.length < flanks.length) missing.push(...flanks.filter((f) => f.Uused === undefined).map((f) => `U de la paroi « ${f.name} »`));
    else {
      const sumE = withU.reduce((s, f) => s + (f.Uused as number) * (f.lengthExt / 1000), 0);
      res.psiE = L2D - sumE;
      const conv = spec.convention === 'internal' ? 'intérieures' : 'extérieures';
      records.push({
        key: 'thermal.psi',
        title: `ψ — ${spec.name}`,
        clause: 'EN ISO 10211:2017 § 10.3 (formule 19)',
        formula: 'ψ = L2D − Σ Uj · lj',
        withValues: `ψ = ${num(L2D, 4)} − (${withU.map((f) => `${num(f.Uused as number, 3)} × ${num(f.lengthExt / 1000, 3)}`).join(' + ')}) = ${num(res.psiE, 3)} W/mK (dimensions ${conv})`,
        result: res.psiE,
      });
      if (withU.every((f) => f.lengthInt !== undefined))
        res.psiI = L2D - withU.reduce((s, f) => s + (f.Uused as number) * ((f.lengthInt as number) / 1000), 0);
    }
  }
  // facteur de température : Rsi de condensation sur toutes les faces intérieures
  if (!opts.skipCondensation) {
    const rc = spec.rsiCondensation ?? RSI_CONDENSATION;
    const sc = solveFv(pb(() => rc));
    if (sc.coldest) {
      res.fRsi = sc.coldest.f;
      res.coldPoint = [sc.coldest.x, sc.coldest.y];
      res.thetaSiMin = theta.out + sc.coldest.f * dT;
      records.push({
        key: 'thermal.fRsi',
        title: `Facteur de température — ${spec.name}`,
        clause: RSI_CONDENSATION_SOURCE,
        formula: 'fRsi = (θsi,min − θe) / (θi − θe)',
        withValues: `fRsi = ${num(sc.coldest.f, 3)} (Rsi = ${num(rc, 2)}) ; θsi,min = ${num(theta.out, 1)} + ${num(sc.coldest.f, 3)} × ${num(dT, 1)} = ${num(res.thetaSiMin, 1)} °C`,
        result: sc.coldest.f,
      });
    }
  }
  if (missing.length) res.quality = 'incomplete';
  return res;
}

/** Couleur d'affichage par famille de matériau. */
export const FAMILY_COLOR: Record<MaterialFamily, string> = {
  insulation: '#f5d76e',
  steel: '#5b6b80',
  aluminium: '#9aa7b8',
  stainless: '#7b8794',
  timber: '#b07a45',
  board: '#d1a571',
  membrane: '#222222',
  glass: '#8fd3e8',
  air: '#e8f4fb',
  concrete: '#a3a3a3',
  polymer: '#6a5acd',
  other: '#c8a2c8',
};
