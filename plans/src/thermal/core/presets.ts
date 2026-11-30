// Détails Viewbox prêts à calculer — géométrie mesurée dans le modèle de Berne (Permabox V1B) et hypothèses de
// matériaux de l'annexe A de la spec (docs/thermique/PROMPT_Etude_Thermique.md). Paramétrés : épaisseurs, profils,
// solutions (bande isolante sur les poteaux, canal de la rive haute isolé). Fonctions pures.
//
// Conventions : mm ; coupe en plan = x le long de la façade, y vers l'extérieur ; coupe verticale = x vers l'intérieur
// (façade extérieure à x = 0), y vers le haut. Coupures adiabatiques à ≥ 1 m de l'élément central (EN ISO 10211).
import type { DetailRegion, DetailSpec } from './detail';
import { VOID } from './detail';
import type { Source } from './types';
import { RS } from './surface';

export const ANNEX_A: Source = {
  kind: 'spec',
  ref: 'Spec étude thermique, annexe A — hypothèses du pré-calcul de Berne (géométrie mesurée dans le DAE, matériaux supposés)',
  date: '2026-11-30',
};

/** Hypothèses de matériaux de l'annexe A (λ en W/mK). */
export const BERNE = {
  steel: 50,
  quadCore: 0.018,
  roofCore: 0.022,
  floorInsulation: 0.035,
  plywood: 0.13,
  floorFinish: 0.17,
  epdm: 0.2,
  foam: 0.04,
  pir: 0.022,
  skin: 0.5,
};

type Rect = [number, number, number, number]; // x0, y0, x1, y1

let seq = 0;
function rect(r: Rect, material: string, name: string, lambda?: number): DetailRegion {
  return { id: `r${++seq}`, name, rect: { x: r[0], y: r[1], w: r[2] - r[0], h: r[3] - r[1] }, material, lambda, from: 'preset' };
}

/** Panneau sandwich : peaux acier + âme, épaisseur dans l'axe donné. */
function sandwich(r: Rect, axis: 'x' | 'y', core: number, name: string, skin = BERNE.skin): DetailRegion[] {
  const [x0, y0, x1, y1] = r;
  const out = [rect(r, 'PIR-022', `${name} — âme`, core)];
  if (axis === 'y') out.push(rect([x0, y0, x1, y0 + skin], 'ACIER', `${name} — peau`), rect([x0, y1 - skin, x1, y1], 'ACIER', `${name} — peau`));
  else out.push(rect([x0, y0, x0 + skin, y1], 'ACIER', `${name} — peau`), rect([x1 - skin, y0, x1, y1], 'ACIER', `${name} — peau`));
  return out;
}

/** R d'un panneau sandwich (peaux + âme), m²K/W. */
const sandwichR = (t: number, core: number, skin = BERNE.skin) => (t - 2 * skin) / 1000 / core + (2 * skin) / 1000 / BERNE.steel;

/** Tube rectangulaire : acier + intérieur vide (cavité fermée). */
function tube(r: Rect, wall: number, name: string): DetailRegion[] {
  const [x0, y0, x1, y1] = r;
  return [rect(r, 'ACIER', name), rect([x0 + wall, y0 + wall, x1 - wall, y1 - wall], VOID, `${name} — intérieur`)];
}

export interface JunctionParams {
  post: number;
  wall: number;
  gap: number;
  panel: number;
  recess: number;
  /** bande isolante extérieure sur les poteaux (solution) */
  strip?: { thickness: number; overlap: number; lambda: number };
}
export const JUNCTION_DEFAULT: JunctionParams = { post: 100, wall: 5, gap: 11, panel: 100, recess: 4 };

/** U d'un mur en panneau sandwich (coupe en plan : flux horizontal). */
export const wallPanelU = (panel = 100) => 1 / (RS.si.horizontal + sandwichR(panel, BERNE.quadCore) + RS.se);

