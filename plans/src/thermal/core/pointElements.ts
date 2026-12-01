// Ponts ponctuels saisis dans l'étude (EN ISO 10211, calcul 3D) : les pieds sous la rive basse et les traversées
// (gaine, tuyau, fixation, réservation d'airco…) d'un mur, de la toiture ou du plancher. La géométrie est celle que
// l'utilisateur saisit ; rien n'est inventé.
//   - traversée : la coupe de la partie courante de l'étude (période du mur entre deux montants, de la toiture, du
//     plancher) extrudée sur 1 m, l'élément posé au milieu, à travers toute l'épaisseur, dépassant dehors / dedans ;
//   - pied : la coupe de la rive basse extrudée sur 1 m le long de la rive, la réception de pied (plat équivalent
//     130 × 15 de la bibliothèque structure, de la façade jusqu'au pied) et le pied saisi dessous, à la distance de la
//     façade du gabarit Viewbox (155 mm).
// χ = L3D(avec l'élément) − L3D(sans), sur la même grille (les erreurs de maillage s'annulent). Un rond est pris comme
// un carré de même section, un tube avec son vide intérieur fermé (λ équivalent de cavité). Pur (Worker et tests).
import type { DetailRegion, DetailSpec, MaterialLookup } from './detail';
import type { GridOptions } from './fv2d';
import { axisLines } from './fv2d';
import { solveFv3 } from './fv3d';
import type { MatFn } from './detail3d';
import { GRID_3D, build, rsiOf, sampler } from './detail3d';
import { RS, cavityLambda } from './surface';
import type { ViewboxBuild } from './presets';
import { floorEdge, floorPeriod, roofPeriod, wallPeriod } from './presets';

export type ElementKind = 'foot' | 'through';
export type ElementWall = 'wall' | 'roof' | 'floor';

/** Élément ponctuel saisi (mm). */
export interface PointElement {
  id: string;
  name: string;
  kind: ElementKind;
  /** traversée : paroi traversée */
  element?: ElementWall;
  /** clé de matériau de la bibliothèque (acier, aluminium, cuivre, PVC…) */
  material: string;
  shape: 'round' | 'rect';
  /** rond : diamètre extérieur */
  d?: number;
  /** rectangle : largeur × hauteur de la section */
  w?: number;
  h?: number;
  /** tube : épaisseur de paroi (absent = plein) */
  t?: number;
  /** dépasse dehors (pied : hauteur sous la réception) */
  out: number;
  /** traversée : dépasse dedans */
  in?: number;
  /** nombre ; pied : absent = 6 par box posée au sol (gabarit Viewbox : 4 angles + milieu des 2 grands côtés) */
  count?: number;
  /** pied : distance de la façade à l'axe du pied (absent = 155 mm, gabarit Viewbox) */
  offset?: number;
}

/** Pied du gabarit Viewbox 5900 (bibliothèque structure) : axe à 155 mm de la façade, réception = plat 130 × 15. */
export const FOOT_OFFSET = 155;
export const FOOT_RECEPTION = { b: 130, t: 15, source: 'Bibliothèque structure : réception de pied, plat équivalent FLA 130 × 15 (statico, annexe Hoka B7) ; pied à 155 mm des façades (gabarit Viewbox 5900)' };
export const FEET_PER_BOX = 6;
/** Longueur du modèle extrudé (mm) : assez loin de l'élément pour que ses bords soient à flux 1D. */
const L = 1200;

type Box3 = { box: [number, number, number, number, number, number]; region: DetailRegion };

/** Côté du carré de même section qu'un rond. */
export const squareOf = (d: number) => (d * Math.sqrt(Math.PI)) / 2;

