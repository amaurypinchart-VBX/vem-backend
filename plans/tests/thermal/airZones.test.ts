// Repères « intérieur / extérieur » des coupes : l'air de chaque côté (cellMat −1 / −2) est retrouvé dans la fenêtre
// montrée, un rectangle libre par zone (deux étages chauffés = deux zones intérieures), jamais sur un bardage dessiné.
import { describe, expect, it } from 'vitest';
import { airSpots, fitLabel } from '../../src/thermal/core/airZones';
import { computeDetail } from '../../src/thermal/core/detail';
import type { DetailResult, DetailSpec } from '../../src/thermal/core/detail';
import { BUILD_VIEWBOX, STACK_BAND, STACK_GAP, outerCorner, roofEdge, stackBand, stackEdge } from '../../src/thermal/core/presets';
import { materialLookup } from '../../src/thermal/library/merge';
import { seedLibrary } from '../../src/thermal/library/seed';
import { detailWindow } from '../../src/thermal/report/figures';

const lookup = materialLookup(seedLibrary());
const run = (spec: DetailSpec) => computeDetail(spec, lookup, {});
const cellAt = (res: DetailResult, x: number, y: number) => {
  const { xs, ys } = res.grid;
  const i = xs.findIndex((v, k) => k < xs.length - 1 && x >= v && x <= xs[k + 1]);
  const j = ys.findIndex((v, k) => k < ys.length - 1 && y >= v && y <= ys[k + 1]);
  return res.cellMat[j * (xs.length - 1) + i];
};

describe('air intérieur / extérieur des coupes', () => {
  it('rive haute : une zone dehors, une dedans, chaque rectangle est bien dans son air', () => {
    const spec = roofEdge(BUILD_VIEWBOX);
    const res = run(spec);
    const spots = airSpots(res, detailWindow(spec));
    expect(spots.map((s) => s.kind).sort()).toEqual(['in', 'out']);
    for (const s of spots) {
      const [x0, y0, x1, y1] = s.rect;
      expect(x1 - x0).toBeGreaterThan(50);
      expect(y1 - y0).toBeGreaterThan(50);
      expect(cellAt(res, (x0 + x1) / 2, (y0 + y1) / 2)).toBe(s.kind === 'in' ? -1 : -2);
    }
  });

  it('angle sortant (coupe en plan) : dehors et dedans trouvés', () => {
    const spec = outerCorner(BUILD_VIEWBOX);
    const spots = airSpots(run(spec), detailWindow(spec));
    expect(new Set(spots.map((s) => s.kind))).toEqual(new Set(['in', 'out']));
  });

  it('jonction entre niveaux : deux étages chauffés = deux « intérieur »', () => {
    const spec = stackEdge({ ...BUILD_VIEWBOX, stack: { gap: STACK_GAP, band: stackBand(STACK_BAND) } });
    const spots = airSpots(run(spec), detailWindow(spec));
    expect(spots.filter((s) => s.kind === 'in')).toHaveLength(2);
    expect(spots.filter((s) => s.kind === 'out').length).toBeGreaterThanOrEqual(1);
  });

  it('un élément dessiné par-dessus l’air (bardage) n’est pas utilisé pour écrire', () => {
    const spec = roofEdge(BUILD_VIEWBOX);
    const res = run(spec);
    const out = airSpots(res, detailWindow(spec)).find((s) => s.kind === 'out')!;
    const again = airSpots(res, detailWindow(spec), [out.rect]).find((s) => s.kind === 'out');
    if (again) {
      const [x0, y0, x1, y1] = again.rect;
      const [a0, b0, a1, b1] = out.rect;
      const overlap = Math.max(0, Math.min(x1, a1) - Math.max(x0, a0)) * Math.max(0, Math.min(y1, b1) - Math.max(y0, b0));
      expect(overlap).toBeLessThan(0.05 * (x1 - x0) * (y1 - y0));
    }
  });

  it('taille et sens du texte : horizontal dans une bande large, tourné dans une bande haute, rien si trop petit', () => {
    expect(fitLabel(60, 10, 6, 3, 1.5)).toMatchObject({ rotate: false });
    expect(fitLabel(8, 60, 6, 3, 1.5)).toMatchObject({ rotate: true });
    expect(fitLabel(3, 3, 6, 3, 1.5)).toBeNull();
  });
});
