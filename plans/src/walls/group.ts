// Types de murs : murs identiques (mêmes dimensions, mêmes pièces aux mêmes places, à 3 mm près) regroupés sous un
// repère W1, W2… — un seul plan de fabrication par type. Un mur vu de l'autre côté (retourné) est le même mur ; un mur
// symétrique (image miroir) est du même type, compté à part (« en miroir ») : même liste de débit, montants comptés
// depuis l'autre bout. Une façade dont on connaît l'intérieur n'est jamais retournée (les couches resteraient côté
// extérieur) : seule son image miroir peut rejoindre un type.
import type { PieceKind, V3, Wall, WallPiece } from './analyze';
import { FRAMING, KIND_ORDER, baseName, wallToWorld } from './analyze';

export const MATCH_TOL = 3;

export interface WallInstance {
  wall: Wall;
  /** image miroir du mur dessiné */
  mirrored: boolean;
}

export interface WallType {
  /** « W1 » */
  mark: string;
  /** mur dessiné sur la planche */
  rep: Wall;
  instances: WallInstance[];
}

interface Tf {
  mirror: boolean;
  flip: boolean;
}

function moved(w: Wall, t: Tf): WallPiece[] {
  if (!t.mirror && !t.flip) return w.pieces;
  return w.pieces.map((p) => ({
    ...p,
    ...(t.mirror ? { u0: w.L - p.u1, u1: w.L - p.u0 } : {}),
    ...(t.flip ? { w0: w.T - p.w1, w1: w.T - p.w0 } : {}),
  }));
}

/** Les pièces de `b` (transformées par `t`) sont celles de `a`, à `tol` près. */
export function sameLayout(a: Wall, b: Wall, t: Tf, tol = MATCH_TOL): boolean {
  if (Math.abs(a.L - b.L) > tol || Math.abs(a.H - b.H) > tol || Math.abs(a.T - b.T) > tol) return false;
  if (a.pieces.length !== b.pieces.length) return false;
  const pb = moved(b, t);
  // rangement par nature et par position (seaux de 50 mm le long du mur) pour aller vite sur les grands murs
  const buckets = new Map<string, WallPiece[]>();
  const keyOf = (p: WallPiece, du = 0) => `${p.kind}|${Math.floor(p.u0 / 50) + du}`;
  for (const p of a.pieces) {
    const k = keyOf(p);
    const list = buckets.get(k);
    if (list) list.push(p);
    else buckets.set(k, [p]);
  }
  const close = (x: WallPiece, y: WallPiece) =>
    Math.abs(x.u0 - y.u0) <= tol && Math.abs(x.u1 - y.u1) <= tol && Math.abs(x.v0 - y.v0) <= tol && Math.abs(x.v1 - y.v1) <= tol && Math.abs(x.w0 - y.w0) <= tol && Math.abs(x.w1 - y.w1) <= tol;
  for (const p of pb) {
    let found = false;
    for (const du of [0, -1, 1]) {
      const list = buckets.get(keyOf(p, du));
      if (!list) continue;
      const i = list.findIndex((q) => close(p, q));
      if (i >= 0) {
        list.splice(i, 1);
        found = true;
        break;
      }
    }
    if (!found) return false;
  }
  return true;
}

/** Transformations qui amènent un mur sur le mur dessiné d'un type : d'abord sans miroir. */
function transforms(a: Wall, b: Wall): Array<Tf & { mirrored: boolean }> {
  const turn = a.facing === 'unknown' || b.facing === 'unknown';
  return [
    { mirror: false, flip: false, mirrored: false },
    ...(turn ? [{ mirror: true, flip: true, mirrored: false }] : []),
    { mirror: true, flip: false, mirrored: true },
    ...(turn ? [{ mirror: false, flip: true, mirrored: true }] : []),
  ];
}

