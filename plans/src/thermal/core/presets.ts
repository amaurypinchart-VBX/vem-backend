// Détails Viewbox prêts à calculer, paramétrés par la façon dont la box est construite (`ViewboxBuild`).
// - BUILD_VIEWBOX = la Viewbox telle qu'A. Pinchart l'a décrite le 30.11.2026 : rives UPN 160 ; poteaux tube
//   100 × 100 × 5 vides, posés l'un contre l'autre avec du silicone ; plancher = multiplex bakélisé sur rives et
//   solives acier 60 × 100, PIR 100 entre les solives ; toiture = PIR 60 entre les gîtes acier + panneau 45 mm dessus ;
//   murs en panneau sandwich (QuadCore 100 à Berne). Capots PIR 40 / 60 mm autour des poteaux et des rives = solutions.
// - BUILD_BERNE_A = hypothèses de l'annexe A de la spec (pré-calcul de Berne : rives C 163 × 80 × 4, laine 100, etc.),
//   gardées pour comparer au pré-calcul.
// Conventions : mm ; coupe en plan = x le long de la façade, y vers l'extérieur ; coupe verticale = x vers l'intérieur
// (face extérieure de l'ossature à x = 0), y vers le haut. Coupures adiabatiques à ≥ 1 m (EN ISO 10211). Pur.
import type { DetailFlank, DetailRegion, DetailSpec } from './detail';
import { VOID } from './detail';
import type { Source } from './types';
import { RS } from './surface';

export const ANNEX_A: Source = {
  kind: 'spec',
  ref: 'Spec étude thermique, annexe A — hypothèses du pré-calcul de Berne (géométrie mesurée dans le DAE, matériaux supposés)',
  date: '2026-11-30',
};
export const ANSWERS: Source = {
  kind: 'user',
  ref: 'Construction Viewbox décrite par A. Pinchart le 30.11.2026 (rives UPN 160, PIR 100 / 60, panneau 45, poteaux vides + silicone)',
  date: '2026-11-30',
};

/** Couche d'un détail : épaisseur (mm), λ (W/mK), matériau (clé de la bibliothèque) ; `skins` = panneau sandwich à peaux acier 0,5 mm. */
export interface BuildLayer {
  t: number;
  lambda: number;
  material: string;
  name: string;
  skins?: boolean;
}

export interface ViewboxBuild {
  key: string;
  name: string;
  /** rive (haute, basse, de jonction) : hauteur, aile, âme, semelle */
  rim: { name: string; h: number; b: number; tw: number; tf: number };
  /** poteau d'angle (tube carré) */
  post: { b: number; t: number };
  /** entre deux poteaux de box voisines */
  postJoint: BuildLayer;
  /** joint sous le panneau de façade, au-dessus de la rive basse */
  baseJoint: BuildLayer;
  /** panneau de façade (âme + peaux), posé à `recess` mm derrière la face extérieure de l'ossature */
  wall: { t: number; core: number; recess: number; material: string; name: string; lining?: { t: number; lambda: number } };
  roof: {
    /** isolant entre les gîtes (PIR) ou panneau entre traverses (Berne) */
    ins: BuildLayer;
    /** isolant entre gîtes affleurant le dessus des gîtes (sinon : sous l'aile haute de la rive, une seule plaque) */
    flush: boolean;
    panel: BuildLayer;
    membrane?: BuildLayer;
    joist: { h: number; b: number; t: number; spacing: number };
  };
  floor: {
    finish?: BuildLayer;
    board: BuildLayer;
    ins: BuildLayer;
    /** canal de la rive basse : rempli d'isolant, ou isolant seulement sous l'aile haute */
    channel: 'filled' | 'under-flange';
    joist: { b: number; h: number; t: number; spacing: number };
    /** isolant continu sous la structure du plancher (sous les solives et les rives) */
    under?: BuildLayer;
  };
  source: Source;
}

const PIR = (t: number): BuildLayer => ({ t, lambda: 0.022, material: 'PIR-022', name: `PIR ${t} mm` });

export const BUILD_VIEWBOX: ViewboxBuild = {
  key: 'viewbox',
  name: 'Viewbox (rives UPN 160, PIR, panneau 45)',
  rim: { name: 'UPN 160', h: 160, b: 65, tw: 7.5, tf: 10.5 },
  post: { b: 100, t: 5 },
  postJoint: { t: 11, lambda: 0.35, material: 'SILICONE', name: 'Silicone entre poteaux' },
  baseJoint: { t: 3, lambda: 0.35, material: 'SILICONE', name: 'Silicone sous le panneau' },
  wall: { t: 100, core: 0.018, recess: 4, material: 'KINGSPAN-QUADCORE-100', name: 'Panneau QuadCore 100' },
  roof: {
    ins: PIR(60),
    flush: true,
    panel: { t: 45, lambda: 0.022, material: 'PANNEAU-TOIT-45', name: 'Panneau sandwich 45', skins: true },
    membrane: { t: 5, lambda: 0.25, material: 'EPDM', name: 'EPDM' },
    joist: { h: 90, b: 60, t: 3, spacing: 1000 },
  },
  floor: {
    board: { t: 18, lambda: 0.17, material: 'CONTREPLAQUE-700', name: 'Multiplex bakélisé 18' },
    ins: PIR(100),
    channel: 'under-flange',
    joist: { b: 60, h: 100, t: 3, spacing: 1050 },
  },
  source: ANSWERS,
};