/** Jonction de deux box en façade : deux poteaux côte à côte, panneaux de part et d'autre (coupe en plan). */
export function boxJunction(p: Partial<JunctionParams> = {}): DetailSpec {
  const q = { ...JUNCTION_DEFAULT, ...p };
  const h = q.gap / 2;
  const cut = 1000;
  const xL = -(h + q.post);
  const W = 2 * (h + q.post + cut);
  const yo = -q.recess;
  const yi = -q.recess - q.panel;
  const regions: DetailRegion[] = [
    ...sandwich([xL - cut, yi, xL, yo], 'y', BERNE.quadCore, 'Panneau QuadCore (box A)'),
    ...sandwich([-xL, yi, -xL + cut, yo], 'y', BERNE.quadCore, 'Panneau QuadCore (box B)'),
    ...tube([xL, -q.post, -h, 0], q.wall, 'Poteau box A'),
    ...tube([h, -q.post, -xL, 0], q.wall, 'Poteau box B'),
    rect([-h, -q.post, h, 0], 'MOUSSE-JOINT-040', 'Joint entre poteaux', BERNE.foam),
  ];
  if (q.strip) regions.push(rect([xL - q.strip.overlap, 0, -xL + q.strip.overlap, q.strip.thickness], 'PIR-022', 'Bande isolante extérieure', q.strip.lambda));
  const name = q.strip ? `Jonction de 2 box en façade + ${q.strip.thickness} mm isolant extérieur` : 'Jonction de 2 box en façade (2 poteaux)';
  return {
    key: q.strip ? 'VBX-JONCTION-BANDE' : 'VBX-JONCTION',
    name,
    kind: 'linear',
    section: 'plan',
    junction: 'box-junction',
    regions,
    seeds: { in: [0, yi - 250], out: [0, (q.strip?.thickness ?? 0) + 60] },
    focus: [xL - 250, yi - 120, -xL + 250, (q.strip?.thickness ?? 0) + 80],
    theta: { in: 20, out: -8, rh: 0.6 },
    flanks: [{ name: 'Mur QuadCore', U: wallPanelU(q.panel), lengthExt: W, lengthInt: W }],
    convention: 'external',
    note: 'Poteaux tube 100 × 100 × 5 des deux box, joint mousse entre eux ; panneaux posés à 4 mm de la face extérieure.',
    source: ANNEX_A,
  };
}

/** Angle sortant : un poteau d'angle, panneaux sur les deux façades (coupe en plan). */
export function outerCorner(p: Partial<JunctionParams> = {}): DetailSpec {
  const q = { ...JUNCTION_DEFAULT, ...p };
  const cut = 1000;
  const L = q.post + cut;
  const inner = q.recess + q.panel;
  return {
    key: 'VBX-ANGLE',
    name: 'Angle sortant (1 poteau)',
    kind: 'linear',
    section: 'plan',
    junction: 'corner-out',
    regions: [
      ...sandwich([q.post, -inner, L, -q.recess], 'y', BERNE.quadCore, 'Panneau façade A'),
      ...sandwich([q.recess, -L, inner, -q.post], 'x', BERNE.quadCore, 'Panneau façade B'),
      ...tube([0, -q.post, q.post, 0], q.wall, 'Poteau d’angle'),
    ],
    seeds: { in: [L / 2 + 100, -L / 2 - 100], out: [-60, 60] },
    focus: [-100, -450, 450, 100],
    theta: { in: 20, out: -8, rh: 0.6 },
    flanks: [
      { name: 'Mur façade A', U: wallPanelU(q.panel), lengthExt: L, lengthInt: L - inner },
      { name: 'Mur façade B', U: wallPanelU(q.panel), lengthExt: L, lengthInt: L - inner },
    ],
    convention: 'external',
    source: ANNEX_A,
  };
}

export interface EdgeParams {
  /** rive en C : hauteur, aile, épaisseur */
  h: number;
  b: number;
  t: number;
  panel: number;
  recess: number;
  roof60: number;
  roof45: number;
  epdm: number;
  /** canal de la rive haute : ouvert sur le plénum (Berne) ou rempli d'isolant (solution) */
  channel: 'open' | 'insulated';
}
export const EDGE_DEFAULT: EdgeParams = { h: 163, b: 80, t: 4, panel: 100, recess: 4, roof60: 60, roof45: 45, epdm: 5, channel: 'open' };

/** Rive en C, âme à l'extérieur (x = 0), ouverture vers l'intérieur. */
function cProfile(y0: number, q: { h: number; b: number; t: number }, name: string): DetailRegion[] {
  return [
    rect([0, y0, q.t, y0 + q.h], 'ACIER', `${name} — âme`),
    rect([0, y0, q.b, y0 + q.t], 'ACIER', `${name} — aile basse`),
    rect([0, y0 + q.h - q.t, q.b, y0 + q.h], 'ACIER', `${name} — aile haute`),
  ];
}

/** U de la toiture courante (sans traverses) : panneaux 60 + 45 + EPDM, flux montant. */
export const roofU = (q: Partial<EdgeParams> = {}) => {
  const e = { ...EDGE_DEFAULT, ...q };
  return 1 / (RS.si.up + sandwichR(e.roof60, BERNE.roofCore) + sandwichR(e.roof45, BERNE.roofCore) + e.epdm / 1000 / BERNE.epdm + RS.se);
};