/** Section de l'élément : côtés extérieurs (a, b) et, pour un tube, intérieurs. */
export function elementSection(el: PointElement): { a: number; b: number; ia?: number; ib?: number } | null {
  if (el.shape === 'round') {
    if (!(el.d && el.d > 0)) return null;
    const a = squareOf(el.d);
    const inner = el.t && el.t > 0 && el.d - 2 * el.t > 0 ? squareOf(el.d - 2 * el.t) : undefined;
    return { a, b: a, ...(inner ? { ia: inner, ib: inner } : {}) };
  }
  if (!(el.w && el.w > 0 && el.h && el.h > 0)) return null;
  const inner = el.t && el.t > 0 && el.w - 2 * el.t > 0 && el.h - 2 * el.t > 0 ? { ia: el.w - 2 * el.t, ib: el.h - 2 * el.t } : {};
  return { a: el.w, b: el.h, ...inner };
}

/** Ce qui manque pour calculer un élément. */
export function elementMissing(el: PointElement, lookup: MaterialLookup): string[] {
  const m: string[] = [];
  if (!elementSection(el)) m.push(el.shape === 'round' ? 'diamètre' : 'largeur et hauteur de la section');
  if (!lookup(el.material)?.lambda) m.push('matériau (λ)');
  if (!(el.out >= 0)) m.push(el.kind === 'foot' ? 'hauteur du pied' : 'dépassement dehors');
  if (el.kind === 'foot' && !(el.out > 0)) m.push('hauteur du pied');
  return [...new Set(m)];
}

/** Boîte d'un tube / d'une barre le long d'un axe (centre, côtés, étendue), avec son vide intérieur fermé. */
function bar(axis: 'x' | 'y' | 'z', c: [number, number, number], sec: { a: number; b: number; ia?: number; ib?: number }, from: number, to: number, region: DetailRegion): Box3[] {
  const mk = (a: number, b: number): [number, number, number, number, number, number] => {
    if (axis === 'z') return [c[0] - a / 2, c[1] - b / 2, from, c[0] + a / 2, c[1] + b / 2, to];
    if (axis === 'x') return [from, c[1] - a / 2, c[2] - b / 2, to, c[1] + a / 2, c[2] + b / 2];
    return [c[0] - a / 2, from, c[2] - b / 2, c[0] + a / 2, to, c[2] + b / 2];
  };
  const out: Box3[] = [{ box: mk(sec.a, sec.b), region }];
  if (sec.ia && sec.ib) {
    const lam = cavityLambda(Math.min(sec.ia, sec.ib) / 1000, Math.max(sec.ia, sec.ib) / 1000, 'horizontal');
    out.push({ box: mk(sec.ia, sec.ib), region: { id: `${region.id}-vide`, name: `${region.name} — vide intérieur`, material: 'AIR', lambda: lam } });
  }
  return out;
}

export interface ElementModel {
  section: DetailSpec;
  /** coupe verticale : (x, y) de la coupe → (x, z) en 3D, extrudée le long de y ; coupe en plan : extrudée le long de z */
  vertical: boolean;
  boxes: Box3[];
  note: string;
}