/** Hypothèses de matériaux de l'annexe A (λ en W/mK), pour la comparaison au pré-calcul. */
export const BERNE = { steel: 50, quadCore: 0.018, roofCore: 0.022, floorInsulation: 0.035, plywood: 0.13, floorFinish: 0.17, epdm: 0.2, foam: 0.04, pir: 0.022, skin: 0.5 };

export const BUILD_BERNE_A: ViewboxBuild = {
  key: 'berne-annexe-a',
  name: 'Berne — hypothèses du pré-calcul (annexe A)',
  rim: { name: 'C 163 × 80 × 4', h: 163, b: 80, tw: 4, tf: 4 },
  post: { b: 100, t: 5 },
  postJoint: { t: 11, lambda: BERNE.foam, material: 'MOUSSE-JOINT-040', name: 'Joint entre poteaux' },
  baseJoint: { t: 3, lambda: BERNE.foam, material: 'MOUSSE-JOINT-040', name: 'Joint sous le panneau' },
  wall: { t: 100, core: BERNE.quadCore, recess: 4, material: 'KINGSPAN-QUADCORE-100', name: 'Panneau QuadCore 100' },
  roof: {
    ins: { t: 60, lambda: BERNE.roofCore, material: 'PANNEAU-TOIT-60', name: 'Panneau de toiture 60', skins: true },
    flush: false,
    panel: { t: 45, lambda: BERNE.roofCore, material: 'PANNEAU-TOIT-45', name: 'Panneau de toiture 45', skins: true },
    membrane: { t: 5, lambda: BERNE.epdm, material: 'EPDM', name: 'EPDM' },
    joist: { h: 90, b: 60, t: 3, spacing: 1000 },
  },
  floor: {
    finish: { t: 15, lambda: BERNE.floorFinish, material: 'LINOLEUM', name: 'Revêtement de sol' },
    board: { t: 36, lambda: BERNE.plywood, material: 'CONTREPLAQUE-500', name: 'Contreplaqué 2 × 18' },
    ins: { t: 100, lambda: BERNE.floorInsulation, material: 'LAINE-ROCHE-035', name: 'Laine 100' },
    channel: 'filled',
    joist: { b: 50, h: 100, t: 3, spacing: 1050 },
  },
  source: ANNEX_A,
};

/** Capot d'isolant autour d'un poteau ou d'une rive (solution) : épaisseur, côté, λ, débord sur les panneaux voisins. */
export interface Cap {
  t: number;
  /** intérieur (canal rempli / capot côté intérieur), extérieur (capot sur la face extérieure), les deux */
  side: 'inside' | 'outside' | 'both';
  lambda: number;
  overlap: number;
  material?: string;
}
export const capLabel = (c: Cap | undefined | null) =>
  c ? `capot PIR ${c.t ? `${c.t} mm ` : ''}${c.side === 'inside' ? 'intérieur' : c.side === 'outside' ? 'extérieur' : 'intérieur + extérieur'}` : 'sans capot';
const capKey = (c: Cap | undefined) => (c ? `-CAP-${c.side === 'inside' ? 'IN' : c.side === 'outside' ? 'OUT' : 'BOTH'}-${c.t}` : '');
/** Capot d'une rive : t = 0 côté intérieur = canal rempli seulement. */
const rimCapName = (c: Cap) =>
  c.side === 'outside'
    ? capLabel(c)
    : c.t === 0
      ? 'canal rempli d’isolant'
      : `canal rempli + capot PIR ${c.t} mm intérieur${c.side === 'both' ? ' et extérieur' : ''}`;
const isIn = (c?: Cap): c is Cap => c?.side === 'inside' || c?.side === 'both';
const isOut = (c?: Cap): c is Cap => c?.side === 'outside' || c?.side === 'both';

type Rect = [number, number, number, number]; // x0, y0, x1, y1

let seq = 0;
function rect(r: Rect, material: string, name: string, lambda?: number): DetailRegion {
  return { id: `r${++seq}`, name, rect: { x: Math.min(r[0], r[2]), y: Math.min(r[1], r[3]), w: Math.abs(r[2] - r[0]), h: Math.abs(r[3] - r[1]) }, material, lambda, from: 'preset' };
}

const SKIN = 0.5;
/** Couche (panneau sandwich à peaux acier, ou plaque simple), épaisseur suivant l'axe donné. */
function layer(r: Rect, axis: 'x' | 'y', l: BuildLayer, name = l.name): DetailRegion[] {
  const [x0, y0, x1, y1] = r;
  const core = rect(r, l.material, l.skins ? `${name} — âme` : name, l.lambda);
  if (!l.skins) return [core];
  if (axis === 'y') return [core, rect([x0, y0, x1, y0 + SKIN], 'ACIER', `${name} — peau`), rect([x0, y1 - SKIN, x1, y1], 'ACIER', `${name} — peau`)];
  return [core, rect([x0, y0, x0 + SKIN, y1], 'ACIER', `${name} — peau`), rect([x1 - SKIN, y0, x1, y1], 'ACIER', `${name} — peau`)];
}
const wallLayer = (b: ViewboxBuild): BuildLayer => ({ t: b.wall.t, lambda: b.wall.core, material: b.wall.material, name: b.wall.name, skins: true });
const capRegion = (r: Rect, c: Cap, name: string) => rect(r, c.material ?? 'PIR-022', name, c.lambda);

