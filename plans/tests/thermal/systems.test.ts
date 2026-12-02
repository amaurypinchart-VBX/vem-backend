// Systèmes constructifs types (T15) : chaque paroi se calcule avec les matériaux de la bibliothèque.
import { describe, expect, it } from 'vitest';
import { mergeThermal } from '../../src/thermal/library/merge';
import { THERMAL_SEED } from '../../src/thermal/library/seed';
import { MATERIALS } from '../../src/thermal/library/materials.data';
import { SYSTEM_CONSTRUCTIONS, SYSTEM_MATERIALS } from '../../src/thermal/library/systems.data';
import { computeConstruction } from '../../src/thermal/core/layers';
import { computeConstructionFull } from '../../src/thermal/core/period';

const lib = mergeThermal({ ...THERMAL_SEED, materials: [...THERMAL_SEED.materials, ...SYSTEM_MATERIALS], constructions: [...THERMAL_SEED.constructions, ...SYSTEM_CONSTRUCTIONS] }, []);

describe('systèmes constructifs types', () => {
  it('clés uniques, préfixe SYS-, pas déjà dans les matériaux de base, et dans la bibliothèque de départ', () => {
    const keys = SYSTEM_CONSTRUCTIONS.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.every((k) => k.startsWith('SYS-'))).toBe(true);
    const mk = new Set(MATERIALS.map((m) => m.key));
    expect(SYSTEM_MATERIALS.every((m) => !mk.has(m.key))).toBe(true);
    const seeded = new Set(THERMAL_SEED.constructions.map((c) => c.key));
    expect(keys.every((k) => seeded.has(k))).toBe(true);
    expect(SYSTEM_MATERIALS.every((m) => m.status !== 'known')).toBe(true);
  });
  for (const c of SYSTEM_CONSTRUCTIONS)
    it(`${c.key} : U calculé`, () => {
      const r0 = computeConstruction(c, lib);
      const r = r0.method === 'numerical-required' ? computeConstructionFull(c, lib) : r0;
      expect(r.missing).toEqual([]);
      const U = r.Uc ?? r.U;
      expect(U).toBeGreaterThan(0.05);
      expect(U).toBeLessThan(1.5);
    });
  it('metal stud : calcul 2D obligatoire, U plus fort qu’avec des montants bois', () => {
    const c = SYSTEM_CONSTRUCTIONS.find((x) => x.key === 'SYS-MUR-METAL-STUD-C100')!;
    expect(computeConstruction(c, lib).method).toBe('numerical-required');
    const steel = computeConstructionFull(c, lib).Uc as number;
    const wood = computeConstructionFull({ ...c, framing: { material: 'BOIS-RESINEUX-500', width: 50, depth: 100, spacing: 600, layer: 2 } }, lib).Uc as number;
    expect(steel).toBeGreaterThan(wood);
  });
  it('béton isolé par l’intérieur : signalé', () => {
    expect(SYSTEM_CONSTRUCTIONS.find((x) => x.key === 'SYS-MUR-BETON-ITI-PIR100')?.note).toMatch(/simulation dynamique/);
  });
});