/** Regroupe les murs en types (W1, W2… : façades d'abord, puis les plus nombreux, puis les plus longs). */
export function groupWalls(walls: Wall[]): WallType[] {
  const types: Array<{ rep: Wall; instances: WallInstance[] }> = [];
  for (const w of walls) {
    let placed = false;
    for (const t of types) {
      for (const tf of transforms(t.rep, w))
        if (sameLayout(t.rep, w, tf)) {
          t.instances.push({ wall: w, mirrored: tf.mirrored });
          placed = true;
          break;
        }
      if (placed) break;
    }
    if (!placed) types.push({ rep: w, instances: [{ wall: w, mirrored: false }] });
  }
  // le mur dessiné : la majorité (miroir ou non) ; s'il y a plus de murs en miroir, on dessine un de ceux-là
  for (const t of types) {
    const mirrored = t.instances.filter((i) => i.mirrored);
    if (mirrored.length * 2 > t.instances.length) {
      t.rep = mirrored[0].wall;
      t.instances = t.instances.map((i) => ({ ...i, mirrored: !i.mirrored }));
    }
  }
  const sorted = [...types].sort(
    (a, b) =>
      (a.rep.facing === 'inside' ? 0 : 1) - (b.rep.facing === 'inside' ? 0 : 1) ||
      b.instances.length - a.instances.length ||
      b.rep.L - a.rep.L ||
      b.rep.H - a.rep.H,
  );
  return sorted.map((t, i) => ({ mark: `W${i + 1}`, rep: t.rep, instances: t.instances }));
}

// ─── liste de débit ───

export const KIND_LABEL: Record<PieceKind, string> = {
  stud: 'Stud',
  plate: 'Plate',
  nogging: 'Nogging',
  lintel: 'Lintel',
  insulation: 'Insulation',
  membrane: 'Membrane',
  batten: 'Batten',
  board: 'Board',
  other: 'Part',
};

export const fmt = (v: number) => {
  const r = Math.round(v);
  return Math.abs(r) >= 1000 ? `${r < 0 ? '−' : ''}${Math.floor(Math.abs(r) / 1000)} ${String(Math.abs(r) % 1000).padStart(3, '0')}` : String(r);
};

export interface CutRow {
  pos: number;
  kind: PieceKind;
  label: string;
  /** nom dans le modèle, sans numéro de copie */
  name: string;
  /** section (pièce longue) ou épaisseur (panneau, isolant), mm */
  section: string;
  /** longueur (pièce longue) ou format L × l (panneau, isolant, membrane), mm */
  size: string;
  qty: number;
  /** dimensions triées (petite → grande), mm arrondis */
  dims: [number, number, number];
  /** surface d'une pièce (m²) : panneaux, isolant, membranes */
  area?: number;
}

const LINEAR: ReadonlySet<PieceKind> = new Set(['stud', 'plate', 'nogging', 'lintel', 'batten']);

/**
 * Dimensions d'une pièce, dans le sens où on la débite : montant = section × hauteur, pièce horizontale d'ossature =
 * section × longueur le long du mur, latte = section × longueur, isolant = épaisseur du mur × hauteur × largeur,
 * panneau = épaisseur × format, membrane = format.
 */
function describe(p: WallPiece): { dims: [number, number, number]; section: string; size: string; area?: number } {
  const r = (x: number) => Math.round(x);
  const du = r(p.u1 - p.u0);
  const dv = r(p.v1 - p.v0);
  const dw = r(p.w1 - p.w0);
  const sec = (a: number, b: number) => (a <= b ? `${fmt(a)} × ${fmt(b)}` : `${fmt(b)} × ${fmt(a)}`);
  switch (p.kind) {
    case 'stud':
      return { dims: [Math.min(du, dw), Math.max(du, dw), dv], section: sec(du, dw), size: fmt(dv) };
    case 'plate':
    case 'nogging':
    case 'lintel':
      return { dims: [Math.min(dv, dw), Math.max(dv, dw), du], section: sec(dv, dw), size: fmt(du) };
    case 'insulation':
      return { dims: [dw, du, dv], section: fmt(dw), size: `${fmt(dv)} × ${fmt(du)}`, area: (du * dv) / 1e6 };
    case 'membrane': {
      const [a, b] = [Math.max(du, dv), Math.min(du, dv)];
      return { dims: [0, b, a], section: '—', size: `${fmt(a)} × ${fmt(b)}`, area: (a * b) / 1e6 };
    }
    default: {
      const d = [du, dv, dw].sort((x, y) => x - y) as [number, number, number];
      if (p.kind === 'batten' || (p.kind === 'other' && d[2] >= 3 * d[1])) return { dims: d, section: sec(d[0], d[1]), size: fmt(d[2]) };
      return { dims: d, section: fmt(d[0]), size: `${fmt(d[2])} × ${fmt(d[1])}`, area: (d[1] * d[2]) / 1e6 };
    }
  }
}