/** R d'une couche (m²K/W). */
export function layerR(l: BuildLayer): number {
  if (!l.skins) return l.t / 1000 / l.lambda;
  return (l.t - 2 * SKIN) / 1000 / l.lambda + (2 * SKIN) / 1000 / 50;
}

/** Tube rectangulaire : acier + intérieur vide (cavité fermée). */
function tube(r: Rect, wall: number, name: string): DetailRegion[] {
  const [x0, y0, x1, y1] = r;
  return [rect(r, 'ACIER', name), rect([x0 + wall, y0 + wall, x1 - wall, y1 - wall], VOID, `${name} — intérieur`)];
}

/** Rive en U / C, âme côté `webAt` (x0 = face extérieure de l'âme), ailes vers +x (dir 1) ou −x (dir −1). */
function rimRegions(b: ViewboxBuild, x0: number, y0: number, dir: 1 | -1, name: string): DetailRegion[] {
  const { h, b: w, tw, tf } = b.rim;
  const xs = (a: number, c: number): [number, number] => (dir > 0 ? [x0 + a, x0 + c] : [x0 - c, x0 - a]);
  const [wa, wb] = xs(0, tw);
  const [fa, fb] = xs(0, w);
  return [
    rect([wa, y0, wb, y0 + h], 'ACIER', `${name} — âme`),
    rect([fa, y0, fb, y0 + tf], 'ACIER', `${name} — aile basse`),
    rect([fa, y0 + h - tf, fb, y0 + h], 'ACIER', `${name} — aile haute`),
  ];
}

/** U du mur courant tel que dessiné (panneau sandwich, flux horizontal). */
export const wallU = (b: ViewboxBuild = BUILD_VIEWBOX) =>
  1 / (RS.si.horizontal + layerR(wallLayer(b)) + (b.wall.lining ? b.wall.lining.t / 1000 / b.wall.lining.lambda : 0) + RS.se);
const liningRegion = (b: ViewboxBuild, r: Rect, name = 'Doublage intérieur') => rect(r, 'PIR-022', name, b.wall.lining?.lambda);
const lt = (b: ViewboxBuild) => b.wall.lining?.t ?? 0;
/** U de la toiture entre les gîtes (sans les gîtes), flux montant. */
export const roofFieldU = (b: ViewboxBuild = BUILD_VIEWBOX) =>
  1 / (RS.si.up + layerR(b.roof.ins) + layerR(b.roof.panel) + (b.roof.membrane ? layerR(b.roof.membrane) : 0) + RS.se);
/** U du plancher entre les solives (sans les solives), flux descendant, dessous à l'air extérieur. */
export const floorFieldU = (b: ViewboxBuild = BUILD_VIEWBOX) =>
  1 / (RS.si.down + (b.floor.finish ? layerR(b.floor.finish) : 0) + layerR(b.floor.board) + layerR(b.floor.ins) + (b.floor.under ? layerR(b.floor.under) : 0) + RS.se);

const base = (b: ViewboxBuild) => ({ theta: { in: 20, out: -8, rh: 0.6 }, convention: 'external' as const, source: b.source });
const CUT = 1000;

/** Jonction de deux box en façade : deux poteaux côte à côte, panneaux de part et d'autre (coupe en plan). */
export function boxJunction(b: ViewboxBuild = BUILD_VIEWBOX, cap?: Cap): DetailSpec {
  const g = b.postJoint.t / 2;
  const P = b.post.b;
  const xL = -(g + P);
  const W = 2 * (g + P + CUT);
  const yo = -b.wall.recess;
  const yi = -b.wall.recess - b.wall.t;
  const regions: DetailRegion[] = [
    ...layer([xL - CUT, yi, xL, yo], 'y', wallLayer(b), `${b.wall.name} (box A)`),
    ...layer([-xL, yi, -xL + CUT, yo], 'y', wallLayer(b), `${b.wall.name} (box B)`),
    ...tube([xL, -P, -g, 0], b.post.t, 'Poteau box A'),
    ...tube([g, -P, -xL, 0], b.post.t, 'Poteau box B'),
    rect([-g, -P, g, 0], b.postJoint.material, b.postJoint.name, b.postJoint.lambda),
  ];
  if (lt(b)) regions.push(liningRegion(b, [xL - CUT, yi - lt(b), -xL + CUT, yi]), liningRegion(b, [xL, yi, -xL, -P], 'Doublage (retrait des poteaux)'));
  const yl = yi - lt(b);
  if (isOut(cap)) regions.push(capRegion([xL - cap.overlap, 0, -xL + cap.overlap, cap.t], cap, 'Capot isolant extérieur'));
  if (isIn(cap))
    regions.push(capRegion([xL, yi, -xL, -P], cap, 'Capot isolant (retrait)'), capRegion([xL - cap.overlap, yl - cap.t, -xL + cap.overlap, yl], cap, 'Capot isolant intérieur'));
  return {
    key: `VBX-JONCTION-${b.key}${capKey(cap)}`,
    name: `Jonction de 2 box en façade (2 poteaux)${cap ? ` + ${capLabel(cap)}` : ''}`,
    kind: 'linear',
    section: 'plan',
    junction: 'box-junction',
    regions,
    seeds: { in: [0, yl - (isIn(cap) ? cap.t : 0) - 250], out: [0, (isOut(cap) ? cap.t : 0) + 60] },
    focus: [xL - 250, yl - 150, -xL + 250, (cap?.t ?? 0) + 80],
    flanks: [{ name: 'Mur', U: wallU(b), lengthExt: W, lengthInt: W }],
    note: `Poteaux tube ${P} × ${P} × ${b.post.t} des deux box, ${b.postJoint.name.toLowerCase()} entre eux ; panneaux posés à ${b.wall.recess} mm de la face extérieure.`,
    ...base(b),
  };
}

