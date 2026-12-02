// T11 — condensation dans les parois (Glaser, EN ISO 13788 § 7) : pression de saturation, ligne de pression sous psat,
// débit au plan de condensation, paroi étanche, données manquantes, mois par mois (accumulation / séchage), intégration
// à l'étude (murs, toiture, plancher) et au rapport. Les climats mensuels ci-dessous sont synthétiques (tests).
import { describe, expect, it } from 'vitest';
import { DELTA0, glaser, glaserMonthly, psat } from '../../src/thermal/core/glaser';
import type { VapourLayer } from '../../src/thermal/core/glaser';
import { seedLibrary } from '../../src/thermal/library/seed';
import { BUILD_VIEWBOX, upgradeBuild } from '../../src/thermal/core/presets';
import { vapourChecks, vapourElements } from '../../src/thermal/core/vapour';
import { DEFAULT_CLIMATE, zoneConditions } from '../../src/thermal/core/zones';
import { DEFAULT_RECIPE, wallFromRecipe } from '../../src/thermal/core/wallRecipe';

const lib = seedLibrary();
const C = { thetaI: 20, phiI: 0.5, thetaE: -8, phiE: 0.8, rsi: 0.13, rse: 0.04 };
// OSB épais côté intérieur (sd 3 m), laine, fibre de bois mince côté extérieur : la vapeur sort mieux qu'elle n'entre
const OPEN = [
  ((d: number) => ({ name: 'OSB', d, R: d / 1000 / 0.13, sd: (200 * d) / 1000 }))(15),
  ((d: number) => ({ name: 'Laine', d, R: d / 1000 / 0.035, sd: d / 1000 }))(140),
  ((d: number) => ({ name: 'Fibre de bois', d, R: d / 1000 / 0.04, sd: (3 * d) / 1000 }))(20),
];
const L = (name: string, d: number, lambda: number, mu?: number, extra: Partial<VapourLayer> = {}): VapourLayer => ({ name, d, R: d / 1000 / lambda, ...(mu !== undefined ? { sd: (mu * d) / 1000 } : {}), ...extra });

describe('Glaser en régime permanent', () => {
  it('pression de saturation (EN ISO 13788 annexe E)', () => {
    expect(psat(0)).toBeCloseTo(610.5, 6);
    expect(psat(20)).toBeGreaterThan(2330);
    expect(psat(20)).toBeLessThan(2345);
    expect(psat(-10)).toBeLessThan(psat(0));
  });

  it('fermée côté chaud, ouverte côté froid : pas de condensation, pression jamais au-dessus de psat', () => {
    const r = glaser(OPEN, C);
    expect(r.planes).toEqual([]);
    for (const p of r.points) expect(p.p).toBeLessThanOrEqual(p.psat + 1e-6);
    const last = r.points[r.points.length - 1];
    expect(r.points[0].p).toBeCloseTo(0.5 * psat(20), 6);
    expect(last.p).toBeCloseTo(0.8 * psat(-8), 6);
  });

  it('isolant ouvert devant une couche étanche froide : condensation à l’interface, débit = δ0 (pi − psat) / sd', () => {
    const layers = [L('PIR', 60, 0.022, 60), { name: 'Tôle', d: 1, R: 0, tight: true } as VapourLayer];
    const r = glaser(layers, C);
    expect(r.planes).toHaveLength(1);
    const pl = r.planes[0];
    const pt = r.points[pl.index];
    expect(pt.at).toEqual({ kind: 'between', layer: 0 });
    expect(pt.p).toBeCloseTo(pt.psat, 6);
    // débit entrant (la sortie à travers la tôle est négligeable)
    const expected = (DELTA0 * (r.pi - pt.psat)) / 3.6;
    expect(Math.abs(pl.rate - expected) / expected).toBeLessThan(1e-3);
    expect(r.perDay).toBeCloseTo(pl.rate * 86400 * 1000, 9);
  });

  it('étanche des deux côtés : pas de diffusion ; sd manquant : signalé', () => {
    const tight = { name: 'Peau acier', d: 0.5, R: 0, tight: true } as VapourLayer;
    const s = glaser([tight, L('Âme', 100, 0.022, 60), tight], C);
    expect(s.sealed).toBe(true);
    const m = glaser([L('OSB', 15, 0.13, 50), { name: 'Pare-vapeur', d: 0.2, R: 0, key: 'PARE-VAPEUR' }, L('Laine', 140, 0.035, 1)], C);
    expect(m.missing).toEqual(['sd (ou μ) de « Pare-vapeur »']);
    expect(m.planes).toEqual([]);
  });

  it('la ligne de pression reste sous psat quelle que soit la paroi (essais pseudo-aléatoires)', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let n = 0; n < 60; n++) {
      const layers: VapourLayer[] = [];
      const k = 2 + Math.floor(rnd() * 4);
      for (let i = 0; i < k; i++) layers.push(L(`c${i}`, 5 + rnd() * 120, 0.02 + rnd() * 0.3, rnd() < 0.15 ? 20000 : 1 + rnd() * 200));
      const r = glaser(layers, { ...C, phiI: 0.4 + rnd() * 0.3 });
      for (const p of r.points) expect(p.p).toBeLessThanOrEqual(p.psat + 1e-6);
      for (const pl of r.planes) expect(pl.rate).toBeGreaterThan(0);
    }
  });
});

