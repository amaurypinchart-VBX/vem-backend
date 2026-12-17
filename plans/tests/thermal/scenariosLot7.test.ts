// Lot 7 — scénarios sur un état initial figé, classement par prix impossible sans tous les prix, longueur nulle = pas
// de pièce à fabriquer, membrane = pas de plan de capot, mêmes chiffres en FR / EN / DE et dans l'Excel. Valeurs
// « essai » (synthétiques).
import { describe, expect, it } from 'vitest';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import type { SceneIndex } from '../../src/core/types';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import { bridgeDetail, defaultSettings, periodDetails, runThermalStudy, studyBuild, studyKey } from '../../src/thermal/core/study';
import type { DetailCache, LocationResult, ThermalStudySettings } from '../../src/thermal/core/study';
import { capCodes, capExclusions, fmtCapLength, isMembraneCap, pirCap, setClassCap } from '../../src/thermal/core/caps';
import { capsForSketchup } from '../../src/thermal/core/capsExport';
import { evaluateLevers, planToTarget } from '../../src/thermal/core/levers';
import { changedSinceBaseline, clearBaseline, compareToBaseline, figuresOf, freezeBaseline } from '../../src/thermal/core/scenarios';
import { locState } from '../../src/thermal/report/capPlan';
import { fmtNumber } from '../../src/thermal/core/units';
import { seedLibrary } from '../../src/thermal/library/seed';

const lib = seedLibrary();
const cache: DetailCache = new Map();

