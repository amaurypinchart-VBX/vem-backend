// Lot 1 (16.12.2026) — affaire, révision, preuves et verdict : séparation des affaires (jamais par ville / intitulé),
// migration tracée sans valeur changée, qualité propagée aux seuls résultats dépendants, quatre statuts, seuils sur
// les nombres non arrondis, confirmations liées à une révision. Valeurs « essai » = entrées synthétiques.
import { describe, expect, it } from 'vitest';
import type { SceneIndex } from '../../src/core/types';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import type { ThermalStudySettings } from '../../src/thermal/core/study';
import { defaultSettings, runThermalStudy } from '../../src/thermal/core/study';
import { seedLibrary } from '../../src/thermal/library/seed';
import { thermalVerdict } from '../../src/thermal/core/records';
import { GP_NEUFELD, THERMAL_ENGINE_VERSION, importStudyFile, projectText, requirementApplies, sameProject, studyFile } from '../../src/thermal/core/audit';
import { MIGRATION_GP_SEPARATION, OLD_GP_CLIMATE_SOURCE, clearForeign, migrateThermalSettings } from '../../src/thermal/core/migrate';
import { studyStatuses } from '../../src/thermal/core/statuses';
import { SEED_REQUIREMENTS } from '../../src/thermal/core/requirements';
import type { Construction } from '../../src/thermal/core/types';
import { confirmationNeedsReview } from '../../src/thermal/core/audit';