describe('Glaser mois par mois', () => {
  const cold = [-5, -3, 0, 5, 10, 15, 18, 17, 12, 7, 2, -2];
  const months = (rhI: number) => cold.map((t) => ({ thetaI: 20, phiI: rhI, thetaE: t, phiE: 0.8 }));
  const roofLike = [L('PIR', 60, 0.022, 60), { name: 'Tôle', d: 1, R: 0, tight: true } as VapourLayer];

  it('condense l’hiver, sèche l’été (local sec) : départ en novembre, maximum, rien ne reste', () => {
    const m = glaserMonthly(roofLike, { rsi: 0.1, rse: 0.04 }, months(0.35));
    expect(m.none).toBe(false);
    expect(m.start).toBe(10);
    expect(m.max).toBeGreaterThan(0);
    expect(m.months).toHaveLength(12);
    expect(m.dries).toBe(true);
    expect(m.maxAt).toEqual({ kind: 'between', layer: 0 });
  });

  it('même toiture, local à 50 % : plus d’eau l’hiver que l’été n’en évapore (bilan des mois)', () => {
    const m = glaserMonthly(roofLike, { rsi: 0.1, rse: 0.04 }, months(0.5));
    expect(m.dries).toBe(false);
    const sum = m.months.reduce((s, x) => s + Object.values(x.flow).reduce((a, b) => a + b, 0), 0);
    expect(sum).toBeCloseTo(m.left, 6);
  });

  it('local très humide et hiver toute l’année : ne sèche pas', () => {
    const always = cold.map(() => ({ thetaI: 22, phiI: 0.8, thetaE: -5, phiE: 0.9 }));
    const m = glaserMonthly(roofLike, { rsi: 0.1, rse: 0.04 }, always);
    expect(m.dries).toBe(false);
    expect(m.left).toBeGreaterThan(0);
  });

  it('paroi ouverte : aucun mois ne condense', () => {
    const m = glaserMonthly(OPEN, { rsi: 0.13, rse: 0.04 }, months(0.5));
    expect(m.none).toBe(true);
  });
});

// toiture avec un PIR générique (μ 60) entre les gîtes au lieu du PIR à film aluminium : la vapeur passe
const GENERIC_PIR_ROOF = { ...BUILD_VIEWBOX, roof: { ...BUILD_VIEWBOX.roof, ins: { t: 60, lambda: 0.022, material: 'PIR-022', name: 'PIR 60 mm' } } };