/** Rive haute : C 163 × 80 × 4, mur QuadCore dessous, toiture 60 + 45 + EPDM (coupe verticale). */
export function roofEdge(p: Partial<EdgeParams> = {}): DetailSpec {
  const q = { ...EDGE_DEFAULT, ...p };
  const y0 = 3083; // dessous de la rive haute (haut des panneaux de façade)
  const top = y0 + q.h; // dessus de la rive
  const cutX = 1200;
  const cutY = y0 - 1000;
  const p60 = top - q.t; // le panneau de 60 tient sous l'aile haute
  const roofTop = top + q.roof45 + q.epdm;
  const inner = q.recess + q.panel;
  const regions: DetailRegion[] = [
    ...sandwich([q.recess, cutY, inner, y0], 'x', BERNE.quadCore, 'Panneau de façade'),
    ...sandwich([q.recess, p60 - q.roof60, cutX, p60], 'y', BERNE.roofCore, 'Panneau de toiture 60'),
    ...sandwich([0, top, cutX, top + q.roof45], 'y', BERNE.roofCore, 'Panneau de toiture 45'),
    rect([0, top + q.roof45, cutX, roofTop], 'EPDM', 'EPDM', BERNE.epdm),
    ...cProfile(y0, q, 'Rive haute C'),
  ];
  if (q.channel === 'insulated') regions.push(rect([q.t, y0 + q.t, q.b, p60 - q.roof60], 'LAINE-ROCHE-035', 'Isolant dans le canal de la rive', BERNE.floorInsulation));
  return {
    key: q.channel === 'insulated' ? 'VBX-RIVE-HAUTE-ISOLEE' : 'VBX-RIVE-HAUTE',
    name: q.channel === 'insulated' ? 'Rive haute — canal rempli d’isolant' : 'Rive haute C 163 × 80 — canal ouvert sur le plénum',
    kind: 'linear',
    section: 'vertical',
    junction: 'roof-edge',
    regions,
    seeds: { in: [600, y0 - 400], out: [-60, roofTop + 60] },
    focus: [-100, y0 - 250, 500, roofTop + 100],
    theta: { in: 20, out: -8, rh: 0.6 },
    flanks: [
      { name: 'Mur QuadCore', U: wallPanelU(q.panel), lengthExt: roofTop - cutY, lengthInt: p60 - q.roof60 - cutY },
      { name: 'Toiture', U: roofU(q), lengthExt: cutX, lengthInt: cutX - inner },
    ],
    convention: 'external',
    note: 'Le panneau de toiture de 60 mm entre dans le canal de la rive, sous l’aile haute ; le reste du canal est ouvert sur le plénum chauffé (au-dessus du plafond suspendu).',
    source: ANNEX_A,
  };
}

export interface FloorParams {
  insulation: number;
  plywood: number;
  finish: number;
  /** solives tube (largeur × hauteur × paroi) et entraxe */
  joist: { b: number; h: number; t: number };
  spacing: number;
}
export const FLOOR_DEFAULT: FloorParams = { insulation: 100, plywood: 36, finish: 15, joist: { b: 50, h: 100, t: 3 }, spacing: 1050 };

/** U du plancher courant (entre les solives), flux descendant. */
export const floorU = (p: Partial<FloorParams> = {}) => {
  const q = { ...FLOOR_DEFAULT, ...p };
  return 1 / (RS.si.down + q.finish / 1000 / BERNE.floorFinish + q.plywood / 1000 / BERNE.plywood + q.insulation / 1000 / BERNE.floorInsulation + RS.se);
};

/** Rive basse : C 163 × 80 × 4, plancher isolé (canal rempli), mur QuadCore dessus (coupe verticale). */
export function floorEdge(p: Partial<EdgeParams & FloorParams> = {}): DetailSpec {
  const q = { ...EDGE_DEFAULT, ...FLOOR_DEFAULT, ...p };
  const top = q.h; // dessus de la rive (y = 0 sous la box)
  const cutX = 1200;
  const ins0 = top - q.insulation;
  const ply = top + q.plywood;
  const fin = ply + q.finish;
  const inner = q.recess + q.panel;
  const panel0 = top + 3;
  const cutY = fin + 1000;
  const regions: DetailRegion[] = [
    rect([q.b, ins0, cutX, top], 'LAINE-ROCHE-035', 'Isolant du plancher', BERNE.floorInsulation),
    rect([q.t, q.t, q.b, top - q.t], 'LAINE-ROCHE-035', 'Isolant dans le canal de la rive', BERNE.floorInsulation),
    rect([inner, top, cutX, ply], 'CONTREPLAQUE-500', 'Contreplaqué 2 × 18', BERNE.plywood),
    rect([inner, ply, cutX, fin], 'LINOLEUM', 'Revêtement de sol', BERNE.floorFinish),
    rect([q.recess, top, inner, panel0], 'MOUSSE-JOINT-040', 'Joint sous le panneau', BERNE.foam),
    ...sandwich([q.recess, panel0, inner, cutY], 'x', BERNE.quadCore, 'Panneau de façade'),
    ...cProfile(0, q, 'Rive basse C'),
  ];
  return {
    key: 'VBX-RIVE-BASSE',
    name: 'Rive basse C 163 × 80 — plancher isolé',
    kind: 'linear',
    section: 'vertical',
    junction: 'floor-edge',
    regions,
    seeds: { in: [600, fin + 400], out: [-60, -60] },
    focus: [-100, -100, 500, fin + 250],
    theta: { in: 20, out: -8, rh: 0.6 },
    flanks: [
      { name: 'Mur QuadCore', U: wallPanelU(q.panel), lengthExt: cutY, lengthInt: cutY - fin },
      { name: 'Plancher', U: floorU(q), lengthExt: cutX, lengthInt: cutX - inner },
    ],
    convention: 'external',
    note: 'Dessous du plancher à l’air extérieur ; canal de la rive basse rempli par l’isolant du plancher.',
    source: ANNEX_A,
  };
}

