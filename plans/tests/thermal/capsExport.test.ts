// T9 : capots de l'étude → fichier pour l'extension SketchUp (blocs à la place réelle des capots, repère SketchUp).
import { describe, expect, it } from 'vitest';
import type { SceneIndex } from '../../src/core/types';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import type { DetailCache } from '../../src/thermal/core/study';
import { defaultSettings, runThermalStudy, studyBuild } from '../../src/thermal/core/study';
import { pirCap, setClassCap } from '../../src/thermal/core/caps';
import type { CapBox } from '../../src/thermal/core/capsExport';
import { capsForSketchup } from '../../src/thermal/core/capsExport';
import { seedLibrary } from '../../src/thermal/library/seed';

const lib = seedLibrary();
const cache: DetailCache = new Map();

/** Deux box côte à côte (grand côté contre grand côté) + une en L : angles sortants, rentrant, jonctions, rives. */
function setup() {
  const mk = (id: string, x: number, z: number, turned = false) =>
    [id, makeModuleFrame(id, turned ? { xAxis: [0, 0, 1] as Vec3, yAxis: [1, 0, 0] as Vec3, up: [0, 1, 0] as Vec3, origin: [x, 0, z] as Vec3 } : { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [x, 0, z] as Vec3 }, [0, 0, 0], [5900, 2500, 3080])] as const;
  const frames = new Map<string, ModuleFrame>([mk('VBX-01', 0, 0), mk('VBX-02', 0, 2500), mk('VBX-03', 5900, 0, true)]);
  const index = {
    modules: [...frames.keys()].map((id) => ({ id, nodeId: id, name: id, level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' })),
    nodes: [],
    levels: [],
  } as unknown as SceneIndex;
  const topo = buildTopology({ index, frames, catalogue: new Map(SEED_CATALOGUE.map((c) => [c.ref, c])) });
  return { topo, env: buildEnvelope(topo, { elementHeight: () => undefined }) };
}

const corners = (b: CapBox) => Array.from({ length: 8 }, (_, i) => [0, 1, 2].map((k) => b.origin[k] + (i & 1 ? b.u[k] : 0) + (i & 2 ? b.v[k] : 0) + (i & 4 ? b.w[k] : 0)));
/** point SketchUp (x, y) → plan VEM (X, Z) */
const plan = (p: number[]): [number, number] => [p[0], -p[1]];
const insideAny = (p: [number, number], outlines: Array<Array<[number, number]>>, tol: number) =>
  outlines.some((o) => {
    const xs = o.map((q) => q[0]);
    const zs = o.map((q) => q[1]);
    return p[0] > Math.min(...xs) + tol && p[0] < Math.max(...xs) - tol && p[1] > Math.min(...zs) + tol && p[1] < Math.max(...zs) - tol;
  });

describe('capots pour SketchUp', () => {
  const { topo, env } = setup();
  it('chaque endroit capoté devient des blocs à sa place (dehors = hors des box, dedans = dans les box)', () => {
    let s = defaultSettings();
    s = setClassCap(s, 'corner-out', pirCap(40, 'outside'));
    s = setClassCap(s, 'corner-in', pirCap(40, 'inside'));
    s = setClassCap(s, 'box-junction', pirCap(40, 'inside'));
    s = setClassCap(s, 'roof-edge', pirCap(0, 'inside'));
    s = setClassCap(s, 'floor-junction', pirCap(40, 'outside'));
    s = setClassCap(s, 'roof-junction', pirCap(0, 'inside'));
    const r = runThermalStudy(env, s, lib, { cache, fast: true });
    const file = capsForSketchup(topo, r.locations, studyBuild(s, lib).build, { model: 'test.zip', date: '2026-11-30' });
    expect(file.format).toBe('vem-capots-thermiques');
    expect(file.skipped).toEqual([]);
    const capped = r.locations.filter((l) => l.cap);
    expect(file.caps.length).toBe(capped.length);
    expect(new Set(file.caps.map((c) => c.code))).toEqual(new Set(file.codes.map((c) => c.code)));
    const outlines = topo.modules.map((m) => m.outline as Array<[number, number]>);
    const clsOf = new Map(r.locations.map((l) => [l.id, l.cls]));
    const ytop = Math.max(...topo.modules.map((m) => m.y[1]));
    for (const c of file.caps) {
      const cls = clsOf.get(c.location)!;
      const pts = c.boxes.flatMap(corners);
      if (cls === 'corner-out') {
        // capot extérieur : aucun point à l'intérieur d'une box (tolérance 1 mm)
        expect(pts.some((p) => insideAny(plan(p), outlines, 1)), c.label).toBe(false);
        expect(Math.max(...pts.map((p) => p[2])) - Math.min(...pts.map((p) => p[2]))).toBeCloseTo(3080, 0);
      }
      if (cls === 'corner-in' || cls === 'box-junction' || cls === 'roof-edge') {
        // capot / remplissage intérieur : le centre de chaque bloc est dans une box
        for (const b of c.boxes) {
          const cs = corners(b);
          const mid: [number, number] = [cs.reduce((a, p) => a + p[0], 0) / 8, -cs.reduce((a, p) => a + p[1], 0) / 8];
          // jonction de box : le capot est à cheval sur les deux box (centre sur leur limite commune)
          expect(insideAny(mid, outlines, cls === 'box-junction' ? -1 : 1), c.label).toBe(true);
        }
      }
      if (cls === 'roof-edge') {
        // canal de la rive haute : sous la toiture (panneau + EPDM), dans la hauteur de la rive
        for (const p of pts) expect(p[2]).toBeLessThanOrEqual(ytop - 45 - 5 + 0.5);
        for (const p of pts) expect(p[2]).toBeGreaterThanOrEqual(ytop - 50 - 160 - 0.5);
      }
      if (cls === 'floor-junction') {
        // capot sous les rives : sous le plancher
        expect(Math.max(...pts.map((p) => p[2]))).toBeLessThanOrEqual(Math.min(...topo.modules.map((m) => m.y[0])) + 0.5);
      }
    }
    // les classes attendues sont toutes là
    const classes = new Set(file.caps.map((c) => clsOf.get(c.location)));
    for (const k of ['corner-out', 'corner-in', 'box-junction', 'roof-edge', 'roof-junction', 'floor-junction']) expect(classes.has(k as never), k).toBe(true);
  });

  it('sans capot : fichier sans blocs', () => {
    const r = runThermalStudy(env, defaultSettings(), lib, { cache, fast: true });
    const file = capsForSketchup(topo, r.locations, studyBuild(defaultSettings(), lib).build, { date: '2026-11-30' });
    expect(file.caps).toEqual([]);
    expect(file.codes).toEqual([]);
  });
});
