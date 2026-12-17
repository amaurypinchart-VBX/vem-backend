// Lot 5 — hall / tente Spantech paramétrique. Les dimensions et U ci-dessous sont des entrées « essai » (synthétiques).
import { describe, expect, it } from 'vitest';
import { exampleHall, hallGeometry } from '../../src/thermal/core/hall';
import type { HallParams } from '../../src/thermal/core/hall';
import { genericEnvelope, rectOutline } from '../../src/thermal/core/genericBuilding';
import type { GenericBuilding } from '../../src/thermal/core/genericBuilding';
import { defaultGenericSettings, runGenericStudy } from '../../src/thermal/core/genericStudy';
import type { GenericStudySettings } from '../../src/thermal/core/genericStudy';
import { mergeThermal } from '../../src/thermal/library/merge';
import { THERMAL_SEED } from '../../src/thermal/library/seed';
import { genericContributions } from '../../src/thermal/core/contributions';

const lib = mergeThermal(THERMAL_SEED, []);
const area = (g: ReturnType<typeof hallGeometry>, id: string) => g.faces.find((f) => f.id === id)?.area ?? NaN;

// essai : hall à deux pans L 20, portée 10, flèche 3, égout 4
const essai = (over: Partial<HallParams> = {}): HallParams => ({ ...exampleHall('H1'), ...over });

describe('géométrie du hall (essai L 20, portée 10, flèche 3, égout 4)', () => {
  const g = hallGeometry(essai());
  it('pans : 2 × 20 × √34 = 40√34 ≈ 233,24 m²', () => {
    expect(g.slopeWidth).toBeCloseTo(Math.sqrt(34), 12);
    const pans = area(g, 'H1:pan-A') + area(g, 'H1:pan-B');
    expect(pans).toBeCloseTo(40 * Math.sqrt(34), 9);
    expect(Math.round(pans * 100) / 100).toBe(233.24);
  });
  it('longs pans 160 m², pignons 110 m², sol 200 m²', () => {
    expect(area(g, 'H1:long-A') + area(g, 'H1:long-B')).toBeCloseTo(160, 9);
    expect(area(g, 'H1:pignon-A') + area(g, 'H1:pignon-B')).toBeCloseTo(110, 9);
    expect(area(g, 'H1:sol')).toBeCloseTo(200, 9);
    expect(g.volume).toBeCloseTo(20 * 10 * 5.5, 9);
  });
  it('longueurs : égouts 40 m, faîtage 20 m, rives 4√34 m, angles 16 m, pied 60 m', () => {
    expect(g.lengths.eaves).toBeCloseTo(40, 9);
    expect(g.lengths.ridge).toBeCloseTo(20, 9);
    expect(g.lengths.rake).toBeCloseTo(4 * Math.sqrt(34), 9);
    expect(g.lengths.corners).toBeCloseTo(16, 9);
    expect(g.lengths.base).toBeCloseTo(60, 9);
  });
  it('une bande translucide retire exactement sa surface du pan opaque ; l’autre pan ne bouge pas', () => {
    const g2 = hallGeometry(essai({ slopes: [{ strips: [{ id: 'B1', width: 1500, length: 18000, U: 2.4, source: 'essai' }] }, {}] }));
    expect(area(g2, 'H1:pan-A')).toBeCloseTo(area(g, 'H1:pan-A') - 1.5 * 18, 9);
    expect(area(g2, 'H1:pan-A:B1')).toBeCloseTo(27, 9);
    expect(area(g2, 'H1:pan-B')).toBe(area(g, 'H1:pan-B'));
    // le total (opaque + translucide) est inchangé
    expect(area(g2, 'H1:pan-A') + area(g2, 'H1:pan-A:B1')).toBeCloseTo(area(g, 'H1:pan-A'), 9);
  });
  it('changer la paroi d’un pan laisse l’autre pan inchangé', () => {
    const g2 = hallGeometry(essai({ slopes: [{ construction: 'SYS-TOIT-CHEVRONS-200' }, {}] }));
    const a = g2.faces.find((f) => f.id === 'H1:pan-A');
    const b = g2.faces.find((f) => f.id === 'H1:pan-B');
    expect(a?.construction).toBe('SYS-TOIT-CHEVRONS-200');
    expect(b?.construction).toBe('SYS-TOIT-BAC-ACIER-PIR140');
    expect(b?.area).toBe(area(g, 'H1:pan-B'));
  });
  it('une bande plus grande que son pan est refusée (ni soustraite ni comptée)', () => {
    const g2 = hallGeometry(essai({ slopes: [{ strips: [{ id: 'B9', width: 7000, length: 18000, U: 2 }] }, {}] }));
    expect(g2.refused.map((r) => r.id)).toEqual(['B9']);
    expect(area(g2, 'H1:pan-A')).toBe(area(g, 'H1:pan-A'));
    expect(g2.faces.some((f) => f.id === 'H1:pan-A:B9')).toBe(false);
  });
  it('toiture à un pan : un seul pan √(10² + 3²) × 20, mur haut plus grand, pas de faîtage', () => {
    const m = hallGeometry(essai({ roof: 'mono', slopes: [{}] }));
    expect(area(m, 'H1:pan-A')).toBeCloseTo(20 * Math.sqrt(109), 9);
    expect(m.faces.some((f) => f.id === 'H1:pan-B')).toBe(false);
    expect(area(m, 'H1:long-A')).toBeCloseTo(80, 9);
    expect(area(m, 'H1:long-B')).toBeCloseTo(140, 9);
    expect(area(m, 'H1:pignon-A') + area(m, 'H1:pignon-B')).toBeCloseTo(2 * (40 + 15), 9);
    expect(m.lengths.ridge).toBe(0);
  });
});