const lib = seedLibrary();
const cat = new Map(SEED_CATALOGUE.map((c) => [c.ref, c]));
const mk = (id: string, x: number) => makeModuleFrame(id, { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [x, 0, 0] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]);
const mod = (id: string) => ({ id, nodeId: id, name: id, level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' });
const index = { modules: [mod('VBX-01'), mod('VBX-02')], nodes: [], levels: [] } as unknown as SceneIndex;
const frames = new Map<string, ModuleFrame>([
  ['VBX-01', mk('VBX-01', 0)],
  ['VBX-02', mk('VBX-02', 5900)],
]);
const env = buildEnvelope(buildTopology({ index, frames, catalogue: cat }));
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

// deux affaires de la même ville, même intitulé ressemblant, même repère « Da1 »
const P1 = { id: 'proj-1', number: '6083RBERNSGE', name: 'Bern Sports hall' };
const P2 = { id: 'proj-2', number: '6100RBERNXYZ', name: 'Bern Sports hall' };
const da1 = (t: number): Construction => ({ key: 'Da1', name: 'Da1', element: 'wall', placement: 'drawn', layers: [{ ref: { material: 'PIR-022' }, thickness: t, role: 'insulation' } as Construction['layers'][number]] });

describe('séparation des affaires', () => {
  it('jamais par la ville, le nom ou l’usage : seulement id VEM ou numéro exact', () => {
    expect(sameProject(P1, P2)).toBe(false);
    expect(sameProject({ name: 'Bern Sports hall' }, { name: 'Bern Sports hall' })).toBe(false);
    expect(sameProject({ number: '6083rbernsge' }, { number: '6083RBERNSGE' })).toBe(true);
    expect(sameProject(P1, { ...P1, name: 'autre nom' })).toBe(true);
    expect(sameProject(GP_NEUFELD, P1)).toBe(false);
    expect(requirementApplies({ project: GP_NEUFELD }, P1)).toBe(false);
    expect(requirementApplies({}, P1)).toBe(true);
    expect(SEED_REQUIREMENTS.some((x) => x.id === 'REQ-BERNE-LV-K02001')).toBe(false);
    expect(projectText(GP_NEUFELD)).toContain('B8592');
  });

  it('deux affaires, même ville, même repère Da1 : chacune garde ses données après export, import et réouverture', () => {
    const sA: ThermalStudySettings = { ...defaultSettings(), project: P1, customWalls: [da1(100)] };
    const sB: ThermalStudySettings = { ...defaultSettings(), project: P2, customWalls: [da1(160)] };
    const fileA = JSON.parse(JSON.stringify(studyFile(sA, { project: P1, engine: THERMAL_ENGINE_VERSION })));
    const fileB = JSON.parse(JSON.stringify(studyFile(sB, { project: P2, engine: THERMAL_ENGINE_VERSION })));
    const backA = importStudyFile<ThermalStudySettings>(fileA, P1);
    const backB = importStudyFile<ThermalStudySettings>(fileB, P2);
    expect(backA.sameProject).toBe(true);
    expect(backA.settings).toEqual({ ...sA, project: P1 });
    expect(backB.settings).toEqual({ ...sB, project: P2 });
    expect(backA.settings.customWalls![0].layers[0].thickness).toBe(100);
    expect(backB.settings.customWalls![0].layers[0].thickness).toBe(160);
    // réouverture (JSON enregistré) : rien ne bouge
    expect(JSON.parse(JSON.stringify(backA.settings))).toEqual(backA.settings);
  });

  it('import dans une autre affaire : affaire d’origine gardée, exigence rattachée à l’origine et non appliquée, confirmations retirées et tracées', () => {
    const req = { id: 'REQ-ESSAI', name: 'ESSAI U ≤ 0,20', source: { kind: 'user' as const, ref: 'essai', date: '2026-12-16' }, status: 'known' as const, umax: { wall: 0.2 } };
    const sA: ThermalStudySettings = { ...defaultSettings(), project: P1, requirement: req, confirmed: { glazing: { at: '2026-12-01T00:00:00Z', by: 'X', value: 1.1 } } };
    const imp = importStudyFile<ThermalStudySettings>(JSON.parse(JSON.stringify(studyFile(sA, { project: P1, engine: THERMAL_ENGINE_VERSION }))), P2, '2026-12-16T10:00:00Z');
    expect(imp.sameProject).toBe(false);
    expect(imp.settings.project).toEqual(P2);
    expect(imp.settings.origin).toEqual(P1);
    expect(imp.settings.requirement?.project).toEqual(P1);
    expect(imp.settings.confirmed).toBeUndefined();
    expect(imp.settings.migrations?.some((m) => m.text.includes('confirmations'))).toBe(true);
    const r = runThermalStudy(env, imp.settings, lib, { fast: true });
    expect(r.verdictBasis).toBe('target');
    expect(r.requirements).toBeUndefined();
    expect(r.outOfScope?.[0]).toMatch(/autre affaire, non appliquée/);
    expect(() => importStudyFile({ format: 'autre' }, P1)).toThrow(/vem-etude-thermique/);
  });
});

describe('migration des réglages (ancien préréglage G+P)', () => {
  const old = (): ThermalStudySettings => ({
    ...defaultSettings(),
    projectPreset: { id: 'berne-lv-k02001', at: '2026-12-16T09:00:00Z' },
    requirement: { id: 'REQ-BERNE-LV-K02001', name: 'ancien jeu', source: { kind: 'spec', ref: 'LV', date: '2026-12-16' }, status: 'suggested', umax: { wall: 0.2, roof: 0.2, floor: 0.2 } },
    climate: { ...defaultSettings().climate, thetaE: -7, source: OLD_GP_CLIMATE_SOURCE },
    door: { mode: 'class', U: 1, psi: 0.15 },
    heatedNeighbour: { label: 'Halle de sport', gap: 'closed', theta: 16 },
    zones: { 'VBX-01': { use: 'vestiaire', heated: true, theta: 22, moisture: { persons: 10, ach: 8 } } },
  });
  it('aucune valeur changée, rien mis à zéro ; valeurs marquées « autre affaire » ; état d’origine et trace gardés ; idempotente', () => {
    const s0 = old();
    const { settings: s, applied } = migrateThermalSettings(s0, '2026-12-16T12:00:00Z');
    expect(applied.map((m) => m.id)).toEqual([MIGRATION_GP_SEPARATION]);
    expect(s.climate.thetaE).toBe(-7);
    expect(s.door).toEqual(s0.door);
    expect(s.zones['VBX-01']).toEqual(s0.zones['VBX-01']);
    expect(s.glazingU).toBeUndefined();
    expect(s.projectPreset).toBeUndefined();
    expect(s.requirement?.project).toEqual(GP_NEUFELD);
    expect(s.foreign!.map((f) => f.path).sort()).toEqual(['climate.thetaE', 'door', 'heatedNeighbour.theta', 'zones.VBX-01.moisture.ach', 'zones.VBX-01.theta']);
    expect((applied[0].before as { projectPreset: { id: string } }).projectPreset.id).toBe('berne-lv-k02001');
    expect(migrateThermalSettings(s).applied).toEqual([]);
    // dans le calcul : exigence non appliquée, valeurs étrangères « à vérifier », jamais une conclusion favorable
    const r = runThermalStudy(env, { ...s, project: P1 }, lib, { fast: true });
    expect(r.verdictBasis).toBe('target');
    expect(r.toVerify.filter((t) => t.includes('B8592')).length).toBe(5);
    expect(studyStatuses(r).inputs.level).toBe('reserved');
    expect(studyStatuses(r).global.level).not.toBe('favourable');
    // une valeur remplacée par une donnée du projet : la marque tombe, la trace reste
    const s2 = clearForeign(s, 'door');
    expect(s2.foreign!.some((f) => f.path === 'door')).toBe(false);
    expect(s2.migrations).toEqual(s.migrations);
    const untouched = defaultSettings();
    expect(migrateThermalSettings(untouched).settings).toBe(untouched);
  });
});

describe('seuils du verdict sur les nombres non arrondis', () => {
  it('0,95 / 1,00 et juste au-dessus', () => {
    expect(thermalVerdict(0.95)).toBe('ok');
    expect(thermalVerdict(0.19 / 0.2)).toBe('ok');
    expect(thermalVerdict(0.95 + 1e-9)).toBe('limit');
    expect(thermalVerdict(0.9504)).toBe('limit'); // s'afficherait « 0,95 »
    expect(thermalVerdict(1)).toBe('limit');
    expect(thermalVerdict(0.21 / 0.21)).toBe('limit');
    expect(thermalVerdict(1 + 1e-9)).toBe('fail');
    expect(thermalVerdict(1.0004)).toBe('fail'); // s'afficherait « 1,00 »
    expect(thermalVerdict(0.9, 'suggested')).toBe('limit');
    expect(thermalVerdict(0.9, 'incomplete')).toBe('incomplete');
  });
});

describe('quatre statuts et conclusion globale', () => {
  const base = { verdict: 'ok' as const, targetVerdict: 'ok' as const, verdictBasis: 'target' as const, eta: 0.9, quality: 'ok' as const, missing: [], toVerify: [] };
  const ok = { mould: { ok: true } };
  const risk = { mould: { ok: false } };
  it('η 0,90 avec sept endroits à risque : jamais une conclusion favorable', () => {
    const st = studyStatuses({ ...base, locations: [...Array(7).fill(risk), ok, ok] });
    expect(st.target.level).toBe('favourable');
    expect(st.moisture).toMatchObject({ level: 'unfavourable', risky: 7, checked: 9 });
    expect(st.global.level).toBe('unfavourable');
    expect(st.global.because).toEqual(['moisture']);
    expect(st.regulatory.level).toBe('not-checked');
  });
  it('donnée indispensable manquante ⇒ non déterminable ; donnée suggérée ⇒ sous réserve ; tout vérifié ⇒ favorable', () => {
    expect(studyStatuses({ ...base, verdict: 'incomplete', targetVerdict: 'incomplete', quality: 'incomplete', missing: ['λ'], locations: [ok] }).global.level).toBe('undetermined');
    expect(studyStatuses({ ...base, verdict: 'limit', targetVerdict: 'limit', quality: 'suggested', toVerify: ['λ à vérifier'], locations: [ok] }).global.level).toBe('reserved');
    expect(studyStatuses({ ...base, locations: [ok] }).global.level).toBe('favourable');
    expect(studyStatuses({ ...base, verdict: 'fail', targetVerdict: 'fail', eta: 1.2, locations: [ok] }).target).toMatchObject({ level: 'unfavourable', exceeded: true });
    // aucun contrôle d'humidité possible : pas favorable
    expect(studyStatuses({ ...base }).global.level).toBe('reserved');
  });
  it('une ligne qui ne touche que l’humidité ne plafonne pas le bilan énergétique', () => {
    const s = { ...defaultSettings(), project: P1 };
    const r0 = runThermalStudy(env, s, lib, { fast: true });
    const r1 = runThermalStudy(env, { ...s, roofJointsTaped: false }, lib, { fast: true });
    expect(r1.moistureToVerify!.some((t) => t.includes('ruban aluminium'))).toBe(true);
    expect(r1.energyToVerify).toEqual(r0.energyToVerify);
    expect(r1.quality).toBe(r0.quality);
    expect(r1.targetVerdict).toBe(r0.targetVerdict);
    expect(r1.engine).toBe(THERMAL_ENGINE_VERSION);
  });
});

describe('confirmations liées à une révision', () => {
  it('hypothèse géométrique confirmée sur une autre révision : à revoir ; même révision : appliquée, avec qui / quand / révision', () => {
    const s = { ...defaultSettings(), project: P1, revision: { id: 'v1', label: 'export-1.zip' } };
    const r0 = runThermalStudy(env, s, lib, { fast: true });
    const area = r0.openFacadeArea!;
    expect(area).toBeGreaterThan(0);
    const conf = { 'open-facade': { at: '2026-12-10T08:00:00Z', by: 'A. P.', value: area, revision: 'v1', revisionLabel: 'export-1.zip', what: 'façades fermées par le mur de l’étude' } };
    const same = runThermalStudy(env, { ...s, confirmed: conf }, lib, { fast: true });
    const c = same.confirmed?.find((x) => x.id === 'open-facade');
    expect(c).toMatchObject({ by: 'A. P.', revision: 'v1', what: 'façades fermées par le mur de l’étude' });
    expect(c!.text).toContain('révision export-1.zip');
    const next = runThermalStudy(env, { ...s, revision: { id: 'v2', label: 'export-2.zip' }, confirmed: conf }, lib, { fast: true });
    expect(next.confirmed?.some((x) => x.id === 'open-facade')).toBeFalsy();
    expect(next.toVerify.some((t) => t.includes('à revoir pour la révision export-2.zip'))).toBe(true);
    // hypothèse non géométrique (Uw, U de porte) : reste valable sur une autre révision (la révision d'origine reste dite)
    expect(confirmationNeedsReview({ revision: 'v1' }, { id: 'v2' }, false)).toBe(false);
    expect(confirmationNeedsReview({ revision: 'v1' }, { id: 'v2' }, true)).toBe(true);
    expect(confirmationNeedsReview({}, { id: 'v2' }, true)).toBe(false);
  });
});

void clone;

describe('rapport et Excel : quatre statuts et identification du calcul', () => {
  it('FR / EN / DE : conclusion globale, quatre statuts, version du moteur, révision ; pas de français en EN / DE', async () => {
    const { thermalReportData } = await import('../../src/thermal/report/data');
    const { buildThermalReport } = await import('../../src/thermal/report/build');
    const { thermalXlsx } = await import('../../src/thermal/report/excel');
    const { FRENCH_MARKERS } = await import('../../src/thermal/report/i18n');
    const { STATUS_LABELS } = await import('../../src/thermal/report/statusI18n');
    const topo = buildTopology({ index, frames, catalogue: cat });
    const s = { ...defaultSettings(), project: P1, revision: { id: 'v1', label: 'export-1.zip', at: '2026-12-16T08:00:00Z' } };
    const data = thermalReportData(env, s, lib);
    const textOf = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join(' ');
    for (const lang of ['fr', 'en', 'de'] as const) {
      const out = buildThermalReport({ lang, variant: 'compact', project: { name: 'Bern Sports hall', number: '6083RBERNSGE', client: 'C', address: 'A' }, author: 'A', date: new Date(2026, 11, 16), model: { fileName: 'x.zip', date: '16.12.2026' }, version: 'A', env, sides: topo.sides.map((x) => ({ id: x.id, a: x.a as [number, number], b: x.b as [number, number] })), modules: topo.modules.map((m) => ({ id: m.id, outline: m.outline as Array<[number, number]>, level: m.level })), settings: s, result: data.result, lib, details: data.details, periods: data.periods });
      const text = out.pages.map((p) => textOf(p.svg)).join(' ').replace(/\s+/g, ' ').replace(/&#x27;|&apos;/g, '’');
      const SL = STATUS_LABELS[lang];
      for (const w of [SL.head.global, SL.head.target, SL.head.inputs, SL.head.moisture, SL.head.regulatory, THERMAL_ENGINE_VERSION, 'export-1.zip', '6083RBERNSGE']) expect(text).toContain(w);
      if (lang !== 'fr') expect(FRENCH_MARKERS.filter((w) => !(lang === 'de' && w === ' des ') && text.includes(w))).toEqual([]);
      const x = thermalXlsx(lang, 'T', env, s, data.result);
      expect(x.length).toBeGreaterThan(1000);
    }
  }, 180000);
});
