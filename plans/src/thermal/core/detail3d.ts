// Ponts thermiques ponctuels χ (EN ISO 10211, calcul 3D) là où un pont linéaire vertical (angle sortant, angle
// rentrant, jonction de deux box) rencontre la rive haute (toiture) ou la rive basse (plancher). Le modèle 3D est
// composé des deux coupes 2D de l'étude — la coupe en plan du poteau (sous la rive) et la coupe verticale de la rive
// (rive + toiture ou plancher), chacune posée à sa place, la rive prise en onglet dans l'angle — puis calculé en
// volumes finis 3D (fv3d.ts). χ = L3D − Σ L2D·l + Σ U·A (aires comptées deux fois) : les modèles 2D sont tirés du
// même modèle 3D, sur la même grille, pour que les erreurs de maillage s'annulent. Pur (Worker et tests).
import type { DetailRegion, DetailSpec, MaterialLookup } from './detail';
import { VOID } from './detail';
import type { GridOptions } from './fv2d';
import { axisLines } from './fv2d';
import { solveFv3 } from './fv3d';
import { RS, cavityLambda } from './surface';
import type { Cap, JunctionClass, ViewboxBuild } from './presets';
import { boxJunction, floorEdge, floorLevels, innerCorner, outerCorner, roofEdge, roofLevels, stackEdge, stackLevels } from './presets';

export type PointKind = 'corner-out' | 'corner-in' | 'box-junction';
/** rive haute (toiture), rive basse (plancher), jonction entre niveaux (box posée sur une box, vide isolé) */
export type PointZone = 'top' | 'bottom' | 'stack';

/** Grille 3D : plus grossière que la 2D (les erreurs s'annulent dans χ, modèles 2D tirés de la même grille). */
export const GRID_3D: GridOptions = { near: 4, max: 70, ratio: 1.5 };

type Box = [number, number, number, number];
const boxOf = (r: DetailRegion): Box | null => {
  if (r.rect) return [Math.min(r.rect.x, r.rect.x + r.rect.w), Math.min(r.rect.y, r.rect.y + r.rect.h), Math.max(r.rect.x, r.rect.x + r.rect.w), Math.max(r.rect.y, r.rect.y + r.rect.h)];
  if (r.poly?.length) {
    const xs = r.poly.map((p) => p[0]);
    const ys = r.poly.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  return null;
};

/**
 * Dernière région d'une coupe 2D qui contient le point (même règle que le 2D). Un vide dessiné (intérieur d'un tube,
 * d'un profil fermé) est une cavité fermée en 3D aussi — sinon il communiquerait avec le plénum au-dessus du poteau :
 * il devient une région de λ équivalent (EN ISO 6946 annexe D, flux horizontal, dimensions de son dessin).
 */
export function sampler(spec: DetailSpec) {
  const rs = spec.regions
    .map((r) => {
      const b = boxOf(r);
      if (!b || r.material !== VOID) return { r, b };
      const w = (b[2] - b[0]) / 1000;
      const h = (b[3] - b[1]) / 1000;
      const lambda = cavityLambda(Math.min(w, h), Math.max(w, h), 'horizontal');
      return { r: { ...r, material: 'AIR', lambda, name: `${r.name ?? 'vide'} (cavité fermée)` }, b };
    })
    .filter((x): x is { r: DetailRegion; b: Box } => !!x.b);
  return (x: number, y: number): DetailRegion | null => {
    for (let k = rs.length - 1; k >= 0; k--) {
      const { r, b } = rs[k];
      if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) return r;
    }
    return null;
  };
}

