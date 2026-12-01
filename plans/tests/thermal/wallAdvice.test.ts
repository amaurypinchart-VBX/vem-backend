// Composer une paroi v2 (couches libres) et ses conseils calculés : épaisseur pour l'objectif, vide technique isolé,
// pare-vapeur (sd minimum), panneau extérieur fermé, règle de l'art du pare-pluie. Exemple d'A. Pinchart 01.12.2026 :
// ossature bois 140 + laine de roche, pare-vapeur, vide technique 40, MDF.
import { describe, expect, it } from 'vitest';
import type { WallRecipe } from '../../src/thermal/core/wallRecipe';
import { DEFAULT_RECIPE, checkLayers, recipeLayers, recipeName, toLayered, wallFromRecipe } from '../../src/thermal/core/wallRecipe';
import { recipeU, recipeVapour, wallAdvice } from '../../src/thermal/core/wallAdvice';
import { BUILD_VIEWBOX } from '../../src/thermal/core/presets';
import { seedLibrary } from '../../src/thermal/library/seed';
import { DEFAULT_CLIMATE, zoneConditions } from '../../src/thermal/core/zones';

const lib = seedLibrary();
const room = zoneConditions({ use: 'bureau', heated: true });
const ctx = { build: BUILD_VIEWBOX, lib, target: 0.2, room, climate: DEFAULT_CLIMATE };
const HIS: WallRecipe = {
  ...DEFAULT_RECIPE,
  system: 'timber',
  stud: { width: 60, depth: 140 },
  spacing: 625,
  layers: [
    { kind: 'board', material: 'MDF-600', t: 12 },
    { kind: 'air', t: 40 },
    { kind: 'vapour', material: 'PARE-VAPEUR', t: 0.2, sd: 20 },
    { kind: 'insulation', material: 'LAINE-ROCHE-035', t: 140, framed: true },
    { kind: 'board', material: 'FIBRE-BOIS-040', t: 35 },
  ],
};

describe('couches libres', () => {
  it('la recette simple se traduit en couches, sans changer la paroi', () => {
    const a = wallFromRecipe(DEFAULT_RECIPE);
    const b = wallFromRecipe(toLayered(DEFAULT_RECIPE));
    expect(b.layers.map((l) => [l.ref.material, l.thickness, l.role, l.air])).toEqual(a.layers.map((l) => [l.ref.material, l.thickness, l.role, l.air]));
    expect(b.framing).toMatchObject({ width: 60, depth: 140, layer: a.framing?.layer });
  });
  it('son exemple : ossature bois 140 + laine de roche, pare-vapeur (sd saisi), vide technique 40, MDF', () => {
    const c = wallFromRecipe(HIS, (k) => lib.materials.get(k)?.name.fr ?? k);
    expect(c.framing).toMatchObject({ depth: 140, layer: 3 });
    expect(c.layers[1]).toMatchObject({ role: 'air', air: 'unventilated', thickness: 40 });
    expect(c.layers[2]).toMatchObject({ sd: 20 });
    expect(c.name).toMatch(/vide technique 40/);
    // l'épaisseur de l'isolant entre montants pilote la profondeur des montants
    const thick = wallFromRecipe({ ...HIS, layers: HIS.layers!.map((l) => (l.framed ? { ...l, t: 200 } : l)) });
    expect(thick.framing?.depth).toBe(200);
    expect(recipeU({ ...HIS, layers: HIS.layers!.map((l) => (l.framed ? { ...l, t: 200 } : l)) }, ctx) as number).toBeLessThan(recipeU(HIS, ctx) as number);
    expect(checkLayers(HIS)).toEqual([]);
    expect(recipeName(HIS, (k) => k, 'en')).toMatch(/service cavity 40/);
  });
  it('contrôles : lame ventilée suivie d’autre chose que le bardage, matériau manquant', () => {
    expect(checkLayers({ ...HIS, layers: [{ kind: 'vented', t: 30 }, { kind: 'insulation', material: 'LAINE-ROCHE-035', t: 100, framed: true }] }).length).toBeGreaterThan(0);
    expect(checkLayers({ ...HIS, layers: [{ kind: 'insulation', t: 100, framed: true }] })).toContain('couche 1 : matériau');
  });
  it('le sd saisi sur la couche sert au Glaser', () => {
    const v = recipeVapour(HIS, ctx);
    expect(v.result.missing).toEqual([]);
  });
});

describe('conseils calculés', () => {
  it('objectif de l’enveloppe : épaisseur qui suffit, proposée avec la composition', () => {
    // bilan fictif : murs U 0,30 sur 100 m², reste 60 W/K, 400 m² ⇒ il faut U ≈ 0,20 pour les murs
    const a = wallAdvice(HIS, { ...ctx, H: 90, Umean: 90 / 400, Hwall: 30, Uwall: 0.3 }, (k) => lib.materials.get(k)?.name.fr ?? k);
    const t = a.find((x) => x.id === 'thicker' || x.id === 'target-ok');
    expect(t).toBeDefined();
    if (t?.id === 'thicker') {
      expect(t.recipe).toBeDefined();
      const U = recipeU(t.recipe!, ctx) as number;
      expect(U).toBeLessThanOrEqual(0.2 + 1e-9);
    }
    expect(a.find((x) => x.id === 'effect')?.title).toMatch(/U moyen/);
  }, 120000);
  it('vide technique : l’isoler est proposé et calculé', () => {
    const a = wallAdvice(HIS, ctx);
    const v = a.find((x) => x.id === 'fill-void');
    expect(v?.recipe?.layers?.[1]).toMatchObject({ kind: 'insulation', t: 40 });
  }, 120000);
  it('sans pare-vapeur, OSB dehors : condensation ⇒ pare-vapeur sd mini et panneau ouvert proposés (et vérifiés)', () => {
    const bad: WallRecipe = { ...HIS, layers: [{ kind: 'board', material: 'PLATRE-900', t: 12.5 }, { kind: 'insulation', material: 'LAINE-ROCHE-035', t: 140, framed: true }, { kind: 'board', material: 'OSB-650', t: 15 }] };
    const a = wallAdvice(bad, ctx);
    expect(a.some((x) => x.id === 'condensation')).toBe(true);
    const add = a.find((x) => x.id === 'add-vapour');
    expect(add?.recipe).toBeDefined();
    expect(['ok']).toContain((() => {
      const v = recipeVapour(add!.recipe!, ctx);
      return v.result.planes.length ? 'bad' : 'ok';
    })());
  }, 120000);
  it('pare-vapeur sans sd : sd minimum calculé ; pare-pluie conseillé devant la laine sous un bardage ventilé (règle de l’art)', () => {
    const r: WallRecipe = { ...HIS, layers: [{ kind: 'board', material: 'OSB-650', t: 15 }, { kind: 'vapour', material: 'PARE-VAPEUR', t: 0.2 }, { kind: 'insulation', material: 'LAINE-ROCHE-035', t: 140, framed: true }, { kind: 'vented', t: 30 }, { kind: 'cladding', material: 'BOIS-RESINEUX-500', t: 20 }] };
    const a = wallAdvice(r, ctx);
    expect(a.find((x) => x.id === 'vapour-sd')?.title).toMatch(/sd/);
    const b = a.find((x) => x.id === 'breather');
    expect(b?.computed).toBe(false);
    expect(recipeLayers(r)).toHaveLength(5);
  }, 120000);
});
