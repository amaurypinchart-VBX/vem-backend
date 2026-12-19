// Détails Viewbox prêts à calculer, paramétrés par la façon dont la box est construite (`ViewboxBuild`).
// - BUILD_VIEWBOX = la Viewbox telle qu'A. Pinchart l'a décrite le 30.11.2026 : rives UPN 160 ; poteaux tube
//   100 × 100 × 5 vides, posés l'un contre l'autre avec du silicone ; plancher = multiplex bakélisé sur rives et
//   solives acier 60 × 100, PIR 100 entre les solives ; toiture = PIR 60 entre les gîtes acier + panneau 45 mm dessus ;
//   murs en panneau sandwich (QuadCore 100 à Berne). Capots PIR 40 / 60 mm autour des poteaux et des rives = solutions.
// - BUILD_BERNE_A = hypothèses de l'annexe A de la spec (pré-calcul de Berne : rives C 163 × 80 × 4, laine 100, etc.),
//   gardées pour comparer au pré-calcul.
// Conventions : mm ; coupe en plan = x le long de la façade, y vers l'extérieur ; coupe verticale = x vers l'intérieur
// (face extérieure de l'ossature à x = 0), y vers le haut. Coupures adiabatiques à ≥ 1 m (EN ISO 10211). Pur.
import type { DetailDisplay, DetailFlank, DetailRegion, DetailSpec } from './detail';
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

/**
 * Couche d'un détail : épaisseur (mm), λ (W/mK), matériau (clé de la bibliothèque) ; `skins` = panneau sandwich à peaux
 * métalliques 0,5 mm, en `skin` (clé de matériau, absent = acier ; « ALU » = tôles aluminium).
 */
export interface BuildLayer {
  t: number;
  lambda: number;
  material: string;
  name: string;
  skins?: boolean;
  skin?: string;
}

/**
 * Couche d'une paroi dessinée couche par couche (paroi type de la bibliothèque), de l'intérieur vers l'extérieur.
 * `membrane` = film mince (pare-vapeur, pare-pluie) : dessiné en trait, pas calculé (résistance négligée).
 * `lambda` absent sur une couche qui n'est pas une membrane = λ lu dans la bibliothèque (clé `material`).
 */
export interface WallDrawLayer {
  t: number;
  lambda?: number;
  material: string;
  name: string;
  membrane?: boolean;
  vapour?: boolean;
  skins?: boolean;
  /** lattage dans la couche : compté dans son λ (équivalent), dessiné en plus dans la coupe du mur courant */
  battens?: { material: string; width: number; spacing: number };
}

/** Montants de la paroi : section (largeur dans le plan de la paroi × profondeur), entraxe, couche, forme. */
export interface WallDrawFraming {
  material: string;
  name: string;
  width: number;
  depth: number;
  spacing: number;
  /** indice dans `WallDraw.layers` */
  layer: number;
  wall?: number;
  shape: 'solid' | 'tube' | 'c';
}

/**
 * Paroi type dessinée dans les détails à la place du panneau : posée dans le plan de l'ossature Viewbox, au nu
 * extérieur des poteaux (une paroi plus épaisse que les poteaux passe derrière eux) ; lame d'air fortement ventilée
 * et bardage par-dessus, poteaux et rives compris.
 */
export interface WallDraw {
  key: string;
  name: string;
  /** couches calculées (et membranes), de l'intérieur vers l'extérieur, jusqu'à la lame d'air ventilée */
  layers: WallDrawLayer[];
  /** lame d'air fortement ventilée (mm) : remplacée dans le calcul par une couche de résistance Rsi − Rse */
  vented?: number;
  /** lattage dans la lame fortement ventilée (porte le bardage) : dessiné, hors calcul comme la lame */
  ventedBattens?: { material: string; width: number; spacing: number };
  /** couches au-delà de la lame ventilée (bardage) : dessinées, hors calcul */
  outer: WallDrawLayer[];
  framing?: WallDrawFraming;
  /** U équivalent avec l'ossature (calcul 2D de la période), flancs des coupes en plan */
  Ueq?: number;
  /** pose par rapport à la box (défaut : à fleur, rien par l'extérieur) */
  pose?: WallPose;
}

/**
 * Pose d'une paroi dessinée (A. Pinchart 30.11.2026 : « on ne vient pas par l'extérieur mettre de l'isolant sur les
 * poteaux, on reste à fleur de la box ; si l'isolation des murs doit dépasser un peu, elle ne remonte pas sur le
 * plafond ni ne descend sur le sol : on réisole par l'intérieur ; toujours pouvoir donner le choix »).
 * `out` = de combien la face extérieure de la paroi (bardage compris) dépasse la face extérieure de la box ; ce qui
 * dépasse passe devant les poteaux (`overPosts`) et devant les rives haute / basse (`overRims`) ou non.
 *
 * « À fleur » (réglage par défaut, `out` 0 sans `cladding`) = ce qui est calculé est dans la box, le pare-pluie au nu
 * extérieur des poteaux et revenant sur eux ; la lame d'air ventilée et le bardage (hors calcul) sont devant, poteaux
 * et rives compris (A. Pinchart 08.12.2026 : « ce qui est à fleur de mon poteau, c'est le pare-pluie ; il revient
 * sur les poteaux ; la lame d'air et le bois résineux sont après les poteaux »). `cladding` = l'ancienne lecture :
 * tout dans la box, bardage compris (lame d'air et bardage entre les poteaux). Voir `effectivePose`.
 */
export interface WallPose {
  out: number;
  overPosts: boolean;
  overRims: boolean;
  /** pose donnée par les couches de la paroi cochées « par l'extérieur, tout autour » (prioritaire sur le réglage) */
  fromLayers?: boolean;
  /** bardage à fleur de la box : lame d'air et bardage entre les poteaux, rien devant (choix explicite) */
  cladding?: boolean;
  /** posée « à fleur » par défaut : pare-pluie au nu des poteaux, lame d'air et bardage devant (calculé par `effectivePose`) */
  flush?: boolean;
}
export const POSE_FLUSH: WallPose = { out: 0, overPosts: false, overRims: false };
export const POSE_CLADDING: WallPose = { out: 0, overPosts: false, overRims: false, cladding: true };

/** Gîtes / solives : forme et matière (absent = C acier en toiture, tube acier au plancher). */
export interface JoistKind {
  shape?: 'c' | 'tube' | 'solid';
  material?: string;
}

export interface ViewboxBuild {
  key: string;
  /** révision de la construction Viewbox (2 = toiture PIR à film alu + panneau à tôles alu, 01.12.2026) */
  rev?: number;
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
  wall: { t: number; core: number; recess: number; material: string; name: string; lining?: { t: number; lambda: number }; draw?: WallDraw };
  roof: {
    /** isolant entre les gîtes (PIR) ou panneau entre traverses (Berne) */
    ins: BuildLayer;
    /** isolant entre gîtes affleurant le dessus des gîtes (sinon : sous l'aile haute de la rive, une seule plaque) */
    flush: boolean;
    panel: BuildLayer;
    /**
     * panneau posé entre les rives, à fleur du haut des rives (gîtes et isolant descendus d'autant) : seule la membrane
     * couvre l'acier des rives — Permabox de Berne, mesuré dans le DAE (02.12.2026). Absent = panneau par-dessus les rives.
     */
    inRim?: boolean;
    membrane?: BuildLayer;
    /** couches en plus sur le panneau, sous la membrane (de bas en haut) : isolant par-dessus, OSB… */
    above?: BuildLayer[];
    /** plafond sous les gîtes (de haut en bas) : plaque, isolant, faux plafond… ; il ferme le plénum */
    below?: BuildLayer[];
    joist: { h: number; b: number; t: number; spacing: number } & JoistKind;
  };
  floor: {
    finish?: BuildLayer;
    board: BuildLayer;
    ins: BuildLayer;
    /** canal de la rive basse : rempli d'isolant, ou isolant seulement sous l'aile haute */
    channel: 'filled' | 'under-flange';
    /**
     * plaque et revêtement posés entre les rives, le revêtement à fleur du haut des rives (isolant descendu d'autant) :
     * Permabox de Berne, mesuré dans le DAE (02.12.2026). Absent = plaque posée sur les rives.
     */
    inRim?: boolean;
    joist: { b: number; h: number; t: number; spacing: number } & JoistKind;
    /** isolant continu sous la structure du plancher (sous les solives et les rives) */
    under?: BuildLayer;
    /** couches en plus sur la plaque, sous le revêtement (de bas en haut) : isolant, chape… */
    above?: BuildLayer[];
    /** couches sous tout le plancher, sous l'isolant continu (de haut en bas) : plaque de protection… */
    below?: BuildLayer[];
  };
  /**
   * box posée sur une box : vide d'air entre le dessus de la toiture du bas (membrane) et le bas de la rive de plancher
   * du haut (mm ; absent = STACK_GAP). `band` = isolant posé par l'extérieur sur toute la hauteur de la jonction (rive du
   * bas, vide, rive du haut, débord de `STACK_BAND_OVERLAP` sur les murs) : le vide est alors chaud ; sans `band`, la
   * coupe ferme le vide par une tôle (ancien cas). Un vide derrière un parement non isolé est traité ouvert par l'étude.
   */
  stack?: { gap: number; band?: BuildLayer };
  source: Source;
}

const PIR = (t: number): BuildLayer => ({ t, lambda: 0.022, material: 'PIR-022', name: `PIR ${t} mm` });
/** PIR à parements aluminium (étanche à la vapeur, joints scotchés) — PIR de toiture entre les gîtes (A. Pinchart 01.12.2026). */
const PIR_ALU = (t: number): BuildLayer => ({ t, lambda: 0.022, material: 'PIR-ALU-022', name: `PIR ${t} mm à film aluminium` });

