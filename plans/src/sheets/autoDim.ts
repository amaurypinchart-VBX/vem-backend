// « Coter automatiquement » une fenêtre de vue : lit la vue calculée (traits + objets d'origine) et les repères des
// Viewbox, place les cotes (dimensions.ts), puis choisit l'échelle et le centrage qui font tenir dessin + cotes dans
// le cadre, sans chevauchement entre rangées ni avec le dessin.
import type { Vec3, ViewBasis } from '../core/views';
import { dot, unprojectPoint } from '../core/views';
import type { LoadedScene } from '../scene/loadedScene';
import type { Linework2D } from '../linework/types';
import { isDecorationLayer } from '../linework/types';
import type { DimensionItem, LabelItem, RectMm, ViewportItem } from './types';
import { layerLabelsWidth, layerStack, layerText, spreadLabels } from './layers';
import type { AutoDim, AutoDimInput, DimPurpose, Extent } from './dimensions';
import { DIM, dimGeometry, dimMargins, fitWithDims, planDimensions, rowOffset } from './dimensions';
import { viewportTransform } from './scales';
import { newId } from './generate';
import { UNIT_FRAME_MARGINS } from './overlays';
import { textileFrameOf } from '../linework/subset';
import { BALLOON_RING, assemblyBalloons } from './balloons';

export function dimPurpose(vp: ViewportItem): DimPurpose {
  if (vp.wallView) return 'wall';
  if (vp.partView) return 'part';
  if (vp.frameView) return 'object';
  if (vp.layerDims) return 'layers';
  if (vp.request.subset.onlyCategories?.includes('PIED')) return 'implantation';
  const k = vp.request.view.kind;
  return k === 'top' || k === 'bottom' ? 'plan' : 'elevation';
}

/** Emprises (dans le dessin) des objets d'une vue, regroupées par objet d'origine, pour une catégorie donnée. */
function extentsBy(lw: Linework2D, scene: LoadedScene, pick: (category: string | null) => boolean): Extent[] {
  const byId = new Map<string, Extent>();
  for (const layer of lw.layers) {
    if (isDecorationLayer(layer.key)) continue;
    layer.polylines.forEach((pl, i) => {
      const id = layer.sourceNodeIds?.[i];
      if (!id || !pick(scene.look.categoryOf(id))) return;
      let e = byId.get(id);
      if (!e) byId.set(id, (e = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }));
      for (let k = 0; k < pl.length; k += 2) {
        e.x0 = Math.min(e.x0, pl[k]);
        e.x1 = Math.max(e.x1, pl[k]);
        e.y0 = Math.min(e.y0, pl[k + 1]);
        e.y1 = Math.max(e.y1, pl[k + 1]);
      }
    });
  }
  return [...byId.values()];
}

/** Perçages d'une pièce vus en rond dans la vue (axe ≈ direction du regard), dans le repère du dessin. */
export function partHolesInView(vp: ViewportItem, basis: ViewBasis): Array<{ x: number; y: number; ref: string; name: string; c: Vec3 }> {
  return (vp.partView?.holes ?? [])
    .filter((h) => Math.abs(dot(h.axis, basis.toward)) > 0.9)
    .map((h) => ({ x: dot(basis.right, h.c), y: dot(basis.up, h.c), ref: h.ref, name: h.name, c: h.c }));
}

/** Emprise dessinée d'une vue de pièce : toute la pièce, ou la région d'un détail de bout (dans le dessin). */
export function partBounds(vp: ViewportItem, bounds: Linework2D['boundsMm'], basis: ViewBasis): Linework2D['boundsMm'] {
  const w = vp.partView?.window;
  if (!w) return bounds;
  const xs = [dot(basis.right, w.a), dot(basis.right, w.b)];
  const ys = [dot(basis.up, w.a), dot(basis.up, w.b)];
  return {
    minX: Math.max(bounds.minX, Math.min(...xs)),
    maxX: Math.min(bounds.maxX, Math.max(...xs)),
    minY: Math.max(bounds.minY, Math.min(...ys)),
    maxY: Math.min(bounds.maxY, Math.max(...ys)),
  };
}

