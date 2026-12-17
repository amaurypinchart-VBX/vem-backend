// Jonctions génériques (T16) : coupe 2D d'un pont thermique entre DEUX parois types quelconques (ossature bois,
// metal stud, béton, maçonnerie, CLT, panneau sandwich…), calculée par le moteur 2D existant (detail.ts, EN ISO 10211)
// → ψ en dimensions extérieures, fRsi ; + continuité de l'isolant (« crayon jaune ») et de l'étanchéité à l'air
// (« crayon rouge ») avec la liste des raccords à faire au montage. Pur (Worker et tests).
//
// Conventions (comme presets.ts) :
// - coupe en plan : x le long de la façade, y vers l'extérieur (face extérieure du mur en y = 0, intérieur y < 0) ;
// - coupe verticale : x vers l'intérieur (face extérieure du mur en x = 0), y vers le haut ;
// - chaque paroi = une pile de bandes mesurées depuis sa face extérieure (v ≥ 0 vers l'intérieur) ; la lame d'air
//   fortement ventilée est dessinée avec R = Rsi − Rse (Rse = Rsi, EN ISO 6946 § 6.9.4) et tout ce qui est au-delà
//   (bardage) est dessiné mais pas calculé (display « outside ») ; membranes minces = traits (résistance négligée) ;
// - ossature : un montant / une solive à la jonction puis tous les entraxes, coupure adiabatique à mi-entraxe, à
//   ≥ 1 m de la jonction (EN ISO 10211 § 5.2) ;
// - U des flancs = U équivalent d'une période droite de la même paroi calculée par le même moteur (mêmes Rsi / Rse,
//   même maillage) : ψ ne contient que l'effet de la jonction.
// Rien n'est inventé : un λ absent ⇒ `missing`.
import type { Construction, ConstructionLayer, Framing, MaterialFamily } from './types';
import type { DetailDisplay, DetailFlank, DetailRegion, DetailSpec, JunctionType, MaterialLookup } from './detail';
import { VOID, computeDetail, prepareDetail } from './detail';
import type { LayerResult } from './layers';
import { resolveLayer } from './layers';
import type { FlowDirection } from './surface';
import { RS, flowOf } from './surface';
import type { ThermalLibrary } from '../library/merge';
import { materialLookup } from '../library/merge';
import { num } from './records';

export type GenericJunctionKind =
  | 'corner-out'
  | 'corner-in'
  | 'wall-roof'
  | 'wall-floor-ground'
  | 'wall-floor-crawl'
  | 'wall-floor-outside'
  | 'wall-intermediate'
  | 'window-sill'
  | 'window-head'
  | 'window-jamb'
  | 'column-in-wall'
  | 'ridge'
  | 'roof-light';

export const GENERIC_JUNCTION_LABEL: Record<GenericJunctionKind, string> = {
  'corner-out': 'Angle sortant',
  'corner-in': 'Angle rentrant',
  'wall-roof': 'Mur ↔ toiture',
  'wall-floor-ground': 'Mur ↔ plancher sur terre-plein',
  'wall-floor-crawl': 'Mur ↔ plancher sur vide sanitaire',
  'wall-floor-outside': 'Mur ↔ plancher sur l’air extérieur',
  'wall-intermediate': 'Mur ↔ plancher intermédiaire',
  'window-sill': 'Fenêtre — appui',
  'window-head': 'Fenêtre — linteau',
  'window-jamb': 'Fenêtre — tableau',
  'column-in-wall': 'Poteau dans le mur',
  ridge: 'Faîtage (hall)',
  'roof-light': 'Bord de bande translucide (hall)',
};

/** Couche d'entrée : peut être marquée « étanche à l'air » (OSB scotché, plaque collée…). */
export type GenericLayer = ConstructionLayer & { airtight?: boolean };

export interface GenericWindowOptions {
  /** profondeur du dormant (mm, dans l'épaisseur du mur) */
  depth: number;
  /** W/m²K */
  Uf: number;
  Ug: number;
  /** largeur vue du dormant (mm) */
  frameWidth: number;
  /** position du dormant : contre la face extérieure, au milieu, contre la face intérieure, ou mm depuis la face extérieure */
  position: 'outer' | 'middle' | 'inner' | number;
  /** retour d'isolant sur le tableau extérieur (entre la face du mur et le dormant) */
  reveal?: { material: string; t: number };
}

export interface GenericColumnOptions {
  material: string;
  /** largeur le long du mur (mm) */
  b: number;
  /** profondeur dans l'épaisseur du mur (mm) */
  h: number;
  shape?: 'solid' | 'tube' | 'H';
  /** paroi du tube / semelles du H (mm) — obligatoire pour 'tube' et 'H' */
  t?: number;
  /** âme du H (mm), défaut = t */
  tw?: number;
  /** distance de la face extérieure du mur à la face extérieure du poteau (mm), défaut = face extérieure de la structure */
  offset?: number;
}

export interface GenericJunctionOptions {
  /** hauteur de mur disponible (mm) : les coupes verticales dessinent 1 m de mur, moins si le mur est plus court */
  wallHeight?: number;
  /** demi-largeur du plancher dans la coupe sur terre-plein (mm) = 0,5 B ; défaut 4 000 */
  floorWidth?: number;
  /** plancher sur terre-plein : λ du sol et U du plancher (EN ISO 13370, iso13370.ts) */
  ground?: { lambda?: number; Ug: number };
  window?: GenericWindowOptions;
  column?: GenericColumnOptions;
  /** plancher intermédiaire : la couche porteuse traverse l'isolant du mur (jusqu'à la face extérieure de la structure) ou s'arrête derrière */
  slab?: 'through' | 'inside';
  theta?: { in: number; out: number; rh?: number };
}

export interface GenericJunctionInput {
  wall: Construction;
  /** toiture / plancher / plancher intermédiaire / second mur (défaut = le mur) */
  other?: Construction;
  lib: ThermalLibrary;
  options?: GenericJunctionOptions;
}

export interface Raccord {
  kind: 'airtight' | 'wind' | 'insulation-gap';
  where: string;
  /** mètres de raccord par mètre de jonction */
  lengthPerM: number;
  note?: string;
}

export interface GenericJunctionResult {
  spec: DetailSpec;
  raccords: Raccord[];
  continuity: { insulation: 'continuous' | 'interrupted'; airtight: 'continuous' | 'raccord' | 'none'; notes: string[] };
  missing: string[];
  /** U des flancs utilisés (période droite calculée par le même moteur) */
  u: { wall?: number; other?: number };
}

