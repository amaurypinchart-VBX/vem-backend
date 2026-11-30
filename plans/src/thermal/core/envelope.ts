// Enveloppe thermique d'une installation de Viewbox, tirée de la topologie (loading/topology : box, côtés extérieurs,
// jonctions, éléments de façade) : surfaces de murs / toitures / planchers / portes / vitrages en dimensions
// extérieures, et longueurs de chaque type de pont thermique linéaire (jonctions de box en façade, angles sortants et
// rentrants, rives haute et basse, jonctions de toiture et de plancher entre box, entre niveaux, pose des portes).
// Une box chauffée contre une box chauffée : pas de perte (spec § 7.1). Pur, plan = (x, z) monde en mm.
import '../../core/clipperFix';
import { Clipper, FillRule, Paths64 } from 'clipper2-js';
import type { Topology } from '../../loading/topology/types';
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

export interface Envelope {
  surfaces: EnvelopeSurface[];
  bridges: EnvelopeBridge[];
  loops: EnvelopeLoop[];
  totals: Record<EnvelopeElement, number> & { total: number };
  lengths: Partial<Record<BridgeClass, number>>;
  counts: { modules: number; levels: number; doors: number; facadeJunctions: number; outerCorners: number; innerCorners: number };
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
}

const GAP = 60; // écart toléré entre box jointives pour l'union du contour (mm)
const DOOR_H = 2200;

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

export function buildEnvelope(topo: Pick<Topology, 'modules' | 'sides' | 'junctions'>, opts: EnvelopeOptions = {}): Envelope {
  const warnings: string[] = [];
  const surfaces: EnvelopeSurface[] = [];
  const bridges: EnvelopeBridge[] = [];
  const loops: EnvelopeLoop[] = [];
  const unheated = opts.unheated ?? new Set<string>();
  const bU = opts.bUnheated ?? 0.5;
  const heated = topo.modules.filter((m) => !unheated.has(m.id));
  const mod = new Map(topo.modules.map((m) => [m.id, m]));
  const junction = new Map(topo.junctions.map((j) => [j.id, j]));
  const height = (id: string) => {
    const m = mod.get(id);
    return m ? m.y[1] - m.y[0] : 0;
  };
  let doors = 0;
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
      for (const e of s.elements) {
        if (e.kind === 'mur') continue;
        const w = Math.max(0, e.end - e.start);
        const eh = opts.elementHeight?.(e.nodeId);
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
    const roof = a - coverBy(m.above);
    const floor = a - coverBy(m.below);
    if (roof > 0.05) surfaces.push({ id: `${m.id}:toit`, element: 'roof', moduleId: m.id, area: roof, label: `Toiture ${m.id}` });
    if (floor > 0.05) surfaces.push({ id: `${m.id}:plancher`, element: 'floor', moduleId: m.id, area: floor, label: `Plancher ${m.id}${m.below.length ? ' (porte-à-faux)' : ''}` });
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
    const topFree = !ma.above.length && !mb.above.length;
    const onGround = !ma.below.length && !mb.below.length;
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
      }
    }
    // contours pour le dessin
    for (const [kind, list] of [
      ['rive-haute', atLevel.filter((m) => !m.above.some((i) => !unheated.has(i)))],
      ['rive-basse', atLevel.filter((m) => !m.below.some((i) => !unheated.has(i)))],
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
    if (!m.above.some((i) => !unheated.has(i)))
      bridges.push({ id: `rive-haute:${s.id}`, cls: 'roof-edge', length: open / 1000, modules: [m.id], label: `Rive haute ${m.id} (${side})`, at: mid, segment: seg });
    if (!m.below.some((i) => !unheated.has(i)))
      bridges.push({ id: `rive-basse:${s.id}`, cls: 'floor-edge', length: open / 1000, modules: [m.id], label: `Rive basse ${m.id} (${side})`, at: mid, segment: seg });
    else bridges.push({ id: `etage:${s.id}`, cls: 'stack-edge', length: open / 1000, modules: [m.id], label: `Jonction entre niveaux ${m.id} (${side})`, at: mid, segment: seg });
  }
  if (levels.length > 1) warnings.push('Installation sur plusieurs niveaux : la jonction entre niveaux n’a pas encore de détail calculé (à dessiner), et le contour des rives est une approximation.');
  if (topo.modules.some((m) => unheated.has(m.id)) && !surfaces.some((s) => s.b !== undefined)) warnings.push('Box non chauffées : aucune paroi commune avec une box chauffée trouvée.');
  if (surfaces.some((s) => s.heightFrom === 'defaut')) warnings.push(`Hauteur de porte non lue dans le modèle : ${opts.defaultDoorHeight ?? DOOR_H} mm par défaut.`);
  void levelOf;

  const totals = { wall: 0, roof: 0, floor: 0, door: 0, glazing: 0, total: 0 } as Envelope['totals'];
  for (const s of surfaces) totals[s.element] += s.area;
  totals.total = totals.wall + totals.roof + totals.floor + totals.door + totals.glazing;
  const lengths: Envelope['lengths'] = {};
  for (const b of bridges) lengths[b.cls] = (lengths[b.cls] ?? 0) + b.length;
  return {
    surfaces,
    bridges,
    loops,
    totals,
    lengths,
    counts: { modules: heated.length, levels: levels.length, doors, facadeJunctions, outerCorners, innerCorners },
    warnings,
  };
}
