// Enveloppe thermique d'une installation de Viewbox, tirée de la topologie (loading/topology : box, côtés extérieurs,
// jonctions, éléments de façade) : surfaces de murs / toitures / planchers / portes / vitrages en dimensions
// extérieures, et longueurs de chaque type de pont thermique linéaire (jonctions de box en façade, angles sortants et
// rentrants, rives haute et basse, jonctions de toiture et de plancher entre box, entre niveaux, pose des portes).
// Une box chauffée contre une box chauffée : pas de perte (spec § 7.1). Pur, plan = (x, z) monde en mm.
import '../../core/clipperFix';
import { Clipper, FillRule, Paths64 } from 'clipper2-js';
import type { FacadeElement, Topology } from '../../loading/topology/types';
import type { JunctionClass } from './presets';

type P2 = [number, number];

export type EnvelopeElement = 'wall' | 'roof' | 'floor' | 'door' | 'glazing';
export type BridgeClass = JunctionClass | 'stack-edge' | 'door-install';

export interface EnvelopeSurface {
  id: string;
  element: EnvelopeElement;
  moduleId: string;
  sideId?: string;
  /** m² */
  area: number;
  label: string;
  /** portes / vitrages : largeur et hauteur (mm), d'où vient la hauteur */
  width?: number;
  height?: number;
  heightFrom?: 'modele' | 'defaut';
  /** chauffé de l'autre côté ⇒ facteur b (box non chauffée voisine) */
  b?: number;
}

export interface EnvelopeBridge {
  id: string;
  cls: BridgeClass;
  /** m */
  length: number;
  modules: string[];
  label: string;
  /** point en plan pour le dessin */
  at: P2;
  /** segment en plan (jonctions de toiture / plancher, rives) */
  segment?: [P2, P2];
}

export interface EnvelopeLoop {
  level: number;
  kind: 'rive-haute' | 'rive-basse' | 'niveau';
  loop: P2[];
  perimeter: number;
}

/**
 * Partie d'une façade (un côté de box), pour le dessin (A. Pinchart 30.11.2026 : « qu'on voie les murs ou les
 * fenêtres, ou les endroits ouverts, ou les murs avec une fenêtre dedans, ou des fenêtres complètes ») :
 * mur = panneau de mur du modèle ; vitre = vitrage toute hauteur ; fenetre = mur avec une fenêtre dedans (vitrage plus
 * bas que la box, ou posé sur un mur) ; porte ; ouvert = rien dans le modèle, fermé par la paroi type de l'étude ;
 * box = contre une autre box (pas de perte ; `unheated` = box non chauffée, avec le facteur b).
 */
export type FacadePartKind = 'mur' | 'vitre' | 'fenetre' | 'porte' | 'ouvert' | 'box';
export interface FacadePart {
  kind: FacadePartKind;
  /** le long du côté (mm depuis a) */
  start: number;
  end: number;
  /** hauteur depuis le bas de la box (mm) : la fenêtre ou la porte ; 0 → hauteur de la box sinon */
  z0: number;
  z1: number;
  nodeId?: string;
  /** box voisine (partie « box ») */
  other?: string;
  unheated?: boolean;
}
export interface Facade {
  /** id du côté (« VBX-01:+x ») */
  id: string;
  moduleId: string;
  level: number;
  kind: 'long' | 'short';
  /** avant / arriere / gauche / droite */
  label: string;
  a: P2;
  b: P2;
  normal: P2;
  /** mm */
  length: number;
  height: number;
  /** bas et haut de la box (mm, repère du modèle) : élévations sur plusieurs niveaux */
  y: [number, number];
  parts: FacadePart[];
}

export interface Envelope {
  /** côtés des box chauffées qui donnent au moins en partie dehors, découpés en parties (dessin) */
  facades: Facade[];
  surfaces: EnvelopeSurface[];
  bridges: EnvelopeBridge[];
  loops: EnvelopeLoop[];
  totals: Record<EnvelopeElement, number> & { total: number };
  lengths: Partial<Record<BridgeClass, number>>;
  /** `ground` = box chauffées posées au sol (rien dessous) : leurs pieds */
  counts: { modules: number; levels: number; doors: number; facadeJunctions: number; outerCorners: number; innerCorners: number; ground?: number };
  warnings: string[];
}