const inBounds = (b: Linework2D['boundsMm'], h: { x: number; y: number }) => h.x >= b.minX - 0.5 && h.x <= b.maxX + 0.5 && h.y >= b.minY - 0.5 && h.y <= b.maxY + 0.5;

export function autoDimInput(vp: ViewportItem, lw: Linework2D, basis: ViewBasis, scene: LoadedScene): AutoDimInput {
  if (vp.wallView) {
    const w = vp.wallView;
    return {
      purpose: 'wall',
      bounds: lw.boundsMm,
      modules: [],
      doors: [],
      feet: [],
      chainX: (w.dimX ?? []).map((p) => dot(basis.right, p)),
      chainY: (w.dimY ?? []).map((p) => dot(basis.up, p)),
      ...(w.kind === 'plan' ? { noTotals: true } : {}),
    };
  }
  if (vp.partView) {
    const bounds = partBounds(vp, lw.boundsMm, basis);
    const w = vp.partView.window;
    return {
      purpose: 'part',
      bounds,
      modules: [],
      doors: [],
      feet: [],
      holes: partHolesInView(vp, basis).filter((h) => inBounds(bounds, h)),
      ...(w ? { endX: dot(basis.right, w.end) } : {}),
    };
  }
  if (vp.layerDims) {
    // détail toiture / plancher (vue spéciale) : couches coupées, pas de Viewbox à mesurer
    const stack = layerStack(lw, scene, vp.layerDims);
    return { purpose: 'layers', bounds: lw.boundsMm, modules: [], doors: [], feet: [], ...(stack ? { layers: stack.edges } : {}) };
  }
  const include = new Set(vp.request.subset.include);
  const moduleIds = new Set(scene.index.modules.filter((m) => include.has(m.nodeId)).map((m) => m.id));
  // emprise de chaque Viewbox dans le dessin : les 8 coins de sa boîte (pieds exclus) projetés dans la vue
  const modules: Extent[] = [];
  for (const f of scene.frames.values()) {
    if (!moduleIds.has(f.moduleId)) continue;
    const e: Extent = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
    for (let c = 0; c < 8; c++) {
      const lx = c & 1 ? f.max[0] : f.min[0];
      const ly = c & 2 ? f.max[1] : f.min[1];
      const lz = c & 4 ? f.max[2] : f.min[2];
      const w: Vec3 = [
        f.origin[0] + f.xAxis[0] * lx + f.yAxis[0] * ly + f.up[0] * lz,
        f.origin[1] + f.xAxis[1] * lx + f.yAxis[1] * ly + f.up[1] * lz,
        f.origin[2] + f.xAxis[2] * lx + f.yAxis[2] * ly + f.up[2] * lz,
      ];
      const x = dot(basis.right, w);
      const y = dot(basis.up, w);
      e.x0 = Math.min(e.x0, x);
      e.x1 = Math.max(e.x1, x);
      e.y0 = Math.min(e.y0, y);
      e.y1 = Math.max(e.y1, y);
    }
    modules.push(e);
  }
  const purpose = dimPurpose(vp);
  const doors = purpose === 'elevation' ? extentsBy(lw, scene, (c) => !!c && c.startsWith('PORTE')) : [];
  const feet = purpose === 'implantation' ? extentsBy(lw, scene, (c) => c === 'PIED').map((e) => ({ x: (e.x0 + e.x1) / 2, y: (e.y0 + e.y1) / 2 })) : [];
  let roofBand: AutoDimInput['roofBand'];
  if (purpose === 'elevation') {
    const roof = extentsBy(lw, scene, (c) => c === 'TOIT');
    if (roof.length) roofBand = { y0: Math.min(...roof.map((r) => r.y0)), y1: Math.max(...roof.map((r) => r.y1)) };
  }
  // cadres textile visibles dans la vue (option de la fenêtre) : emprise de chaque cadre (toutes ses pièces)
  let frames: Extent[] | undefined;
  if (vp.dimFrames && (purpose === 'plan' || purpose === 'elevation')) {
    const byFrame = new Map<string, Extent>();
    for (const layer of lw.layers) {
      if (isDecorationLayer(layer.key)) continue;
      layer.polylines.forEach((pl, i) => {
        const src = layer.sourceNodeIds?.[i];
        const id = src ? textileFrameOf(scene, src) : null;
        if (!id) return;
        let e = byFrame.get(id);
        if (!e) byFrame.set(id, (e = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }));
        for (let k = 0; k < pl.length; k += 2) {
          e.x0 = Math.min(e.x0, pl[k]);
          e.x1 = Math.max(e.x1, pl[k]);
          e.y0 = Math.min(e.y0, pl[k + 1]);
          e.y1 = Math.max(e.y1, pl[k + 1]);
        }
      });
    }
    frames = [...byFrame.values()];
  }
  // la vue d'implantation n'a que les pieds : les Viewbox donnent le contour à coter
  const b = lw.boundsMm;
  const bounds =
    purpose === 'implantation' && modules.length
      ? { minX: Math.min(b.minX, ...modules.map((m) => m.x0)), minY: Math.min(b.minY, ...modules.map((m) => m.y0)), maxX: Math.max(b.maxX, ...modules.map((m) => m.x1)), maxY: Math.max(b.maxY, ...modules.map((m) => m.y1)) }
      : b;
  return { purpose, bounds, modules: purpose === 'object' ? [] : modules, doors, feet, roofBand, ...(frames?.length ? { frames } : {}) };
}

