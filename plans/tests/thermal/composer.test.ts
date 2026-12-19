// Lot 4 (17.12.2026) — composeur commun murs / toitures / planchers, panneau sandwich et son domaine, lame ventilée,
// cas de sol (EN ISO 13370), portée d'une variante, anciens projets. Valeurs « essai » = entrées synthétiques.
import { describe, expect, it } from 'vitest';
import type { SceneIndex } from '../../src/core/types';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import { defaultSettings, runThermalStudy } from '../../src/thermal/core/study';
import type { DetailCache } from '../../src/thermal/core/study';
import { seedLibrary } from '../../src/thermal/library/seed';
import type { ThermalLibrary } from '../../src/thermal/library/merge';
import { computeConstruction } from '../../src/thermal/core/layers';
import type { Construction, ThermalMaterial, ThermalProduct } from '../../src/thermal/core/types';
import { DEFAULT_RECIPE, recipeKey, toLayered, wallFromRecipe } from '../../src/thermal/core/wallRecipe';
import type { WallRecipe } from '../../src/thermal/core/wallRecipe';
import { applyWallScope } from '../../src/thermal/core/levers';
import { defaultGenericSettings, runGenericStudy } from '../../src/thermal/core/genericStudy';
import { genericContributions } from '../../src/thermal/core/contributions';
import { MIGRATION_GENERIC_GROUND, migrateGenericSettings } from '../../src/thermal/core/migrate';

const ESSAI: ThermalMaterial = { key: 'ESSAI-040', name: { fr: 'Isolant essai λ 0,040', de: 'Test', en: 'Test' }, family: 'insulation', lambda: 0.04, status: 'known', source: { kind: 'user', ref: 'essai (entrée synthétique de test)', date: '2026-12-17' } };
function libWith(extra: { materials?: ThermalMaterial[]; products?: ThermalProduct[] } = {}): ThermalLibrary {
  const lib = seedLibrary();
  return { ...lib, materials: new Map([...lib.materials, ...[ESSAI, ...(extra.materials ?? [])].map((m) => [m.key, m] as const)]), products: new Map([...lib.products, ...(extra.products ?? []).map((p) => [p.key, p] as const)]) };
}

