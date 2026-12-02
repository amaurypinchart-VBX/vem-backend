// Condensation dans les parois de l'étude (T11) : couches des murs (paroi type, au droit de l'isolant, sans ce qui est
// au-delà d'une lame d'air ventilée), de la toiture et du plancher de la construction Viewbox, avec leur résistance à la
// vapeur (μ des matériaux, sd des membranes / produits, peaux acier étanches) ; conditions du local le plus humide ;
// Glaser aux conditions de calcul, et mois par mois quand le climat mensuel est saisi. Pur.
import type { ThermalLibrary } from '../library/merge';
import type { Construction, ConstructionLayer } from './types';
import type { BuildLayer, ViewboxBuild } from './presets';
import { layerR } from './presets';
import { computeConstruction } from './layers';
import { RS } from './surface';
import type { Climate } from './zones';
import { psat } from './zones';
import type { GlaserMonthly, GlaserResult, VapourLayer } from './glaser';
import { glaserHygro, glaserMonthlyHygro, sdAt } from './hygro';

export type VapourElement = 'wall' | 'roof' | 'floor';

/**
 * Rôle d'une couche dans la paroi (T14, fiche des couches) : revêtement / panneau intérieur, isolant, pare-vapeur /
 * frein-vapeur, pare-pluie, lame d'air, panneau à peaux métalliques (étanche des deux côtés), étanchéité de toiture,
 * ossature, bardage.
 */
export type SheetKind = 'finish' | 'board' | 'insulation' | 'vapour' | 'breather' | 'air' | 'panel' | 'waterproofing' | 'structure' | 'cladding';

export interface VapourCheck {
  element: VapourElement;
  /** paroi type / toiture / plancher */
  name: string;
  layers: VapourLayer[];
  /** rôle de chaque couche (fiche des couches, T14) */
  kinds?: SheetKind[];
  rsi: number;
  rse: number;
  /** local le plus humide (pression de vapeur la plus haute) */
  room: { theta: number; rh: number; label: string; use?: string };
  thetaE: number;
  phiE: number;
  result: GlaserResult;
  monthly?: GlaserMonthly;
}

/** Valeurs de vapeur saisies dans l'étude (sd d'une couche en m, par clé de matériau / produit). */
export type VapourOverrides = Record<string, number>;

/** Résistance à la vapeur d'une couche de matériau / produit (sd en m pour l'épaisseur d en mm). */
function vapourOf(key: string | undefined, d: number, lib: ThermalLibrary, sdOverride: VapourOverrides): Pick<VapourLayer, 'sd' | 'tight' | 'key' | 'suggested' | 'sdCurve'> {
  if (!key) return {};
  if (sdOverride[key] !== undefined) return { key, sd: sdOverride[key] };
  const m = lib.materials.get(key);
  if (m) {
    if (m.vapourTight) return { key, tight: true };
    if (m.mu !== undefined) return { key, sd: (m.mu * d) / 1000, suggested: m.status !== 'known' };
    if (m.family === 'air') return { key, sd: d / 1000 };
    return { key };
  }
  const p = lib.products.get(key);
  if (p) {
    if (p.sdCurve?.length) return { key, sd: sdAt(p.sdCurve, 0.5), sdCurve: p.sdCurve, suggested: p.status !== 'known' };
    if (p.sd !== undefined) return { key, sd: p.sd, suggested: p.status !== 'known' };
    // panneau à peaux métalliques : étanche
    if (p.layers?.some((x) => x.role === 'skin' && x.material && lib.materials.get(x.material)?.vapourTight)) return { key, tight: true };
    if (p.mu !== undefined) return { key, sd: (p.mu * d) / 1000, suggested: p.status !== 'known' };
    return { key };
  }
  return { key };
}

function buildLayer(l: BuildLayer, lib: ThermalLibrary, sd: VapourOverrides): VapourLayer {
  return { name: l.name, d: l.t, R: layerR(l), ...vapourOf(l.material, l.t, lib, sd) };
}

/** Rôle d'une couche d'après son matériau / produit (toiture, plancher, couches libres). */
export function kindOfKey(key: string | undefined, lib: ThermalLibrary): SheetKind {
  if (!key) return 'board';
  if (key === 'PARE-VAPEUR') return 'vapour';
  if (key === 'PARE-PLUIE') return 'breather';
  const p = lib.products.get(key);
  if (p) {
    if (p.kind === 'sandwich') return 'panel';
    if (p.accessory?.role === 'breather') return 'breather';
    if (p.kind === 'membrane' || p.accessory) return 'vapour';
    if (p.kind === 'insulation') return 'insulation';
    return 'board';
  }
  const m = lib.materials.get(key);
  const f = m?.family;
  if (f === 'insulation') return 'insulation';
  if (f === 'membrane') return /EPDM|BITUME/.test(key) ? 'waterproofing' : 'vapour';
  if (f === 'air') return 'air';
  if (f === 'steel' || f === 'aluminium' || f === 'stainless') return 'structure';
  return 'board';
}

/** Famille du matériau d'une couche (bois, panneau, béton…) — pour les règles de l'art. */
export function familyOfKey(key: string | undefined, lib: ThermalLibrary): string | undefined {
  if (!key) return undefined;
  return lib.materials.get(key)?.family ?? lib.products.get(key)?.family ?? (lib.products.get(key)?.kind === 'board' ? 'board' : undefined);
}