/** Profondeur de référence des ancrages : celle des Viewbox de la vue (sans effet sur le dessin, utile en 3D). */
function depthRef(vp: ViewportItem, basis: ViewBasis, scene: LoadedScene): number {
  const include = new Set(vp.request.subset.include);
  const ds = scene.index.modules
    .filter((m) => include.has(m.nodeId))
    .map((m) => scene.frames.get(m.id))
    .filter((f): f is NonNullable<typeof f> => !!f)
    .map((f) => dot(basis.toward, f.origin));
  return ds.length ? ds.reduce((a, c) => a + c, 0) / ds.length : 0;
}

export interface AutoDimResult {
  dims: DimensionItem[];
  scale: number;
  center: [number, number];
  /** détail toiture / plancher : un repère par couche (« Plafond tendu — 10 mm »), à gauche du dessin */
  labels?: LabelItem[];
}

/** Cotes automatiques d'une fenêtre de vue, avec l'échelle et le centrage qui les font tenir dans son cadre. */
export function autoDimensionViewport(vp: ViewportItem, lw: Linework2D, basis: ViewBasis, scene: LoadedScene, minScale = 1, balloonsTaken: Set<string> = new Set()): AutoDimResult {
  const input = autoDimInput(vp, lw, basis, scene);
  const plan = planDimensions(input);
  const depth = depthRef(vp, basis, scene);
  // décalage de chaque rangée : 10 mm, puis +7 mm (plus si les textes d'une rangée sont décalés pour ne pas se toucher)
  const offsets = new Map<AutoDim, number>();
  for (const d of plan) offsets.set(d, rowOffset(d.side, d.row));
  let margins = dimMargins(plan);
  // repères des couches : à gauche du dessin
  const k = 1; // repères au format A1 (en A3 ils sont plus petits : la place réservée suffit)
  const stack = vp.layerDims ? layerStack(lw, scene, vp.layerDims) : null;
  if (stack) margins = { ...margins, left: Math.max(margins.left, layerLabelsWidth(stack, k) + 14) };
  // cadres et noms des unités (vue aérienne de l'ensemble) : de la place autour du dessin
  if (vp.overlays?.units?.length && !vp.overlays.hideUnits)
    margins = {
      top: Math.max(margins.top, UNIT_FRAME_MARGINS.top),
      bottom: Math.max(margins.bottom, UNIT_FRAME_MARGINS.bottom),
      left: Math.max(margins.left, UNIT_FRAME_MARGINS.left),
      right: Math.max(margins.right, UNIT_FRAME_MARGINS.right),
    };
  // plan d'assemblage : de la place pour les bulles au-delà des cotes
  const ring = vp.assembly ? BALLOON_RING : 0;
  const withRing = (m: typeof margins) => (ring ? { top: m.top + ring, bottom: m.bottom + ring, left: m.left + ring, right: m.right + ring } : m);
  let fit = fitWithDims(input.bounds, vp.rect, withRing(margins), minScale);
  for (let pass = 0; pass < 2; pass++) {
    const tr = viewportTransform(vp.rect, fit.scale, fit.center);
    const extra = { top: 0, bottom: 0, left: 0, right: 0 };
    for (const side of ['top', 'bottom', 'left', 'right'] as const) {
      let pushed = 0;
      for (const d of plan.filter((x) => x.side === side).sort((a, b) => a.row - b.row)) {
        const base = rowOffset(side, d.row);
        const off = base + Math.sign(base) * pushed;
        offsets.set(d, off);
        const g = dimGeometry({ orient: d.orient, paper: d.points.map(([x, y]) => tr.toPaper(x, y)), model: d.points, offsetMm: off });
        // débord des textes au-delà de la ligne de cote, vers l'extérieur
        const lineAt = (p: { x: number; y: number }) => (d.orient === 'h' ? p.y : p.x);
        const papers = d.points.map(([x, y]) => lineAt(tr.toPaper(x, y)));
        const lineW = (off < 0 ? Math.min(...papers) : Math.max(...papers)) + off;
        const outward = Math.max(
          0,
          ...g.texts.map((t) => (d.orient === 'h' ? (off < 0 ? lineW - t.box.y : t.box.y + t.box.h - lineW) : off < 0 ? lineW - t.box.x : t.box.x + t.box.w - lineW)),
        );
        // la rangée suivante doit passer au-delà des textes de celle-ci
        pushed += Math.max(0, outward + 1.5 - DIM.rowStep);
        extra[side] = pushed;
      }
    }
    const next = { top: margins.top + extra.top, bottom: margins.bottom + extra.bottom, left: margins.left + extra.left, right: margins.right + extra.right };
    if (next.top === margins.top && next.bottom === margins.bottom && next.left === margins.left && next.right === margins.right) break;
    margins = next;
    fit = fitWithDims(input.bounds, vp.rect, withRing(margins), minScale);
  }
  const dims: DimensionItem[] = plan.map((d) => ({
    id: newId('d'),
    type: 'dimension',
    viewportId: vp.id,
    kind: d.points.length > 2 ? 'chain' : 'linear',
    orient: d.orient,
    anchors3d: d.points.map(([x, y]) => unprojectPoint(basis, x, y, depth) as Vec3),
    offsetMm: offsets.get(d) ?? rowOffset(d.side, d.row),
    auto: true,
  }));
  let labels: LabelItem[] | undefined;
  if (stack) {
    const tr = viewportTransform(vp.rect, fit.scale, fit.center);
    const left = tr.toPaper(input.bounds.minX, 0).x;
    const width = layerLabelsWidth(stack, k);
    const wanted = stack.layers.map((l) => tr.toPaper(0, (l.y0 + l.y1) / 2).y);
    const ys = spreadLabels(wanted, 6);
    labels = stack.layers.map((l, i) => ({
      id: newId('l'),
      type: 'label' as const,
      viewportId: vp.id,
      anchor3d: unprojectPoint(basis, l.x, (l.y0 + l.y1) / 2, depth) as Vec3,
      textPos: { x: left - 10 - width, y: ys[i] + 1.2 },
      text: layerText(l),
      style: 'normal' as const,
      auto: 'layer' as const,
    }));
  }
  if (vp.partView) labels = holeCallouts(vp, basis, input.bounds, fit, margins);
  if (vp.wallView?.marks?.length) labels = wallMarks(vp, basis, fit);
  if (vp.assembly) labels = [...(labels ?? []), ...assemblyBalloons(vp, lw, basis, scene, fit, margins, balloonsTaken)];
  return { dims, scale: fit.scale, center: fit.center, ...(labels ? { labels } : {}) };
}