export interface Point3DSpec {
  kind: PointKind;
  zone: PointZone;
  plan: DetailSpec;
  vert: DetailSpec;
  /** distance vers l'intérieur depuis la façade (mm) d'un point du plan (rive en onglet dans l'angle) */
  uOf: (x: number, y: number) => number;
  /** coupe verticale au-dessus (toiture, top) ou en dessous (plancher, bottom) de cette cote ; plan ailleurs */
  split: number;
  /** cotes entre lesquelles on prend la coupe verticale (le plan ailleurs) */
  band: [number, number];
  domain: { x: [number, number]; y: [number, number]; z: [number, number] };
  /** `inMore` : autres locaux chauffés (étage du haut d'une jonction entre niveaux) */
  seeds: { in: [number, number, number]; out: [number, number, number]; inMore?: Array<[number, number, number]> };
  /** dimensions extérieures (mm) : façades, hauteur des murs, toiture / plancher */
  dims: { wallA: number; wallB: number; height: number; capArea: number; missingSquare: number };
  /** point loin de l'angle pour les modèles 2D tirés du 3D (mm) */
  far: { x: number; y: number };
  key: string;
}

/** Composition 3D d'un endroit (angle / jonction de poteaux × rive haute / basse). */
export function point3dSpec(b: ViewboxBuild, kind: PointKind, zone: PointZone, caps: { plan?: Cap; rim?: Cap } = {}, shapes: Partial<Record<JunctionClass, DetailRegion[]>> = {}): Point3DSpec {
  // formes dessinées par l'utilisateur pour ces types (capots sur mesure…) : posées par-dessus, comme en 2D
  const withShapes = (d: DetailSpec, cls: JunctionClass): DetailSpec => {
    const extra = (shapes[cls] ?? []).filter((r) => r.rect || r.poly);
    return extra.length ? { ...d, regions: [...d.regions, ...extra.map((r, i) => ({ ...r, id: `forme-${i + 1}` }))] } : d;
  };
  const plan = withShapes(kind === 'corner-out' ? outerCorner(b, caps.plan) : kind === 'corner-in' ? innerCorner(b, caps.plan) : boxJunction(b, caps.plan), kind);
  const vert = withShapes(zone === 'top' ? roofEdge(b, caps.rim) : zone === 'bottom' ? floorEdge(b, caps.rim) : stackEdge(b, caps.rim), zone === 'top' ? 'roof-edge' : zone === 'bottom' ? 'floor-edge' : 'stack-edge');
  const pb = plan.regions.map(boxOf).filter((x): x is Box => !!x);
  const vb = vert.regions.map(boxOf).filter((x): x is Box => !!x);
  // domaine en plan : le dessin et ses points d'air (comme le 2D : l'air entoure les faces exposées)
  const sx = [plan.seeds.in[0], plan.seeds.out[0]];
  const sy = [plan.seeds.in[1], plan.seeds.out[1]];
  const px = [Math.min(...pb.map((x) => x[0]), ...sx.map((v) => v - 20)), Math.max(...pb.map((x) => x[2]), ...sx.map((v) => v + 20))];
  const py = [Math.min(...pb.map((x) => x[1]), ...sy.map((v) => v - 20)), Math.max(...pb.map((x) => x[3]), ...sy.map((v) => v + 20))];
  // profondeur dessinée de la coupe verticale (u) : le modèle 3D s'arrête là — sinon, avec un mur à montants dessinés
  // plus long en plan que la toiture / le plancher en coupe, l'air de la pièce passait au-dessus de la toiture (bug du
  // 01.12.2026 : angle sortant « l'air intérieur et l'air extérieur communiquent », étude « incomplète »)
  const vu = Math.max(...vb.map((x) => x[2]));
  const vy0 = Math.min(...vb.map((x) => x[1]));
  const vy1 = Math.max(...vb.map((x) => x[3]));
  const { h } = b.rim;
  const roofTop = roofLevels(b, h).roofTop;
  const fin = floorLevels(b, h).fin;
  const split = zone === 'top' ? 0 : fin;
  // jonction entre niveaux : la coupe verticale du bas de la rive de toiture du bas au dessus du plancher du haut
  const stackFin = zone === 'stack' ? stackLevels(b).fin : 0;
  const band: [number, number] = zone === 'top' ? [0, Infinity] : zone === 'bottom' ? [-Infinity, fin] : [0, stackFin];
  const out = 80;
  let uOf: (x: number, y: number) => number;
  let x: [number, number];
  let y: [number, number];
  let wallA: number;
  let wallB: number;
  let capArea: number;
  let missingSquare = 0;
  let far: { x: number; y: number };
  if (kind === 'corner-out') {
    // façade A le long de +x (dehors y > 0), façade B le long de −y (dehors x < 0) ; box dans x > 0, y < 0
    uOf = (px_, py_) => Math.min(px_, -py_);
    x = [Math.min(px[0], -out), Math.min(px[1], vu)];
    y = [Math.max(py[0], -vu), Math.max(py[1], out)];
    wallA = x[1];
    wallB = -y[0];
    capArea = wallA * wallB;
    far = { x: x[1] - 1, y: y[0] + 1 };
  } else if (kind === 'corner-in') {
    // dehors dans le quart x > 0, y > 0 ; la box occupe le reste
    uOf = (px_, py_) => Math.max(-px_, -py_);
    x = [Math.max(px[0], -vu), px[1]];
    y = [Math.max(py[0], -vu), py[1]];
    wallA = x[1];
    wallB = y[1];
    // toiture / plancher : bandes le long des deux façades + le carré de l'angle (aucun modèle 2D ne le compte)
    capArea = wallA * -y[0] + wallB * -x[0] + x[0] * y[0];
    missingSquare = x[0] * y[0];
    far = { x: x[1] - 1, y: y[1] - 1 };
  } else {
    // façade le long de x (dehors y > 0)
    uOf = (_px, py_) => -py_;
    x = [px[0], px[1]];
    y = [Math.max(py[0], -vu), Math.max(py[1], out)];
    wallA = x[1] - x[0];
    wallB = 0;
    capArea = wallA * -y[0];
    far = { x: x[1] - 1, y: y[0] + 1 };
  }
  const z: [number, number] = zone === 'top' ? [vy0, Math.max(vy1, roofTop) + out] : zone === 'bottom' ? [Math.min(vy0, 0) - out, vy1] : [vy0, vy1];
  // hauteur des murs comptée (dimensions extérieures) ; entre niveaux : les deux murs, jonction comprise
  const height = zone === 'top' ? roofTop - vy0 : zone === 'bottom' ? vy1 : vy1 - vy0;
  const inZ = zone === 'top' ? Math.min(-300, (vy0 + 0) / 2) : zone === 'bottom' ? fin + 300 : Math.min(-300, vy0 / 2);
  const inside: [number, number] = kind === 'corner-in' ? [x[0] + 60, y[0] + 60] : kind === 'corner-out' ? [Math.min(600, x[1] - 60), Math.max(-600, y[0] + 60)] : [0, y[0] + 60];
  const outX = kind === 'corner-in' ? x[1] - 40 : x[0] + 20;
  const outside: [number, number, number] = zone === 'top' ? [outX, y[1] - 20, z[1] - 20] : zone === 'bottom' ? [outX, y[1] - 20, z[0] + 20] : [outX, y[1] - 20, inZ];
  const inMore: Array<[number, number, number]> = zone === 'stack' ? [[inside[0], inside[1], Math.max(stackFin + 300, (stackFin + z[1]) / 2)]] : [];
  return {
    kind,
    zone,
    plan,
    vert,
    uOf,
    split,
    band,
    domain: { x, y, z },
    seeds: { in: [inside[0], inside[1], inZ], out: outside, ...(inMore.length ? { inMore } : {}) },
    // entre niveaux : ni toiture ni plancher dehors (deux locaux chauffés)
    dims: { wallA, wallB, height, capArea: zone === 'stack' ? 0 : capArea, missingSquare: zone === 'stack' ? 0 : missingSquare },
    far,
    key: `${kind}|${zone}|${plan.key}|${vert.key}`,
  };
}