/** Clé de regroupement de la liste de débit : l'isolant est regroupé par épaisseur (découpé à la pose, entre les pièces). */
function rowKey(p: WallPiece, d: ReturnType<typeof describe>): string {
  return p.kind === 'insulation' ? `insulation|${baseName(p.name)}|${d.dims[0]}` : `${p.kind}|${baseName(p.name)}|${d.dims.join('x')}`;
}

/** Numéro de position (liste de débit) de chaque pièce du mur. */
export function positionsOf(w: Wall): Map<string, number> {
  const byKey = new Map(cutList(w).map((r) => [r.key, r.pos]));
  const out = new Map<string, number>();
  for (const p of w.pieces) {
    const pos = byKey.get(rowKey(p, describe(p)));
    if (pos) out.set(p.nodeId, pos);
  }
  return out;
}

/**
 * Liste de débit d'un mur : pièces identiques (nature, nom, dimensions au mm) regroupées, numérotées 1, 2, 3… ; l'isolant
 * en une ligne par épaisseur (« à découper entre les pièces », surface totale).
 */
export function cutList(w: Wall): Array<CutRow & { key: string }> {
  const rows = new Map<string, Omit<CutRow, 'pos'> & { key: string; sum: number }>();
  for (const p of w.pieces) {
    const d = describe(p);
    const key = rowKey(p, d);
    const row = rows.get(key);
    if (row) {
      row.qty++;
      row.sum += d.area ?? 0;
      if (p.kind === 'insulation' && d.dims[1] * d.dims[2] > row.dims[1] * row.dims[2]) row.dims = d.dims;
    } else
      rows.set(key, { key, kind: p.kind, label: KIND_LABEL[p.kind], name: baseName(p.name), section: d.section, size: d.size, qty: 1, dims: d.dims, sum: d.area ?? 0, ...(d.area !== undefined ? { area: d.area } : {}) });
  }
  return [...rows.values()]
    .map(({ sum, ...r }) => (r.kind === 'insulation' ? { ...r, area: sum / r.qty, size: `cut to fit, ${sum.toFixed(2)} m²` } : r))
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || b.dims[2] - a.dims[2] || b.dims[1] - a.dims[1] || a.name.localeCompare(b.name))
    .map((r, i) => ({ ...r, pos: i + 1 }));
}

export interface MaterialTotal {
  kind: PieceKind;
  label: string;
  name: string;
  /** section (pièce longue) ou épaisseur (panneau, isolant) */
  section: string;
  /** nombre de pièces (tous les murs) */
  pieces: number;
  /** pièces longues : mètres linéaires ; panneaux, isolant, membranes : m² */
  metres?: number;
  area?: number;
  /** plus longue pièce (mm) ou plus grand format */
  largest: string;
}

/**
 * Quantités pour la commande (tous les murs : pièces par mur × nombre de murs de chaque type) : bois au mètre linéaire
 * par section, panneaux, isolant et membranes au m² par épaisseur. Les débits exacts sont sur la planche de chaque type.
 */