function hallSettings(over: Partial<GenericBuilding> = {}, hall: Partial<HallParams> = {}): GenericStudySettings {
  const s = defaultGenericSettings();
  return { ...s, building: { ...s.building, levels: [], halls: [essai({ floor: { kind: 'ground', construction: 'SYS-PLANCHER-TP-XPS100', lambdaGround: 2, lambdaGroundSource: 'essai' }, ...hall })], ...over } };
}

describe('hall dans l’étude « bâtiment saisi »', () => {
  it('surfaces de l’enveloppe = la géométrie du hall, regroupées sous son nom', () => {
    const r = runGenericStudy(hallSettings(), lib, { fast: true });
    const s = (el: string) => r.surfaces.filter((x) => x.element === el && x.hall === 'H1').reduce((a, x) => a + x.area, 0);
    expect(s('wall')).toBeCloseTo(270, 9);
    expect(s('roof')).toBeCloseTo(40 * Math.sqrt(34), 9);
    expect(s('floor')).toBeCloseTo(200, 9);
    expect(r.surfaces.every((x) => x.label.startsWith('Hall H1'))).toBe(true);
    expect(r.halls).toHaveLength(1);
    expect(r.halls[0].floorU).toBeGreaterThan(0);
    // registre des faces : une ligne par face du hall
    expect(r.faces.filter((f) => f.id.startsWith('H1:')).map((f) => f.id).sort()).toEqual(['H1:long-A', 'H1:long-B', 'H1:pan-A', 'H1:pan-B', 'H1:pignon-A', 'H1:pignon-B', 'H1:sol']);
  });
  it('faîtage sans ψ de catalogue = manquant ; avec ψ saisi = compté et à vérifier', () => {
    const r = runGenericStudy(hallSettings(), lib, { fast: true });
    const ridge = r.junctions.find((j) => j.kind === 'ridge');
    expect(ridge?.length).toBeCloseTo(20, 9);
    expect(ridge?.psi).toBeUndefined();
    expect(r.missing.some((m) => /Faîtage/.test(m) && /catalogue/.test(m))).toBe(true);
    expect(r.quality).toBe('incomplete');
    const r2 = runGenericStudy({ ...hallSettings(), psiOverrides: { ridge: { psi: 0.05, source: 'essai' } } }, lib, { fast: true });
    const ridge2 = r2.junctions.find((j) => j.kind === 'ridge');
    expect(ridge2?.psi).toBe(0.05);
    expect(ridge2?.H).toBeCloseTo(1, 9);
    expect(r2.missing.some((m) => /Faîtage/.test(m))).toBe(false);
  });
  it('égouts et rives : coupe « mur ↔ toiture » d’une toiture plate, signalée à vérifier', () => {
    const r = runGenericStudy(hallSettings(), lib, { fast: true });
    const roofJ = r.junctions.filter((j) => j.kind === 'wall-roof' && j.hall === 'H1');
    expect(roofJ.reduce((a, j) => a + j.length, 0)).toBeCloseTo(40 + 4 * Math.sqrt(34), 9);
    expect(r.toVerify.some((t) => /toiture plate/.test(t))).toBe(true);
  });
  it('bande translucide : U de la fiche compté (H = U·A) ; sans U = manquant', () => {
    const strip = { id: 'B1', width: 1500, length: 18000, U: 2.4, source: 'essai' };
    const r = runGenericStudy(hallSettings({}, { slopes: [{ strips: [strip] }, {}] }), lib, { fast: true });
    const st = r.surfaces.find((x) => x.key === 'strip:H1:pan-A:B1');
    expect(st?.area).toBeCloseTo(27, 9);
    expect(st?.H).toBeCloseTo(2.4 * 27, 9);
    expect(r.junctions.find((j) => j.kind === 'roof-light')?.length).toBeCloseTo(2 * (1.5 + 18), 9);
    const r2 = runGenericStudy(hallSettings({}, { slopes: [{ strips: [{ ...strip, U: undefined }] }, {}] }), lib, { fast: true });
    expect(r2.missing.some((m) => /U de la bande translucide/.test(m))).toBe(true);
  });
  it('porte dans un pignon : retirée du pignon, refusée si plus haute que l’égout', () => {
    const base = hallSettings();
    const door = { id: 'P1', edge: 'H1:pignon-A', kind: 'door' as const, w: 4000, h: 3500, count: 1, Uw: 1.8 };
    const r = runGenericStudy({ ...base, building: { ...base.building, openings: [door] } }, lib, { fast: true });
    const pignon = r.faces.find((f) => f.id === 'H1:pignon-A');
    expect(pignon?.openings).toBeCloseTo(14, 9);
    expect(pignon?.net).toBeCloseTo(55 - 14, 9);
    expect(r.openings.map((o) => o.id)).toEqual(['P1']);
    const r2 = runGenericStudy({ ...base, building: { ...base.building, openings: [{ ...door, h: 4500 }] } }, lib, { fast: true });
    expect(r2.env.refused.map((x) => x.id)).toEqual(['P1']);
    expect(r2.openings).toHaveLength(0);
  });
  it('projet mixte : le hall et la box gardent des identités distinctes, la box est inchangée', () => {
    const s0 = defaultGenericSettings();
    const box: GenericStudySettings = { ...s0, building: { ...s0.building, levels: [{ id: 'N0', name: 'Box', outline: rectOutline(6000, 2500), height: 3000, use: 'bureau' }] } };
    const alone = runGenericStudy(box, lib, { fast: true });
    const mixed = runGenericStudy({ ...box, building: { ...box.building, halls: [essai({ name: 'Box', floor: { kind: 'ground', construction: 'SYS-PLANCHER-TP-XPS100', lambdaGround: 2 } })] } }, lib, { fast: true });
    // même nom saisi, mais identifiants et regroupements séparés
    const boxSurf = mixed.surfaces.filter((x) => !x.hall && x.element !== 'window' && x.element !== 'door');
    expect(boxSurf.map((x) => [x.key, x.area, x.U])).toEqual(alone.surfaces.filter((x) => x.element !== 'window' && x.element !== 'door').map((x) => [x.key, x.area, x.U]));
    expect(mixed.surfaces.filter((x) => x.hall === 'H1').every((x) => x.key.startsWith('H1:'))).toBe(true);
    expect(mixed.floorU).toBe(alone.floorU);
    expect(mixed.halls[0].floorU).not.toBe(alone.floorU);
    const ids = mixed.faces.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    // H_T de la box seule retrouvé dans le bilan mixte (jonctions de la box comprises)
    const boxH = mixed.surfaces.filter((x) => !x.hall).reduce((a, x) => a + (x.H ?? 0), 0) + mixed.junctions.filter((j) => !j.hall).reduce((a, j) => a + (j.H ?? 0), 0);
    expect(boxH).toBeCloseTo((alone.H as number) ?? NaN, 6);
  });
  it('bilan détaillé : chaque face et chaque jonction du hall y figurent', () => {
    const r = runGenericStudy({ ...hallSettings(), psiOverrides: { ridge: { psi: 0.05, source: 'essai' } } }, lib, { fast: true });
    const c = genericContributions(r);
    expect(c.filter((x) => x.family === 'surface').length).toBe(r.surfaces.length);
    expect(c.filter((x) => x.family === 'linear').length).toBe(r.junctions.length);
  });
  it('un hall seul n’exige pas les parois des niveaux', () => {
    const r = runGenericStudy(hallSettings(), lib, { fast: true });
    expect(r.surfaces.some((x) => !x.hall)).toBe(false);
    expect(r.env.levels).toHaveLength(0);
    expect(genericEnvelope(hallSettings().building).volume).toBeCloseTo(1100, 9);
  });
});

