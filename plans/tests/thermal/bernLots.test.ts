// Lots A et B du 16.12.2026 : A — verdict sur l'exigence applicable (U max par paroi), U moyen = objectif interne,
// bilan en trois parties ; B — dossier SIA 380/1 pour l'ingénieur. Le lot C (données du dossier G+P / LV K02001
// appliquées à une étude Viewbox) est retiré : autre affaire (voir tests/thermal/audit.test.ts). Le jeu d'exigences
// ci-dessous est un ESSAI (valeurs synthétiques), pas une valeur de projet.
import { describe, expect, it } from 'vitest';
import type { SceneIndex } from '../../src/core/types';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import { defaultSettings, runThermalStudy, studyKey } from '../../src/thermal/core/study';
import { seedLibrary } from '../../src/thermal/library/seed';
import type { RequirementSet } from '../../src/thermal/core/requirements';
import { bilanOf } from '../../src/thermal/core/bilanParts';
import { FRENCH_MARKERS } from '../../src/thermal/report/i18n';

const lib = seedLibrary();
const cat = new Map(SEED_CATALOGUE.map((c) => [c.ref, c]));
const mk = (id: string, x: number) => makeModuleFrame(id, { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [x, 0, 0] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]);
const mod = (id: string) => ({ id, nodeId: id, name: id, level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' });
const index = { modules: [mod('VBX-01'), mod('VBX-02')], nodes: [], levels: [] } as unknown as SceneIndex;
const frames = new Map<string, ModuleFrame>([
  ['VBX-01', mk('VBX-01', 0)],
  ['VBX-02', mk('VBX-02', 5900)],
]);
const topo = buildTopology({ index, frames, catalogue: cat });
const env = buildEnvelope(topo);
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
/** jeu d'exigences d'ESSAI saisi pour l'étude (pas de valeur de projet) */
const TEST_REQ: RequirementSet = {
  id: 'REQ-TEST',
  name: 'TEST-REQ U 0.20',
  source: { kind: 'user', ref: 'TEST', date: '2026-12-16' },
  status: 'suggested',
  umax: { wall: 0.2, roof: 0.2, floor: 0.2 },
};

describe('lot A — verdict sur l’exigence, U moyen = objectif interne, bilan en trois parties', () => {
  it('sans exigence : verdict = objectif interne ; avec : verdict = exigence, même quand le U moyen passe', () => {
    const s = defaultSettings();
    const r0 = runThermalStudy(env, s, lib, { fast: true });
    expect(r0.verdictBasis).toBe('target');
    expect(r0.verdict).toBe(r0.targetVerdict);
    const s1 = { ...clone(s), target: { value: 5 }, requirement: clone(TEST_REQ) };
    expect(studyKey(env, s1)).not.toBe(studyKey(env, { ...s1, requirement: undefined }));
    const r1 = runThermalStudy(env, s1, lib, { fast: true });
    expect(r1.verdictBasis).toBe('requirement');
    expect(r1.targetVerdict).not.toBe('fail');
    const rows = Object.fromEntries(r1.requirements!.rows.map((x) => [x.key, x]));
    expect(Object.keys(rows).sort()).toEqual(['umax.floor', 'umax.roof', 'umax.wall']);
    // plancher Viewbox sur solives acier : U de période 2D > 0,20 ⇒ exigence non respectée
    expect(rows['umax.floor'].value).toBeCloseTo(r1.U.floor!, 9);
    expect(r1.U.floor!).toBeGreaterThan(0.2);
    expect(r1.verdict).toBe('fail');
    expect(r1.toVerify.some((t) => t.includes('lecture du texte à confirmer'))).toBe(true);
  });
  it('exigence respectée mais lecture à vérifier : « limite » au mieux', () => {
    const s = { ...defaultSettings(), requirement: { ...clone(TEST_REQ), umax: { wall: 5, roof: 5, floor: 5 } } };
    const r = runThermalStudy(env, s, lib, { fast: true });
    expect(r.requirements!.verdict).toBe('limit');
    expect(r.verdict).toBe('limit');
  });
  it('bilan en trois parties : la somme fait H_T, les lignes de l’exigence vont à leur partie', () => {
    const s = { ...defaultSettings(), requirement: { ...clone(TEST_REQ), psiMax: 0.5, umax: { wall: 0.2, roof: 0.2, floor: 0.2, door: 1 } } };
    const r = runThermalStudy(env, s, lib, { fast: true });
    const b = bilanOf(r, s.target.value);
    const sumH = b.parts.reduce((a, p) => a + (p.H ?? 0), 0) + (b.envelope.party?.H ?? 0);
    expect(sumH).toBeCloseTo(r.H!, 6);
    const by = Object.fromEntries(b.parts.map((p) => [p.key, p]));
    expect(by.opaque.rows.map((x) => x.key).sort()).toEqual(['umax.floor', 'umax.roof', 'umax.wall']);
    expect(by.bridges.rows.map((x) => x.key)).toEqual(['psiMax']);
    expect(by.bridges.U).toBeCloseTo(by.bridges.H! / r.area, 9);
    expect(by.bridges.worstPsi).toBe(Math.max(...r.bridges.map((x) => x.psi ?? -Infinity)));
    const t = bilanOf(runThermalStudy(env, defaultSettings(), lib, { fast: true }), 0.2);
    expect(t.parts.every((p) => p.verdict === undefined)).toBe(true);
    expect(t.basis).toBe('target');
  });
  it('rapport FR / EN / DE : verdict sur l’exigence, bilan en trois parties, pas de français en EN / DE', async () => {
    const { thermalReportData } = await import('../../src/thermal/report/data');
    const { buildThermalReport } = await import('../../src/thermal/report/build');
    const { thermalXlsx } = await import('../../src/thermal/report/excel');
    const s = { ...defaultSettings(), requirement: clone(TEST_REQ) };
    const data = thermalReportData(env, s, lib);
    const textOf = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join('\n');
    const words = { fr: ['Exigence non respectée', 'Bilan en trois parties', 'Objectif interne'], en: ['Requirement not met', 'Balance in three parts', 'TEST-REQ'], de: ['Anforderung nicht erfüllt', 'Bilanz in drei Teilen', 'TEST-REQ'] } as const;
    for (const lang of ['fr', 'en', 'de'] as const) {
      const out = buildThermalReport({ lang, variant: 'compact', project: { name: 'T', number: '1', client: 'C', address: 'A' }, author: 'A', date: new Date(2026, 11, 16), model: { fileName: 'x.zip', date: '16.12.2026' }, version: 'A', env, sides: topo.sides.map((x) => ({ id: x.id, a: x.a as [number, number], b: x.b as [number, number] })), modules: topo.modules.map((m) => ({ id: m.id, outline: m.outline as Array<[number, number]>, level: m.level })), settings: s, result: data.result, lib, details: data.details, periods: data.periods });
      const text = out.pages.map((p) => textOf(p.svg)).join('\n').replace(/&#x27;|&apos;/g, '’');
      for (const w of words[lang]) expect(text.replace(/\s+/g, ' ')).toContain(w);
      if (lang !== 'fr') for (const m of ['Exigence', 'Parois opaques', 'objectif interne', 'Lecture retenue']) expect(text).not.toContain(m);
      const x = thermalXlsx(lang, 'T', env, s, data.result);
      expect(x.length).toBeGreaterThan(1000);
    }
    void FRENCH_MARKERS;
  }, 120000);
});

describe('lot B — dossier SIA 380/1 pour l’ingénieur énergie', () => {
  it('éléments A1 / B1 / C1, surfaces par orientation, ponts typés L1–L5 ; la somme refait H_T', async () => {
    const { sia380Dossier, sia380Pages, sia380Xlsx, azimuthOf, sectorOf } = await import('../../src/thermal/report/sia380');
    expect(sectorOf(azimuthOf([0, -1]))).toBe('N');
    expect(sectorOf(azimuthOf([1, 0]))).toBe('O');
    expect(sectorOf(azimuthOf([0, 1]))).toBe('S');
    expect(sectorOf(azimuthOf([0, -1], 90))).toBe('W');
    const s = { ...defaultSettings(), points3d: false };
    const r = runThermalStudy(env, s, lib);
    const modules = topo.modules.map((m) => ({ id: m.id, outline: m.outline as Array<[number, number]>, level: m.level }));
    const d = sia380Dossier({ env, settings: s, result: r, lib, modules, project: { name: 'Test', number: '6000', client: 'Client' } });
    expect(d.elements.map((e) => e.code)).toEqual(['A1', 'B1', 'C1']);
    expect(d.elements.find((e) => e.code === 'A1')!.U).toBeCloseTo(r.U.roof!, 9);
    expect(d.elements.find((e) => e.code === 'B1')!.layers.length).toBeGreaterThan(0);
    expect(new Set(d.areas.filter((a) => a.code === 'B1').map((a) => a.orientation))).toEqual(new Set(['N', 'S', 'O', 'W']));
    expect(d.areas.filter((a) => a.code === 'A1').every((a) => a.orientation === 'H')).toBe(true);
    expect(d.sum.total).toBeCloseTo(r.H!, 6);
    expect(d.Ath).toBeCloseTo(r.area, 6);
    expect(d.AE).toBeCloseTo(2 * 5.9 * 2.5, 6);
    expect(d.bridges.length).toBeGreaterThan(0);
    for (const b of d.bridges) expect(['L1', 'L2', 'L3', 'L4', 'L5']).toContain(b.type);
    expect(d.bridges.find((b) => b.cls === 'corner-out')?.type).toBe('L3');
    // tourné de 90° : les murs nord deviennent ouest
    const d90 = sia380Dossier({ env, settings: { ...s, north: 90 }, result: r, lib, modules, project: { name: 'Test', number: '6000', client: 'Client' } });
    const nArea = d.areas.filter((a) => a.orientation === 'N').reduce((x, a) => x + a.area, 0);
    expect(d90.areas.filter((a) => a.orientation === 'W').reduce((x, a) => x + a.area, 0)).toBeCloseTo(nArea, 6);
    const pages = sia380Pages(d, new Date(2026, 11, 16));
    expect(pages.length).toBeGreaterThan(1);
    const text = pages.map((p) => [...p.svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join('\n')).join('\n');
    for (const w of ['Wärmebrücken linear', 'Flächen nach Orientierung', 'Bauteile', 'kein Energienachweis']) expect(text).toContain(w);
    for (const m of FRENCH_MARKERS) expect(text).not.toContain(m);
    const x = sia380Xlsx(d);
    expect(x.length).toBeGreaterThan(2000);
    if (process.env.SIA_OUT) {
      const fs = await import('node:fs');
      fs.writeFileSync(`${process.env.SIA_OUT}/sia380.xlsx`, x);
      const { thermalXlsx } = await import('../../src/thermal/report/excel');
      fs.writeFileSync(`${process.env.SIA_OUT}/thermique.xlsx`, thermalXlsx('de', 'T', env, { ...s, requirement: clone(TEST_REQ) }, runThermalStudy(env, { ...s, requirement: clone(TEST_REQ) }, lib, { fast: true })));
    }
  }, 120000);
});