/** Couches des trois parois de l'étude, de l'intérieur vers l'extérieur. */
export function vapourElements(
  wall: { construction?: { name: string; layers: ConstructionLayer[] } },
  build: ViewboxBuild,
  lib: ThermalLibrary,
  sd: VapourOverrides = {},
): Array<{ element: VapourElement; name: string; layers: VapourLayer[]; kinds: SheetKind[]; rsi: number; rse: number }> {
  const out: Array<{ element: VapourElement; name: string; layers: VapourLayer[]; kinds: SheetKind[]; rsi: number; rse: number }> = [];
  const c = wall.construction;
  if (c) out.push({ element: 'wall', ...constructionVapour(c as Construction, lib, sd) });
  // de l'intérieur vers l'extérieur : plafond sous les gîtes (dernière couche = la plus basse), isolant, panneau, couches en plus, membrane
  const k = (l: BuildLayer) => kindOfKey(l.material, lib);
  const roofL = [...[...(build.roof.below ?? [])].reverse(), build.roof.ins, build.roof.panel, ...(build.roof.above ?? []), ...(build.roof.membrane ? [build.roof.membrane] : [])];
  const roofK: SheetKind[] = roofL.map((l) => (l === build.roof.panel ? (l.skins ? 'panel' : k(l)) : l === build.roof.membrane ? 'waterproofing' : l === build.roof.ins ? 'insulation' : k(l)));
  out.push({ element: 'roof', name: 'Toiture', layers: roofL.map(b), kinds: roofK, rsi: RS.si.up, rse: RS.se });
  const fl = build.floor;
  const floorL = [...(fl.finish ? [fl.finish] : []), ...[...(fl.above ?? [])].reverse(), fl.board, fl.ins, ...(fl.under ? [fl.under] : []), ...(fl.below ?? [])];
  const floorK: SheetKind[] = floorL.map((l) => (l === fl.finish ? 'finish' : l === fl.board ? 'board' : l === fl.ins || l === fl.under ? 'insulation' : k(l)));
  out.push({ element: 'floor', name: 'Plancher', layers: floorL.map(b), kinds: floorK, rsi: RS.si.down, rse: RS.se });
  return out;
  function b(l: BuildLayer) {
    return buildLayer(l, lib, sd);
  }
}

/**
 * Couches d'une paroi type de la bibliothèque pour la condensation (au droit de l'isolant, sans ce qui est au-delà
 * d'une lame d'air ventilée), avec leur rôle (fiche des couches) — murs de l'étude Viewbox et toutes les parois d'un
 * bâtiment saisi (T15).
 */
export function constructionVapour(c: Construction, lib: ThermalLibrary, sd: VapourOverrides = {}): { name: string; layers: VapourLayer[]; kinds: SheetKind[]; rsi: number; rse: number } {
  const r = computeConstruction(c as Parameters<typeof computeConstruction>[0], lib);
  const kept = r.layers.filter((l) => !l.excluded && !(l.role === 'air' && l.vent === 'ventilated'));
  const insIdx = kept.map((l) => c.layers[l.index]?.role).lastIndexOf('insulation');
  const kinds: SheetKind[] = kept.map((l, i) => {
    const cl = c.layers[l.index];
    const key = cl?.ref.product ?? cl?.ref.material;
    const p = key ? lib.products.get(key) : undefined;
    if (p?.kind === 'sandwich') return 'panel';
    switch (cl?.role) {
      case 'insulation':
        return 'insulation';
      case 'vapour-barrier':
        return 'vapour';
      case 'membrane':
        return kindOfKey(key, lib) === 'breather' || (insIdx >= 0 && i > insIdx) ? 'breather' : 'vapour';
      case 'air':
        return 'air';
      case 'structure':
        return 'structure';
      case 'cladding':
        return 'cladding';
      case 'finish':
        return 'finish';
      default:
        return kindOfKey(key, lib);
    }
  });
  const layers: VapourLayer[] = kept
    .map((l) => {
      const cl = c.layers[l.index];
      const key = cl?.ref.product ?? cl?.ref.material;
      const base: VapourLayer = { name: l.name, d: l.thickness, R: l.R ?? 0 };
      if (cl?.role === 'air' || cl?.air) return { ...base, sd: l.thickness / 1000 };
      // sd saisi sur la couche (fiche du produit) : prime, sauf une valeur saisie dans l'étude pour ce matériau
      if (cl?.sd !== undefined && key && sd[key] === undefined) return { ...base, key, sd: cl.sd };
      return { ...base, ...vapourOf(key, l.thickness, lib, sd) };
    });
  return { name: c.name, layers, kinds, rsi: r.rsi, rse: r.rse };
}

/** Glaser des trois parois pour les locaux de l'étude (le plus humide) et le climat (calcul + mensuel s'il est saisi). */
export function vapourChecks(
  elements: ReturnType<typeof vapourElements>,
  rooms: Array<{ theta: number; rh: number; label: string; use?: string }>,
  climate: Climate,
): VapourCheck[] {
  if (!rooms.length) return [];
  const room = rooms.reduce((a, r) => (r.rh * psat(r.theta) > a.rh * psat(a.theta) ? r : a), rooms[0]);
  // les 12 mois remplis (une saisie partielle est gardée dans les réglages, pas calculée)
  const months = climate.months?.length === 12 && climate.months.every((m) => Number.isFinite(m?.theta) && Number.isFinite(m?.rh)) ? climate.months : undefined;
  return elements.map((e) => {
    const result = glaserHygro(e.layers, { thetaI: room.theta, phiI: room.rh, thetaE: climate.thetaE, phiE: climate.rhE, rsi: e.rsi, rse: e.rse }).result;
    const monthly = months ? glaserMonthlyHygro(e.layers, { rsi: e.rsi, rse: e.rse }, months.map((m) => ({ thetaI: room.theta, phiI: room.rh, thetaE: m.theta, phiE: m.rh }))) : undefined;
    return { ...e, room, thetaE: climate.thetaE, phiE: climate.rhE, result, ...(monthly ? { monthly } : {}) };
  });
}
