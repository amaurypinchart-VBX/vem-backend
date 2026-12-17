// Lot 8 — interface avec la justification locale : juridiction choisie (jamais déduite), « besoin de chauffage non
// calculé », demande de dérogation ≠ accord, contrôle d'un justificatif tiers (formules en erreur, canton
// contradictoire, surfaces incompatibles, versions, autre affaire), fichiers tiers contrôlés à l'import. Valeurs
// « essai » (synthétiques).
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import type { Jurisdiction } from '../../src/thermal/core/jurisdiction';
import { annualFromDossier, cantonCode, derogationState, jurisdictionStatus, parseLooseNumber } from '../../src/thermal/core/jurisdiction';
import type { DossierSheet } from '../../src/thermal/core/externalDossier';
import { checkExternalDossier, dossierRecord, pageRows } from '../../src/thermal/core/externalDossier';
import { checkPdfPage, checkPlanFile, checkPlanImage, parseStudyFile, STUDY_FILE_MAX_BYTES } from '../../src/thermal/core/fileChecks';
import { importStudyFile, studyFile, THERMAL_ENGINE_VERSION } from '../../src/thermal/core/audit';
import type { ProjectRef } from '../../src/thermal/core/audit';
import { studyStatuses } from '../../src/thermal/core/statuses';
import type { StatusInput } from '../../src/thermal/core/statuses';
import { regulatoryItems, regulatoryTextIn } from '../../src/thermal/report/jurisdictionI18n';
import { readXlsx } from '../../src/loading/xlsx/read';
import { fmtNumber } from '../../src/thermal/core/units';

const P: ProjectRef = { id: 'p-1', number: '6100RTEST', name: 'Essai' };
const OTHER: ProjectRef = { number: 'B9999', name: 'Autre affaire' };
const n = (v: number | undefined, d = 2) => (v === undefined ? '—' : fmtNumber(v, d));
const base: StatusInput = { verdict: 'ok', quality: 'ok', missing: [], toVerify: [], locations: [{ mould: { ok: true } }] };
const fullJ: Jurisdiction = { country: 'CH', region: 'BE', commune: 'Bern', use: 'vestiaires provisoires (essai)', durationMonths: 24, referenceDate: '2026-11-02', regime: 'sia380-1', edition: 'SIA 380/1:2016', responsible: 'Bureau essai' };

describe('juridiction et procédure', () => {
  it('sans juridiction : tout est à choisir, besoin de chauffage non calculé (FR / EN / DE), procédure non vérifiée', () => {
    const st = studyStatuses(base);
    expect(st.regulatory.level).toBe('not-checked');
    expect(st.regulatory.jurisdiction.missing).toEqual(['country', 'commune', 'use', 'duration', 'referenceDate', 'regime', 'responsible']);
    expect(st.regulatory.jurisdiction.annual).toBe('not-calculated');
    expect(regulatoryTextIn('fr', st.regulatory, undefined, n)).toContain('besoin de chauffage non calculé');
    expect(regulatoryTextIn('en', st.regulatory, undefined, n)).toContain('heating demand not calculated');
    expect(regulatoryTextIn('de', st.regulatory, undefined, n)).toContain('Heizwärmebedarf nicht berechnet');
    expect(regulatoryTextIn('fr', st.regulatory, undefined, n)).toContain('juridiction à compléter : pays, commune');
  });
  it('juridiction complète : plus rien à choisir ; le statut reste « non vérifiée » ; aucune déduction depuis la ville', () => {
    const st = studyStatuses({ ...base, jurisdiction: fullJ, project: P });
    expect(st.regulatory.level).toBe('not-checked');
    expect(st.regulatory.jurisdiction.missing).toEqual([]);
    expect(st.regulatory.jurisdiction.invalid).toEqual([]);
    expect(st.global.level).toBe(studyStatuses(base).global.level);
    const fr = regulatoryTextIn('fr', st.regulatory, fullJ, n);
    expect(fr).toContain('Suisse — canton BE — Bern');
    expect(fr).toContain('SIA 380/1 — besoin de chaleur pour le chauffage (édition SIA 380/1:2016)');
    expect(fr).toContain('besoin de chauffage non calculé');
    // une commune « Bern » sans pays ne donne ni pays ni canton
    const js = jurisdictionStatus({ commune: 'Bern' });
    expect(js.missing).toContain('country');
    expect(js.missing).not.toContain('region');
  });
  it('saisies incohérentes signalées : durée ≤ 0, date impossible, canton inconnu', () => {
    const js = jurisdictionStatus({ ...fullJ, durationMonths: 0, referenceDate: '2026-02-30', region: 'XX' });
    expect(js.invalid.map((x) => x.id).sort()).toEqual(['canton', 'duration', 'referenceDate']);
  });
  it('cantons reconnus en toutes lettres (DE / FR / IT) ou par leur code', () => {
    expect(cantonCode('Kanton Bern')).toBe('BE');
    expect(cantonCode('canton de Berne')).toBe('BE');
    expect(cantonCode('BE')).toBe('BE');
    expect(cantonCode('Zürich')).toBe('ZH');
    expect(cantonCode('Canton du Valais')).toBe('VS');
    expect(cantonCode('Bernex')).toBeUndefined();
    expect(cantonCode('xyz')).toBeUndefined();
  });
});

