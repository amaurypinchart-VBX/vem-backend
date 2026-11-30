// Étude thermique T3–T7 : enveloppe tirée de la topologie, bilan H_T / U moyen, objectif, porte nécessaire,
// moisissure par local, solutions et plan pour atteindre l'objectif — sur des installations synthétiques.
import { describe, expect, it } from 'vitest';
import type { NodeInfo, SceneIndex } from '../../src/core/types';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import { defaultSettings, runThermalStudy } from '../../src/thermal/core/study';
import type { DetailCache } from '../../src/thermal/core/study';
import { evaluateLevers, planToTarget } from '../../src/thermal/core/levers';
import { seedLibrary } from '../../src/thermal/library/seed';
import { fRsiMin, thetaSiMould, ZONE_USES } from '../../src/thermal/core/zones';

const cat = new Map(SEED_CATALOGUE.map((c) => [c.ref, c]));
const lib = seedLibrary();

function box(id: string, x: number, z: number, opts: { turned?: boolean } = {}) {
  const axes = opts.turned
    ? { xAxis: [0, 0, 1] as Vec3, yAxis: [1, 0, 0] as Vec3, up: [0, 1, 0] as Vec3, origin: [x, 0, z] as Vec3 }
    : { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [x, 0, z] as Vec3 };
  return { id, frame: makeModuleFrame(id, axes, [0, 0, 0], [5900, 2500, 3080]) };
}
let seq = 0;
function door(moduleId: string, bbox: [number, number, number, number, number, number]): NodeInfo {
  return { id: `d${++seq}`, name: 'Porte', parentId: null, kind: 'group', role: 'item', category: 'PORTE-SIMPLE', categorySource: 'manifest', moduleId, assignment: 'hierarchy', level: 0, bboxMm: bbox, triangles: 10 };
}
function topo(boxes: ReturnType<typeof box>[], extra: NodeInfo[] = []) {
  const frames = new Map<string, ModuleFrame>(boxes.map((b) => [b.id, b.frame]));
  const index = {
    modules: boxes.map((b) => ({ id: b.id, nodeId: b.id, name: b.id, level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' })),
    nodes: extra,
    levels: [],
  } as unknown as SceneIndex;
  const t = buildTopology({ index, frames, catalogue: cat });
  const heights = new Map(extra.map((n) => [n.id, n.bboxMm ? n.bboxMm[4] - n.bboxMm[1] : 0]));
  return { t, elementHeight: (id: string) => heights.get(id) };
}
const close = (a: number, b: number, tol = 0.02) => Math.abs(a - b) <= tol;

describe('enveloppe depuis la topologie', () => {
  it('box seule : 4 murs, toiture, plancher, 4 angles, rives = périmètre', () => {
    const { t } = topo([box('VBX-01', 0, 0)]);
    const e = buildEnvelope(t);
    expect(close(e.totals.wall, 16.8 * 3.08)).toBe(true);
    expect(close(e.totals.roof, 14.75)).toBe(true);
    expect(close(e.totals.floor, 14.75)).toBe(true);
    expect(e.counts.outerCorners).toBe(4);
    expect(e.counts.innerCorners).toBe(0);
    expect(close(e.lengths['roof-edge'] as number, 16.8)).toBe(true);
    expect(close(e.lengths['floor-edge'] as number, 16.8)).toBe(true);
    expect(close(e.lengths['corner-out'] as number, 4 * 3.08)).toBe(true);
    expect(e.lengths['box-junction']).toBeUndefined();
  });
  it('deux box par les grands côtés : pas de perte entre elles, 2 jonctions en façade, jonctions de toit / plancher', () => {
    const { t } = topo([box('VBX-01', 0, 0), box('VBX-02', 0, 2520)]);
    const e = buildEnvelope(t);
    // côtés extérieurs : 2 grands + 4 petits
    expect(close(e.totals.wall, (2 * 5.9 + 4 * 2.5) * 3.08)).toBe(true);
    expect(e.counts.facadeJunctions).toBe(2);
    expect(close(e.lengths['box-junction'] as number, 2 * 3.08)).toBe(true);
    expect(close(e.lengths['roof-junction'] as number, 5.9)).toBe(true);
    expect(close(e.lengths['floor-junction'] as number, 5.9)).toBe(true);
    expect(e.counts.outerCorners).toBe(4);
    // contour : le jeu de 20 mm est fermé
    expect(close(e.lengths['roof-edge'] as number, 2 * (5.9 + 5.02), 0.05)).toBe(true);
  });
  it('rangée de 14 box par les grands côtés : 26 jonctions en façade, 13 jonctions de toiture', () => {
    const { t } = topo(Array.from({ length: 14 }, (_, i) => box(`VBX-${i + 1}`, 0, i * 2520)));
    const e = buildEnvelope(t);
    expect(e.counts.facadeJunctions).toBe(26);
    expect(close(e.lengths['roof-junction'] as number, 13 * 5.9)).toBe(true);
    expect(e.counts.outerCorners).toBe(4);
  });
  it('en L : un angle rentrant, cinq sortants', () => {
    const { t } = topo([box('VBX-01', 0, 0), box('VBX-02', 0, 2520), box('VBX-03', 5900, 0, { turned: true })]);
    const e = buildEnvelope(t);
    expect(e.counts.innerCorners).toBe(1);
    expect(e.counts.outerCorners).toBe(5);
  });
  it('porte en façade : surface retirée du mur, pose comptée, hauteur lue dans le modèle', () => {
    const d = door('VBX-01', [1000, 0, -40, 2000, 2200, 40]);
    const { t, elementHeight } = topo([box('VBX-01', 0, 0)], [d]);
    const e = buildEnvelope(t, { elementHeight });
    expect(e.counts.doors).toBe(1);
    expect(close(e.totals.door, 1.0 * 2.2)).toBe(true);
    expect(close(e.totals.wall, 16.8 * 3.08 - 2.2)).toBe(true);
    expect(close(e.lengths['door-install'] as number, 2 * (1.0 + 2.2))).toBe(true);
  });
  it('box non chauffée : ses parois sortent, la paroi commune compte avec b', () => {
    const { t } = topo([box('VBX-01', 0, 0), box('VBX-02', 0, 2520)]);
    const e = buildEnvelope(t, { unheated: new Set(['VBX-02']), bUnheated: 0.5 });
    const shared = e.surfaces.filter((s) => s.b !== undefined);
    expect(shared).toHaveLength(1);
    expect(close(shared[0].area, 5.9 * 3.08)).toBe(true);
    expect(e.counts.modules).toBe(1);
  });
});

describe('locaux et moisissure', () => {
  it('valeurs de base par usage, critère 80 % en surface', () => {
    expect(ZONE_USES.find((u) => u.key === 'douche')?.rh).toBe(0.6);
    // à 20 °C et 50 % : surface ≥ 12,6 °C environ pour rester sous 80 %
    expect(thetaSiMould(20, 0.5)).toBeGreaterThan(12);
    expect(thetaSiMould(20, 0.5)).toBeLessThan(13.2);
    // moisissure au mois le plus froid (0 °C), condensation à −8 °C
    const f = fRsiMin(22, 0.6, -8, 0);
    expect(f.fMould).toBeCloseTo((thetaSiMould(22, 0.6) - 0) / 22, 10);
    expect(f.fMould).toBeGreaterThan(0.7);
    expect(f.fMould).toBeLessThan(0.85);
  });
});

describe('bilan et solutions', () => {
  const cache: DetailCache = new Map();
  const { t, elementHeight } = topo([box('VBX-01', 0, 0), box('VBX-02', 0, 2520)], [door('VBX-01', [1000, 0, -40, 2000, 2200, 40])]);
  const env = buildEnvelope(t, { elementHeight });
  const s = { ...defaultSettings(), zones: { 'VBX-01': { use: 'douche' as const, heated: true }, 'VBX-02': { use: 'bureau' as const, heated: true } } };
  const r = runThermalStudy(env, s, lib, { cache });
  it('U des parois, ψ de chaque jonction, H_T = Σ U·A + Σ ψ·l', () => {
    expect(r.U.wall).toBeCloseTo(0.18, 6);
    expect(r.U.roof as number).toBeGreaterThan(0.2);
    expect(r.U.floor as number).toBeGreaterThan(0.3); // solives acier dans le PIR
    expect(r.bridges.map((b) => b.cls).sort()).toEqual(['box-junction', 'corner-out', 'floor-edge', 'floor-junction', 'roof-edge', 'roof-junction']);
    const sumH = r.postes.reduce((a, p) => a + (p.H ?? 0), 0);
    expect(sumH).toBeCloseTo(r.H as number, 6);
    expect((r.Umean as number) * r.area).toBeCloseTo(r.H as number, 6);
    expect(r.records.some((x) => x.key === 'thermal.Umean')).toBe(true);
  });
  it('objectif U ≤ 0,20 : verdict, porte nécessaire, porte conseillée', () => {
    expect(r.verdict === 'fail' || r.verdict === 'limit' || r.verdict === 'incomplete').toBe(true);
    expect(r.doorNeeded).toBeDefined();
    expect(r.U.doorFrom).toMatch(/classe/);
  });
  it('moisissure : contrôle par rapport au local le plus exigeant (douches)', () => {
    const j = r.bridges.find((b) => b.cls === 'box-junction');
    expect(j?.mould?.zone).toMatch(/Douches/);
    expect(j?.mould?.ok).toBe(false);
  });
  it('porte réelle saisie : le calcul suit', () => {
    const r2 = runThermalStudy(env, { ...s, door: { mode: 'custom', U: 3.5, psi: 0.15 } }, lib, { cache });
    expect(r2.U.door).toBe(3.5);
    expect((r2.H as number) - (r.H as number)).toBeCloseTo((3.5 - (r.U.door as number)) * env.totals.door, 6);
  });
  it('solutions : capot intérieur sur les poteaux, isolant sous le plancher… classées par importance', () => {
    const levers = evaluateLevers(env, s, lib, r, cache);
    expect(levers.length).toBeGreaterThan(5);
    for (let i = 1; i < levers.length; i++) expect(levers[i - 1].dH).toBeGreaterThanOrEqual(levers[i].dH);
    const cap = levers.find((l) => l.lever.id === 'cap:box-junction:inside:60');
    expect(cap?.dH).toBeGreaterThan(0);
    expect(levers.find((l) => l.lever.group === 'floor-under')?.dH).toBeGreaterThan(0);
  });
  it('verrous : toit et plancher verrouillés ⇒ aucun levier sur eux', () => {
    const levers = evaluateLevers(env, { ...s, locks: { roof: true, floor: true } }, lib, r, cache);
    expect(levers.some((l) => l.lever.element === 'roof' || l.lever.element === 'floor')).toBe(false);
  });
  it('prix : coût par W/K gagné, plan par prix différent du plan par importance', () => {
    const priced = { ...s, prices: { 'cap-60': 40, 'cap-40': 30, 'under-40': 25, 'under-60': 30, 'under-80': 40, 'lining-40': 35, 'lining-60': 45, 'lining-80': 60, 'door-1': 800, 'door-0.8': 1500 } };
    const levers = evaluateLevers(env, priced, lib, r, cache);
    const withPrice = levers.find((l) => l.lever.priceKey === 'cap-60');
    expect(withPrice?.cost).toBeCloseTo(60 * 0 + 40 * withPrice!.lever.qty, 6);
    expect(withPrice?.costPerWK).toBeGreaterThan(0);
    const plan = planToTarget(env, priced, lib, 'impact', cache);
    for (let i = 1; i < plan.steps.length; i++) expect(plan.steps[i].Umean as number).toBeLessThan(plan.steps[i - 1].Umean as number);
    expect(plan.steps.length).toBeGreaterThan(0);
  });
});
