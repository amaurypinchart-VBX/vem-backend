// Murs à ossature dessinés pièce par pièce (montants, lisses, entretoises, isolant, membrane, lattage, panneaux) :
// lecture pure des pièces d'un groupe du modèle (« portée »), découpage en murs plans et en panneaux, repère propre de
// chaque mur et nature de chaque pièce. Les points arrivent en coordonnées monde (mm, Y en haut) : measure.ts les lit
// dans la scène three. Plans de fabrication par type de mur : group.ts (types identiques) et sheets.ts (planches).
//
// Repère d'un mur : u = le long du mur (vers la droite pour celui qui le regarde), v = vertical (Y monde), w = normale
// vers celui qui regarde ; pour un mur de façade, w va vers l'intérieur de la Viewbox (élévations « vues de
// l'intérieur »). Origine = coin bas-gauche-arrière de toutes ses pièces : u ∈ [0, L], v ∈ [0, H], w ∈ [0, T].

export type V3 = [number, number, number];

export type PieceKind = 'stud' | 'plate' | 'nogging' | 'lintel' | 'insulation' | 'membrane' | 'batten' | 'board' | 'other';

/** Ordre des natures (liste de débit, couches). */
export const KIND_ORDER: PieceKind[] = ['stud', 'plate', 'nogging', 'lintel', 'insulation', 'membrane', 'batten', 'board', 'other'];

/** Ossature (dessinée sur l'élévation « FRAMING », cotée). */
export const FRAMING: ReadonlySet<PieceKind> = new Set(['stud', 'plate', 'nogging', 'lintel']);

export interface PieceInput {
  nodeId: string;
  /** nom dans le modèle (« Montant_38x140 ») */
  name: string;
  /** matières (« BERN_laine ») : indice de la nature quand le nom n'en dit rien */
  materials?: string[];
  /** points monde (mm), à plat x, y, z… (les sommets de ses triangles) */
  points: ArrayLike<number>;
}

/** Viewbox à laquelle la portée est rattachée, en plan (x, z monde) : dit où est l'intérieur d'un mur de façade. */
export interface ModulePlan {
  id: string;
  center: [number, number];
  /** axe long (unitaire, plan x z) ; l'autre axe est sa perpendiculaire */
  axis: [number, number];
  halfLong: number;
  halfShort: number;
}

export interface ScopeInput {
  /** nœud du groupe dans le modèle */
  id: string;
  name: string;
  /** chemin lisible (« ENVELOPPE / Ouest / VB20 ») */
  path: string;
  moduleId: string | null;
  module?: ModulePlan;
  pieces: PieceInput[];
}

export interface WallPiece {
  nodeId: string;
  name: string;
  kind: PieceKind;
  /** boîte dans le repère du mur (mm) */
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  w0: number;
  w1: number;
}

export interface Wall {
  id: string;
  scopeId: string;
  /** « VB20 », « Cabines_R3 2 », « Separation_couloir — panneau 3 » */
  name: string;
  path: string;
  moduleId: string | null;
  /** w va vers l'intérieur de la Viewbox (façade) ; sinon côté A pris au hasard */
  facing: 'inside' | 'unknown';
  /** repère monde : point (0, 0, 0) du mur et ses axes unitaires */
  origin: V3;
  u: V3;
  v: V3;
  w: V3;
  L: number;
  H: number;
  T: number;
  /** bande de l'ossature dans l'épaisseur (w) */
  frame: { w0: number; w1: number };
  pieces: WallPiece[];
}

export interface ScopeResult {
  walls: Wall[];
  /** pièces de la portée qui ne sont dans aucun mur (porte, meuble rangé dans le groupe…) */
  unassigned: Array<{ nodeId: string; name: string }>;
}

// ─── nature d'une pièce d'après son nom ou sa matière ───

const strip = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase();