/**
 * Repères des perçages d'une pièce : un par groupe vu en rond (« A — 9× Ø10 »), sur le premier trou du groupe, textes
 * alignés sous la cote de longueur, de gauche à droite.
 */
function holeCallouts(
  vp: ViewportItem,
  basis: ViewBasis,
  bounds: AutoDimInput['bounds'],
  fit: { scale: number; center: [number, number] },
  margins: Record<'top' | 'bottom' | 'left' | 'right', number>,
): LabelItem[] {
  const holes = partHolesInView(vp, basis).filter((h) => inBounds(bounds, h));
  if (!holes.length) return [];
  const tr = viewportTransform(vp.rect, fit.scale, fit.center);
  const groups = new Map<string, typeof holes>();
  for (const h of holes) groups.set(h.ref, [...(groups.get(h.ref) ?? []), h]);
  const firsts = [...groups.values()].map((g) => g.sort((a, b) => a.x - b.x || a.y - b.y)[0]).sort((a, b) => a.x - b.x);
  const below = tr.toPaper(0, bounds.minY).y + margins.bottom + 2;
  const out: LabelItem[] = [];
  firsts.forEach((h, i) => {
    const n = groups.get(h.ref)!.length;
    const p = tr.toPaper(h.x, h.y);
    const y = Math.min(below + 4 + i * 4.6, vp.rect.y + vp.rect.h - 1);
    out.push({
      id: newId('l'),
      type: 'label',
      viewportId: vp.id,
      anchor3d: h.c,
      textPos: { x: Math.max(vp.rect.x + 1, Math.min(p.x + 3, vp.rect.x + vp.rect.w - 40)), y },
      text: `${h.ref} — ${n}× ${h.name}`,
      style: 'normal',
      auto: 'hole',
    });
  });
  return out;
}

