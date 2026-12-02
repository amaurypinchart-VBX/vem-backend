// EN ISO 13370 (T15) : dalle sur terre-plein, plancher sur vide sanitaire, plancher sur l'air extérieur — cas calculés
// à la main (formules saisies sans relecture du texte de la norme : la vérification porte sur le câblage et le sens).
import { describe, expect, it } from 'vitest';
import { characteristic, outsideFloor, slabOnGround, suspendedFloor } from '../../src/thermal/core/iso13370';

describe('EN ISO 13370 — dalle sur terre-plein', () => {
  it('dalle non isolée 10 × 10 m, murs 0,30 m : B′ = 5 m, dt = 0,72 m, U ≈ 0,7615', () => {
    const r = slabOnGround({ area: 100, perimeter: 40, wallThickness: 0.3, Rf: 0 });
    expect(r.Bp).toBeCloseTo(5, 9);
    expect(r.dt).toBeCloseTo(0.72, 9);
    expect(r.branch).toBe('dt<B');
    // 2·2 / (π·5 + 0,72) · ln(π·5 / 0,72 + 1) = 0,243487 × 3,127488
    expect(r.U).toBeCloseTo(0.7615, 3);
    expect(r.record.clause).toMatch(/à vérifier sur le texte/);
  });
  it('dalle bien isolée (Rf = 4) : dt ≥ B′ ⇒ U = λ / (0,457 B′ + dt) ≈ 0,1817', () => {
    const r = slabOnGround({ area: 100, perimeter: 40, wallThickness: 0.3, Rf: 4 });
    expect(r.dt).toBeCloseTo(8.72, 9);
    expect(r.branch).toBe('dt>=B');
    expect(r.U).toBeCloseTo(2 / (0.457 * 5 + 8.72), 9);
    expect(r.U).toBeCloseTo(0.1817, 3);
  });
  it('plus d’isolant, plus grand bâtiment, sol moins conducteur : U baisse', () => {
    const base = slabOnGround({ area: 100, perimeter: 40, wallThickness: 0.3, Rf: 1 }).U;
    expect(slabOnGround({ area: 100, perimeter: 40, wallThickness: 0.3, Rf: 2 }).U).toBeLessThan(base);
    expect(slabOnGround({ area: 400, perimeter: 80, wallThickness: 0.3, Rf: 1 }).U).toBeLessThan(base);
    expect(slabOnGround({ area: 100, perimeter: 40, wallThickness: 0.3, Rf: 1, lambdaGround: 1.5 }).U).toBeLessThan(base);
    expect(characteristic(100, 0)).toBe(Infinity);
    expect(slabOnGround({ area: 100, perimeter: 0, wallThickness: 0.3, Rf: 1 }).U).toBe(0);
  });
});

describe('EN ISO 13370 — plancher sur vide sanitaire / sur pieds', () => {
  const base = { area: 14.75, perimeter: 16.8, wallThickness: 0.1, Rf: 2, h: 0.4, Uw: 5 };
  it('ouvertures énormes (plinthe ouverte) : U tend vers Uf = 1 / (0,17 + Rf + 0,17)', () => {
    const r = suspendedFloor({ ...base, eps: 1000 });
    expect(r.Uf).toBeCloseTo(1 / 2.34, 9);
    expect(r.U).toBeCloseTo(r.Uf, 3);
  });
  it('plinthe fermée avec peu d’ouvertures : U plus bas que plinthe ouverte, et plus bas que sur l’air extérieur', () => {
    const open = suspendedFloor({ ...base, eps: 0.5 }).U;
    const closed = suspendedFloor({ ...base, eps: 0.001, Uw: 1 }).U;
    expect(closed).toBeLessThan(open);
    expect(closed).toBeLessThan(outsideFloor({ Rf: 2 }).U);
    expect(outsideFloor({ Rf: 2 }).U).toBeCloseTo(1 / 2.21, 9);
  });
  it('Ux = 2 h Uw / B′ + 1450 ε v fw / B′ ; 1/U = 1/Uf + 1/(Ug + Ux)', () => {
    const r = suspendedFloor({ ...base, eps: 0.003, v: 4, fw: 0.05 });
    const Bp = 14.75 / (0.5 * 16.8);
    expect(r.Ux).toBeCloseTo((2 * 0.4 * 5) / Bp + (1450 * 0.003 * 4 * 0.05) / Bp, 9);
    expect(1 / r.U).toBeCloseTo(1 / r.Uf + 1 / (r.Ug + r.Ux), 9);
    expect(r.records[0].clause).toMatch(/§ 9\.3/);
  });
});