describe('rapport « bâtiment saisi » avec un hall', () => {
  it('FR / EN / DE : tableau des halls, faces et jonctions nommées par hall, mêmes chiffres', async () => {
    const { buildGenericReport } = await import('../../src/thermal/report/genericReport');
    const strip = { id: 'B1', width: 1500, length: 18000, U: 2.4, source: 'essai' };
    const s = { ...hallSettings({}, { slopes: [{ strips: [strip] }, {}] }), psiOverrides: { ridge: { psi: 0.05, source: 'essai' }, 'roof-light': { psi: 0.1, source: 'essai' } } };
    const cache = new Map();
    const r = runGenericStudy(s, lib, { cache });
    const textOf = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join('\n');
    const words = { fr: ['Halls et tentes', 'pignon', 'bande B1 (pan A)', 'Faîtage (hall)'], en: ['Halls and tents', 'gable', 'strip B1 (slope A)', 'Ridge (hall)'], de: ['Hallen und Zelte', 'Giebel', 'Lichtband B1 (Dachfläche A)', 'First (Halle)'] } as const;
    for (const lang of ['fr', 'en', 'de'] as const) {
      const out = buildGenericReport({ lang, project: { name: 'Hall', number: '6200RTEST', client: 'Client', address: 'Lieu' }, author: 'A. Test', date: new Date(2026, 11, 17), version: 'L5', studyName: 'Hall essai', settings: s, result: r, lib, details: [] });
      const all = out.pages.map((p) => textOf(p.svg)).join('\n');
      expect(all).not.toMatch(/undefined|NaN/);
      for (const w of words[lang]) expect(all).toContain(w);
      // les lignes « à vérifier » du chapitre 10 sont des textes du moteur, en français (limite connue du rapport « bâtiment saisi »)
      const body = all.split(lang === 'en' ? 'To be checked, not verified' : 'Zu prüfen, nicht geprüft').slice(0, -1).join('');
      if (lang !== 'fr') expect(body).not.toMatch(/long pan|pignon|bande B1/);
    }
  }, 120000);
});