const NAME_RULES: Array<[PieceKind, RegExp]> = [
  ['membrane', /PARE.?VAPEUR|PARE.?PLUIE|MEMBRAN|FOLIE|FILM|VOILE|DAMPF|VAPOU?R|BREATHER|WINDPAPIER|FREIN.?VAPEUR/],
  ['insulation', /LAINE|ISOL|INSUL|WOOL|DAEMM|DAMM|\bPIR\b|\bEPS\b|\bXPS\b|POLYSTYR|STEINWOLLE|GLASWOLLE|FIBRE.?DE.?BOIS/],
  ['lintel', /LINTEAU|LINTEL|HEADER|STURZ/],
  ['stud', /MONTANT|STUD|POTELET|STAENDER|STANDER|STIEL/],
  ['plate', /LISSE|SABLIERE|SCHWELLE|RAEHM|TOP.?PLATE|BOTTOM.?PLATE|SOLE.?PLATE/],
  ['nogging', /ENTRETOISE|NOGGING|NOGGIN|BLOCKING|RIEGEL/],
  ['batten', /LATTAGE|LATTE|LITEAU|BATTEN|TASSEAU|KONTERLATT/],
  ['board', /MDF|OSB|PANNEAU|PLAQUE|BOARD|PLYWOOD|CONTREPLAQ|MULTIPLEX|BA13|PLACO|GYPS|FERMACELL|HPL|PLATTE|PANEL|CHANT|BARDAGE|CLADDING|BEKLEIDUNG|PAREMENT|LAMBRIS|\bLAMES?\b|LAME[_ -]|LAMELLE|SLAT/],
];

/** Nature suggérée par le nom (puis la matière) ; null = rien de reconnu. */
export function kindHint(name: string, materials: string[] = []): PieceKind | null {
  const n = strip(name);
  for (const [k, re] of NAME_RULES) if (re.test(n)) return k;
  for (const m of materials) {
    const s = strip(m);
    for (const [k, re] of NAME_RULES) if (re.test(s)) return k;
  }
  return null;
}

