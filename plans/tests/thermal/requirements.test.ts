// Exigences (T17) : contrôle d'un jeu de valeurs limites saisies avec leur source ; pas de valeur réglementaire tapée.
import { describe, expect, it } from 'vitest';
import { SEED_REQUIREMENTS, checkRequirements, cleanRequirementSet, seedRequirements } from '../../src/thermal/core/requirements';
import type { RequirementSet } from '../../src/thermal/core/requirements';
import { defaultSettings } from '../../src/thermal/core/study';

const src = { kind: 'user' as const, ref: 'texte saisi pour le test', date: '2026-12-01' };
const set = (o: Partial<RequirementSet> = {}): RequirementSet => ({ id: 'T', name: 'Test', source: src, status: 'known', ...o });

describe('exigences', () => {
  it('jeux de départ : l’objectif de l’étude par défaut, puis l’exigence du contrat de Berne (texte cité)', () => {
    expect(SEED_REQUIREMENTS).toHaveLength(2);
    expect(SEED_REQUIREMENTS[1].source.quote).toBeTruthy();
    expect(seedRequirements()[0].umean).toBe(defaultSettings().target.value);
    expect(SEED_REQUIREMENTS[0].umax).toBeUndefined();
  });
  it('U max par paroi et U moyen : η, verdict le plus défavorable', () => {
    const r = checkRequirements(set({ umax: { wall: 0.24, roof: 0.2 }, umean: 0.2 }), { U: { wall: 0.2, roof: 0.21 }, Umean: 0.19 });
    const by = Object.fromEntries(r.rows.map((x) => [x.key, x]));
    expect(by['umax.wall'].eta).toBeCloseTo(0.2 / 0.24, 9);
    expect(by['umax.wall'].verdict).toBe('ok');
    expect(by['umax.roof'].verdict).toBe('fail');
    expect(by['umax.roof'].ok).toBe(false);
    expect(by.umean.verdict).toBe('ok');
    expect(r.verdict).toBe('fail');
  });
  it('valeur non calculée = incomplet ; exigence « à vérifier » = limite au mieux', () => {
    expect(checkRequirements(set({ umax: { window: 1.3 } }), { U: {} }).verdict).toBe('incomplete');
    expect(checkRequirements(set({ status: 'suggested', umean: 0.3 }), { U: {}, Umean: 0.1 }).verdict).toBe('limit');
    expect(checkRequirements(set({ status: 'missing', umean: 0.3 }), { U: {}, Umean: 0.1 }).verdict).toBe('incomplete');
    expect(checkRequirements(set(), { U: {} }).verdict).toBe('incomplete');
  });
  it('fRsi minimal : plus grand = mieux ; ψ max', () => {
    const r = checkRequirements(set({ fRsiMin: 0.7, psiMax: 0.1 }), { U: {}, worstFRsi: 0.75, worstPsi: 0.12 });
    const by = Object.fromEntries(r.rows.map((x) => [x.key, x]));
    expect(by.fRsiMin.eta).toBeCloseTo(0.7 / 0.75, 9);
    expect(by.fRsiMin.verdict).toBe('ok');
    expect(by.psiMax.verdict).toBe('fail');
  });
  it('nettoyage tolérant d’un jeu saisi', () => {
    expect(cleanRequirementSet({ id: 'x' })).toBeNull();
    const c = cleanRequirementSet({ id: 'BE', name: 'Belgique', source: src, status: 'bizarre', umax: { wall: 0.24, roof: -1, x: 3 }, umean: 'a' });
    expect(c?.status).toBe('suggested');
    expect(c?.umax).toEqual({ wall: 0.24 });
    expect(c?.umean).toBeUndefined();
  });
});
