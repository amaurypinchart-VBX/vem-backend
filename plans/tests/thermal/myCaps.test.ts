// Retours du 01.12.2026 : « incomplet » à cause du 3D des angles avec un mur dessiné, « je veux qu'on trouve une solution »
// aux rives qui restent humides, capots définis dans l'étude (produit, épaisseur, ajouter / enlever), formes dessinées
// posées partout, couches de mur posées par l'extérieur tout autour, usage « couloir ».
import { describe, expect, it } from 'vitest';
import type { SceneIndex } from '../../src/core/types';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import type { DetailCache } from '../../src/thermal/core/study';
import { bridgeDetail, defaultSettings, junctionSpec, runThermalStudy, studyBuild } from '../../src/thermal/core/study';
import { capKeyOf, capStrength, capText, capVariants, sameCap, setClassCap } from '../../src/thermal/core/caps';
import { rescueMould } from '../../src/thermal/core/levers';
import { BUILD_VIEWBOX } from '../../src/thermal/core/presets';
import type { Cap } from '../../src/thermal/core/presets';
import { computePoint3D, point3dSpec } from '../../src/thermal/core/detail3d';
import { seedLibrary } from '../../src/thermal/library/seed';
import { materialLookup } from '../../src/thermal/library/merge';
import { DEFAULT_RECIPE, outsideFrom, toLayered, wallFromRecipe } from '../../src/thermal/core/wallRecipe';
import { ZONE_USES, useOf } from '../../src/thermal/core/zones';
import { capTextIn } from '../../src/thermal/report/capPlan';

const lib = seedLibrary();
const lookup = materialLookup(lib);