/** Angle sortant : un poteau d'angle, panneaux sur les deux façades (coupe en plan). */
export function outerCorner(b: ViewboxBuild = BUILD_VIEWBOX, cap?: Cap): DetailSpec {
  const P = b.post.b;
  const L = P + CUT;
  const inner = b.wall.recess + b.wall.t;
  const regions: DetailRegion[] = [
    ...layer([P, -inner, L, -b.wall.recess], 'y', wallLayer(b), `${b.wall.name} (façade A)`),
    ...layer([b.wall.recess, -L, inner, -P], 'x', wallLayer(b), `${b.wall.name} (façade B)`),
    ...tube([0, -P, P, 0], b.post.t, 'Poteau d’angle'),
  ];
  if (lt(b)) regions.push(liningRegion(b, [inner, -inner - lt(b), L, -inner]), liningRegion(b, [inner, -L, inner + lt(b), -inner]), liningRegion(b, [P, -inner, inner, -P], 'Doublage (angle)'));
  const il = inner + lt(b);
  if (isOut(cap))
    regions.push(capRegion([-cap.t, 0, P + cap.overlap, cap.t], cap, 'Capot isolant extérieur'), capRegion([-cap.t, -P - cap.overlap, 0, 0], cap, 'Capot isolant extérieur'));
  if (isIn(cap))
    regions.push(capRegion([P, -il - cap.t, P + cap.overlap, -il], cap, 'Capot isolant intérieur'), capRegion([il, -P - cap.overlap, il + cap.t, -P], cap, 'Capot isolant intérieur'), capRegion([P, -P - cap.t, il + cap.t, -P], cap, 'Capot isolant intérieur'));
  const ct = isOut(cap) ? cap.t : 0;
  return {
    key: `VBX-ANGLE-${b.key}${capKey(cap)}`,
    name: `Angle sortant (1 poteau)${cap ? ` + ${capLabel(cap)}` : ''}`,
    kind: 'linear',
    section: 'plan',
    junction: 'corner-out',
    regions,
    seeds: { in: [L / 2 + 100, -L / 2 - 100], out: [-60 - ct, 60 + ct] },
    focus: [-100 - ct, -450, 450, 100 + ct],
    flanks: [
      { name: 'Mur façade A', U: wallU(b), lengthExt: L, lengthInt: L - inner },
      { name: 'Mur façade B', U: wallU(b), lengthExt: L, lengthInt: L - inner },
    ],
    ...base(b),
  };
}

/**
 * Angle rentrant : deux façades à 90°, l'extérieur dans le quart x > 0, y > 0 ; un poteau dans l'angle, côté intérieur.
 * Dimensions extérieures depuis l'arête extérieure (0, 0).
 */
export function innerCorner(b: ViewboxBuild = BUILD_VIEWBOX, cap?: Cap): DetailSpec {
  const P = b.post.b;
  const inner = b.wall.recess + b.wall.t;
  const L = CUT;
  const regions: DetailRegion[] = [
    ...layer([0, -inner, L, -b.wall.recess], 'y', wallLayer(b), `${b.wall.name} (façade A)`),
    ...layer([-inner, 0, -b.wall.recess, L], 'x', wallLayer(b), `${b.wall.name} (façade B)`),
    ...tube([-P, -P, 0, 0], b.post.t, 'Poteau d’angle rentrant'),
  ];
  if (lt(b))
    regions.push(
      liningRegion(b, [-inner - lt(b), -inner - lt(b), L, -inner]),
      liningRegion(b, [-inner - lt(b), -inner, -inner, L]),
      liningRegion(b, [-P, -inner, 0, -P], 'Doublage (sous le poteau)'),
      liningRegion(b, [-inner, -P, -P, 0], 'Doublage (à côté du poteau)'),
    );
  if (isIn(cap))
    regions.push(capRegion([-P - cap.t, -inner - lt(b) - cap.t, cap.overlap, -P], cap, 'Capot isolant intérieur'), capRegion([-inner - lt(b) - cap.t, -P - cap.t, -P, cap.overlap], cap, 'Capot isolant intérieur'));
  if (isOut(cap))
    regions.push(capRegion([-b.wall.recess, -b.wall.recess, cap.overlap, cap.t - b.wall.recess], cap, 'Capot isolant extérieur'), capRegion([-b.wall.recess, -b.wall.recess, cap.t - b.wall.recess, cap.overlap], cap, 'Capot isolant extérieur'));
  return {
    key: `VBX-ANGLE-RENTRANT-${b.key}${capKey(cap)}`,
    name: `Angle rentrant (1 poteau)${cap ? ` + ${capLabel(cap)}` : ''}`,
    kind: 'linear',
    section: 'plan',
    junction: 'corner-in',
    regions,
    seeds: { in: [-500, -500], out: [400, 400] },
    focus: [-450, -450, 250, 250],
    flanks: [
      { name: 'Mur façade A', U: wallU(b), lengthExt: L, lengthInt: L + inner },
      { name: 'Mur façade B', U: wallU(b), lengthExt: L, lengthInt: L + inner },
    ],
    ...base(b),
  };
}

