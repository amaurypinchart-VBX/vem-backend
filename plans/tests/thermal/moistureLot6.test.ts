// Lot 6 — humidité : fRsi comparé au seuil sans arrondi trompeur, douches, chauffage à combustion avec ou sans conduit,
// données manquantes de l'humidité seule, plage de sd jamais présentée comme une prescription de produit, limites de
// la méthode. Valeurs « essai » (synthétiques).
import { describe, expect, it } from 'vitest';
import { compareFRsi, fRsiSentence, fRsiState, fmtFRsi, fmtFRsiGap } from '../../src/thermal/core/fRsiCompare';
import { COMBUSTION_G_PER_KWH, indoorHumidity, PERSON_G_H } from '../../src/thermal/core/moisture';
import { studyStatuses } from '../../src/thermal/core/statuses';
import { STATUS_LABELS } from '../../src/thermal/report/statusI18n';
import type { SceneIndex } from '../../src/core/types';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import { defaultSettings, runThermalStudy } from '../../src/thermal/core/study';
import type { DetailCache } from '../../src/thermal/core/study';
import { seedLibrary } from '../../src/thermal/library/seed';
import { defaultGenericSettings, genericStatusInput, runGenericStudy } from '../../src/thermal/core/genericStudy';
import { sheetText } from '../../src/thermal/report/layersI18n';

const lib = seedLibrary();
const outside = { theta: 0, rh: 0.85 };

describe('fRsi comparé à son seuil (essai 0,786 / 0,794)', () => {
  const c = compareFRsi(0.786, 0.794)!;
  it('décision sur les valeurs non arrondies : sous le seuil, écart −0,008', () => {
    expect(c.ok).toBe(false);
    expect(c.state).toBe('below');
    expect(c.diff).toBeCloseTo(-0.008, 12);
    expect(fRsiSentence(c, 'fr')).toBe('0,786 vs seuil 0,794 → sous le seuil, écart −0,008');
    expect(fRsiSentence(c, 'en')).toBe('0.786 vs threshold 0.794 → below the threshold, difference −0.008');
    expect(fRsiSentence(c, 'de')).toBe('0,786 vs Grenzwert 0,794 → unter dem Grenzwert, Abstand −0,008');
    // à deux décimales, les deux s'afficheraient 0,79 : c'est ce que l'affichage à trois décimales évite
    expect(fmtFRsi(0.786)).toBe('0,786');
    expect(fmtFRsi(0.794)).toBe('0,794');
  });
  it('au seuil = tenu ; au-dessus = écart positif ; très petit écart à quatre décimales', () => {
    expect(compareFRsi(0.794, 0.794)?.ok).toBe(true);
    expect(compareFRsi(0.794, 0.794)?.state).toBe('at');
    expect(fRsiState(compareFRsi(0.8, 0.794)!, 'fr')).toBe('au-dessus du seuil (+0,006)');
    expect(fmtFRsiGap(-0.0003)).toBe('−0,0003');
    expect(compareFRsi(undefined, 0.7)).toBeUndefined();
  });
});

describe('humidité intérieure : douches, combustion', () => {
  it('douches sans eau par douche = manquant, jamais supposée ; G sans les douches', () => {
    const m = indoorHumidity({ persons: 4, perPerson: 30, showers: { perDay: 10 } }, 20, outside);
    expect(m.missing.some((x) => /eau dégagée par douche/.test(x))).toBe(true);
    expect(m.showerGh).toBe(0);
    expect(m.G).toBeCloseTo(4 * PERSON_G_H, 9);
  });
  it('douches saisies : n × g moyennés sur les heures (essai 10 × 300 g sur 12 h = 250 g/h)', () => {
    const m = indoorHumidity({ persons: 4, perPerson: 30, showers: { perDay: 10, gPerShower: 300, hours: 12, source: 'essai' } }, 20, outside);
    expect(m.missing).toEqual([]);
    expect(m.showerGh).toBeCloseTo(250, 9);
    expect(m.G).toBeCloseTo(4 * PERSON_G_H + 250, 9);
    expect(m.record.withValues).toContain('(douches)');
    const day = indoorHumidity({ persons: 4, perPerson: 30, showers: { perDay: 10, gPerShower: 300 } }, 20, outside);
    expect(day.showerGh).toBeCloseTo(125, 9);
    expect(day.notes.some((x) => /source/.test(x))).toBe(true);
  });
  it('chauffage à combustion directe : vapeur dans le local ; avec conduit : non comptée', () => {
    const direct = indoorHumidity({ persons: 2, perPerson: 30, gasKW: 5 }, 20, outside);
    expect(direct.G).toBeCloseTo(2 * PERSON_G_H + 5 * COMBUSTION_G_PER_KWH.propane, 9);
    expect(direct.alerts).toContain('gas-heater');
    const flue = indoorHumidity({ persons: 2, perPerson: 30, gasKW: 5, gasFlue: true }, 20, outside);
    expect(flue.G).toBeCloseTo(2 * PERSON_G_H, 9);
    expect(flue.alerts).not.toContain('gas-heater');
    expect(flue.notes.some((x) => /conduit/.test(x))).toBe(true);
    expect(flue.rh).toBeLessThan(direct.rh);
  });
});