function setup() {
  const frames = new Map<string, ModuleFrame>();
  for (let i = 0; i < 2; i++) {
    const id = `VBX-0${i + 1}`;
    frames.set(id, makeModuleFrame(id, { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [0, 0, i * 2520] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]));
  }
  const index = {
    modules: [...frames.keys()].map((id) => ({ id, nodeId: id, name: id, level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' })),
    nodes: [],
    levels: [],
  } as unknown as SceneIndex;
  const topo = buildTopology({ index, frames, catalogue: new Map(SEED_CATALOGUE.map((c) => [c.ref, c])) });
  return { topo, env: buildEnvelope(topo) };
}
const { topo, env } = setup();

describe('état initial figé', () => {
  const s0 = defaultSettings();
  const r0 = runThermalStudy(env, s0, lib, { cache, fast: true });
  it('le gel garde réglages et chiffres ; il ne change pas la clé de calcul', () => {
    const s = freezeBaseline(s0, r0, '2026-12-17T10:00:00Z');
    expect(s.baseline?.figures.H).toBeCloseTo(r0.H as number, 9);
    expect(s.baseline?.settings).not.toHaveProperty('baseline');
    expect(studyKey(env, s)).toBe(studyKey(env, s0));
    expect(changedSinceBaseline(s)).toBe(false);
    expect(clearBaseline(s).baseline).toBeUndefined();
  });
  it('deux leviers appliqués à la suite : chacun comparé à l’état figé, pas au précédent', () => {
    let s = freezeBaseline(s0, r0, '2026-12-17T10:00:00Z');
    s = setClassCap(s, 'roof-edge', pirCap(60, 'inside'));
    const r1 = runThermalStudy(env, s, lib, { cache, fast: true });
    expect(r1.H).not.toBeCloseTo(r0.H as number, 3);
    s = setClassCap(s, 'corner-out', pirCap(40, 'inside'));
    const r2 = runThermalStudy(env, s, lib, { cache, fast: true });
    expect(r2.H).not.toBeCloseTo(r1.H as number, 3);
    expect(changedSinceBaseline(s)).toBe(true);
    const rows = compareToBaseline(s.baseline!, figuresOf(r2));
    const H = rows.find((x) => x.key === 'H')!;
    expect(H.before).toBeCloseTo(r0.H as number, 9);
    expect(H.after).toBeCloseTo(r2.H as number, 9);
    expect(H.delta).toBeCloseTo((r2.H as number) - (r0.H as number), 9);
    // l'écart cumulé contient le premier levier (comparer au précédent ne garderait que le second)
    expect(Math.abs((H.delta as number) - ((r2.H as number) - (r1.H as number)))).toBeGreaterThan(0);
  });
});

describe('plan par prix', () => {
  const s0 = defaultSettings();
  const r0 = runThermalStudy(env, s0, lib, { cache, fast: true });
  it('sans tous les prix : classement indisponible, aucun pas proposé, prix à saisir listés', () => {
    const p = planToTarget(env, s0, lib, 'price', cache, 2);
    expect(p.unavailable?.length).toBeGreaterThan(0);
    expect(p.steps).toEqual([]);
    expect(p.reached).toBe(false);
  });
  it('avec un prix pour chaque levier : classement fait (essai : prix synthétiques)', () => {
    const levers = evaluateLevers(env, s0, lib, r0, cache);
    const prices: Record<string, number> = {};
    levers.forEach((l, i) => (prices[l.lever.priceKey] = 10 + i));
    const p = planToTarget(env, { ...s0, prices }, lib, 'price', cache, 1);
    expect(p.unavailable).toBeUndefined();
    expect(p.steps.length).toBe(1);
    expect(p.steps[0].cost).toBeGreaterThan(0);
  }, 120000);
});

describe('capots à fabriquer', () => {
  const s = setClassCap(defaultSettings(), 'box-junction', pirCap(40, 'inside'));
  const r = runThermalStudy(env, s, lib, { cache, fast: true });
  const capped = r.locations.filter((l) => l.cap);
  it('longueur nulle : pas de pièce ; longueur positive minuscule : une pièce, affichée « < 0,01 »', () => {
    expect(capped.length).toBeGreaterThan(0);
    const locs: LocationResult[] = r.locations.map((l) => (l.id === capped[0].id ? { ...l, length: 0 } : capped.length > 1 && l.id === capped[1].id ? { ...l, length: 0.003 } : l) as LocationResult);
    const codes = capCodes(locs);
    const ids = codes.flatMap((c) => c.ids);
    expect(ids).not.toContain(capped[0].id);
    if (capped[1]) expect(ids).toContain(capped[1].id);
    expect(capExclusions(locs).zero).toEqual([capped[0].id]);
    expect(fmtCapLength(0.003, fmtNumber, 2)).toBe('< 0,01');
    expect(fmtCapLength(0, fmtNumber, 2)).toBe('0,00');
    expect(fmtCapLength(0.006, fmtNumber, 2)).toBe('0,01');
    expect(locState(locs.find((l) => l.id === capped[0].id)!)).toBe('none');
    const file = capsForSketchup(topo, locs, studyBuild(s, lib).build, { date: '2026-12-17' });
    expect(file.skipped.find((x) => x.location === capped[0].id)?.reason).toMatch(/longueur nulle/);
  });
  it('membrane : pas un capot — ni code, ni plan, ni bloc SketchUp', () => {
    const film = { ...pirCap(40, 'inside'), t: 0.2, material: 'PARE-VAPEUR', name: 'Pare-vapeur' };
    expect(isMembraneCap(film, lib)).toBe(true);
    expect(isMembraneCap({ ...pirCap(40, 'inside'), material: 'EPDM' })).toBe(true);
    expect(isMembraneCap(pirCap(40, 'inside'), lib)).toBe(false);
    expect(isMembraneCap({ ...pirCap(0, 'inside') }, lib)).toBe(false);
    const locs = r.locations.map((l) => (l.cap ? { ...l, cap: film } : l)) as LocationResult[];
    expect(capCodes(locs, lib)).toEqual([]);
    expect(capExclusions(locs, lib).membrane.length).toBe(capped.length);
    expect(locs.filter((l) => l.cap).every((l) => locState(l) !== 'capped')).toBe(true);
    const file = capsForSketchup(topo, locs, studyBuild(s, lib).build, { date: '2026-12-17' });
    expect(file.caps).toEqual([]);
    expect(file.skipped.every((x) => /membrane/.test(x.reason))).toBe(true);
  });
});

describe('mêmes chiffres en FR / EN / DE et dans l’Excel', () => {
  it('H_T et U moyen identiques (au séparateur décimal près) dans les trois rapports et l’Excel', async () => {
    const { buildThermalReport } = await import('../../src/thermal/report/build');
    const { thermalXlsx } = await import('../../src/thermal/report/excel');
    const { unzipSync, strFromU8 } = await import('fflate');
    const s: ThermalStudySettings = setClassCap(defaultSettings(), 'box-junction', pirCap(40, 'inside'));
    const r = runThermalStudy(env, s, lib, { cache });
    const details = r.bridges.flatMap((b) => b.variants.map((v) => ({ cls: b.cls, cap: v.cap, ...(({ spec, d }) => ({ spec, res: d }))(bridgeDetail(s, lib, b.cls, v.cap, cache)) })));
    const per = periodDetails(s, lib, cache);
    const textOf = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join('\n');
    const fr = (v: number, d: number) => v.toFixed(d).replace('.', ',');
    const H1 = r.H as number;
    const U3 = r.Umean as number;
    for (const lang of ['fr', 'en', 'de'] as const) {
      const out = buildThermalReport({
        lang,
        variant: 'compact',
        project: { name: 'P', number: '6100RTEST', client: 'C', address: 'Bern' },
        author: 'A. Test',
        date: new Date(2026, 11, 17),
        model: { fileName: 'test.zip', date: '17.12.2026' },
        version: 'L7',
        env,
        sides: topo.sides.map((x) => ({ id: x.id, a: x.a as [number, number], b: x.b as [number, number] })),
        modules: topo.modules.map((m) => ({ id: m.id, outline: m.outline as Array<[number, number]>, level: m.level })),
        settings: s,
        result: r,
        lib,
        details,
        periods: { roof: { spec: per.roof.spec, res: per.roof.d }, floor: { spec: per.floor.spec, res: per.floor.d } },
        capPlan: false,
      });
      const all = out.pages.map((p) => textOf(p.svg)).join('\n');
      const num = (v: number, d: number) => (lang === 'en' ? v.toFixed(d) : fr(v, d));
      expect(all, lang).toContain(num(U3, 3));
      expect(all, lang).toContain(num(H1, 1));
      const xml = Object.values(unzipSync(thermalXlsx(lang, 'T', env, s, r))).map((u) => strFromU8(u)).join('\n');
      // l'Excel garde des nombres : la même valeur (arrondie au même nombre de décimales)
      expect(xml, lang).toMatch(new RegExp(`>${U3.toFixed(3).replace('.', '\\.')}\\d*<`));
    }
  }, 180000);
});