/** Isolant entre gîtes / solives contre une rive (canal compris). */
function insAgainstRim(b: ViewboxBuild, x0: number, dir: 1 | -1, cut: number, top: number, l: BuildLayer, flush: boolean, name: string): DetailRegion[] {
  const { b: w, tw, tf } = b.rim;
  const span = (a: number, c: number): [number, number] => (dir > 0 ? [x0 + a, x0 + c] : [x0 - c, x0 - a]);
  if (!flush) {
    const [a, c] = span(tw, cut);
    return layer([a, top - tf - l.t, c, top - tf], 'y', l, name);
  }
  const [ma, mc] = span(w, cut);
  const [ca, cc] = span(tw, w);
  return [...layer([ma, top - l.t, mc, top], 'y', l, name), ...layer([ca, top - tf - l.t, cc, top - tf], 'y', l, `${name} (canal)`)];
}

/** Rive haute : rive en U, mur dessous, toiture (isolant entre gîtes + panneau + membrane) (coupe verticale). */
export function roofEdge(b: ViewboxBuild = BUILD_VIEWBOX, cap?: Cap): DetailSpec {
  const { h, b: w, tw, tf } = b.rim;
  const cutX = 1200;
  const cutY = -1000;
  const top = h;
  const panelTop = top + b.roof.panel.t;
  const roofTop = panelTop + (b.roof.membrane?.t ?? 0);
  const inner = b.wall.recess + b.wall.t;
  const insBottom = b.roof.flush ? top - b.roof.ins.t : top - tf - b.roof.ins.t;
  const regions: DetailRegion[] = [
    ...layer([b.wall.recess, cutY, inner, 0], 'x', wallLayer(b), b.wall.name),
    ...insAgainstRim(b, b.roof.ins.skins && !b.roof.flush ? b.wall.recess - tw : 0, 1, cutX, top, b.roof.ins, b.roof.flush, b.roof.ins.name),
    ...layer([0, top, cutX, panelTop], 'y', b.roof.panel),
    ...(b.roof.membrane ? [rect([0, panelTop, cutX, roofTop], b.roof.membrane.material, b.roof.membrane.name, b.roof.membrane.lambda)] : []),
    ...rimRegions(b, 0, 0, 1, `Rive haute ${b.rim.name}`),
  ];
  if (lt(b)) regions.push(liningRegion(b, [inner, cutY, inner + lt(b), 0]));
  if (isIn(cap)) {
    regions.push(capRegion([tw, tf, w, top - tf - b.roof.ins.t], cap, 'Isolant dans le canal de la rive'));
    // capot intérieur en L : contre le bout des ailes de la rive, jusqu'à l'isolant de toiture, et sur le haut du mur
    if (cap.t > 0) {
      const xi = inner + lt(b);
      regions.push(capRegion([w, 0, xi + cap.t, insBottom], cap, 'Capot isolant intérieur sur la rive'), capRegion([xi, -cap.overlap, xi + cap.t, 0], cap, 'Capot isolant intérieur (retour sur le mur)'));
    }
  }
  if (isOut(cap)) regions.push(capRegion([-cap.t, -cap.overlap, 0, roofTop], cap, 'Capot isolant extérieur sur la rive'));
  const ct = isOut(cap) ? cap.t : 0;
  return {
    key: `VBX-RIVE-HAUTE-${b.key}${capKey(cap)}`,
    name: `Rive haute ${b.rim.name}${cap ? ` + ${rimCapName(cap)}` : ' — canal ouvert sur le plénum'}`,
    kind: 'linear',
    section: 'vertical',
    junction: 'roof-edge',
    regions,
    seeds: { in: [600, -400], out: [-60 - ct, roofTop + 60] },
    focus: [-100 - ct, -250, 500, roofTop + 100],
    flanks: [
      { name: 'Mur', U: wallU(b), lengthExt: roofTop - cutY, lengthInt: insBottom - cutY },
      { name: 'Toiture', U: roofFieldU(b), lengthExt: cutX, lengthInt: cutX - inner },
    ],
    note: 'Le canal de la rive (côté intérieur) donne sur le plénum chauffé, au-dessus du plafond suspendu.',
    ...base(b),
  };
}