describe('parois de l’étude', () => {
  const room = zoneConditions({ use: 'bureau', heated: true });
  it('Viewbox : mur QuadCore étanche, toiture (PIR à film alu + panneau à tôles alu) sans condensation, plancher sec', () => {
    const els = vapourElements({ construction: lib.constructions.get('MUR-QUADCORE-100') }, BUILD_VIEWBOX, lib);
    const [wall, roof, floor] = vapourChecks(els, [room], DEFAULT_CLIMATE);
    expect(wall.result.sealed).toBe(true);
    expect(roof.layers[0].tight).toBe(true);
    expect(roof.layers[1].tight).toBe(true);
    expect(roof.result.barrier).toBe(true);
    expect(roof.result.planes).toEqual([]);
    // même mois par mois avec un hiver rude : rien ne s'accumule (le débit au travers des couches étanches est négligeable)
    const cold = { ...DEFAULT_CLIMATE, months: [-12, -10, -4, 3, 8, 13, 16, 15, 10, 4, -3, -9].map((t) => ({ theta: t, rh: 0.9 })) };
    expect(vapourChecks(els, [zoneConditions({ use: 'douche', heated: true })], cold)[1].monthly?.none).toBe(true);
    expect(floor.result.planes).toEqual([]);
    expect(floor.result.missing).toEqual([]);
  });

  it('étude enregistrée avant le 01.12.2026 : toiture passée au PIR à film alu et au panneau à tôles alu', () => {
    const old = { ...BUILD_VIEWBOX, rev: undefined, roof: { ...BUILD_VIEWBOX.roof, ins: { t: 80, lambda: 0.022, material: 'PIR-022', name: 'PIR 80 mm' }, panel: { t: 45, lambda: 0.022, material: 'PANNEAU-TOIT-45', name: 'Panneau sandwich 45', skins: true } } };
    const up = upgradeBuild(old);
    expect(up.rev).toBe(2);
    expect(up.roof.ins).toMatchObject({ t: 80, material: 'PIR-ALU-022' });
    expect(up.roof.panel.skin).toBe('ALU');
    // une construction récente ou un autre type ne change pas
    expect(upgradeBuild(GENERIC_PIR_ROOF)).toBe(GENERIC_PIR_ROOF);
  });

  it('avec un PIR générique (μ 60) entre les gîtes : condensation sous le panneau de toiture', () => {
    const els = vapourElements({ construction: lib.constructions.get('MUR-QUADCORE-100') }, GENERIC_PIR_ROOF, lib);
    const roof = vapourChecks(els, [room], DEFAULT_CLIMATE)[1];
    expect(roof.result.barrier).toBe(false);
    expect(roof.result.planes.length).toBe(1);
    expect(roof.result.points[roof.result.planes[0].index].at).toEqual({ kind: 'between', layer: 0 });
  });

  it('mur KVH : sd du pare-vapeur et du pare-pluie à saisir, puis calculé ; mois par mois quand les 12 mois sont remplis', () => {
    const KVH = wallFromRecipe(DEFAULT_RECIPE, (k) => lib.materials.get(k)?.name.fr ?? k);
    const miss = vapourChecks(vapourElements({ construction: KVH }, BUILD_VIEWBOX, lib), [room], DEFAULT_CLIMATE)[0];
    expect(miss.result.missing.length).toBe(2);
    const ok = vapourChecks(vapourElements({ construction: KVH }, BUILD_VIEWBOX, lib, { 'PARE-VAPEUR': 20, 'PARE-PLUIE': 0.02 }), [room], DEFAULT_CLIMATE)[0];
    expect(ok.result.missing).toEqual([]);
    expect(ok.result.planes).toEqual([]);
    // ce qui est au-delà de la lame ventilée n'est pas compté (bardage)
    expect(ok.layers.some((l) => /Bois résineux|bardage/i.test(l.name))).toBe(false);
    const climate = { ...DEFAULT_CLIMATE, months: [-5, -3, 0, 5, 10, 15, 18, 17, 12, 7, 2, -2].map((t) => ({ theta: t, rh: 0.8 })) };
    const roof = vapourChecks(vapourElements({ construction: KVH }, GENERIC_PIR_ROOF, lib), [room], climate)[1];
    expect(roof.monthly?.none).toBe(false);
    // une saisie incomplète n'est pas calculée
    const partial = { ...climate, months: climate.months.map((m, i) => (i === 3 ? { theta: NaN, rh: 0.8 } : m)) };
    expect(vapourChecks(vapourElements({ construction: KVH }, GENERIC_PIR_ROOF, lib), [room], partial)[1].monthly).toBeUndefined();
  });

  it('le local le plus humide décide', () => {
    const shower = zoneConditions({ use: 'douche', heated: true });
    const els = vapourElements({ construction: lib.constructions.get('MUR-QUADCORE-100') }, GENERIC_PIR_ROOF, lib);
    const a = vapourChecks(els, [room], DEFAULT_CLIMATE)[1];
    const b = vapourChecks(els, [room, shower], DEFAULT_CLIMATE)[1];
    expect(b.room.use).toBe('douche');
    expect(b.result.perDay).toBeGreaterThan(a.result.perDay);
  });
});