export const BUILD_VIEWBOX: ViewboxBuild = {
  key: 'viewbox',
  rev: 2,
  name: 'Viewbox (rives UPN 160, PIR, panneau 45)',
  rim: { name: 'UPN 160', h: 160, b: 65, tw: 7.5, tf: 10.5 },
  post: { b: 100, t: 5 },
  postJoint: { t: 11, lambda: 0.35, material: 'SILICONE', name: 'Silicone entre poteaux' },
  baseJoint: { t: 3, lambda: 0.35, material: 'SILICONE', name: 'Silicone sous le panneau' },
  wall: { t: 100, core: 0.018, recess: 4, material: 'KINGSPAN-QUADCORE-100', name: 'Panneau QuadCore 100' },
  roof: {
    ins: PIR_ALU(60),
    flush: true,
    panel: { t: 45, lambda: 0.022, material: 'PANNEAU-TOIT-45', name: 'Panneau sandwich 45 (tôles alu)', skins: true, skin: 'ALU' },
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

/**
 * Construction Viewbox d'une étude enregistrée avant une révision : la toiture passe au PIR à film aluminium et au
 * panneau à tôles aluminium (réponse du 01.12.2026) — seulement là où l'ancienne valeur par défaut est restée.
 */
export function upgradeBuild(b: ViewboxBuild): ViewboxBuild {
  if (b.key !== 'viewbox' || (b.rev ?? 1) >= 2) return b;
  const ins = b.roof.ins.material === 'PIR-022' ? { ...b.roof.ins, material: 'PIR-ALU-022', name: `PIR ${b.roof.ins.t} mm à film aluminium` } : b.roof.ins;
  const panel = b.roof.panel.material === 'PANNEAU-TOIT-45' && !b.roof.panel.skin ? { ...b.roof.panel, skin: 'ALU', name: `${b.roof.panel.name} (tôles alu)` } : b.roof.panel;
  return { ...b, rev: 2, roof: { ...b.roof, ins, panel } };
}

/** Hypothèses de matériaux de l'annexe A (λ en W/mK), pour la comparaison au pré-calcul. */
export const BERNE = { steel: 50, quadCore: 0.018, roofCore: 0.022, floorInsulation: 0.035, plywood: 0.13, floorFinish: 0.17, epdm: 0.2, foam: 0.04, pir: 0.022, skin: 0.5 };

export const BUILD_BERNE_A: ViewboxBuild = {
  key: 'berne-annexe-a',
  name: 'Permabox de Berne (rives C 163, toiture et plancher entre les rives ; mesuré dans le DAE, matériaux de l’annexe A)',
  rim: { name: 'C 163 × 80 × 4', h: 163, b: 80, tw: 4, tf: 4 },
  post: { b: 100, t: 5 },
  postJoint: { t: 11, lambda: BERNE.foam, material: 'MOUSSE-JOINT-040', name: 'Joint entre poteaux' },
  baseJoint: { t: 3, lambda: BERNE.foam, material: 'MOUSSE-JOINT-040', name: 'Joint sous le panneau' },
  wall: { t: 100, core: BERNE.quadCore, recess: 4, material: 'KINGSPAN-QUADCORE-100', name: 'Panneau QuadCore 100' },
  roof: {
    ins: { t: 60, lambda: BERNE.roofCore, material: 'PANNEAU-TOIT-60', name: 'Panneau de toiture 60', skins: true },
    flush: false,
    panel: { t: 45, lambda: BERNE.roofCore, material: 'PANNEAU-TOIT-45', name: 'Panneau de toiture 45', skins: true },
    // mesuré dans le DAE de Berne (02.12.2026) : panneau 45 entre les rives, à fleur du haut des rives, EPDM par-dessus
    inRim: true,
    membrane: { t: 5, lambda: BERNE.epdm, material: 'EPDM', name: 'EPDM' },
    joist: { h: 90, b: 60, t: 3, spacing: 1000 },
  },
  floor: {
    finish: { t: 15, lambda: BERNE.floorFinish, material: 'LINOLEUM', name: 'Revêtement de sol' },
    board: { t: 36, lambda: BERNE.plywood, material: 'CONTREPLAQUE-500', name: 'Contreplaqué 2 × 18' },
    ins: { t: 100, lambda: BERNE.floorInsulation, material: 'LAINE-ROCHE-035', name: 'Laine 100' },
    channel: 'filled',
    joist: { b: 50, h: 100, t: 3, spacing: 1050 },
    // mesuré dans le DAE de Berne : plaque 2 × 18 entre les rives de plancher, revêtement au niveau du haut des rives
    inRim: true,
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
  /** matériau / produit de la bibliothèque (absent = PIR λ 0,022) */
  material?: string;
  /** capot de l'étude (« Mes capots ») : identifiant et nom affiché (produit) */
  id?: string;
  name?: string;
}
/** Nom de l'isolant d'un capot dans les textes (« PIR » par défaut, sinon le nom donné). */
export const capMat = (c: Cap) => c.name?.trim() || 'PIR';
export const capLabel = (c: Cap | undefined | null) =>
  c ? `capot ${capMat(c)} ${c.t ? `${c.t} mm ` : ''}${c.side === 'inside' ? 'intérieur' : c.side === 'outside' ? 'extérieur' : 'intérieur + extérieur'}` : 'sans capot';
/** Suffixe de clé d'un capot d'un autre matériau / λ / recouvrement que le PIR standard (clés des capots PIR inchangées). */
export const capExtra = (c: Cap) => `${c.material && c.material !== 'PIR-022' ? `-${c.material}` : ''}${c.lambda !== 0.022 ? `-L${c.lambda}` : ''}${c.overlap !== 50 ? `-O${c.overlap}` : ''}`;
const capKey = (c: Cap | undefined) => (c ? `-CAP-${c.side === 'inside' ? 'IN' : c.side === 'outside' ? 'OUT' : 'BOTH'}-${c.t}${capExtra(c)}` : '');
/** Capot d'une rive : t = 0 côté intérieur = canal rempli seulement. */
const rimCapName = (c: Cap) =>
  c.side === 'outside'
    ? capLabel(c)
    : c.t === 0
      ? 'canal rempli d’isolant'
      : `canal rempli + capot ${capMat(c)} ${c.t} mm intérieur${c.side === 'both' ? ' et extérieur' : ''}`;
const isIn = (c?: Cap): c is Cap => c?.side === 'inside' || c?.side === 'both';
const isOut = (c?: Cap): c is Cap => c?.side === 'outside' || c?.side === 'both';

type Rect = [number, number, number, number]; // x0, y0, x1, y1

let seq = 0;
function rect(r: Rect, material: string, name: string, lambda?: number): DetailRegion {
  return { id: `r${++seq}`, name, rect: { x: Math.min(r[0], r[2]), y: Math.min(r[1], r[3]), w: Math.abs(r[2] - r[0]), h: Math.abs(r[3] - r[1]) }, material, lambda, from: 'preset' };
}

const SKIN = 0.5;
/** λ des peaux métalliques des panneaux sandwich (W/mK), par clé de matériau (EN ISO 10456, mêmes valeurs que la bibliothèque). */
const SKIN_LAMBDA: Record<string, number> = { ACIER: 50, ALU: 160, INOX: 17 };
const skinOf = (l: BuildLayer) => l.skin ?? 'ACIER';
/** Couche (panneau sandwich à peaux métalliques, ou plaque simple), épaisseur suivant l'axe donné. */
function layer(r: Rect, axis: 'x' | 'y', l: BuildLayer, name = l.name): DetailRegion[] {
  const [x0, y0, x1, y1] = r;
  const core = rect(r, l.material, l.skins ? `${name} — âme` : name, l.lambda);
  if (!l.skins) return [core];
  const sk = skinOf(l);
  if (axis === 'y') return [core, rect([x0, y0, x1, y0 + SKIN], sk, `${name} — peau`), rect([x0, y1 - SKIN, x1, y1], sk, `${name} — peau`)];
  return [core, rect([x0, y0, x0 + SKIN, y1], sk, `${name} — peau`), rect([x1 - SKIN, y0, x1, y1], sk, `${name} — peau`)];
}
const wallLayer = (b: ViewboxBuild): BuildLayer => ({ t: b.wall.t, lambda: b.wall.core, material: b.wall.material, name: b.wall.name, skins: true });
const capRegion = (r: Rect, c: Cap, name: string) => rect(r, c.material ?? 'PIR-022', name, c.lambda);

/** R d'une couche (m²K/W). */
export function layerR(l: BuildLayer): number {
  if (!l.skins) return l.t / 1000 / l.lambda;
  return (l.t - 2 * SKIN) / 1000 / l.lambda + (2 * SKIN) / 1000 / (SKIN_LAMBDA[skinOf(l)] ?? 50);
}

const sumT = (l?: BuildLayer[]) => (l ?? []).reduce((a, x) => a + x.t, 0);
/** Niveaux de la toiture au-dessus du haut des rives / gîtes `top` : panneau, couches en plus, membrane. */
export function roofLevels(b: ViewboxBuild, top: number, o: { overJoists?: boolean } = {}) {
  const panelTop = b.roof.inRim && !o.overJoists ? top : top + b.roof.panel.t;
  const aboveTop = panelTop + sumT(b.roof.above);
  return { panelTop, aboveTop, roofTop: aboveTop + (b.roof.membrane?.t ?? 0) };
}
/**
 * Haut / bas de l'isolant entre gîtes et bas des gîtes au droit des rives (repère de la rive : `top` = haut de la rive).
 * Panneau par-dessus les rives : isolant sous l'aile haute (ou affleurant le haut) ; panneau entre les rives : tout
 * est descendu de l'épaisseur du panneau (et de l'aile haute des gîtes si l'isolant est sous cette aile).
 */
export function roofInsTop(b: ViewboxBuild, top: number): number {
  if (b.roof.inRim) return top - b.roof.panel.t - (b.roof.flush ? 0 : b.roof.joist.t);
  return b.roof.flush ? top : top - b.rim.tf;
}
export const roofInsBottom = (b: ViewboxBuild, top: number) => roofInsTop(b, top) - b.roof.ins.t;
/** bas de l'isolant dans le canal de la rive (sous l'aile haute de la rive quand le panneau passe par-dessus) */
export const roofChannelInsBottom = (b: ViewboxBuild, top: number) => (b.roof.inRim ? roofInsBottom(b, top) : top - b.rim.tf - b.roof.ins.t);
export const roofJoistBottom = (b: ViewboxBuild, top: number) => top - (b.roof.inRim ? b.roof.panel.t : 0) - b.roof.joist.h;
/** Niveaux du plancher au-dessus du haut des rives / solives `top` : plaque, couches en plus, revêtement. */
export function floorLevels(b: ViewboxBuild, top: number, o: { overJoists?: boolean } = {}) {
  if (b.floor.inRim && !o.overJoists) {
    // plancher entre les rives : revêtement à fleur du haut des rives, plaque et isolant dessous
    const fin = top;
    const aboveTop = fin - (b.floor.finish?.t ?? 0);
    const boardTop = aboveTop - sumT(b.floor.above);
    return { boardTop, aboveTop, fin, insTop: boardTop - b.floor.board.t };
  }
  const boardTop = top + b.floor.board.t;
  const aboveTop = boardTop + sumT(b.floor.above);
  return { boardTop, aboveTop, fin: aboveTop + (b.floor.finish?.t ?? 0), insTop: top };
}
/** haut / bas de l'isolant du plancher au droit des rives (`top` = haut de la rive) */
export const floorInsTop = (b: ViewboxBuild, top: number) => floorLevels(b, top).insTop;
export const floorInsBottom = (b: ViewboxBuild, top: number) => floorInsTop(b, top) - b.floor.ins.t;
/** isolant du plancher dans le canal de la rive (rempli, ou au niveau de l'isolant) */
function floorChannelIns(b: ViewboxBuild, x0: number, x1: number, top: number, name: string): DetailRegion {
  const { tf } = b.rim;
  const insT = floorInsTop(b, top);
  if (b.floor.inRim)
    return b.floor.channel === 'filled'
      ? rect([x0, tf, x1, insT], b.floor.ins.material, name, b.floor.ins.lambda)
      : rect([x0, insT - b.floor.ins.t, x1, insT], b.floor.ins.material, name, b.floor.ins.lambda);
  return b.floor.channel === 'filled'
    ? rect([x0, tf, x1, top - tf], b.floor.ins.material, name, b.floor.ins.lambda)
    : rect([x0, top - tf - b.floor.ins.t, x1, top - tf], b.floor.ins.material, name, b.floor.ins.lambda);
}
/** parties de [x0, x1] hors des rives (plaque / panneau entre les rives) */
function outsideRims(x0: number, x1: number, rims: ReadonlyArray<[number, number]> = []): Array<[number, number]> {
  let spans: Array<[number, number]> = [[x0, x1]];
  for (const [r0, r1] of rims)
    spans = spans.flatMap(([a, c]): Array<[number, number]> => (r1 <= a || r0 >= c ? [[a, c]] : ([[a, Math.max(a, r0)], [Math.min(c, r1), c]] as Array<[number, number]>).filter(([p, q]) => q - p > 0.01)));
  return spans;
}
/** Épaisseur du plafond sous les gîtes / des couches sous le plancher (mm). */
export const roofBelowT = (b: ViewboxBuild) => sumT(b.roof.below);
export const floorBelowT = (b: ViewboxBuild) => sumT(b.floor.below);
/** Couches empilées vers le haut à partir de y0 (de bas en haut). */
function stackUp(x0: number, x1: number, y0: number, list: BuildLayer[] | undefined, suffix = ''): DetailRegion[] {
  let y = y0;
  const out: DetailRegion[] = [];
  for (const l of list ?? []) {
    out.push(...layer([x0, y, x1, y + l.t], 'y', l, `${l.name}${suffix}`));
    y += l.t;
  }
  return out;
}
/** Couches empilées vers le bas à partir de y1 (de haut en bas). */
function stackDown(x0: number, x1: number, y1: number, list: BuildLayer[] | undefined, suffix = ''): DetailRegion[] {
  let y = y1;
  const out: DetailRegion[] = [];
  for (const l of list ?? []) {
    out.push(...layer([x0, y - l.t, x1, y], 'y', l, `${l.name}${suffix}`));
    y -= l.t;
  }
  return out;
}
/** Dessus de la toiture : panneau, couches en plus, membrane (de x0 à x1, au-dessus de `top`). */
function roofTopRegions(
  b: ViewboxBuild,
  x0: number,
  x1: number,
  top: number,
  suffix = '',
  o: { overJoists?: boolean; rims?: Array<[number, number]> } = {},
): DetailRegion[] {
  const { panelTop, aboveTop, roofTop } = roofLevels(b, top, o);
  const panelBottom = panelTop - b.roof.panel.t;
  // panneau entre les rives : il s'arrête au bout des ailes, le canal de la rive reste vide au-dessus de l'isolant
  const spans = b.roof.inRim && !o.overJoists ? outsideRims(x0, x1, o.rims) : [[x0, x1] as [number, number]];
  return [
    ...spans.flatMap(([a, c]) => layer([a, panelBottom, c, panelTop], 'y', b.roof.panel, `${b.roof.panel.name}${suffix}`)),
    ...stackUp(x0, x1, panelTop, b.roof.above, suffix),
    ...(b.roof.membrane ? [rect([x0, aboveTop, x1, roofTop], b.roof.membrane.material, `${b.roof.membrane.name}${suffix}`, b.roof.membrane.lambda)] : []),
  ];
}
/** Dessus du plancher : plaque, couches en plus, revêtement (de x0 à x1, au-dessus de `top`). */
function floorTopRegions(
  b: ViewboxBuild,
  x0: number,
  x1: number,
  top: number,
  suffix = '',
  boardX0 = x0,
  o: { overJoists?: boolean; rims?: Array<[number, number]> } = {},
): DetailRegion[] {
  const { boardTop, aboveTop, fin, insTop } = floorLevels(b, top, o);
  const inRim = b.floor.inRim && !o.overJoists;
  const cut = (a: number, c: number) => (inRim ? outsideRims(a, c, o.rims) : [[a, c] as [number, number]]);
  return [
    ...cut(boardX0, x1).map(([a, c]) => rect([a, insTop, c, boardTop], b.floor.board.material, `${b.floor.board.name}${suffix}`, b.floor.board.lambda)),
    ...cut(x0, x1).flatMap(([a, c]) => stackUp(a, c, boardTop, b.floor.above, suffix)),
    ...(b.floor.finish ? cut(x0, x1).map(([a, c]) => rect([a, aboveTop, c, fin], b.floor.finish!.material, `${b.floor.finish!.name}${suffix}`, b.floor.finish!.lambda)) : []),
  ];
}
/** Gîte / solive dans une période : C (âme à gauche), tube (vide fermé) ou section pleine, dans sa matière. */
function joistRegions(r: Rect, j: { t: number } & JoistKind, def: 'c' | 'tube', name: string): DetailRegion[] {
  const shape = j.shape ?? def;
  const mat = j.material ?? (shape === 'solid' ? 'BOIS-RESINEUX-500' : 'ACIER');
  const [x0, y0, x1, y1] = r;
  if (shape === 'solid') return [rect(r, mat, name)];
  if (shape === 'tube') return [rect(r, mat, name), rect([x0 + j.t, y0 + j.t, x1 - j.t, y1 - j.t], VOID, `${name} — intérieur`)];
  return [rect([x0, y0, x0 + j.t, y1], mat, `${name} — âme`), rect([x0, y0, x1, y0 + j.t], mat, `${name} — aile basse`), rect([x0, y1 - j.t, x1, y1], mat, `${name} — aile haute`)];
}
/** Nom court d'une gîte / solive : « C 60 × 90 × 3 acier », « tube 60 × 100 × 3 », « bois 60 × 160 ». */
export function joistName(j: { b: number; h: number; t: number } & JoistKind, def: 'c' | 'tube'): string {
  const shape = j.shape ?? def;
  const mat = j.material ?? (shape === 'solid' ? 'BOIS-RESINEUX-500' : 'ACIER');
  const what = shape === 'solid' ? (mat.startsWith('BOIS') ? 'bois' : 'plein') : shape === 'tube' ? 'tube' : 'C';
  const m = mat === 'ACIER' ? ' acier' : mat === 'ALU' ? ' alu' : mat === 'INOX' ? ' inox' : '';
  return `${what} ${j.b} × ${j.h}${shape === 'solid' ? '' : ` × ${j.t}`}${shape === 'solid' ? '' : m}`;
}

/** Tube rectangulaire : acier + intérieur vide (cavité fermée). */
function tube(r: Rect, wall: number, name: string): DetailRegion[] {
  const [x0, y0, x1, y1] = r;
  return [rect(r, 'ACIER', name), rect([x0 + wall, y0 + wall, x1 - wall, y1 - wall], VOID, `${name} — intérieur`)];
}

// ─── paroi type dessinée couche par couche (montants, isolant, membranes, lame ventilée, bardage) ───

/** Lame d'air fortement ventilée : remplacée dans le calcul par une couche de résistance Rsi − Rse (EN ISO 6946 § 6.9.4). */
export const VENT_R = RS.si.horizontal - RS.se;

export interface WallBand {
  /** distance à la face extérieure de la paroi (mm ; > 0 vers l'intérieur, < 0 dehors) */
  d0: number;
  d1: number;
  l?: WallDrawLayer;
  kind: 'layer' | 'membrane' | 'vented' | 'outer';
  /** indice dans `layers` (≥ 0), −1 lame ventilée, −2 − i couche extérieure i */
  index: number;
}

/** Bandes d'une paroi dessinée : de la face extérieure vers l'intérieur, puis la lame ventilée et le bardage dehors. */
export function wallBands(d: WallDraw): { bands: WallBand[]; T: number; ext: number } {
  const bands: WallBand[] = [];
  let pos = 0;
  for (let i = d.layers.length - 1; i >= 0; i--) {
    const l = d.layers[i];
    if (l.membrane) bands.push({ d0: pos, d1: pos, l, kind: 'membrane', index: i });
    else {
      bands.push({ d0: pos, d1: pos + l.t, l, kind: 'layer', index: i });
      pos += l.t;
    }
  }
  let o = 0;
  if (d.vented && d.vented > 0) {
    bands.push({ d0: -d.vented, d1: 0, kind: 'vented', index: -1 });
    o = d.vented;
  }
  d.outer.forEach((l, i) => {
    if (l.membrane) bands.push({ d0: -o, d1: -o, l, kind: 'membrane', index: -2 - i });
    else {
      bands.push({ d0: -o - l.t, d1: -o, l, kind: 'outer', index: -2 - i });
      o += l.t;
    }
  });
  return { bands, T: pos, ext: o };
}

/**
 * Décalage de la paroi dessinée : position de la face extérieure des couches calculées par rapport à la face
 * extérieure de la box (mm, > 0 vers l'extérieur). À fleur : tout (lame ventilée et bardage compris) est dans la box.
 */
export const poseOffset = (d: WallDraw) => effectivePose(d).out - wallBands(d).ext;

/**
 * Pose réellement dessinée : le réglage (dépasse de … mm, couches par l'extérieur, bardage à fleur) ou, « à fleur »
 * par défaut, le pare-pluie au nu extérieur de la box : la lame d'air ventilée et le bardage passent devant les poteaux
 * et les rives (rien ne change pour une paroi sans lame ventilée ni bardage, ex. panneau sandwich).
 */
export function effectivePose(d: WallDraw): WallPose {
  const p = d.pose;
  if (p && (p.out > 0 || p.cladding)) return p;
  const ext = wallBands(d).ext;
  return ext > 0 ? { out: ext, overPosts: true, overRims: true, flush: true } : POSE_FLUSH;
}

/** Bandes de la paroi dessinée en distance à la face extérieure de la box (mm ; > 0 vers l'intérieur, < 0 dehors). */
export function placedBands(d: WallDraw): WallBand[] {
  const o = poseOffset(d);
  return wallBands(d).bands.map((b) => ({ ...b, d0: b.d0 - o, d1: b.d1 - o }));
}

/** Face intérieure de la paroi depuis la face extérieure de la box (mm) et ce qui dépasse dehors (lame + bardage). */
const wallT = (b: ViewboxBuild) => (b.wall.draw ? wallBands(b.wall.draw).T - poseOffset(b.wall.draw) : b.wall.recess + b.wall.t);
const wallExt = (b: ViewboxBuild) => (b.wall.draw ? Math.max(0, effectivePose(b.wall.draw).out) : 0);

/** U de la paroi dessinée au droit de l'isolant (sans les montants). */
export function drawFieldU(d: WallDraw): number {
  let R = 0;
  for (const l of d.layers) if (!l.membrane) R += l.skins ? layerR({ ...l, lambda: l.lambda ?? NaN }) : l.t / 1000 / (l.lambda ?? NaN);
  return 1 / (RS.si.horizontal + R + (d.vented ? RS.si.horizontal : RS.se));
}

/** Montants le long d'une paroi depuis le bord d'un poteau : un contre le poteau, puis à l'entraxe ; coupure à mi-entraxe. */
function studRun(d: WallDraw | undefined, min = CUT): { len: number; centers: number[] } {
  const f = d?.framing;
  if (!f) return { len: min, centers: [] };
  const n = Math.max(1, Math.ceil((min - f.width / 2 - f.spacing / 2) / f.spacing));
  return { len: f.width / 2 + (n + 0.5) * f.spacing, centers: Array.from({ length: n + 1 }, (_, k) => f.width / 2 + k * f.spacing) };
}

/** Bande des montants : alignés sur la face extérieure de leur couche, vers l'intérieur. */
function studBand(d: WallDraw): [number, number] | null {
  const f = d.framing;
  if (!f) return null;
  const b = placedBands(d).find((x) => x.kind === 'layer' && x.index === f.layer);
  return b ? [b.d0, b.d0 + f.depth] : null;
}

/** Un montant (boîte r) : plein, tube creux, ou C (âme en travers de la paroi, ailes contre les faces). `along` = sens de la paroi. */
function studRegions(f: WallDrawFraming, r: Rect, along: 'x' | 'y', name: string): DetailRegion[] {
  const x0 = Math.min(r[0], r[2]);
  const x1 = Math.max(r[0], r[2]);
  const y0 = Math.min(r[1], r[3]);
  const y1 = Math.max(r[1], r[3]);
  const t = f.wall ?? 0;
  if (f.shape === 'solid' || t <= 0) return [rect([x0, y0, x1, y1], f.material, name)];
  if (f.shape === 'tube') return [rect([x0, y0, x1, y1], f.material, name), rect([x0 + t, y0 + t, x1 - t, y1 - t], VOID, `${name} — intérieur`)];
  if (along === 'x')
    return [rect([x0, y0, x0 + t, y1], f.material, `${name} — âme`), rect([x0, y0, x1, y0 + t], f.material, `${name} — aile`), rect([x0, y1 - t, x1, y1], f.material, `${name} — aile`)];
  return [rect([x0, y0, x1, y0 + t], f.material, `${name} — âme`), rect([x0, y0, x0 + t, y1], f.material, `${name} — aile`), rect([x1 - t, y0, x1, y1], f.material, `${name} — aile`)];
}

type Rects = Array<[Rect, 'x' | 'y']>;
type Polyline = Array<[number, number]>;

/**
 * Forme d'une paroi dans un détail : bandes en distance à la face extérieure de la box (d ≥ 0 dedans, < 0 dehors).
 * `inner` = bande continue dans la box (les poteaux / rives dessinés ensuite passent devant) ; `innerSpans` = la même
 * coupée aux poteaux (bardage à fleur de la box : il s'arrête contre les poteaux) ; `outer` = bande dehors, devant les
 * poteaux / rives (`over`) ou seulement entre eux ; `line` = trait d'une membrane.
 */
interface WallShape {
  inner: (d0: number, d1: number) => Rects;
  innerSpans: (d0: number, d1: number) => Rects;
  outer: (d0: number, d1: number, over: boolean) => Rects;
  line: (d: number, mode: 'inner' | 'spans' | 'outer', over: boolean) => Polyline[];
  /** profondeur des poteaux / rives depuis la face de la box (mm) */
  depth: number;
  /** ce qui dépasse passe devant les poteaux (coupe en plan) / les rives (coupe verticale) */
  over: boolean;
}
const asRect = (r: Rect) => ({ x: Math.min(r[0], r[2]), y: Math.min(r[1], r[3]), w: Math.abs(r[2] - r[0]), h: Math.abs(r[3] - r[1]) });

/** Couches d'une paroi dessinée sur une forme donnée (droite, angle sortant, angle rentrant, coupe verticale). */
function drawnWall(d: WallDraw, shape: WallShape, tag = ''): { regions: DetailRegion[]; display: DetailDisplay[] } {
  const regions: DetailRegion[] = [];
  const display: DetailDisplay[] = [];
  const sfx = tag ? ` (${tag})` : '';
  for (const b of placedBands(d)) {
    const l = b.l;
    if (b.kind === 'membrane' && l) {
      // pare-pluie au nu extérieur de la box : il revient sur les poteaux / rives quand la paroi passe devant eux
      const mode = b.d0 < -1e-6 || (b.d0 <= 1e-6 && shape.over) ? 'outer' : b.d0 < shape.depth ? 'spans' : 'inner';
      for (const line of shape.line(b.d0, mode, shape.over)) display.push({ name: `${l.name}${sfx}`, material: l.material, line, style: l.vapour ? 'vapour' : 'membrane' });
      continue;
    }
    // partie dehors (devant les poteaux / rives ou seulement entre eux), partie dedans (bardage : coupé aux poteaux)
    const parts: Rects = [];
    if (b.d0 < 0) parts.push(...shape.outer(b.d0, Math.min(b.d1, 0), shape.over));
    if (b.d1 > 0) parts.push(...(b.kind === 'outer' ? shape.innerSpans(Math.max(b.d0, 0), b.d1) : shape.inner(Math.max(b.d0, 0), b.d1)));
    for (const [r, axis] of parts) {
      if (b.kind === 'vented') regions.push(rect(r, 'AIR', `Lame d’air fortement ventilée — Rse = Rsi${sfx}`, (b.d1 - b.d0) / 1000 / VENT_R));
      else if (b.kind === 'outer' && l) display.push({ name: `${l.name}${sfx}`, material: l.material, rect: asRect(r), style: 'outside' });
      else if (l) regions.push(...drawnLayerRegions(l, r, axis, `${l.name}${sfx}`));
    }
  }
  return { regions, display };
}

/** Régions d'une couche calculée d'une paroi dessinée (panneau à peaux, ou matériau plein / lame d'air équivalente). */
function drawnLayerRegions(l: WallDrawLayer, r: Rect, axis: 'x' | 'y', name: string): DetailRegion[] {
  if (l.skins && l.lambda !== undefined) return layer(r, axis, { t: l.t, lambda: l.lambda, material: l.material, name: l.name, skins: true }, name);
  return [rect(r, l.material, name, l.lambda)];
}

/**
 * Lattes dessinées dans la coupe en plan du mur courant (une contre le montant, puis à l'entraxe du lattage) : celles
 * d'une couche calculée sont déjà comptées dans son λ équivalent, celles de la lame fortement ventilée sont hors calcul.
 */
export function battenDisplay(d: WallDraw, x0: number, x1: number): DetailDisplay[] {
  const out: DetailDisplay[] = [];
  const draw = (bt: { material: string; width: number; spacing: number }, d0: number, d1: number, name: string) => {
    if (!(bt.width > 0) || !(bt.spacing > bt.width) || !(d1 > d0)) return;
    const k0 = Math.ceil((x0 + bt.width / 2) / bt.spacing);
    const k1 = Math.floor((x1 - bt.width / 2) / bt.spacing);
    for (let k = k0; k <= k1; k++) out.push({ name, material: bt.material, rect: { x: k * bt.spacing - bt.width / 2, y: -d1, w: bt.width, h: d1 - d0 }, style: 'batten' });
  };
  for (const b of placedBands(d)) {
    if (b.kind === 'layer' && b.l?.battens) draw(b.l.battens, b.d0, b.d1, `Lattage ${b.l.battens.width} mm tous les ${b.l.battens.spacing} mm (compté dans la couche)`);
    if (b.kind === 'vented' && d.ventedBattens) draw(d.ventedBattens, b.d0, b.d1, `Lattage ${d.ventedBattens.width} mm tous les ${d.ventedBattens.spacing} mm dans la lame ventilée (hors calcul)`);
  }
  return out;
}

/** Note des détails dessinés avec une paroi type. */
function drawNote(d: WallDraw): string {
  const f = d.framing;
  const p = effectivePose(d);
  const pose = p.flush
    ? `à fleur de la box : pare-pluie au nu extérieur des poteaux et revenant sur eux, lame d’air et ${d.outer.map((l) => l.name.toLowerCase()).join(', ') || 'bardage'} devant les poteaux et les rives (${p.out} mm)`
    : p.cladding
      ? 'bardage à fleur de la box (lame d’air et bardage entre les poteaux, poteaux et rives réisolés par l’intérieur)'
      : p.out > 0
        ? `dépasse de ${p.out} mm vers l’extérieur, ${p.overPosts ? 'devant les poteaux' : 'entre les poteaux (pas sur les poteaux)'}, ${p.overRims ? 'devant les rives' : 'sans remonter sur les rives'}`
        : 'à fleur de la box (rien par l’extérieur : poteaux et rives réisolés par l’intérieur)';
  return [
    `Paroi « ${d.name} » ${pose} ; plus épaisse que les poteaux, elle passe derrière eux`,
    f ? `montants ${f.name} tous les ${f.spacing} mm (un contre chaque poteau, coupure à mi-entraxe)` : '',
    d.vented ? `lame d’air fortement ventilée et ${d.outer.map((l) => l.name.toLowerCase()).join(', ') || 'bardage'} dessinés, hors calcul (Rse = Rsi, EN ISO 6946 § 6.9.4)` : '',
    d.layers.some((l) => l.membrane) ? 'membranes minces dessinées, résistance négligée' : '',
    d.layers.some((l) => l.battens) ? 'lattage compté dans le λ de sa couche (méthode des couches, prudent)' : '',
    d.ventedBattens ? 'lattage de la lame ventilée hors calcul' : '',
  ]
    .filter(Boolean)
    .join(' ; ');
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

/** U du mur courant tel que dessiné en plan (panneau sandwich, ou paroi type avec ses montants : U équivalent 2D). */
export const wallU = (b: ViewboxBuild = BUILD_VIEWBOX) =>
  b.wall.draw
    ? (b.wall.draw.Ueq ?? drawFieldU(b.wall.draw))
    : 1 / (RS.si.horizontal + layerR(wallLayer(b)) + (b.wall.lining ? b.wall.lining.t / 1000 / b.wall.lining.lambda : 0) + RS.se);
/** U du mur dans une coupe verticale (au droit de l'isolant, entre les montants). */
export const wallFieldU = (b: ViewboxBuild = BUILD_VIEWBOX) => (b.wall.draw ? drawFieldU(b.wall.draw) : wallU(b));
const liningRegion = (b: ViewboxBuild, r: Rect, name = 'Doublage intérieur') => rect(r, 'PIR-022', name, b.wall.lining?.lambda);
const lt = (b: ViewboxBuild) => b.wall.lining?.t ?? 0;
/** Face intérieure du mur depuis la face extérieure de l'ossature (mm), doublage compris, jamais en deçà des poteaux. */
export const wallInnerFace = (b: ViewboxBuild) => Math.max(wallT(b) + lt(b), b.post.b);
/** U de la toiture entre les gîtes (sans les gîtes), flux montant. */
export const roofFieldU = (b: ViewboxBuild = BUILD_VIEWBOX) =>
  1 / (RS.si.up + [...(b.roof.below ?? []), b.roof.ins, b.roof.panel, ...(b.roof.above ?? []), ...(b.roof.membrane ? [b.roof.membrane] : [])].reduce((a, l) => a + layerR(l), 0) + RS.se);
/** U du plancher entre les solives (sans les solives), flux descendant, dessous à l'air extérieur. */
export const floorFieldU = (b: ViewboxBuild = BUILD_VIEWBOX) =>
  1 / (RS.si.down + [...(b.floor.finish ? [b.floor.finish] : []), ...(b.floor.above ?? []), b.floor.board, b.floor.ins, ...(b.floor.under ? [b.floor.under] : []), ...(b.floor.below ?? [])].reduce((a, l) => a + layerR(l), 0) + RS.se);

// ─── capot intérieur des poteaux posé derrière le parement (paroi dessinée plus épaisse que les poteaux) ───

/**
 * Capot intérieur posé sur les poteaux, derrière le parement (A. Pinchart 18.12.2026 : « quand on capote les poteaux,
 * le dessin capote au-dessus du MDF ; l'idée est de capoter sur le poteau : entre deux murs avec les poteaux au milieu,
 * il y a 40 mm avant la lame d'air, il faut utiliser cet espace pour combler ; si ce n'est pas assez, un capot qui fait
 * une surépaisseur au MDF, mais toujours avant le MDF »).
 * Le capot remplit d'abord le logement derrière les poteaux, jusqu'à la face intérieure de la couche que les poteaux
 * traversent (les montants posés contre les poteaux le bordent ; en angle sortant les montants d'angle l'occupent :
 * rien dans le logement). Ce qui dépasse (`e`) passe devant les montants, sous les couches intérieures (pare-vapeur,
 * vide technique, parement…), qui avancent d'autant sur la largeur du capot : surépaisseur du parement, fermée à ses
 * bouts par un retour du parement. Le capot ne passe jamais devant le parement (côté pièce).
 */
export interface PostCapFit {
  /** fond du logement derrière les poteaux (mm depuis la face extérieure de la box) */
  S: number;
  /** épaisseur de capot posée dans le logement */
  fill: number;
  /** surépaisseur : épaisseur de capot devant les montants, sous les couches intérieures */
  e: number;
  /** face intérieure de la paroi (sans surépaisseur) */
  D: number;
  /** couches intérieures, du logement vers la pièce (d0 ≥ S), membranes comprises */
  inner: WallBand[];
  /** couche la plus intérieure (parement : MDF, plaque, doublage…) */
  face?: WallBand;
}

export type PostClass = 'box-junction' | 'corner-out' | 'corner-in';
const EPS = 1e-6;

/** Logement et surépaisseur d'un capot intérieur de poteau ; null = capot posé sur la face des poteaux / du mur (ancien dessin). */
export function postCapFit(b: ViewboxBuild, cap: Cap | undefined, cls: PostClass): PostCapFit | null {
  const dw = b.wall.draw;
  if (!dw || !isIn(cap) || !(cap.t > 0)) return null;
  const P = b.post.b;
  const D = wallT(b);
  if (!(D > P + EPS)) return null;
  const bands = placedBands(dw);
  const through = bands.find((x) => x.kind !== 'membrane' && x.d0 < P - EPS && x.d1 > P + EPS);
  const S = Math.min(D, through ? through.d1 : P);
  const slot = cls === 'corner-out' && dw.framing ? 0 : Math.max(0, S - P);
  const fill = Math.min(cap.t, slot);
  const inner = bands.filter((x) => x.d0 >= S - EPS && x.d1 <= D + EPS).sort((a, c) => a.d0 - c.d0 || a.d1 - c.d1);
  const face = [...inner].reverse().find((x) => x.kind === 'layer' && !!x.l && x.d1 > x.d0);
  return { S, fill, e: cap.t - fill, D, inner, face };
}

/** Bout de la surépaisseur le long des façades : jonction (x de part et d'autre), angle sortant (X), angle rentrant (ov). */
function postCapZone(cls: PostClass, b: ViewboxBuild, cap: Cap, f: PostCapFit) {
  const P = b.post.b;
  const xL = -(b.postJoint.t / 2 + P);
  return cls === 'box-junction' ? { z0: xL - cap.overlap, z1: -xL + cap.overlap, xL } : cls === 'corner-out' ? { X: f.D + P + cap.overlap } : { ov: cap.overlap };
}

/** Rectangles du capot (logement + surépaisseur), dans le repère de la coupe en plan du type. */
function postCapPieces(cls: PostClass, b: ViewboxBuild, cap: Cap, f: PostCapFit): Array<{ r: Rect; name: string }> {
  const P = b.post.b;
  const { S, fill, e } = f;
  const A = `Capot isolant intérieur (logement derrière ${cls === 'box-junction' ? 'les poteaux' : 'le poteau'})`;
  const B = 'Capot isolant intérieur (surépaisseur sous le parement)';
  const z = postCapZone(cls, b, cap, f);
  const out: Array<{ r: Rect; name: string }> = [];
  if (cls === 'box-junction') {
    const xL = z.xL!;
    if (fill > 0) out.push({ r: [xL, -(P + fill), -xL, -P], name: A });
    if (e > 0) out.push({ r: [z.z0!, -(S + e), z.z1!, -S], name: B });
  } else if (cls === 'corner-out') {
    const X = z.X!;
    if (fill > 0) out.push({ r: [P, -(P + fill), P + fill, -P], name: A });
    if (e > 0) out.push({ r: [S, -(S + e), X, -S], name: B }, { r: [S, -X, S + e, -S], name: B });
  } else {
    const ov = z.ov!;
    if (fill > 0) out.push({ r: [-(P + fill), -(P + fill), 0, -P], name: A }, { r: [-(P + fill), -P, -P, 0], name: A });
    if (e > 0) out.push({ r: [-(S + e), -(S + e), ov, -S], name: B }, { r: [-(S + e), -S, -S, ov], name: B });
  }
  return out;
}

/**
 * Capot intérieur d'un poteau en rectangles (repère de la coupe en plan du type) quand il est posé derrière le parement
 * d'une paroi dessinée — mêmes formes que le détail 2D (export SketchUp) ; null = l'ancien dessin s'applique.
 */
export function postCapRects(cls: JunctionClass, b: ViewboxBuild, cap: Cap): Rect[] | null {
  if (cls !== 'box-junction' && cls !== 'corner-out' && cls !== 'corner-in') return null;
  const f = postCapFit(b, cap, cls);
  return f ? postCapPieces(cls, b, cap, f).map((p) => p.r) : null;
}

/** Régions du capot, des couches intérieures avancées sur la surépaisseur et des retours du parement à ses bouts. */
function postCapRegions(cls: PostClass, b: ViewboxBuild, cap: Cap, f: PostCapFit): DetailRegion[] {
  const regions = postCapPieces(cls, b, cap, f).map((p) => capRegion(p.r, cap, p.name));
  const { e, D } = f;
  if (!(e > 0)) return regions;
  const z = postCapZone(cls, b, cap, f);
  for (const band of f.inner) {
    const l = band.l;
    if (band.kind !== 'layer' || !l || !(band.d1 > band.d0)) continue;
    const name = `${l.name} (surépaisseur)`;
    const a = band.d0 + e;
    const c = band.d1 + e;
    if (cls === 'box-junction') regions.push(...drawnLayerRegions(l, [z.z0!, -c, z.z1!, -a], 'y', name));
    else if (cls === 'corner-out') regions.push(...drawnLayerRegions(l, [a, -c, z.X!, -a], 'y', name), ...drawnLayerRegions(l, [a, -z.X!, c, -c], 'x', name));
    else regions.push(...drawnLayerRegions(l, [-c, -c, z.ov!, -a], 'y', name), ...drawnLayerRegions(l, [-c, -a, -a, z.ov!], 'x', name));
  }
  // bouts de la surépaisseur : retour du parement, de sa face courante à sa face avancée
  const fl = f.face?.l;
  if (fl && f.face) {
    const tr = Math.max(5, f.face.d1 - f.face.d0);
    const name = `${fl.name} (retour de la surépaisseur)`;
    const ends: Array<[Rect, 'x' | 'y']> =
      cls === 'box-junction'
        ? [
            [[z.z0! - tr, -(D + e), z.z0!, -D], 'x'],
            [[z.z1!, -(D + e), z.z1! + tr, -D], 'x'],
          ]
        : cls === 'corner-out'
          ? [
              [[z.X!, -(D + e), z.X! + tr, -D], 'x'],
              [[D, -(z.X! + tr), D + e, -z.X!], 'y'],
            ]
          : [
              [[z.ov!, -(D + e), z.ov! + tr, -D], 'x'],
              [[-(D + e), z.ov!, -D, z.ov! + tr], 'y'],
            ];
    for (const [r, axis] of ends) regions.push(...drawnLayerRegions(fl, r, axis, name));
  }
  return regions;
}

/** Trait d'une membrane intérieure (pare-vapeur…) qui passe devant la surépaisseur ; null = trait courant. */
function postCapLine(cls: PostClass, b: ViewboxBuild, cap: Cap | undefined, f: PostCapFit | null, d: number, ends: { a: number; b?: number }): Polyline | null {
  if (!cap || !f) return null;
  const e = f.e;
  if (!(e > 0) || d < f.S - EPS) return null;
  const z = postCapZone(cls, b, cap, f);
  const de = d + e;
  if (cls === 'box-junction')
    return [
      [ends.a, -d],
      [z.z0!, -d],
      [z.z0!, -de],
      [z.z1!, -de],
      [z.z1!, -d],
      [ends.b!, -d],
    ];
  if (cls === 'corner-out') {
    const X = z.X!;
    return [
      [ends.a, -d],
      [X, -d],
      [X, -de],
      [de, -de],
      [de, -X],
      [d, -X],
      [d, -ends.a],
    ];
  }
  const ov = z.ov!;
  return [
    [ends.a, -d],
    [ov, -d],
    [ov, -de],
    [-de, -de],
    [-de, ov],
    [-d, ov],
    [-d, ends.a],
  ];
}

/**
 * Logement derrière les poteaux dans la couche des montants (A. Pinchart 19.12.2026 : « oui il est vide ») : les
 * montants sont posés contre les poteaux et l'isolant entre les montants, jamais derrière les poteaux ; sans capot qui
 * le remplit, ce logement est de l'air (lame fermée par le poteau, les montants et le pare-vapeur). Paroi à montants
 * plus épaisse que les poteaux seulement ; en angle sortant les montants d'angle l'occupent (rien de vide).
 */
export function postSlot(b: ViewboxBuild, cls: PostClass): { P: number; S: number } | null {
  const dw = b.wall.draw;
  const f = dw?.framing;
  if (!dw || !f || cls === 'corner-out') return null;
  const P = b.post.b;
  const through = placedBands(dw).find((x) => x.kind !== 'membrane' && x.d0 < P - EPS && x.d1 > P + EPS);
  if (!through || through.kind !== 'layer' || through.index !== f.layer) return null;
  const S = Math.min(wallT(b), through.d1);
  return S > P + EPS ? { P, S } : null;
}

/** Logement vide derrière les poteaux (air) ; les capots dessinés ensuite en remplissent tout ou partie. */
function postSlotRegions(cls: PostClass, b: ViewboxBuild): DetailRegion[] {
  const s = postSlot(b, cls);
  if (!s) return [];
  const { P, S } = s;
  const name = `Logement derrière ${cls === 'box-junction' ? 'les poteaux' : 'le poteau'} (vide : air)`;
  if (cls === 'box-junction') {
    const xL = -(b.postJoint.t / 2 + P);
    return [rect([xL, -S, -xL, -P], VOID, name)];
  }
  return [rect([-S, -S, 0, -P], VOID, name), rect([-S, -P, -P, 0], VOID, name)];
}

/** Note du logement derrière les poteaux : vide sans capot, ou ce qui reste vide quand le capot est plus mince. */
function postSlotNote(cls: PostClass, b: ViewboxBuild, f: PostCapFit | null): string {
  const s = postSlot(b, cls);
  if (!s) return '';
  const depth = Math.round((s.S - s.P) * 10) / 10;
  const posts = cls === 'box-junction' ? 'les poteaux' : 'le poteau';
  if (!f) return ` Logement de ${depth} mm derrière ${posts} vide (air, lame fermée) : l’isolant est posé entre les montants, pas derrière ${posts}.`;
  const left = Math.round((s.S - s.P - f.fill) * 10) / 10;
  return left > 0 ? ` ${left} mm du logement derrière ${posts} restent vides (air).` : '';
}

/** Note du détail : où est le capot intérieur des poteaux. */
function postCapNote(cls: PostClass, cap: Cap, f: PostCapFit): string {
  const face = f.face?.l?.name ?? 'le parement';
  const posts = cls === 'box-junction' ? 'les poteaux' : 'le poteau';
  const parts = [f.fill > 0 ? `${f.fill} mm dans le logement derrière ${posts}` : cls === 'corner-out' ? 'logement derrière le poteau occupé par les montants d’angle' : 'pas de logement derrière le poteau'];
  if (f.e > 0) parts.push(`${f.e} mm de surépaisseur devant les montants : ${face} avancé de ${f.e} mm sur la largeur du capot, retour à ses bouts`);
  return `Capot ${capMat(cap)} ${cap.t} mm posé sur ${posts}, derrière ${face} (jamais côté pièce) : ${parts.join(' ; ')}.`;
}

const base = (b: ViewboxBuild) => ({ theta: { in: 20, out: -8, rh: 0.6 }, convention: 'external' as const, source: b.source });
const CUT = 1000;

/** Jonction de deux box en façade : deux poteaux côte à côte, panneaux de part et d'autre (coupe en plan). */
export function boxJunction(b: ViewboxBuild = BUILD_VIEWBOX, cap?: Cap): DetailSpec {
  const g = b.postJoint.t / 2;
  const P = b.post.b;
  const xL = -(g + P);
  const dw = b.wall.draw;
  const run = studRun(dw);
  const W = 2 * (g + P + run.len);
  const yo = -b.wall.recess;
  const yi = -wallT(b);
  const ext = wallExt(b);
  const regions: DetailRegion[] = [];
  const display: DetailDisplay[] = [];
  // capot intérieur posé sur les poteaux, derrière le parement (paroi dessinée plus épaisse que les poteaux)
  const fit = postCapFit(b, cap, 'box-junction');
  if (dw) {
    const xa = xL - run.len;
    const xb = -xL + run.len;
    const full = (d0: number, d1: number): Rects => [[[xa, -d1, xb, -d0], 'y']];
    const spans = (d0: number, d1: number): Rects => [
      [[xa, -d1, xL, -d0], 'y'],
      [[-xL, -d1, xb, -d0], 'y'],
    ];
    const w = drawnWall(dw, {
      inner: full,
      innerSpans: spans,
      outer: (d0, d1, over) => (over ? full(d0, d1) : spans(d0, d1)),
      line: (d, mode, over) => {
        // pare-vapeur & co. : devant la surépaisseur du capot des poteaux
        const bumped = mode === 'inner' ? postCapLine('box-junction', b, cap, fit, d, { a: xa, b: xb }) : null;
        if (bumped) return [bumped];
        return mode === 'inner' || (mode === 'outer' && over)
          ? [
              [
                [xa, -d],
                [xb, -d],
              ],
            ]
          : [
              [
                [xa, -d],
                [xL, -d],
              ],
              [
                [-xL, -d],
                [xb, -d],
              ],
            ];
      },
      depth: P,
      over: effectivePose(dw).overPosts,
    });
    regions.push(...w.regions);
    display.push(...w.display);
    const sb = studBand(dw);
    if (dw.framing && sb)
      for (const c of run.centers) {
        const f = dw.framing;
        regions.push(...studRegions(f, [xL - c - f.width / 2, -sb[1], xL - c + f.width / 2, -sb[0]], 'x', `Montant ${f.name} (box A)`));
        regions.push(...studRegions(f, [-xL + c - f.width / 2, -sb[1], -xL + c + f.width / 2, -sb[0]], 'x', `Montant ${f.name} (box B)`));
      }
    regions.push(...postSlotRegions('box-junction', b));
  } else
    regions.push(...layer([xL - CUT, yi, xL, yo], 'y', wallLayer(b), `${b.wall.name} (box A)`), ...layer([-xL, yi, -xL + CUT, yo], 'y', wallLayer(b), `${b.wall.name} (box B)`));
  regions.push(...tube([xL, -P, -g, 0], b.post.t, 'Poteau box A'), ...tube([g, -P, -xL, 0], b.post.t, 'Poteau box B'), rect([-g, -P, g, 0], b.postJoint.material, b.postJoint.name, b.postJoint.lambda));
  if (lt(b)) regions.push(liningRegion(b, [xL - CUT, yi - lt(b), -xL + CUT, yi]), liningRegion(b, [xL, yi, -xL, -P], 'Doublage (retrait des poteaux)'));
  // face intérieure (paroi plus mince que les poteaux : celle des poteaux)
  const yl = Math.min(yi - lt(b), -P);
  if (isOut(cap)) regions.push(capRegion([xL - cap.overlap, 0, -xL + cap.overlap, cap.t], cap, 'Capot isolant extérieur'));
  if (isIn(cap) && fit) regions.push(...postCapRegions('box-junction', b, cap, fit));
  else if (isIn(cap)) {
    // panneau plus épais que les poteaux, posé entre eux : le retrait derrière les poteaux est rempli
    if (yi < -P && !dw) regions.push(capRegion([xL, yi, -xL, -P], cap, 'Capot isolant (retrait)'));
    regions.push(capRegion([xL - cap.overlap, yl - cap.t, -xL + cap.overlap, yl], cap, 'Capot isolant intérieur'));
  }
  const bump = fit?.e ?? 0;
  return {
    key: `VBX-JONCTION-${b.key}${capKey(cap)}`,
    name: `Jonction de 2 box en façade (2 poteaux)${dw ? ` — ${dw.name}` : ''}${cap ? ` + ${capLabel(cap)}` : ''}`,
    kind: 'linear',
    section: 'plan',
    junction: 'box-junction',
    regions,
    ...(display.length ? { display } : {}),
    seeds: { in: [0, yl - (isIn(cap) ? cap.t : 0) - 250], out: [0, Math.max(ext, isOut(cap) ? cap.t : 0) + 60] },
    focus: [xL - 250, yl - bump - 150, -xL + 250, Math.max(ext, cap?.t ?? 0) + 80],
    flanks: [{ name: 'Mur', U: wallU(b), lengthExt: W, lengthInt: W }],
    note: `Poteaux tube ${P} × ${P} × ${b.post.t} des deux box, ${b.postJoint.name.toLowerCase()} entre eux ; ${dw ? drawNote(dw) : `panneaux posés à ${b.wall.recess} mm de la face extérieure`}.${fit && cap ? ` ${postCapNote('box-junction', cap, fit)}` : ''}${postSlotNote('box-junction', b, fit)}`,
    ...base(b),
  };
}

/** Angle sortant : un poteau d'angle, panneaux sur les deux façades (coupe en plan). */
export function outerCorner(b: ViewboxBuild = BUILD_VIEWBOX, cap?: Cap): DetailSpec {
  const P = b.post.b;
  const dw = b.wall.draw;
  const run = studRun(dw);
  const L = P + run.len;
  const inner = wallT(b);
  const ext = wallExt(b);
  const regions: DetailRegion[] = [];
  const display: DetailDisplay[] = [];
  // capot intérieur posé sur le poteau, derrière le parement (paroi dessinée plus épaisse que le poteau)
  const fit = postCapFit(b, cap, 'corner-out');
  if (dw) {
    const wrap = (d0: number, d1: number): Rects => [
      [[d0, -d1, L, -d0], 'y'],
      [[d0, -L, d1, -d1], 'x'],
    ];
    const spans = (d0: number, d1: number): Rects => [
      [[P, -d1, L, -d0], 'y'],
      [[d0, -L, d1, -P], 'x'],
    ];
    const w = drawnWall(dw, {
      inner: wrap,
      innerSpans: spans,
      outer: (d0, d1, over) => (over ? wrap(d0, d1) : spans(d0, d1)),
      line: (d, mode, over) => {
        const bumped = mode === 'inner' ? postCapLine('corner-out', b, cap, fit, d, { a: L }) : null;
        if (bumped) return [bumped];
        return mode === 'inner' || (mode === 'outer' && over)
          ? [
              [
                [L, -d],
                [d, -d],
                [d, -L],
              ],
            ]
          : [
              [
                [P, -d],
                [L, -d],
              ],
              [
                [d, -P],
                [d, -L],
              ],
            ];
      },
      depth: P,
      over: effectivePose(dw).overPosts,
    });
    regions.push(...w.regions);
    display.push(...w.display);
    const sb = studBand(dw);
    if (dw.framing && sb)
      for (const c of run.centers) {
        const f = dw.framing;
        regions.push(...studRegions(f, [P + c - f.width / 2, -sb[1], P + c + f.width / 2, -sb[0]], 'x', `Montant ${f.name} (façade A)`));
        regions.push(...studRegions(f, [sb[0], -P - c - f.width / 2, sb[1], -P - c + f.width / 2], 'y', `Montant ${f.name} (façade B)`));
      }
  } else regions.push(...layer([P, -inner, L, -b.wall.recess], 'y', wallLayer(b), `${b.wall.name} (façade A)`), ...layer([b.wall.recess, -L, inner, -P], 'x', wallLayer(b), `${b.wall.name} (façade B)`));
  regions.push(...tube([0, -P, P, 0], b.post.t, 'Poteau d’angle'));
  if (lt(b)) regions.push(liningRegion(b, [inner, -inner - lt(b), L, -inner]), liningRegion(b, [inner, -L, inner + lt(b), -inner]), liningRegion(b, [P, -inner, inner, -P], 'Doublage (angle)'));
  const il = Math.max(inner + lt(b), P);
  if (isOut(cap))
    regions.push(capRegion([-cap.t, 0, P + cap.overlap, cap.t], cap, 'Capot isolant extérieur'), capRegion([-cap.t, -P - cap.overlap, 0, 0], cap, 'Capot isolant extérieur'));
  if (isIn(cap) && fit) regions.push(...postCapRegions('corner-out', b, cap, fit));
  else if (isIn(cap))
    regions.push(capRegion([P, -il - cap.t, P + cap.overlap, -il], cap, 'Capot isolant intérieur'), capRegion([il, -P - cap.overlap, il + cap.t, -P], cap, 'Capot isolant intérieur'), capRegion([P, -P - cap.t, il + cap.t, -P], cap, 'Capot isolant intérieur'));
  const ct = Math.max(isOut(cap) ? cap.t : 0, ext);
  return {
    key: `VBX-ANGLE-${b.key}${capKey(cap)}`,
    name: `Angle sortant (1 poteau)${dw ? ` — ${dw.name}` : ''}${cap ? ` + ${capLabel(cap)}` : ''}`,
    kind: 'linear',
    section: 'plan',
    junction: 'corner-out',
    regions,
    ...(display.length ? { display } : {}),
    seeds: { in: [L / 2 + 100, -L / 2 - 100], out: [-60 - ct, 60 + ct] },
    focus: [-100 - ct, -Math.max(450, inner + (fit?.e ?? 0) + 250), Math.max(450, inner + (fit?.e ?? 0) + 250), 100 + ct],
    ...(dw ? { note: `${drawNote(dw)}${fit && cap ? `. ${postCapNote('corner-out', cap, fit)}` : ''}` } : {}),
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
  const dw = b.wall.draw;
  const inner = wallT(b);
  const ext = wallExt(b);
  const run = studRun(dw);
  const L = run.len;
  const rc = dw ? 0 : b.wall.recess;
  const regions: DetailRegion[] = [];
  const display: DetailDisplay[] = [];
  // capot intérieur posé sur le poteau, derrière le parement (paroi dessinée plus épaisse que le poteau)
  const fit = postCapFit(b, cap, 'corner-in');
  if (dw) {
    // le poteau est dans l'angle, côté intérieur : rien ne passe devant lui sur les faces extérieures
    const wrap = (d0: number, d1: number): Rects => [
      [[-d1, -d1, L, -d0], 'y'],
      [[-d1, -d0, -d0, L], 'x'],
    ];
    const w = drawnWall(dw, {
      inner: wrap,
      innerSpans: (d0, d1) => [
        [[0, -d1, L, -d0], 'y'],
        [[-d1, 0, -d0, L], 'x'],
      ],
      outer: (d0, d1) => wrap(d0, d1),
      line: (d, mode) => {
        const bumped = mode === 'inner' ? postCapLine('corner-in', b, cap, fit, d, { a: L }) : null;
        if (bumped) return [bumped];
        return mode === 'spans'
          ? [
              [
                [0, -d],
                [L, -d],
              ],
              [
                [-d, 0],
                [-d, L],
              ],
            ]
          : [
              [
                [L, -d],
                [-d, -d],
                [-d, L],
              ],
            ];
      },
      depth: P,
      over: true,
    });
    regions.push(...w.regions);
    display.push(...w.display);
    const sb = studBand(dw);
    if (dw.framing && sb)
      for (const c of run.centers) {
        const f = dw.framing;
        regions.push(...studRegions(f, [c - f.width / 2, -sb[1], c + f.width / 2, -sb[0]], 'x', `Montant ${f.name} (façade A)`));
        regions.push(...studRegions(f, [-sb[1], c - f.width / 2, -sb[0], c + f.width / 2], 'y', `Montant ${f.name} (façade B)`));
      }
    regions.push(...postSlotRegions('corner-in', b));
  } else regions.push(...layer([0, -inner, L, -b.wall.recess], 'y', wallLayer(b), `${b.wall.name} (façade A)`), ...layer([-inner, 0, -b.wall.recess, L], 'x', wallLayer(b), `${b.wall.name} (façade B)`));
  regions.push(...tube([-P, -P, 0, 0], b.post.t, 'Poteau d’angle rentrant'));
  if (lt(b))
    regions.push(
      liningRegion(b, [-inner - lt(b), -inner - lt(b), L, -inner]),
      liningRegion(b, [-inner - lt(b), -inner, -inner, L]),
      liningRegion(b, [-P, -inner, 0, -P], 'Doublage (sous le poteau)'),
      liningRegion(b, [-inner, -P, -P, 0], 'Doublage (à côté du poteau)'),
    );
  const ilIn = Math.max(inner + lt(b), P);
  if (isIn(cap) && fit) regions.push(...postCapRegions('corner-in', b, cap, fit));
  else if (isIn(cap))
    regions.push(
      capRegion([-P - cap.t, -ilIn - cap.t, cap.overlap, -P], cap, 'Capot isolant intérieur'),
      capRegion([-ilIn - cap.t, -P - cap.t, -P, cap.overlap], cap, 'Capot isolant intérieur'),
    );
  if (isOut(cap))
    regions.push(capRegion([-rc, -rc, cap.overlap, cap.t - rc], cap, 'Capot isolant extérieur'), capRegion([-rc, -rc, cap.t - rc, cap.overlap], cap, 'Capot isolant extérieur'));
  const far = Math.max(400, ext + (isOut(cap) ? cap.t : 0) + 200);
  const deep = Math.max(500, inner + (fit?.e ?? 0) + 250);
  const slotNote = postSlotNote('corner-in', b, fit);
  return {
    key: `VBX-ANGLE-RENTRANT-${b.key}${capKey(cap)}`,
    name: `Angle rentrant (1 poteau)${dw ? ` — ${dw.name}` : ''}${cap ? ` + ${capLabel(cap)}` : ''}`,
    kind: 'linear',
    section: 'plan',
    junction: 'corner-in',
    regions,
    ...(display.length ? { display } : {}),
    seeds: { in: [-deep, -deep], out: [far, far] },
    focus: [-deep + 50, -deep + 50, far - 150, far - 150],
    ...(dw ? { note: `${drawNote(dw)}${fit && cap ? `. ${postCapNote('corner-in', cap, fit)}` : slotNote ? '.' : ''}${slotNote}` } : {}),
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
  if (b.roof.inRim) {
    // panneau entre les rives : une seule plaque, du canal de la rive à la coupure, sous le panneau
    const [a, c] = span(tw, cut);
    const yI = roofInsTop(b, top);
    return layer([a, yI - l.t, c, yI], 'y', l, name);
  }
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
  const { roofTop } = roofLevels(b, top);
  const dw = b.wall.draw;
  const inner = wallT(b);
  const ext = wallExt(b);
  const insBottom = roofInsBottom(b, top);
  // plafond sous les gîtes : accroché au mur, pas plus haut que le bas de la rive — il ferme le plénum (la rive est
  // alors dans le plénum, la pièce ne voit que le plafond)
  const ceil = Math.min(insBottom, roofJoistBottom(b, top), 0);
  const wall = dw
    ? drawnWall(dw, {
        // le mur s'arrête sous la rive ; ce qui dépasse dehors monte devant la rive seulement si on le décide
        inner: (d0, d1) => [[[d0, cutY, d1, 0], 'x']],
        innerSpans: (d0, d1) => [[[d0, cutY, d1, 0], 'x']],
        outer: (d0, d1, over) => [[[d0, cutY, d1, over ? roofTop : 0], 'x']],
        line: (d, mode, over) => [
          [
            [d, cutY],
            [d, mode === 'outer' && over ? roofTop : 0],
          ],
        ],
        depth: w,
        over: effectivePose(dw).overRims,
      })
    : { regions: layer([b.wall.recess, cutY, inner, 0], 'x', wallLayer(b), b.wall.name), display: [] as DetailDisplay[] };
  const sb = dw && studBand(dw);
  const regions: DetailRegion[] = [
    ...wall.regions,
    ...(dw?.framing && sb ? studRegions(dw.framing, [sb[0], -dw.framing.width, sb[1], 0], 'y', `Lisse haute ${dw.framing.name}`) : []),
    ...insAgainstRim(b, b.roof.ins.skins && !b.roof.flush ? b.wall.recess - tw : 0, 1, cutX, top, b.roof.ins, b.roof.flush, b.roof.ins.name),
    ...roofTopRegions(b, 0, cutX, top, '', { rims: [[0, w]] }),
    ...stackDown(inner + lt(b), cutX, ceil, b.roof.below),
    ...rimRegions(b, 0, 0, 1, `Rive haute ${b.rim.name}`),
  ];
  if (lt(b)) regions.push(liningRegion(b, [inner, cutY, inner + lt(b), 0]));
  if (isIn(cap)) {
    regions.push(capRegion([tw, tf, w, roofChannelInsBottom(b, top)], cap, 'Isolant dans le canal de la rive'));
    // capot intérieur en L : contre le bout des ailes de la rive, jusqu'à l'isolant de toiture, et sur le haut du mur
    if (cap.t > 0) {
      const xi = inner + lt(b);
      regions.push(capRegion([w, 0, xi + cap.t, insBottom], cap, 'Capot isolant intérieur sur la rive'), capRegion([xi, -cap.overlap, xi + cap.t, 0], cap, 'Capot isolant intérieur (retour sur le mur)'));
    }
  }
  if (isOut(cap)) regions.push(capRegion([-cap.t, -cap.overlap, 0, roofTop], cap, 'Capot isolant extérieur sur la rive'));
  const ct = Math.max(isOut(cap) ? cap.t : 0, ext);
  return {
    key: `VBX-RIVE-HAUTE-${b.key}${capKey(cap)}`,
    name: `Rive haute ${b.rim.name}${dw ? ` — ${dw.name}` : ''}${cap ? ` + ${rimCapName(cap)}` : ' — canal ouvert sur le plénum'}`,
    kind: 'linear',
    section: 'vertical',
    junction: 'roof-edge',
    regions,
    ...(wall.display.length ? { display: wall.display } : {}),
    seeds: { in: [Math.max(600, inner + 300), Math.min(-400, ceil - roofBelowT(b) - 300)], out: [-60 - ct, roofTop + 60] },
    focus: [-100 - ct, -250, Math.max(500, inner + 250), roofTop + 100],
    flanks: [
      { name: 'Mur', U: wallFieldU(b), lengthExt: roofTop - cutY, lengthInt: Math.min(insBottom, ceil - roofBelowT(b)) - cutY },
      { name: 'Toiture', U: roofFieldU(b), lengthExt: cutX, lengthInt: cutX - inner },
    ],
    note: `Le canal de la rive (côté intérieur) donne sur le plénum chauffé, au-dessus du plafond suspendu.${dw ? ` ${drawNote(dw)} ; coupe entre deux montants, lisse haute sous la rive ; le bardage couvre aussi la rive.` : ''}`,
    ...base(b),
  };
}

/** Rive basse : rive en U, plancher (plaque + isolant entre solives), mur dessus ; dessous à l'air extérieur. */
export function floorEdge(b: ViewboxBuild = BUILD_VIEWBOX, cap?: Cap): DetailSpec {
  const { h, b: w, tw, tf } = b.rim;
  const cutX = 1200;
  const top = h;
  const { fin } = floorLevels(b, top);
  const dw = b.wall.draw;
  const inner = wallT(b);
  const ext = wallExt(b);
  const rc = dw ? 0 : b.wall.recess;
  const panel0 = top + b.baseJoint.t;
  const cutY = fin + 1000;
  const wall = dw
    ? drawnWall(dw, {
        // le mur commence sur la rive ; ce qui dépasse dehors descend devant la rive seulement si on le décide
        inner: (d0, d1) => [[[d0, panel0, d1, cutY], 'x']],
        innerSpans: (d0, d1) => [[[d0, panel0, d1, cutY], 'x']],
        outer: (d0, d1, over) => [[[d0, over ? 0 : panel0, d1, cutY], 'x']],
        line: (d, mode, over) => [
          [
            [d, mode === 'outer' && over ? 0 : panel0],
            [d, cutY],
          ],
        ],
        depth: w,
        over: effectivePose(dw).overRims,
      })
    : { regions: layer([b.wall.recess, panel0, inner, cutY], 'x', wallLayer(b), b.wall.name), display: [] as DetailDisplay[] };
  const sb = dw && studBand(dw);
  const insT = floorInsTop(b, top);
  const regions: DetailRegion[] = [
    rect([w, insT - b.floor.ins.t, cutX, insT], b.floor.ins.material, b.floor.ins.name, b.floor.ins.lambda),
    floorChannelIns(b, tw, w, top, `${b.floor.ins.name} (canal)`),
    // plancher entre les rives : la plaque et le revêtement partent du bout des ailes de la rive, sous le mur
    ...(b.floor.inRim ? floorTopRegions(b, w, cutX, top) : floorTopRegions(b, inner, cutX, top)),
    rect([rc, top, inner, panel0], b.baseJoint.material, b.baseJoint.name, b.baseJoint.lambda),
    ...wall.regions,
    ...(dw?.framing && sb ? studRegions(dw.framing, [sb[0], panel0, sb[1], panel0 + dw.framing.width], 'y', `Lisse basse ${dw.framing.name}`) : []),
    ...rimRegions(b, 0, 0, 1, `Rive basse ${b.rim.name}`),
  ];
  if (lt(b)) regions.push(liningRegion(b, [inner, fin, inner + lt(b), cutY]));
  const ut0 = b.floor.under?.t ?? 0;
  if (b.floor.under) {
    // sous la rive et sous l'isolant du plancher (entre les solives, l'isolant descend jusqu'à la plaque continue)
    regions.push(rect([0, -ut0, cutX, 0], b.floor.under.material, b.floor.under.name, b.floor.under.lambda));
    regions.push(rect([w, 0, cutX, insT - b.floor.ins.t], b.floor.under.material, `${b.floor.under.name} (calage)`, b.floor.under.lambda));
  }
  // couches sous tout le plancher (plaque de protection…)
  regions.push(...stackDown(0, cutX, -ut0, b.floor.below));
  const ut = ut0 + floorBelowT(b);
  if (isIn(cap)) regions.push(capRegion([tw, tf, w, top - tf], cap, 'Isolant dans le canal de la rive'));
  if (isOut(cap)) regions.push(capRegion([-cap.t, -cap.overlap, 0, top + cap.overlap], cap, 'Capot isolant extérieur sur la rive'));
  const ct = Math.max(isOut(cap) ? cap.t : 0, ext);
  return {
    key: `VBX-RIVE-BASSE-${b.key}${capKey(cap)}`,
    name: `Rive basse ${b.rim.name} — plancher isolé${dw ? ` — ${dw.name}` : ''}${cap ? ` + ${cap.side === 'inside' ? 'canal rempli d’isolant' : capLabel(cap)}` : ''}`,
    kind: 'linear',
    section: 'vertical',
    junction: 'floor-edge',
    regions,
    ...(wall.display.length ? { display: wall.display } : {}),
    seeds: { in: [Math.max(600, inner + 300), fin + 400], out: [-60 - ct, -60 - ut] },
    focus: [-100 - ct, -100 - ut, Math.max(500, inner + 250), fin + 250],
    flanks: [
      { name: 'Mur', U: wallFieldU(b), lengthExt: cutY, lengthInt: cutY - fin },
      { name: 'Plancher', U: floorFieldU(b), lengthExt: cutX, lengthInt: cutX - inner },
    ],
    note: `Dessous du plancher à l’air extérieur ; canal de la rive basse ${b.floor.channel === 'filled' ? 'rempli d’isolant' : 'isolé seulement sous l’aile haute'}.${dw ? ` ${drawNote(dw)} ; coupe entre deux montants, lisse basse sur la rive ; le bardage couvre aussi la rive.` : ''}`,
    ...base(b),
  };
}

/** Jonction de toiture entre deux box : deux rives dos à dos sous le panneau de toiture (coupe verticale). */
export function roofJunction(b: ViewboxBuild = BUILD_VIEWBOX, cap?: Cap): DetailSpec {
  const { h, b: w, tw, tf } = b.rim;
  const g = b.postJoint.t / 2;
  const cut = 1200;
  const top = h;
  const { roofTop } = roofLevels(b, top);
  const ceil = Math.min(roofInsBottom(b, top), roofJoistBottom(b, top), 0);
  const regions: DetailRegion[] = [
    // l'isolant s'arrête à la coupure, comme le panneau et la membrane : s'il dépassait du joint (g), la lame d'air
    // entre l'isolant et le panneau (isolant sous l'aile de la rive) s'ouvrait sur l'air extérieur au bord de la coupe
    ...insAgainstRim(b, -g, -1, cut - g, top, b.roof.ins, b.roof.flush, `${b.roof.ins.name} (box A)`),
    ...insAgainstRim(b, g, 1, cut - g, top, b.roof.ins, b.roof.flush, `${b.roof.ins.name} (box B)`),
    ...roofTopRegions(b, -cut, cut, top, '', { rims: [[-g - w, g + w]] }),
    // plafond continu sous les deux rives (il ferme le plénum des deux box)
    ...stackDown(-cut, cut, ceil, b.roof.below),
    ...rimRegions(b, -g, 0, -1, `Rive box A ${b.rim.name}`),
    ...rimRegions(b, g, 0, 1, `Rive box B ${b.rim.name}`),
    rect([-g, 0, g, top], b.postJoint.material, b.postJoint.name, b.postJoint.lambda),
  ];
  if (isIn(cap)) {
    const insBot = roofChannelInsBottom(b, top);
    regions.push(capRegion([-g - w, tf, -g - tw, insBot], cap, 'Isolant dans le canal (box A)'), capRegion([g + tw, tf, g + w, insBot], cap, 'Isolant dans le canal (box B)'));
  }
  return {
    key: `VBX-JONCTION-TOIT-${b.key}${capKey(cap)}`,
    name: `Jonction de toiture entre 2 box (rives ${b.rim.name} dos à dos)${cap ? ` + ${cap.side === 'inside' ? 'canaux remplis d’isolant' : capLabel(cap)}` : ''}`,
    kind: 'linear',
    section: 'vertical',
    junction: 'roof-junction',
    regions,
    seeds: { in: [600, Math.min(-300, ceil - roofBelowT(b) - 200)], out: [600, roofTop + 80] },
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
  const { fin } = floorLevels(b, top);
  const ins = (x0: number, dir: 1 | -1, name: string): DetailRegion[] => {
    const s = (a: number, c: number): Rect => (dir > 0 ? [x0 + a, 0, x0 + c, 0] : [x0 - c, 0, x0 - a, 0]);
    // l'isolant s'arrête à la coupure (comme la plaque), pas au-delà du joint
    const [ma, , mc] = s(w, cut - g);
    const [ca, , cc] = s(tw, w);
    const insT = floorInsTop(b, top);
    return [rect([ma, insT - b.floor.ins.t, mc, insT], b.floor.ins.material, name, b.floor.ins.lambda), floorChannelIns(b, ca, cc, top, `${name} (canal)`)];
  };
  const regions: DetailRegion[] = [
    ...ins(-g, -1, `${b.floor.ins.name} (box A)`),
    ...ins(g, 1, `${b.floor.ins.name} (box B)`),
    ...floorTopRegions(b, -cut, cut, top, '', -cut, { rims: [[-g - w, g + w]] }),
    ...rimRegions(b, -g, 0, -1, `Rive box A ${b.rim.name}`),
    ...rimRegions(b, g, 0, 1, `Rive box B ${b.rim.name}`),
    rect([-g, 0, g, top], b.postJoint.material, b.postJoint.name, b.postJoint.lambda),
  ];
  const ut0 = b.floor.under?.t ?? 0;
  if (b.floor.under)
    regions.push(
      rect([-cut, -ut0, cut, 0], b.floor.under.material, b.floor.under.name, b.floor.under.lambda),
      rect([-cut, 0, -g - w, floorInsBottom(b, top)], b.floor.under.material, `${b.floor.under.name} (calage)`, b.floor.under.lambda),
      rect([g + w, 0, cut, floorInsBottom(b, top)], b.floor.under.material, `${b.floor.under.name} (calage)`, b.floor.under.lambda),
    );
  regions.push(...stackDown(-cut, cut, -ut0, b.floor.below));
  const ut = ut0 + floorBelowT(b);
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
  const { fin } = floorLevels(b, top, { overJoists: true });
  const half = f.joist.spacing / 2;
  const jb = f.joist.b / 2;
  const bot = Math.min(ins0, top - f.joist.h);
  const under0 = bot - (f.under?.t ?? 0);
  return {
    key: `VBX-PLANCHER-PERIODE-${b.key}`,
    name: `Plancher — solives ${joistName(f.joist, 'tube')} tous les ${f.joist.spacing} mm`,
    kind: 'period',
    section: 'vertical',
    junction: 'period',
    regions: [
      rect([-half, ins0, half, top], f.ins.material, f.ins.name, f.ins.lambda),
      ...floorTopRegions(b, -half, half, top, '', -half, { overJoists: true }),
      ...joistRegions([-jb, top - f.joist.h, jb, top], f.joist, 'tube', 'Solive'),
      ...(f.under
        ? [
            rect([-half, under0, half, bot], f.under.material, f.under.name, f.under.lambda),
            ...(ins0 > top - f.joist.h ? [rect([-half, top - f.joist.h, -jb, ins0], f.under.material, `${f.under.name} (calage)`, f.under.lambda), rect([jb, top - f.joist.h, half, ins0], f.under.material, `${f.under.name} (calage)`, f.under.lambda)] : []),
          ]
        : []),
      ...stackDown(-half, half, under0, f.below),
    ],
    seeds: { in: [0, fin + 200], out: [0, under0 - floorBelowT(b) - 200] },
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
  const { roofTop } = roofLevels(b, top, { overJoists: true });
  const ceil = Math.min(0, top - r.ins.t);
  return {
    key: `VBX-TOITURE-PERIODE-${b.key}`,
    name: `Toiture — gîtes ${joistName(r.joist, 'c')} tous les ${r.joist.spacing} mm`,
    kind: 'period',
    section: 'vertical',
    junction: 'period',
    regions: [
      ...layer([b2, top - r.ins.t, half, top], 'y', r.ins),
      ...layer([-half, top - r.ins.t, -b2, top], 'y', r.ins),
      ...roofTopRegions(b, -half, half, top, '', { overJoists: true }),
      ...joistRegions([-b2, 0, b2, r.joist.h], r.joist, 'c', 'Gîte'),
      ...stackDown(-half, half, ceil, r.below),
    ],
    seeds: { in: [half / 2, ceil - roofBelowT(b) - 200], out: [half / 2, roofTop + 200] },
    flanks: [],
    periodWidth: r.joist.spacing,
    ...base(b),
  };
}

/**
 * Mur courant en coupe en plan : la paroi type couche par couche avec un montant au milieu (une période de
 * l'entraxe, coupures à mi-entraxe → U équivalent), ou le panneau sandwich sur 1 m. Sert au calcul du U des flancs
 * et à la figure « coupe du mur » (étude, rapport).
 */
export function wallPeriod(b: ViewboxBuild = BUILD_VIEWBOX): DetailSpec {
  const dw = b.wall.draw;
  const width = dw?.framing?.spacing ?? 1000;
  const half = width / 2;
  const T = wallT(b);
  const ext = wallExt(b);
  const regions: DetailRegion[] = [];
  const display: DetailDisplay[] = [];
  if (dw) {
    const band = (d0: number, d1: number): Rects => [[[-half, -d1, half, -d0], 'y']];
    const w = drawnWall(dw, {
      inner: band,
      innerSpans: band,
      outer: band,
      line: (d) => [
        [
          [-half, -d],
          [half, -d],
        ],
      ],
      depth: 0,
      over: true,
    });
    regions.push(...w.regions);
    display.push(...w.display);
    const sb = studBand(dw);
    const f = dw.framing;
    if (f && sb) regions.push(...studRegions(f, [-f.width / 2, -sb[1], f.width / 2, -sb[0]], 'x', `Montant ${f.name}`));
    display.push(...battenDisplay(dw, -half, half));
  } else {
    regions.push(...layer([-half, -T, half, -b.wall.recess], 'y', wallLayer(b), b.wall.name));
    if (lt(b)) regions.push(liningRegion(b, [-half, -T - lt(b), half, -T]));
  }
  const inT = T + (dw ? 0 : lt(b));
  return {
    key: `VBX-MUR-PERIODE-${b.key}`,
    name: dw ? `${dw.name} — coupe en plan${dw.framing ? ` (un montant, entraxe ${dw.framing.spacing} mm)` : ''}` : `${b.wall.name} — coupe en plan`,
    kind: 'period',
    section: 'plan',
    junction: 'period',
    regions,
    ...(display.length ? { display } : {}),
    seeds: { in: [half / 2, -inT - 150], out: [half / 2, ext + 150] },
    flanks: [],
    periodWidth: width,
    focus: [-half, -inT - 60, half, ext + 60],
    ...(dw ? { note: drawNote(dw) } : {}),
    ...base(b),
  };
}

/** Détail d'un type de jonction (moteur de l'étude). */
/**
 * Vide entre deux box superposées par défaut (mm) : entraxe des rives de 290 mm entre la toiture du bas et le plancher
 * du haut (gabarit structure Viewbox 5900 : z 2 790 → 3 080), moins une rive de 160 mm, le panneau de toiture 45 et
 * l'EPDM 5 ⇒ ≈ 80 mm. Hypothèse, à confirmer sur une installation à étages.
 */
export const STACK_GAP = 80;
/** Pourtour du vide rempli d'isolant (capot intérieur d'une jonction entre niveaux), depuis la façade (mm). */
export const STACK_FILL = 300;
/** Isolant extérieur sur toute la hauteur d'une jonction entre niveaux : épaisseur par défaut et débord sur les murs (mm). */
export const STACK_BAND = 60;
export const STACK_BAND_OVERLAP = 100;
/** Isolant extérieur de la jonction entre niveaux (PIR générique). */
export const stackBand = (t: number): BuildLayer => ({ t, lambda: 0.022, material: 'PIR-022', name: `PIR ${t} mm posé par l’extérieur (rives et vide)` });

/**
 * Isolant extérieur d'une jonction entre niveaux : face intérieure (0 = nu extérieur des rives, ou devant une paroi qui
 * descend devant les rives) et face extérieure (où se posent les capots extérieurs), en mm depuis la façade (< 0 = dehors).
 */
export function stackBandFaces(b: ViewboxBuild): { bandIn: number; xo: number } {
  const band = b.stack?.band && b.stack.band.t > 0 ? b.stack.band : undefined;
  if (!band) return { bandIn: 0, xo: 0 };
  const bandIn = b.wall.draw && effectivePose(b.wall.draw).overRims ? -wallExt(b) : 0;
  return { bandIn, xo: bandIn - band.t };
}

/** Niveaux de la coupe « jonction entre niveaux » (mm, y = 0 au bas de la rive de toiture du bas). */
export function stackLevels(b: ViewboxBuild) {
  const { h } = b.rim;
  const { panelTop, roofTop } = roofLevels(b, h);
  const gap = Math.max(0, b.stack?.gap ?? STACK_GAP);
  const yU = roofTop + gap;
  const topU = yU + h;
  const { boardTop, fin } = floorLevels(b, topU);
  const insBottom = roofInsBottom(b, h);
  return { top: h, panelTop, roofTop, gap, yU, topU, boardTop, fin, panel0: topU + b.baseJoint.t, insBottom };
}

/**
 * Jonction entre niveaux : la box du haut posée sur la box du bas (coupe verticale en façade). En bas : mur, rive de
 * toiture et toiture de la box du bas (comme la rive haute) ; au-dessus : le vide entre les deux box, fermé en façade
 * par une bande (tôle) ; puis la rive de plancher, le plancher et le mur de la box du haut (comme la rive basse). Les deux
 * étages sont chauffés (deux points intérieurs) ; toiture du bas et plancher du haut sont intérieurs (pas de flanc),
 * ψ = L2D − U mur × hauteur des deux murs. Capots : intérieur = canaux des deux rives et pourtour du vide remplis de
 * PIR (+ capot en L côté étage du bas si t > 0) ; extérieur = PIR sur les deux rives et le vide.
 */
export function stackEdge(b: ViewboxBuild = BUILD_VIEWBOX, cap?: Cap): DetailSpec {
  const { b: w, tw, tf } = b.rim;
  const cutX = 1200;
  const cutY = -1000;
  const L = stackLevels(b);
  const { top, roofTop, gap, yU, topU, fin, panel0, insBottom } = L;
  const band = b.stack?.band && b.stack.band.t > 0 ? b.stack.band : undefined;
  const cutYu = fin + 1000;
  const dw = b.wall.draw;
  const inner = wallT(b);
  const ext = wallExt(b);
  const rc = dw ? 0 : b.wall.recess;
  // mur du bas : s'arrête sous la rive ; ce qui dépasse dehors monte devant la rive (jusqu'au plancher du haut) si on le décide
  const lower = dw
    ? drawnWall(
        dw,
        {
          inner: (d0, d1) => [[[d0, cutY, d1, 0], 'x']],
          innerSpans: (d0, d1) => [[[d0, cutY, d1, 0], 'x']],
          outer: (d0, d1, over) => [[[d0, cutY, d1, over ? yU : 0], 'x']],
          line: (d, mode, over) => [
            [
              [d, cutY],
              [d, mode === 'outer' && over ? yU : 0],
            ],
          ],
          depth: w,
          over: effectivePose(dw).overRims,
        },
        'étage du bas',
      )
    : { regions: layer([b.wall.recess, cutY, inner, 0], 'x', wallLayer(b), `${b.wall.name} (étage du bas)`), display: [] as DetailDisplay[] };
  // mur du haut : commence sur la rive ; ce qui dépasse descend devant la rive si on le décide
  const upper = dw
    ? drawnWall(
        dw,
        {
          inner: (d0, d1) => [[[d0, panel0, d1, cutYu], 'x']],
          innerSpans: (d0, d1) => [[[d0, panel0, d1, cutYu], 'x']],
          outer: (d0, d1, over) => [[[d0, over ? yU : panel0, d1, cutYu], 'x']],
          line: (d, mode, over) => [
            [
              [d, mode === 'outer' && over ? yU : panel0],
              [d, cutYu],
            ],
          ],
          depth: w,
          over: effectivePose(dw).overRims,
        },
        'étage du haut',
      )
    : { regions: layer([b.wall.recess, panel0, inner, cutYu], 'x', wallLayer(b), `${b.wall.name} (étage du haut)`), display: [] as DetailDisplay[] };
  const sb = dw && studBand(dw);
  const ut = b.floor.under?.t ?? 0;
  const regions: DetailRegion[] = [
    // étage du bas : mur, toiture, rive de toiture
    ...lower.regions,
    ...(dw?.framing && sb ? studRegions(dw.framing, [sb[0], -dw.framing.width, sb[1], 0], 'y', `Lisse haute ${dw.framing.name} (étage du bas)`) : []),
    ...insAgainstRim(b, b.roof.ins.skins && !b.roof.flush ? b.wall.recess - tw : 0, 1, cutX, top, b.roof.ins, b.roof.flush, `${b.roof.ins.name} (toiture du bas)`),
    ...roofTopRegions(b, 0, cutX, top, ' (toiture du bas)', { rims: [[0, w]] }),
    ...stackDown(inner + lt(b), cutX, Math.min(insBottom, roofJoistBottom(b, top), 0), b.roof.below, ' (box du bas)'),
    ...rimRegions(b, 0, 0, 1, `Rive de toiture ${b.rim.name} (box du bas)`),
    // étage du haut : plancher, rive de plancher, mur
    ...(b.floor.under && ut > 0
      ? [rect([0, Math.max(roofTop, yU - ut), cutX, yU], b.floor.under.material, `${b.floor.under.name} (box du haut)`, b.floor.under.lambda), rect([w, yU, cutX, floorInsBottom(b, topU)], b.floor.under.material, `${b.floor.under.name} (calage, box du haut)`, b.floor.under.lambda)]
      : []),
    // couches sous le plancher du haut, dans le vide (jamais sous la toiture du bas)
    ...stackDown(0, cutX, yU - ut, b.floor.below, ' (box du haut)').filter((r) => r.rect && r.rect.y >= roofTop - 1e-6),
    rect([w, floorInsBottom(b, topU), cutX, floorInsTop(b, topU)], b.floor.ins.material, `${b.floor.ins.name} (plancher du haut)`, b.floor.ins.lambda),
    // canal de la rive du haut (repère de cette rive : y = yU au bas)
    ...[floorChannelIns(b, tw, w, topU - yU, `${b.floor.ins.name} (canal, box du haut)`)].map((r) => (r.rect ? { ...r, rect: { ...r.rect, y: r.rect.y + yU } } : r)),
    ...floorTopRegions(b, b.floor.inRim ? w : inner, cutX, topU, ' (plancher du haut)'),
    rect([rc, topU, inner, panel0], b.baseJoint.material, `${b.baseJoint.name} (box du haut)`, b.baseJoint.lambda),
    ...upper.regions,
    ...(dw?.framing && sb ? studRegions(dw.framing, [sb[0], panel0, sb[1], panel0 + dw.framing.width], 'y', `Lisse basse ${dw.framing.name} (étage du haut)`) : []),
    ...rimRegions(b, 0, yU, 1, `Rive de plancher ${b.rim.name} (box du haut)`),
    // le vide entre les deux box, fermé en façade (tôle) — ou isolant posé par l'extérieur sur toute la hauteur
    ...(gap > 0 && !band ? [rect([-1.5, roofTop, 0, yU], 'ACIER', 'Bande de fermeture entre niveaux (tôle)')] : []),
  ];
  // isolant extérieur : devant les rives et le vide, ou devant la partie de la paroi qui descend / monte devant les rives
  const { bandIn, xo } = stackBandFaces(b);
  // posé avant les murs : là où une paroi qui dépasse dehors le recouvre, la paroi l'emporte (bout à bout)
  if (band) regions.unshift(rect([xo, -STACK_BAND_OVERLAP, bandIn, topU + STACK_BAND_OVERLAP], band.material, band.name, band.lambda));
  if (lt(b)) regions.push(liningRegion(b, [inner, cutY, inner + lt(b), 0], 'Doublage intérieur (étage du bas)'), liningRegion(b, [inner, fin, inner + lt(b), cutYu], 'Doublage intérieur (étage du haut)'));
  if (isIn(cap)) {
    regions.push(
      capRegion([tw, tf, w, roofChannelInsBottom(b, top)], cap, 'Isolant dans le canal de la rive (box du bas)'),
      capRegion([tw, yU + tf, w, topU - tf], cap, 'Isolant dans le canal de la rive (box du haut)'),
    );
    if (gap > 0) regions.push(capRegion([0, roofTop, STACK_FILL, yU], cap, `Isolant dans le vide entre niveaux (pourtour, ${STACK_FILL} mm)`), capRegion([w, yU, STACK_FILL, floorInsBottom(b, topU)], cap, 'Isolant sous le plancher du haut (pourtour)'));
    if (cap.t > 0) {
      const xi = inner + lt(b);
      regions.push(capRegion([w, 0, xi + cap.t, insBottom], cap, 'Capot isolant intérieur sur la rive (étage du bas)'), capRegion([xi, -cap.overlap, xi + cap.t, 0], cap, 'Capot isolant intérieur (retour sur le mur du bas)'));
    }
  }
  if (isOut(cap)) regions.push(capRegion([xo - cap.t, -cap.overlap, xo, topU + cap.overlap], cap, 'Capot isolant extérieur sur les deux rives'));
  const ct = Math.max((isOut(cap) ? cap.t : 0) - xo, ext, 2);
  const display = [...lower.display, ...upper.display];
  const xIn = Math.max(600, inner + 300);
  return {
    key: `VBX-ENTRE-NIVEAUX-${b.key}-G${gap}${band ? `-B${band.t}` : ''}${capKey(cap)}`,
    name: `Jonction entre niveaux — ${b.rim.name} sur ${b.rim.name}, vide ${gap} mm ${band ? `isolé par l’extérieur (${band.name})` : 'fermé en façade'}${dw ? ` — ${dw.name}` : ''}${cap ? ` + ${stackCapName(cap)}` : ''}`,
    kind: 'linear',
    section: 'vertical',
    junction: 'stack-edge',
    regions,
    ...(display.length ? { display } : {}),
    seeds: { in: [xIn, -400], inMore: [[xIn, fin + 400]], out: [-60 - ct, (roofTop + yU) / 2] },
    focus: [-100 - ct, -250, Math.max(500, inner + 250), fin + 250],
    flanks: [
      { name: 'Mur (étage du bas)', U: wallFieldU(b), lengthExt: yU - cutY, lengthInt: insBottom - cutY },
      { name: 'Mur (étage du haut)', U: wallFieldU(b), lengthExt: cutYu - yU, lengthInt: cutYu - fin },
    ],
    note: `Box du haut posée sur la box du bas : vide de ${gap} mm entre la toiture du bas et la rive de plancher du haut, ${band ? `isolé par l’extérieur sur toute la hauteur (${band.name}, débord de ${STACK_BAND_OVERLAP} mm sur les murs)` : 'fermé en façade par une bande (tôle)'} ; toiture du bas et plancher du haut entre deux locaux chauffés (pas de perte), le canal de la rive du bas donne sur le plénum.${dw ? ` ${drawNote(dw)}.` : ''} Hauteur du vide : hypothèse (gabarit Viewbox), à confirmer.`,
    ...base(b),
  };
}

/** Capot d'une jonction entre niveaux : t = 0 intérieur = canaux et pourtour du vide remplis. */
const stackCapName = (c: Cap) =>
  c.side === 'outside'
    ? `capot ${capMat(c)} ${c.t} mm extérieur sur les deux rives`
    : c.t === 0
      ? `canaux des rives et pourtour du vide remplis de ${capMat(c)}`
      : `canaux et vide remplis + capot ${capMat(c)} ${c.t} mm intérieur${c.side === 'both' ? ' et extérieur' : ''}`;

export type JunctionClass = 'box-junction' | 'corner-out' | 'corner-in' | 'roof-edge' | 'floor-edge' | 'roof-junction' | 'floor-junction' | 'stack-edge';
export const JUNCTION_PRESET: Record<JunctionClass, (b: ViewboxBuild, cap?: Cap) => DetailSpec> = {
  'box-junction': boxJunction,
  'corner-out': outerCorner,
  'corner-in': innerCorner,
  'roof-edge': roofEdge,
  'floor-edge': floorEdge,
  'roof-junction': roofJunction,
  'floor-junction': floorJunction,
  'stack-edge': stackEdge,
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
