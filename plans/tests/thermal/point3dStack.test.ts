// Ponts ponctuels 3D aux jonctions entre niveaux (box posée sur une box, vide réisolé par l'extérieur) : la coupe
// « jonction entre niveaux » composée avec la coupe en plan de l'angle / de la jonction de poteaux, deux étages
// chauffés ; identité χ = 0 sur un modèle extrudé ; intégration dans le bilan (les angles de la box du haut).
import { describe, expect, it } from 'vitest';
import { computePoint3D, point3dSpec } from '../../src/thermal/core/detail3d';
import { BUILD_VIEWBOX, STACK_BAND, STACK_GAP, stackBand, stackLevels } from '../../src/thermal/core/presets';
import { seedLibrary } from '../../src/thermal/library/seed';
import { materialLookup } from '../../src/thermal/library/merge';
import type { SceneIndex } from '../../src/core/types';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import type { DetailCache } from '../../src/thermal/core/study';
import { defaultSettings, runThermalStudy } from '../../src/thermal/core/study';

const lib = seedLibrary();
const lookup = materialLookup(lib);
const B = { ...BUILD_VIEWBOX, stack: { gap: STACK_GAP, band: stackBand(STACK_BAND) } };

describe('point 3D « angle × jonction entre niveaux »', () => {
  it('coupe verticale entre le bas de la rive du bas et le plancher du haut, deux locaux chauffés, mur des deux étages', () => {
    const s = point3dSpec(B, 'corner-out', 'stack');
    const L = stackLevels(B);
    expect(s.band).toEqual([0, L.fin]);
    expect(s.seeds.inMore).toHaveLength(1);
    expect(s.dims.capArea).toBe(0);
    expect(s.dims.height).toBeCloseTo(s.domain.z[1] - s.domain.z[0], 6);
  });

  it('modèle extrudé (mur sans poteau, jonction entre niveaux) : χ = 0', () => {
    const s = point3dSpec(B, 'box-junction', 'stack');
    const [x0, x1] = s.domain.x;
    s.plan = { ...s.plan, regions: [{ id: 'mur', name: 'mur', rect: { x: x0, y: -104, w: x1 - x0, h: 100 }, material: 'KINGSPAN-QUADCORE-100', lambda: 0.018 }] };
    const r = computePoint3D(s, lookup);
    expect(r.missing).toEqual([]);
    expect(Math.abs(r.chi)).toBeLessThan(1e-4);
  }, 180000);

  it('angle sortant et jonction de poteaux : calculés, bilan', () => {
    for (const kind of ['corner-out', 'box-junction'] as const) {
      const r = computePoint3D(point3dSpec(B, kind, 'stack'), lookup);
      expect(r.missing).toEqual([]);
      expect(r.balance).toBeLessThan(1e-6);
      expect(Number.isFinite(r.chi)).toBe(true);
      expect(Math.abs(r.chi)).toBeLessThan(2);
    }
  }, 240000);
});

describe('bilan : angles de la box du haut au-dessus de la jonction entre niveaux', () => {
  it('2 box superposées, vide réisolé, option 3D : 4 points « × jonction entre niveaux », comptés dans H_T', () => {
    const box = (id: string, y: number) => ({ id, y, frame: makeModuleFrame(id, { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [0, y, 0] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]) });
    const boxes = [box('VBX-01', 0), box('VBX-02', 3080)];
    const frames = new Map<string, ModuleFrame>(boxes.map((b) => [b.id, b.frame]));
    const index = {
      modules: boxes.map((b) => ({ id: b.id, nodeId: b.id, name: b.id, level: b.y > 0 ? 1 : 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' })),
      nodes: [],
      levels: [],
    } as unknown as SceneIndex;
    const topo = buildTopology({ index, frames, catalogue: new Map(SEED_CATALOGUE.map((c) => [c.ref, c])) });
    const env = buildEnvelope(topo, { stackGap: 'closed' });
    const cache: DetailCache = new Map();
    const r = runThermalStudy(env, { ...defaultSettings(), stackGap: 'insulated', points3d: true }, lib, { cache });
    const stack = (r.points ?? []).filter((p) => p.zone === 'stack');
    expect(stack.reduce((n, p) => n + p.count, 0)).toBe(4);
    expect(stack.every((p) => p.chi !== undefined)).toBe(true);
    expect(r.notVerified.some((t) => /jonctions entre niveaux/.test(t))).toBe(false);
  }, 400000);
});