/** Rive basse : rive en U, plancher (plaque + isolant entre solives), mur dessus ; dessous à l'air extérieur. */
export function floorEdge(b: ViewboxBuild = BUILD_VIEWBOX, cap?: Cap): DetailSpec {
  const { h, b: w, tw, tf } = b.rim;
  const cutX = 1200;
  const top = h;
  const boardTop = top + b.floor.board.t;
  const fin = boardTop + (b.floor.finish?.t ?? 0);
  const inner = b.wall.recess + b.wall.t;
  const panel0 = top + b.baseJoint.t;
  const cutY = fin + 1000;
  const regions: DetailRegion[] = [
    rect([w, top - b.floor.ins.t, cutX, top], b.floor.ins.material, b.floor.ins.name, b.floor.ins.lambda),
    b.floor.channel === 'filled'
      ? rect([tw, tf, w, top - tf], b.floor.ins.material, `${b.floor.ins.name} (canal)`, b.floor.ins.lambda)
      : rect([tw, top - tf - b.floor.ins.t, w, top - tf], b.floor.ins.material, `${b.floor.ins.name} (canal)`, b.floor.ins.lambda),
    rect([inner, top, cutX, boardTop], b.floor.board.material, b.floor.board.name, b.floor.board.lambda),
    ...(b.floor.finish ? [rect([inner, boardTop, cutX, fin], b.floor.finish.material, b.floor.finish.name, b.floor.finish.lambda)] : []),
    rect([b.wall.recess, top, inner, panel0], b.baseJoint.material, b.baseJoint.name, b.baseJoint.lambda),
    ...layer([b.wall.recess, panel0, inner, cutY], 'x', wallLayer(b), b.wall.name),
    ...rimRegions(b, 0, 0, 1, `Rive basse ${b.rim.name}`),
  ];
  if (lt(b)) regions.push(liningRegion(b, [inner, fin, inner + lt(b), cutY]));
  const ut = b.floor.under?.t ?? 0;
  if (b.floor.under) {
    // sous la rive et sous l'isolant du plancher (entre les solives, l'isolant descend jusqu'à la plaque continue)
    regions.push(rect([0, -ut, cutX, 0], b.floor.under.material, b.floor.under.name, b.floor.under.lambda));
    regions.push(rect([w, 0, cutX, top - b.floor.ins.t], b.floor.under.material, `${b.floor.under.name} (calage)`, b.floor.under.lambda));
  }
  if (isIn(cap)) regions.push(capRegion([tw, tf, w, top - tf], cap, 'Isolant dans le canal de la rive'));
  if (isOut(cap)) regions.push(capRegion([-cap.t, -cap.overlap, 0, top + cap.overlap], cap, 'Capot isolant extérieur sur la rive'));
  const ct = isOut(cap) ? cap.t : 0;
  return {
    key: `VBX-RIVE-BASSE-${b.key}${capKey(cap)}`,
    name: `Rive basse ${b.rim.name} — plancher isolé${cap ? ` + ${cap.side === 'inside' ? 'canal rempli d’isolant' : capLabel(cap)}` : ''}`,
    kind: 'linear',
    section: 'vertical',
    junction: 'floor-edge',
    regions,
    seeds: { in: [600, fin + 400], out: [-60 - ct, -60 - ut] },
    focus: [-100 - ct, -100 - ut, 500, fin + 250],
    flanks: [
      { name: 'Mur', U: wallU(b), lengthExt: cutY, lengthInt: cutY - fin },
      { name: 'Plancher', U: floorFieldU(b), lengthExt: cutX, lengthInt: cutX - inner },
    ],
    note: `Dessous du plancher à l’air extérieur ; canal de la rive basse ${b.floor.channel === 'filled' ? 'rempli d’isolant' : 'isolé seulement sous l’aile haute'}.`,
    ...base(b),
  };
}

/** Jonction de toiture entre deux box : deux rives dos à dos sous le panneau de toiture (coupe verticale). */
export function roofJunction(b: ViewboxBuild = BUILD_VIEWBOX, cap?: Cap): DetailSpec {
  const { h, b: w, tw, tf } = b.rim;
  const g = b.postJoint.t / 2;
  const cut = 1200;
  const top = h;
  const panelTop = top + b.roof.panel.t;
  const roofTop = panelTop + (b.roof.membrane?.t ?? 0);
  const regions: DetailRegion[] = [
    ...insAgainstRim(b, -g, -1, cut, top, b.roof.ins, b.roof.flush, `${b.roof.ins.name} (box A)`),
    ...insAgainstRim(b, g, 1, cut, top, b.roof.ins, b.roof.flush, `${b.roof.ins.name} (box B)`),
    ...layer([-cut, top, cut, panelTop], 'y', b.roof.panel),
    ...(b.roof.membrane ? [rect([-cut, panelTop, cut, roofTop], b.roof.membrane.material, b.roof.membrane.name, b.roof.membrane.lambda)] : []),
    ...rimRegions(b, -g, 0, -1, `Rive box A ${b.rim.name}`),
    ...rimRegions(b, g, 0, 1, `Rive box B ${b.rim.name}`),
    rect([-g, 0, g, top], b.postJoint.material, b.postJoint.name, b.postJoint.lambda),
  ];
  if (isIn(cap)) {
    const insBot = b.roof.flush ? top - tf - b.roof.ins.t : top - tf - b.roof.ins.t;
    regions.push(capRegion([-g - w, tf, -g - tw, insBot], cap, 'Isolant dans le canal (box A)'), capRegion([g + tw, tf, g + w, insBot], cap, 'Isolant dans le canal (box B)'));
  }
  return {
    key: `VBX-JONCTION-TOIT-${b.key}${capKey(cap)}`,
    name: `Jonction de toiture entre 2 box (rives ${b.rim.name} dos à dos)${cap ? ` + ${cap.side === 'inside' ? 'canaux remplis d’isolant' : capLabel(cap)}` : ''}`,
    kind: 'linear',
    section: 'vertical',
    junction: 'roof-junction',
    regions,
    seeds: { in: [600, -300], out: [600, roofTop + 80] },
    focus: [-350, -150, 350, roofTop + 100],
    flanks: [{ name: 'Toiture', U: roofFieldU(b), lengthExt: 2 * cut, lengthInt: 2 * cut }],
    ...base(b),
  };
}