/** Plancher : une période de solives acier (U équivalent). */
export function floorPeriod(p: Partial<FloorParams> = {}): DetailSpec {
  const q = { ...FLOOR_DEFAULT, ...p };
  const top = 0;
  const ins0 = top - q.insulation;
  const ply = top + q.plywood;
  const fin = ply + q.finish;
  const half = q.spacing / 2;
  const jb = q.joist.b / 2;
  return {
    key: 'VBX-PLANCHER-PERIODE',
    name: `Plancher — solives acier ${q.joist.h} × ${q.joist.b} × ${q.joist.t} tous les ${q.spacing} mm`,
    kind: 'period',
    section: 'vertical',
    junction: 'period',
    regions: [
      rect([-half, ins0, half, top], 'LAINE-ROCHE-035', 'Isolant du plancher', BERNE.floorInsulation),
      rect([-half, top, half, ply], 'CONTREPLAQUE-500', 'Contreplaqué', BERNE.plywood),
      rect([-half, ply, half, fin], 'LINOLEUM', 'Revêtement de sol', BERNE.floorFinish),
      ...tube([-jb, top - q.joist.h, jb, top], q.joist.t, 'Solive'),
    ],
    seeds: { in: [0, fin + 200], out: [0, ins0 - 200] },
    theta: { in: 20, out: -8, rh: 0.6 },
    flanks: [],
    convention: 'external',
    periodWidth: q.spacing,
    source: ANNEX_A,
  };
}

/** Toiture : une période de traverses C 60 × 90 × 3 (U équivalent). */
export function roofPeriod(p: Partial<EdgeParams> & { spacing?: number; traverse?: { h: number; b: number; t: number } } = {}): DetailSpec {
  const q = { ...EDGE_DEFAULT, ...p };
  const tr = p.traverse ?? { h: 90, b: 60, t: 3 };
  const spacing = p.spacing ?? 1000;
  const half = spacing / 2;
  const top = tr.h;
  const b2 = tr.b / 2;
  const roofTop = top + q.roof45 + q.epdm;
  return {
    key: 'VBX-TOITURE-PERIODE',
    name: `Toiture — traverses C ${tr.b} × ${tr.h} × ${tr.t} tous les ${spacing} mm`,
    kind: 'period',
    section: 'vertical',
    junction: 'period',
    regions: [
      ...sandwich([b2, top - q.roof60, half, top], 'y', BERNE.roofCore, 'Panneau de toiture 60'),
      ...sandwich([-half, top - q.roof60, -b2, top], 'y', BERNE.roofCore, 'Panneau de toiture 60'),
      ...sandwich([-half, top, half, top + q.roof45], 'y', BERNE.roofCore, 'Panneau de toiture 45'),
      rect([-half, top + q.roof45, half, roofTop], 'EPDM', 'EPDM', BERNE.epdm),
      rect([-b2, 0, -b2 + tr.t, tr.h], 'ACIER', 'Traverse — âme'),
      rect([-b2, 0, b2, tr.t], 'ACIER', 'Traverse — aile basse'),
      rect([-b2, tr.h - tr.t, b2, tr.h], 'ACIER', 'Traverse — aile haute'),
    ],
    seeds: { in: [half / 2, -200], out: [half / 2, roofTop + 200] },
    theta: { in: 20, out: -8, rh: 0.6 },
    flanks: [],
    convention: 'external',
    periodWidth: spacing,
    source: ANNEX_A,
  };
}

/** Détails Viewbox de départ (bibliothèque). */
export function viewboxPresets(): DetailSpec[] {
  return [
    boxJunction(),
    boxJunction({ strip: { thickness: 40, overlap: 50, lambda: BERNE.pir } }),
    outerCorner(),
    roofEdge(),
    roofEdge({ channel: 'insulated' }),
    floorEdge(),
    floorPeriod(),
    roofPeriod(),
  ];
}
