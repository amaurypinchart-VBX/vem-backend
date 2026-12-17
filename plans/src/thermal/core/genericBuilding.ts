// Bâtiment quelconque (T15) : un bâtiment saisi sans SketchUp — niveaux (contour en plan + hauteur), paroi type des
// murs (par côté si on veut), de la toiture, du plancher bas (terre-plein, vide sanitaire, air extérieur, local non
// chauffé), baies par côté, poteaux de structure dans les murs. `genericEnvelope` en tire les surfaces (murs nets des
// baies, toitures, planchers, baies) et les longueurs des jonctions (angles, mur / toiture, mur / plancher bas, mur /
// plancher intermédiaire, appuis / linteaux / tableaux, poteaux), en dimensions extérieures. Pur.
//
// Conventions :
// - plan en mm, x vers l'est, y vers le nord ; un contour = faces extérieures des murs, dans n'importe quel sens
//   (remis dans le sens trigonométrique) ;
// - côté `L<i>:<k>` = niveau i (0 = le plus bas), côté k du contour **tel qu'il a été saisi** (du sommet k au sommet
//   k + 1) — l'identifiant ne change pas quand le contour est retourné ;
// - orientation d'une paroi = azimut de sa normale extérieure, en degrés, sens horaire depuis le nord (0 = N, 90 = E,
//   180 = S, 270 = O) ;
// - niveaux empilés dans l'ordre du tableau ; la hauteur d'un niveau va de son plancher au plancher suivant (le
//   dernier : jusqu'au-dessus de la toiture).
import '../../core/clipperFix';
import { Clipper, FillRule, Paths64 } from 'clipper2-js';
import type { UseKey } from './zones';
import type { GenericAdjacent, OpeningIssue } from './faceRegister';
import { checkOpenings } from './faceRegister';
import type { HallGeometry, HallParams } from './hall';
import { hallGeometry } from './hall';

export type P2 = [number, number];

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
  // lot 5 : hall / tente (pas de coupe 2D : ψ d'un catalogue, sinon manquant)
  | 'ridge'
  | 'roof-light';

export type GenericFloorKind = 'ground' | 'crawl' | 'outside' | 'unheated';
export type GenericElement = 'wall' | 'roof' | 'floor' | 'window' | 'door';

export interface GenericLevel {
  id: string;
  name: string;
  /** contour extérieur en plan (mm) */
  outline: P2[];
  /** mm, plancher à plancher (dernier niveau : jusqu'au-dessus de la toiture) */
  height: number;
  use?: UseKey;
  /** lot 2 : d'où vient le contour (cotes saisies, ou tracé sur un plan calibré : fichier, page, échelle) */
  source?: { kind: 'cotes' | 'plan'; file?: string; page?: number; mmPerUnit?: number; ref?: string; at?: string };
}

export interface GenericOpening {
  id: string;
  /** côté `L<i>:<k>` */
  edge: string;
  kind: 'window' | 'door';
  /** mm */
  w: number;
  h: number;
  count: number;
  Uw?: number;
  Ug?: number;
  Uf?: number;
  psiG?: number;
  /** largeur vue du cadre (mm) */
  frame?: number;
  /** position dans l'épaisseur du mur (pose) */
  position?: 'outer' | 'middle' | 'inner';
  /** lot 2 : position le long du côté (mm depuis son début) et allège (mm) — absentes = non données */
  x?: number;
  y?: number;
}

export interface GenericColumn {
  /** côté `L<i>:<k>`, ou « corners » = un poteau (× count) à chaque angle de chaque niveau */
  edge: string | 'corners';
  count: number;
  /** clé de matériau (ACIER, BOIS-RESINEUX-500…) */
  material: string;
  /** section (mm) : largeur dans le plan du mur × profondeur dans l'épaisseur */
  b: number;
  h: number;
  shape?: 'solid' | 'tube' | 'H';
}