// ─────────────────────────── pile de couches d'une paroi ───────────────────────────

export interface Band {
  /** indice de la couche dans la paroi (intérieur → extérieur) */
  index: number;
  /** distances depuis la face extérieure de référence (mm), d0 < d1 ; négatives = au-delà de la lame ventilée */
  d0: number;
  d1: number;
  t: number;
  /** λ utilisé (W/mK) */
  lambda?: number;
  /** λ imposé à la région (lame d'air, U déclaré…) ; sinon λ lu dans la bibliothèque */
  lambdaOverride?: number;
  material: string;
  name: string;
  role: ConstructionLayer['role'];
  family?: MaterialFamily;
  /** false = dessinée, pas calculée (au-delà de la lame d'air fortement ventilée) */
  calc: boolean;
  /** membrane mince : trait en d0 */
  membrane: boolean;
  insulation: boolean;
  airtight: boolean;
  skins?: Array<{ material: string; t: number }>;
}

export interface Stack {
  c: Construction;
  flow: FlowDirection;
  bands: Band[];
  /** épaisseur calculée (mm), de la face de référence à la face intérieure */
  T: number;
  /** épaisseur dessinée au-delà (bardage, mm) */
  Tout: number;
  framing?: { f: Framing; band: Band; lambda?: number; depth: number };
  /** isolant principal (couche à ossature isolée, sinon la plus résistante) */
  main?: Band;
  /** couche d'étanchéité à l'air (côté chaud) */
  airtight?: Band;
  /** pare-pluie / écran (côté froid de l'isolant) */
  wind?: Band;
  /** couche porteuse (dalle, voile, montants…) */
  structure?: Band;
  missing: string[];
  notes: string[];
}

/** λ au-dessous duquel un matériau prolonge le « crayon » de l'isolant (isolants, bois, panneaux bois). */
export const LAMBDA_PASS = 0.2;
const SOIL = 4000;
const GLAZING_T = 24;
const GLAZING_LEN = 200;
const MIN_FLANK = 1000;

const keyOf = (l: ConstructionLayer) => l.ref.product ?? l.ref.material ?? 'AIR';

/** Pile de couches d'une paroi type (bandes depuis la face extérieure) avec les rôles reconnus. */
export function constructionStack(c: Construction, lib: ThermalLibrary): Stack {
  const look = materialLookup(lib);
  const flow = flowOf(c.element === 'partition' ? 'wall' : c.element);
  const res: LayerResult[] = c.layers.map((l, i) => resolveLayer(l, i, lib, flow));
  const ventIdx = res.findIndex((l) => l.vent === 'ventilated');
  const lastCalc = ventIdx >= 0 ? ventIdx : res.length - 1;
  const missing: string[] = [];
  const notes: string[] = [];
  const bands: Band[] = [];
  const mk = (i: number, d0: number, d1: number, calc: boolean): Band => {
    const l = res[i];
    const cl = c.layers[i] as GenericLayer;
    const key = keyOf(cl);
    const info = cl.role === 'air' || cl.air ? { family: 'air' as MaterialFamily } : look(key);
    const membrane = l.how === 'neglected';
    const t = d1 - d0;
    let lambda: number | undefined;
    let lambdaOverride: number | undefined;
    if (i === ventIdx) {
      // lame fortement ventilée : R = Rsi − Rse ⇒ même U qu'avec Rse = Rsi (EN ISO 6946 § 6.9.4)
      lambdaOverride = t / 1000 / Math.max(1e-6, RS.si[flow] - RS.se);
      lambda = lambdaOverride;
    } else if (!membrane) {
      if (l.how === 'lambda') lambda = l.lambda;
      else if (l.R !== undefined && l.R > 0) {
        lambda = l.thickness / 1000 / l.R;
        lambdaOverride = lambda;
      }
      if (calc && !(lambda && lambda > 0)) missing.push(`${l.name} : λ inconnu${l.note ? ` (${l.note})` : ''}`);
    }
    if (l.vent === 'slightly') notes.push(`${l.name} : lame faiblement ventilée comptée non ventilée dans la coupe`);
    const p = cl.ref.product ? lib.products.get(cl.ref.product) : undefined;
    const skins = p?.kind === 'sandwich' ? (p.layers ?? []).filter((x) => x.role === 'skin' && x.material).map((x) => ({ material: x.material as string, t: x.thickness })) : undefined;
    return {
      index: i,
      d0,
      d1,
      t,
      lambda,
      lambdaOverride,
      material: key,
      name: l.name,
      role: cl.role,
      family: info?.family,
      calc,
      membrane,
      insulation: !membrane && (cl.role === 'insulation' || (p ? p.kind === 'insulation' || p.kind === 'sandwich' : info?.family === 'insulation')),
      airtight: false,
      ...(skins?.length ? { skins } : {}),
    };
  };
  let d = 0;
  for (let i = lastCalc; i >= 0; i--) {
    const t = res[i].how === 'neglected' ? 0 : c.layers[i].thickness;
    bands.push(mk(i, d, d + t, true));
    d += t;
  }
  const T = d;
  let e = 0;
  if (ventIdx >= 0)
    for (let i = ventIdx + 1; i < res.length; i++) {
      const t = c.layers[i].thickness;
      bands.push(mk(i, -(e + t), -e, false));
      e += t;
    }
  const calc = bands.filter((b) => b.calc && b.t > 0);
  // ossature
  let framing: Stack['framing'];
  if (c.framing) {
    const band = bands.find((b) => b.index === c.framing?.layer && b.calc);
    const fm = lib.materials.get(c.framing.material);
    if (!fm) missing.push(`matériau de l’ossature (${c.framing.material})`);
    else if (!fm.lambda) missing.push(`λ de l’ossature (${fm.name.fr})`);
    if (band) framing = { f: c.framing, band, lambda: fm?.lambda, depth: Math.min(c.framing.depth ?? band.t, band.t) };
    else missing.push('couche de l’ossature introuvable');
  }
  // isolant principal
  const rOf = (b: Band) => (b.lambda ? b.t / 1000 / b.lambda : 0);
  const insul = calc.filter((b) => b.insulation);
  const main = framing && framing.band.insulation ? framing.band : insul.reduce<Band | undefined>((a, b) => (!a || rOf(b) > rOf(a) ? b : a), undefined);
  // couche porteuse
  const structure =
    calc.find((b) => b.role === 'structure') ??
    (framing ? framing.band : undefined) ??
    calc.filter((b) => !b.insulation && !b.membrane && (b.lambda ?? 0) >= 0.5 && b.t >= 40).reduce<Band | undefined>((a, b) => (!a || (b.lambda ?? 0) * b.t > (a.lambda ?? 0) * a.t ? b : a), undefined);
  // étanchéité à l'air : couche marquée / pare-vapeur, sinon panneau sandwich, sinon béton côté chaud de l'isolant
  const warmOf = (list: Band[]) => list.reduce<Band | undefined>((a, b) => (!a || b.d0 > a.d0 ? b : a), undefined);
  const flagged = bands.filter((b) => b.calc && ((c.layers[b.index] as GenericLayer).airtight || b.role === 'vapour-barrier'));
  const panels = calc.filter((b) => b.skins?.length);
  const concrete = calc.filter((b) => b.family === 'concrete' && b.t >= 80 && (!main || b.d0 >= main.d0));
  // panneau côté chaud de l'isolant (OSB, contreplaqué, plaque de plâtre à joints scotchés) — comme la fiche des couches (T14)
  const boards = calc.filter((b) => b.family === 'board' && !b.membrane && (!main || b.d0 >= main.d1 - 1e-6));
  const airtight = warmOf(flagged) ?? warmOf(panels) ?? warmOf(concrete) ?? warmOf(boards);
  if (airtight) airtight.airtight = true;
  const wind = bands.find((b) => b.calc && (b.material === 'PARE-PLUIE' || (b.role === 'membrane' && main !== undefined && b.d1 <= main.d0)));
  return { c, flow, bands, T, Tout: e, framing, main, airtight, wind, structure, missing, notes };
}