const cat = new Map(SEED_CATALOGUE.map((x) => [x.ref, x]));
const mk = (id: string, x: number) => makeModuleFrame(id, { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [x, 0, 0] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]);
const mod = (id: string) => ({ id, nodeId: id, name: id, level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' });
const env2 = buildEnvelope(buildTopology({ index: { modules: [mod('VBX-01'), mod('VBX-02')], nodes: [], levels: [] } as unknown as SceneIndex, frames: new Map<string, ModuleFrame>([['VBX-01', mk('VBX-01', 0)], ['VBX-02', mk('VBX-02', 5900)]]), catalogue: cat }));

describe('composeur commun', () => {
  it('essai : toiture 100 mm λ 0,040, Rsi 0,10, Rse 0,04 ⇒ U = 1 / 2,64 ≈ 0,379', () => {
    const lib = libWith();
    const c: Construction = { key: 'T-ESSAI', name: 'toiture essai', element: 'roof', placement: 'drawn', layers: [{ ref: { material: 'ESSAI-040' }, thickness: 100, role: 'insulation' }] };
    const r = computeConstruction(c, lib);
    expect(r.rsi).toBe(0.1);
    expect(r.rse).toBe(0.04);
    expect(r.U).toBeCloseTo(1 / 2.64, 12);
    expect(Math.round((r.U as number) * 1000) / 1000).toBe(0.379);
    // même résultat par le composeur (couche par couche, élément toiture)
    const recipe: WallRecipe = { ...toLayered(DEFAULT_RECIPE), system: 'none', element: 'roof', layers: [{ kind: 'insulation', material: 'ESSAI-040', t: 100 }] };
    const rc = wallFromRecipe(recipe);
    expect(rc.element).toBe('roof');
    expect(rc.key).toMatch(/^TOIT-COMPOSE-/);
    expect(computeConstruction(rc, lib).U).toBeCloseTo(1 / 2.64, 12);
    // plancher : flux vers le bas, Rsi 0,17
    const fl = computeConstruction(wallFromRecipe({ ...recipe, element: 'floor' }), lib);
    expect(fl.rsi).toBe(0.17);
    expect(fl.U).toBeCloseTo(1 / (0.17 + 2.5 + 0.04), 12);
  });
  it('lame d’air fortement ventilée : elle et le bardage sont ignorés, Rse = Rsi', () => {
    const lib = libWith();
    const c = wallFromRecipe({ ...toLayered(DEFAULT_RECIPE), system: 'none', layers: [{ kind: 'insulation', material: 'ESSAI-040', t: 100 }, { kind: 'vented', t: 30 }, { kind: 'cladding', material: 'BOIS-RESINEUX-500', t: 20 }] });
    const r = computeConstruction(c, lib);
    expect(r.rse).toBe(r.rsi);
    expect(r.layers.filter((l) => l.excluded)).toHaveLength(2);
    expect(r.U).toBeCloseTo(1 / (0.13 + 2.5 + 0.13), 12);
  });
  it('panneau sandwich : U déclaré dans son domaine, hors domaine = à vérifier, épaisseur non déclarée jamais interpolée', () => {
    const p: ThermalProduct = {
      key: 'SANDWICH-ESSAI',
      brand: 'essai',
      name: 'Panneau essai',
      kind: 'sandwich',
      thicknesses: [80, 100, 120],
      declaredU: [
        { t: 80, U: 0.28 },
        { t: 120, U: 0.19 },
      ],
      declaredUDomain: { use: 'wall', text: 'essai : mur, fixations courantes' },
      layers: [
        { role: 'skin', thickness: 0.5, material: 'ACIER' },
        { role: 'core', thickness: 0, lambda: 0.022 },
        { role: 'skin', thickness: 0.5, material: 'ACIER' },
      ],
      status: 'known',
      source: { kind: 'user', ref: 'essai', date: '2026-12-17' },
    } as unknown as ThermalProduct;
    const lib = libWith({ products: [p] });
    const wall = (t: number, element: Construction['element'] = 'wall'): Construction => ({ key: 'P', name: 'P', element, placement: 'drawn', layers: [{ ref: { product: 'SANDWICH-ESSAI' }, thickness: t, role: 'insulation' }] });
    const w80 = computeConstruction(wall(80), lib);
    expect(w80.U).toBeCloseTo(0.28, 12);
    expect(w80.layers[0].status).toBe('known');
    // même panneau en toiture : hors du domaine de la déclaration ⇒ à vérifier, le U n'est pas modifié en silence
    const r80 = computeConstruction(wall(80, 'roof'), lib);
    expect(r80.layers[0].status).toBe('suggested');
    expect(r80.layers[0].note).toMatch(/hors du domaine de la déclaration/);
    // 100 mm : pas de U déclaré ⇒ couches (sans joints), pas d'interpolation entre 0,28 et 0,19
    const w100 = computeConstruction(wall(100), lib);
    expect(w100.layers[0].how).toBe('sandwich-layers');
    expect(w100.layers[0].status).toBe('suggested');
    expect(w100.layers[0].note).toMatch(/hors des U déclarés \(80, 120 mm\)/);
    expect(w100.U).not.toBeCloseTo((0.28 + 0.19) / 2, 3);
  });
  it('un changement de couche invalide U, ψ et températures de surface (même cache de détails)', () => {
    const lib = seedLibrary();
    const cache: DetailCache = new Map();
    const run = (t: number) => {
      const c = wallFromRecipe({ ...toLayered(DEFAULT_RECIPE), layers: toLayered(DEFAULT_RECIPE).layers!.map((l) => (l.framed ? { ...l, t } : l)) });
      return runThermalStudy(env2, { ...defaultSettings(), customWalls: [c], wall: c.key }, lib, { cache });
    };
    const a = run(140);
    const b = run(200);
    expect(a.inputKey).not.toBe(b.inputKey);
    expect(b.U.wall as number).toBeLessThan(a.U.wall as number);
    const psi = (r: typeof a, cls: string) => r.bridges.find((x) => x.cls === cls)?.psi;
    const changedPsi = ['box-junction', 'outer-corner', 'roof-edge'].filter((cls) => psi(a, cls) !== undefined && Math.abs((psi(a, cls) as number) - (psi(b, cls) as number)) > 1e-6);
    expect(changedPsi.length).toBeGreaterThan(0);
    const f = (r: typeof a) => r.locations.map((l) => l.fRsi);
    expect(f(a)).not.toEqual(f(b));
  }, 240000);
});

describe('cas de sol (EN ISO 13370)', () => {
  it('air extérieur → terre-plein : la méthode change et λ du sol est redemandé', () => {
    const lib = seedLibrary();
    const s = defaultGenericSettings();
    s.building.floor = { kind: 'outside', construction: s.building.floor.construction };
    const out = runGenericStudy(s, lib, { fast: true });
    expect(genericContributions(out).find((c) => c.kind === 'floor')?.methodKey).toBe('iso6946');
    expect(out.missing.some((m) => m.includes('λ du sol'))).toBe(false);
    // on change de cas : les données du cas précédent ne valent pas pour le sol (l'écran les efface)
    s.building.floor = { kind: 'ground', construction: s.building.floor.construction };
    const g = runGenericStudy(s, lib, { fast: true });
    expect(g.missing.some((m) => m.includes('λ du sol à saisir'))).toBe(true);
    expect(g.verdict).toBe('incomplete');
    expect(g.floorU).toBeUndefined();
    s.building.floor = { ...s.building.floor, lambdaGround: 1.5, lambdaGroundSource: 'essai' };
    const g2 = runGenericStudy(s, lib, { fast: true });
    expect(g2.missing.some((m) => m.includes('λ du sol'))).toBe(false);
    expect(genericContributions(g2).find((c) => c.kind === 'floor')?.methodKey).toBe('iso13370');
    expect(g2.floorU).not.toBeCloseTo(out.floorU as number, 3);
  });
  it('plancher sur local non chauffé : b demandé, jamais supposé', () => {
    const s = defaultGenericSettings();
    s.building.floor = { kind: 'unheated', construction: s.building.floor.construction };
    const r = runGenericStudy(s, seedLibrary(), { fast: true });
    expect(r.missing.some((m) => m.includes('facteur b à saisir'))).toBe(true);
  });
});

describe('portée d’une variante de paroi', () => {
  it('projet / box / côtés : seuls les côtés visés changent, ce qu’il y a derrière est gardé', () => {
    const s = { ...defaultSettings(), sides: { 'VBX-02:+x': { exposure: 'unheated' as const, b: 0.4 } } };
    const m = applyWallScope(s, 'MUR-X', { kind: 'modules', ids: ['VBX-02'] }, env2.facades);
    const v2 = env2.facades.filter((f) => f.moduleId === 'VBX-02').map((f) => f.id);
    expect(Object.keys(m.sides ?? {}).sort()).toEqual([...new Set([...v2, 'VBX-02:+x'])].sort());
    for (const id of v2) expect(m.sides?.[id]?.wall).toBe('MUR-X');
    expect(m.sides?.['VBX-02:+x']).toMatchObject({ exposure: 'unheated', b: 0.4, wall: 'MUR-X' });
    expect(m.wall).toBe(s.wall);
    const one = applyWallScope(s, 'MUR-X', { kind: 'sides', ids: [v2[0]] }, env2.facades);
    expect(Object.values(one.sides ?? {}).filter((x) => x.wall === 'MUR-X')).toHaveLength(1);
    const all = applyWallScope(m, 'MUR-Y', { kind: 'project' }, env2.facades);
    expect(all.wall).toBe('MUR-Y');
    expect(Object.values(all.sides ?? {}).some((x) => x.wall)).toBe(false);
    expect(all.sides?.['VBX-02:+x']).toEqual({ exposure: 'unheated', b: 0.4 });
  });
});

describe('anciens projets', () => {
  it('une étude Viewbox enregistrée avant garde sa composition et ses résultats', () => {
    const lib = seedLibrary();
    // valeurs relevées avec la version d'avant le lot 4 (16.12.2026)
    expect(recipeKey(DEFAULT_RECIPE)).toBe('MUR-COMPOSE-1X0FMWY');
    const c = wallFromRecipe(toLayered(DEFAULT_RECIPE));
    expect(c.key).toBe('MUR-COMPOSE-UO61S');
    expect(c.element).toBe('wall');
    const r = runThermalStudy(env2, defaultSettings(), lib, { fast: true });
    expect(r.U.wall).toBe(0.18);
    expect(r.U.roof).toBeCloseTo(0.336198300678089, 12);
    expect(r.U.floor).toBeCloseTo(0.4441278214274624, 12);
    expect(r.H).toBeCloseTo(71.65922542181843, 9);
    const r2 = runThermalStudy(env2, { ...defaultSettings(), customWalls: [c], wall: c.key }, lib, { fast: true });
    expect(r2.U.wall).toBeCloseTo(0.2757705763318632, 12);
    // 66.82429452938354 avant le 19.12.2026 : sans capot, le logement derrière les poteaux est maintenant vide (air),
    // plus rempli de laine (A. Pinchart : « oui il est vide ») — changement voulu des résultats, composition inchangée
    expect(r2.H).toBeCloseTo(68.1105235415605, 9);
  });
  it('bâtiment saisi enregistré sans λ du sol : la valeur de l’ancienne version est écrite avec sa source et une trace', () => {
    const old = defaultGenericSettings();
    delete old.building.floor.lambdaGround;
    delete old.building.floor.lambdaGroundSource;
    const { settings, applied } = migrateGenericSettings(old, '2026-12-17T08:00:00Z');
    expect(applied.map((x) => x.id)).toEqual([MIGRATION_GENERIC_GROUND]);
    expect(settings.building.floor.lambdaGround).toBe(2);
    expect(settings.building.floor.lambdaGroundSource).toMatch(/versions antérieures/);
    expect(applied[0].before).toEqual(old.building.floor);
    expect(old.building.floor.lambdaGround).toBeUndefined();
    // même résultat qu'avant le lot 4 (relevé le 16.12.2026)
    const r = runGenericStudy(settings, seedLibrary(), { fast: true });
    expect(r.H).toBeCloseTo(43.27181114500617, 9);
    // idempotente
    expect(migrateGenericSettings(settings).applied).toEqual([]);
  });
});
