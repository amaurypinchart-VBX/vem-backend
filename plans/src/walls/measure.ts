// Murs à ossature du modèle chargé : portées (groupes qui contiennent des montants) trouvées dans l'index, puis
// points monde de chaque pièce lus dans la scène three. L'analyse (pure) est dans analyze.ts.
import type { SceneIndex, NodeInfo } from '../core/types';
import type { ModuleFrame } from '../core/views';
import type { BufferGeometry, Mesh } from 'three';
import { Vector3 } from 'three';
import type { LoadedScene } from '../scene/loadedScene';
import { meshesOfNode } from '../scene/loadedScene';
import type { ModulePlan, PieceInput, ScopeInput, Wall } from './analyze';
import { analyzeScope, kindHint } from './analyze';
import type { WallType } from './group';
import { groupWalls } from './group';

/** Ajoute à une liste d'une table (sans recopier la liste à chaque fois). */
function push<K, V>(m: Map<K, V[]>, k: K, v: V): void {
  const l = m.get(k);
  if (l) l.push(v);
  else m.set(k, [v]);
}

/** Catégories jamais lues comme pièces de mur : la Viewbox elle-même, vitrages, portes, escaliers, mobilier… */
const NOT_WALL = /^(STRUCTURE|PLANCHER|TOIT|PIED|VIEWBOX|VITRE|PORTE|ESCALIER|GARDE-CORPS|TERRASSE|FRAME|MOBILIER|CALAGE|IGNORER)/;

/** Nom lisible d'un nœud (le nom SketchUp, pas le nom technique d'export « VBXE-12 »). */
export function nodeName(n: NodeInfo): string {
  const raw = n.label ?? n.sourceName ?? n.name ?? '';
  return /^VBXE-\d+$/.test(raw) || !raw ? n.definition ?? raw : raw;
}

/** Pièces : groupes sans sous-groupe qui portent un maillage (et maillages posés à côté de sous-groupes). */
export function pieceIds(index: SceneIndex, look: LoadedScene['look']): string[] {
  const kids = new Map<string, NodeInfo[]>();
  for (const n of index.nodes) if (n.parentId) push(kids, n.parentId, n);
  const out: string[] = [];
  for (const n of index.nodes) {
    if (n.role === 'context') continue;
    const cat = look.categoryOf(n.id);
    if (cat && NOT_WALL.test(cat)) continue;
    const ch = kids.get(n.id) ?? [];
    if (n.kind === 'group') {
      if (ch.some((c) => c.kind === 'group')) continue;
      if (ch.some((c) => c.kind === 'mesh' && c.triangles > 0)) out.push(n.id);
    } else if (n.kind === 'mesh' && n.triangles > 0 && n.parentId) {
      const sib = kids.get(n.parentId) ?? [];
      if (sib.some((c) => c.kind === 'group')) out.push(n.id);
    }
  }
  return out;
}

/** Montant d'après l'index (boîte alignée sur les axes : la hauteur ne dépend pas de l'orientation en plan). */
function studCandidate(n: NodeInfo): boolean {
  const b = n.bboxMm;
  if (!b) return false;
  const dx = b[3] - b[0];
  const dy = b[4] - b[1];
  const dz = b[5] - b[2];
  const hint = kindHint(nodeName(n), n.materialNames);
  // une pièce verticale tournée en plan a une boîte plus large que sa section : on reste large sur la section
  if (hint === 'stud') return dy >= 2.5 * Math.min(Math.max(dx, dz), 300) && dy >= 250;
  if (hint) return false;
  return dy >= 900 && Math.min(dx, dz) >= 20 && Math.min(dx, dz) <= 300 && dy >= 6 * Math.min(dx, dz);
}

function inside(inner: NonNullable<NodeInfo['bboxMm']>, outer: NonNullable<NodeInfo['bboxMm']>, margin: number): boolean {
  return outer[0] >= inner[0] - margin && outer[1] >= inner[1] - margin && outer[2] >= inner[2] - margin && outer[3] <= inner[3] + margin && outer[4] <= inner[4] + margin && outer[5] <= inner[5] + margin;
}