// ─────────────────────────── dessin ───────────────────────────

type Pt = [number, number];
type MapFn = (u: number, v: number) => Pt;

/** Repères (u le long de la paroi, v profondeur depuis la face extérieure) → (x, y) du dessin. */
const PLAN: MapFn = (u, v) => [u, -v];

class Draw {
  regions: DetailRegion[] = [];
  display: DetailDisplay[] = [];
  private n = 0;
  constructor(private readonly prefix: string) {}
  rect(map: MapFn, u0: number, u1: number, v0: number, v1: number, material: string, name: string, lambda?: number, framing = false): void {
    if (Math.abs(u1 - u0) < 1e-9 || Math.abs(v1 - v0) < 1e-9) return;
    const a = map(u0, v0);
    const b = map(u1, v1);
    this.regions.push({
      id: `${framing ? 'fr-' : ''}${this.prefix}${++this.n}`,
      name,
      rect: { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) },
      material,
      ...(lambda !== undefined ? { lambda } : {}),
      from: 'preset',
    });
  }
  poly(map: MapFn, pts: Pt[], material: string, name: string, lambda?: number): void {
    if (pts.length < 3) return;
    this.regions.push({ id: `${this.prefix}${++this.n}`, name, poly: pts.map((p) => map(p[0], p[1])), material, ...(lambda !== undefined ? { lambda } : {}), from: 'preset' });
  }
  line(map: MapFn, pts: Pt[], b: Band): void {
    this.display.push({ name: b.name, material: b.material, line: pts.map((p) => map(p[0], p[1])), style: b.role === 'vapour-barrier' ? 'vapour' : 'membrane' });
  }
  outside(map: MapFn, u0: number, u1: number, v0: number, v1: number, b: Band): void {
    const a = map(u0, v0);
    const c = map(u1, v1);
    this.display.push({ name: `${b.name} (dessiné, hors calcul)`, material: b.material, rect: { x: Math.min(a[0], c[0]), y: Math.min(a[1], c[1]), w: Math.abs(c[0] - a[0]), h: Math.abs(c[1] - a[1]) }, style: 'outside' });
  }
  /** une bande calculée (et ses peaux de panneau sandwich) */
  band(map: MapFn, b: Band, u0: number, u1: number, label = b.name): void {
    if (b.t <= 0) return;
    this.rect(map, u0, u1, b.d0, b.d1, b.material, label, b.lambdaOverride);
    for (const [k, s] of (b.skins ?? []).entries()) {
      const outer = k === 0;
      this.rect(map, u0, u1, outer ? b.d0 : b.d1 - s.t, outer ? b.d0 + s.t : b.d1, s.material, `${label} — peau`);
    }
  }
  /** montant / solive en coupe (centre c le long de u) */
  stud(map: MapFn, st: Stack, c: number, label: string): void {
    const fr = st.framing;
    if (!fr) return;
    const { f, band, depth } = fr;
    const u0 = c - f.width / 2;
    const u1 = c + f.width / 2;
    const v0 = band.d0;
    const v1 = band.d0 + depth;
    const name = `${f.name ?? 'Ossature'} — ${label}`;
    const shape = f.shape ?? (f.wall ? 'tube' : 'solid');
    if (shape === 'solid' || !f.wall) this.rect(map, u0, u1, v0, v1, f.material, name, undefined, true);
    else if (shape === 'tube') {
      this.rect(map, u0, u1, v0, v1, f.material, name, undefined, true);
      this.rect(map, u0 + f.wall, u1 - f.wall, v0 + f.wall, v1 - f.wall, VOID, `${name} — intérieur`, undefined, true);
    } else {
      // profil C : semelles le long de la paroi, âme en travers
      this.rect(map, u0, u1, v0, v0 + f.wall, f.material, `${name} (semelle)`, undefined, true);
      this.rect(map, u0, u1, v1 - f.wall, v1, f.material, `${name} (semelle)`, undefined, true);
      this.rect(map, u0, u0 + f.wall, v0, v1, f.material, `${name} (âme)`, undefined, true);
    }
  }
  /** paroi droite entre u0 et u1 : bandes calculées, membranes, bardage dessiné */
  straight(map: MapFn, st: Stack, u0: number, u1: number, label: string, only?: (b: Band) => boolean): void {
    for (const b of st.bands) {
      if (only && !only(b)) continue;
      if (!b.calc) this.outside(map, u0, u1, b.d0, b.d1, b);
      else if (b.membrane)
        this.line(map, [
          [u0, b.d0],
          [u1, b.d0],
        ], b);
      else this.band(map, b, u0, u1, `${b.name} (${label})`);
    }
  }
}

/** Centres des montants depuis `start` (un contre la jonction puis tous les entraxes) et fin de la coupe à mi-entraxe, ≥ minLen. */
function studRun(st: Stack, start: number, minLen: number): { centres: number[]; end: number } {
  const f = st.framing?.f;
  if (!f) return { centres: [], end: Math.max(minLen, start + 1) };
  const centres: number[] = [];
  let c = start + f.width / 2;
  centres.push(c);
  while (c + f.spacing / 2 < minLen) {
    c += f.spacing;
    centres.push(c);
  }
  return { centres, end: c + f.spacing / 2 };
}