/** Modèle 3D d'un élément pour la construction de l'étude. */
export function elementModel(el: PointElement, b: ViewboxBuild): ElementModel | null {
  const sec = elementSection(el);
  if (!sec) return null;
  const region: DetailRegion = { id: `el-${el.id}`, name: el.name || 'élément', material: el.material };
  if (el.kind === 'foot') {
    const section = floorEdge(b);
    const off = el.offset ?? FOOT_OFFSET;
    // coupe verticale de la rive basse : x vers l'intérieur depuis la façade, z vers le haut (bas de la rive = 0)
    const yc = L / 2;
    const rt = FOOT_RECEPTION.t;
    const reception: Box3 = { box: [0, yc - FOOT_RECEPTION.b / 2, -rt, off + sec.a / 2, yc + FOOT_RECEPTION.b / 2, 0], region: { id: 'reception', name: 'Réception de pied (plat 130 × 15)', material: 'ACIER' } };
    return { section, vertical: true, boxes: [reception, ...bar('z', [off, yc, 0], sec, -rt - el.out, -rt, region)], note: `rive basse extrudée sur ${L / 1000} m, réception plat ${FOOT_RECEPTION.b} × ${FOOT_RECEPTION.t} de la façade au pied, pied à ${off} mm de la façade` };
  }
  const wall = el.element ?? 'wall';
  const section = wall === 'wall' ? wallPeriod(b) : wall === 'roof' ? roofPeriod(b) : floorPeriod(b);
  const vertical = section.section === 'vertical';
  // épaisseur : de la face extérieure à la face intérieure (axe y de la coupe), du côté des points d'air
  const ys = section.regions.flatMap((r) => (r.rect ? [r.rect.y, r.rect.y + r.rect.h] : (r.poly ?? []).map((p) => p[1])));
  const t0 = Math.min(...ys);
  const t1 = Math.max(...ys);
  const outUp = section.seeds.out[1] > section.seeds.in[1];
  const faceOut = outUp ? t1 : t0;
  const faceIn = outUp ? t0 : t1;
  const sgn = outUp ? 1 : -1;
  const from = Math.min(faceIn - sgn * (el.in ?? 0), faceOut + sgn * el.out);
  const to = Math.max(faceIn - sgn * (el.in ?? 0), faceOut + sgn * el.out);
  const xc = freeSpot(section, (t0 + t1) / 2);
  const yc = L / 2;
  // coupe verticale : épaisseur = z en 3D ; coupe en plan : épaisseur = y de la coupe, extrusion le long de z
  const boxes = vertical ? bar('z', [xc, yc, 0], sec, from, to, region) : bar('y', [xc, 0, yc], sec, from, to, region);
  return { section, vertical, boxes, note: `partie courante (${section.name}) extrudée sur ${L / 1000} m, élément à travers toute l’épaisseur, au milieu de la plus grande partie d’isolant` };
}

/** Abscisse au milieu de la plus longue suite d'une même région à mi-épaisseur (entre deux montants / solives). */
function freeSpot(section: DetailSpec, yMid: number): number {
  const at = sampler(section);
  const xs = section.regions.flatMap((r) => (r.rect ? [r.rect.x, r.rect.x + r.rect.w] : []));
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const n = 400;
  let best = { len: -1, mid: (x0 + x1) / 2 };
  let run = { id: '', start: x0 };
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    const id = i === n ? '#end' : (at(x, yMid)?.id ?? '');
    if (id !== run.id) {
      if (run.id && run.id !== '#end') {
        const len = x - run.start;
        if (len > best.len) best = { len, mid: (run.start + x) / 2 };
      }
      run = { id, start: x };
    }
  }
  return best.mid;
}

export interface ElementResult {
  id: string;
  name: string;
  kind: ElementKind;
  element?: ElementWall;
  count: number;
  /** W/K par élément */
  chi?: number;
  /** W/K : χ × nombre */
  H?: number;
  fRsiCalc?: number;
  cells: number;
  missing: string[];
  quality: 'ok' | 'suggested' | 'incomplete';
  note?: string;
}

