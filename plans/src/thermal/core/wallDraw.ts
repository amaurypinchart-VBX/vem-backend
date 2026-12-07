// Paroi type de la bibliothèque → paroi dessinée dans les détails Viewbox (presets.ts `WallDraw`) : chaque couche avec
// son épaisseur et son λ (calculées comme en 1D, EN ISO 6946), les membranes minces en trait, la lame d'air fortement
// ventilée et le bardage dehors, les montants (section, entraxe, forme). Un panneau sandwich seul posé dans
// l'ossature reste dessiné comme le panneau Viewbox (âme + peaux). Pur.
import type { Construction, Framing } from './types';
import type { ThermalLibrary } from '../library/merge';
import { refName } from '../library/merge';
import { resolveLayer } from './layers';
import type { ViewboxBuild, WallDraw, WallDrawFraming, WallDrawLayer } from './presets';

const mm = (v: number) => (Math.round(v * 10) / 10).toLocaleString('fr-FR').replace(/ /g, ' ');

/** Nom court des montants : « bois 60 × 140 », « C 50 × 100 × 1 », « tube 60 × 100 × 3 ». */
export function framingName(f: Framing, lib: ThermalLibrary): string {
  if (f.name) return f.name;
  const fam = lib.materials.get(f.material)?.family;
  const depth = f.depth ?? 0;
  if (fam === 'timber') return `bois ${mm(f.width)} × ${mm(depth)}`;
  const shape = f.shape ?? (f.wall ? 'tube' : 'solid');
  const what = shape === 'c' ? 'C' : shape === 'tube' ? 'tube' : fam === 'steel' ? 'acier' : 'montant';
  return `${what} ${mm(f.width)} × ${mm(depth)}${f.wall ? ` × ${mm(f.wall)}` : ''}`;
}

/** Couches d'une paroi type pour le dessin (sans le doublage de l'étude). */
export function wallDrawOf(c: Construction, lib: ThermalLibrary): WallDraw {
  const layers: WallDrawLayer[] = [];
  const outer: WallDrawLayer[] = [];
  const indexMap = new Map<number, number>();
  let vented: number | undefined;
  let ventedBattens: WallDraw['ventedBattens'];
  c.layers.forEach((l, i) => {
    const r = resolveLayer(l, i, lib, 'horizontal');
    const key = l.ref.material ?? l.ref.product ?? 'AIR';
    if (r.vent === 'ventilated' && vented === undefined) {
      vented = l.thickness;
      if (l.battens) ventedBattens = { ...l.battens };
      return;
    }
    const base = refName(lib, l.ref);
    let d: WallDrawLayer;
    if (r.how === 'air') d = { t: l.thickness, lambda: r.lambda, material: 'AIR', name: `${r.name.replace(/ \+ lattage.*$/, '')} ${mm(l.thickness)} mm` };
    else if (r.how === 'neglected') d = { t: l.thickness, material: key, name: base, membrane: true, vapour: l.role === 'vapour-barrier' };
    else if (r.how === 'declared-U' || r.how === 'sandwich-layers') d = { t: l.thickness, lambda: r.R !== undefined ? l.thickness / 1000 / r.R : undefined, material: key, name: `${base} ${mm(l.thickness)} mm` };
    else d = { t: l.thickness, lambda: r.lambda, material: key, name: `${base} ${mm(l.thickness)} mm` };
    // lattage compté dans le λ de la couche (λ équivalent) : dessiné en plus dans la coupe du mur courant
    if (l.battens && r.battens) d = { ...d, name: `${d.name} + lattage ${mm(l.battens.width)} mm tous les ${mm(l.battens.spacing)} mm`, battens: { ...l.battens } };
    if (vented !== undefined) outer.push(d);
    else {
      indexMap.set(i, layers.length);
      layers.push(d);
    }
  });
  let framing: WallDrawFraming | undefined;
  const f = c.framing;
  const fi = f ? indexMap.get(f.layer) : undefined;
  if (f && fi !== undefined) {
    const depth = f.depth ?? layers[fi].t;
    framing = {
      material: f.material,
      name: framingName({ ...f, depth }, lib),
      width: f.width,
      depth: Math.min(depth, layers[fi].t),
      spacing: f.spacing,
      layer: fi,
      wall: f.wall,
      shape: f.shape ?? (f.wall ? 'tube' : 'solid'),
    };
  }
  // couches posées par l'extérieur, tout autour : la paroi dépasse de leur épaisseur, devant les poteaux et les rives
  let outT = 0;
  c.layers.forEach((l, i) => {
    if (!l.outside) return;
    const r = resolveLayer(l, i, lib, 'horizontal');
    if (r.how !== 'neglected') outT += l.thickness;
  });
  const pose = outT > 0 ? { out: outT, overPosts: true, overRims: true, fromLayers: true } : undefined;
  return { key: c.key, name: c.name, layers, ...(vented ? { vented } : {}), ...(vented && ventedBattens ? { ventedBattens } : {}), outer, ...(framing ? { framing } : {}), ...(pose ? { pose } : {}) };
}

/** Panneau sandwich seul posé dans l'ossature (comme le panneau Viewbox) : épaisseur, λ de l'âme, produit. */
function sandwichPanel(c: Construction, lib: ThermalLibrary): { t: number; core: number; material: string; name: string } | null {
  if (c.placement !== 'drawn' || c.layers.length !== 1 || c.framing) return null;
  const l = c.layers[0];
  const p = l.ref.product ? lib.products.get(l.ref.product) : undefined;
  if (!p || p.kind !== 'sandwich') return null;
  const core = p.lambdaDesign ?? p.lambdaD ?? p.layers?.find((x) => x.role === 'core')?.lambda;
  if (!core) return null;
  return { t: l.thickness, core, material: p.key, name: `${p.name.split(' — ')[0]} ${mm(l.thickness)}` };
}

/**
 * Construction Viewbox dont les murs sont la paroi type `c` : panneau sandwich dans l'ossature (inchangée si c'est
 * déjà le panneau de la construction), sinon paroi dessinée couche par couche.
 */
export function buildWithWall(b: ViewboxBuild, c: Construction | undefined, lib: ThermalLibrary): ViewboxBuild {
  if (!c) return b;
  const panel = sandwichPanel(c, lib);
  if (panel) {
    if (panel.t === b.wall.t && panel.material === b.wall.material && panel.core === b.wall.core) return b;
    return { ...b, key: `${b.key}+${c.key}`, wall: { ...b.wall, ...panel, draw: undefined } };
  }
  return { ...b, key: `${b.key}+${c.key}`, wall: { ...b.wall, draw: wallDrawOf(c, lib) } };
}

/** Doublage intérieur ajouté à une paroi dessinée (couche continue sur la face intérieure, poteaux compris). */
export function drawWithLining(d: WallDraw, t: number, lambda: number): WallDraw {
  return {
    ...d,
    key: `${d.key}+doublage${t}`,
    layers: [{ t, lambda, material: 'PIR-022', name: `Doublage intérieur PIR ${mm(t)} mm` }, ...d.layers],
    framing: d.framing ? { ...d.framing, layer: d.framing.layer + 1 } : undefined,
    Ueq: undefined,
  };
}