/** Polygone (u, v) d'une bande [a0, a1] d'un mur d'angle sortant, onglet à 45° (le mur dont la face extérieure est la plus proche l'emporte). */
function cornerOut(a0: number, a1: number, other: number, L: number): Pt[] {
  const pts: Pt[] = [
    [L, a0],
    [L, a1],
  ];
  if (a1 > other) {
    pts.push([other, a1]);
    pts.push(a0 < other ? [other, other] : [other, a0]);
  } else pts.push([a1, a1]);
  if (a0 < other) pts.push([a0, a0]);
  return pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
}

/** Polygone (u, v) d'une bande d'un mur d'angle rentrant (le mur le plus profond l'emporte). */
function cornerIn(a0: number, a1: number, L: number): Pt[] {
  return [
    [L, a0],
    [L, a1],
    [-a1, a1],
    [-a0, a0],
  ];
}

// ─────────────────────────── U des flancs ───────────────────────────

/** U équivalent d'une période droite de la paroi, calculé par le même moteur (coupe en plan pour un mur, verticale sinon). */
export function stackU(st: Stack, orient: 'wall' | 'roof' | 'floor', lookup: MaterialLookup): number | undefined {
  if (st.missing.length || !st.bands.some((b) => b.calc && b.t > 0)) return undefined;
  const P = st.framing ? st.framing.f.spacing : MIN_FLANK;
  const map: MapFn = orient === 'wall' ? PLAN : orient === 'roof' ? (u, v) => [u, st.T - v] : (u, v) => [u, -st.T + v];
  const dr = new Draw('p');
  dr.straight(map, st, -P / 2, P / 2, 'période', (b) => b.calc);
  if (st.framing) dr.stud(map, st, 0, 'période');
  const seeds: DetailSpec['seeds'] =
    orient === 'wall' ? { in: [0, -(st.T + 200)], out: [0, 200] } : orient === 'roof' ? { in: [0, -200], out: [0, st.T + 200] } : { in: [0, 200], out: [0, -st.T - 200] };
  const spec: DetailSpec = { key: 'periode', name: 'période', kind: 'period', section: orient === 'wall' ? 'plan' : 'vertical', regions: dr.regions, seeds, flanks: [], convention: 'external', periodWidth: P };
  try {
    const d = computeDetail(spec, lookup, { skipCondensation: true });
    return d.quality === 'incomplete' ? undefined : d.Ueq;
  } catch {
    return undefined;
  }
}

// ─────────────────────────── continuité de l'isolant ───────────────────────────

/**
 * Un chemin de cellules « isolantes » (λ ≤ LAMBDA_PASS, cavités fermées, ossature des parois — déjà comptée dans le U
 * des flancs) relie-t-il les points a et b ? Vérification sur la grille du détail (remplissage 4-connexe).
 */
export function insulationPath(spec: DetailSpec, lookup: MaterialLookup, a: Pt, b: Pt): boolean {
  const check: DetailSpec = { ...spec, regions: spec.regions.map((r) => (r.id.startsWith('fr-') && r.material !== VOID ? { ...r, material: 'OSSATURE-CONTROLE', lambda: 0.1 } : r)) };
  const prep = prepareDetail(check, lookup, { near: 5, max: 60, ratio: 1.5 });
  const { xs, ys, cellMat, materials } = prep;
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  const pass = (k: number) => {
    const m = cellMat[k];
    if (m >= 0) return materials[m].lambda <= LAMBDA_PASS;
    return m <= -3;
  };
  const cellAt = (p: Pt) => {
    let i = 0;
    while (i < nx - 1 && xs[i + 1] < p[0]) i++;
    let j = 0;
    while (j < ny - 1 && ys[j + 1] < p[1]) j++;
    return j * nx + i;
  };
  const s = cellAt(a);
  const t = cellAt(b);
  if (!pass(s) || !pass(t)) return false;
  const seen = new Uint8Array(nx * ny);
  const stack = [s];
  seen[s] = 1;
  while (stack.length) {
    const k = stack.pop() as number;
    if (k === t) return true;
    const i = k % nx;
    const j = (k - i) / nx;
    for (const q of [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, j > 0 ? k - nx : -1, j < ny - 1 ? k + nx : -1])
      if (q >= 0 && !seen[q] && pass(q)) {
        seen[q] = 1;
        stack.push(q);
      }
  }
  return false;
}

// ─────────────────────────── générateur ───────────────────────────

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

const JUNCTION_TYPE: Record<GenericJunctionKind, JunctionType> = {
  'corner-out': 'corner-out',
  'corner-in': 'corner-in',
  'wall-roof': 'roof-edge',
  'wall-floor-ground': 'floor-edge',
  'wall-floor-crawl': 'floor-edge',
  'wall-floor-outside': 'floor-edge',
  'wall-intermediate': 'stack-edge',
  'window-sill': 'opening-sill',
  'window-head': 'opening-head',
  'window-jamb': 'opening-jamb',
  'column-in-wall': 'custom',
  ridge: 'custom',
  'roof-light': 'custom',
};

const mid = (b: Band | undefined) => (b ? (b.d0 + b.d1) / 2 : NaN);