/** χ d'un élément (modèle 3D avec et sans, même grille). */
export function computeElement(el: PointElement, b: ViewboxBuild, lookup: MaterialLookup, grid: GridOptions = GRID_3D): { chi?: number; fRsiCalc?: number; cells: number; missing: string[]; quality: ElementResult['quality']; note?: string } {
  const missing = elementMissing(el, lookup);
  const model = missing.length ? null : elementModel(el, b);
  if (!model) return { cells: 0, missing: missing.length ? missing : ['géométrie'], quality: 'incomplete' };
  const at = sampler(model.section);
  const v = model.vertical;
  // (x, y, z) 3D → (x, y) de la coupe
  const sectionAt = (x: number, y: number, z: number) => (v ? at(x, z) : at(x, y));
  const inBox = (bx: Box3['box'], x: number, y: number, z: number) => x >= bx[0] && x <= bx[3] && y >= bx[1] && y <= bx[4] && z >= bx[2] && z <= bx[5];
  const withEl: MatFn = (x, y, z) => {
    for (let k = model.boxes.length - 1; k >= 0; k--) if (inBox(model.boxes[k].box, x, y, z)) return model.boxes[k].region;
    return sectionAt(x, y, z);
  };
  const without: MatFn = (x, y, z) => sectionAt(x, y, z);
  // domaine : la coupe, ses points d'air (+ 20 mm), les éléments (+ 20 mm d'air autour de ce qui dépasse)
  const rs = model.section.regions.flatMap((r) => (r.rect ? [[r.rect.x, r.rect.y, r.rect.x + r.rect.w, r.rect.y + r.rect.h]] : []));
  const s = model.section.seeds;
  let a0 = Math.min(...rs.map((q) => q[0]), s.in[0] - 20, s.out[0] - 20);
  let a1 = Math.max(...rs.map((q) => q[2]), s.in[0] + 20, s.out[0] + 20);
  let c0 = Math.min(...rs.map((q) => q[1]), s.in[1] - 20, s.out[1] - 20);
  let c1 = Math.max(...rs.map((q) => q[3]), s.in[1] + 20, s.out[1] + 20);
  for (const bx of model.boxes) {
    a0 = Math.min(a0, bx.box[0] - 20);
    a1 = Math.max(a1, bx.box[3] + 20);
    const lo = v ? bx.box[2] : bx.box[1];
    const hi = v ? bx.box[5] : bx.box[4];
    c0 = Math.min(c0, lo - 20);
    c1 = Math.max(c1, hi + 20);
  }
  const dom = { x: [a0, a1] as [number, number], e: [0, L] as [number, number], c: [c0, c1] as [number, number] };
  const edgesA = [...rs.flatMap((q) => [q[0], q[2]]), ...model.boxes.flatMap((bx) => [bx.box[0], bx.box[3]]), s.in[0], s.out[0], ...dom.x];
  const edgesC = [...rs.flatMap((q) => [q[1], q[3]]), ...model.boxes.flatMap((bx) => (v ? [bx.box[2], bx.box[5]] : [bx.box[1], bx.box[4]])), s.in[1], s.out[1], ...dom.c];
  const edgesE = [...model.boxes.flatMap((bx) => (v ? [bx.box[1], bx.box[4]] : [bx.box[2], bx.box[5]])), ...dom.e];
  const clip = (vals: number[], d: [number, number]) => vals.filter((q) => q >= d[0] && q <= d[1]);
  const xs = axisLines(clip(edgesA, dom.x), grid);
  const thick = axisLines(clip(edgesC, dom.c), grid);
  const along = axisLines(clip(edgesE, dom.e), grid);
  const ys = v ? along : thick;
  const zs = v ? thick : along;
  // points d'air : ceux de la coupe, près d'un bout du modèle (loin de l'élément)
  const p = (q: [number, number]): number[] => (v ? [q[0], 15, q[1]] : [q[0], q[1], 15]);
  const seeds = { in: p(s.in as [number, number]), out: p(s.out as [number, number]), ...(s.inMore?.length ? { inMore: s.inMore.map((q) => p(q as [number, number])) } : {}) };
  const miss: string[] = [];
  const flags = { suggested: false };
  const solve = (fn: MatFn) => {
    const pb = build(fn, xs, ys, zs, seeds, lookup, miss, flags);
    return solveFv3({ xs, ys, zs, lambda: pb.lambda, air: pb.air, rsiOf, rse: RS.se });
  };
  const a = solve(withEl);
  const b0 = solve(without);
  const quality = miss.length ? 'incomplete' : flags.suggested || lookup(el.material)?.status === 'suggested' ? 'suggested' : 'ok';
  return { chi: miss.length ? undefined : a.phiIn - b0.phiIn, fRsiCalc: a.coldest?.f, cells: xs.length * ys.length * zs.length, missing: [...new Set(miss)], quality, note: model.note };
}

/** Nombre d'éléments : saisi, sinon (pieds) 6 par box posée au sol. */
export function elementCount(el: PointElement, groundBoxes: number): number {
  if (el.count !== undefined && el.count >= 0) return el.count;
  return el.kind === 'foot' ? FEET_PER_BOX * groundBoxes : 0;
}