/**
 * Repères des murs sur le plan de repérage (« W1 », « W3-M ») : texte gras à 6 mm du mur, du côté de l'intérieur
 * (`dir` projeté), décalé s'il touche un repère déjà posé.
 */
function wallMarks(vp: ViewportItem, basis: ViewBasis, fit: { scale: number; center: [number, number] }): LabelItem[] {
  const tr = viewportTransform(vp.rect, fit.scale, fit.center);
  const out: LabelItem[] = [];
  const taken: Array<{ x: number; y: number; w: number }> = [];
  const size = 4.2;
  for (const m of vp.wallView?.marks ?? []) {
    const p = tr.toPaper(dot(basis.right, m.at), dot(basis.up, m.at));
    // sens « vers l'intérieur » sur le papier (l'axe vertical du papier descend)
    let dx = 0;
    let dy = 0;
    if (m.dir) {
      const rx = dot(basis.right, m.dir);
      const ry = -dot(basis.up, m.dir);
      const l = Math.hypot(rx, ry);
      if (l > 0.3) [dx, dy] = [rx / l, ry / l];
    }
    const width = m.text.length * size * 0.52;
    let pos = { x: p.x + dx * 7 - (dx < -0.3 ? width : dx > 0.3 ? 0 : width / 2), y: p.y + dy * 7 + (dy > 0.3 ? size : dy < -0.3 ? 0 : size / 3) };
    for (let i = 0; i < 8 && taken.some((q) => Math.abs(q.x - pos.x) < Math.max(q.w, width) && Math.abs(q.y - pos.y) < size * 1.1); i++) pos = { x: pos.x, y: pos.y + size * 1.2 };
    taken.push({ ...pos, w: width });
    out.push({ id: newId('l'), type: 'label', viewportId: vp.id, anchor3d: m.at, textPos: pos, text: m.text, style: 'bold', auto: 'wall' });
  }
  return out;
}

/** Boîtes (mm papier) des textes de cotes et du dessin : sert aux contrôles de chevauchement. */
export function paperBoxes(dims: DimensionItem[], vpRect: RectMm, scale: number, center: [number, number], basis: ViewBasis) {
  const tr = viewportTransform(vpRect, scale, center);
  return dims.map((d) => {
    const model = d.anchors3d.map((a) => [dot(basis.right, a), dot(basis.up, a)] as [number, number]);
    return dimGeometry({ orient: d.orient, paper: model.map(([x, y]) => tr.toPaper(x, y)), model, offsetMm: d.offsetMm });
  });
}