/**
 * Portées : en partant des groupes les plus profonds, un groupe qui contient au moins deux montants pas encore pris
 * par un groupe plus fin ; il est élargi à son parent tant que celui-ci n'apporte pas d'autre montant et ne déborde
 * pas de plus de 400 mm (sous-groupes « ossature » / « parement » d'un même mur). Chaque pièce va à la plus petite
 * portée qui la contient ; une pièce posée à côté de sous-groupes murs (chant de bout d'une cabine…) va au mur le plus
 * proche (≤ 200 mm).
 */
export function wallScopes(index: SceneIndex, look: LoadedScene['look']): Array<{ id: string; pieces: string[] }> {
  const byId = look.byId;
  const pieces = pieceIds(index, look);
  const modules = new Set(index.modules.map((m) => m.nodeId));
  const depth = (id: string) => {
    let d = 0;
    for (let p = byId.get(id)?.parentId; p; p = byId.get(p)?.parentId) d++;
    return d;
  };
  const studs = pieces.filter((id) => {
    const n = byId.get(id);
    return !!n && studCandidate(n);
  });
  const under = new Map<string, string[]>();
  for (const s of studs) for (let p = byId.get(s)?.parentId; p; p = byId.get(p)?.parentId) push(under, p, s);
  const candidates = [...under.entries()].filter(([id, ss]) => ss.length >= 2 && !modules.has(id)).sort((a, b) => depth(b[0]) - depth(a[0]));
  const covered = new Set<string>();
  const scopes = new Set<string>();
  for (const [id, ss] of candidates) {
    const own = ss.filter((s) => !covered.has(s));
    if (own.length < 2) continue;
    for (const s of own) covered.add(s);
    let cur = id;
    for (;;) {
      const node = byId.get(cur)!;
      const p = node.parentId ? byId.get(node.parentId) : undefined;
      if (!p || !p.parentId || modules.has(p.id) || (under.get(p.id)?.length ?? 0) !== ss.length) break;
      if (!node.bboxMm || !p.bboxMm || !inside(node.bboxMm, p.bboxMm, 400)) break;
      cur = p.id;
    }
    scopes.add(cur);
  }
  const scopeOf = (id: string): string | null => {
    for (let p: string | null = id; p; p = byId.get(p)?.parentId ?? null) if (scopes.has(p)) return p;
    return null;
  };
  const out = new Map<string, string[]>();
  const add = (s: string, id: string) => push(out, s, id);
  // portées sous chaque groupe (pour les pièces posées à côté)
  const scopesUnder = new Map<string, string[]>();
  for (const s of scopes) for (let p = byId.get(s)?.parentId; p; p = byId.get(p)?.parentId) push(scopesUnder, p, s);
  const gap = (a: NonNullable<NodeInfo['bboxMm']>, b: NonNullable<NodeInfo['bboxMm']>) =>
    Math.max(0, a[0] - b[3], b[0] - a[3]) + Math.max(0, a[1] - b[4], b[1] - a[4]) + Math.max(0, a[2] - b[5], b[2] - a[5]);
  for (const id of pieces) {
    const s = scopeOf(id);
    if (s) {
      add(s, id);
      continue;
    }
    const n = byId.get(id);
    const parent = n?.parentId;
    const near = parent ? scopesUnder.get(parent) : undefined;
    if (!near?.length || !n?.bboxMm) continue;
    let best: { s: string; d: number } | null = null;
    for (const c of near) {
      const b = byId.get(c)?.bboxMm;
      if (!b) continue;
      const d = gap(n.bboxMm, b);
      if (!best || d < best.d) best = { s: c, d };
    }
    if (best && best.d <= 200) add(best.s, id);
  }
  return [...out.entries()].map(([id, ps]) => ({ id, pieces: ps }));
}