describe('étude et rapport', () => {
  it('le bilan donne les trois parois, la toiture « à vérifier », et le rapport la section 6.2 (FR / EN)', async () => {
    const { makeModuleFrame } = await import('../../src/core/views');
    const { buildTopology } = await import('../../src/loading/topology/build');
    const { SEED_CATALOGUE } = await import('../../src/loading/library/catalogue');
    const { buildEnvelope } = await import('../../src/thermal/core/envelope');
    const { defaultSettings, runThermalStudy } = await import('../../src/thermal/core/study');
    const { buildThermalReport } = await import('../../src/thermal/report/build');
    const frame = makeModuleFrame('VBX-01', { xAxis: [1, 0, 0], yAxis: [0, 0, 1], up: [0, 1, 0], origin: [0, 0, 0] }, [0, 0, 0], [5900, 2500, 3080]);
    const index = { modules: [{ id: 'VBX-01', nodeId: 'VBX-01', name: 'VBX-01', level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' }], nodes: [], levels: [] };
    const topo = buildTopology({ index: index as never, frames: new Map([['VBX-01', frame]]), catalogue: new Map(SEED_CATALOGUE.map((c) => [c.ref, c])) });
    const env = buildEnvelope(topo);
    // Viewbox : PIR à film aluminium compté étanche ⇒ joints à fermer, pas de condensation
    const base = runThermalStudy(env, defaultSettings(), lib, { fast: true });
    expect(base.vapour?.map((v) => v.element)).toEqual(['wall', 'roof', 'floor']);
    // joints du PIR alu scotchés (A. Pinchart 01.12.2026 : « oui ») : plus « à vérifier », sauf si on décoche
    expect(base.toVerify.some((t) => /la toiture : « PIR 60 mm à film aluminium » compté étanche/.test(t))).toBe(false);
    const notTaped = runThermalStudy(env, { ...defaultSettings(), roofJointsTaped: false }, lib, { fast: true });
    expect(notTaped.toVerify.some((t) => /la toiture : « PIR 60 mm à film aluminium » compté étanche/.test(t))).toBe(true);
    expect(base.toVerify.some((t) => /condensation possible/.test(t))).toBe(false);
    expect(base.records.some((x) => x.key === 'thermal.glaser.roof')).toBe(false);
    const s = { ...defaultSettings(), build: GENERIC_PIR_ROOF };
    const r = runThermalStudy(env, s, lib, { fast: true });
    expect(r.toVerify.some((t) => /condensation possible dans la toiture/.test(t))).toBe(true);
    expect(r.records.some((x) => x.key === 'thermal.glaser.roof')).toBe(true);
    const textOf = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join('\n');
    for (const lang of ['fr', 'en'] as const) {
      const out = buildThermalReport({
        lang,
        variant: 'compact',
        project: { name: 'Glaser', number: '6100RGL', client: 'Client', address: 'Bern' },
        author: 'A. Test',
        date: new Date(2026, 11, 1),
        model: { fileName: 'g.zip', date: '01.12.2026' },
        version: 'T11',
        env,
        sides: topo.sides.map((x) => ({ id: x.id, a: x.a as [number, number], b: x.b as [number, number] })),
        modules: topo.modules.map((m) => ({ id: m.id, outline: m.outline as Array<[number, number]>, level: m.level })),
        settings: s,
        result: r,
        lib,
        details: [],
        periods: {},
        capPlan: false,
      });
      const all = out.pages.map((p) => textOf(p.svg)).join('\n');
      expect(all).toContain(lang === 'fr' ? 'Condensation dans les parois (Glaser)' : 'Interstitial condensation (Glaser)');
      expect(all).toContain(lang === 'fr' ? 'pression de saturation' : 'saturation pressure');
    }
  });
});