describe('dérogation : demandée ≠ accordée', () => {
  it('une demande ne coche jamais « accordée »', () => {
    const j: Jurisdiction = { ...fullJ, derogation: { requested: { at: '2026-12-01', by: 'A. Test' } } };
    const st = studyStatuses({ ...base, jurisdiction: j, project: P });
    expect(st.regulatory.jurisdiction.derogation).toBe('requested');
    const items = regulatoryItems('fr', st.regulatory, j, n);
    const der = items.find((x) => x.kind === 'derogation')!;
    expect(der.text).toBe('dérogation demandée le 01.12.2026 par A. Test — pas accordée');
    expect(regulatoryTextIn('en', st.regulatory, j, n)).toContain('— not granted');
    expect(regulatoryTextIn('de', st.regulatory, j, n)).toContain('— nicht erteilt');
  });
  it('accord sans preuve complète = toujours compté comme demandé ; complet = accordé', () => {
    expect(derogationState({ requested: {}, granted: { by: 'Bauinspektorat (essai)', at: '2026-12-10' } })).toEqual({ state: 'granted-incomplete', missing: ['ref'] });
    expect(derogationState({ granted: { by: 'X', at: '2026-13-40', ref: 'R-1' } }).state).toBe('granted-incomplete');
    expect(derogationState({ granted: {} }).missing).toEqual(['by', 'at', 'ref']);
    const j: Jurisdiction = { ...fullJ, derogation: { requested: { at: '2026-12-01' }, granted: { by: 'Bauinspektorat (essai)', at: '2026-12-10', ref: 'BI-2026-001' } } };
    const st = studyStatuses({ ...base, jurisdiction: j, project: P });
    expect(st.regulatory.jurisdiction.derogation).toBe('granted');
    expect(st.regulatory.level).toBe('not-checked');
    expect(regulatoryTextIn('fr', st.regulatory, j, n)).toContain('dérogation accordée par Bauinspektorat (essai) le 10.12.2026 (réf. BI-2026-001)');
    const inc = studyStatuses({ ...base, jurisdiction: { ...j, derogation: { granted: { by: 'X' } } }, project: P });
    expect(regulatoryTextIn('fr', inc.regulatory, { ...j, derogation: { granted: { by: 'X' } } }, n)).toContain('compte comme demandée, pas accordée');
  });
});

// ─── justificatif tiers ───

const cell = (v: string | number | null, error = false) => (v === null ? undefined : { v, ...(error ? { error: true } : {}) });
function sheet(name: string, rows: Array<Array<string | number | null>>, errors: Array<[number, number]> = []): DossierSheet {
  return { name, kind: 'sheet', rows: rows.map((r, i) => r.map((v, j) => cell(v, errors.some(([a, b]) => a === i && b === j)))) };
}