/** Jonction de plancher entre deux box : deux rives dos à dos sous la plaque, dessous à l'air extérieur. */
export function floorJunction(b: ViewboxBuild = BUILD_VIEWBOX, cap?: Cap): DetailSpec {
  const { h, b: w, tw, tf } = b.rim;
  const g = b.postJoint.t / 2;
  const cut = 1200;
  const top = h;
  const boardTop = top + b.floor.board.t;
  const fin = boardTop + (b.floor.finish?.t ?? 0);
  const ins = (x0: number, dir: 1 | -1, name: string): DetailRegion[] => {
    const s = (a: number, c: number): Rect => (dir > 0 ? [x0 + a, 0, x0 + c, 0] : [x0 - c, 0, x0 - a, 0]);
    const [ma, , mc] = s(w, cut);
    const [ca, , cc] = s(tw, w);
    return [
      rect([ma, top - b.floor.ins.t, mc, top], b.floor.ins.material, name, b.floor.ins.lambda),
      b.floor.channel === 'filled'
        ? rect([ca, tf, cc, top - tf], b.floor.ins.material, `${name} (canal)`, b.floor.ins.lambda)
        : rect([ca, top - tf - b.floor.ins.t, cc, top - tf], b.floor.ins.material, `${name} (canal)`, b.floor.ins.lambda),
    ];
  };
  const regions: DetailRegion[] = [
    ...ins(-g, -1, `${b.floor.ins.name} (box A)`),
    ...ins(g, 1, `${b.floor.ins.name} (box B)`),
    rect([-cut, top, cut, boardTop], b.floor.board.material, b.floor.board.name, b.floor.board.lambda),
    ...(b.floor.finish ? [rect([-cut, boardTop, cut, fin], b.floor.finish.material, b.floor.finish.name, b.floor.finish.lambda)] : []),
    ...rimRegions(b, -g, 0, -1, `Rive box A ${b.rim.name}`),
    ...rimRegions(b, g, 0, 1, `Rive box B ${b.rim.name}`),
    rect([-g, 0, g, top], b.postJoint.material, b.postJoint.name, b.postJoint.lambda),
  ];
  const ut = b.floor.under?.t ?? 0;
  if (b.floor.under)
    regions.push(
      rect([-cut, -ut, cut, 0], b.floor.under.material, b.floor.under.name, b.floor.under.lambda),
      rect([-cut, 0, -g - w, top - b.floor.ins.t], b.floor.under.material, `${b.floor.under.name} (calage)`, b.floor.under.lambda),
      rect([g + w, 0, cut, top - b.floor.ins.t], b.floor.under.material, `${b.floor.under.name} (calage)`, b.floor.under.lambda),
    );
  if (isIn(cap)) regions.push(capRegion([-g - w, tf, -g - tw, top - tf], cap, 'Isolant dans le canal (box A)'), capRegion([g + tw, tf, g + w, top - tf], cap, 'Isolant dans le canal (box B)'));
  if (isOut(cap)) regions.push(capRegion([-g - w - cap.overlap, -ut - cap.t, g + w + cap.overlap, -ut], cap, 'Capot isolant sous les rives'));
  const ot = (isOut(cap) ? (cap?.t ?? 0) : 0) + ut;
  return {
    key: `VBX-JONCTION-PLANCHER-${b.key}${capKey(cap)}`,
    name: `Jonction de plancher entre 2 box (rives ${b.rim.name} dos à dos)${cap ? ` + ${cap.side === 'inside' ? 'canaux remplis d’isolant' : capLabel(cap)}` : ''}`,
    kind: 'linear',
    section: 'vertical',
    junction: 'floor-junction',
    regions,
    seeds: { in: [600, fin + 300], out: [600, -120 - ot] },
    focus: [-350, -100 - ot, 350, fin + 150],
    flanks: [{ name: 'Plancher', U: floorFieldU(b), lengthExt: 2 * cut, lengthInt: 2 * cut }],
    ...base(b),
  };
}