export function materialTotals(types: WallType[]): MaterialTotal[] {
  const rows = new Map<string, MaterialTotal & { big: number }>();
  for (const t of types) {
    const n = t.instances.length;
    for (const r of cutList(t.rep)) {
      const key = `${r.kind}|${r.name}|${r.section}`;
      const cur = rows.get(key) ?? { kind: r.kind, label: KIND_LABEL[r.kind], name: r.name, section: r.section, pieces: 0, largest: '', big: 0 };
      cur.pieces += r.qty * n;
      if (LINEAR.has(r.kind)) {
        cur.metres = (cur.metres ?? 0) + (r.dims[2] / 1000) * r.qty * n;
        if (r.dims[2] > cur.big) [cur.big, cur.largest] = [r.dims[2], fmt(r.dims[2])];
      } else {
        cur.area = (cur.area ?? 0) + (r.area ?? 0) * r.qty * n;
        const big = r.dims[1] * r.dims[2];
        if (big > cur.big) [cur.big, cur.largest] = [big, `${fmt(r.dims[2])} × ${fmt(r.dims[1])}`];
      }
      rows.set(key, cur);
    }
  }
  return [...rows.values()]
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.name.localeCompare(b.name) || a.section.localeCompare(b.section))
    .map(({ big, ...r }) => (void big, r));
}

// ─── couches ───

export interface Layer {
  w0: number;
  w1: number;
  text: string;
}