export interface GenericBuilding {
  version: 1;
  levels: GenericLevel[];
  floor: {
    kind: GenericFloorKind;
    /** paroi type (clé de la bibliothèque) */
    construction: string;
    /** vide sanitaire / air extérieur : hauteur du dessous du plancher au-dessus du sol (mm) */
    h?: number;
    /** vide sanitaire : U des murs du soubassement (W/m²K) */
    skirtUw?: number;
    /** vide sanitaire : ouvertures de ventilation par mètre de périmètre (m²/m) */
    eps?: number;
    /** conductivité du sol (W/mK) — demandée, jamais supposée (lot 4) */
    lambdaGround?: number;
    lambdaGroundSource?: string;
    /** local non chauffé : facteur b — demandé, jamais supposé (lot 4) */
    b?: number;
    bSource?: string;
  };
  roof: { construction: string; /** pente (°) : aire = aire en plan / cos */ pitch?: number };
  walls: {
    construction: string;
    /** côté → paroi type */
    byEdge?: Record<string, string>;
    /** lot 2 : côté → ce qu'il y a derrière (un seul par côté ; absent = air extérieur) */
    adjacent?: Record<string, GenericAdjacent>;
    /** lot 2 : côtés dont on a confirmé qu'ils n'ont aucune baie */
    noOpenings?: string[];
  };
  intermediate?: { construction?: string; slab?: 'through' | 'inside' };
  openings: GenericOpening[];
  columns?: GenericColumn[];
  /** lot 5 : halls / tentes Spantech paramétriques, à côté des niveaux (projet mixte) ; leurs baies ont pour côté
   *  l'identifiant de la face (`H1:pignon-A`, `H1:long-A`…) */
  halls?: HallParams[];
}

export interface GenericEdge {
  /** `L<i>:<k>` (k = côté tel que saisi) */
  id: string;
  level: number;
  /** rang dans le contour remis dans le sens trigonométrique */
  index: number;
  /** côté tel que saisi */
  src: number;
  /** extrémités dans le sens trigonométrique (mm) */
  a: P2;
  b: P2;
  /** m */
  length: number;
  /** normale extérieure unitaire */
  normal: P2;
  /** azimut de la normale extérieure (°, 0 = N, 90 = E) */
  orientation: number;
  construction: string;
}

export interface GenericSurface {
  id: string;
  element: GenericElement;
  level: number;
  edge?: string;
  /** m² (murs : nets de leurs baies) */
  area: number;
  /** murs : surface brute et surface des baies acceptées (m²) */
  gross?: number;
  openingsArea?: number;
  orientation?: number;
  construction?: string;
  opening?: string;
  /** planchers : ce qu'il y a dessous */
  below?: GenericFloorKind;
  /** lot 5 : surface d'un hall (identifiant du hall) et son libellé ; bande translucide d'un pan */
  hall?: string;
  label?: string;
  strip?: string;
}

export interface GenericJunction {
  id: string;
  kind: GenericJunctionKind;
  /** m */
  length: number;
  level: number;
  edge?: string;
  /** angles : côtés entrant et sortant */
  edges?: [string, string];
  /** paroi type du mur */
  wall: string;
  /** paroi type de l'autre élément (toiture, plancher, autre mur…) */
  other?: string;
  opening?: string;
  /** poteaux : rang dans `columns` et nombre */
  column?: number;
  count?: number;
  /** lot 5 : jonction d'un hall */
  hall?: string;
}

export interface GenericLevelInfo {
  index: number;
  id: string;
  name: string;
  /** altitude du plancher (mm) */
  z: number;
  height: number;
  /** m², m */
  area: number;
  perimeter: number;
  use?: UseKey;
}

export interface GenericEnvelope {
  levels: GenericLevelInfo[];
  edges: GenericEdge[];
  surfaces: GenericSurface[];
  junctions: GenericJunction[];
  /** plancher bas (EN ISO 13370) : aire (m²) et périmètre exposé (m) */
  ground: { area: number; perimeter: number };
  totals: Record<GenericElement, number>;
  /** volume chauffé (m³, dimensions extérieures) */
  volume: number;
  warnings: string[];
  /** lot 2 : baies refusées (hors du mur, chevauchement, surface dépassée) — ni soustraites ni comptées */
  refused: OpeningIssue[];
  /** lot 5 : halls (géométrie, surfaces brutes, longueurs) */
  halls: Array<{ id: string; name: string; geometry: HallGeometry; params: HallParams }>;
}