export interface EnvelopeOptions {
  /** hauteur d'un élément de façade (mm) d'après le modèle */
  elementHeight?: (nodeId: string) => number | undefined;
  /** box non chauffées (leurs parois vers une box chauffée comptent avec b) */
  unheated?: ReadonlySet<string>;
  /** facteur b d'une paroi vers une box non chauffée (EN ISO 13789) */
  bUnheated?: number;
  /** hauteur d'une porte quand le modèle ne la donne pas (mm) */
  defaultDoorHeight?: number;
  /** hauteur occupée par un élément de façade (y bas, y haut, mm, repère du modèle), pour le dessin des façades */
  elementSpan?: (nodeId: string) => [number, number] | undefined;
  /**
   * box posée sur une box : vide entre les deux fermé sur le pourtour (défaut : toiture du bas et plancher du haut
   * intérieurs, jonction entre niveaux) ou ouvert à l'air extérieur (toiture du bas et plancher du haut extérieurs,
   * rive haute en bas et rive basse en haut)
   */
  stackGap?: 'closed' | 'open';
}

const GAP = 60; // écart toléré entre box jointives pour l'union du contour (mm)
const DOOR_H = 2200;
/** bout de jonction de box à moins de cette distance d'un angle rentrant = l'angle rentrant (mm) */
const CORNER_JUNCTION = 150;

const len = (a: P2, b: P2) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const polyArea = (p: P2[]) => Math.abs(p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0)) / 2;
const signedArea = (p: P2[]) => p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0) / 2;
const perimeter = (p: P2[]) => p.reduce((s, a, i) => s + len(a, p[(i + 1) % p.length]), 0);

/** Point dans un polygone convexe (sens quelconque), avec tolérance (mm, > 0 = un peu dedans exigé). */
function inConvex(p: P2, c: P2[], tol = 0): boolean {
  const sgn = Math.sign(signedArea(c)) || 1;
  for (let i = 0; i < c.length; i++) {
    const a = c[i];
    const b = c[(i + 1) % c.length];
    const l = len(a, b) || 1;
    const cross = (sgn * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]))) / l;
    if (cross < tol) return false;
  }
  return true;
}

/** Intersection de deux polygones convexes (Sutherland–Hodgman), aire en mm². */
function convexOverlapArea(a: P2[], b: P2[]): number {
  let out = signedArea(a) < 0 ? [...a].reverse() : [...a];
  const clip = signedArea(b) < 0 ? [...b].reverse() : b;
  for (let i = 0; i < clip.length && out.length; i++) {
    const c0 = clip[i];
    const c1 = clip[(i + 1) % clip.length];
    const side = (p: P2) => (c1[0] - c0[0]) * (p[1] - c0[1]) - (c1[1] - c0[1]) * (p[0] - c0[0]);
    const inp = out;
    out = [];
    for (let k = 0; k < inp.length; k++) {
      const p = inp[k];
      const q = inp[(k + 1) % inp.length];
      const sp = side(p);
      const sq = side(q);
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) {
        const t = sp / (sp - sq);
        out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
    }
  }
  return out.length >= 3 ? polyArea(out) : 0;
}

function toPaths(polys: P2[][]): Paths64 {
  const out = new Paths64();
  for (const p of polys) {
    const q = signedArea(p) < 0 ? [...p].reverse() : p;
    if (q.length >= 3) out.push(Clipper.makePath(q.flatMap((a) => [Math.round(a[0]), Math.round(a[1])])));
  }
  return out;
}

