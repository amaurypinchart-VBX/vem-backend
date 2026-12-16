// Lot 2 — plan de fond calibré : échelle sur une cote connue, contour tracé en mm (valeurs « essai »).
import { describe, expect, it } from 'vitest';
import { calibrate, measure, outlineFromClicks, snapOrtho } from '../../src/thermal/core/planCalibration';

describe('calage de l’échelle et tracé', () => {
  it('cote de 10 m dessinée sur 500 unités ⇒ 20 mm par unité ; rectangle 1 000 × 600 unités ⇒ 20 × 12 m', () => {
    const cal = calibrate([100, 100], [600, 100], 10000);
    expect(cal.mmPerUnit).toBe(20);
    const o = outlineFromClicks(
      [
        [100, 900],
        [1100, 900],
        [1100, 300],
        [100, 300],
      ],
      cal,
    );
    expect(o).toEqual([
      [0, 0],
      [20000, 0],
      [20000, 12000],
      [0, 12000],
    ]);
    expect(measure([0, 0], [300, 400], cal)).toBe(10000);
  });
  it('refuse une cote sans longueur ou à points confondus', () => {
    expect(() => calibrate([0, 0], [0, 0], 1000)).toThrow(/confondus/);
    expect(() => calibrate([0, 0], [10, 0], 0)).toThrow(/longueur réelle/);
  });
  it('redresse les côtés presque droits (± 3°), garde les côtés en biais', () => {
    expect(
      snapOrtho([
        [0, 0],
        [10000, 200],
        [10100, 6000],
        [5000, 9000],
      ]),
    ).toEqual([
      [0, 0],
      [10000, 0],
      [10000, 6000],
      [5000, 9000],
    ]);
  });
});
