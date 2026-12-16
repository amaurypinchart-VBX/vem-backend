// Lot 3 (16.12.2026) — bilan traçable et qualification des moteurs. Valeurs « essai » = entrées synthétiques.
import { describe, expect, it } from 'vitest';
import type { SceneIndex } from '../../src/core/types';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import { defaultSettings, runThermalStudy } from '../../src/thermal/core/study';
import { seedLibrary } from '../../src/thermal/library/seed';
import type { Contribution } from '../../src/thermal/core/contributions';
import { balanceOf, checkContributions, contributionH, studyContributions } from '../../src/thermal/core/contributions';
import { ENGINE_QUALIFICATION, markValidated, qualificationOf } from '../../src/thermal/core/validation';
import { THERMAL_ENGINE_VERSION } from '../../src/thermal/core/audit';
import { computeDetail } from '../../src/thermal/core/detail';
import { materialLookup } from '../../src/thermal/library/merge';
import { boxJunction, floorEdge, roofEdge } from '../../src/thermal/core/presets';

const base = (x: Partial<Contribution> & Pick<Contribution, 'id' | 'family'>): Contribution => ({ label: x.id, multiplicity: 1, b: 1, adjacent: 'exterieur', convention: 'exterieure', method: 'essai', state: 'computed', flags: [], ...x });

describe('bilan en termes élémentaires', () => {
  it('essai : 100 m² × 0,20 + 10 m × 0,10 + 2 points × 0,30 = 21,6 W/K, soit 0,216 W/(m²·K)', () => {
    const b = balanceOf([base({ id: 'mur', family: 'surface', qty: 100, coef: 0.2 }), base({ id: 'jonction', family: 'linear', qty: 10, coef: 0.1 }), base({ id: 'pied', family: 'point', qty: 1, coef: 0.3, multiplicity: 2 })]);
    expect(b.H).toBeCloseTo(21.6, 12);
    expect(b.area).toBe(100);
    expect(b.Umean).toBeCloseTo(0.216, 12);
    expect(b.families.surface.H).toBeCloseTo(20, 12);
    expect(b.families.linear.H).toBeCloseTo(1, 12);
    expect(b.families.point.H).toBeCloseTo(0.6, 12);
    // la formule exportée contient les trois familles
    expect(b.formula).toContain('Σ b·U·A');
    expect(b.formula).toContain('Σ b·ψ·l');
    expect(b.formula).toContain('Σ b·χ');
    expect(b.withValues).toBe('H_T = 20 (surfacique) + 1 (linéique) + 0,6 (ponctuel) = 21,6 W/K');
  });
  it('deux faces à b différents restent deux termes retraçables', () => {
    const cs = [base({ id: 'mur-ext', family: 'surface', qty: 50, coef: 0.2 }), base({ id: 'mur-nc', family: 'surface', qty: 50, coef: 0.2, b: 0.5, bSource: 'local non chauffé (essai)', adjacent: 'local-non-chauffe' })];
    const b = balanceOf(cs);
    expect(b.H).toBeCloseTo(10 + 5, 12);
    expect(cs.map(contributionH)).toEqual([10, 5]);
    expect(checkContributions([{ ...cs[1], bSource: undefined }])[0].flags).toContain('b-unjustified');
  });
  it('non saisi ≠ non applicable ≠ zéro calculé', () => {
    const zero = base({ id: 'zero', family: 'linear', qty: 5, coef: 0 });
    const na = base({ id: 'na', family: 'linear', qty: 5, coef: 0.4, state: 'not-applicable', reason: 'raccord absent ici' });
    const ne = base({ id: 'ne', family: 'linear', qty: 5, state: 'not-entered' });
    expect(contributionH(zero)).toBe(0);
    expect(contributionH(na)).toBe(0);
    expect(contributionH(ne)).toBeUndefined();
    const b = balanceOf([base({ id: 's', family: 'surface', qty: 10, coef: 0.2 }), zero, na]);
    expect(b.H).toBeCloseTo(2, 12);
    expect(b.notApplicable.map((c) => c.id)).toEqual(['na']);
    const incomplete = balanceOf([base({ id: 's', family: 'surface', qty: 10, coef: 0.2 }), ne]);
    expect(incomplete.H).toBeUndefined();
    expect(incomplete.notEntered.map((c) => c.id)).toEqual(['ne']);
  });
  it('ψ ou χ négatif : gardé tel quel et signalé, jamais remis à zéro', () => {
    const [c] = checkContributions([base({ id: 'angle', family: 'linear', qty: 10, coef: -0.05 })]);
    expect(c.flags).toContain('negative');
    expect(contributionH(c)).toBeCloseTo(-0.5, 12);
    expect(balanceOf([c]).H).toBeCloseTo(-0.5, 12);
  });
  it('raccord déjà compris dans un U déclaré : pas compté une seconde fois', () => {
    const declared = new Map([['PANNEAU-ESSAI', { covers: ['joints-panneaux'], source: 'U système déclaré (essai)' }]]);
    const cs = checkContributions([base({ id: 's', family: 'surface', qty: 100, coef: 0.2, wall: 'PANNEAU-ESSAI' }), base({ id: 'j', family: 'linear', qty: 40, coef: 0.05, kind: 'joints-panneaux', wall: 'PANNEAU-ESSAI' })], declared);
    expect(cs[1].state).toBe('not-applicable');
    expect(cs[1].flags).toContain('double-count');
    expect(cs[1].reason).toMatch(/déjà compris/);
    expect(balanceOf(cs).H).toBeCloseTo(20, 12);
  });
});