/** Viewbox en plan (repère du module) : pour savoir de quel côté est l'intérieur d'un mur de façade. */
export function modulePlan(f: ModuleFrame): ModulePlan {
  const cx = (f.min[0] + f.max[0]) / 2;
  const cy = (f.min[1] + f.max[1]) / 2;
  const hx = (f.max[0] - f.min[0]) / 2;
  const hy = (f.max[1] - f.min[1]) / 2;
  const c = [f.origin[0] + f.xAxis[0] * cx + f.yAxis[0] * cy, f.origin[2] + f.xAxis[2] * cx + f.yAxis[2] * cy] as [number, number];
  const long = hx >= hy ? f.xAxis : f.yAxis;
  const l = Math.hypot(long[0], long[2]) || 1;
  return { id: f.moduleId, center: c, axis: [long[0] / l, long[2] / l], halfLong: Math.max(hx, hy), halfShort: Math.min(hx, hy) };
}

function pathOf(look: LoadedScene['look'], id: string): string {
  const names: string[] = [];
  for (let p: string | null = id; p; p = look.byId.get(p)?.parentId ?? null) {
    const n = look.byId.get(p);
    if (n?.parentId) names.push(nodeName(n));
  }
  return names.reverse().join(' / ');
}

/**
 * Sommets monde (mm) des maillages d'une pièce : la pièce elle-même (maillage) ou ses enfants maillages (groupe sans
 * sous-groupe). Plus rapide que nodePositions (qui parcourt tout l'index pour chaque pièce).
 */
export function piecePoints(scene: LoadedScene, id: string, kids: Map<string, NodeInfo[]>): Float32Array {
  const n = scene.look.byId.get(id);
  const ids = n?.kind === 'mesh' ? [id] : (kids.get(id) ?? []).filter((c) => c.kind === 'mesh' && c.triangles > 0).map((c) => c.id);
  const out: number[] = [];
  const v = new Vector3();
  for (const mid of ids) {
    for (const mesh of meshesOfNode(scene.objectsById.get(mid)) as Mesh[]) {
      mesh.updateWorldMatrix(true, false);
      const p = (mesh.geometry as BufferGeometry).attributes.position;
      if (!p) continue;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
        out.push(v.x, v.y, v.z);
      }
    }
  }
  return new Float32Array(out);
}

/** Murs à ossature du modèle (toutes portées), et pièces qui n'ont trouvé aucun mur. */
export function measureWalls(scene: LoadedScene): { walls: Wall[]; unassigned: number } {
  const walls: Wall[] = [];
  let unassigned = 0;
  const kids = new Map<string, NodeInfo[]>();
  for (const n of scene.index.nodes) if (n.parentId) push(kids, n.parentId, n);
  for (const s of wallScopes(scene.index, scene.look)) {
    const node = scene.look.byId.get(s.id);
    if (!node) continue;
    const pieces: PieceInput[] = s.pieces
      .map((id) => {
        const n = scene.look.byId.get(id)!;
        return { nodeId: id, name: nodeName(n), materials: n.materialNames, points: piecePoints(scene, id, kids) };
      })
      .filter((p) => p.points.length >= 9);
    const f = node.moduleId ? scene.frames.get(node.moduleId) : undefined;
    const scope: ScopeInput = { id: s.id, name: nodeName(node), path: pathOf(scene.look, s.id), moduleId: node.moduleId, ...(f ? { module: modulePlan(f) } : {}), pieces };
    const r = analyzeScope(scope);
    walls.push(...r.walls);
    unassigned += r.unassigned.length;
  }
  return { walls, unassigned };
}

/** Types de murs du modèle (W1, W2…). */
export function wallTypesOf(scene: LoadedScene): { types: WallType[]; walls: number; unassigned: number } {
  const m = measureWalls(scene);
  return { types: groupWalls(m.walls), walls: m.walls.length, unassigned: m.unassigned };
}
