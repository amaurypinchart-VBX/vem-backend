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
import { defaultSettings, locationSides, neighbourB, runThermalStudy, sideB } from '../../src/thermal/core/study';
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

  it('surface de référence = parois qui perdent (b > 0) ; U sur toutes les surfaces pour information ; question à confirmer', () => {
    const long = runs.find((r) => r.sides.length === 2)!;
    const sides = Object.fromEntries(long.sides.map((id) => [id, { exposure: 'heated' as const }]));
    const r = runThermalStudy(env, { ...defaultSettings(), sides }, lib, { cache, fast: true });
    const A0 = env.surfaces.filter((s) => s.element === 'wall' && long.sides.includes(s.sideId ?? '')).reduce((n, s) => n + s.area, 0);
    expect(A0).toBeGreaterThan(1);
    // audit Bern 08.12.2026 : la façade b = 0 sort du dénominateur (U = H_T / A déperditive)
    expect(r.area).toBeCloseTo(base.area - A0, 6);
    expect(r.areaAdiabatic as number).toBeCloseTo(A0, 6);
    expect(r.areaAll as number).toBeCloseTo(base.area, 6);
    expect(r.Umean as number).toBeCloseTo((r.H as number) / r.area, 9);
    expect(r.UmeanAll as number).toBeCloseTo((r.H as number) / base.area, 9);
    expect(r.UmeanAll as number).toBeLessThan(r.Umean as number);
    expect(r.postes.find((p) => p.key === 'adiabatic')).toMatchObject({ info: true, H: 0 });
    const q = r.questions?.find((x) => x.id === 'adiabatic');
    expect(q?.action).toMatchObject({ kind: 'confirm', id: 'adiabatic', fixed: true });
    // ψ moyen d'un type = Σ ψ·l / Σ l (pas dilué par b) ; H du type = Σ ψ·b·l
    for (const b of r.bridges) expect(b.H as number).toBeCloseTo(r.locations.filter((l) => l.cls === b.cls).reduce((n, l) => n + (l.H ?? 0), 0), 6);
    // confirmée pour cette surface : plus une question, ligne « confirmé »
    const v = Math.round(A0 * 100) / 100;
    const c = runThermalStudy(env, { ...defaultSettings(), sides, confirmed: { adiabatic: { at: '2026-12-08T10:00:00Z', by: 'test', value: v } } }, lib, { cache, fast: true });
    expect(c.questions?.some((x) => x.id === 'adiabatic')).toBe(false);
    expect(c.confirmed?.some((x) => x.id === 'adiabatic')).toBe(true);
    // sans côté b = 0 : rien de tout ça
    expect(base.areaAdiabatic).toBeUndefined();
    expect(base.questions?.some((x) => x.id === 'adiabatic')).toBe(false);
  }, 300000);

  it('bâtiment voisin décrit : b = (θi − θvoisin) / (θi − θe) ; lame ouverte = dehors', () => {
    // A. Pinchart 08.12.2026 : hall de sport chauffé « à une température légère », 5 à 10 cm d'air entre les deux
    expect(neighbourB(undefined, 22, -8)).toBe(0);
    expect(neighbourB({ gap: 'closed', theta: 18 }, 22, -8)).toBeCloseTo(4 / 30, 9);
    expect(neighbourB({ gap: 'contact', theta: 22 }, 20, -8)).toBe(0);
    expect(neighbourB({ gap: 'closed' }, 22, -8)).toBe(0);
    expect(neighbourB({ gap: 'open', theta: 18 }, 22, -8)).toBe(1);
    const s = { sides: { 'VBX-01:+x': { exposure: 'heated' as const } }, heatedNeighbour: { gap: 'closed' as const, theta: 18 }, zones: { 'VBX-01': { use: 'vestiaire' as const, heated: true } } };
    expect(sideB(s, 'VBX-01:+x')).toBeCloseTo((22 - 18) / (22 + 8), 9);
    expect(sideB({ ...s, zones: {} }, 'VBX-01:+x')).toBeCloseTo((20 - 18) / (20 + 8), 9);
  });

  it('lame d’air fermée, voisin plus froid : perte comptée sur sa ligne, toujours hors de la surface de référence ; lame ouverte = dehors', () => {
    const long = runs.find((r) => r.sides.length === 2)!;
    const sides = Object.fromEntries(long.sides.map((id) => [id, { exposure: 'heated' as const }]));
    const b0 = runThermalStudy(env, { ...defaultSettings(), sides }, lib, { cache, fast: true });
    const r = runThermalStudy(env, { ...defaultSettings(), sides, heatedNeighbour: { label: 'hall de sport', gap: 'closed', gapMm: 75, theta: 18 } }, lib, { cache, fast: true });
    const b = (20 - 18) / (20 + 8);
    expect(r.bAdiabatic?.mean).toBeCloseTo(b, 9);
    expect(r.area).toBeCloseTo(b0.area, 6);
    expect(r.areaAdiabatic as number).toBeCloseTo(b0.areaAdiabatic as number, 6);
    const A0 = env.surfaces.filter((x) => x.element === 'wall' && long.sides.includes(x.sideId ?? '')).reduce((n, x) => n + x.area, 0);
    const p = r.postes.find((x) => x.key === 'adiabatic')!;
    expect(p.H as number).toBeCloseTo((r.U.wall as number) * b * A0, 6);
    expect(r.postes.find((x) => x.key === 'wall')?.H as number).toBeCloseTo(b0.postes.find((x) => x.key === 'wall')?.H as number, 6);
    expect(r.postes.reduce((n, x) => n + (x.H ?? 0), 0)).toBeCloseTo(r.H as number, 6);
    expect(r.H as number).toBeGreaterThan(b0.H as number);
    expect(r.H as number).toBeLessThan(base.H as number);
    const q = r.questions?.find((x) => x.id === 'adiabatic');
    expect(q?.text).toContain('hall de sport');
    expect(q?.text).toContain('lame d’air fermée de 75 mm');
    // lame d'air ouverte : la façade compte comme dehors
    const o = runThermalStudy(env, { ...defaultSettings(), sides, heatedNeighbour: { gap: 'open', gapMm: 75, theta: 18 } }, lib, { cache, fast: true });
    expect(o.H as number).toBeCloseTo(base.H as number, 6);
    expect(o.area).toBeCloseTo(base.area, 6);
    expect(o.areaAdiabatic).toBeUndefined();
    expect(o.questions?.some((x) => x.id === 'adiabatic')).toBe(false);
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
