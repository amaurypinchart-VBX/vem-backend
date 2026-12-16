// Lots A, B, C du 16.12.2026 (après le dossier G+P du permis de Berne, docs/thermique/ANALYSE_Energienachweis_GP_Neufeld.md) :
// A — verdict sur l'exigence applicable (contrat LV K02001 : U ≤ 0,20 par paroi), U moyen = objectif interne, bilan
// en trois parties ; C — données du contrat de Berne appliquées à l'étude ; B — dossier SIA 380/1 pour l'ingénieur.
import { describe, expect, it } from 'vitest';
import type { SceneIndex } from '../../src/core/types';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import { defaultSettings, runThermalStudy, studyKey } from '../../src/thermal/core/study';
import { seedLibrary } from '../../src/thermal/library/seed';
import { BERNE_LV_REQUIREMENT, SEED_REQUIREMENTS } from '../../src/thermal/core/requirements';
import { bilanOf } from '../../src/thermal/core/bilanParts';
import { FRENCH_MARKERS } from '../../src/thermal/report/i18n';
import { BERNE_CLIMATE_SOURCE, BERNE_CONTRACT, applyBernContract } from '../../src/thermal/core/projectPresets';
import { zoneConditions } from '../../src/thermal/core/zones';
import { defaultTextIn } from '../../src/thermal/report/i18n';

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

describe('lot A — verdict sur l’exigence, U moyen = objectif interne, bilan en trois parties', () => {
  it('jeu du contrat de Berne : texte cité, U ≤ 0,20 murs / toiture / plancher, lecture « à vérifier »', () => {
    expect(SEED_REQUIREMENTS.map((x) => x.id)).toContain('REQ-BERNE-LV-K02001');
    expect(BERNE_LV_REQUIREMENT.umax).toEqual({ wall: 0.2, roof: 0.2, floor: 0.2 });
    expect(BERNE_LV_REQUIREMENT.source.quote).toContain('min. U-Wert von 0.2 W/m2K');
    expect(BERNE_LV_REQUIREMENT.status).toBe('suggested');
  });
  it('sans exigence : verdict = objectif interne ; avec : verdict = exigence, même quand le U moyen passe', () => {
    const s = defaultSettings();
    const r0 = runThermalStudy(env, s, lib, { fast: true });
    expect(r0.verdictBasis).toBe('target');
    expect(r0.verdict).toBe(r0.targetVerdict);
    const s1 = { ...clone(s), target: { value: 5 }, requirement: clone(BERNE_LV_REQUIREMENT) };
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
    const s = { ...defaultSettings(), requirement: { ...clone(BERNE_LV_REQUIREMENT), umax: { wall: 5, roof: 5, floor: 5 } } };
    const r = runThermalStudy(env, s, lib, { fast: true });
    expect(r.requirements!.verdict).toBe('limit');
    expect(r.verdict).toBe('limit');
  });
  it('bilan en trois parties : la somme fait H_T, les lignes de l’exigence vont à leur partie', () => {
    const s = { ...defaultSettings(), requirement: { ...clone(BERNE_LV_REQUIREMENT), psiMax: 0.5, umax: { wall: 0.2, roof: 0.2, floor: 0.2, door: 1 } } };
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
    const s = { ...defaultSettings(), requirement: clone(BERNE_LV_REQUIREMENT) };
    const data = thermalReportData(env, s, lib);
    const textOf = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join('\n');
    const words = { fr: ['Exigence non respectée', 'Bilan en trois parties', 'Objectif interne'], en: ['Requirement not met', 'Balance in three parts', 'contract LV K02001'], de: ['Anforderung nicht erfüllt', 'Bilanz in drei Teilen', 'Vertrag LV K02001'] } as const;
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

describe('lot C — données du contrat de Berne', () => {
  it('applique exigence, 22 °C, 8 vol/h (seulement avec une production d’eau saisie), halle 16 °C, θe −7 °C, portes U 1,0 ; ne modifie pas l’entrée', () => {
    const s0 = defaultSettings();
    s0.zones = { 'VBX-01': { use: 'vestiaire', heated: true, theta: 20, moisture: { persons: 10, perPerson: 30 } }, 'VBX-02': { use: 'douche', heated: true } };
    s0.sides = { A: { exposure: 'heated' } };
    const before = JSON.stringify(s0);
    const { settings: s, changes } = applyBernContract(s0, ['VBX-01', 'VBX-02']);
    expect(JSON.stringify(s0)).toBe(before);
    expect(s.requirement?.id).toBe('REQ-BERNE-LV-K02001');
    expect(s.zones['VBX-01'].theta).toBe(BERNE_CONTRACT.roomTheta);
    expect(s.zones['VBX-02'].theta).toBe(BERNE_CONTRACT.roomTheta);
    expect(s.zones['VBX-01'].moisture).toEqual({ persons: 10, ach: 8 });
    expect(s.zones['VBX-02'].moisture).toBeUndefined();
    expect(s.heatedNeighbour).toMatchObject({ theta: 16, gap: 'closed', label: 'Halle de sport' });
    expect(s.climate.thetaE).toBe(-7);
    expect(s.climate.source).toBe(BERNE_CLIMATE_SOURCE);
    expect(defaultTextIn('de', s.climate.source)).toContain('Baugesuchsdossier');
    expect(s.door).toMatchObject({ mode: 'class', U: 1 });
    const by = Object.fromEntries(changes.map((c) => [c.id, c]));
    expect(Object.keys(by).sort()).toEqual(['climate', 'doors', 'neighbour', 'requirement', 'rooms', 'ventilation']);
    expect(changes.every((c) => c.source.length > 10)).toBe(true);
    expect(by.ventilation.skipped).toBeUndefined();
    // 8 vol/h : débit = 8 × volume de la box dans le calcul d'humidité
    const z = zoneConditions(s.zones['VBX-01'], s.climate);
    expect(z.moisture!.Q).toBeCloseTo(8 * z.moisture!.volume, 6);
    // réappliqué : rien ne change
    const again = applyBernContract(s, ['VBX-01', 'VBX-02']);
    expect(again.changes.filter((c) => !c.skipped).map((c) => c.id)).toEqual(['ventilation']);
    const r = runThermalStudy(env, s, lib, { fast: true });
    expect(r.verdictBasis).toBe('requirement');
    expect(r.U.door).toBe(1);
  });
  it('sans vestiaire ni douche : températures et ventilation non appliquées, la raison est dite', () => {
    const { settings: s, changes } = applyBernContract(defaultSettings(), ['VBX-01', 'VBX-02']);
    const by = Object.fromEntries(changes.map((c) => [c.id, c]));
    expect(by.rooms.skipped).toMatch(/aucune box/);
    expect(by.ventilation.skipped).toBeTruthy();
    expect(by.neighbour.skipped).toMatch(/aucune façade/);
    expect(s.zones['VBX-01']?.theta).toBeUndefined();
  });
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
      fs.writeFileSync(`${process.env.SIA_OUT}/thermique.xlsx`, thermalXlsx('de', 'T', env, { ...s, requirement: clone(BERNE_LV_REQUIREMENT) }, runThermalStudy(env, { ...s, requirement: clone(BERNE_LV_REQUIREMENT) }, lib, { fast: true })));
    }
  }, 120000);
});
