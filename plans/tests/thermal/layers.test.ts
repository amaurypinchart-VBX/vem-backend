// Étude thermique T1 — physique 1D (EN ISO 6946) : résistances, lames d'air, méthode combinée, corrections, verdicts.
import { describe, expect, it } from 'vitest';
import { seedLibrary } from '../../src/thermal/library/seed';
import { computeConstruction, constructionEta } from '../../src/thermal/core/layers';
import { computeConstructionFull } from '../../src/thermal/core/period';
import { RS, airLayerR, cavityLambda, cavityR, haOf, hr0 } from '../../src/thermal/core/surface';
import { dewPoint } from '../../src/thermal/core/units';
import { thermalVerdict, num } from '../../src/thermal/core/records';
import type { Construction } from '../../src/thermal/core/types';
import { mergeThermal } from '../../src/thermal/library/merge';
import { THERMAL_SEED } from '../../src/thermal/library/seed';

const lib = seedLibrary();
const get = (k: string) => lib.constructions.get(k) as Construction;

describe('surfaces et lames d’air', () => {
  it('résistances superficielles selon le sens du flux', () => {
    expect(RS.si).toEqual({ up: 0.1, horizontal: 0.13, down: 0.17 });
    expect(RS.se).toBe(0.04);
  });
  it('lame d’air : formule de l’annexe D, calculée à la main', () => {
    // 25 mm, flux horizontal, ε 0,9 / 0,9 : ha = max(1,25 ; 0,025/0,025) = 1,25 ; E = 1/(2/0,9 − 1)
    const E = 1 / (2 / 0.9 - 1);
    expect(airLayerR(0.025, 'horizontal')).toBeCloseTo(1 / (1.25 + E * hr0()), 10);
    expect(haOf(0.005, 'horizontal')).toBeCloseTo(5, 10);
    expect(haOf(0.1, 'down')).toBeCloseTo(0.12 * Math.pow(0.1, -0.44), 10);
    expect(hr0(10)).toBeCloseTo(4 * 5.67e-8 * 283.15 ** 3, 10);
  });
  it('petite cavité : tend vers la lame d’air quand elle s’élargit', () => {
    expect(cavityR(0.03, 1e6, 'horizontal')).toBeCloseTo(airLayerR(0.03, 'horizontal'), 6);
    // cavité étroite : moins de rayonnement entre les faces, résistance plus grande
    expect(cavityR(0.03, 0.03, 'horizontal')).toBeGreaterThan(airLayerR(0.03, 'horizontal'));
  });
  it('intérieur d’un tube 100 × 100 × 5 : λ équivalent ≈ 0,40 (hypothèse de l’annexe A)', () => {
    expect(cavityLambda(0.09, 0.09, 'horizontal')).toBeGreaterThan(0.37);
    expect(cavityLambda(0.09, 0.09, 'horizontal')).toBeLessThan(0.42);
  });
  it('point de rosée (Magnus) : 20 °C à 60 / 70 / 80 % = 12,0 / 14,4 / 16,4 °C (spec § 3.4)', () => {
    expect(dewPoint(20, 0.6)).toBeCloseTo(12.0, 1);
    expect(dewPoint(20, 0.7)).toBeCloseTo(14.4, 1);
    expect(dewPoint(20, 0.8)).toBeCloseTo(16.4, 1);
  });
});