describe('contrôle d’un justificatif tiers', () => {
  const good = sheet('Übersicht', [
    ['Projekt-Nr.', '6100RTEST'],
    ['Kanton', 'Bern'],
    ['Gemeinde', 'Bern'],
    ['Energiebezugsfläche AE', 312.5, 'm²'],
    ['Thermische Gebäudehüllfläche Ath', 640, 'm²'],
    ['Heizwärmebedarf Qh', 41.3, 'kWh/m²a'],
    ['Grenzwert Qh,li', 48.2, 'kWh/m²a'],
    ['Berechnung nach SIA 380/1:2016'],
  ]);
  it('valeurs lues avec leur feuille, leur cellule et l’affaire du fichier ; rien de signalé quand tout concorde', () => {
    const chk = checkExternalDossier({ file: 'nachweis.xlsx', sheets: [good] }, { project: P, jurisdiction: fullJ, AE: 300, Ath: 650 });
    expect(chk.project).toEqual({ number: '6100RTEST' });
    expect(chk.findings).toEqual([]);
    const v = Object.fromEntries(chk.values.map((x) => [x.key, x]));
    expect(v.AE).toMatchObject({ value: 312.5, unit: 'm²', where: 'Übersicht!B4' });
    expect(v.Qh).toMatchObject({ value: 41.3, unit: 'kWh/m²a', where: 'Übersicht!B6' });
    expect(v.Qhli.value).toBe(48.2);
    expect(v.canton).toMatchObject({ value: 'Bern', where: 'Übersicht!B2' });
    expect(v.edition).toMatchObject({ value: '2016', where: 'Übersicht!A8' });
    const rec = dossierRecord(chk, '2026-12-17T10:00:00Z', 'A. Test');
    expect(rec.values.every((x) => x.where)).toBe(true);
    expect(rec.project).toEqual({ number: '6100RTEST' });
  });
  it('canton contradictoire : deux cantons dans le fichier, ou un autre que celui de l’étude', () => {
    const two = sheet('S', [['Kanton', 'Bern'], ['Kanton', 'Zürich'], ['Projekt-Nr.', '6100RTEST']]);
    const c1 = checkExternalDossier({ file: 'a.xlsx', sheets: [two] }, { project: P });
    expect(c1.findings.find((f) => f.kind === 'canton-conflict')?.severity).toBe('error');
    const c2 = checkExternalDossier({ file: 'a.xlsx', sheets: [good] }, { project: P, jurisdiction: { ...fullJ, region: 'VD' } });
    expect(c2.findings.find((f) => f.kind === 'canton-conflict')?.text).toMatch(/BE.*≠ canton de l’étude VD/);
  });
  it('surfaces de référence incompatibles : deux AE différentes dans le fichier, ou écart avec l’étude au-delà de la tolérance de l’outil', () => {
    const s = sheet('S', [['Projekt-Nr.', '6100RTEST'], ['Energiebezugsfläche AE', 312.5], ['Energiebezugsfläche AE', 298]]);
    const c1 = checkExternalDossier({ file: 'a.xlsx', sheets: [s] }, { project: P });
    expect(c1.findings.some((f) => f.kind === 'area-incompatible' && f.severity === 'error')).toBe(true);
    const c2 = checkExternalDossier({ file: 'a.xlsx', sheets: [good] }, { project: P, AE: 250 });
    const w = c2.findings.find((f) => f.kind === 'area-incompatible')!;
    expect(w.text).toContain('25 % > tolérance de l’outil 10 %');
    expect(w.text).toContain('pas une valeur normative');
  });
  it('différences de versions : deux éditions dans le fichier, ou une autre que celle retenue', () => {
    const s = sheet('S', [['Projekt-Nr.', '6100RTEST'], ['SIA 380/1:2009'], ['Nachweis nach SIA 380/1:2016']]);
    expect(checkExternalDossier({ file: 'a.xlsx', sheets: [s] }, { project: P }).findings.some((f) => f.kind === 'version-diff')).toBe(true);
    const old = sheet('S', [['Projekt-Nr.', '6100RTEST'], ['SIA 380/1:2009']]);
    const c = checkExternalDossier({ file: 'a.xlsx', sheets: [old] }, { project: P, jurisdiction: fullJ });
    expect(c.findings.find((f) => f.kind === 'version-diff')?.text).toContain('2009 ≠ édition retenue pour l’étude (SIA 380/1:2016)');
  });
  it('formules en erreur repérées avec leur cellule (cellule d’erreur Excel ou texte #REF!)', () => {
    const s = sheet('Bilanz', [['Projekt-Nr.', '6100RTEST'], ['Heizwärmebedarf Qh', '#DIV/0!'], ['Summe', '#REF!']], [[1, 1]]);
    const c = checkExternalDossier({ file: 'a.xlsx', sheets: [s] }, { project: P });
    const errs = c.findings.filter((f) => f.kind === 'formula-error');
    expect(errs.map((f) => f.where)).toEqual(['Bilanz!B2', 'Bilanz!B3']);
    expect(c.values.some((v) => v.key === 'Qh')).toBe(false);
  });
  it('lecteur .xlsx : une cellule t="e" est marquée erreur et repérée', () => {
    const files = {
      '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
      'xl/workbook.xml': strToU8('<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S1" sheetId="1" r:id="rId1"/></sheets></workbook>'),
      'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
      'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Projekt-Nr.</t></is></c><c r="B1" t="inlineStr"><is><t>6100RTEST</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Energiebezugsfläche AE</t></is></c><c r="B2" t="e"><f>A9/0</f><v>#DIV/0!</v></c></row></sheetData></worksheet>'),
    };
    const wb = readXlsx(zipSync(files));
    expect(wb.sheets[0].rows[1][1]).toMatchObject({ v: '#DIV/0!', error: true });
    const sh: DossierSheet = { name: wb.sheets[0].name, kind: 'sheet', rows: wb.sheets[0].rows.map((r) => r.map((c) => (c ? { v: c.v, ...(c.error ? { error: true } : {}) } : undefined))) };
    const chk = checkExternalDossier({ file: 'x.xlsx', sheets: [sh] }, { project: P });
    expect(chk.findings.filter((f) => f.kind === 'formula-error').map((f) => f.where)).toEqual(['S1!B2']);
  });
  it('justificatif d’une autre affaire ou sans affaire : signalé, et sa valeur n’est jamais reprise', () => {
    const other = sheet('S', [['Projekt-Nr.', 'B9999'], ['Heizwärmebedarf Qh', 41.3, 'kWh/m²a']]);
    const c = checkExternalDossier({ file: 'b.xlsx', sheets: [other] }, { project: P });
    expect(c.findings.some((f) => f.kind === 'other-project')).toBe(true);
    const qh = c.values.find((v) => v.key === 'Qh')!;
    expect(() => annualFromDossier(qh, c, P, '2026-12-17T10:00:00Z')).toThrow(/autre affaire/);
    const none = checkExternalDossier({ file: 'c.xlsx', sheets: [sheet('S', [['Heizwärmebedarf Qh', 41.3]])] }, { project: P });
    expect(none.findings.some((f) => f.kind === 'no-project')).toBe(true);
    expect(() => annualFromDossier(none.values[0], none, P, '2026-12-17T10:00:00Z')).toThrow();
  });
  it('besoin de chauffage repris d’un justificatif de cette affaire : affiché avec son fichier et sa cellule, jamais mêlé au verdict', () => {
    const chk = checkExternalDossier({ file: 'nachweis.xlsx', sheets: [good] }, { project: P });
    const a = annualFromDossier(chk.values.find((v) => v.key === 'Qh')!, chk, P, '2026-12-17T10:00:00Z', 'A. Test');
    expect(a).toMatchObject({ value: 41.3, unit: 'kWh/m²a', file: 'nachweis.xlsx', where: 'Übersicht!B6', project: { number: '6100RTEST' } });
    const j = { ...fullJ, annual: a };
    const st = studyStatuses({ ...base, jurisdiction: j, project: P });
    expect(st.regulatory.jurisdiction.annual).toBe('external');
    expect(st.global.level).toBe(studyStatuses(base).global.level);
    const fr = regulatoryTextIn('fr', st.regulatory, j, n);
    expect(fr).toContain('besoin de chauffage 41,3 kWh/m²a selon le justificatif externe');
    expect(fr).toContain('nachweis.xlsx, Übersicht!B6');
    expect(fr).not.toContain('non calculé');
    // la même valeur gardée dans une étude d'une autre affaire n'est pas comptée
    const foreign = studyStatuses({ ...base, jurisdiction: j, project: OTHER });
    expect(foreign.regulatory.jurisdiction.annual).toBe('not-calculated');
    expect(foreign.regulatory.jurisdiction.annualForeign).toBe(true);
  });
  it('PDF : morceaux de texte regroupés en lignes et cellules, emplacement « p. n, ligne k »', () => {
    const rows = pageRows([
      { str: 'Energiebezugsfläche AE', x: 50, y: 700, w: 120 },
      { str: "1'312,5", x: 300, y: 700.5, w: 30 },
      { str: 'm²', x: 340, y: 700, w: 10 },
      { str: 'Kanton:', x: 50, y: 680, w: 30 },
      { str: 'Bern', x: 82, y: 680, w: 20 },
    ]);
    expect(rows[0].map((c) => c?.v)).toEqual(['Energiebezugsfläche AE', "1'312,5", 'm²']);
    expect(rows[1].map((c) => c?.v)).toEqual(['Kanton: Bern']);
    const chk = checkExternalDossier({ file: 'n.pdf', sheets: [{ name: 'p. 2', kind: 'page', rows }] }, {});
    expect(chk.values.find((v) => v.key === 'AE')).toMatchObject({ value: 1312.5, where: 'p. 2, ligne 1' });
    expect(chk.values.find((v) => v.key === 'canton')).toMatchObject({ value: 'Bern', where: 'p. 2, ligne 2' });
  });
  it('nombres écrits à la suisse, à la française ou à l’anglaise', () => {
    expect(parseLooseNumber("1'234.5")).toBe(1234.5);
    expect(parseLooseNumber('1 234,5')).toBe(1234.5);
    expect(parseLooseNumber('1.234,5')).toBe(1234.5);
    expect(parseLooseNumber('1,234.5')).toBe(1234.5);
    expect(parseLooseNumber('12,3')).toBe(12.3);
    expect(parseLooseNumber('−4,2')).toBe(-4.2);
    expect(parseLooseNumber('#REF!')).toBeUndefined();
    expect(parseLooseNumber('abc')).toBeUndefined();
  });
  it('fichier trop gros : refusé avec la raison', () => {
    const c = checkExternalDossier({ file: 'big.pdf', size: 40 * 1048576, sheets: [] }, {});
    expect(c.findings.find((f) => f.kind === 'file')?.text).toContain('40.0 Mo');
  });
});

