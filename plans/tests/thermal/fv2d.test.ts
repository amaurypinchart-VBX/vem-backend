// Étude thermique T2 — moteur 2D (volumes finis, EN ISO 10211) : exactitude 1D, bilan, rotation, symétrie, convergence,
// cavités, erreurs de dessin, détails Viewbox comparés au pré-calcul de Berne (spec § 3.4).
import { describe, expect, it } from 'vitest';
import type { DetailSpec } from '../../src/thermal/core/detail';
import { VOID, computeDetail } from '../../src/thermal/core/detail';
import { axisLines } from '../../src/thermal/core/fv2d';
import { BERNE, BUILD_BERNE_A, boxJunction, floorEdge, floorFieldU, floorPeriod, outerCorner, roofEdge, roofFieldU, roofJunction, roofPeriod, viewboxPresets, wallU } from '../../src/thermal/core/presets';

const A = BUILD_BERNE_A;
const canalIsole = { t: 0, side: 'inside' as const, lambda: BERNE.floorInsulation, overlap: 0 };
const bande = { t: 40, side: 'outside' as const, lambda: BERNE.pir, overlap: 50 };
import { seedLibrary } from '../../src/thermal/library/seed';
import { materialLookup } from '../../src/thermal/library/merge';

const look = materialLookup(seedLibrary());

const slab = (layers: Array<[number, number]>, section: 'plan' | 'vertical' = 'plan'): DetailSpec => {
  let y = 0;
  const regions = layers.map(([t, lambda], i) => {
    const r = { id: `s${i}`, rect: { x: 0, y, w: 500, h: t }, material: 'X', lambda };
    y += t;
    return r;
  });
  return { key: 'S', name: 'S', kind: 'period', section, regions, seeds: { in: [250, -100], out: [250, y + 100] }, flanks: [], convention: 'external' };
};

/** Rotation d'un quart de tour (x, y) → (−y, x). */
function rotate(d: DetailSpec): DetailSpec {
  const r = (p: [number, number]): [number, number] => [-p[1], p[0]];
  return {
    ...d,
    regions: d.regions.map((g) => ({ ...g, rect: g.rect ? { x: -(g.rect.y + g.rect.h), y: g.rect.x, w: g.rect.h, h: g.rect.w } : undefined })),
    seeds: { in: r(d.seeds.in), out: r(d.seeds.out) },
  };
}
const mirror = (d: DetailSpec): DetailSpec => ({
  ...d,
  regions: d.regions.map((g) => ({ ...g, rect: g.rect ? { ...g.rect, x: -(g.rect.x + g.rect.w) } : undefined })),
  seeds: { in: [-d.seeds.in[0], d.seeds.in[1]], out: [-d.seeds.out[0], d.seeds.out[1]] },
});

describe('maillage', () => {
  it('passe par toutes les ruptures (même 0,5 mm) et reste gradué', () => {
    const lines = axisLines([0, 0.5, 100, 100.5, 1100], { near: 2, max: 20, ratio: 1.3 });
    for (const b of [0, 0.5, 100, 100.5, 1100]) expect(lines).toContain(b);
    const w = lines.slice(1).map((v, i) => v - lines[i]);
    expect(Math.max(...w)).toBeLessThanOrEqual(20.01);
    for (let i = 1; i < w.length; i++) expect(Math.max(w[i] / w[i - 1], w[i - 1] / w[i])).toBeLessThan(2.05);
  });
});