export interface Point3DResult {
  /** W/K pour ΔT = 1 K */
  L3D: number;
  /** modèles 2D tirés du 3D (W/mK) : plan (poteau), coupes verticales le long des façades */
  L2D: { plan: number; a: number; b: number };
  /** U des parties courantes (W/m²K) : mur dans la coupe verticale, toiture / plancher */
  U: { wall: number; cap: number };
  /** χ (W/K) */
  chi: number;
  /** facteur de température le plus bas (Rsi du calcul) et sa position (mm) */
  fRsiCalc?: number;
  cold?: [number, number, number];
  cells: number;
  iterations: number;
  balance: number;
  missing: string[];
  quality: 'ok' | 'suggested' | 'incomplete';
}

export type MatFn = (x: number, y: number, z: number) => DetailRegion | null;

/** Voxels → problème 3D (air intérieur / extérieur par remplissage depuis les points, cavités fermées en λ équivalent). */
export function build(fn: MatFn, xs: number[], ys: number[], zs: number[], seeds: { in: number[]; out: number[]; inMore?: number[][] }, lookup: MaterialLookup, missing: string[], flags: { suggested: boolean }) {
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  const nz = zs.length - 1;
  const nxy = nx * ny;
  const n = nxy * nz;
  const lambda = new Float64Array(n);
  const label = new Int32Array(n); // 0 matériau, −100 vide, 1 intérieur, 2 extérieur, ≤ −3 cavité
  const cx = xs.slice(0, nx).map((v, i) => (v + xs[i + 1]) / 2);
  const cy = ys.slice(0, ny).map((v, j) => (v + ys[j + 1]) / 2);
  const cz = zs.slice(0, nz).map((v, k) => (v + zs[k + 1]) / 2);
  const lam = new Map<string, number>();
  const lamOf = (r: DetailRegion): number => {
    const id = r.lambda !== undefined ? `${r.material}@${r.lambda}` : r.material;
    let v = lam.get(id);
    if (v !== undefined) return v;
    const m = lookup(r.material);
    v = r.lambda ?? m?.lambda ?? 0;
    if (!(v > 0)) missing.push(`λ de « ${m?.name ?? r.material} »`);
    else if (m?.status === 'suggested' && r.lambda === undefined) flags.suggested = true;
    lam.set(id, v > 0 ? v : 1);
    return v > 0 ? v : 1;
  };
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const c = k * nxy + j * nx + i;
        const r = fn(cx[i], cy[j], cz[k]);
        if (!r || r.material === VOID) label[c] = -100;
        else lambda[c] = lamOf(r);
      }
  const idx = (p: number[]) => {
    const f = (a: number[], v: number) => {
      let lo = 0;
      while (lo < a.length - 2 && a[lo + 1] <= v) lo++;
      return lo;
    };
    return f(zs, p[2]) * nxy + f(ys, p[1]) * nx + f(xs, p[0]);
  };
  const fill = (start: number, lab: number) => {
    const stack = [start];
    label[start] = lab;
    const cells: number[] = [];
    while (stack.length) {
      const c = stack.pop() as number;
      cells.push(c);
      const i = c % nx;
      const j = ((c - i) / nx) % ny;
      const k = Math.floor(c / nxy);
      const nb = [i > 0 ? c - 1 : -1, i < nx - 1 ? c + 1 : -1, j > 0 ? c - nx : -1, j < ny - 1 ? c + nx : -1, k > 0 ? c - nxy : -1, k < nz - 1 ? c + nxy : -1];
      for (const q of nb)
        if (q >= 0 && label[q] === -100) {
          label[q] = lab;
          stack.push(q);
        }
    }
    return cells;
  };
  for (const [p, lab] of [[seeds.in, 1], ...(seeds.inMore ?? []).map((q) => [q, 1]), [seeds.out, 2]] as Array<[number[], number]>) {
    const c = idx(p);
    if (label[c] === -100) fill(c, lab);
    else if (label[c] === 1 && lab === 2) missing.push('l’air intérieur et l’air extérieur communiquent (modèle 3D)');
    else if (label[c] === 0 && lambda[c] > 0) missing.push(`point d’air ${lab === 1 ? 'intérieur' : 'extérieur'} dans un matériau (modèle 3D)`);
  }
  // cavités fermées : λ équivalent (EN ISO 6946 annexe D), flux horizontal dans une cavité haute, montant sinon
  let cav = 0;
  for (let c = 0; c < n; c++) {
    if (label[c] !== -100) continue;
    const cells = fill(c, -3 - cav++);
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (const q of cells) {
      const i = q % nx;
      const j = ((q - i) / nx) % ny;
      const k = Math.floor(q / nxy);
      x0 = Math.min(x0, xs[i]);
      x1 = Math.max(x1, xs[i + 1]);
      y0 = Math.min(y0, ys[j]);
      y1 = Math.max(y1, ys[j + 1]);
      z0 = Math.min(z0, zs[k]);
      z1 = Math.max(z1, zs[k + 1]);
    }
    const wx = (x1 - x0) / 1000;
    const wy = (y1 - y0) / 1000;
    const wz = (z1 - z0) / 1000;
    const horiz = wz >= Math.min(wx, wy);
    const lc = horiz ? cavityLambda(Math.min(wx, wy), wz, 'horizontal') : cavityLambda(wz, Math.min(wx, wy), 'up');
    for (const q of cells) lambda[q] = lc;
  }
  const air = new Uint8Array(n);
  for (let c = 0; c < n; c++) if (label[c] === 1 || label[c] === 2) air[c] = label[c];
  return { lambda, air };
}