/** Coupe 2D d'une jonction entre deux parois types quelconques. */
export function genericJunction(kind: GenericJunctionKind, input: GenericJunctionInput): GenericJunctionResult {
  const { lib } = input;
  const opts = input.options ?? {};
  const look = materialLookup(lib);
  const W = constructionStack(input.wall, lib);
  const isWallPair = kind === 'corner-out' || kind === 'corner-in';
  const needsOther = kind === 'wall-roof' || kind.startsWith('wall-floor') || kind === 'wall-intermediate';
  const O = input.other ? constructionStack(input.other, lib) : isWallPair ? W : undefined;
  const missing: string[] = [...W.missing.map((m) => `Mur : ${m}`)];
  if (O && O !== W) missing.push(...O.missing.map((m) => `${input.other?.name ?? 'Autre paroi'} : ${m}`));
  if (needsOther && !O) missing.push(`${kind === 'wall-roof' ? 'toiture' : 'plancher'} à choisir`);
  const notes: string[] = [...W.notes, ...(O && O !== W ? O.notes : [])];
  const raccords: Raccord[] = [];
  const dr = new Draw('g');
  const theta = opts.theta ?? { in: 20, out: -8, rh: 0.6 };
  // coupe verticale : 1 m de mur dessiné (EN ISO 10211 § 5.2), moins si le mur est plus court
  const Hw = Math.max(300, Math.min(opts.wallHeight ?? MIN_FLANK, MIN_FLANK));
  const uW = stackU(W, 'wall', look);
  const orientO: 'wall' | 'roof' | 'floor' = O?.c.element === 'roof' ? 'roof' : O?.c.element === 'floor' ? 'floor' : 'wall';
  const uO = O === W ? uW : O && kind !== 'wall-intermediate' && kind !== 'wall-floor-ground' ? stackU(O, orientO, look) : undefined;
  let section: DetailSpec['section'] = 'vertical';
  let seeds: DetailSpec['seeds'] = { in: [0, 0], out: [0, 0] };
  let flanks: DetailFlank[] = [];
  let focus: DetailSpec['focus'];
  let mesh: DetailSpec['mesh'];
  let insulation: GenericJunctionResult['continuity']['insulation'] = 'continuous';
  let airtight: GenericJunctionResult['continuity']['airtight'] = 'none';
  let pathPts: [Pt, Pt] | null = null;
  const noIns = (st: Stack, what: string) => {
    if (!st.main) {
      notes.push(`pas d’isolant reconnu dans ${what}`);
      return true;
    }
    return false;
  };
  const sameMembrane = (a: Stack, b: Stack) => a === b || (a.c.key === b.c.key && a.airtight?.membrane === true);
  const airtightRaccord = (a: Stack, b: Stack | undefined, where: string, lengthPerM = 1) => {
    if (!a.airtight || !b?.airtight) {
      airtight = 'none';
      notes.push(`couche d’étanchéité à l’air non identifiée dans ${!a.airtight ? `« ${a.c.name} »` : `« ${b?.c.name ?? '?'} »`} (pare-vapeur, panneau scotché ou béton à marquer)`);
      return;
    }
    airtight = 'raccord';
    raccords.push({ kind: 'airtight', where, lengthPerM, note: `${a.airtight.name} ↔ ${b.airtight.name}` });
  };

  if (kind === 'corner-out' || kind === 'corner-in') {
    section = 'plan';
    const A = W;
    const B = O as Stack;
    const mapA: MapFn = PLAN;
    const mapB: MapFn = kind === 'corner-out' ? (u, v) => [v, -u] : (u, v) => [-v, u];
    const startA = kind === 'corner-out' ? B.T : 0;
    const startB = kind === 'corner-out' ? A.T : 0;
    const runA = studRun(A, startA, startA + MIN_FLANK);
    const runB = studRun(B, startB, startB + MIN_FLANK);
    const LA = runA.end;
    const LB = runB.end;
    const side = (st: Stack, map: MapFn, other: Stack, L: number, run: { centres: number[] }, label: string) => {
      for (const b of st.bands) {
        if (!b.calc) {
          dr.outside(map, kind === 'corner-out' ? b.d0 : -b.d0, L, b.d0, b.d1, b);
          continue;
        }
        if (b.membrane) {
          const u0 = kind === 'corner-out' ? Math.min(Math.max(b.d0, 0), other.T) : -b.d0;
          dr.line(map, [
            [L, b.d0],
            [u0, b.d0],
          ], b);
          continue;
        }
        if (b.t <= 0) continue;
        const pts = kind === 'corner-out' ? cornerOut(b.d0, b.d1, other.T, L) : cornerIn(b.d0, b.d1, L);
        dr.poly(map, pts, b.material, `${b.name} (${label})`, b.lambdaOverride);
        for (const [k, s] of (b.skins ?? []).entries()) {
          const v0 = k === 0 ? b.d0 : b.d1 - s.t;
          const v1 = k === 0 ? b.d0 + s.t : b.d1;
          dr.poly(map, kind === 'corner-out' ? cornerOut(v0, v1, other.T, L) : cornerIn(v0, v1, L), s.material, `${b.name} — peau (${label})`);
        }
      }
      for (const c of run.centres) dr.stud(map, st, c, label);
    };
    side(A, mapA, B, LA, runA, 'mur A');
    side(B, mapB, A, LB, runB, 'mur B');
    const tout = Math.max(A.Tout, B.Tout);
    if (kind === 'corner-out') {
      seeds = { in: [(B.T + LA) / 2, -(A.T + LB) / 2], out: [-(tout + 60), tout + 60] };
      flanks = [
        { name: 'Mur A', U: uW, lengthExt: LA, lengthInt: LA - B.T },
        { name: 'Mur B', U: uO, lengthExt: LB, lengthInt: LB - A.T },
      ];
      focus = [-(tout + 100), -(Math.max(A.T, B.T) + 400), Math.max(A.T, B.T) + 400, tout + 100];
    } else {
      seeds = { in: [-(B.T + 300), -(A.T + 300)], out: [tout + 100, tout + 100] };
      flanks = [
        { name: 'Mur A', U: uW, lengthExt: LA, lengthInt: LA + B.T },
        { name: 'Mur B', U: uO, lengthExt: LB, lengthInt: LB + A.T },
      ];
      focus = [-(Math.max(A.T, B.T) + 400), -(Math.max(A.T, B.T) + 400), tout + 300, tout + 300];
    }
    if (!noIns(A, 'le mur A') && !noIns(B, 'le mur B')) pathPts = [mapA(LA - 40, mid(A.main)), mapB(LB - 40, mid(B.main))];
    else insulation = 'interrupted';
    if (A.airtight && B.airtight && sameMembrane(A, B)) airtight = 'continuous';
    else airtightRaccord(A, B, A.airtight?.membrane ? 'Angle : membrane d’étanchéité à l’air continue ou raccordée au ruban' : 'Angle : joint des panneaux d’étanchéité à l’air (ruban)');
  } else if (kind === 'column-in-wall') {
    section = 'plan';
    const col = opts.column;
    if (!col) missing.push('poteau : matériau et dimensions (options.column)');
    const run = studRun(W, (W.framing?.f.spacing ?? 0) - (W.framing?.f.width ?? 0) / 2, MIN_FLANK);
    const L = W.framing ? run.end : MIN_FLANK;
    dr.straight(PLAN, W, -L, L, 'mur');
    for (const c of run.centres) {
      dr.stud(PLAN, W, c, 'mur');
      dr.stud(PLAN, W, -c, 'mur');
    }
    let h = 0;
    let off = 0;
    if (col) {
      off = col.offset ?? W.structure?.d0 ?? 0;
      h = col.h;
      const cm = lib.materials.get(col.material);
      if (!cm?.lambda) missing.push(`λ du poteau (${col.material})`);
      const shape = col.shape ?? 'solid';
      const u0 = -col.b / 2;
      const u1 = col.b / 2;
      const name = `Poteau ${cm?.name.fr ?? col.material} ${num(col.b, 0)} × ${num(col.h, 0)}`;
      if (shape === 'solid') dr.rect(PLAN, u0, u1, off, off + h, col.material, name);
      else if (!col.t) missing.push(`épaisseur de paroi du poteau ${shape === 'tube' ? 'tube' : 'H'} (options.column.t)`);
      else if (shape === 'tube') {
        dr.rect(PLAN, u0, u1, off, off + h, col.material, name);
        dr.rect(PLAN, u0 + col.t, u1 - col.t, off + col.t, off + h - col.t, VOID, `${name} — intérieur`);
      } else {
        const tw = col.tw ?? col.t;
        dr.rect(PLAN, u0, u1, off, off + col.t, col.material, `${name} (semelle)`);
        dr.rect(PLAN, u0, u1, off + h - col.t, off + h, col.material, `${name} (semelle)`);
        dr.rect(PLAN, -tw / 2, tw / 2, off + col.t, off + h - col.t, col.material, `${name} (âme)`);
      }
    }
    seeds = { in: [0, -(Math.max(W.T, off + h) + 200)], out: [0, W.Tout + 100] };
    flanks = [{ name: 'Mur', U: uW, lengthExt: 2 * L, lengthInt: 2 * L }];
    focus = [-Math.max(400, (col?.b ?? 0) + 200), -(Math.max(W.T, off + h) + 150), Math.max(400, (col?.b ?? 0) + 200), W.Tout + 100];
    if (!noIns(W, 'le mur')) pathPts = [PLAN(-L + 40, mid(W.main)), PLAN(L - 40, mid(W.main))];
    else insulation = 'interrupted';
    if (W.airtight && col && W.airtight.d0 >= off && W.airtight.d0 <= off + h) {
      airtight = 'raccord';
      raccords.push({ kind: 'airtight', where: 'Autour du poteau (des deux côtés) : raccord de la couche d’étanchéité à l’air sur le poteau', lengthPerM: 2, note: W.airtight.name });
    } else airtight = W.airtight ? 'continuous' : 'none';
  } else if (kind === 'wall-roof' && O) {
    // toiture posée sur le mur ; ses couches intérieures (sous l'isolant) partent de la face intérieure du mur
    const Rin = O.main ? O.T - O.main.d1 : 0;
    const mapW: MapFn = (u, v) => [v, u];
    const mapR: MapFn = (u, v) => [u, O.T - v];
    const runR = studRun(O, 0, W.T + MIN_FLANK);
    const Lr = O.framing ? runR.end : W.T + MIN_FLANK;
    dr.straight(mapW, W, -Hw, Rin, 'mur');
    for (const b of W.bands) if (!b.calc) dr.outside(mapW, Rin, O.T + O.Tout, b.d0, b.d1, b);
    for (const b of O.bands) {
      const inner = O.main !== undefined && b.d0 >= O.main.d1 - 1e-9;
      if (!b.calc) dr.outside(mapR, -W.Tout, Lr, b.d0, b.d1, b);
      else if (b.membrane)
        dr.line(mapR, [
          [inner ? W.T : 0, b.d0],
          [Lr, b.d0],
        ], b);
      else dr.band(mapR, b, inner ? W.T : 0, Lr, `${b.name} (toiture)`);
    }
    for (const c of runR.centres) dr.stud(mapR, O, c, 'toiture');
    if (W.framing) {
      const f = W.framing;
      dr.rect(mapW, Rin - f.f.width, Rin, f.band.d0, f.band.d0 + f.depth, f.f.material, `${f.f.name ?? 'Ossature'} — lisse haute`, undefined, true);
      notes.push('mur à montants : coupe entre deux montants (lisse haute dessinée), U du mur = moyenne de la période');
    }
    seeds = { in: [W.T + 300, -300], out: [-(W.Tout + 60), O.T + O.Tout + 60] };
    flanks = [
      { name: 'Mur', U: uW, lengthExt: Hw + O.T, lengthInt: Hw },
      { name: 'Toiture', U: uO, lengthExt: Lr, lengthInt: Lr - W.T },
    ];
    focus = [-(W.Tout + 150), -400, W.T + 600, O.T + O.Tout + 150];
    if (!noIns(W, 'le mur') && !noIns(O, 'la toiture')) pathPts = [mapW(-Hw + 40, mid(W.main)), mapR(Lr - 40, mid(O.main))];
    else insulation = 'interrupted';
    airtightRaccord(W, O, 'Raccord intérieur mur ↔ toiture (couche étanche à l’air du mur sur celle de la toiture)');
    if (W.wind && O.wind) raccords.push({ kind: 'wind', where: 'Raccord extérieur pare-pluie du mur ↔ écran de toiture', lengthPerM: 1 });
  } else if ((kind === 'wall-floor-outside' || kind === 'wall-floor-crawl') && O) {
    const Fin = O.main ? O.T - O.main.d1 : 0;
    const mapW: MapFn = (u, v) => [v, u];
    const mapF: MapFn = (u, v) => [u, -O.T + v];
    const runF = studRun(O, 0, W.T + MIN_FLANK);
    const Lf = O.framing ? runF.end : W.T + MIN_FLANK;
    dr.straight(mapW, W, -Fin, Hw, 'mur');
    for (const b of W.bands) if (!b.calc) dr.outside(mapW, -O.T - O.Tout, -Fin, b.d0, b.d1, b);
    for (const b of O.bands) {
      const inner = O.main !== undefined && b.d0 >= O.main.d1 - 1e-9;
      if (!b.calc) dr.outside(mapF, -W.Tout, Lf, b.d0, b.d1, b);
      else if (b.membrane)
        dr.line(mapF, [
          [inner ? W.T : 0, b.d0],
          [Lf, b.d0],
        ], b);
      else dr.band(mapF, b, inner ? W.T : 0, Lf, `${b.name} (plancher)`);
    }
    for (const c of runF.centres) dr.stud(mapF, O, c, 'plancher');
    if (W.framing) {
      const f = W.framing;
      dr.rect(mapW, -Fin, -Fin + f.f.width, f.band.d0, f.band.d0 + f.depth, f.f.material, `${f.f.name ?? 'Ossature'} — lisse basse`, undefined, true);
      notes.push('mur à montants : coupe entre deux montants (lisse basse dessinée), U du mur = moyenne de la période');
    }
    if (kind === 'wall-floor-crawl') notes.push('vide sanitaire compté comme l’air extérieur dans la coupe (prudent) ; U du plancher par EN ISO 13370 dans le bilan');
    seeds = { in: [W.T + 300, 300], out: [-(W.Tout + 60), -O.T - O.Tout - 60] };
    flanks = [
      { name: 'Mur', U: uW, lengthExt: Hw + O.T, lengthInt: Hw },
      { name: 'Plancher', U: uO, lengthExt: Lf, lengthInt: Lf - W.T },
    ];
    focus = [-(W.Tout + 150), -(O.T + O.Tout + 150), W.T + 600, 400];
    if (!noIns(W, 'le mur') && !noIns(O, 'le plancher')) pathPts = [mapW(Hw - 40, mid(W.main)), mapF(Lf - 40, mid(O.main))];
    else insulation = 'interrupted';
    airtightRaccord(W, O, 'Raccord intérieur mur ↔ plancher (couche étanche à l’air du mur sur celle du plancher)');
    if (W.wind && O.wind) raccords.push({ kind: 'wind', where: 'Raccord pare-pluie du mur ↔ pare-vent sous le plancher', lengthPerM: 1 });
  } else if (kind === 'wall-floor-ground' && O) {
    const Lf = Math.max(W.T + MIN_FLANK, opts.floorWidth ?? 4000);
    const lambdaG = opts.ground?.lambda ?? 2.0;
    const Ug = opts.ground?.Ug;
    if (Ug === undefined) missing.push('U du plancher sur terre-plein (EN ISO 13370 : options.ground.Ug)');
    const mapW: MapFn = (u, v) => [v, u];
    const mapF: MapFn = (u, v) => [u, -O.T + v];
    dr.straight(mapW, W, -O.T, Hw, 'mur');
    for (const b of O.bands) {
      if (!b.calc) dr.outside(mapF, W.T, Lf, b.d0, b.d1, b);
      else if (b.membrane)
        dr.line(mapF, [
          [W.T, b.d0],
          [Lf, b.d0],
        ], b);
      else dr.band(mapF, b, W.T, Lf, `${b.name} (plancher)`);
    }
    const runF = studRun(O, W.T, W.T + MIN_FLANK);
    if (O.framing) for (const c of runF.centres) if (c < Lf) dr.stud(mapF, O, c, 'plancher');
    // sol : 4 m sous le plancher et 4 m devant le mur (EN ISO 10211 demande davantage : voir la note)
    const soilBottom = -O.T - O.Tout - SOIL;
    dr.rect((u, v) => [u, v], -SOIL, Lf, soilBottom, -O.T - O.Tout, 'SOL', `Sol (λ ${num(lambdaG, 1)})`, lambdaG);
    mesh = { max: 150, ratio: 1.35 };
    seeds = { in: [W.T + 300, 300], out: [-(W.Tout + 300), 300] };
    flanks = [
      { name: 'Mur', U: uW, lengthExt: Hw + O.T, lengthInt: Hw },
      { name: 'Plancher sur terre-plein (U EN ISO 13370)', U: Ug, lengthExt: Lf, lengthInt: Lf - W.T },
    ];
    focus = [-(W.Tout + 600), -(O.T + 800), W.T + 800, 500];
    notes.push(
      `sol modélisé sur ${num(SOIL / 1000, 0)} m de profondeur et ${num(SOIL / 1000, 0)} m devant le mur, maillage plus grossier (EN ISO 10211 § 5.2 demande 2,5 B et 20 m : écart à vérifier)`,
      `ψg = L2D − hw · Uw − 0,5 B · Ug (EN ISO 13370 / EN ISO 10211) avec 0,5 B = ${num(Lf / 1000, 2)} m`,
    );
    if (!noIns(W, 'le mur') && !noIns(O, 'le plancher')) pathPts = [mapW(Hw - 40, mid(W.main)), mapF(Lf - 40, mid(O.main))];
    else insulation = 'interrupted';
    airtightRaccord(W, O, 'Raccord intérieur mur ↔ dalle / plancher bas');
  } else if (kind === 'wall-intermediate' && O) {
    const mapW: MapFn = (u, v) => [v, u];
    const mapF: MapFn = (u, v) => [u, v];
    const Lf = W.T + MIN_FLANK;
    const wantThrough = opts.slab ?? (O.structure?.family === 'concrete' ? 'through' : 'inside');
    const xs = W.structure?.d0;
    const through = wantThrough === 'through' && xs !== undefined && O.structure !== undefined;
    if (wantThrough === 'through' && !through) notes.push('plancher « traversant » demandé mais structure du mur ou du plancher non reconnue : plancher arrêté derrière le mur');
    const s0 = O.structure?.d0 ?? 0;
    const s1 = O.structure?.d1 ?? 0;
    for (const b of W.bands) {
      if (!b.calc) {
        dr.outside(mapW, -Hw, O.T + Hw, b.d0, b.d1, b);
        continue;
      }
      const cut = through && b.d0 >= (xs as number) - 1e-9;
      if (b.membrane) {
        if (cut) {
          dr.line(mapW, [
            [-Hw, b.d0],
            [s0, b.d0],
          ], b);
          dr.line(mapW, [
            [s1, b.d0],
            [O.T + Hw, b.d0],
          ], b);
        } else
          dr.line(mapW, [
            [-Hw, b.d0],
            [O.T + Hw, b.d0],
          ], b);
        continue;
      }
      if (cut) {
        dr.band(mapW, b, -Hw, s0, `${b.name} (mur du bas)`);
        dr.band(mapW, b, s1, O.T + Hw, `${b.name} (mur du haut)`);
      } else dr.band(mapW, b, -Hw, O.T + Hw, `${b.name} (mur)`);
    }
    for (const b of O.bands) {
      if (!b.calc || b.membrane) continue;
      const isStruct = through && b === O.structure;
      dr.band(mapF, b, isStruct ? (xs as number) : W.T, Lf, `${b.name} (plancher)`);
    }
    if (O.framing) for (const c of studRun(O, W.T, W.T + MIN_FLANK).centres) if (c < Lf) dr.stud(mapF, O, c, 'plancher');
    seeds = { in: [W.T + 300, -300], inMore: [[W.T + 300, O.T + 300]], out: [-(W.Tout + 60), O.T / 2] };
    flanks = [{ name: 'Mur (étage du bas + étage du haut)', U: uW, lengthExt: 2 * Hw + O.T, lengthInt: 2 * Hw }];
    focus = [-(W.Tout + 150), -400, W.T + 600, O.T + 400];
    if (!noIns(W, 'le mur')) pathPts = [mapW(-Hw + 40, mid(W.main)), mapW(O.T + Hw - 40, mid(W.main))];
    else insulation = 'interrupted';
    if (through) notes.push(`plancher traversant : sa couche porteuse va jusqu’à la face extérieure de la structure du mur (${num(xs as number, 0)} mm de la face extérieure)`);
    if (W.airtight && through && W.airtight.d0 >= (xs as number) - 1e-9) {
      airtight = 'raccord';
      raccords.push({ kind: 'airtight', where: 'Couche étanche à l’air du mur interrompue par le plancher : raccord en sous-face et sur le plancher', lengthPerM: 2, note: W.airtight.name });
    } else airtight = W.airtight ? 'continuous' : 'none';
  } else if (kind === 'window-jamb' || kind === 'window-head' || kind === 'window-sill') {
    section = kind === 'window-jamb' ? 'plan' : 'vertical';
    const map: MapFn = kind === 'window-jamb' ? PLAN : kind === 'window-head' ? (u, v) => [v, u] : (u, v) => [v, -u];
    const w = opts.window;
    if (!w) missing.push('fenêtre : profondeur, largeur du dormant, Uf, Ug, position (options.window)');
    const run = studRun(W, 0, MIN_FLANK);
    const Lw = W.framing ? run.end : MIN_FLANK;
    dr.straight(map, W, 0, Lw, 'mur');
    for (const c of run.centres) dr.stud(map, W, c, 'mur');
    let p = 0;
    let df = 0;
    let bf = 0;
    if (w) {
      df = w.depth;
      bf = w.frameWidth;
      p = w.position === 'outer' ? 0 : w.position === 'inner' ? Math.max(0, W.T - df) : w.position === 'middle' ? Math.max(0, (W.T - df) / 2) : w.position;
      const rf = 1 / w.Uf - RS.si.horizontal - RS.se;
      const rg = 1 / w.Ug - RS.si.horizontal - RS.se;
      if (!(rf > 0)) missing.push(`Uf ${num(w.Uf, 2)} trop élevé pour un dormant (1/Uf ≤ Rsi + Rse)`);
      if (!(rg > 0)) missing.push(`Ug ${num(w.Ug, 2)} trop élevé pour un vitrage (1/Ug ≤ Rsi + Rse)`);
      if (rf > 0) dr.rect(map, -bf, 0, p, p + df, 'DORMANT', `Dormant (λ équivalent de Uf ${num(w.Uf, 2)})`, df / 1000 / rf);
      if (rg > 0) dr.rect(map, -bf - GLAZING_LEN, -bf, p + df / 2 - GLAZING_T / 2, p + df / 2 + GLAZING_T / 2, 'VERRE', `Vitrage (λ équivalent de Ug ${num(w.Ug, 2)})`, GLAZING_T / 1000 / rg);
      if (w.reveal && p > 0) {
        const rm = lib.materials.get(w.reveal.material) ?? undefined;
        if (!rm?.lambda && !lib.products.get(w.reveal.material)) missing.push(`λ de l’isolant de tableau (${w.reveal.material})`);
        dr.rect(map, -Math.min(w.reveal.t, bf), 0, 0, p, w.reveal.material, 'Retour d’isolant en tableau');
      }
      notes.push('dormant et vitrage en blocs de λ équivalent tirés de Uf et Ug (méthode simplifiée : EN ISO 10077-2 non appliquée)');
    }
    const uIn = -bf - GLAZING_LEN / 2;
    seeds = { in: map(uIn, Math.max(W.T, p + df) + 150), out: map(uIn, -(W.Tout + 100)) };
    flanks = [
      { name: 'Mur', U: uW, lengthExt: Lw },
      { name: 'Dormant', U: w?.Uf, lengthExt: bf },
      { name: 'Vitrage', U: w?.Ug, lengthExt: GLAZING_LEN },
    ];
    const fa = map(-bf - GLAZING_LEN, -(W.Tout + 100));
    const fb = map(400, Math.max(W.T, p + df) + 150);
    focus = [Math.min(fa[0], fb[0]), Math.min(fa[1], fb[1]), Math.max(fa[0], fb[0]), Math.max(fa[1], fb[1])];
    const m = W.main;
    if (!m) {
      insulation = 'interrupted';
      notes.push('pas d’isolant reconnu dans le mur');
    } else if (w && (p < m.d1 && p + df > m.d0)) insulation = 'continuous';
    else if (w?.reveal && p > 0) insulation = 'continuous';
    else {
      insulation = 'interrupted';
      if (w) notes.push('dormant hors du plan de l’isolant (sans retour d’isolant en tableau)');
    }
    if (W.airtight) {
      airtight = 'raccord';
      raccords.push({ kind: 'airtight', where: 'Dormant ↔ couche étanche à l’air du mur (bande intérieure)', lengthPerM: 1, note: W.airtight.name });
    } else {
      airtight = 'none';
      notes.push(`couche d’étanchéité à l’air non identifiée dans « ${W.c.name} »`);
    }
    raccords.push({ kind: 'wind', where: 'Dormant ↔ pare-pluie / bande de façade (extérieur)', lengthPerM: 1 });
  }

  const spec: DetailSpec = {
    key: `GEN-${kind}-${hash(JSON.stringify([input.wall, input.other, opts]))}`,
    name: `${GENERIC_JUNCTION_LABEL[kind]} — ${input.wall.name}${O && O !== W ? ` / ${O.c.name}` : ''}`,
    kind: 'linear',
    section,
    junction: JUNCTION_TYPE[kind],
    regions: dr.regions,
    ...(dr.display.length ? { display: dr.display } : {}),
    seeds,
    theta,
    flanks,
    convention: 'external',
    ...(focus ? { focus } : {}),
    ...(mesh ? { mesh } : {}),
    note: notes.join(' ; ') || undefined,
  };
  if (pathPts && dr.regions.length) {
    try {
      if (!insulationPath(spec, look, pathPts[0], pathPts[1])) insulation = 'interrupted';
    } catch {
      /* dessin vide : déjà dans missing */
    }
  }
  if (insulation === 'interrupted' && pathPts) raccords.push({ kind: 'insulation-gap', where: `${GENERIC_JUNCTION_LABEL[kind]} : l’isolant ne fait pas le tour (crayon interrompu par un matériau conducteur)`, lengthPerM: 1 });
  return { spec, raccords, continuity: { insulation, airtight, notes }, missing: [...new Set(missing)], u: { wall: uW, other: uO } };
}