describe('parois types', () => {
  it('mur QuadCore 100 : U déclaré EN 14509 (0,18), à vérifier', () => {
    const r = computeConstruction(get('MUR-QUADCORE-100'), lib);
    expect(r.Uc).toBeCloseTo(0.18, 6);
    expect(r.quality).toBe('suggested');
    expect(r.layers[0].how).toBe('declared-U');
  });
  it('mur QuadCore 100 par ses couches : 0,175 W/m²K comme le pré-calcul de Berne', () => {
    const c = get('MUR-QUADCORE-100');
    const r = computeConstruction({ ...c, layers: [{ ...c.layers[0], ignoreDeclaredU: true }] }, lib);
    expect(r.layers[0].how).toBe('sandwich-layers');
    expect(r.Uc).toBeCloseTo(1 / (0.13 + 0.099 / 0.018 + 0.001 / 50 + 0.04), 6);
    expect(Math.abs((r.Uc as number) - 0.175)).toBeLessThan(0.002);
  });
  it('plancher Viewbox sans les solives : U = 0,291 (pré-calcul de Berne)', () => {
    const r = computeConstruction(get('PLANCHER-VBX-100'), lib);
    expect(r.Ufield).toBeCloseTo(1 / (0.17 + 0.015 / 0.17 + 0.036 / 0.13 + 0.1 / 0.035 + 0.04), 6);
    expect(Math.abs((r.Ufield as number) - 0.291)).toBeLessThan(0.001);
  });
  it('ossature acier : méthode combinée interdite, calcul 2D obligatoire', () => {
    const r = computeConstruction(get('PLANCHER-VBX-100'), lib);
    expect(r.method).toBe('numerical-required');
    expect(r.quality).toBe('incomplete');
    expect(r.Uc).toBeUndefined();
    const full = computeConstructionFull(get('PLANCHER-VBX-100'), lib);
    expect(full.method).toBe('numerical');
    // pré-calcul de Berne : 0,430 avec les solives tube 100 × 50 × 3 tous les 1 050 mm
    expect(Math.abs((full.Uc as number) - 0.43) / 0.43).toBeLessThan(0.05);
    expect(full.records.some((x) => x.key === 'thermal.periodU')).toBe(true);
  });
  it('ossature bois : méthode combinée (bornes, rapport) et calcul 2D proches', () => {
    const c = get('MUR-OSSATURE-KVH-120');
    const r = computeConstruction(c, lib);
    expect(r.method).toBe('combined');
    const cb = r.combined!;
    expect(cb.upper).toBeGreaterThan(cb.lower);
    expect(cb.ratio).toBeLessThan(1.5);
    expect(cb.fraction).toBeCloseTo(60 / 625, 10);
    // lame ventilée : elle et le bardage sont ignorés, Rse = Rsi
    expect(r.rse).toBe(0.13);
    expect(r.layers.filter((l) => l.excluded).map((l) => l.index)).toEqual([3, 4]);
    // à la main : R champ = 0,120/0,035 ; R ossature = 0,120/0,13
    const RTb = 0.13 + 0.12 / 0.035 + 0.13;
    const RTa = 0.13 + 0.12 / 0.13 + 0.13;
    const fa = 60 / 625;
    const upper = 1 / (fa / RTa + (1 - fa) / RTb);
    const lower = 0.13 + 1 / (fa / (0.12 / 0.13) + (1 - fa) / (0.12 / 0.035)) + 0.13;
    expect(cb.upper).toBeCloseTo(upper, 9);
    expect(cb.lower).toBeCloseTo(lower, 9);
    const full = computeConstructionFull(c, lib);
    expect(full.method).toBe('numerical');
    expect(Math.abs((full.Uc as number) - cb.U) / cb.U).toBeLessThan(0.05);
  });
  it('donnée manquante : incomplet, jamais de valeur inventée', () => {
    const c: Construction = { key: 'X', name: 'X', element: 'wall', placement: 'drawn', layers: [{ ref: { product: 'NIDAPLAST-MUR' }, thickness: 60, role: 'structure' }] };
    const r = computeConstruction(c, lib);
    expect(r.quality).toBe('incomplete');
    expect(r.Uc).toBeUndefined();
    expect(r.missing.length).toBeGreaterThan(0);
  });
  it('correction pour fixations (annexe F.3), calculée à la main', () => {
    const c: Construction = {
      key: 'Y',
      name: 'Y',
      element: 'wall',
      placement: 'over-outside',
      layers: [
        { ref: { material: 'CONTREPLAQUE-500' }, thickness: 18, role: 'board' },
        { ref: { material: 'PIR-022' }, thickness: 100, role: 'insulation' },
      ],
      fasteners: { perM2: 6, diameter: 6, lambda: 50, layer: 1 },
    };
    const r = computeConstruction(c, lib);
    const RTh = 0.13 + 0.018 / 0.13 + 0.1 / 0.022 + 0.04;
    const dUf = ((0.8 * 50 * ((Math.PI * 0.006 ** 2) / 4) * 6) / 0.1) * Math.pow(0.1 / 0.022 / RTh, 2);
    expect(r.deltaU.fasteners).toBeCloseTo(dUf, 10);
    expect(r.Uc).toBeCloseTo(1 / RTh + dUf, 10);
  });
  it('une valeur confirmée en base rend la paroi « ok »', () => {
    const qc = THERMAL_SEED.products.find((p) => p.key === 'KINGSPAN-QUADCORE-100')!;
    const l2 = mergeThermal(THERMAL_SEED, [
      { id: '1', kind: 'product', key: qc.key, name: qc.name, data: { ...qc, status: undefined }, status: 'known', disabled: false, confirmedBy: 'u', confirmedAt: null },
    ]);
    const r = computeConstruction(get('MUR-QUADCORE-100'), l2);
    expect(r.quality).toBe('ok');
    expect(l2.origin.get('product:KINGSPAN-QUADCORE-100')).toBe('override');
  });
});

describe('objectif et verdict', () => {
  it('seuils : 5 % de marge, « à vérifier » plafonne à limite', () => {
    expect(thermalVerdict(0.9)).toBe('ok');
    expect(thermalVerdict(0.97)).toBe('limit');
    expect(thermalVerdict(1.01)).toBe('fail');
    expect(thermalVerdict(0.5, 'suggested')).toBe('limit');
    expect(thermalVerdict(0.5, 'incomplete')).toBe('incomplete');
  });
  it('η par rapport à U max, R min (sans Rsi/Rse) et R_T min', () => {
    const r = computeConstruction(get('MUR-QUADCORE-100'), lib);
    expect(constructionEta(r, { kind: 'U', value: 0.2 })).toBeCloseTo(0.18 / 0.2, 10);
    expect(constructionEta(r, { kind: 'RT', value: 5 })).toBeCloseTo(5 / (1 / 0.18), 10);
    expect(constructionEta(r, { kind: 'R', value: 5 })).toBeCloseTo(5 / (1 / 0.18 - 0.17), 10);
  });
  it('nombres à la française', () => {
    expect(num(0.13)).toBe('0,13');
    expect(num(100, 0)).toBe('100');
    expect(num(-1.5, 2)).toBe('−1,5');
  });
});
