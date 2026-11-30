// Paroi type avec ossature → période dessinée en 2D (une ossature au centre, coupures adiabatiques à mi-entraxe)
// → U équivalent par calcul numérique (spec § 5.1 : obligatoire quand du métal traverse l'isolant, comparaison
// à la méthode combinée pour le bois). Fonctions pures.
import type { Construction } from './types';
import type { DetailRegion, DetailSpec } from './detail';
import { VOID, computeDetail } from './detail';
import type { ConstructionResult } from './layers';
import { computeConstruction, resolveLayer } from './layers';
import { RS, flowOf } from './surface';
import type { ThermalLibrary } from '../library/merge';
import { materialLookup } from '../library/merge';
import { num } from './records';

/** Période 2D d'une paroi type à ossature ; null si une donnée manque ou s'il n'y a pas d'ossature. */
export function constructionPeriod(c: Construction, lib: ThermalLibrary): DetailSpec | null {
  const f = c.framing;
  if (!f) return null;
  const flow = flowOf(c.element);
  const layers = c.layers.map((l, i) => resolveLayer(l, i, lib, flow));
  const ventIdx = layers.findIndex((l) => l.vent === 'ventilated');
  const active = ventIdx >= 0 ? layers.slice(0, ventIdx) : layers;
  if (active.some((l) => l.R === undefined)) return null;
  const fm = lib.materials.get(f.material);
  if (!fm?.lambda) return null;
  // épaisseur suivant y : mur et toiture de l'intérieur (y = 0) vers l'extérieur (+y) ; plancher vers le bas (−y)
  const sign = c.element === 'floor' ? -1 : 1;
  const half = f.spacing / 2;
  const regions: DetailRegion[] = [];
  let y = 0;
  const bands: Array<{ a: number; b: number }> = [];
  let id = 0;
  for (const l of active) {
    const t = l.how === 'neglected' ? 0 : l.thickness;
    const a = y;
    const b = y + sign * t;
    bands.push({ a: Math.min(a, b), b: Math.max(a, b) });
    if (t > 0) {
      const lambda = l.lambda ?? t / 1000 / (l.R as number);
      regions.push({ id: `L${++id}`, name: l.name, rect: { x: -half, y: Math.min(a, b), w: f.spacing, h: t }, material: c.layers[l.index].ref.material ?? c.layers[l.index].ref.product ?? 'AIR', lambda, from: 'declared' });
    }
    y = b;
  }
  const band = bands[f.layer];
  if (!band) return null;
  const depth = f.depth ?? band.b - band.a;
  // ossature alignée sur la face extérieure de sa couche, vers l'intérieur
  const outer = sign > 0 ? band.b : band.a;
  const y0 = sign > 0 ? outer - depth : outer;
  const y1 = sign > 0 ? outer : outer + depth;
  const w2 = f.width / 2;
  const t = f.wall ?? 0;
  const shape = f.shape ?? (t > 0 ? 'tube' : 'solid');
  const fr = (x0: number, yy0: number, x1: number, yy1: number, name: string, material = f.material): DetailRegion => ({
    id: `F${++id}`,
    name,
    rect: { x: x0, y: yy0, w: x1 - x0, h: yy1 - yy0 },
    material,
    from: 'declared',
  });
  if (shape === 'solid' || t <= 0) regions.push(fr(-w2, y0, w2, y1, 'Ossature'));
  else if (shape === 'tube') regions.push(fr(-w2, y0, w2, y1, 'Ossature (tube)'), fr(-w2 + t, y0 + t, w2 - t, y1 - t, 'Ossature — intérieur', VOID));
  else
    regions.push(
      fr(-w2, y0, w2, y1, 'Ossature (C) — intérieur', VOID),
      fr(-w2, y0, -w2 + t, y1, 'Ossature (C) — âme'),
      fr(-w2, y0, w2, y0 + t, 'Ossature (C) — aile'),
      fr(-w2, y1 - t, w2, y1, 'Ossature (C) — aile'),
    );
  const total = y;
  const inY = sign > 0 ? Math.min(0, y0) - 150 : Math.max(0, y1) + 150;
  const outY = total + sign * 150;
  return {
    key: `PERIODE-${c.key}`,
    name: `${c.name} — période de l’ossature`,
    kind: 'period',
    section: c.element === 'wall' || c.element === 'partition' ? 'plan' : 'vertical',
    junction: 'period',
    regions,
    seeds: { in: [half / 2, inY], out: [half / 2, outY] },
    rse: ventIdx >= 0 ? RS.si[flow] : undefined,
    flanks: [],
    convention: 'external',
    periodWidth: f.spacing,
  };
}

/** Paroi type complète : 1D, puis U équivalent par le calcul 2D d'une période quand il y a une ossature. */
export function computeConstructionFull(c: Construction, lib: ThermalLibrary): ConstructionResult & { period?: DetailSpec } {
  const first = computeConstruction(c, lib);
  if (!c.framing) return first;
  const period = constructionPeriod(c, lib);
  if (!period) return first;
  const d = computeDetail(period, materialLookup(lib), { skipCondensation: true });
  if (d.Ueq === undefined || d.quality === 'incomplete') return { ...first, period };
  const rec = d.records.find((r) => r.key === 'thermal.Ueq');
  const record = {
    key: 'thermal.periodU',
    title: 'U équivalent de la paroi (calcul 2D d’une période)',
    clause: 'EN ISO 10211:2017 (calcul numérique) ; EN ISO 6946:2017 § 6.7.1',
    formula: 'U = L2D / entraxe',
    withValues: rec?.withValues ?? `U = ${num(d.Ueq, 3)} W/m²K`,
    result: d.Ueq,
  };
  return { ...computeConstruction(c, lib, { numerical: { U: d.Ueq, record } }), period };
}