const TOL = 10; // mm : côtés colinéaires / superposés

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

function signedArea(p: P2[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

/** Contour nettoyé (point de fermeture et doublons retirés) dans le sens trigonométrique ; `srcOf(j)` = côté saisi. */
export function normalizeOutline(outline: P2[]): { pts: P2[]; reversed: boolean; srcOf: (j: number) => number } {
  const raw: P2[] = [];
  for (const p of outline ?? []) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    const q = raw[raw.length - 1];
    if (q && Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.5) continue;
    raw.push([p[0], p[1]]);
  }
  if (raw.length > 2 && Math.hypot(raw[0][0] - raw[raw.length - 1][0], raw[0][1] - raw[raw.length - 1][1]) < 0.5) raw.pop();
  const n = raw.length;
  if (signedArea(raw) >= 0) return { pts: raw, reversed: false, srcOf: (j) => j };
  const pts = raw.map((_, j) => raw[(n - j) % n]);
  return { pts, reversed: true, srcOf: (j) => (((n - j - 1) % n) + n) % n };
}

const edgeId = (level: number, src: number) => `L${level}:${src}`;

/** Côtés d'un niveau (sens trigonométrique), avec leur paroi type. */
export function edgesOf(b: GenericBuilding, level: number): GenericEdge[] {
  const lv = b.levels[level];
  if (!lv) return [];
  const { pts, srcOf } = normalizeOutline(lv.outline);
  const out: GenericEdge[] = [];
  for (let j = 0; j < pts.length; j++) {
    const a = pts[j];
    const c = pts[(j + 1) % pts.length];
    const dx = c[0] - a[0];
    const dy = c[1] - a[1];
    const L = Math.hypot(dx, dy);
    if (L < 0.5) continue;
    const normal: P2 = [dy / L, -dx / L];
    const orientation = ((Math.atan2(normal[0], normal[1]) * 180) / Math.PI + 360) % 360;
    const id = edgeId(level, srcOf(j));
    out.push({ id, level, index: j, src: srcOf(j), a, b: c, length: L / 1000, normal, orientation: Math.round(orientation * 10) / 10, construction: b.walls.byEdge?.[id] ?? b.walls.construction });
  }
  return out;
}

function pointInPoly(x: number, y: number, pts: P2[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function toPaths(p: P2[]): Paths64 {
  const out = new Paths64();
  if (p.length >= 3) out.push(Clipper.makePath(p.flatMap((a) => [Math.round(a[0]), Math.round(a[1])])));
  return out;
}

/** Aire commune de deux contours (mm²). */
function overlapArea(a: P2[], b: P2[]): number {
  if (a.length < 3 || b.length < 3) return 0;
  const r = Clipper.Intersect(toPaths(a), toPaths(b), FillRule.NonZero);
  let s = 0;
  for (const path of r) s += Clipper.area(path);
  return Math.abs(s);
}

/** Intervalles (paramètre en mm le long de `e`) où un côté de `others` est colinéaire et superposé à `e`. */
function sharedIntervals(e: GenericEdge, others: GenericEdge[]): Array<[number, number]> {
  const L = e.length * 1000;
  const ux = (e.b[0] - e.a[0]) / L;
  const uy = (e.b[1] - e.a[1]) / L;
  const iv: Array<[number, number]> = [];
  for (const o of others) {
    const ox = o.b[0] - o.a[0];
    const oy = o.b[1] - o.a[1];
    const ol = Math.hypot(ox, oy);
    if (ol < 0.5) continue;
    if (Math.abs(ux * oy - uy * ox) / ol > 1e-3) continue; // pas parallèle
    const dist = (p: P2) => Math.abs((p[0] - e.a[0]) * uy - (p[1] - e.a[1]) * ux);
    if (dist(o.a) > TOL || dist(o.b) > TOL) continue; // pas sur la même ligne
    const t0 = (o.a[0] - e.a[0]) * ux + (o.a[1] - e.a[1]) * uy;
    const t1 = (o.b[0] - e.a[0]) * ux + (o.b[1] - e.a[1]) * uy;
    const lo = Math.max(0, Math.min(t0, t1));
    const hi = Math.min(L, Math.max(t0, t1));
    if (hi - lo > TOL) iv.push([lo, hi]);
  }
  iv.sort((p, q) => p[0] - q[0]);
  const merged: Array<[number, number]> = [];
  for (const x of iv) {
    const last = merged[merged.length - 1];
    if (last && x[0] <= last[1] + 0.5) last[1] = Math.max(last[1], x[1]);
    else merged.push([x[0], x[1]]);
  }
  return merged;
}

/** Complément des intervalles dans [0, L]. */
function gaps(L: number, iv: Array<[number, number]>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let t = 0;
  for (const [a, b] of iv) {
    if (a - t > TOL) out.push([t, a]);
    t = Math.max(t, b);
  }
  if (L - t > TOL) out.push([t, L]);
  return out;
}

const FLOOR_JUNCTION: Record<GenericFloorKind, GenericJunctionKind> = {
  ground: 'wall-floor-ground',
  crawl: 'wall-floor-crawl',
  outside: 'wall-floor-outside',
  unheated: 'wall-floor-crawl',
};

/** Surfaces et jonctions d'un bâtiment saisi. */
export function genericEnvelope(b: GenericBuilding): GenericEnvelope {
  const warnings: string[] = [];
  const surfaces: GenericSurface[] = [];
  const junctions: GenericJunction[] = [];
  const levels: GenericLevelInfo[] = [];
  const edgesBy: GenericEdge[][] = [];
  const polys: P2[][] = [];
  let z = 0;
  b.levels.forEach((lv, i) => {
    const { pts } = normalizeOutline(lv.outline);
    polys.push(pts);
    const es = edgesOf(b, i);
    edgesBy.push(es);
    const area = Math.abs(signedArea(pts)) / 1e6;
    if (pts.length < 3 || area <= 0) warnings.push(`${lv.name || lv.id} : contour incomplet (au moins 3 points)`);
    if (!(lv.height > 0)) warnings.push(`${lv.name || lv.id} : hauteur manquante`);
    levels.push({ index: i, id: lv.id, name: lv.name, z, height: lv.height, area, perimeter: sum(es.map((e) => e.length)), ...(lv.use ? { use: lv.use } : {}) });
    z += lv.height > 0 ? lv.height : 0;
  });
  const top = b.levels.length - 1;
  const roofCos = Math.cos(((b.roof.pitch ?? 0) * Math.PI) / 180);
  if (b.roof.pitch && (b.roof.pitch < 0 || b.roof.pitch >= 80)) warnings.push(`pente de toiture ${b.roof.pitch}° hors du domaine (0–80°) : comptée à plat`);
  const pitchFactor = b.roof.pitch && b.roof.pitch > 0 && b.roof.pitch < 80 ? 1 / roofCos : 1;

  // ─── halls (lot 5) : géométrie, et leurs faces de mur comme supports de baies ───
  const halls = (b.halls ?? []).map((h) => ({ id: h.id, name: h.name, geometry: hallGeometry(h), params: h }));
  const hallIds = new Set<string>();
  for (const h of halls) {
    if (hallIds.has(h.id)) warnings.push(`hall ${h.id} : identifiant en double — renommer l’un des deux`);
    hallIds.add(h.id);
    warnings.push(...h.geometry.warnings);
  }
  type Support = { id: string; level: number; length: number; height: number; orientation?: number; construction: string; hall?: string };
  const hallWalls = new Map<string, Support>();
  for (const h of halls) {
    const p = h.params;
    const az = p.azimuth;
    const or = (d: number) => (az === undefined ? undefined : (((az + d) % 360) + 360) % 360);
    const high = p.roof === 'mono' ? p.eaves + Math.max(0, p.rise) : p.eaves;
    hallWalls.set(`${p.id}:long-A`, { id: `${p.id}:long-A`, level: -1, length: p.length / 1000, height: p.eaves, orientation: or(0), construction: p.walls.long, hall: p.id });
    hallWalls.set(`${p.id}:long-B`, { id: `${p.id}:long-B`, level: -1, length: p.length / 1000, height: high, orientation: or(180), construction: p.walls.long, hall: p.id });
    // pignon : support de baies limité à la hauteur à l'égout (prudent : une baie au-dessus serait refusée)
    hallWalls.set(`${p.id}:pignon-A`, { id: `${p.id}:pignon-A`, level: -1, length: p.span / 1000, height: p.eaves, orientation: or(90), construction: p.walls.gable ?? p.walls.long, hall: p.id });
    hallWalls.set(`${p.id}:pignon-B`, { id: `${p.id}:pignon-B`, level: -1, length: p.span / 1000, height: p.eaves, orientation: or(270), construction: p.walls.gable ?? p.walls.long, hall: p.id });
  }

  // ─── baies par côté ───
  const allEdges = new Map(edgesBy.flat().map((e) => [e.id, e]));
  const supportOf = (id: string): Support | undefined => {
    const e = allEdges.get(id);
    if (e) return { id: e.id, level: e.level, length: e.length, height: b.levels[e.level].height, orientation: e.orientation, construction: e.construction };
    return hallWalls.get(id);
  };
  const openingsBy = new Map<string, GenericOpening[]>();
  let thresholdWarned = false;
  // lot 2 : une baie hors de son mur, qui en chevauche une autre ou qui dépasse la surface du mur est refusée
  const valid = (b.openings ?? []).filter((o) => {
    const e = supportOf(o.edge);
    if (!e) {
      warnings.push(`baie ${o.id} : côté ${o.edge} introuvable — pas comptée`);
      return false;
    }
    if (!(o.w > 0 && o.h > 0) || !Math.max(0, Math.round(o.count ?? 1))) {
      warnings.push(`baie ${o.id} : dimensions ou nombre manquants — pas comptée`);
      return false;
    }
    return true;
  });
  const refused: OpeningIssue[] = [];
  for (const e of [...allEdges.values()].map((x) => supportOf(x.id) as Support).concat([...hallWalls.values()])) {
    const ops = valid.filter((o) => o.edge === e.id);
    if (ops.length) refused.push(...checkOpenings(e.length * 1000, e.height, ops.map((o) => ({ id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, count: o.count }))));
  }
  const refusedIds = new Set(refused.map((x) => x.id));
  for (const o of valid) {
    if (refusedIds.has(o.id)) continue;
    const e = supportOf(o.edge) as Support;
    const n = Math.max(0, Math.round(o.count ?? 1));
    openingsBy.set(o.edge, [...(openingsBy.get(o.edge) ?? []), o]);
    const A = (o.w / 1000) * (o.h / 1000) * n;
    const hl = e.hall ? { hall: e.hall } : {};
    surfaces.push({ id: `op:${o.id}`, element: o.kind, level: e.level, edge: e.id, area: A, ...(e.orientation !== undefined ? { orientation: e.orientation } : {}), opening: o.id, construction: e.construction, ...hl });
    const wl = (o.w / 1000) * n;
    junctions.push({ id: `op:${o.id}:head`, kind: 'window-head', length: wl, level: e.level, edge: e.id, wall: e.construction, opening: o.id, ...hl });
    junctions.push({ id: `op:${o.id}:jamb`, kind: 'window-jamb', length: (2 * o.h * n) / 1000, level: e.level, edge: e.id, wall: e.construction, opening: o.id, ...hl });
    junctions.push({ id: `op:${o.id}:sill`, kind: 'window-sill', length: wl, level: e.level, edge: e.id, wall: e.construction, opening: o.id, ...hl });
    if (o.kind === 'door' && !thresholdWarned) {
      warnings.push('seuil de porte compté comme un appui de fenêtre (jonction « appui »)');
      thresholdWarned = true;
    }
  }

  // ─── murs (nets de leurs baies) ───
  for (const es of edgesBy)
    for (const e of es) {
      const lvh = b.levels[e.level].height / 1000;
      const gross = e.length * lvh;
      const ops = sum((openingsBy.get(e.id) ?? []).map((o) => (o.w / 1000) * (o.h / 1000) * Math.max(0, Math.round(o.count ?? 1))));
      if (ops > gross + 1e-6) warnings.push(`côté ${e.id} : baies plus grandes que le mur — mur compté nul`);
      surfaces.push({ id: `${e.id}:wall`, element: 'wall', level: e.level, edge: e.id, area: Math.max(0, gross - ops), gross, openingsArea: ops, orientation: e.orientation, construction: e.construction });
    }

  // ─── angles ───
  b.levels.forEach((lv, i) => {
    const es = edgesBy[i];
    const n = es.length;
    for (let j = 0; j < n; j++) {
      const ein = es[(j - 1 + n) % n];
      const eout = es[j];
      const d1: P2 = [ein.b[0] - ein.a[0], ein.b[1] - ein.a[1]];
      const d2: P2 = [eout.b[0] - eout.a[0], eout.b[1] - eout.a[1]];
      const l1 = Math.hypot(d1[0], d1[1]);
      const l2 = Math.hypot(d2[0], d2[1]);
      const s = (d1[0] * d2[1] - d1[1] * d2[0]) / (l1 * l2);
      if (Math.abs(s) < 1e-3 && d1[0] * d2[0] + d1[1] * d2[1] > 0) continue; // sommet aligné
      junctions.push({
        id: `L${i}:c${j}`,
        kind: s > 0 ? 'corner-out' : 'corner-in',
        length: lv.height / 1000,
        level: i,
        edge: eout.id,
        edges: [ein.id, eout.id],
        wall: eout.construction,
        other: ein.construction,
      });
    }
  });

  // ─── toitures, planchers, jonctions horizontales ───
  const roofC = b.roof.construction;
  const floorC = b.floor.construction;
  const interC = b.intermediate?.construction ?? floorC;
  // niveau le plus haut : toute sa toiture et tout son périmètre
  if (top >= 0) {
    surfaces.push({ id: `L${top}:roof`, element: 'roof', level: top, area: levels[top].area * pitchFactor, construction: roofC });
    for (const e of edgesBy[top]) junctions.push({ id: `${e.id}:roof`, kind: 'wall-roof', length: e.length, level: top, edge: e.id, wall: e.construction, other: roofC });
  }
  // plancher bas
  if (top >= 0) {
    surfaces.push({ id: 'L0:floor', element: 'floor', level: 0, area: levels[0].area, construction: floorC, below: b.floor.kind });
    if (b.floor.kind === 'unheated') warnings.push('plancher sur local non chauffé : jonction mur / plancher traitée comme sur vide sanitaire');
    for (const e of edgesBy[0]) junctions.push({ id: `${e.id}:floor`, kind: FLOOR_JUNCTION[b.floor.kind], length: e.length, level: 0, edge: e.id, wall: e.construction, other: floorC });
  }
  // entre deux niveaux : partie commune, toiture découverte du bas, débord du haut
  for (let i = 0; i + 1 <= top; i++) {
    const low = polys[i];
    const up = polys[i + 1];
    const ov = overlapArea(low, up) / 1e6;
    const exposed = Math.max(0, levels[i].area - ov);
    const overhang = Math.max(0, levels[i + 1].area - ov);
    if (exposed > 1e-3) {
      surfaces.push({ id: `L${i}:roof`, element: 'roof', level: i, area: exposed, construction: roofC });
      warnings.push(`${b.levels[i].name || b.levels[i].id} : ${exposed.toFixed(2)} m² de toiture découverte (retrait du niveau au-dessus), même paroi que la toiture`);
    }
    if (overhang > 1e-3) {
      surfaces.push({ id: `L${i + 1}:overhang`, element: 'floor', level: i + 1, area: overhang, construction: floorC, below: 'outside' });
      warnings.push(`${b.levels[i + 1].name || b.levels[i + 1].id} : ${overhang.toFixed(2)} m² en porte-à-faux, plancher sur l’air extérieur (paroi du plancher bas)`);
    }
    // côtés du bas : là où aucun mur du haut ne continue = mur / toiture
    for (const e of edgesBy[i]) {
      const L = e.length * 1000;
      const free = gaps(L, sharedIntervals(e, edgesBy[i + 1]));
      const len = sum(free.map(([a, c]) => c - a)) / 1000;
      if (len > 1e-3) junctions.push({ id: `${e.id}:roof`, kind: 'wall-roof', length: len, level: i, edge: e.id, wall: e.construction, other: roofC });
    }
    // côtés du haut : continuité du mur (partagé), retrait (posé sur la toiture du bas), débord (porte-à-faux)
    let setbackWarned = false;
    for (const e of edgesBy[i + 1]) {
      const L = e.length * 1000;
      const shared = sharedIntervals(e, edgesBy[i]);
      const sharedLen = sum(shared.map(([a, c]) => c - a)) / 1000;
      if (sharedLen > 1e-3) junctions.push({ id: `${e.id}:inter`, kind: 'wall-intermediate', length: sharedLen, level: i + 1, edge: e.id, wall: e.construction, other: interC });
      let setback = 0;
      let over = 0;
      const ux = (e.b[0] - e.a[0]) / L;
      const uy = (e.b[1] - e.a[1]) / L;
      for (const [a, c] of gaps(L, shared)) {
        const t = (a + c) / 2;
        const mx = e.a[0] + ux * t - e.normal[0] * 1;
        const my = e.a[1] + uy * t - e.normal[1] * 1;
        if (pointInPoly(mx, my, low)) setback += c - a;
        else over += c - a;
      }
      if (setback > TOL) {
        junctions.push({ id: `${e.id}:setback`, kind: 'wall-intermediate', length: setback / 1000, level: i + 1, edge: e.id, wall: e.construction, other: roofC });
        if (!setbackWarned) warnings.push(`${b.levels[i + 1].name || b.levels[i + 1].id} : retrait — jonction comptée comme plancher intermédiaire`);
        setbackWarned = true;
      }
      if (over > TOL) junctions.push({ id: `${e.id}:overhang`, kind: 'wall-floor-outside', length: over / 1000, level: i + 1, edge: e.id, wall: e.construction, other: floorC });
    }
  }

  // ─── poteaux dans les murs ───
  (b.columns ?? []).forEach((col, ci) => {
    const n = Math.max(0, Math.round(col.count ?? 1));
    if (!n) return;
    if (col.edge === 'corners') {
      b.levels.forEach((lv, i) => {
        const corners = junctions.filter((j) => j.level === i && (j.kind === 'corner-out' || j.kind === 'corner-in')).length;
        if (corners) junctions.push({ id: `L${i}:col${ci}:corners`, kind: 'column-in-wall', length: (corners * n * lv.height) / 1000, level: i, wall: b.walls.construction, column: ci, count: corners * n });
      });
      return;
    }
    const e = allEdges.get(col.edge);
    if (!e) {
      warnings.push(`poteaux ${ci + 1} : côté ${col.edge} introuvable — pas comptés`);
      return;
    }
    junctions.push({ id: `${e.id}:col${ci}`, kind: 'column-in-wall', length: (n * b.levels[e.level].height) / 1000, level: e.level, edge: e.id, wall: e.construction, column: ci, count: n });
  });

  // ─── halls (lot 5) : faces (murs nets de leurs baies, pans nets de leurs bandes), raccords ───
  for (const h of halls) {
    const p = h.params;
    const g = h.geometry;
    refused.push(...g.refused);
    const hl = { hall: p.id };
    for (const f of g.faces) {
      if (f.element === 'wall') {
        const ops = sum((openingsBy.get(f.id) ?? []).map((o) => (o.w / 1000) * (o.h / 1000) * Math.max(0, Math.round(o.count ?? 1))));
        if (ops > f.area + 1e-6) warnings.push(`${f.label} : baies plus grandes que le mur — mur compté nul`);
        const sp = hallWalls.get(f.id);
        surfaces.push({ id: f.id, element: 'wall', level: -1, edge: f.id, area: Math.max(0, f.area - ops), gross: f.area, openingsArea: ops, ...(sp?.orientation !== undefined ? { orientation: sp.orientation } : {}), construction: f.construction, label: f.label, ...hl });
      } else if (f.element === 'roof') {
        const stripA = sum(g.faces.filter((x) => x.strip && x.slope === f.slope).map((x) => x.area));
        surfaces.push({ id: f.id, element: 'roof', level: -1, area: f.area, gross: f.area + stripA, openingsArea: stripA, construction: f.construction, label: f.label, ...hl });
      } else if (f.element === 'floor') {
        surfaces.push({ id: f.id, element: 'floor', level: -1, area: f.area, construction: f.construction, below: p.floor.kind, label: f.label, ...hl });
      } else if (f.strip) {
        surfaces.push({ id: f.id, element: 'window', level: -1, area: f.area, construction: f.construction, label: f.label, strip: f.id, ...hl });
      }
    }
    const two = p.roof === 'two';
    const roofA = p.slopes[0]?.construction ?? p.roofConstruction;
    const roofB = two ? (p.slopes[1]?.construction ?? p.roofConstruction) : roofA;
    const gable = p.walls.gable ?? p.walls.long;
    const L = p.length / 1000;
    const E = p.eaves / 1000;
    const R = Math.max(0, p.rise / 1000);
    const w = g.slopeWidth;
    // égouts (mur long ↔ pan) et rives (pignon ↔ pan) : coupe 2D « mur ↔ toiture » d'une toiture plate (à vérifier)
    junctions.push({ id: `${p.id}:egout-A`, kind: 'wall-roof', length: L, level: -1, edge: `${p.id}:long-A`, wall: p.walls.long, other: roofA, ...hl });
    junctions.push({ id: `${p.id}:egout-B`, kind: 'wall-roof', length: L, level: -1, edge: `${p.id}:long-B`, wall: p.walls.long, other: roofB, ...hl });
    junctions.push({ id: `${p.id}:rive-A`, kind: 'wall-roof', length: 2 * w, level: -1, wall: gable, other: roofA, ...hl });
    if (two) junctions.push({ id: `${p.id}:rive-B`, kind: 'wall-roof', length: 2 * w, level: -1, wall: gable, other: roofB, ...hl });
    if (two && L > 0) junctions.push({ id: `${p.id}:faitage`, kind: 'ridge', length: L, level: -1, wall: roofA, other: roofB, ...hl });
    // angles verticaux (long pan ↔ pignon)
    const corners = two ? 4 * E : 2 * E + 2 * (E + R);
    if (corners > 0) junctions.push({ id: `${p.id}:angles`, kind: 'corner-out', length: corners, level: -1, wall: p.walls.long, other: gable, ...hl });
    // pied de mur (mur ↔ plancher bas du hall)
    for (const f of ['long-A', 'long-B', 'pignon-A', 'pignon-B']) {
      const sp = hallWalls.get(`${p.id}:${f}`) as Support;
      if (sp.length > 0) junctions.push({ id: `${p.id}:${f}:floor`, kind: FLOOR_JUNCTION[p.floor.kind], length: sp.length, level: -1, edge: sp.id, wall: sp.construction, other: p.floor.construction, ...hl });
    }
    if (g.lengths.stripEdges > 0) junctions.push({ id: `${p.id}:bandes`, kind: 'roof-light', length: g.lengths.stripEdges, level: -1, wall: roofA, ...hl });
    if (R > 0) warnings.push(`${p.name || p.id} : égouts et rives calculés avec la coupe « mur ↔ toiture » d’une toiture plate (pente ${((Math.atan2(R, two ? p.span / 2000 : p.span / 1000) * 180) / Math.PI).toFixed(1)}°) — à vérifier`);
  }

  const totals: Record<GenericElement, number> = { wall: 0, roof: 0, floor: 0, window: 0, door: 0 };
  for (const s of surfaces) totals[s.element] += s.area;
  return {
    levels,
    edges: edgesBy.flat(),
    surfaces,
    junctions,
    ground: { area: levels[0]?.area ?? 0, perimeter: levels[0]?.perimeter ?? 0 },
    totals,
    volume: sum(levels.map((l) => l.area * (l.height / 1000))) + sum(halls.map((h) => h.geometry.volume)),
    warnings,
    refused,
    halls,
  };
}

/** Rectangle (mm) comme contour, origine en bas à gauche. */
export function rectOutline(length: number, width: number, x0 = 0, y0 = 0): P2[] {
  return [
    [x0, y0],
    [x0 + length, y0],
    [x0 + length, y0 + width],
    [x0, y0 + width],
  ];
}