/** Retire les sommets alignés (écart < 2 mm) et les sommets doubles. */
function simplify(loop: P2[]): P2[] {
  let pts = loop.filter((p, i) => len(p, loop[(i + 1) % loop.length]) > 1);
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length];
      const b = pts[i];
      const c = pts[(i + 1) % pts.length];
      const d = Math.abs((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / (len(a, c) || 1);
      if (d < 2) {
        pts = pts.filter((_, k) => k !== i);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

/** Décalage d'un contour (raccords à onglet), d > 0 vers l'extérieur du contour. */
function offsetLoop(loop: P2[], d: number): P2[] {
  const s = Math.sign(signedArea(loop)) || 1;
  const n = loop.length;
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const a = loop[(i + n - 1) % n];
    const b = loop[i];
    const c = loop[(i + 1) % n];
    // normales sortantes des deux arêtes (contour CCW : à droite du sens de parcours)
    const n1 = norm([(b[1] - a[1]) * s, -(b[0] - a[0]) * s]);
    const n2 = norm([(c[1] - b[1]) * s, -(c[0] - b[0]) * s]);
    const k = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    const f = k > 0.1 ? d / k : d;
    out.push([b[0] + (n1[0] + n2[0]) * f, b[1] + (n1[1] + n2[1]) * f]);
  }
  return out;
}
function norm(v: P2): P2 {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
}

/** Contours de l'union de polygones (jeux ≤ 60 mm fermés), copiés, simplifiés ; trou = aire négative. */
export function unionContours(polys: P2[][]): Array<{ loop: P2[]; hole: boolean }> {
  if (!polys.length) return [];
  const grown = toPaths(polys.map((p) => offsetLoop(p, GAP / 2)));
  const u = Clipper.Union(grown, undefined, FillRule.NonZero);
  const out: Array<{ loop: P2[]; hole: boolean }> = [];
  for (const path of u) {
    const raw = simplify(path.map((pt) => [Number(pt.x), Number(pt.y)] as P2));
    if (raw.length < 3) continue;
    const hole = signedArea(raw) < 0;
    // retour à la taille réelle : un trou s'agrandit, un contour extérieur rétrécit
    const loop = simplify(offsetLoop(raw, hole ? GAP / 2 : -GAP / 2));
    if (loop.length >= 3 && polyArea(loop) > 1e4) out.push({ loop, hole });
  }
  return out;
}

/** Sommets d'un contour : sortant (convexe vu de l'extérieur) ou rentrant. */
function corners(loop: P2[], hole: boolean): Array<{ at: P2; kind: 'out' | 'in' }> {
  const s = Math.sign(signedArea(loop)) || 1;
  return loop.map((b, i) => {
    const a = loop[(i + loop.length - 1) % loop.length];
    const c = loop[(i + 1) % loop.length];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    // contour extérieur (CCW) : virage à gauche = angle sortant ; trou : l'inverse (le « dehors » est dedans)
    const left = cross * s > 0;
    return { at: b, kind: (hole ? !left : left) ? 'out' : 'in' };
  });
}

/** Un vitrage plus bas que ça (fraction de la hauteur de la box) est une fenêtre dans un mur. */
export const FULL_GLAZING = 0.85;

/** parties d'un côté de box contre une autre box (mm le long du côté, depuis a) */
function againstBoxIntervals(
  side: Pick<Topology['sides'][number], 'a' | 'b' | 'length' | 'junctionIds'>,
  junctions: ReadonlyMap<string, Pick<Topology['junctions'][number], 'segment'>>,
): Array<[number, number]> {
  const L = side.length;
  const u: P2 = [(side.b[0] - side.a[0]) / (L || 1), (side.b[1] - side.a[1]) / (L || 1)];
  const along = (p: P2) => (p[0] - side.a[0]) * u[0] + (p[1] - side.a[1]) * u[1];
  const out: Array<[number, number]> = [];
  for (const jid of side.junctionIds) {
    const j = junctions.get(jid);
    if (!j) continue;
    const a = along(j.segment[0]);
    const b = along(j.segment[1]);
    out.push([Math.max(0, Math.min(a, b)), Math.min(L, Math.max(a, b))]);
  }
  return out;
}
/** une porte / un vitrage dont plus de la moitié est contre une autre box est intérieur (porte vers la box voisine) */
function mostlyAgainstBox(start: number, end: number, against: ReadonlyArray<[number, number]>): boolean {
  const w = end - start;
  if (w <= 0) return false;
  let c = 0;
  for (const [a, b] of against) c += Math.max(0, Math.min(end, b) - Math.max(start, a));
  return c > 0.5 * w;
}

/** étendue en hauteur d'un élément de façade : toutes ses pièces (porte en dormants + traverse + vantaux) */
function elementSpanOf(
  e: Pick<FacadeElement, 'nodeId' | 'nodeIds'>,
  elementSpan?: (nodeId: string) => [number, number] | undefined,
): [number, number] | undefined {
  const ids = e.nodeIds?.length ? e.nodeIds : [e.nodeId];
  const sps = ids.map((id) => elementSpan?.(id)).filter((x): x is [number, number] => !!x);
  return sps.length ? [Math.min(...sps.map((x) => x[0])), Math.max(...sps.map((x) => x[1]))] : undefined;
}
/** hauteur d'un élément : celle de sa pièce, ou de l'ensemble de ses pièces */
function elementHeightOf(
  e: Pick<FacadeElement, 'nodeId' | 'nodeIds'>,
  opts: { elementSpan?: (nodeId: string) => [number, number] | undefined; elementHeight?: (nodeId: string) => number | undefined },
): number | undefined {
  if ((e.nodeIds?.length ?? 0) > 1) {
    const sp = elementSpanOf(e, opts.elementSpan);
    if (sp) return sp[1] - sp[0];
  }
  return opts.elementHeight?.(e.nodeId);
}

/**
 * Découpe d'un côté de box en parties (dessin des façades) : contre une box, puis portes, vitrages / fenêtres, murs,
 * et le reste « ouvert ». Les parties ne se chevauchent pas (porte > fenêtre / vitre > mur > box > ouvert ; un vitrage
 * posé sur un mur du modèle = mur avec fenêtre).
 */
export function facadeParts(
  side: Pick<Topology['sides'][number], 'id' | 'moduleId' | 'a' | 'b' | 'length' | 'elements' | 'junctionIds'>,
  module: { y: [number, number] },
  junctions: ReadonlyMap<string, Pick<Topology['junctions'][number], 'modules' | 'segment'>>,
  opts: { unheated?: ReadonlySet<string>; elementSpan?: (nodeId: string) => [number, number] | undefined; elementHeight?: (nodeId: string) => number | undefined; defaultDoorHeight?: number } = {},
): FacadePart[] {
  const h = module.y[1] - module.y[0];
  const L = side.length;
  const u: P2 = [(side.b[0] - side.a[0]) / (L || 1), (side.b[1] - side.a[1]) / (L || 1)];
  const along = (p: P2) => (p[0] - side.a[0]) * u[0] + (p[1] - side.a[1]) * u[1];
  const clampI = (a: number, b: number): [number, number] => [Math.max(0, Math.min(a, b)), Math.min(L, Math.max(a, b))];
  // intervalles posés par priorité ; un intervalle n'occupe que ce qui reste libre
  const taken: Array<[number, number]> = [];
  const parts: FacadePart[] = [];
  const free = (a: number, b: number): Array<[number, number]> => {
    let out: Array<[number, number]> = [[a, b]];
    for (const [t0, t1] of taken) {
      const next: Array<[number, number]> = [];
      for (const [x0, x1] of out) {
        if (t1 <= x0 || t0 >= x1) next.push([x0, x1]);
        else {
          if (t0 > x0) next.push([x0, t0]);
          if (t1 < x1) next.push([t1, x1]);
        }
      }
      out = next;
    }
    return out.filter(([x0, x1]) => x1 - x0 > 20);
  };
  const put = (a: number, b: number, p: Omit<FacadePart, 'start' | 'end'>) => {
    for (const [x0, x1] of free(a, b)) parts.push({ ...p, start: x0, end: x1 });
    taken.push([a, b]);
  };
  const span = (nodeId: string): [number, number] => {
    const sp = opts.elementSpan?.(nodeId);
    if (sp) return [Math.max(0, sp[0] - module.y[0]), Math.min(h, sp[1] - module.y[0])];
    const eh = opts.elementHeight?.(nodeId);
    return [0, Math.min(h, eh ?? h)];
  };
  const against = againstBoxIntervals(side, junctions);
  const els = side.elements
    .map((e) => ({ e, i: clampI(e.start, e.end) }))
    .filter((x) => x.i[1] - x.i[0] > 20 && (x.e.kind === 'mur' || !mostlyAgainstBox(x.i[0], x.i[1], against)));
  const walls = els.filter((x) => x.e.kind === 'mur');
  const onWall = (i: [number, number]) => walls.some((w) => Math.min(w.i[1], i[1]) - Math.max(w.i[0], i[0]) > 0.5 * (i[1] - i[0]));
  // portes
  for (const { e, i } of els.filter((x) => x.e.kind === 'porte')) {
    const sp = elementSpanOf(e, opts.elementSpan);
    const z1 = sp ? Math.min(h, sp[1] - module.y[0]) : Math.min(h, elementHeightOf(e, opts) ?? opts.defaultDoorHeight ?? DOOR_H);
    put(i[0], i[1], { kind: 'porte', z0: 0, z1, nodeId: e.nodeId });
  }
  // vitrages : toute hauteur, ou fenêtre dans un mur
  for (const { e, i } of els.filter((x) => x.e.kind === 'vitre')) {
    const [z0, z1] = span(e.nodeId);
    const full = z1 - z0 >= FULL_GLAZING * h && !onWall(i);
    put(i[0], i[1], full ? { kind: 'vitre', z0: 0, z1: h, nodeId: e.nodeId } : { kind: 'fenetre', z0, z1, nodeId: e.nodeId });
  }
  for (const { e, i } of walls) put(i[0], i[1], { kind: 'mur', z0: 0, z1: h, nodeId: e.nodeId });
  // contre une box (après les éléments : un élément dessiné sur la jonction reste visible)
  for (const jid of side.junctionIds) {
    const j = junctions.get(jid);
    if (!j) continue;
    const other = j.modules[0] === side.moduleId ? j.modules[1] : j.modules[0];
    const [a, b] = clampI(along(j.segment[0]), along(j.segment[1]));
    if (b - a > 20) put(a, b, { kind: 'box', z0: 0, z1: h, other, ...(opts.unheated?.has(other) ? { unheated: true } : {}) });
  }
  put(0, L, { kind: 'ouvert', z0: 0, z1: h });
  // fusion des voisins identiques (murs ou ouverts découpés), dans l'ordre du côté
  parts.sort((p, q) => p.start - q.start);
  const merged: FacadePart[] = [];
  for (const p of parts) {
    const last = merged[merged.length - 1];
    if (last && last.kind === p.kind && (p.kind === 'ouvert' || (p.kind === 'box' && last.other === p.other)) && Math.abs(last.end - p.start) < 1) last.end = p.end;
    else merged.push({ ...p });
  }
  return merged;
}

export function buildEnvelope(topo: Pick<Topology, 'modules' | 'sides' | 'junctions'>, opts: EnvelopeOptions = {}): Envelope {
  const warnings: string[] = [];
  const surfaces: EnvelopeSurface[] = [];
  const bridges: EnvelopeBridge[] = [];
  const loops: EnvelopeLoop[] = [];
  const unheated = opts.unheated ?? new Set<string>();
  const bU = opts.bUnheated ?? 0.5;
  const heated = topo.modules.filter((m) => !unheated.has(m.id));
  const mod = new Map(topo.modules.map((m) => [m.id, m]));
  // vide entre niveaux ouvert : rien ne couvre la toiture du bas ni ne porte le plancher du haut (thermiquement)
  const openGap = opts.stackGap === 'open';
  const aboveOf = (m: { above: string[] }) => (openGap ? [] : m.above);
  const belowOf = (m: { below: string[] }) => (openGap ? [] : m.below);
  const junction = new Map(topo.junctions.map((j) => [j.id, j]));
  const height = (id: string) => {
    const m = mod.get(id);
    return m ? m.y[1] - m.y[0] : 0;
  };
  let doors = 0;
  // ─── façades (dessin) : côtés des box chauffées qui donnent au moins en partie dehors ───
  const facades: Facade[] = [];
  for (const s of topo.sides) {
    const m = mod.get(s.moduleId);
    if (!m || unheated.has(s.moduleId)) continue;
    const parts = facadeParts(s, m, junction, opts);
    // côté tout contre des box chauffées : pas de façade (contre une box non chauffée : oui, la paroi perd avec b)
    if (!parts.some((p) => p.kind !== 'box' || p.unheated)) continue;
    facades.push({ id: s.id, moduleId: s.moduleId, level: m.level, kind: s.kind, label: s.label, a: s.a, b: s.b, normal: s.normal, length: s.length, height: m.y[1] - m.y[0], y: [m.y[0], m.y[1]], parts });
  }
  /** longueur de chaque côté de box qui donne dehors (mm) : rives et murs */
  const openLen = new Map<string, number>();

  // ─── murs, portes, vitrages ───
  for (const s of topo.sides) {
    if (unheated.has(s.moduleId)) continue;
    const h = height(s.moduleId);
    // parties contre une autre box : sans perte si elle est chauffée, avec b si elle ne l'est pas
    let covered = 0;
    let coveredUnheated = 0;
    for (const jid of s.junctionIds) {
      const j = junction.get(jid);
      if (!j) continue;
      const other = j.modules[0] === s.moduleId ? j.modules[1] : j.modules[0];
      if (unheated.has(other)) coveredUnheated += j.overlap;
      else covered += j.overlap;
    }
    const open = Math.max(0, s.length - covered - coveredUnheated);
    openLen.set(s.id, open);
    let openings = 0;
    if (open > 1) {
      const against = againstBoxIntervals(s, junction);
      for (const e of s.elements) {
        if (e.kind === 'mur' || mostlyAgainstBox(e.start, e.end, against)) continue;
        const w = Math.max(0, e.end - e.start);
        const eh = elementHeightOf(e, opts);
        const hh = Math.min(h, eh ?? opts.defaultDoorHeight ?? DOOR_H);
        const area = (w * hh) / 1e6;
        openings += area;
        if (e.kind === 'porte') doors++;
        surfaces.push({
          id: `${s.id}:${e.nodeId}`,
          element: e.kind === 'porte' ? 'door' : 'glazing',
          moduleId: s.moduleId,
          sideId: s.id,
          area,
          width: Math.round(w),
          height: Math.round(hh),
          heightFrom: eh ? 'modele' : 'defaut',
          label: `${e.kind === 'porte' ? 'Porte' : 'Vitrage'} ${Math.round(w)} × ${Math.round(hh)} mm (${s.moduleId})`,
        });
        if (e.kind === 'porte')
          bridges.push({
            id: `pose:${s.id}:${e.nodeId}`,
            cls: 'door-install',
            length: (2 * (w + hh)) / 1000,
            modules: [s.moduleId],
            label: `Pose de la porte ${Math.round(w)} × ${Math.round(hh)} (${s.moduleId})`,
            at: [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2],
          });
      }
      const area = (open * h) / 1e6 - openings;
      if (area < -0.01) warnings.push(`${s.id} : les ouvertures dépassent la surface du mur`);
      surfaces.push({ id: s.id, element: 'wall', moduleId: s.moduleId, sideId: s.id, area: Math.max(0, area), label: `Mur ${s.moduleId} (${s.kind === 'long' ? 'grand' : 'petit'} côté ${s.label})` });
    }
    if (coveredUnheated > 1) surfaces.push({ id: `${s.id}:nc`, element: 'wall', moduleId: s.moduleId, sideId: s.id, area: (coveredUnheated * h) / 1e6, b: bU, label: `Mur ${s.moduleId} vers une box non chauffée` });
  }

  // ─── toitures et planchers (aire de la box moins ce qui la couvre / la porte) ───
  for (const m of heated) {
    const a = polyArea(m.outline) / 1e6;
    const coverBy = (ids: string[]) => ids.filter((i) => !unheated.has(i)).reduce((s, i) => s + convexOverlapArea(m.outline, mod.get(i)!.outline), 0) / 1e6;
    const roof = a - coverBy(aboveOf(m));
    const floor = a - coverBy(belowOf(m));
    if (roof > 0.05) surfaces.push({ id: `${m.id}:toit`, element: 'roof', moduleId: m.id, area: roof, label: `Toiture ${m.id}${openGap && m.above.length ? ' (sous la box du haut, vide froid)' : ''}` });
    if (floor > 0.05) surfaces.push({ id: `${m.id}:plancher`, element: 'floor', moduleId: m.id, area: floor, label: `Plancher ${m.id}${m.below.length ? (openGap ? ' (sur la box du bas, vide froid)' : ' (porte-à-faux)') : ''}` });
  }

  // ─── jonctions de box : en façade (bouts du contact à l'extérieur), en toiture, en plancher ───
  const levelOf = (id: string) => mod.get(id)?.level ?? 0;
  const outsideAt = (p: P2, y: [number, number]) =>
    !heated.some((m) => m.y[0] < y[1] - 50 && m.y[1] > y[0] + 50 && inConvex(p, m.outline, -2));
  let facadeJunctions = 0;
  for (const j of topo.junctions) {
    if (j.modules.some((m) => unheated.has(m))) continue;
    const [a, b] = j.segment;
    const d = len(a, b) || 1;
    const u: P2 = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
    const n: P2 = [-u[1], u[0]];
    const ma = mod.get(j.modules[0])!;
    const mb = mod.get(j.modules[1])!;
    const y: [number, number] = [Math.max(ma.y[0], mb.y[0]), Math.min(ma.y[1], mb.y[1])];
    const hj = Math.max(0, y[1] - y[0]);
    for (const [e, dir] of [
      [a, -1],
      [b, 1],
    ] as Array<[P2, number]>) {
      const probes: P2[] = [-1, 1].map((s) => [e[0] + dir * u[0] * 80 + s * n[0] * 80, e[1] + dir * u[1] * 80 + s * n[1] * 80]);
      if (probes.some((p) => outsideAt(p, y))) {
        facadeJunctions++;
        bridges.push({ id: `${j.id}:${dir < 0 ? 'a' : 'b'}`, cls: 'box-junction', length: hj / 1000, modules: [...j.modules], label: `Jonction ${j.modules.join(' / ')} en façade`, at: e });
      }
    }
    const topFree = !aboveOf(ma).length && !aboveOf(mb).length;
    const onGround = !belowOf(ma).length && !belowOf(mb).length;
    if (topFree) bridges.push({ id: `${j.id}:toit`, cls: 'roof-junction', length: j.overlap / 1000, modules: [...j.modules], label: `Jonction de toiture ${j.modules.join(' / ')}`, at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], segment: [a, b] });
    if (onGround) bridges.push({ id: `${j.id}:plancher`, cls: 'floor-junction', length: j.overlap / 1000, modules: [...j.modules], label: `Jonction de plancher ${j.modules.join(' / ')}`, at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], segment: [a, b] });
  }

  // ─── contours par niveau : angles, rives haute / basse, jonctions entre niveaux ───
  const levels = [...new Set(heated.map((m) => m.level))].sort((x, y) => x - y);
  let outerCorners = 0;
  let innerCorners = 0;
  for (const L of levels) {
    const atLevel = heated.filter((m) => m.level === L);
    const h = Math.max(...atLevel.map((m) => m.y[1] - m.y[0]));
    for (const { loop, hole } of unionContours(atLevel.map((m) => m.outline))) {
      loops.push({ level: L, kind: 'niveau', loop, perimeter: perimeter(loop) / 1000 });
      for (const c of corners(loop, hole)) {
        if (c.kind === 'out') outerCorners++;
        else innerCorners++;
        // box qui touchent l'angle (local le plus exigeant pour le contrôle de moisissure)
        const near = atLevel.filter((m) => m.outline.some((q) => len(q, c.at) < 150) || inConvex(c.at, m.outline, -150)).map((m) => m.id);
        bridges.push({ id: `L${L}:${Math.round(c.at[0])},${Math.round(c.at[1])}`, cls: c.kind === 'out' ? 'corner-out' : 'corner-in', length: h / 1000, modules: near, label: `Angle ${c.kind === 'out' ? 'sortant' : 'rentrant'} (${near.join(' / ') || `niveau ${L}`})`, at: c.at });
        // bout de jonction dans un angle rentrant (modèle de Berne : 18 jonctions + 3 angles rentrants) : les deux
        // poteaux ne sont pas côte à côte sur une même façade, c'est l'angle rentrant qui compte, pas une jonction en plus
        if (c.kind === 'in')
          for (let i = bridges.length - 1; i >= 0; i--) {
            const bj = bridges[i];
            if (bj.cls === 'box-junction' && levelOf(bj.modules[0]) === L && len(bj.at, c.at) <= CORNER_JUNCTION) {
              bridges.splice(i, 1);
              facadeJunctions--;
            }
          }
      }
    }
    // contours pour le dessin
    for (const [kind, list] of [
      ['rive-haute', atLevel.filter((m) => !aboveOf(m).some((i) => !unheated.has(i)))],
      ['rive-basse', atLevel.filter((m) => !belowOf(m).some((i) => !unheated.has(i)))],
    ] as Array<[EnvelopeLoop['kind'], typeof atLevel]>)
      for (const { loop } of unionContours(list.map((m) => m.outline))) loops.push({ level: L, kind, loop, perimeter: perimeter(loop) / 1000 });
  }
  // rives et jonctions entre niveaux : côté par côté (on capote là où il le faut, box par box)
  for (const s of topo.sides) {
    const m = mod.get(s.moduleId);
    const open = openLen.get(s.id) ?? 0;
    if (!m || unheated.has(m.id) || open <= 1) continue;
    const seg: [P2, P2] = [s.a, s.b];
    const mid: P2 = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2];
    const side = `${s.kind === 'long' ? 'grand' : 'petit'} côté ${s.label}`;
    if (!aboveOf(m).some((i) => !unheated.has(i)))
      bridges.push({ id: `rive-haute:${s.id}`, cls: 'roof-edge', length: open / 1000, modules: [m.id], label: `Rive haute ${m.id} (${side})`, at: mid, segment: seg });
    if (!belowOf(m).some((i) => !unheated.has(i)))
      bridges.push({ id: `rive-basse:${s.id}`, cls: 'floor-edge', length: open / 1000, modules: [m.id], label: `Rive basse ${m.id} (${side})`, at: mid, segment: seg });
    else bridges.push({ id: `etage:${s.id}`, cls: 'stack-edge', length: open / 1000, modules: [m.id], label: `Jonction entre niveaux ${m.id} (${side})`, at: mid, segment: seg });
  }
  if (levels.length > 1)
    warnings.push(
      openGap
        ? 'Installation sur plusieurs niveaux, vide entre les box derrière un parement non isolé (ou ouvert) : toiture du bas et plancher du haut comptés comme extérieurs (rive haute en bas, rive basse en haut) ; contour des rives approché.'
        : 'Installation sur plusieurs niveaux : vide entre les box superposées isolé en façade (jonction entre niveaux calculée), à confirmer ; contour des rives approché.',
    );
  if (topo.modules.some((m) => unheated.has(m.id)) && !surfaces.some((s) => s.b !== undefined)) warnings.push('Box non chauffées : aucune paroi commune avec une box chauffée trouvée.');
  if (surfaces.some((s) => s.heightFrom === 'defaut')) warnings.push(`Hauteur de porte non lue dans le modèle : ${opts.defaultDoorHeight ?? DOOR_H} mm par défaut.`);
  void levelOf;

  const totals = { wall: 0, roof: 0, floor: 0, door: 0, glazing: 0, total: 0 } as Envelope['totals'];
  for (const s of surfaces) totals[s.element] += s.area;
  totals.total = totals.wall + totals.roof + totals.floor + totals.door + totals.glazing;
  const lengths: Envelope['lengths'] = {};
  for (const b of bridges) lengths[b.cls] = (lengths[b.cls] ?? 0) + b.length;
  return {
    facades,
    surfaces,
    bridges,
    loops,
    totals,
    lengths,
    counts: { modules: heated.length, levels: levels.length, doors, facadeJunctions, outerCorners, innerCorners, ground: heated.filter((m) => !m.below.length).length },
    warnings,
  };
}