describe('statuts : une donnée manquante de l’humidité seule', () => {
  const base = { verdict: 'ok' as const, quality: 'ok' as const, missing: [], toVerify: [], locations: [{ mould: { ok: true } }] };
  it('humidité non déterminable, bilan énergétique intact, conclusion non déterminable', () => {
    const st = studyStatuses({ ...base, moistureMissing: ['VBX-01 : douches — eau par douche à saisir'] });
    expect(st.inputs.level).toBe('favourable');
    expect(st.target.level).toBe('favourable');
    expect(st.moisture.level).toBe('undetermined');
    expect(st.global.level).toBe('undetermined');
    expect(st.global.because).toEqual(['moisture']);
    expect(STATUS_LABELS.fr.moisture(st.moisture)).toMatch(/non déterminable \(1 donnée manquante\)/);
    expect(STATUS_LABELS.en.moisture(st.moisture)).toMatch(/not determinable/);
    expect(STATUS_LABELS.de.moisture(st.moisture)).toMatch(/nicht bestimmbar/);
  });
  it('un endroit à risque reste défavorable même avec une donnée d’humidité manquante', () => {
    const st = studyStatuses({ ...base, locations: [{ mould: { ok: false } }], moistureMissing: ['x'] });
    expect(st.global.level).toBe('unfavourable');
  });
});

function oneBox() {
  const id = 'VBX-01';
  const frame = makeModuleFrame(id, { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [0, 0, 0] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]);
  const index = {
    modules: [{ id, nodeId: id, name: id, level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' }],
    nodes: [],
    levels: [],
  } as unknown as SceneIndex;
  return buildTopology({ index, frames: new Map<string, ModuleFrame>([[id, frame]]), catalogue: new Map(SEED_CATALOGUE.map((c) => [c.ref, c])) });
}

describe('études : douches dans un local', () => {
  it('Viewbox : douches sans eau par douche → humidité manquante, bilan pas incomplet pour autant', () => {
    const env = buildEnvelope(oneBox());
    const cache: DetailCache = new Map();
    const s0 = defaultSettings();
    const base = runThermalStudy(env, s0, lib, { cache, fast: true });
    const s = { ...s0, zones: { 'VBX-01': { use: 'douche' as const, heated: true, moisture: { persons: 6, perPerson: 30, showers: { perDay: 20 } } } } };
    const r = runThermalStudy(env, s, lib, { cache, fast: true });
    expect(r.moistureMissing?.[0]).toMatch(/^VBX-01 : douches/);
    expect(r.missing).toEqual(base.missing);
    expect(r.H).toBeCloseTo(base.H as number, 9);
    const st = studyStatuses(r);
    expect(st.moisture.level).toBe('undetermined');
  });
  it('bâtiment saisi : même règle', () => {
    const s0 = defaultGenericSettings();
    const s = { ...s0, zones: { N0: { use: 'douche' as const, heated: true, moisture: { persons: 6, perPerson: 30, showers: { perDay: 20 } } } } };
    const r = runGenericStudy(s, lib, { fast: true });
    expect(r.moistureMissing?.length).toBe(1);
    expect(studyStatuses(genericStatusInput(r)).moisture.level).toBe('undetermined');
  });
});

describe('fiche des couches : plage de sd de pré-étude, limites de la méthode', () => {
  it('une plage calculée est suivie de « pas une prescription » et des limites de Glaser, en FR / EN / DE', () => {
    // essai : sd du pare-pluie générique saisi (sinon la fiche s'arrête à « sd à saisir », sans plage)
    const r = runGenericStudy({ ...defaultGenericSettings(), vapourSd: { 'PARE-PLUIE': 0.02 } }, lib, {});
    const items = r.sheets.flatMap((x) => x.items);
    expect(items.some((i) => i.id === 'method-limits')).toBe(true);
    const prov = items.find((i) => i.id === 'vapour-provisional');
    expect(prov).toBeDefined();
    expect(String(prov?.p?.generic ?? '')).not.toBe('');
    expect(sheetText(prov!, 'fr')).toMatch(/pas une prescription.*aucune référence n’est prescrite/);
    expect(sheetText(prov!, 'en')).toMatch(/not a specification/);
    expect(sheetText(prov!, 'de')).toMatch(/keine Vorgabe/);
    const lim = items.find((i) => i.id === 'method-limits')!;
    expect(sheetText(lim, 'fr')).toMatch(/EN 15026/);
    expect(sheetText(lim, 'en')).toMatch(/capillary/);
    expect(sheetText(lim, 'de')).toMatch(/kapillar/);
  }, 60000);
});
