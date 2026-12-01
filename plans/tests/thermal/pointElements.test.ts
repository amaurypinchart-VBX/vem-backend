// Ponts ponctuels saisis (pieds sous la rive basse, traversées de mur / toiture / plancher) : χ = L3D avec − sans
// l'élément sur la même grille. Les géométries ci-dessous sont des données de test, pas des produits.
import { describe, expect, it } from 'vitest';
import type { PointElement } from '../../src/thermal/core/pointElements';
import { computeElement, elementCount, elementMissing, elementModel, elementSection, squareOf } from '../../src/thermal/core/pointElements';
import { BUILD_VIEWBOX } from '../../src/thermal/core/presets';
import { seedLibrary } from '../../src/thermal/library/seed';
import { materialLookup } from '../../src/thermal/library/merge';

const lookup = materialLookup(seedLibrary());
const pipe = (over: Partial<PointElement> = {}): PointElement => ({ id: 'p', name: 'Tuyau', kind: 'through', element: 'wall', material: 'ACIER', shape: 'round', d: 48, t: 3, out: 100, in: 50, count: 2, ...over });
const foot = (over: Partial<PointElement> = {}): PointElement => ({ id: 'f', name: 'Pieds', kind: 'foot', material: 'ACIER', shape: 'rect', w: 80, h: 80, t: 4, out: 150, ...over });

describe('géométrie', () => {
  it('rond = carré de même section, tube = vide intérieur ; données manquantes', () => {
    expect(squareOf(100) ** 2).toBeCloseTo((Math.PI * 100 ** 2) / 4, 6);
    expect(elementSection(pipe())).toMatchObject({ a: squareOf(48), ia: squareOf(42) });
    expect(elementSection(pipe({ t: undefined }))?.ia).toBeUndefined();
    expect(elementMissing(pipe({ d: undefined }), lookup)).toContain('diamètre');
    expect(elementMissing(foot({ out: 0 }), lookup)).toContain('hauteur du pied');
    expect(elementMissing(pipe({ material: 'INCONNU' }), lookup)).toContain('matériau (λ)');
  });
  it('nombre : saisi, sinon 6 pieds par box posée au sol', () => {
    expect(elementCount(foot(), 3)).toBe(18);
    expect(elementCount(foot({ count: 4 }), 3)).toBe(4);
    expect(elementCount(pipe(), 3)).toBe(2);
  });
  it('traversée : à travers toute l’épaisseur, dépasse dehors et dedans ; pied sous la réception', () => {
    const m = elementModel(pipe(), BUILD_VIEWBOX)!;
    const b = m.boxes[0].box;
    expect(b[4] - b[1]).toBeCloseTo(100 + 50 + 100, 0); // panneau 100 + dehors 100 + dedans 50
    const f = elementModel(foot(), BUILD_VIEWBOX)!;
    expect(f.vertical).toBe(true);
    expect(f.boxes[0].region.name).toMatch(/Réception/);
    expect(f.boxes[1].box[2]).toBeCloseTo(-15 - 150, 6);
  });
});

describe('χ en 3D', () => {
  it('tuyau acier dans le mur QuadCore : χ > 0 ; PVC < acier ; tube < plein', () => {
    const steel = computeElement(pipe(), BUILD_VIEWBOX, lookup);
    const pvc = computeElement(pipe({ material: 'PVC' }), BUILD_VIEWBOX, lookup);
    const solid = computeElement(pipe({ t: undefined }), BUILD_VIEWBOX, lookup);
    for (const r of [steel, pvc, solid]) expect(r.missing).toEqual([]);
    expect(steel.chi as number).toBeGreaterThan(0);
    expect(pvc.chi as number).toBeLessThan(steel.chi as number);
    expect(solid.chi as number).toBeGreaterThan(steel.chi as number);
    expect(steel.chi as number).toBeLessThan(0.5);
  }, 240000);

  it('traversée de la toiture et du plancher : calculées', () => {
    for (const element of ['roof', 'floor'] as const) {
      const r = computeElement(pipe({ element }), BUILD_VIEWBOX, lookup);
      expect(r.missing).toEqual([]);
      expect(r.chi as number).toBeGreaterThan(0);
    }
  }, 240000);

  it('pied acier sous la rive basse : χ > 0, plus fort avec un pied plus massif', () => {
    const thin = computeElement(foot(), BUILD_VIEWBOX, lookup);
    const solid = computeElement(foot({ t: undefined }), BUILD_VIEWBOX, lookup);
    expect(thin.missing).toEqual([]);
    expect(thin.chi as number).toBeGreaterThan(0);
    expect(solid.chi as number).toBeGreaterThanOrEqual(thin.chi as number);
  }, 240000);
});

describe('bilan de l’étude', () => {
  it('pieds (6 par box au sol) et traversée comptés dans H_T ; données manquantes = à saisir, pas comptées', async () => {
    const { makeModuleFrame } = await import('../../src/core/views');
    const { buildTopology } = await import('../../src/loading/topology/build');
    const { SEED_CATALOGUE } = await import('../../src/loading/library/catalogue');
    const { buildEnvelope } = await import('../../src/thermal/core/envelope');
    const { defaultSettings, runThermalStudy } = await import('../../src/thermal/core/study');
    const frame = makeModuleFrame('VBX-01', { xAxis: [1, 0, 0], yAxis: [0, 0, 1], up: [0, 1, 0], origin: [0, 0, 0] }, [0, 0, 0], [5900, 2500, 3080]);
    const index = { modules: [{ id: 'VBX-01', nodeId: 'VBX-01', name: 'VBX-01', level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' }], nodes: [], levels: [] };
    const topo = buildTopology({ index: index as never, frames: new Map([['VBX-01', frame]]), catalogue: new Map(SEED_CATALOGUE.map((c) => [c.ref, c])) });
    const env = buildEnvelope(topo);
    expect(env.counts.ground).toBe(1);
    const lib = seedLibrary();
    const base = runThermalStudy(env, defaultSettings(), lib);
    const s = { ...defaultSettings(), pointElements: [pipe({ count: 3 }), foot({ id: 'f2', w: undefined, h: undefined })] };
    const r = runThermalStudy(env, s, lib);
    expect(r.elements).toHaveLength(2);
    const p = r.elements!.find((e) => e.id === 'p')!;
    expect(p.count).toBe(3);
    expect(p.H).toBeCloseTo((p.chi as number) * 3, 9);
    const f = r.elements!.find((e) => e.id === 'f2')!;
    expect(f.count).toBe(6);
    expect(f.chi).toBeUndefined();
    expect(r.toVerify.some((t) => /Pieds : largeur et hauteur/.test(t))).toBe(true);
    expect((r.H as number) - (base.H as number)).toBeCloseTo(r.Helements as number, 6);
    expect(r.postes.some((x) => x.key === 'elements')).toBe(true);
  }, 400000);
});
