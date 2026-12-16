// Rapport thermique (T8) : pages FR / EN / DE, verdict, sommaire, chiffres repris du calcul, pas de français dans les
// rapports anglais / allemand, annexe de la version détaillée, plan des capots A3. THERMAL_REPORT_SVG=dir écrit les pages.
import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import type { NodeInfo, SceneIndex } from '../../src/core/types';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import { bridgeDetail, defaultSettings, periodDetails, runThermalStudy } from '../../src/thermal/core/study';
import type { DetailCache, ThermalStudySettings } from '../../src/thermal/core/study';
import { autoCaps } from '../../src/thermal/core/caps';
import { evaluateLevers, planToTarget } from '../../src/thermal/core/levers';
import { seedLibrary } from '../../src/thermal/library/seed';
import { buildThermalReport } from '../../src/thermal/report/build';
import type { ThermalReportInput } from '../../src/thermal/report/build';
import { FRENCH_MARKERS } from '../../src/thermal/report/i18n';

const cat = new Map(SEED_CATALOGUE.map((c) => [c.ref, c]));
const lib = seedLibrary();
const cache: DetailCache = new Map();

function setup() {
  const frames = new Map<string, ModuleFrame>();
  for (let i = 0; i < 3; i++) {
    const id = `VBX-0${i + 1}`;
    frames.set(id, makeModuleFrame(id, { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [0, 0, i * 2520] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]));
  }
  const door: NodeInfo = { id: 'd1', name: 'Porte', parentId: null, kind: 'group', role: 'item', category: 'PORTE-SIMPLE', categorySource: 'manifest', moduleId: 'VBX-01', assignment: 'hierarchy', level: 0, bboxMm: [1000, 0, -40, 2000, 2200, 40], triangles: 10 };
  const index = {
    modules: [...frames.keys()].map((id) => ({ id, nodeId: id, name: id, level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' })),
    nodes: [door],
    levels: [],
  } as unknown as SceneIndex;
  const topo = buildTopology({ index, frames, catalogue: cat });
  const env = buildEnvelope(topo, { elementHeight: () => 2200 });
  return { topo, env };
}

const { topo, env } = setup();
const base: ThermalStudySettings = { ...defaultSettings(), zones: { 'VBX-02': { use: 'douche', heated: true } }, prices: { 'cap-40': 30, 'cap-60': 40 } };
const settings = autoCaps(env, base, lib, { cache }).settings;
const result = runThermalStudy(env, settings, lib, { cache });
const details = result.bridges.flatMap((b) => b.variants.map((v) => ({ cls: b.cls, cap: v.cap, ...(({ spec, d }) => ({ spec, res: d }))(bridgeDetail(settings, lib, b.cls, v.cap, cache)) })));
const per = periodDetails(settings, lib, cache);
const levers = evaluateLevers(env, settings, lib, result, cache);
const plan = planToTarget(env, settings, lib, 'impact', cache);

function input(lang: 'fr' | 'en' | 'de', variant: 'compact' | 'detailed', capPlan = true): ThermalReportInput {
  return {
    lang,
    variant,
    project: { name: 'Bern Pavilion', number: '6100RTEST', client: 'Client SA', address: 'Bern' },
    author: 'A. Test',
    date: new Date(2026, 10, 30),
    model: { fileName: 'test.zip', date: '30.11.2026' },
    version: 'T8',
    env,
    sides: topo.sides.map((s) => ({ id: s.id, a: s.a as [number, number], b: s.b as [number, number] })),
    modules: topo.modules.map((m) => ({ id: m.id, outline: m.outline as Array<[number, number]>, level: m.level })),
    settings,
    result,
    lib,
    details,
    periods: { roof: { spec: per.roof.spec, res: per.roof.d }, floor: { spec: per.floor.spec, res: per.floor.d } },
    levers,
    plan,
    capPlan,
  };
}

const textOf = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')).join('\n');

describe('rapport thermique', () => {
  it('français : couverture, sommaire, sections, chiffres du calcul', () => {
    const out = buildThermalReport(input('fr', 'compact'));
    expect(out.pages.length).toBeGreaterThan(5);
    expect(out.pages[0].size).toEqual({ w: 210, h: 297 });
    expect(out.verdict).toBe(result.verdict);
    const all = out.pages.map((p) => textOf(p.svg)).join('\n');
    expect(all).toContain('Étude thermique');
    expect(all).toContain('Synthèse');
    expect(all).toContain('Ponts thermiques');
    expect(all).toContain('Plan des capots');
    // coupes : l'air de chaque côté est nommé (et l'échelle dit quel bout est dehors)
    expect(all).toContain('INTÉRIEUR');
    expect(all).toContain('EXTÉRIEUR');
    expect(all).toMatch(/extérieur −?\d+ °C/);
    // U moyen imprimé comme le calcul (3 décimales, virgule)
    expect(all).toContain((result.Umean as number).toFixed(3).replace('.', ','));
    // sommaire : chaque section a une page
    for (const h of ['Synthèse', 'Bases et hypothèses', 'Enveloppe', 'Parois', 'Ponts thermiques', 'Humidité de surface et condensation', 'Capots isolants', 'Bilan de l’enveloppe', 'Solutions', 'Non vérifié et réserves'])
      expect(out.toc.some((e) => e.text === h && /^A \d+$/.test(e.page))).toBe(true);
    // plan des capots A3 joint
    expect(out.a3Pages).toBeGreaterThan(0);
    expect(out.pages[out.pages.length - 1].size).toEqual({ w: 420, h: 297 });
  });
  it('anglais et allemand : pas de texte français, point décimal en anglais', () => {
    for (const lang of ['en', 'de'] as const) {
      const out = buildThermalReport(input(lang, 'compact'));
      const all = out.pages.map((p) => textOf(p.svg)).join('\n');
      const left = FRENCH_MARKERS.filter((w) => !(lang === 'de' && w === ' des ') && all.includes(w));
      expect(left, `${lang}: ${left.join(' | ')}`).toEqual([]);
      if (lang === 'en') {
        expect(all).toContain((result.Umean as number).toFixed(3));
        expect(all).toContain('Thermal bridges');
        expect(all).toContain('OUTSIDE');
        expect(all).toContain('INSIDE');
      } else {
        expect(all).toContain('Wärmebrücken');
        expect(all).toContain('AUSSEN');
        expect(all).toContain('INNEN');
      }
    }
  });
  it('bilan détaillé (lot 3) : les trois familles dans la formule et le tableau, qualification des moteurs (fr / en / de)', () => {
    const words = {
      fr: ['Bilan détaillé terme par terme', '(surfacique)', '(linéique)', '(ponctuel)', 'Qualification des moteurs numériques', 'non validé sur cas de référence', 'Registre des faces', 'reconnue (modèle)'],
      en: ['Term-by-term balance', '(surface)', '(linear)', '(point)', 'Qualification of the numerical engines', 'not validated on reference cases', 'Register of faces', 'recognised (model)'],
      de: ['Bilanz Term für Term', '(flächig)', '(linear)', '(punktuell)', 'Qualifizierung der numerischen Rechenkerne', 'nicht an Referenzfällen validiert', 'Flächenverzeichnis', 'erkannt (Modell)'],
    };
    for (const lang of ['fr', 'en', 'de'] as const) {
      const all = buildThermalReport(input(lang, 'compact', false)).pages.map((p) => textOf(p.svg)).join(' ').replace(/\s+/g, ' ');
      for (const w of words[lang]) expect(all, `${lang}: ${w}`).toContain(w);
      expect(all).toContain('Σ b·U·A + Σ b·ψ·l + Σ b·χ');
      expect(all).not.toContain('validé sur référence ✓');
    }
  });
  it('bâtiment chauffé voisin décrit : b dans le bilan, la façade et les réserves (fr / en / de)', () => {
    const f = env.facades.find((x) => x.moduleId === 'VBX-01')!;
    const s2: ThermalStudySettings = { ...settings, sides: { [f.id]: { exposure: 'heated' } }, heatedNeighbour: { label: 'Sporthalle', gap: 'closed', gapMm: 75, theta: 18 } };
    const r2 = runThermalStudy(env, s2, lib, { cache, fast: true });
    expect(r2.bAdiabatic?.mean).toBeCloseTo(2 / 28, 9);
    const txt = (lang: 'fr' | 'en' | 'de') => buildThermalReport({ ...input(lang, 'compact', false), settings: s2, result: r2 }).pages.map((p) => textOf(p.svg)).join(' ').replace(/\s+/g, ' ');
    const fr = txt('fr');
    expect(fr).toContain('mitoyen, b = 0,07');
    expect(fr).toContain('lame d’air fermée de 75 mm');
    expect(txt('en')).toContain('party wall, b = 0.07');
    expect(txt('de')).toContain('angrenzend, b = 0,07');
  });
  it('version détaillée : annexe B (formules, endroits, sources)', () => {
    const out = buildThermalReport(input('fr', 'detailed', false));
    expect(out.annexPages).toBeGreaterThan(0);
    expect(out.a3Pages).toBe(0);
    const all = out.pages.map((p) => textOf(p.svg)).join('\n');
    expect(all).toContain('Endroits des ponts thermiques');
    expect(all).toContain('ψ = ');
    expect(out.toc.some((e) => e.page.startsWith('B'))).toBe(true);
  });
  it('pages écrites pour contrôle visuel (THERMAL_REPORT_SVG=dir)', () => {
    const dir = process.env.THERMAL_REPORT_SVG;
    if (!dir) return;
    fs.mkdirSync(dir, { recursive: true });
    for (const [lang, variant] of [
      ['fr', 'detailed'],
      ['en', 'compact'],
      ['de', 'compact'],
    ] as const) {
      const out = buildThermalReport(input(lang, variant));
      out.pages.forEach((p, k) => fs.writeFileSync(path.join(dir, `${lang}-${String(k + 1).padStart(2, '0')}.svg`), p.svg));
    }
  });
});
