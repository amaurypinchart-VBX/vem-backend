// Condensation dans les parois de l'étude (T11) : couches des murs (paroi type, au droit de l'isolant, sans ce qui est
// au-delà d'une lame d'air ventilée), de la toiture et du plancher de la construction Viewbox, avec leur résistance à la
// vapeur (μ des matériaux, sd des membranes / produits, peaux acier étanches) ; conditions du local le plus humide ;
// Glaser aux conditions de calcul, et mois par mois quand le climat mensuel est saisi. Pur.
import type { ThermalLibrary } from '../library/merge';
import type { ConstructionLayer } from './types';
import type { BuildLayer, ViewboxBuild } from './presets';
import { layerR } from './presets';
import { computeConstruction } from './layers';
import { RS } from './surface';
import type { Climate } from './zones';
import { psat } from './zones';
import type { GlaserMonthly, GlaserResult, VapourLayer } from './glaser';
import { glaser, glaserMonthly } from './glaser';

export type VapourElement = 'wall' | 'roof' | 'floor';

export interface VapourCheck {
  element: VapourElement;
  /** paroi type / toiture / plancher */
  name: string;
  layers: VapourLayer[];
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
function vapourOf(key: string | undefined, d: number, lib: ThermalLibrary, sdOverride: VapourOverrides): Pick<VapourLayer, 'sd' | 'tight' | 'key' | 'suggested'> {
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

/** Couches des trois parois de l'étude, de l'intérieur vers l'extérieur. */
export function vapourElements(
  wall: { construction?: { name: string; layers: ConstructionLayer[] } },
  build: ViewboxBuild,
  lib: ThermalLibrary,
  sd: VapourOverrides = {},
): Array<{ element: VapourElement; name: string; layers: VapourLayer[]; rsi: number; rse: number }> {
  const out: Array<{ element: VapourElement; name: string; layers: VapourLayer[]; rsi: number; rse: number }> = [];
  const c = wall.construction;
  if (c) {
    const r = computeConstruction(c as Parameters<typeof computeConstruction>[0], lib);
    const layers: VapourLayer[] = r.layers
      .filter((l) => !l.excluded && !(l.role === 'air' && l.vent === 'ventilated'))
      .map((l) => {
        const cl = c.layers[l.index];
        const key = cl?.ref.product ?? cl?.ref.material;
        const base: VapourLayer = { name: l.name, d: l.thickness, R: l.R ?? 0 };
        if (cl?.role === 'air' || cl?.air) return { ...base, sd: l.thickness / 1000 };
        // sd saisi sur la couche (fiche du produit) : prime, sauf une valeur saisie dans l'étude pour ce matériau
        if (cl?.sd !== undefined && key && sd[key] === undefined) return { ...base, key, sd: cl.sd };
        return { ...base, ...vapourOf(key, l.thickness, lib, sd) };
      });
    out.push({ element: 'wall', name: c.name, layers, rsi: r.rsi, rse: r.rse });
  }
  // de l'intérieur vers l'extérieur : plafond sous les gîtes (dernière couche = la plus basse), isolant, panneau, couches en plus, membrane
  const roof = [...[...(build.roof.below ?? [])].reverse().map(b), b(build.roof.ins), b(build.roof.panel), ...(build.roof.above ?? []).map(b), ...(build.roof.membrane ? [b(build.roof.membrane)] : [])];
  out.push({ element: 'roof', name: 'Toiture', layers: roof, rsi: RS.si.up, rse: RS.se });
  const fl = build.floor;
  const floor = [...(fl.finish ? [b(fl.finish)] : []), ...[...(fl.above ?? [])].reverse().map(b), b(fl.board), b(fl.ins), ...(fl.under ? [b(fl.under)] : []), ...(fl.below ?? []).map(b)];
  out.push({ element: 'floor', name: 'Plancher', layers: floor, rsi: RS.si.down, rse: RS.se });
  return out;
  function b(l: BuildLayer) {
    return buildLayer(l, lib, sd);
  }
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
    const result = glaser(e.layers, { thetaI: room.theta, phiI: room.rh, thetaE: climate.thetaE, phiE: climate.rhE, rsi: e.rsi, rse: e.rse });
    const monthly = months ? glaserMonthly(e.layers, { rsi: e.rsi, rse: e.rse }, months.map((m) => ({ thetaI: room.theta, phiI: room.rh, thetaE: m.theta, phiE: m.rh }))) : undefined;
    return { ...e, room, thetaE: climate.thetaE, phiE: climate.rhE, result, ...(monthly ? { monthly } : {}) };
  });
}
