// Murs façade par façade : type de mur par côté (U × A par type, ponts thermiques de ce côté avec son mur), côté contre
// un bâtiment chauffé (b = 0 : mur, portes, ponts du côté ne comptent plus) ou un local non chauffé (× b).
import { describe, expect, it } from 'vitest';
import type { SceneIndex } from '../../src/core/types';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import type { DetailCache } from '../../src/thermal/core/study';
import { defaultSettings, locationSides, runThermalStudy, sideB } from '../../src/thermal/core/study';
import { wallsEverywhere } from '../../src/thermal/core/levers';
import { facadeRuns } from '../../src/thermal/report/facades';
import { seedLibrary } from '../../src/thermal/library/seed';
import { DEFAULT_RECIPE, wallFromRecipe } from '../../src/thermal/core/wallRecipe';

const lib = seedLibrary();
function twoBoxes() {
  const box = (id: string, x: number) => ({ id, frame: makeModuleFrame(id, { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [x, 0, 0] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]) });
  const boxes = [box('VBX-01', 0), box('VBX-02', 5900)];
  const frames = new Map<string, ModuleFrame>(boxes.map((b) => [b.id, b.frame]));
  const index = {
    modules: boxes.map((b) => ({ id: b.id, nodeId: b.id, name: b.id, level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' })),
    nodes: [],
    levels: [],
  } as unknown as SceneIndex;
  return buildTopology({ index, frames, catalogue: new Map(SEED_CATALOGUE.map((c) => [c.ref, c])) });
}

describe('façade par façade', () => {
  const env = buildEnvelope(twoBoxes());
  const runs = facadeRuns(env.facades);
  const cache: DetailCache = new Map();
  const base = runThermalStudy(env, defaultSettings(), lib, { cache, fast: true });

  it('façades avec leurs côtés ; b par côté', () => {
    expect(runs.length).toBe(4);
    expect(runs.every((r) => r.sides.length >= 1)).toBe(true);
    expect(runs.find((r) => r.sides.length === 2)).toBeDefined();
    expect(sideB({ sides: { x: { exposure: 'heated' } } }, 'x')).toBe(0);
    expect(sideB({ sides: { x: { exposure: 'unheated' } } }, 'x')).toBe(0.5);
    expect(sideB({ sides: { x: { exposure: 'unheated', b: 0.8 } } }, 'x')).toBe(0.8);
    expect(sideB({}, 'x')).toBe(1);
  });

  it('une façade contre un bâtiment chauffé : son mur et ses ponts ne comptent plus, l’angle reste', () => {
    const long = runs.find((r) => r.sides.length === 2)!;
    const sides = Object.fromEntries(long.sides.map((id) => [id, { exposure: 'heated' as const }]));
    const r = runThermalStudy(env, { ...defaultSettings(), sides }, lib, { cache, fast: true });
    expect(r.H as number).toBeLessThan(base.H as number);
    const wallH = (x: typeof r) => x.postes.find((p) => p.key === 'wall')?.H as number;
    const A = env.surfaces.filter((s) => s.element === 'wall' && long.sides.includes(s.sideId ?? '')).reduce((n, s) => n + s.area, 0);
    expect(wallH(base) - wallH(r)).toBeCloseTo((base.U.wall as number) * A, 6);
    // ponts de ce côté : b = 0 (rives, jonction de poteaux) ; les angles touchent aussi un côté dehors
    const onSide = r.locations.filter((l) => locationSides(env, l).every((id) => long.sides.includes(id)) && locationSides(env, l).length);
    expect(onSide.length).toBeGreaterThan(0);
    for (const l of onSide) expect(Math.abs(l.H as number)).toBe(0);
    const corners = r.locations.filter((l) => l.cls === 'corner-out');
    expect(corners.every((l) => (l.H ?? 0) > 0)).toBe(true);
  }, 300000);

  it('un autre mur sur une façade : U × A par type, ponts de ce côté avec ce mur ; « partout » remet le mur de l’étude', () => {
    const kvh = wallFromRecipe(DEFAULT_RECIPE);
    const short = runs.find((r) => r.sides.length === 1)!;
    const s = { ...defaultSettings(), customWalls: [kvh], sides: Object.fromEntries(short.sides.map((id) => [id, { wall: kvh.key }])) };
    const r = runThermalStudy(env, s, lib, { cache, fast: true });
    const kp = r.postes.find((p) => p.key === `wall:${kvh.key}`);
    expect(kp?.qty).toBeGreaterThan(0);
    expect((r.postes.find((p) => p.key === 'wall')?.qty as number) + (kp?.qty as number)).toBeCloseTo(base.postes.find((p) => p.key === 'wall')?.qty as number, 6);
    const loc = r.locations.find((l) => l.id.startsWith('rive-haute:') && short.sides.includes(l.id.split(':').slice(1).join(':')));
    expect(loc?.wall).toBe(kvh.key);
    expect(wallsEverywhere(s.sides)).toBeUndefined();
    expect(wallsEverywhere({ a: { wall: 'X', exposure: 'heated' } })).toEqual({ a: { exposure: 'heated' } });
  }, 300000);
});