describe('fichiers tiers contrôlés à l’import', () => {
  const settings = { project: P, climate: { thetaE: -8 }, zones: {}, jurisdiction: { ...fullJ, derogation: { requested: { at: '2026-12-01' } }, external: [{ file: 'n.xlsx', at: '2026-12-17', values: [], findings: [] }] } };
  const good = JSON.stringify(studyFile(settings, { project: P, engine: THERMAL_ENGINE_VERSION }));
  it('fichier d’étude : taille, JSON, nombres non finis, clés dangereuses, forme', () => {
    expect(() => parseStudyFile(good, STUDY_FILE_MAX_BYTES + 1)).toThrow(/Mo/);
    expect(() => parseStudyFile('{ pas du json')).toThrow(/JSON illisible/);
    expect(() => parseStudyFile('')).toThrow(/vide/);
    expect(() => parseStudyFile(good.replace('-8', '1e999'))).toThrow(/nombre non fini à settings\.climate\.thetaE/);
    expect(() => parseStudyFile(good.replace('"climate"', '"__proto__"'))).toThrow(/clé interdite/);
    expect(() => parseStudyFile(good.replace('"version":1', '"version":2'))).toThrow(/version 2/);
    expect(() => parseStudyFile(good.replace('"zones":{}', '"zones":[]'))).toThrow(/« zones » devrait être un objet/);
    expect(() => parseStudyFile(good.replace('"zones":{}', '"zones":{},"building":{"levels":{}}'))).toThrow(/« levels » devrait être une liste/);
    expect(parseStudyFile(good)).toBeTruthy();
    // importStudyFile refuse aussi un objet malsain (appel direct sans parseStudyFile)
    expect(() => importStudyFile({ format: 'vem-etude-thermique', version: 1, identity: { project: P }, settings: { x: Infinity } }, P)).toThrow(/non fini/);
  });
  it('import dans une autre affaire : dérogation, besoin annuel et justificatifs retirés et tracés ; même affaire : gardés', () => {
    const other = importStudyFile<typeof settings>(parseStudyFile(good), { id: 'p-2', number: '6200RAUTRE' }, '2026-12-17T10:00:00Z');
    expect(other.settings.jurisdiction).toEqual(fullJ);
    expect(other.warnings.join(' ')).toContain('dérogation, besoin de chauffage externe et justificatifs tiers de l’autre affaire retirés');
    expect((other.settings as { migrations?: Array<{ id: string; before?: unknown }> }).migrations?.find((m) => m.id.startsWith('import-jurisdiction'))?.before).toMatchObject({ derogation: { requested: { at: '2026-12-01' } } });
    const same = importStudyFile<typeof settings>(parseStudyFile(good), P);
    expect(same.settings.jurisdiction?.derogation?.requested?.at).toBe('2026-12-01');
  });
  it('plan de fond : type reconnu par le contenu, extension cohérente, taille, page existante, image raisonnable', () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(checkPlanFile({ name: 'plan.pdf', size: 1000, head: pdf })).toBe('pdf');
    expect(checkPlanFile({ name: 'plan.png', size: 1000, head: png })).toBe('png');
    expect(checkPlanFile({ name: 'plan', size: 1000, head: png })).toBe('png');
    expect(() => checkPlanFile({ name: 'plan.pdf', size: 1000, head: png })).toThrow(/ne correspond pas au contenu/);
    expect(() => checkPlanFile({ name: 'plan.pdf', size: 1000, head: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) })).toThrow(/ni un PDF/);
    expect(() => checkPlanFile({ name: 'plan.pdf', size: 31 * 1048576, head: pdf })).toThrow(/30 Mo/);
    expect(() => checkPlanFile({ name: 'plan.pdf', size: 0, head: pdf })).toThrow(/vide/);
    expect(checkPdfPage(2, 3)).toBe(2);
    expect(() => checkPdfPage(4, 3)).toThrow('le PDF a 3 pages : la page 4 n’existe pas');
    expect(() => checkPdfPage(0, 3)).toThrow(/entier/);
    expect(() => checkPlanImage(20000, 800)).toThrow(/12000 px/);
    expect(() => checkPlanImage(0, 800)).toThrow(/vide/);
    expect(() => checkPlanImage(4000, 3000)).not.toThrow();
  });
});

