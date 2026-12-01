// T9 : ponts ponctuels χ en 3D (EN ISO 10211) — solveur 3D, identité χ = 0 sur un modèle extrudé, angles Viewbox,
// intégration dans le bilan de l'étude.
import { describe, expect, it } from 'vitest';
import { solveFv3 } from '../../src/thermal/core/fv3d';
import { computePoint3D, point3dSpec } from '../../src/thermal/core/detail3d';
import { BUILD_VIEWBOX } from '../../src/thermal/core/presets';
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

describe('solveur 3D', () => {
  it('paroi plane à deux couches : U exact (1D), bilan d’énergie', () => {
    // x : air ext | 100 mm λ 0,04 | 50 mm λ 0,2 | air int ; 2 × 3 cellules en y, z (1 m × 1 m)
    const xs = [-10, 0, 50, 100, 125, 150, 160];
    const ys = [0, 400, 1000];
    const zs = [0, 300, 700, 1000];
    const nx = xs.length - 1;
    const n = nx * (ys.length - 1) * (zs.length - 1);
    const lambda = new Float64Array(n);
    const air = new Uint8Array(n);
    for (let c = 0; c < n; c++) {
      const i = c % nx;
      if (i === 0) air[c] = 2;
      else if (i === nx - 1) air[c] = 1;
      else lambda[c] = i <= 2 ? 0.04 : 0.2;
    }
    const sol = solveFv3({ xs, ys, zs, lambda, air, rsiOf: () => 0.13, rse: 0.04 });
    const U = 1 / (0.13 + 0.1 / 0.04 + 0.05 / 0.2 + 0.04);
    expect(sol.phiIn).toBeCloseTo(U * 1, 9);
    expect(sol.balance).toBeLessThan(1e-9);
  });

  it('modèle extrudé (mur sans poteau sous une rive) : χ = 0', () => {
    const s = point3dSpec(BUILD_VIEWBOX, 'box-junction', 'top');
    const [x0, x1] = s.domain.x;
    s.plan = { ...s.plan, regions: [{ id: 'mur', name: 'mur', rect: { x: x0, y: -104, w: x1 - x0, h: 100 }, material: 'KINGSPAN-QUADCORE-100', lambda: 0.018 }] };
    const r = computePoint3D(s, lookup);
    expect(r.missing).toEqual([]);
    expect(Math.abs(r.chi)).toBeLessThan(1e-4);
  }, 120000);
});

describe('angles Viewbox', () => {
  it('angle sortant × rive haute / basse, jonction de poteaux × rive haute : χ calculé, symétrique, bilan', () => {
    const top = computePoint3D(point3dSpec(BUILD_VIEWBOX, 'corner-out', 'top'), lookup);
    const bottom = computePoint3D(point3dSpec(BUILD_VIEWBOX, 'corner-out', 'bottom'), lookup);
    const junction = computePoint3D(point3dSpec(BUILD_VIEWBOX, 'box-junction', 'top'), lookup);
    for (const r of [top, bottom, junction]) {
      expect(r.missing).toEqual([]);
      expect(r.balance).toBeLessThan(1e-6);
      expect(Math.abs(r.chi)).toBeLessThan(0.5);
    }
    // les deux façades d'un angle sortant sont les mêmes
    expect(top.L2D.a).toBeCloseTo(top.L2D.b, 6);
    // la rive haute ouverte sur le plénum : point le plus froid bas
    expect(top.fRsiCalc as number).toBeLessThan(0.5);
  }, 120000);
});

describe('dans l’étude', () => {
  it('option « ponts ponctuels 3D » : 4 angles en haut et en bas d’une box, χ dans H_T', () => {
    const frame = makeModuleFrame('VBX-01', { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [0, 0, 0] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]);
    const index = {
      modules: [{ id: 'VBX-01', nodeId: 'VBX-01', name: 'VBX-01', level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' }],
      nodes: [],
      levels: [],
    } as unknown as SceneIndex;
    const topo = buildTopology({ index, frames: new Map<string, ModuleFrame>([['VBX-01', frame]]), catalogue: new Map(SEED_CATALOGUE.map((c) => [c.ref, c])) });
    const env = buildEnvelope(topo, { elementHeight: () => undefined });
    const cache: DetailCache = new Map();
    const off = runThermalStudy(env, defaultSettings(), lib, { cache });
    const on = runThermalStudy(env, { ...defaultSettings(), points3d: true }, lib, { cache });
    expect(off.points).toBeUndefined();
    expect(on.points?.map((p) => `${p.kind}|${p.zone}|${p.count}`).sort()).toEqual(['corner-out|bottom|4', 'corner-out|top|4']);
    expect(on.H as number).toBeCloseTo((off.H as number) + (on.Hpoints as number), 9);
    expect(on.postes.some((p) => p.key === 'points3d')).toBe(true);
    expect(on.records.some((r) => r.key.startsWith('thermal.chi.'))).toBe(true);
    // ponts ponctuels calculés : plus dans « non vérifié » ; sans l'option : signalés non comptés
    expect(on.notVerified.some((t) => /angles et jonctions de poteaux/.test(t))).toBe(false);
    expect(off.notVerified[0]).toMatch(/non comptés/);
    expect(on.notVerified.some((t) => /Pieds et traversées/.test(t))).toBe(true);
    // les solutions et la pose automatique ne relancent pas le 3D : un appel rapide n'a pas de points
    expect(runThermalStudy(env, { ...defaultSettings(), points3d: true }, lib, { cache, fast: true }).points).toBeUndefined();
  }, 300000);
});