/** Plancher : une période de solives acier (U équivalent). */
export function floorPeriod(b: ViewboxBuild = BUILD_VIEWBOX): DetailSpec {
  const f = b.floor;
  const top = 0;
  const ins0 = top - f.ins.t;
  const boardTop = top + f.board.t;
  const fin = boardTop + (f.finish?.t ?? 0);
  const half = f.joist.spacing / 2;
  const jb = f.joist.b / 2;
  return {
    key: `VBX-PLANCHER-PERIODE-${b.key}`,
    name: `Plancher — solives acier ${f.joist.b} × ${f.joist.h} × ${f.joist.t} tous les ${f.joist.spacing} mm`,
    kind: 'period',
    section: 'vertical',
    junction: 'period',
    regions: [
      rect([-half, ins0, half, top], f.ins.material, f.ins.name, f.ins.lambda),
      rect([-half, top, half, boardTop], f.board.material, f.board.name, f.board.lambda),
      ...(f.finish ? [rect([-half, boardTop, half, fin], f.finish.material, f.finish.name, f.finish.lambda)] : []),
      ...tube([-jb, top - f.joist.h, jb, top], f.joist.t, 'Solive'),
      ...(f.under
        ? [
            rect([-half, Math.min(ins0, top - f.joist.h) - f.under.t, half, Math.min(ins0, top - f.joist.h)], f.under.material, f.under.name, f.under.lambda),
            ...(ins0 > top - f.joist.h ? [rect([-half, top - f.joist.h, -jb, ins0], f.under.material, `${f.under.name} (calage)`, f.under.lambda), rect([jb, top - f.joist.h, half, ins0], f.under.material, `${f.under.name} (calage)`, f.under.lambda)] : []),
          ]
        : []),
    ],
    seeds: { in: [0, fin + 200], out: [0, Math.min(ins0, top - f.joist.h) - (f.under?.t ?? 0) - 200] },
    flanks: [],
    periodWidth: f.joist.spacing,
    ...base(b),
  };
}

/** Toiture : une période de gîtes / traverses en C (U équivalent). */
export function roofPeriod(b: ViewboxBuild = BUILD_VIEWBOX): DetailSpec {
  const r = b.roof;
  const half = r.joist.spacing / 2;
  const top = r.joist.h;
  const b2 = r.joist.b / 2;
  const panelTop = top + r.panel.t;
  const roofTop = panelTop + (r.membrane?.t ?? 0);
  return {
    key: `VBX-TOITURE-PERIODE-${b.key}`,
    name: `Toiture — gîtes C ${r.joist.b} × ${r.joist.h} × ${r.joist.t} tous les ${r.joist.spacing} mm`,
    kind: 'period',
    section: 'vertical',
    junction: 'period',
    regions: [
      ...layer([b2, top - r.ins.t, half, top], 'y', r.ins),
      ...layer([-half, top - r.ins.t, -b2, top], 'y', r.ins),
      ...layer([-half, top, half, panelTop], 'y', r.panel),
      ...(r.membrane ? [rect([-half, panelTop, half, roofTop], r.membrane.material, r.membrane.name, r.membrane.lambda)] : []),
      rect([-b2, 0, -b2 + r.joist.t, r.joist.h], 'ACIER', 'Gîte — âme'),
      rect([-b2, 0, b2, r.joist.t], 'ACIER', 'Gîte — aile basse'),
      rect([-b2, r.joist.h - r.joist.t, b2, r.joist.h], 'ACIER', 'Gîte — aile haute'),
    ],
    seeds: { in: [half / 2, -200], out: [half / 2, roofTop + 200] },
    flanks: [],
    periodWidth: r.joist.spacing,
    ...base(b),
  };
}

/** Détail d'un type de jonction (moteur de l'étude). */
export type JunctionClass = 'box-junction' | 'corner-out' | 'corner-in' | 'roof-edge' | 'floor-edge' | 'roof-junction' | 'floor-junction';
export const JUNCTION_PRESET: Record<JunctionClass, (b: ViewboxBuild, cap?: Cap) => DetailSpec> = {
  'box-junction': boxJunction,
  'corner-out': outerCorner,
  'corner-in': innerCorner,
  'roof-edge': roofEdge,
  'floor-edge': floorEdge,
  'roof-junction': roofJunction,
  'floor-junction': floorJunction,
};

/** Détails Viewbox de départ (bibliothèque). */
export function viewboxPresets(b: ViewboxBuild = BUILD_VIEWBOX): DetailSpec[] {
  const pir = (t: number, side: Cap['side']): Cap => ({ t, side, lambda: 0.022, overlap: 50 });
  return [
    boxJunction(b),
    boxJunction(b, pir(40, 'outside')),
    boxJunction(b, pir(60, 'inside')),
    outerCorner(b),
    innerCorner(b),
    roofEdge(b),
    roofEdge(b, pir(0, 'inside')),
    roofEdge(b, pir(40, 'outside')),
    floorEdge(b),
    roofJunction(b),
    floorJunction(b),
    floorPeriod(b),
    roofPeriod(b),
  ];
}

/** Le même détail que `flanks` mais avec d'autres U de paroi (études : U calculés en 2D pour toit / plancher). */
export function withFlankU(d: DetailSpec, u: Partial<Record<'Mur' | 'Toiture' | 'Plancher', number>>): DetailSpec {
  const flanks: DetailFlank[] = d.flanks.map((f) => {
    const k = (Object.keys(u) as Array<keyof typeof u>).find((x) => f.name.startsWith(x));
    return k && u[k] !== undefined ? { ...f, U: u[k] } : f;
  });
  return { ...d, flanks };
}