describe('moteur 2D', () => {
  it('paroi multicouche : U = 1 / R_T exactement (le volume fini est exact en 1D)', () => {
    const r = computeDetail(slab([[18, 0.13], [100, 0.035], [0.5, 50]]), look);
    const RT = 0.13 + 0.018 / 0.13 + 0.1 / 0.035 + 0.0005 / 50 + 0.04;
    expect(r.Ueq).toBeCloseTo(1 / RT, 9);
    expect(r.balance).toBeLessThan(1e-9);
  });
  it('coupe verticale : Rsi selon l’orientation (plafond 0,10, sol 0,17)', () => {
    const roof = computeDetail(slab([[100, 0.035]], 'vertical'), look);
    expect(roof.Ueq).toBeCloseTo(1 / (0.1 + 0.1 / 0.035 + 0.04), 9);
    const floor = slab([[100, 0.035]], 'vertical');
    floor.seeds = { in: [250, 200], out: [250, -100] };
    expect(computeDetail(floor, look).Ueq).toBeCloseTo(1 / (0.17 + 0.1 / 0.035 + 0.04), 9);
  });
  it('rotation d’un quart de tour et miroir : même L2D', () => {
    const j = boxJunction(A);
    const a = computeDetail(j, look, { skipCondensation: true });
    const b = computeDetail(rotate(j), look, { skipCondensation: true });
    expect(Math.abs(a.L2D - b.L2D) / a.L2D).toBeLessThan(1e-6);
    const c = outerCorner(A);
    const ca = computeDetail(c, look, { skipCondensation: true });
    const cb = computeDetail(mirror(c), look, { skipCondensation: true });
    expect(Math.abs(ca.L2D - cb.L2D) / ca.L2D).toBeLessThan(1e-6);
  });
  it('convergence : maillage deux fois plus fin ⇒ ψ change de moins de 1 %', () => {
    for (const d of [boxJunction(A), roofEdge(A), roofEdge(A, canalIsole), boxJunction(), roofEdge(), floorEdge()]) {
      // EN ISO 10211 : le flux (L2D) change de moins de 1 % ; ψ à 1 % près, ou à 0,005 W/mK près quand il est proche de 0
      const a = computeDetail(d, look, { skipCondensation: true });
      const b = computeDetail(d, look, { skipCondensation: true, grid: { near: 1, max: 10 } });
      expect(Math.abs(a.L2D - b.L2D) / b.L2D).toBeLessThan(0.01);
      expect(Math.abs((a.psiE as number) - (b.psiE as number))).toBeLessThan(Math.max(0.005, 0.01 * Math.abs(b.psiE as number)));
    }
  });
  it('bilan d’énergie < 1e-6 et cavités fermées détectées', () => {
    for (const d of [...viewboxPresets(), ...viewboxPresets(A)]) {
      const r = computeDetail(d, look, { skipCondensation: true });
      expect(r.missing).toEqual([]);
      expect(r.balance).toBeLessThan(1e-6);
    }
    expect(computeDetail(boxJunction(A), look, { skipCondensation: true }).cavities.length).toBe(2);
  });
  it('erreurs de dessin : air qui communique, point dans un matériau', () => {
    const open: DetailSpec = { ...slab([[100, 0.035]]), regions: [{ id: 'a', rect: { x: 0, y: 0, w: 100, h: 100 }, material: 'X', lambda: 0.035 }], seeds: { in: [-50, 150], out: [150, 150] } };
    expect(computeDetail(open, look).missing.join(' ')).toMatch(/communiquent/);
    const inMat = { ...slab([[100, 0.035]]), seeds: { in: [250, 50] as [number, number], out: [250, 200] as [number, number] } };
    expect(computeDetail(inMat, look).missing.join(' ')).toMatch(/placé dans un matériau/);
  });
  it('vide dessiné dans un tube : cavité fermée (λ équivalent), pas de l’air intérieur', () => {
    const d: DetailSpec = {
      ...slab([[100, 0.035]]),
      regions: [
        { id: 'a', rect: { x: 0, y: 0, w: 500, h: 100 }, material: 'X', lambda: 0.035 },
        { id: 't', rect: { x: 200, y: 0, w: 100, h: 100 }, material: 'ACIER' },
        { id: 'v', rect: { x: 205, y: 5, w: 90, h: 90 }, material: VOID },
      ],
    };
    const r = computeDetail(d, look, { skipCondensation: true });
    expect(r.cavities.length).toBe(1);
    expect(r.cavities[0].lambda).toBeGreaterThan(0.3);
  });
  it('ψ négatif possible en dimensions extérieures (angle) et ψi > ψe', () => {
    const r = computeDetail(outerCorner(A), look);
    expect((r.psiI as number) - (r.psiE as number)).toBeGreaterThan(0);
  });
});

/**
 * Détails Permabox de Berne (géométrie mesurée dans le DAE le 02.12.2026 — panneau de toiture 45 et plaque de plancher
 * entre les rives —, matériaux de l'annexe A) comparés au pré-calcul de Berne (spec § 3.4). Les scripts du pré-calcul ne
 * sont pas dans le repo ; écarts connus notés dans docs/thermique/PLAN.md. Seuls les cas alignés sont exigés à ± 10 %.
 */
