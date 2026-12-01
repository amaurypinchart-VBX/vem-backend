// Parties courantes (analyse du 01.12.2026) : la surface au droit des gîtes / solives qui traversent l'isolant est
// contrôlée comme un pont thermique. Plancher Viewbox = solives acier 60 × 100 directement sous le multiplex : ligne
// froide au sol que l'étude ne signalait pas ; 20 mm de PIR continu sous les solives la supprime.
import { describe, expect, it } from 'vitest';
import type { SceneIndex } from '../../src/core/types';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import { defaultSettings, runThermalStudy } from '../../src/thermal/core/study';
import type { ThermalStudySettings } from '../../src/thermal/core/study';
import { seedLibrary } from '../../src/thermal/library/seed';
import { buildThermalReport } from '../../src/thermal/report/build';
import { thermalReportData } from '../../src/thermal/report/data';

const lib = seedLibrary();
const cat = new Map(SEED_CATALOGUE.map((c) => [c.ref, c]));
const frame = makeModuleFrame('VBX-01', { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [0, 0, 0] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]);
const index = {
  modules: [{ id: 'VBX-01', nodeId: 'VBX-01', name: 'VBX-01', level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' }],
  nodes: [],
  levels: [],
} as unknown as SceneIndex;
const topology = buildTopology({ index, frames: new Map<string, ModuleFrame>([['VBX-01', frame]]), catalogue: cat });
const env = buildEnvelope(topology);

const floorWith = (s: ThermalStudySettings, o: Partial<ThermalStudySettings['build']['floor']>): ThermalStudySettings => ({ ...s, build: { ...s.build, key: `${s.build.key}-t`, floor: { ...s.build.floor, ...o } } });

describe('parties courantes : surface au droit des gîtes / solives', () => {
  it('plancher Viewbox (multiplex 18 sur solives acier) : ligne froide, moisissure possible dans un bureau', () => {
    const r = runThermalStudy(env, defaultSettings(), lib);
    const floor = r.fields?.find((f) => f.element === 'floor');
    const roof = r.fields?.find((f) => f.element === 'roof');
    expect(floor?.fRsi).toBeGreaterThan(0.4);
    expect(floor?.fRsi).toBeLessThan(0.55);
    expect(floor?.mould?.ok).toBe(false);
    expect(floor?.name).toMatch(/solives tube 60 × 100 × 3 acier/);
    // toiture : gîtes C dans le plénum chaud, l'aile haute contre la tôle du panneau — fRsi ≈ 0,78 > 0,63 (bureau)
    expect(roof?.mould?.ok).toBe(true);
  });
  it('20 mm de PIR continu sous les solives (ou des solives bois) suppriment la ligne froide', () => {
    const s = defaultSettings();
    const pir = runThermalStudy(env, floorWith(s, { under: { t: 20, lambda: 0.022, material: 'PIR-022', name: 'PIR 20 mm' } }), lib).fields?.find((f) => f.element === 'floor');
    expect(pir?.fRsi).toBeGreaterThan(0.8);
    expect(pir?.mould?.ok).toBe(true);
    const wood = runThermalStudy(env, floorWith(s, { joist: { ...s.build.floor.joist, shape: 'solid', material: 'BOIS-RESINEUX-500' } }), lib).fields?.find((f) => f.element === 'floor');
    expect(wood?.mould?.ok).toBe(true);
  });
  it('un local très humide rend la toiture à risque aussi ; calcul rapide (solutions) sans ce contrôle', () => {
    const s = defaultSettings();
    s.zones = { 'VBX-01': { use: 'reunion', heated: true, rh: 0.65 } };
    const r = runThermalStudy(env, s, lib);
    expect(r.fields?.find((f) => f.element === 'roof')?.mould?.ok).toBe(false);
    expect(runThermalStudy(env, s, lib, { fast: true }).fields).toBeUndefined();
  });
  it('rapport FR / EN / DE : tableau des parties courantes et raison dans la synthèse', () => {
    const s = defaultSettings();
    const data = thermalReportData(env, s, lib);
    const textOf = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join('\n');
    for (const lang of ['fr', 'en', 'de'] as const) {
      const out = buildThermalReport({
        lang,
        variant: 'compact',
        project: { name: 'Test', number: '6100RTEST', client: 'Client', address: 'Bern' },
        author: 'A. Test',
        date: new Date(2026, 11, 1),
        model: { fileName: 'test.zip', date: '01.12.2026' },
        version: 'T14',
        env,
        sides: topology.sides.map((x) => ({ id: x.id, a: x.a as [number, number], b: x.b as [number, number] })),
        modules: topology.modules.map((m) => ({ id: m.id, outline: m.outline as Array<[number, number]>, level: m.level })),
        settings: s,
        result: data.result,
        lib,
        details: data.details,
        periods: data.periods,
      });
      const text = out.pages.map((p) => textOf(p.svg)).join('\n');
      expect(text).toContain(lang === 'fr' ? 'solives tube 60 × 100 × 3 acier' : lang === 'en' ? 'floor joists tube 60 × 100 × 3 steel' : 'Bodenträger Rohr 60 × 100 × 3 Stahl');
    }
  });
});
