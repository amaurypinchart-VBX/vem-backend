// Toiture et plancher plus libres (A. Pinchart 01.12.2026 : « au niveau des toits et plancher je devrais aussi être plus
// libre ») : couches en plus sur le panneau / la plaque, plafond sous les gîtes, couches sous tout le plancher, gîtes /
// solives en bois ou en tube — dessinés dans toutes les coupes, comptés dans les U et dans la condensation.
import { describe, expect, it } from 'vitest';
import { BUILD_VIEWBOX, floorEdge, floorJunction, floorPeriod, roofEdge, roofJunction, roofPeriod, stackEdge, roofLevels, floorLevels } from '../../src/thermal/core/presets';
import type { BuildLayer, ViewboxBuild } from '../../src/thermal/core/presets';
import { computeDetail } from '../../src/thermal/core/detail';
import { computePoint3D, point3dSpec } from '../../src/thermal/core/detail3d';
import { seedLibrary } from '../../src/thermal/library/seed';
import { materialLookup } from '../../src/thermal/library/merge';
import { vapourElements } from '../../src/thermal/core/vapour';

const lib = seedLibrary();
const lookup = materialLookup(lib);
const L = (material: string, t: number, lambda: number, name: string): BuildLayer => ({ t, lambda, material, name });
const pir = (t: number) => L('PIR-022', t, 0.022, `PIR ${t} mm`);
const free: ViewboxBuild = {
  ...BUILD_VIEWBOX,
  key: 'libre',
  roof: { ...BUILD_VIEWBOX.roof, above: [pir(60), L('OSB-650', 18, 0.13, 'OSB 18 mm')], below: [L('PLATRE-900', 12.5, 0.25, 'Plâtre 12,5 mm')] },
  floor: { ...BUILD_VIEWBOX.floor, above: [pir(40)], under: pir(40), below: [L('FIBRE-CIMENT-1400', 10, 0.35, 'Fibre-ciment 10 mm')] },
};

describe('toiture / plancher par couches', () => {
  it('niveaux : couches en plus comptées dans la hauteur', () => {
    expect(roofLevels(free, 160).roofTop).toBe(roofLevels(BUILD_VIEWBOX, 160).roofTop + 78);
    expect(floorLevels(free, 160).fin).toBe(floorLevels(BUILD_VIEWBOX, 160).fin + 40);
  });

  it('périodes : U plus bas avec l’isolant par-dessus, le plafond, l’isolant sous le plancher', () => {
    const r0 = computeDetail(roofPeriod(BUILD_VIEWBOX), lookup);
    const r1 = computeDetail(roofPeriod(free), lookup);
    expect(r1.missing).toEqual([]);
    expect(r1.Ueq as number).toBeLessThan((r0.Ueq as number) * 0.55);
    const f0 = computeDetail(floorPeriod(BUILD_VIEWBOX), lookup);
    const f1 = computeDetail(floorPeriod(free), lookup);
    expect(f1.missing).toEqual([]);
    expect(f1.Ueq as number).toBeLessThan(f0.Ueq as number);
    expect(roofPeriod(free).regions.some((x) => x.name === 'Plâtre 12,5 mm')).toBe(true);
    expect(floorPeriod(free).regions.some((x) => x.name === 'Fibre-ciment 10 mm')).toBe(true);
  });

  it('gîtes en bois massif : moins de pont thermique que le C acier', () => {
    const steel = computeDetail(roofPeriod(BUILD_VIEWBOX), lookup);
    const wood = computeDetail(roofPeriod({ ...BUILD_VIEWBOX, key: 'bois', roof: { ...BUILD_VIEWBOX.roof, joist: { ...BUILD_VIEWBOX.roof.joist, shape: 'solid', material: 'BOIS-RESINEUX-500' } } }), lookup);
    expect(wood.missing).toEqual([]);
    expect(wood.Ueq as number).toBeLessThan(steel.Ueq as number);
    const tube = computeDetail(floorPeriod({ ...BUILD_VIEWBOX, key: 'bois-pl', floor: { ...BUILD_VIEWBOX.floor, joist: { ...BUILD_VIEWBOX.floor.joist, shape: 'solid', b: 60, h: 100 } } }), lookup);
    expect(tube.missing).toEqual([]);
  });

  it('rives, jonctions, entre niveaux : calculables (pas de fuite d’air), les couches dessinées', () => {
    for (const spec of [roofEdge(free), floorEdge(free), roofJunction(free), floorJunction(free), stackEdge(free)]) {
      const d = computeDetail(spec, lookup);
      expect(d.missing, spec.name).toEqual([]);
      expect(d.psiE, spec.name).toBeDefined();
    }
    expect(roofEdge(free).regions.some((x) => x.name === 'OSB 18 mm')).toBe(true);
    expect(roofEdge(free).regions.some((x) => x.name === 'Plâtre 12,5 mm')).toBe(true);
    expect(floorEdge(free).regions.some((x) => x.name === 'Fibre-ciment 10 mm')).toBe(true);
    // l'isolant par-dessus la toiture couvre aussi la rive : la rive haute est plus chaude
    const r0 = computeDetail(roofEdge(BUILD_VIEWBOX), lookup);
    const r1 = computeDetail(roofEdge({ ...BUILD_VIEWBOX, key: 'dessus', roof: { ...BUILD_VIEWBOX.roof, above: [pir(80)] } }), lookup);
    expect(r1.fRsi as number).toBeGreaterThanOrEqual((r0.fRsi as number) - 1e-6);
  }, 120000);

  it('3D : angle sortant × rive haute avec les couches en plus, sans fuite', () => {
    const r = computePoint3D(point3dSpec(free, 'corner-out', 'top'), lookup);
    expect(r.missing).toEqual([]);
    expect(Math.abs(r.chi)).toBeLessThan(0.5);
  }, 120000);

  it('condensation : les couches en plus sont dans la toiture et le plancher, dans l’ordre intérieur → extérieur', () => {
    const els = vapourElements({}, free, lib, {});
    const roof = els.find((e) => e.element === 'roof')!;
    const floor = els.find((e) => e.element === 'floor')!;
    expect(roof.layers[0].name).toBe('Plâtre 12,5 mm');
    expect(roof.layers.map((l) => l.name).slice(-2)[0]).toBe('OSB 18 mm');
    expect(floor.layers[floor.layers.length - 1].name).toBe('Fibre-ciment 10 mm');
  });
});