describe('Berne — comparaison au pré-calcul', () => {
  const within = (v: number, ref: number, tol = 0.1) => Math.abs(v - ref) / Math.abs(ref) <= tol;
  it('parois : mur 0,175, plancher 0,291 / 0,430 avec solives', () => {
    expect(within(wallU(A), 0.175, 0.02)).toBe(true);
    expect(within(floorFieldU(A), 0.291, 0.01)).toBe(true);
    expect(within(computeDetail(floorPeriod(A), look).Ueq as number, 0.43)).toBe(true);
  });
  it('rive haute, canal sous isolant : ψe ≈ 0,27, fRsi ≈ 0,10', () => {
    const r = computeDetail(roofEdge(A, canalIsole), look);
    expect(within(r.psiE as number, 0.27)).toBe(true);
    expect(Math.abs((r.fRsiCalc as number) - 0.1)).toBeLessThan(0.03);
  });
  it('rive haute ouverte sur le plénum : ψe ≈ 1,06, fRsi ≈ 0,23 (pont majeur, condensation)', () => {
    const r = computeDetail(roofEdge(A), look);
    expect(within(r.psiE as number, 1.06)).toBe(true);
    expect(Math.abs((r.fRsiCalc as number) - 0.23)).toBeLessThan(0.03);
    // −8 °C dehors : surface sous le point de rosée de 20 °C / 60 % (12 °C)
    expect(r.thetaSiMin as number).toBeLessThan(12);
  });
  it('rive basse, plaque entre les rives : ψe ≈ 0,06, fRsi ≈ 0,70 (sous le point de rosée)', () => {
    const r = computeDetail(floorEdge(A), look);
    expect(Math.abs((r.psiE as number) - 0.06)).toBeLessThan(0.03);
    expect(r.fRsiCalc as number).toBeLessThan(0.75);
    // plaque posée sur les rives (Viewbox) : la rive est sous l'isolant, pas de condensation
    const over = computeDetail(floorEdge({ ...A, floor: { ...A.floor, inRim: false } }), look);
    expect(over.fRsiCalc as number).toBeGreaterThan(0.85);
  });
  it('jonction de toiture : aucune fuite d’air extérieur au bord de la coupe (ψ ≤ ce que laisse passer le panneau)', () => {
    // panneau 45 + EPDM par-dessus les deux rives : le flux ne peut pas dépasser celui du panneau seul sur 2,4 m
    const over = { ...A, roof: { ...A.roof, inRim: false } };
    const r = computeDetail(roofJunction(over), look, { skipCondensation: true });
    const bound = 2.4 / (45 / 1000 / BERNE.roofCore + 0.005 / BERNE.epdm + 0.04) - 2.4 * roofFieldU(over);
    expect(r.psiE as number).toBeLessThan(bound);
    // panneau entre les rives (mesuré à Berne) : les deux rives ne sont couvertes que par l'EPDM
    expect(computeDetail(roofJunction(A), look, { skipCondensation: true }).psiE as number).toBeGreaterThan(0.8);
  });
  it('écarts connus, en attente des scripts du pré-calcul', () => {
    const out: Record<string, number | undefined> = {};
    out.jonction = computeDetail(boxJunction(A), look, { skipCondensation: true }).psiE; // pré-calcul 0,73
    out.bande = computeDetail(boxJunction(A, bande), look, { skipCondensation: true }).psiE; // 0,21
    out.rivebasse = computeDetail(floorEdge(A), look, { skipCondensation: true }).psiE; // 0,06
    out.angle = computeDetail(outerCorner(A), look, { skipCondensation: true }).psiE; // 0,05
    out.toiture = computeDetail(roofPeriod(A), look, { skipCondensation: true }).Ueq; // 0,228
    // la bande isolante divise le pont de la jonction, comme dans le pré-calcul (0,73 → 0,21)
    expect((out.bande as number) / (out.jonction as number)).toBeLessThan(0.75);
    for (const v of Object.values(out)) expect(Number.isFinite(v)).toBe(true);
  });
});
