// Baies (T17) : Uw / Ud par EN ISO 10077-1 (formule simplifiée), calculés à la main.
import { describe, expect, it } from 'vitest';
import { OPENING_CLASSES, doorU, windowU } from '../../src/thermal/core/windows';
import { DOOR_CLASSES } from '../../src/thermal/core/study';
import { GLAZING_CLASSES } from '../../src/thermal/core/levers';

describe('fenêtres et portes (EN ISO 10077-1)', () => {
  it('fenêtre 1 230 × 1 480, cadre 115 : aires, périmètre, Uw à la main', () => {
    const r = windowU({ w: 1230, h: 1480, frame: 115, Ug: 1.1, Uf: 1.3, psiG: 0.06 });
    expect(r.missing).toEqual([]);
    expect(r.A).toBeCloseTo(1.8204, 6);
    expect(r.Ag).toBeCloseTo(1.25, 6);
    expect(r.Af).toBeCloseTo(0.5704, 6);
    expect(r.lg).toBeCloseTo(4.5, 6);
    expect(r.frameShare).toBeCloseTo(0.5704 / 1.8204, 6);
    // (1,25 × 1,1 + 0,5704 × 1,3 + 4,5 × 0,06) / 1,8204
    expect(r.U).toBeCloseTo(2.38652 / 1.8204, 6);
    expect(r.record?.withValues).toContain('Uw =');
  });
  it('meneau : deux carreaux, plus de cadre et de périmètre', () => {
    const r = windowU({ w: 1230, h: 1480, frame: 115, mullions: 1, Ug: 1.1, Uf: 1.3, psiG: 0.06 });
    expect(r.Ag).toBeCloseTo(0.885 * 1.25, 6);
    expect(r.lg).toBeCloseTo(2 * (0.885 + 2 * 1.25), 6);
    const plain = windowU({ w: 1230, h: 1480, frame: 115, Ug: 1.1, Uf: 1.3, psiG: 0.06 });
    expect(r.frameShare).toBeGreaterThan(plain.frameShare);
    expect(r.U as number).toBeGreaterThan(plain.U as number);
  });
  it('donnée manquante : pas de Uw, liste de ce qui manque', () => {
    const r = windowU({ w: 1000, h: 1000, frame: 100, Uf: 1.3, psiG: 0.06 });
    expect(r.U).toBeUndefined();
    expect(r.missing.join(' ')).toMatch(/Ug/);
    expect(windowU({ w: 1000, h: 1000, frame: 100, Ug: 1, Uf: 1 }).missing.join(' ')).toMatch(/ψg/);
  });
  it('porte pleine 1 000 × 2 100, cadre 80 : Ud à la main, ψ du panneau compté 0 et signalé', () => {
    const r = doorU({ w: 1000, h: 2100, frame: 80, Up: 1.0, Uf: 1.6 });
    expect(r.Ap).toBeCloseTo(0.84 * 1.94, 6);
    expect(r.Af).toBeCloseTo(2.1 - 0.84 * 1.94, 6);
    expect(r.U).toBeCloseTo((0.84 * 1.94 * 1.0 + (2.1 - 0.84 * 1.94) * 1.6) / 2.1, 6);
    expect(r.warnings.join(' ')).toMatch(/panneau/);
    expect(doorU({ w: 1000, h: 2100, frame: 80, Uf: 1.6 }).missing.join(' ')).toMatch(/Up/);
  });
  it('porte avec partie vitrée', () => {
    const r = doorU({ w: 1000, h: 2100, frame: 80, Up: 1.0, Uf: 1.6, glazed: { w: 400, h: 1200, Ug: 1.1, psiG: 0.06 } });
    expect(r.Ag).toBeCloseTo(0.48, 6);
    expect(r.lg).toBeCloseTo(3.2, 6);
    expect(r.U as number).toBeGreaterThan(1);
    expect(doorU({ w: 1000, h: 2100, frame: 80, Up: 1, Uf: 1.6, glazed: { w: 400, h: 1200 } }).missing.length).toBe(2);
  });
  it('classes proposées = celles de l’étude (pas de copie)', () => {
    expect(OPENING_CLASSES.door).toBe(DOOR_CLASSES);
    expect(OPENING_CLASSES.window).toBe(GLAZING_CLASSES);
  });
});
