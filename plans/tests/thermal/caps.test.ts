// Capots endroit par endroit (A. Pinchart 30.11.2026 : « l'étude devrait aussi dessiner automatiquement les endroits
// où il faut capoter ») : endroits de l'enveloppe, capot par endroit, pose automatique (moisissure puis objectif U),
// codes et quantités du plan des capots.
import { describe, expect, it } from 'vitest';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import type { SceneIndex } from '../../src/core/types';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import { defaultSettings, runThermalStudy, studyLocations } from '../../src/thermal/core/study';
import type { DetailCache } from '../../src/thermal/core/study';
import { autoCaps, capCodes, capVariants, pirCap, setCapsAt, setClassCap } from '../../src/thermal/core/caps';
import { evaluateLevers } from '../../src/thermal/core/levers';
import { seedLibrary } from '../../src/thermal/library/seed';

const cat = new Map(SEED_CATALOGUE.map((c) => [c.ref, c]));
const lib = seedLibrary();

function envOf(n: number) {
  const frames = new Map<string, ModuleFrame>();
  for (let i = 0; i < n; i++) {
    const id = `VBX-0${i + 1}`;
    frames.set(id, makeModuleFrame(id, { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [0, 0, i * 2520] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]));
  }
  const index = {
    modules: [...frames.keys()].map((id) => ({ id, nodeId: id, name: id, level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' })),
    nodes: [],
    levels: [],
  } as unknown as SceneIndex;
  return buildEnvelope(buildTopology({ index, frames, catalogue: cat }));
}

describe('endroits de l’enveloppe', () => {
  it('box seule : une rive haute et une rive basse par côté, 4 angles', () => {
    const env = envOf(1);
    const locs = studyLocations(env, defaultSettings());
    expect(locs.filter((l) => l.cls === 'roof-edge')).toHaveLength(4);
    expect(locs.filter((l) => l.cls === 'floor-edge')).toHaveLength(4);
    expect(locs.filter((l) => l.cls === 'corner-out')).toHaveLength(4);
    expect(locs.filter((l) => l.cls === 'corner-out').every((l) => l.modules.includes('VBX-01'))).toBe(true);
    const roofL = locs.filter((l) => l.cls === 'roof-edge').reduce((s, l) => s + l.length, 0);
    expect(roofL).toBeCloseTo(env.lengths['roof-edge'] as number, 6);
  });
  it('longueur saisie : les endroits suivent au prorata', () => {
    const env = envOf(2);
    const s = { ...defaultSettings(), overrides: { lengths: { 'roof-edge': 10 } } };
    const L = studyLocations(env, s).filter((l) => l.cls === 'roof-edge').reduce((a, l) => a + l.length, 0);
    expect(L).toBeCloseTo(10, 6);
  });
});

describe('capot à un endroit', () => {
  const cache: DetailCache = new Map();
  const env = envOf(3);
  const s = defaultSettings();
  const r0 = runThermalStudy(env, s, lib, { cache });
  const post = r0.locations.find((l) => l.cls === 'box-junction')!;
  it('un seul poteau capoté : seul son ψ change, H baisse de Δψ · l', () => {
    const s1 = setCapsAt(s, [{ cls: 'box-junction', id: post.id, cap: pirCap(60, 'inside') }]);
    const r1 = runThermalStudy(env, s1, lib, { cache });
    const p1 = r1.locations.find((l) => l.id === post.id)!;
    expect(p1.cap?.t).toBe(60);
    expect(p1.capFrom).toBe('location');
    expect(p1.psi as number).toBeLessThan(post.psi as number);
    expect((r0.H as number) - (r1.H as number)).toBeCloseTo(((post.psi as number) - (p1.psi as number)) * post.length, 6);
    const others = r1.locations.filter((l) => l.cls === 'box-junction' && l.id !== post.id);
    expect(others.every((l) => !l.cap)).toBe(true);
    const b = r1.bridges.find((x) => x.cls === 'box-junction')!;
    expect(b.capped).toBe(1);
    expect(b.variants).toHaveLength(2);
    expect((b.psi as number) * b.length).toBeCloseTo(r1.locations.filter((l) => l.cls === 'box-junction').reduce((a, l) => a + (l.H as number), 0), 6);
  });
  it('« sans capot » à un endroit malgré le capot du type ; le capot du type efface les réglages par endroit', () => {
    const typed = { ...s, caps: { 'box-junction': pirCap(40, 'inside') } };
    const s1 = setCapsAt(typed, [{ cls: 'box-junction', id: post.id, cap: null }]);
    const r1 = runThermalStudy(env, s1, lib, { cache });
    expect(r1.locations.find((l) => l.id === post.id)?.cap).toBeNull();
    expect(r1.locations.filter((l) => l.cls === 'box-junction' && l.id !== post.id).every((l) => l.cap?.t === 40)).toBe(true);
    const s2 = setClassCap(s1, 'box-junction', pirCap(60, 'inside'));
    expect(s2.capsAt?.['box-junction']).toBeUndefined();
    const r2 = runThermalStudy(env, s2, lib, { cache });
    expect(r2.locations.filter((l) => l.cls === 'box-junction').every((l) => l.cap?.t === 60)).toBe(true);
  });
  it('codes du plan : un par type et par capot, avec nombre et longueur', () => {
    const s1 = setCapsAt(s, [
      { cls: 'box-junction', id: post.id, cap: pirCap(60, 'inside') },
      { cls: 'roof-edge', id: r0.locations.find((l) => l.cls === 'roof-edge')!.id, cap: pirCap(0, 'inside') },
    ]);
    const r1 = runThermalStudy(env, s1, lib, { cache });
    const codes = capCodes(r1.locations);
    expect(codes.map((c) => c.code)).toEqual(['C1', 'C2']);
    expect(codes[0].cls).toBe('box-junction');
    expect(codes[0].count).toBe(1);
    expect(codes[0].length).toBeCloseTo(post.length, 6);
    expect(codes[1].text).toMatch(/canal/);
  });
});

describe('capots posés par l’étude', () => {
  const cache: DetailCache = new Map();
  const env = envOf(3);
  // douches dans la box du milieu : ses poteaux sont plus exigeants
  const s = { ...defaultSettings(), zones: { 'VBX-02': { use: 'douche' as const, heated: true }, 'VBX-01': { use: 'stockage' as const, heated: true }, 'VBX-03': { use: 'stockage' as const, heated: true } } };
  const r0 = runThermalStudy(env, s, lib, { cache });
  const a = autoCaps(env, s, lib, { cache });
  it('moisissure : capote les endroits à risque, et seulement eux', () => {
    const risky = r0.locations.filter((l) => l.mould && !l.mould.ok);
    expect(risky.length).toBeGreaterThan(0);
    const fixed = new Set([...a.mould, ...a.unresolved].map((x) => x.id));
    expect([...fixed].sort()).toEqual(risky.map((l) => l.id).sort());
    for (const l of a.after.locations) {
      if (fixed.has(l.id)) expect(l.cap).not.toBeNull();
      else expect(l.cap).toBeNull();
    }
    for (const m of a.mould) expect(a.after.locations.find((l) => l.id === m.id)?.mould?.ok).toBe(true);
    // une box de stockage a des exigences plus faibles : ses poteaux seuls (pas contre les douches) ne sont pas capotés
    expect(a.after.locations.some((l) => !l.cap && l.modules.every((m) => m !== 'VBX-02'))).toBe(true);
  });
  it('jusqu’à l’objectif : U moyen baisse, capots ajoutés endroit par endroit', () => {
    const b = autoCaps(env, s, lib, { cache, toTarget: true });
    expect(b.after.Umean as number).toBeLessThan(a.after.Umean as number);
    expect(b.target.length).toBeGreaterThan(0);
    for (const t of b.target) expect(t.dH).toBeGreaterThan(0);
    // les capots posés pour la moisissure restent
    for (const m of a.mould) expect(b.after.locations.find((l) => l.id === m.id)?.cap).not.toBeNull();
  });
  it('verrou des ponts thermiques : rien n’est posé', () => {
    const c = autoCaps(env, { ...s, locks: { bridges: true } }, lib, { cache, toTarget: true });
    expect(c.mould).toHaveLength(0);
    expect(c.after.locations.every((l) => !l.cap)).toBe(true);
  });
  it('par défaut seulement par l’intérieur ; par l’extérieur si on l’autorise', () => {
    const b = autoCaps(env, s, lib, { cache, toTarget: true });
    expect(b.after.locations.every((l) => !l.cap || l.cap.side === 'inside')).toBe(true);
    expect(evaluateLevers(env, s, lib, r0, cache).every((l) => !/:(outside|both):/.test(l.lever.id))).toBe(true);
    expect(capVariants('box-junction', s).every((c) => c.side === 'inside')).toBe(true);
    const out = { ...s, capsOutside: true, target: { value: 0.05 } };
    expect(capVariants('box-junction', out).some((c) => c.side === 'outside')).toBe(true);
    const c = autoCaps(env, out, lib, { cache, toTarget: true });
    expect(c.after.locations.some((l) => l.cap && l.cap.side !== 'inside')).toBe(true);
    expect(evaluateLevers(env, out, lib, r0, cache).some((l) => /:(outside|both):/.test(l.lever.id))).toBe(true);
  });
  it('les leviers comptent les endroits dont la moisissure est réglée', () => {
    const levers = evaluateLevers(env, s, lib, r0, cache);
    const cap = levers.find((l) => l.lever.id === 'cap:box-junction:inside:60');
    expect(cap?.mouldFixed).toBeGreaterThan(0);
  });
});

describe('plan des capots (PDF)', () => {
  it('une page A3 par vue utilisée, codes et quantités, FR / EN / DE', async () => {
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { capPlanPages } = await import('../../src/thermal/report/capPlan');
    const cache: DetailCache = new Map();
    const env = envOf(2);
    const s = { ...defaultSettings(), zones: { 'VBX-01': { use: 'douche' as const, heated: true } } };
    const a = autoCaps(env, s, lib, { cache });
    const modules = [0, 1].map((i) => ({ id: `VBX-0${i + 1}`, level: 0, outline: [[0, i * 2520], [5900, i * 2520], [5900, i * 2520 + 2500], [0, i * 2520 + 2500]] as Array<[number, number]> }));
    for (const lang of ['fr', 'en', 'de'] as const) {
      const pages = capPlanPages(modules, a.after.locations, { project: 'Test', date: '30.11.2026' }, lang).map((p) => renderToStaticMarkup(p));
      expect(pages.length).toBeGreaterThanOrEqual(1);
      expect(pages[0]).toContain('viewBox="0 0 420 297"');
      expect(pages.join('')).toContain('>C1<');
      if (lang !== 'fr') expect(pages.join('')).not.toMatch(/capot|Jonction de box|Rive haute|sans capot/);
    }
  });
});

describe('jusqu’à l’objectif : pas de capot inutile', () => {
  it('une rive basse sans pont thermique n’est jamais capotée ; chaque capot gagne au moins 0,02 W/mK', () => {
    const cache: DetailCache = new Map();
    const env = envOf(2);
    const s = { ...defaultSettings(), target: { value: 0.05 } };
    const a = autoCaps(env, s, lib, { cache, toTarget: true });
    expect(a.reached).toBe(false);
    expect(a.target.length).toBeGreaterThan(0);
    expect(a.after.locations.filter((l) => l.cls === 'floor-edge').every((l) => !l.cap)).toBe(true);
    for (const t of a.target) {
      const l = a.after.locations.find((x) => x.id === t.id)!;
      expect(t.dH / l.length).toBeGreaterThanOrEqual(0.02 - 1e-9);
    }
  });
});