function oneBox() {
  const frame = makeModuleFrame('VBX-01', { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [0, 0, 0] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]);
  const index = {
    modules: [{ id: 'VBX-01', nodeId: 'VBX-01', name: 'VBX-01', level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' }],
    nodes: [],
    levels: [],
  } as unknown as SceneIndex;
  return buildEnvelope(buildTopology({ index, frames: new Map<string, ModuleFrame>([['VBX-01', frame]]), catalogue: new Map(SEED_CATALOGUE.map((c) => [c.ref, c])) }));
}

const rock: Cap = { id: 'c1', t: 60, side: 'inside', overlap: 50, material: 'LAINE-ROCHE-035', name: 'Laine de roche', lambda: 0.035 };

describe('mes capots', () => {
  it('proposés pour chaque type, avec leur produit dans les textes, la clé et la force', () => {
    const s = { ...defaultSettings(), customCaps: [rock] };
    expect(capVariants('box-junction', s).some((c) => c.id === 'c1')).toBe(true);
    expect(capVariants('roof-edge', s).some((c) => c.id === 'c1')).toBe(true);
    expect(capText('box-junction', rock)).toMatch(/Laine de roche 60 mm/);
    expect(capTextIn('en', 'box-junction', rock)).toMatch(/Laine de roche cap 60 mm/);
    expect(capKeyOf(rock)).not.toBe(capKeyOf({ ...rock, material: undefined, lambda: 0.022, name: undefined }));
    expect(sameCap(rock, { ...rock, material: 'PIR-022' })).toBe(false);
    // 60 mm de laine de roche ≈ 38 mm de PIR
    expect(capStrength(rock)).toBeLessThan(capStrength({ t: 60, side: 'inside', overlap: 50, lambda: 0.022 }));
  });

  it('posé sur un type : le détail est dessiné dans son matériau, ψ recalculé', () => {
    const s = setClassCap({ ...defaultSettings(), customCaps: [rock] }, 'box-junction', rock);
    const { spec, d } = bridgeDetail(s, lib, 'box-junction', rock);
    expect(spec.regions.some((r) => r.material === 'LAINE-ROCHE-035')).toBe(true);
    expect(d.missing).toEqual([]);
    const none = bridgeDetail(s, lib, 'box-junction', null).d;
    expect(d.psiE as number).toBeLessThan(none.psiE as number);
  });
});

describe('formes dessinées', () => {
  it('ajoutées à tous les endroits d’un type : nouvelle clé, ψ change', () => {
    const s0 = defaultSettings();
    const base = junctionSpec('box-junction', BUILD_VIEWBOX, null, s0);
    // une plaque de PIR 40 mm contre la face intérieure des poteaux, dessinée à la main
    const shapes = { 'box-junction': [{ id: 'x', name: 'Plaque PIR', rect: { x: -150, y: -150, w: 300, h: 40 }, material: 'PIR-022' }] };
    const s = { ...s0, shapes };
    const withShape = junctionSpec('box-junction', BUILD_VIEWBOX, null, s);
    expect(withShape.key).not.toBe(base.key);
    expect(withShape.regions.length).toBe(base.regions.length + 1);
    const env = oneBox();
    const cache: DetailCache = new Map();
    const r0 = runThermalStudy(env, s0, lib, { cache, fast: true });
    const r1 = runThermalStudy(env, { ...s0, shapes: { 'roof-edge': [{ id: 'y', name: 'Bande PIR', rect: { x: 60, y: -40, w: 400, h: 40 }, material: 'PIR-022' }] } }, lib, { cache, fast: true });
    const psi = (r: typeof r0) => r.bridges.find((b) => b.cls === 'roof-edge')?.psi as number;
    expect(psi(r1)).not.toBeCloseTo(psi(r0), 6);
  }, 120000);
});

describe('endroits humides : trouver une solution', () => {
  it('sans capot permis, les autres solutions sont essayées et appliquées', () => {
    const env = oneBox();
    const cache: DetailCache = new Map();
    // capots verrouillés : seules les autres solutions peuvent régler les rives humides
    const s = { ...defaultSettings(), locks: { bridges: true } };
    const before = runThermalStudy(env, s, lib, { cache, points: false });
    const risky = before.locations.filter((l) => l.mould && !l.mould.ok).length;
    expect(risky).toBeGreaterThan(0);
    const r = rescueMould(env, s, lib, cache);
    // plafond isolé sous les gîtes + doublage des murs : les rives hautes passent sans capot
    expect(r.rescue.steps.length).toBeGreaterThan(0);
    expect(r.rescue.left.length).toBe(0);
    expect(r.rescue.steps.reduce((a, x) => a + x.fixed, 0)).toBe(risky);
    expect(r.settings.build.roof.below?.length ?? 0).toBeGreaterThan(0);
  }, 300000);
});

describe('mur dessiné', () => {
  it('3D angle sortant × rive haute avec un mur KVH : pas de fuite d’air (étude plus « incomplète »)', () => {
    const kvh = wallFromRecipe(DEFAULT_RECIPE);
    const sb = studyBuild({ ...defaultSettings(), customWalls: [kvh], wall: kvh.key }, lib, new Map());
    for (const zone of ['top', 'bottom'] as const) {
      const r = computePoint3D(point3dSpec(sb.build, 'corner-out', zone), lookup);
      expect(r.missing, zone).toEqual([]);
    }
  }, 120000);

  it('couches « par l’extérieur, tout autour » : la paroi dépasse de leur épaisseur, devant poteaux et rives', () => {
    const base = toLayered(DEFAULT_RECIPE);
    const L = base.layers!;
    const r = { ...base, layers: L.map((l, i) => (i >= L.length - 2 ? { ...l, outside: true } : l)) };
    expect(outsideFrom(r.layers)).toBe(L.length - 2);
    const c = wallFromRecipe(r);
    expect(c.layers.slice(-2).every((l) => l.outside)).toBe(true);
    const sb = studyBuild({ ...defaultSettings(), customWalls: [c], wall: c.key }, lib, new Map());
    const pose = sb.build.wall.draw?.pose;
    expect(pose).toMatchObject({ out: 50, overPosts: true, overRims: true, fromLayers: true });
    // le réglage de pose de l'étude ne l'écrase pas
    const sb2 = studyBuild({ ...defaultSettings(), customWalls: [c], wall: c.key, wallPose: { out: 10, overPosts: false, overRims: false } }, lib, new Map());
    expect(sb2.build.wall.draw?.pose?.out).toBe(50);
    // le bardage passe devant les poteaux dans la jonction de box : une couche dessinée dehors (y > 0) au droit des poteaux
    const { spec, d } = bridgeDetail({ ...defaultSettings(), customWalls: [c], wall: c.key }, lib, 'box-junction', null);
    expect(d.missing).toEqual([]);
    const front = (spec.display ?? []).filter((x) => 'rect' in x && x.rect);
    expect(front.length).toBeGreaterThan(0);
  }, 120000);
});

describe('usages', () => {
  it('couloir / circulation', () => {
    expect(ZONE_USES.some((u) => u.key === 'couloir')).toBe(true);
    expect(useOf('couloir').theta).toBe(20);
  });
});