/** Couches du mur, du côté vu (w = T : intérieur pour une façade) vers l'autre côté. */
export function buildUp(w: Wall): Layer[] {
  const out: Layer[] = [];
  const inFrame = (p: WallPiece) => p.kind !== 'membrane' && p.w0 >= w.frame.w0 - 3 && p.w1 <= w.frame.w1 + 3;
  const frame = w.pieces.filter(inFrame);
  const studs = frame.filter((p) => p.kind === 'stud');
  const ins = frame.filter((p) => p.kind === 'insulation');
  const sec = studs.length ? describe(studs[0]) : null;
  const t = Math.round(w.frame.w1 - w.frame.w0);
  out.push({
    w0: w.frame.w0,
    w1: w.frame.w1,
    text: `Frame ${t} mm: studs ${sec?.section ?? '—'} (${baseName(studs[0]?.name ?? '')})${ins.length ? ` + insulation ${t} (${baseName(ins[0].name)})` : ''}`,
  });
  const outside = w.pieces.filter((p) => !inFrame(p));
  const groups = new Map<string, WallPiece[]>();
  for (const p of outside) {
    const k = `${p.kind}|${Math.round(p.w0)}|${Math.round(p.w1)}`;
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  for (const ps of groups.values()) {
    const p = ps[0];
    const th = Math.round(p.w1 - p.w0);
    const d = describe(p);
    const what =
      p.kind === 'membrane'
        ? 'membrane'
        : p.kind === 'batten'
          ? `battens ${d.section}`
          : p.kind === 'board'
            ? `board ${th} mm`
            : p.kind === 'insulation'
              ? `insulation ${th} mm`
              : `${KIND_LABEL[p.kind].toLowerCase()} ${th} mm`;
    out.push({ w0: p.w0, w1: p.w1, text: `${baseName(p.name)} — ${what}` });
  }
  // fusion des groupes à la même place (deux noms de lattes au même niveau…) puis tri du côté vu vers l'autre
  // du côté vu vers l'autre côté ; une membrane posée sur l'ossature passe avant elle
  return out.sort((a, b) => b.w1 - a.w1 || (b.w0 - a.w0));
}

/** Couches en une ligne (tableau des types) : « board 16 · battens 38 · membrane · frame 140 + insulation ». */
export function shortBuildUp(w: Wall): string {
  return buildUp(w)
    .map((l) => {
      const t = Math.round(l.w1 - l.w0);
      const text = l.text;
      if (text.startsWith('Frame')) return `frame ${t}${/insulation/.test(text) ? ' + insulation' : ''}`;
      const what = text.split(' — ')[1] ?? text;
      if (what.startsWith('battens')) return `battens ${t}`;
      return what;
    })
    .join(' · ');
}

// ─── repères des cotes ───

/** Centres des montants (le long du mur), triés, sans doublon. */
export function studAxes(w: Wall): number[] {
  const xs = w.pieces.filter((p) => p.kind === 'stud').map((p) => (p.u0 + p.u1) / 2);
  return uniq(xs, 1);
}

/** Hauteurs à coter : faces intérieures des lisses, centres des entretoises et linteaux. */
export function framingLevels(w: Wall): number[] {
  const fr = w.pieces.filter((p) => FRAMING.has(p.kind));
  if (!fr.length) return [];
  const v0 = Math.min(...fr.map((p) => p.v0));
  const v1 = Math.max(...fr.map((p) => p.v1));
  const out: number[] = [];
  for (const p of fr) {
    if (p.kind === 'plate') out.push(p.v0 - v0 < v1 - p.v1 ? p.v1 : p.v0);
    else if (p.kind === 'nogging' || p.kind === 'lintel') out.push((p.v0 + p.v1) / 2);
  }
  return uniq(out, 1);
}

/** Joints des panneaux d'un côté (bords le long du mur et en hauteur). */
export function boardJoints(w: Wall, side: 'a' | 'b'): { us: number[]; vs: number[] } {
  const boards = boardsOf(w, side).filter((p) => p.kind === 'board');
  // joints de quelques mm entre deux panneaux = un seul joint
  return { us: uniq(boards.flatMap((p) => [p.u0, p.u1]), 8), vs: uniq(boards.flatMap((p) => [p.v0, p.v1]), 8) };
}

/** Pièces hors ossature d'un côté (a = côté vu, w au-delà de l'ossature ; b = l'autre côté), sans les membranes. */
export function boardsOf(w: Wall, side: 'a' | 'b'): WallPiece[] {
  return w.pieces.filter((p) => p.kind !== 'membrane' && (side === 'a' ? p.w0 >= w.frame.w1 - 1 : p.w1 <= w.frame.w0 + 1));
}

/** Hauteur de la coupe horizontale : au milieu du plus grand intervalle sans pièce horizontale (lisse, entretoise, latte). */
export function sectionHeight(w: Wall): number {
  const hor = w.pieces.filter((p) => p.kind === 'plate' || p.kind === 'nogging' || p.kind === 'lintel' || p.kind === 'batten').map((p) => [p.v0, p.v1] as [number, number]);
  const studs = w.pieces.filter((p) => p.kind === 'stud');
  const lo = studs.length ? Math.min(...studs.map((p) => p.v0)) : 0;
  const hi = studs.length ? Math.max(...studs.map((p) => p.v1)) : w.H;
  const busy = hor.sort((a, b) => a[0] - b[0]);
  let best = { a: lo, b: hi, len: -1 };
  let cur = lo;
  for (const [a, b] of busy) {
    if (a > cur && Math.min(a, hi) - cur > best.len) best = { a: cur, b: Math.min(a, hi), len: Math.min(a, hi) - cur };
    cur = Math.max(cur, b);
  }
  if (hi - cur > best.len) best = { a: cur, b: hi, len: hi - cur };
  return (best.a + best.b) / 2;
}

/** Pièces coupées par la coupe horizontale à la hauteur v. */
export function cutBy(w: Wall, v: number): WallPiece[] {
  return w.pieces.filter((p) => p.v0 < v - 0.5 && p.v1 > v + 0.5);
}

/** Bords des couches dans l'épaisseur (w), triés. */
export function layerEdges(w: Wall): number[] {
  const edges = w.pieces.filter((p) => !FRAMING.has(p.kind)).flatMap((p) => (p.kind === 'membrane' ? [] : [p.w0, p.w1]));
  return uniq([0, w.T, w.frame.w0, w.frame.w1, ...edges], 2);
}

function uniq(values: number[], tol: number): number[] {
  const s = [...values].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of s) if (!out.length || v - out[out.length - 1] > tol) out.push(v);
  return out;
}

/** Centre du mur, en haut (monde) : ancre du repère W1 sur le plan de repérage. */
export function wallTop(w: Wall): V3 {
  return wallToWorld(w, [w.L / 2, w.H, w.frame.w0 + (w.frame.w1 - w.frame.w0) / 2]);
}