describe('bilan détaillé d’une étude Viewbox', () => {
  const cat = new Map(SEED_CATALOGUE.map((c) => [c.ref, c]));
  const mk = (id: string, x: number) => makeModuleFrame(id, { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [x, 0, 0] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]);
  const mod = (id: string) => ({ id, nodeId: id, name: id, level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' });
  const index = { modules: [mod('VBX-01'), mod('VBX-02')], nodes: [], levels: [] } as unknown as SceneIndex;
  const frames = new Map<string, ModuleFrame>([
    ['VBX-01', mk('VBX-01', 0)],
    ['VBX-02', mk('VBX-02', 5900)],
  ]);
  const env = buildEnvelope(buildTopology({ index, frames, catalogue: cat }));
  const lib = seedLibrary();
  it('la somme des termes refait H_T et le U moyen ; un côté contre un local non chauffé reste un terme à part', () => {
    const sid = env.surfaces.find((x) => x.element === 'wall' && x.sideId)!.sideId!;
    const sides = { [sid]: { exposure: 'unheated' as const, b: 0.5 } };
    for (const s of [defaultSettings(), { ...defaultSettings(), sides }]) {
      const r = runThermalStudy(env, s, lib, { fast: true });
      const cs = studyContributions(r);
      const b = balanceOf(cs);
      expect(b.H).toBeCloseTo(r.H!, 6);
      expect(b.area).toBeCloseTo(r.area, 6);
      expect(b.Umean).toBeCloseTo(r.Umean!, 9);
      expect(cs.every((c) => c.method && c.convention === 'exterieure')).toBe(true);
      // ψ négatif d'une rive basse : gardé et signalé
      const neg = cs.filter((c) => c.coef !== undefined && c.coef < 0 && c.family !== 'surface');
      for (const c of neg) expect(c.flags).toContain('negative');
      if (s.sides) expect(cs.some((c) => c.family === 'surface' && c.b === 0.5 && c.adjacent === 'local-non-chauffe' && c.bSource)).toBe(true);
    }
  });
});

describe('qualification des moteurs', () => {
  it('aucun moteur « validé sur référence » sans rapport de test, version et tolérance', () => {
    expect(ENGINE_QUALIFICATION.every((q) => q.status === 'not-validated' && q.missing)).toBe(true);
    const q = qualificationOf('fv2d');
    const report = { reference: 'EN ISO 10211:2017 annexe C, cas 1', edition: 'EN ISO 10211:2017', engine: THERMAL_ENGINE_VERSION, tolerance: 'tolérance de la norme', results: [{ case: '1', expected: 1, obtained: 1, unit: 'W/mK', ok: true }], date: '2026-12-16' };
    expect(() => markValidated(q, { ...report, tolerance: '' })).toThrow(/tolérance/);
    expect(() => markValidated(q, { ...report, engine: '2000.01.01-1' })).toThrow(/version/);
    expect(() => markValidated(q, { ...report, results: [] })).toThrow(/sans résultat/);
    expect(() => markValidated(q, { ...report, results: [{ ...report.results[0], ok: false }] })).toThrow(/tolérance/);
    expect(markValidated(q, report).status).toBe('validated-reference');
  });
  it('convergence des températures de surface : fRsi change de moins de 0,01 avec un maillage deux fois plus fin', () => {
    const look = materialLookup(seedLibrary());
    for (const d of [boxJunction(), roofEdge(), floorEdge()]) {
      const a = computeDetail(d, look);
      const b = computeDetail(d, look, { grid: { near: 1, max: 10 } });
      expect(a.fRsi).toBeDefined();
      expect(Math.abs((a.fRsi as number) - (b.fRsi as number))).toBeLessThan(0.01);
      expect(a.balance).toBeLessThan(1e-6);
    }
  }, 120000);
});

describe('bilan détaillé : Excel et bâtiment saisi', () => {
  const cat = new Map(SEED_CATALOGUE.map((c) => [c.ref, c]));
  const mk = (id: string, x: number) => makeModuleFrame(id, { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [x, 0, 0] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]);
  const mod = (id: string) => ({ id, nodeId: id, name: id, level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' });
  const study = () => ({ env: buildEnvelope(buildTopology({ index: { modules: [mod('VBX-01')], nodes: [], levels: [] } as unknown as SceneIndex, frames: new Map([['VBX-01', mk('VBX-01', 0)]]), catalogue: cat })) });
  const lib = seedLibrary();
  it('l’Excel a l’onglet « Bilan détaillé » avec la formule des trois familles (fr / en / de)', async () => {
    const { thermalXlsx } = await import('../../src/thermal/report/excel');
    const { unzipSync, strFromU8 } = await import('fflate');
    const { CONTRIB_LABELS } = await import('../../src/thermal/report/contribI18n');
    const { env } = study();
    const s = defaultSettings();
    const r = runThermalStudy(env, s, lib, { fast: true });
    for (const lang of ['fr', 'en', 'de'] as const) {
      const files = unzipSync(thermalXlsx(lang, 'T', env, s, r));
      const all = Object.entries(files).map(([, v]) => strFromU8(v)).join('\n');
      expect(all).toContain(CONTRIB_LABELS[lang].sheet);
      expect(all).toContain('H_T = Σ b·U·A·n + Σ b·ψ·l·n + Σ b·χ·n');
      expect(all).toContain(`(${CONTRIB_LABELS[lang].words[2]})`);
    }
  });
  it('bâtiment saisi : la somme des termes refait H_T ; le plancher sur terre-plein garde EN ISO 13370', async () => {
    const { defaultGenericSettings, runGenericStudy } = await import('../../src/thermal/core/genericStudy');
    const { genericContributions } = await import('../../src/thermal/core/contributions');
    const r = runGenericStudy(defaultGenericSettings(), lib, { fast: true });
    const cs = genericContributions(r);
    const b = balanceOf(cs);
    expect(b.H).toBeCloseTo(r.H as number, 9);
    expect(b.families.point.H).toBe(0);
    const floor = cs.find((c) => c.kind === 'floor');
    expect(floor?.methodKey).toBe('iso13370');
    expect(floor?.adjacent).toBe('sol');
    expect(r.records.find((x) => x.key === 'thermal.HT')?.formula).toBe('H_T = Σ b·U·A + Σ b·ψ·l + Σ b·χ');
  }, 120000);
});
