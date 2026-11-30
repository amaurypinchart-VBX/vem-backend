// T9 : fiche produit trouvée par l'IA → produit « à vérifier » avec les seules valeurs gardées et leur source.
import { describe, expect, it } from 'vitest';
import type { AiProductAnswer } from '../../src/thermal/library/aiProduct';
import { aiRows, declaredUText, defaultKept, parseDeclaredU, productFromAnswer } from '../../src/thermal/library/aiProduct';
import { seedLibrary } from '../../src/thermal/library/seed';
import { computeConstruction } from '../../src/thermal/core/layers';

const page = { url: 'https://example.com/fiche-qc.pdf', title: 'Fiche QuadCore AWP' };
const answer: AiProductAnswer = {
  brand: 'Kingspan',
  name: 'QuadCore AWP',
  kind: 'sandwich',
  family: null,
  thicknesses: { values: [80, 100, 120], ...page, quote: 'Épaisseurs : 80, 100, 120 mm', check: { verified: 'citation', missing: [] } },
  lambdaD: { value: 0.018, ...page, quote: 'λD = 0,018 W/mK', check: { verified: 'citation', missing: [] } },
  lambdaDesign: null,
  declaredU: [
    { t: 100, U: 0.18, rs: null, ...page, quote: '100 mm : U = 0,18 W/m²K', check: { verified: 'citation', missing: [] } },
    { t: 120, U: 0.16, rs: null, ...page, quote: '120 mm : U = 0,15 W/m²K', check: { verified: 'no', missing: [0.16] } },
  ],
  Ud: null,
  Uw: null,
  mu: null,
  rho: { value: 40, ...page, quote: 'densité 40 kg/m³', check: { verified: 'quote', missing: [] } },
  euroclass: { text: 'B-s1,d0', ...page, quote: 'Euroclasse B-s1,d0' },
  questions: ['Quelle référence exacte (KS1000 AWP ou RW) ?'],
  notes: '',
  sources: [page],
};

describe('fiche produit par l’IA', () => {
  it('lignes à revoir et valeurs cochées d’office (pas celles qu’on ne retrouve pas)', () => {
    const rows = aiRows(answer);
    expect(rows.map((r) => r.id)).toEqual(['lambdaD', 'thicknesses', 'declaredU:0', 'declaredU:1', 'rho', 'euroclass']);
    const kept = defaultKept(rows);
    expect(kept.has('declaredU:1')).toBe(false);
    // seulement dans l'extrait recopié par l'IA : décoché d'office
    expect(kept.has('rho')).toBe(false);
    expect(kept.has('euroclass')).toBe(false);
  });

  it('produit « à vérifier » : valeurs gardées, source = la page, U déclaré utilisable par le calcul', () => {
    const p = productFromAnswer(answer, new Set([...defaultKept(aiRows(answer)), 'rho', 'euroclass']), { key: 'PROD-QC-AWP', date: '2026-11-30', by: 'A. Test' });
    expect(p.status).toBe('suggested');
    expect(p.source.kind).toBe('ai');
    expect(p.source.url).toBe(page.url);
    expect(p.source.note).toMatch(/à vérifier/);
    expect(p.lambdaD).toBe(0.018);
    expect(p.declaredU).toEqual([{ t: 100, U: 0.18 }]);
    expect(p.thicknesses).toEqual([80, 100, 120]);
    expect(p.rho).toBe(40);
    expect(p.euroclass).toBe('B-s1,d0');
    expect(p.family).toBe('insulation');
    // le produit sert tel quel dans une paroi type (U déclaré EN 14509) — et reste « à vérifier »
    const lib = seedLibrary();
    lib.products.set(p.key, p);
    const r = computeConstruction({ key: 'MUR-TEST', name: 'Mur test', element: 'wall', layers: [{ ref: { product: p.key }, thickness: 100, role: 'insulation' }], placement: 'drawn' }, lib);
    expect(r.Uc).toBeCloseTo(0.18, 6);
    expect(r.toVerify.length).toBeGreaterThan(0);
  });

  it('une valeur décochée n’entre pas dans le produit', () => {
    const p = productFromAnswer(answer, new Set(['lambdaD']), { key: 'K', date: '2026-11-30', by: 'x' });
    expect(p.lambdaD).toBe(0.018);
    expect(p.declaredU).toBeUndefined();
    expect(p.rho).toBeUndefined();
    expect(p.euroclass).toBeUndefined();
  });

  it('U déclarés saisis à la main', () => {
    expect(parseDeclaredU('100 = 0,18 ; 120 mm: 0.15')).toEqual([
      { t: 100, U: 0.18 },
      { t: 120, U: 0.15 },
    ]);
    expect(parseDeclaredU('n’importe quoi')).toBeUndefined();
    expect(declaredUText([{ t: 100, U: 0.18 }])).toBe('100 = 0,18');
  });
});