describe('rapports : procédure réglementaire et justificatif local (FR / EN / DE, Excel)', () => {
  it('le rapport Viewbox, le rapport « bâtiment saisi » et l’Excel disent « besoin de chauffage non calculé » et « pas accordée »', async () => {
    const { makeModuleFrame } = await import('../../src/core/views');
    const { buildTopology } = await import('../../src/loading/topology/build');
    const { SEED_CATALOGUE } = await import('../../src/loading/library/catalogue');
    const { buildEnvelope } = await import('../../src/thermal/core/envelope');
    const { defaultSettings, runThermalStudy, periodDetails } = await import('../../src/thermal/core/study');
    const { seedLibrary } = await import('../../src/thermal/library/seed');
    const { buildThermalReport } = await import('../../src/thermal/report/build');
    const { thermalXlsx } = await import('../../src/thermal/report/excel');
    const { buildGenericReport } = await import('../../src/thermal/report/genericReport');
    const { defaultGenericSettings, runGenericStudy } = await import('../../src/thermal/core/genericStudy');
    const { unzipSync, strFromU8 } = await import('fflate');
    type V = [number, number, number];
    const frames = new Map();
    frames.set('VBX-01', makeModuleFrame('VBX-01', { xAxis: [1, 0, 0] as V, yAxis: [0, 0, 1] as V, up: [0, 1, 0] as V, origin: [0, 0, 0] as V }, [0, 0, 0], [5900, 2500, 3080]));
    const index = { modules: [{ id: 'VBX-01', nodeId: 'VBX-01', name: 'VBX-01', level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' }], nodes: [], levels: [] };
    const topo = buildTopology({ index: index as never, frames, catalogue: new Map(SEED_CATALOGUE.map((c) => [c.ref, c])) });
    const env = buildEnvelope(topo);
    const lib = seedLibrary();
    const j: Jurisdiction = { ...fullJ, derogation: { requested: { at: '2026-12-01', by: 'A. Test' } } };
    const s = { ...defaultSettings(), project: P, jurisdiction: j };
    const r = runThermalStudy(env, s, lib, {});
    const per = periodDetails(s, lib);
    const flat = (svgs: string[]) => svgs.map((x) => [...x.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join(' ')).join(' ').replace(/\s+/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&');
    const want = {
      fr: ['besoin de chauffage non calculé', 'pas accordée', 'Procédure réglementaire et justificatif local', 'Suisse — canton BE — Bern'],
      en: ['heating demand not calculated', 'not granted', 'Regulatory procedure and local proof', 'Switzerland — canton BE — Bern'],
      de: ['Heizwärmebedarf nicht berechnet', 'nicht erteilt', 'Behördliches Verfahren und lokaler Nachweis', 'Schweiz — Kanton BE — Bern'],
    } as const;
    for (const lang of ['fr', 'en', 'de'] as const) {
      const out = buildThermalReport({
        lang,
        variant: 'compact',
        project: { name: 'P', number: '6100RTEST', client: 'C', address: 'Bern' },
        author: 'A. Test',
        date: new Date(2026, 11, 17),
        model: { fileName: 'test.zip', date: '17.12.2026' },
        version: 'L8',
        env,
        sides: topo.sides.map((x) => ({ id: x.id, a: x.a as [number, number], b: x.b as [number, number] })),
        modules: topo.modules.map((m) => ({ id: m.id, outline: m.outline as Array<[number, number]>, level: m.level })),
        settings: s,
        result: r,
        lib,
        details: [],
        periods: { roof: { spec: per.roof.spec, res: per.roof.d }, floor: { spec: per.floor.spec, res: per.floor.d } },
        capPlan: false,
      });
      const all = flat(out.pages.map((p) => p.svg));
      for (const w of want[lang]) expect(all, `${lang} : ${w}`).toContain(w);
      expect(all).not.toMatch(/undefined|NaN/);
      if (lang !== 'fr') expect(all).not.toMatch(/besoin de chauffage|pas accordée|juridiction à compléter/);
      const xml = Object.values(unzipSync(thermalXlsx(lang, 'T', env, s, r))).map((u) => strFromU8(u)).join('\n');
      expect(xml, lang).toContain(want[lang][0]);
      expect(xml, lang).toContain(want[lang][1]);
    }
    const g = { ...defaultGenericSettings(), project: P, jurisdiction: j };
    const gr = runGenericStudy(g, lib, { fast: true });
    for (const lang of ['fr', 'en', 'de'] as const) {
      const out = buildGenericReport({ lang, project: { name: 'B', number: '6100RTEST', client: 'C', address: 'Bern' }, author: 'A. Test', date: new Date(2026, 11, 17), version: 'L8', studyName: 'Essai', settings: g, result: gr, lib, details: [] });
      const all = flat(out.pages.map((p) => p.svg));
      for (const w of want[lang]) expect(all, `générique ${lang} : ${w}`).toContain(w);
    }
  }, 180000);
});