export const rsiOf = (_nx: number, _ny: number, nz: number) => (nz > 0 ? RS.si.down : nz < 0 ? RS.si.up : RS.si.horizontal);

/** U d'une colonne (1D, résistances en série le long d'un axe) à travers la partie courante. */
function columnU(fn: MatFn, axis: 'y' | 'z', at: [number, number], lines: number[], lookup: MaterialLookup, rsi: number): number {
  let R = 0;
  for (let k = 0; k < lines.length - 1; k++) {
    const c = (lines[k] + lines[k + 1]) / 2;
    const r = axis === 'y' ? fn(at[0], c, at[1]) : fn(at[0], at[1], c);
    if (!r || r.material === VOID) continue;
    const l = r.lambda ?? lookup(r.material)?.lambda;
    if (l && l > 0) R += (lines[k + 1] - lines[k]) / 1000 / l;
  }
  return 1 / (rsi + R + RS.se);
}

/** Calcul de χ d'un point (modèle 3D + modèles 2D tirés du même modèle). */
export function computePoint3D(s: Point3DSpec, lookup: MaterialLookup, grid: GridOptions = GRID_3D): Point3DResult {
  const plan = sampler(s.plan);
  const vert = sampler(s.vert);
  const top = s.zone === 'top';
  const stack = s.zone === 'stack';
  const band = s.band ?? (top ? [s.split, Infinity] : [-Infinity, s.split]);
  const fn: MatFn = (x, y, z) => (z >= band[0] && z <= band[1] ? vert(s.uOf(x, y), z) : plan(x, y));
  // lignes de grille : bords des régions des deux coupes (u porté sur x et sur y selon la façade), points, domaine
  const pRegions = s.plan.regions.map(boxOf).filter((x): x is Box => !!x);
  const vRegions = s.vert.regions.map(boxOf).filter((x): x is Box => !!x);
  const uB = vRegions.flatMap((b) => [b[0], b[2]]);
  const sgnX = s.kind === 'corner-in' ? -1 : 1;
  const bx = [...pRegions.flatMap((b) => [b[0], b[2]]), ...(s.kind === 'box-junction' ? [] : uB.map((u) => sgnX * u)), ...s.domain.x, s.seeds.in[0], s.seeds.out[0]];
  const by = [...pRegions.flatMap((b) => [b[1], b[3]]), ...uB.map((u) => -u), ...s.domain.y, s.seeds.in[1], s.seeds.out[1]];
  const bz = [...vRegions.flatMap((b) => [b[1], b[3]]), ...band.filter(Number.isFinite), ...s.domain.z, s.seeds.in[2], s.seeds.out[2], ...(s.seeds.inMore ?? []).map((q) => q[2])];
  const clip = (v: number[], d: [number, number]) => v.filter((q) => q >= d[0] && q <= d[1]);
  const xs = axisLines(clip(bx, s.domain.x), grid);
  const ys = axisLines(clip(by, s.domain.y), grid);
  const zs = axisLines(clip(bz, s.domain.z), grid);
  const missing: string[] = [];
  const flags = { suggested: false };
  const full = build(fn, xs, ys, zs, s.seeds, lookup, missing, flags);
  const sol = solveFv3({ xs, ys, zs, lambda: full.lambda, air: full.air, rsiOf, rse: RS.se });
  // modèles 2D tirés du même modèle : une seule couche de 1 m dans la direction extrudée
  const one = [0, 1000];
  // une hauteur où l'on est dans le plan (mur courant) : sous la coupe (toiture, entre niveaux) ou au-dessus (plancher)
  const zMid = top || stack ? (s.domain.z[0] + band[0]) / 2 : (band[1] + s.domain.z[1]) / 2;
  const more = (q: (p: [number, number, number]) => number[]) => (s.seeds.inMore?.length ? { inMore: s.seeds.inMore.map(q) } : {});
  const planPb = build((x, y) => fn(x, y, zMid), xs, ys, one, { in: [s.seeds.in[0], s.seeds.in[1], 500], out: [s.seeds.out[0], s.seeds.out[1], 500] }, lookup, missing, flags);
  const L2Dplan = solveFv3({ xs, ys, zs: one, lambda: planPb.lambda, air: planPb.air, rsiOf, rse: RS.se }).phiIn;
  // façade A : coupe (y, z) loin de l'angle le long de x
  const aPb = build((_x, y, z) => fn(s.far.x, y, z), one, ys, zs, { in: [500, s.seeds.in[1], s.seeds.in[2]], out: [500, s.seeds.out[1], s.seeds.out[2]], ...more((q) => [500, q[1], q[2]]) }, lookup, missing, flags);
  const L2Da = solveFv3({ xs: one, ys, zs, lambda: aPb.lambda, air: aPb.air, rsiOf, rse: RS.se }).phiIn;
  let L2Db = 0;
  if (s.kind !== 'box-junction') {
    const bPb = build((x, _y, z) => fn(x, s.far.y, z), xs, one, zs, { in: [s.seeds.in[0], 500, s.seeds.in[2]], out: [s.seeds.out[0], 500, s.seeds.out[2]], ...more((q) => [q[0], 500, q[2]]) }, lookup, missing, flags);
    L2Db = solveFv3({ xs, ys: one, zs, lambda: bPb.lambda, air: bPb.air, rsiOf, rse: RS.se }).phiIn;
  }
  // parties courantes vues par les coupes verticales : mur loin de l'angle, toiture / plancher loin des façades
  const Uwall = columnU(fn, 'y', [s.far.x, zMid], ys, lookup, RS.si.horizontal);
  const capAt: [number, number] = s.kind === 'corner-in' ? [s.domain.x[0] + 1, s.domain.y[0] + 1] : [s.far.x, s.domain.y[0] + 1];
  const Ucap = stack ? 0 : columnU(fn, 'z', capAt, zs, lookup, top ? RS.si.up : RS.si.down);
  const m = 1000;
  const H = s.dims.height / m;
  const A = s.dims.wallA / m;
  const B = s.dims.wallB / m;
  // χ = L3D − Σ L2D·l + Σ U·A comptées deux fois (− U·A du carré d'angle rentrant que rien ne compte)
  let chi = sol.phiIn - L2Dplan * H - L2Da * A - L2Db * B + Uwall * H * (A + B);
  if (s.kind === 'corner-out') chi += Ucap * A * B;
  if (s.kind === 'corner-in') chi -= Ucap * (s.dims.missingSquare / (m * m));
  const fRsiCalc = sol.coldest?.f;
  return {
    L3D: sol.phiIn,
    L2D: { plan: L2Dplan, a: L2Da, b: L2Db },
    U: { wall: Uwall, cap: Ucap },
    chi,
    fRsiCalc,
    cold: sol.coldest ? [sol.coldest.x, sol.coldest.y, sol.coldest.z] : undefined,
    cells: xs.length * ys.length * zs.length,
    iterations: sol.iterations,
    balance: sol.balance,
    missing: [...new Set(missing)],
    quality: missing.length ? 'incomplete' : flags.suggested ? 'suggested' : 'ok',
  };
}
