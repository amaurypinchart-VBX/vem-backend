// Bâtiment quelconque (T15) : surfaces et longueurs de jonctions tirées des contours des niveaux.
import { describe, expect, it } from 'vitest';
import type { GenericBuilding, P2 } from '../../src/thermal/core/genericBuilding';
import { edgesOf, genericEnvelope, rectOutline } from '../../src/thermal/core/genericBuilding';

const close = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol;
function building(levels: Array<{ outline: P2[]; height?: number }>, o: Partial<GenericBuilding> = {}): GenericBuilding {
  return {
    version: 1,
    levels: levels.map((l, i) => ({ id: `N${i}`, name: `Niveau ${i}`, outline: l.outline, height: l.height ?? 3000 })),
    floor: { kind: 'ground', construction: 'SYS-PLANCHER-TP-XPS100' },
    roof: { construction: 'SYS-TOIT-BETON-PIR160' },
    walls: { construction: 'SYS-MUR-OSSATURE-BOIS-160' },
    openings: [],
    ...o,
  };
}
const len = (env: ReturnType<typeof genericEnvelope>, kind: string) => env.junctions.filter((j) => j.kind === kind).reduce((s, j) => s + j.length, 0);

describe('bâtiment saisi : enveloppe', () => {
  it('rectangle 10 × 6 m sur 2 niveaux de 3 m', () => {
    const env = genericEnvelope(building([{ outline: rectOutline(10000, 6000) }, { outline: rectOutline(10000, 6000) }]));
    expect(close(env.totals.wall, 32 * 3 * 2)).toBe(true);
    expect(close(env.totals.roof, 60)).toBe(true);
    expect(close(env.totals.floor, 60)).toBe(true);
    expect(env.junctions.filter((j) => j.kind === 'corner-out')).toHaveLength(8);
    expect(close(len(env, 'corner-out'), 4 * 6)).toBe(true);
    expect(close(len(env, 'wall-roof'), 32)).toBe(true);
    expect(close(len(env, 'wall-floor-ground'), 32)).toBe(true);
    expect(close(len(env, 'wall-intermediate'), 32)).toBe(true);
    expect(len(env, 'corner-in')).toBe(0);
    expect(env.ground).toEqual({ area: 60, perimeter: 32 });
    expect(close(env.volume, 360)).toBe(true);
    expect(env.warnings).toEqual([]);
  });
  it('plan en L : 5 angles sortants, 1 rentrant', () => {
    const L: P2[] = [[0, 0], [10000, 0], [10000, 4000], [4000, 4000], [4000, 8000], [0, 8000]];
    const env = genericEnvelope(building([{ outline: L }]));
    expect(env.junctions.filter((j) => j.kind === 'corner-out')).toHaveLength(5);
    expect(env.junctions.filter((j) => j.kind === 'corner-in')).toHaveLength(1);
    expect(close(env.totals.roof, 10 * 4 + 4 * 4)).toBe(true);
  });
  it('baies retirées du mur de leur côté, appuis / linteaux / tableaux, orientation', () => {
    const b = building([{ outline: rectOutline(10000, 6000) }], {
      openings: [
        { id: 'F1', edge: 'L0:0', kind: 'window', w: 1200, h: 1500, count: 2 },
        { id: 'P1', edge: 'L0:1', kind: 'door', w: 1000, h: 2100, count: 1 },
      ],
    });
    const env = genericEnvelope(b);
    const south = env.surfaces.find((s) => s.id === 'L0:0:wall');
    expect(south?.orientation).toBe(180);
    expect(close(south?.area ?? 0, 30 - 3.6)).toBe(true);
    expect(close(env.surfaces.find((s) => s.id === 'L0:1:wall')?.area ?? 0, 18 - 2.1)).toBe(true);
    expect(env.surfaces.find((s) => s.id === 'L0:1:wall')?.orientation).toBe(90);
    expect(close(env.totals.window, 3.6)).toBe(true);
    expect(close(env.totals.door, 2.1)).toBe(true);
    expect(close(len(env, 'window-head'), 2.4 + 1)).toBe(true);
    expect(close(len(env, 'window-jamb'), 6 + 4.2)).toBe(true);
    expect(close(len(env, 'window-sill'), 2.4 + 1)).toBe(true);
    expect(env.warnings.join(' ')).toMatch(/seuil/);
  });
  it('niveau du haut en retrait : toiture découverte, mur posé sur la toiture du bas', () => {
    const env = genericEnvelope(building([{ outline: rectOutline(10000, 6000) }, { outline: rectOutline(6000, 6000) }]));
    expect(close(env.totals.roof, 36 + 24)).toBe(true);
    expect(close(len(env, 'wall-roof'), 24 + 14)).toBe(true); // haut : tout son périmètre ; bas : 4 + 6 + 4
    expect(close(len(env, 'wall-intermediate'), 18 + 6)).toBe(true);
    expect(env.junctions.find((j) => j.id.endsWith(':setback'))?.length).toBeCloseTo(6, 6);
    expect(env.warnings.join(' ')).toMatch(/retrait/);
  });
  it('niveau du haut en porte-à-faux : plancher sur l’air extérieur', () => {
    const env = genericEnvelope(building([{ outline: rectOutline(6000, 6000) }, { outline: rectOutline(8000, 6000) }]));
    const over = env.surfaces.find((s) => s.id === 'L1:overhang');
    expect(close(over?.area ?? 0, 12)).toBe(true);
    expect(over?.below).toBe('outside');
    expect(close(len(env, 'wall-floor-outside'), 2 + 6 + 2)).toBe(true);
  });
  it('contour saisi dans le sens horaire : remis dans le bon sens, côtés gardent leur numéro', () => {
    const cw: P2[] = [[0, 0], [0, 6000], [10000, 6000], [10000, 0]];
    const b = building([{ outline: cw }]);
    const es = edgesOf(b, 0);
    const byId = Object.fromEntries(es.map((e) => [e.id, e]));
    expect(byId['L0:0'].orientation).toBe(270); // (0,0) → (0,6000) : façade ouest
    expect(close(byId['L0:0'].length, 6)).toBe(true);
    expect(byId['L0:1'].orientation).toBe(0); // nord
    expect(byId['L0:3'].orientation).toBe(180); // sud
    const env = genericEnvelope(b);
    expect(env.junctions.filter((j) => j.kind === 'corner-out')).toHaveLength(4);
    expect(close(env.totals.roof, 60)).toBe(true);
  });
  it('poteaux : aux angles une fois par angle, ou n par côté', () => {
    const env = genericEnvelope(
      building([{ outline: rectOutline(10000, 6000) }, { outline: rectOutline(10000, 6000) }], {
        columns: [
          { edge: 'corners', count: 1, material: 'ACIER', b: 160, h: 160, shape: 'H' },
          { edge: 'L0:0', count: 3, material: 'ACIER', b: 160, h: 160 },
        ],
      }),
    );
    const corners = env.junctions.filter((j) => j.column === 0);
    expect(corners).toHaveLength(2);
    expect(close(corners.reduce((s, j) => s + j.length, 0), 2 * 4 * 3)).toBe(true);
    const side = env.junctions.find((j) => j.column === 1);
    expect(side?.count).toBe(3);
    expect(close(side?.length ?? 0, 9)).toBe(true);
  });
});