/** Nom sans le numéro de copie (« MDF_HPL_chants_blancs_3 » → « MDF_HPL_chants_blancs »). */
export function baseName(name: string): string {
  return name.replace(/(#\d+|[_ -]+\d+)$/, '').trim() || name;
}

// ─── repère de la portée : rectangle d'aire minimale de toutes les pièces en plan ───

/** Angle (rad, dans [0, π/2[) des axes du rectangle d'aire minimale qui contient ces points (x, z). */
export function planAngle(xs: number[], zs: number[]): number {
  const pts = xs.map((x, i) => [x, zs[i]] as [number, number]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return 0;
  const crossZ = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Array<[number, number]> = [];
  for (const p of pts) {
    while (lower.length >= 2 && crossZ(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Array<[number, number]> = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && crossZ(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  const hull = [...lower.slice(0, -1), ...upper.slice(0, -1)];
  let best = { area: Infinity, angle: 0 };
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (const p of hull) {
      const u = p[0] * c + p[1] * s;
      const v = -p[0] * s + p[1] * c;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (area < best.area - 1e-6) best = { area, angle: ang };
  }
  let a = best.angle % (Math.PI / 2);
  if (a < 0) a += Math.PI / 2;
  // un mur d'aplomb sur les axes : angle exactement nul (pas de bruit de calcul dans les cotes)
  if (a < 1e-4 || Math.PI / 2 - a < 1e-4) a = 0;
  return a;
}

interface Box {
  a0: number;
  a1: number;
  b0: number;
  b1: number;
  y0: number;
  y1: number;
}

interface Piece {
  input: PieceInput;
  box: Box;
  hint: PieceKind | null;
}

function boxIn(points: ArrayLike<number>, c: number, s: number): Box {
  const b: Box = { a0: Infinity, a1: -Infinity, b0: Infinity, b1: -Infinity, y0: Infinity, y1: -Infinity };
  for (let i = 0; i + 2 < points.length; i += 3) {
    const x = points[i];
    const y = points[i + 1];
    const z = points[i + 2];
    const a = x * c + z * s;
    const bb = -x * s + z * c;
    if (a < b.a0) b.a0 = a;
    if (a > b.a1) b.a1 = a;
    if (bb < b.b0) b.b0 = bb;
    if (bb > b.b1) b.b1 = bb;
    if (y < b.y0) b.y0 = y;
    if (y > b.y1) b.y1 = y;
  }
  return b;
}

/** Montant d'après la géométrie : pièce verticale élancée de petite section. */
function studLike(b: Box): boolean {
  const da = b.a1 - b.a0;
  const db = b.b1 - b.b0;
  const dy = b.y1 - b.y0;
  return dy >= 2.5 * Math.max(da, db) && Math.min(da, db) >= 20 && Math.max(da, db) <= 300 && dy >= 250;
}

function isStud(p: Piece): boolean {
  if (p.hint === 'stud') return studLike(p.box);
  if (p.hint) return false;
  const b = p.box;
  return studLike(b) && b.y1 - b.y0 >= 900 && b.y1 - b.y0 >= 6 * Math.max(b.a1 - b.a0, b.b1 - b.b0);
}

/** Axe de la normale d'un montant : celui de sa plus grande dimension de section (son épaisseur de mur). */
function studNormal(b: Box): 'a' | 'b' | null {
  const da = b.a1 - b.a0;
  const db = b.b1 - b.b0;
  if (da > db + 3) return 'a';
  if (db > da + 3) return 'b';
  return null;
}

interface Plane {
  axis: 'a' | 'b';
  n0: number;
  n1: number;
  t0: number;
  t1: number;
  y0: number;
  y1: number;
  members: Piece[];
}

/** Épaisseur de couches qu'on cherche de part et d'autre de l'ossature (membranes, lattage, panneaux, isolant). */
export const LAYER_REACH = 150;

const along = (p: Piece, axis: 'a' | 'b'): [number, number] => (axis === 'a' ? [p.box.b0, p.box.b1] : [p.box.a0, p.box.a1]);
const across = (p: Piece, axis: 'a' | 'b'): [number, number] => (axis === 'a' ? [p.box.a0, p.box.a1] : [p.box.b0, p.box.b1]);

function planesOf(studs: Piece[]): Plane[] {
  const out: Plane[] = [];
  for (const axis of ['a', 'b'] as const) {
    const list = studs.filter((p) => studNormal(p.box) === axis).sort((x, y) => across(x, axis)[0] - across(y, axis)[0]);
    let cur: Plane | null = null;
    for (const p of list) {
      const [n0, n1] = across(p, axis);
      const [t0, t1] = along(p, axis);
      if (cur && n0 <= cur.n1 + 3) {
        cur.n1 = Math.max(cur.n1, n1);
        cur.t0 = Math.min(cur.t0, t0);
        cur.t1 = Math.max(cur.t1, t1);
        cur.y0 = Math.min(cur.y0, p.box.y0);
        cur.y1 = Math.max(cur.y1, p.box.y1);
        cur.members.push(p);
      } else {
        cur = { axis, n0, n1, t0, t1, y0: p.box.y0, y1: p.box.y1, members: [p] };
        out.push(cur);
      }
    }
  }
  return out.filter((pl) => pl.members.length >= 2);
}

/** Plan d'ossature le plus probable d'une pièce (null = hors de tout mur). */
function planeFor(p: Piece, planes: Plane[]): Plane | null {
  let best: { pl: Plane; score: number } | null = null;
  for (const pl of planes) {
    const [pn0, pn1] = across(p, pl.axis);
    const [pa0, pa1] = along(p, pl.axis);
    const thick = pl.n1 - pl.n0;
    if (pn1 - pn0 > thick + 2 * LAYER_REACH) continue;
    if (pn1 < pl.n0 - LAYER_REACH || pn0 > pl.n1 + LAYER_REACH) continue;
    if (p.box.y1 < pl.y0 - 400 || p.box.y0 > pl.y1 + 400) continue;
    const ov = Math.min(pa1, pl.t1 + 250) - Math.max(pa0, pl.t0 - 250);
    if (ov <= 0 || ov < Math.min(20, (pa1 - pa0) * 0.5)) continue;
    const dist = Math.abs((pn0 + pn1) / 2 - (pl.n0 + pl.n1) / 2);
    const score = Math.min(ov, pl.t1 - pl.t0) - dist;
    if (!best || score > best.score) best = { pl, score };
  }
  return best?.pl ?? null;
}

const addScaled = (o: V3, d: V3, k: number): V3 => [o[0] + d[0] * k, o[1] + d[1] * k, o[2] + d[2] * k];
export const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Point monde d'un point du repère du mur. */
export function wallToWorld(w: Pick<Wall, 'origin' | 'u' | 'v' | 'w'>, p: [number, number, number]): V3 {
  return addScaled(addScaled(addScaled(w.origin, w.u, p[0]), w.v, p[1]), w.w, p[2]);
}

/** Sens de w vers l'intérieur de la Viewbox : +1 / −1 selon la normale n, 0 si le mur n'est pas sur un bord de la box. */
export function insideSign(mod: ModulePlan | undefined, n: [number, number], c: [number, number]): 1 | -1 | 0 {
  if (!mod) return 0;
  const perp: [number, number] = [-mod.axis[1], mod.axis[0]];
  const along = Math.abs(n[0] * mod.axis[0] + n[1] * mod.axis[1]) > 0.9;
  const acrossOk = Math.abs(n[0] * perp[0] + n[1] * perp[1]) > 0.9;
  if (!along && !acrossOk) return 0;
  const ax = along ? mod.axis : perp;
  const half = along ? mod.halfLong : mod.halfShort;
  const d = (c[0] - mod.center[0]) * ax[0] + (c[1] - mod.center[1]) * ax[1];
  if (Math.abs(Math.abs(d) - half) > 400) return 0;
  // vers l'intérieur = vers le centre de la box
  const inward: [number, number] = [-Math.sign(d) * ax[0], -Math.sign(d) * ax[1]];
  return inward[0] * n[0] + inward[1] * n[1] > 0 ? 1 : -1;
}

/** Nature finale d'une pièce dans son mur (bande d'ossature et hauteur de l'ossature connues). */
export function finalKind(hint: PieceKind | null, p: Omit<WallPiece, 'kind' | 'nodeId' | 'name'>, band: { w0: number; w1: number }, framing: { v0: number; v1: number; length: number }): PieceKind {
  const du = p.u1 - p.u0;
  const dv = p.v1 - p.v0;
  const dw = p.w1 - p.w0;
  const dims = [du, dv, dw].sort((a, b) => a - b);
  const inBand = p.w0 >= band.w0 - 3 && p.w1 <= band.w1 + 3;
  const vertical = dv >= Math.max(du, dw);
  const elongated = dims[2] >= 3 * dims[1];
  const thin = dims[0] <= 40 && dims[1] >= 2 * dims[0];
  const horizontalFraming = () => {
    if (hint === 'plate') return 'plate';
    const nearEdge = p.v0 <= framing.v0 + 60 || p.v1 >= framing.v1 - 60;
    return nearEdge && du >= 0.5 * framing.length ? 'plate' : 'nogging';
  };
  if (dims[0] <= 3 && hint !== 'board') return 'membrane';
  if (hint === 'membrane') return thin ? 'board' : 'other';
  if (hint === 'insulation') return 'insulation';
  if (hint === 'board' && thin) return 'board';
  if (hint === 'lintel') return 'lintel';
  if (hint === 'stud' && vertical) return 'stud';
  if (hint === 'batten') return 'batten';
  if (hint === 'plate' && inBand) return 'plate';
  if (hint === 'nogging' && inBand) return 'nogging';
  if (hint === 'stud' && inBand) return horizontalFraming();
  // d'après la géométrie seule
  if (inBand && elongated && dims[1] <= 300) return vertical ? 'stud' : horizontalFraming();
  if (!inBand && elongated && dims[1] <= 80) return 'batten';
  if (thin) return 'board';
  if (inBand) return 'insulation';
  return 'other';
}

/** Coupes en panneaux le long d'un mur : là où aucune pièce d'ossature horizontale ni aucun montant ne passe. */
export function panelCuts(framing: Array<{ kind: PieceKind; u0: number; u1: number }>): Array<[number, number]> {
  const studs = framing.filter((p) => p.kind === 'stud');
  if (studs.length < 2) return [];
  const crossing = (c: number) => framing.some((p) => p.u0 < c - 1 && p.u1 > c + 1);
  const ends = [...new Set(framing.flatMap((p) => [p.u0, p.u1]).map((x) => Math.round(x * 10) / 10))].sort((a, b) => a - b);
  const cuts = ends.filter((c) => !crossing(c));
  // panneaux = intervalles entre deux coupes qui portent au moins deux montants
  const out: Array<[number, number]> = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [a, b] = [cuts[i], cuts[i + 1]];
    const n = studs.filter((s) => (s.u0 + s.u1) / 2 > a && (s.u0 + s.u1) / 2 < b).length;
    if (n >= 2) out.push([a, b]);
  }
  return out;
}

/** Murs d'une portée : plans d'ossature (montants), pièces rangées dans leur plan, panneaux, repère et natures. */
export function analyzeScope(scope: ScopeInput): ScopeResult {
  const xs: number[] = [];
  const zs: number[] = [];
  for (const p of scope.pieces)
    for (let i = 0; i + 2 < p.points.length; i += 3 * 4) {
      xs.push(p.points[i]);
      zs.push(p.points[i + 2]);
    }
  // les coins de chaque pièce suffisent pour l'angle (échantillon d'un sommet sur quatre, plus le dernier)
  for (const p of scope.pieces) {
    const n = p.points.length;
    if (n >= 3) {
      xs.push(p.points[n - 3]);
      zs.push(p.points[n - 1]);
    }
  }
  const angle = planAngle(xs, zs);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const A: V3 = [c, 0, s];
  const B: V3 = [-s, 0, c];
  const pieces: Piece[] = scope.pieces.filter((p) => p.points.length >= 9).map((input) => ({ input, box: boxIn(input.points, c, s), hint: kindHint(input.name, input.materials) }));
  const studs = pieces.filter(isStud);
  const planes = planesOf(studs);
  const inPlane = new Map<Plane, Piece[]>(planes.map((pl) => [pl, [...pl.members]]));
  const unassigned: ScopeResult['unassigned'] = [];
  const member = new Set(planes.flatMap((pl) => pl.members));
  for (const p of pieces) {
    if (member.has(p)) continue;
    const pl = planeFor(p, planes);
    if (pl) inPlane.get(pl)!.push(p);
    else unassigned.push({ nodeId: p.input.nodeId, name: p.input.name });
  }
  const walls: Wall[] = [];
  planes.forEach((pl, pi) => {
    const N: V3 = pl.axis === 'a' ? A : B;
    // intérieur : w vers le centre de la Viewbox quand le mur est sur un de ses bords
    const ps = inPlane.get(pl)!;
    const t = (pl.t0 + pl.t1) / 2;
    const n = (pl.n0 + pl.n1) / 2;
    // centre du plan en monde (x, z)
    const cx = pl.axis === 'a' ? n * c - t * s : t * c - n * s;
    const cz = pl.axis === 'a' ? n * s + t * c : t * s + n * c;
    const sign = insideSign(scope.module, [N[0], N[2]], [cx, cz]);
    const W: V3 = sign < 0 ? [-N[0], 0, -N[2]] : N;
    const U: V3 = [W[2], 0, -W[0]];
    const Vv: V3 = [0, 1, 0];
    // composantes de U et W sur A et B (±1 ou 0)
    const range = (p: Piece, vec: V3): [number, number] => {
      const ka = Math.round(dot3(vec, A));
      const kb = Math.round(dot3(vec, B));
      const r = ka ? [ka * p.box.a0, ka * p.box.a1] : [kb * p.box.b0, kb * p.box.b1];
      return [Math.min(r[0], r[1]), Math.max(r[0], r[1])];
    };
    const raw = ps.map((p) => {
      const [u0, u1] = range(p, U);
      const [w0, w1] = range(p, W);
      return { p, u0, u1, v0: p.box.y0, v1: p.box.y1, w0, w1 };
    });
    // ossature provisoire (pour les coupes en panneaux) : montants + pièces d'ossature horizontales nommées ou dans la bande
    const studSet = new Set(pl.members);
    const bandW = (() => {
      const ws = raw.filter((r) => studSet.has(r.p));
      return { w0: Math.min(...ws.map((r) => r.w0)), w1: Math.max(...ws.map((r) => r.w1)) };
    })();
    const provisional = raw.map((r) => {
      if (studSet.has(r.p)) return { r, kind: 'stud' as PieceKind };
      const inBand = r.w0 >= bandW.w0 - 3 && r.w1 <= bandW.w1 + 3;
      const du = r.u1 - r.u0;
      const dv = r.v1 - r.v0;
      const horizontal = du > dv && inBand && dv <= 300;
      const named = r.p.hint === 'plate' || r.p.hint === 'nogging' || r.p.hint === 'lintel';
      return { r, kind: (horizontal && (named || !r.p.hint) ? 'plate' : 'other') as PieceKind };
    });
    const framingLike = provisional.filter((x) => x.kind === 'stud' || x.kind === 'plate').map((x) => ({ kind: x.kind, u0: x.r.u0, u1: x.r.u1 }));
    let panels = panelCuts(framingLike);
    if (panels.length <= 1) panels = [[-Infinity, Infinity]];
    const groups: Array<typeof raw> = panels.map(() => []);
    for (const r of raw) {
      const mid = (r.u0 + r.u1) / 2;
      let k = panels.findIndex(([a, b]) => mid >= a && mid <= b);
      if (k < 0) {
        // dans un vide entre deux panneaux : le plus proche
        let bestD = Infinity;
        panels.forEach(([a, b], i) => {
          const d = mid < a ? a - mid : mid - b;
          if (d < bestD) {
            bestD = d;
            k = i;
          }
        });
      }
      groups[k].push(r);
    }
    groups.forEach((g, gi) => {
      if (!g.some((r) => studSet.has(r.p))) return;
      const u0 = Math.min(...g.map((r) => r.u0));
      const v0 = Math.min(...g.map((r) => r.v0));
      const w0 = Math.min(...g.map((r) => r.w0));
      const L = Math.max(...g.map((r) => r.u1)) - u0;
      const H = Math.max(...g.map((r) => r.v1)) - v0;
      const T = Math.max(...g.map((r) => r.w1)) - w0;
      const studsHere = g.filter((r) => studSet.has(r.p));
      const band = { w0: Math.min(...studsHere.map((r) => r.w0)) - w0, w1: Math.max(...studsHere.map((r) => r.w1)) - w0 };
      const local = g.map((r) => ({ r, u0: r.u0 - u0, u1: r.u1 - u0, v0: r.v0 - v0, v1: r.v1 - v0, w0: r.w0 - w0, w1: r.w1 - w0 }));
      const fr = local.filter((x) => studSet.has(x.r.p));
      const framing = { v0: Math.min(...fr.map((x) => x.v0)), v1: Math.max(...fr.map((x) => x.v1)), length: Math.max(...fr.map((x) => x.u1)) - Math.min(...fr.map((x) => x.u0)) };
      // la hauteur de l'ossature comprend les lisses : on l'élargit aux pièces d'ossature horizontales de la bande
      for (const x of local) {
        const inBand = x.w0 >= band.w0 - 3 && x.w1 <= band.w1 + 3;
        if (inBand && x.u1 - x.u0 > x.v1 - x.v0 && x.v1 - x.v0 <= 300 && (x.r.p.hint === 'plate' || !x.r.p.hint)) {
          framing.v0 = Math.min(framing.v0, x.v0);
          framing.v1 = Math.max(framing.v1, x.v1);
        }
      }
      const out: WallPiece[] = local.map((x) => ({
        nodeId: x.r.p.input.nodeId,
        name: x.r.p.input.name,
        kind: studSet.has(x.r.p) ? 'stud' : finalKind(x.r.p.hint, x, band, framing),
        u0: x.u0,
        u1: x.u1,
        v0: x.v0,
        v1: x.v1,
        w0: x.w0,
        w1: x.w1,
      }));
      const origin = addScaled(addScaled(addScaled([0, 0, 0], U, u0), Vv, v0), W, w0);
      const name = scope.name + (planes.length > 1 ? ` ${pi + 1}` : '') + (groups.length > 1 ? ` — panel ${gi + 1}` : '');
      walls.push({
        id: `${scope.id}#${pi}.${gi}`,
        scopeId: scope.id,
        name,
        path: scope.path,
        moduleId: scope.moduleId,
        facing: sign ? 'inside' : 'unknown',
        origin,
        u: U,
        v: Vv,
        w: W,
        L,
        H,
        T,
        frame: band,
        pieces: out,
      });
    });
  });
  return { walls, unassigned };
}
