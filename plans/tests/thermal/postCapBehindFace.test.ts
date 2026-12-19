// Retour d'A. Pinchart du 18.12.2026 : « quand on vient capoter les poteaux, sur le dessin on capote au-dessus du MDF ;
// l'idée est de capoter sur le poteau : entre deux murs avec les poteaux au milieu, il y a 40 mm avant la lame d'air,
// il faut utiliser cet espace pour combler ; si ce n'est pas assez, un capot qui fait une surépaisseur au MDF, mais
// toujours avant le MDF ». Mur de Berne : MDF 16, vide technique 40, pare-vapeur, laine de roche entre KVH 60 × 140,
// pare-pluie, lame d'air ventilée, bardage ; à fleur (pare-pluie au nu des poteaux 100 × 100).
// Sans capot, le logement derrière les poteaux est vide (A. Pinchart 19.12.2026 : « oui il est vide ») : de l'air.
// `POST_CAP_SVG=dir` écrit les coupes en matériaux (dessin du rapport) pour les regarder.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { seedLibrary } from '../../src/thermal/library/seed';
import { materialLookup } from '../../src/thermal/library/merge';
import type { DetailRegion, DetailSpec } from '../../src/thermal/core/detail';
import { computeDetail, prepareDetail, FAMILY_COLOR } from '../../src/thermal/core/detail';
import { BUILD_VIEWBOX, JUNCTION_PRESET, postCapFit, postCapRects, postSlot } from '../../src/thermal/core/presets';
import type { ViewboxBuild } from '../../src/thermal/core/presets';
import { defaultSettings, studyBuild, studyLibrary } from '../../src/thermal/core/study';
import type { ThermalStudySettings } from '../../src/thermal/core/study';
import type { RecipeLayer, WallRecipe } from '../../src/thermal/core/wallRecipe';
import { DEFAULT_BATTENS, DEFAULT_RECIPE, wallFromRecipe } from '../../src/thermal/core/wallRecipe';
import { pirCap } from '../../src/thermal/core/caps';
import { materialSectionSvg } from '../../src/thermal/report/figures';

const lib = seedLibrary();
const nameFr = (k: string) => lib.materials.get(k)?.name.fr ?? k;

const LAYERS: RecipeLayer[] = [
  { kind: 'board', material: 'MDF-HYDRO-BLANC', t: 16 },
  { kind: 'air', t: 40, battens: { ...DEFAULT_BATTENS, width: 40, spacing: 600 } },
  { kind: 'vapour', material: 'PARE-VAPEUR', t: 0.2, sd: 20 },
  { kind: 'insulation', material: 'LAINE-ROCHE-035', t: 140, framed: true },
  { kind: 'breather', material: 'PARE-PLUIE', t: 0.5, sd: 0.05 },
  { kind: 'vented', t: 30, battens: { ...DEFAULT_BATTENS, width: 40, spacing: 600 } },
  { kind: 'cladding', material: 'BOIS-RESINEUX-500', t: 20 },
];
const RECIPE: WallRecipe = { ...DEFAULT_RECIPE, stud: { width: 60, depth: 140 }, spacing: 625, layers: LAYERS };
const WALL = wallFromRecipe(RECIPE, nameFr);
const settings = { ...defaultSettings(), wall: WALL.key, customWalls: [WALL] } as ThermalStudySettings;
const { build } = studyBuild(settings, lib);
const wlib = studyLibrary(settings, lib);
const lookup = materialLookup(wlib);

type Box = [number, number, number, number];
const boxOf = (r: DetailRegion): Box => {
  const q = r.rect!;
  return [Math.min(q.x, q.x + q.w), Math.min(q.y, q.y + q.h), Math.max(q.x, q.x + q.w), Math.max(q.y, q.y + q.h)];
};
const capsOf = (spec: DetailSpec) => spec.regions.filter((r) => /^Capot isolant/.test(r.name ?? ''));
const round = (b: Box) => b.map((v) => Math.round(v * 10) / 10);

/** Matériau réellement calculé en un point (le dernier dessiné l'emporte, air intérieur / extérieur compris). */
function materialAt(spec: DetailSpec, x: number, y: number): string {
  const p = prepareDetail(spec, lookup);
  const i = p.xs.findIndex((v, k) => k < p.xs.length - 1 && x >= v && x < p.xs[k + 1]);
  const j = p.ys.findIndex((v, k) => k < p.ys.length - 1 && y >= v && y < p.ys[k + 1]);
  const m = p.cellMat[j * (p.xs.length - 1) + i];
  return m >= 0 ? p.materials[m].key : m === -1 ? 'AIR-INTERIEUR' : m === -2 ? 'AIR-EXTERIEUR' : 'CAVITE';
}

function dump(name: string, spec: DetailSpec) {
  const dir = process.env.POST_CAP_SVG;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const res = computeDetail(spec, lookup, { skipCondensation: true });
  const colorOf = (k: string) => {
    const m = wlib.materials.get(k);
    if (m) return m.color ?? FAMILY_COLOR[m.family];
    const pr = wlib.products.get(k);
    return pr?.color ?? FAMILY_COLOR[pr?.family ?? 'other'];
  };
  const svg = materialSectionSvg(spec, res, { x: 0, y: 0, w: 180, h: 130 }, { colorOf, label: (k) => (k === 'AIR' ? 'Lame d’air' : nameFr(k)), air: { inside: 'INTÉRIEUR', outside: 'EXTÉRIEUR' } });
  writeFileSync(join(dir, `${name}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 130" width="1440" height="1040"><rect width="180" height="130" fill="white"/>${svg}</svg>`);
}

describe('capot intérieur des poteaux posé derrière le MDF (paroi dessinée plus épaisse que les poteaux)', () => {
  const P = build.post.b;
  const xL = -(build.postJoint.t / 2 + P);

  it('le mur de Berne laisse 40 mm de logement derrière les poteaux (140 − 100), MDF à 196 mm de la face de la box', () => {
    const f = postCapFit(build, pirCap(40, 'inside'), 'box-junction')!;
    expect(f).toBeTruthy();
    expect(f.S).toBeCloseTo(140, 6);
    expect(f.D).toBeCloseTo(196, 6);
    expect(f.fill).toBe(40);
    expect(f.e).toBe(0);
    expect(f.face?.l?.material).toBe('MDF-HYDRO-BLANC');
  });

  it('jonction de 2 box, PIR 40 : le capot remplit le logement entre les montants, le MDF ne bouge pas', () => {
    const spec = JUNCTION_PRESET['box-junction'](build, pirCap(40, 'inside'));
    dump('jonction-pir40', spec);
    const caps = capsOf(spec);
    expect(caps.length).toBe(1);
    expect(round(boxOf(caps[0]))).toEqual(round([xL, -140, -xL, -100]));
    expect(spec.regions.some((r) => /surépaisseur/.test(r.name ?? ''))).toBe(false);
    // derrière les poteaux : PIR ; devant (vide technique, MDF) : inchangé ; la pièce commence au MDF
    expect(materialAt(spec, 0, -120)).toBe('PIR-022');
    expect(materialAt(spec, 0, -150)).toBe('AIR');
    expect(materialAt(spec, 0, -190)).toBe('MDF-HYDRO-BLANC');
    expect(materialAt(spec, 0, -200)).toBe('AIR-INTERIEUR');
    // les montants contre les poteaux restent du bois
    expect(materialAt(spec, xL - 20, -120)).not.toBe('PIR-022');
    expect(spec.note).toMatch(/derrière MDF/);
  });

  it('jonction de 2 box, PIR 60 : 40 mm dans le logement + 20 mm de surépaisseur, le MDF avance de 20 mm, jamais de PIR côté pièce', () => {
    const spec = JUNCTION_PRESET['box-junction'](build, pirCap(60, 'inside'));
    dump('jonction-pir60', spec);
    const caps = capsOf(spec).map(boxOf).map(round);
    expect(caps).toContainEqual(round([xL, -140, -xL, -100]));
    expect(caps).toContainEqual(round([xL - 50, -160, -xL + 50, -140]));
    // dans la surépaisseur : PIR, vide technique, MDF avancés de 20 mm, puis la pièce
    expect(materialAt(spec, 0, -150)).toBe('PIR-022');
    expect(materialAt(spec, 0, -170)).toBe('AIR');
    expect(materialAt(spec, 0, -198)).toBe('AIR');
    expect(materialAt(spec, 0, -210)).toBe('MDF-HYDRO-BLANC');
    expect(materialAt(spec, 0, -220)).toBe('AIR-INTERIEUR');
    // loin des poteaux, le mur est inchangé
    expect(materialAt(spec, xL - 400, -150)).toBe('AIR');
    expect(materialAt(spec, xL - 400, -190)).toBe('MDF-HYDRO-BLANC');
    expect(materialAt(spec, xL - 400, -200)).toBe('AIR-INTERIEUR');
    // retour du MDF au bout de la surépaisseur (ferme le vide technique)
    expect(materialAt(spec, xL - 50 - 8, -205)).toBe('MDF-HYDRO-BLANC');
    // aucun capot côté pièce du MDF
    for (const c of capsOf(spec)) expect(boxOf(c)[1]).toBeGreaterThanOrEqual(-160 - 1e-6);
    // le pare-vapeur passe devant le capot
    const vb = spec.display?.find((d) => d.style === 'vapour' && d.line);
    expect(vb?.line?.some(([, y]) => Math.abs(y + 160) < 1e-6)).toBe(true);
    expect(spec.note).toMatch(/20 mm de surépaisseur/);
  });

  it('ψ : PIR 40 dans le logement < sans capot ; PIR 60 < PIR 40 ; calcul complet (pas de fuite d’air)', () => {
    const r0 = computeDetail(JUNCTION_PRESET['box-junction'](build, undefined), lookup, { skipCondensation: true });
    const r40 = computeDetail(JUNCTION_PRESET['box-junction'](build, pirCap(40, 'inside')), lookup, { skipCondensation: true });
    const r60 = computeDetail(JUNCTION_PRESET['box-junction'](build, pirCap(60, 'inside')), lookup, { skipCondensation: true });
    for (const r of [r0, r40, r60]) {
      expect(r.missing).toEqual([]);
      expect(r.psiE).toBeTypeOf('number');
    }
    expect(r40.psiE!).toBeLessThan(r0.psiE!);
    expect(r60.psiE!).toBeLessThan(r40.psiE!);
  });

  it('angle sortant : les montants d’angle occupent le logement, tout le capot est en surépaisseur sous le MDF', () => {
    const spec = JUNCTION_PRESET['corner-out'](build, pirCap(40, 'inside'));
    dump('angle-sortant-pir40', spec);
    const f = postCapFit(build, pirCap(40, 'inside'), 'corner-out')!;
    expect(f.fill).toBe(0);
    expect(f.e).toBe(40);
    // cornière devant les montants des deux façades
    expect(materialAt(spec, 250, -160)).toBe('PIR-022');
    expect(materialAt(spec, 160, -250)).toBe('PIR-022');
    // MDF avancé de 40 mm près de l'angle, inchangé plus loin
    expect(materialAt(spec, 250, -228)).toBe('MDF-HYDRO-BLANC');
    expect(materialAt(spec, 900, -190)).toBe('MDF-HYDRO-BLANC');
    expect(materialAt(spec, 900, -220)).toBe('AIR-INTERIEUR');
    // jamais de capot dans la pièce : la cornière s'arrête au vide technique
    for (const c of capsOf(spec)) {
      const [x0, y0] = boxOf(c);
      expect(Math.min(x0, -y0)).toBeGreaterThanOrEqual(140 - 1e-6);
    }
    const r = computeDetail(spec, lookup, { skipCondensation: true });
    expect(r.missing).toEqual([]);
    const r0 = computeDetail(JUNCTION_PRESET['corner-out'](build, undefined), lookup, { skipCondensation: true });
    expect(r.psiE!).toBeLessThan(r0.psiE!);
  });

  it('angle rentrant : PIR 60 = 40 mm en L autour du poteau + 20 mm de surépaisseur sous le MDF', () => {
    const spec = JUNCTION_PRESET['corner-in'](build, pirCap(60, 'inside'));
    dump('angle-rentrant-pir60', spec);
    const caps = capsOf(spec).map(boxOf).map(round);
    expect(caps).toContainEqual(round([-140, -140, 0, -100]));
    expect(caps).toContainEqual(round([-140, -100, -100, 0]));
    expect(materialAt(spec, -50, -120)).toBe('PIR-022');
    expect(materialAt(spec, -120, -50)).toBe('PIR-022');
    expect(materialAt(spec, -50, -150)).toBe('PIR-022');
    expect(materialAt(spec, -50, -210)).toBe('MDF-HYDRO-BLANC');
    expect(materialAt(spec, -50, -220)).toBe('AIR-INTERIEUR');
    const r = computeDetail(spec, lookup, { skipCondensation: true });
    expect(r.missing).toEqual([]);
  });

  it('export SketchUp : les mêmes rectangles que les capots du détail 2D', () => {
    for (const cls of ['box-junction', 'corner-out', 'corner-in'] as const) {
      for (const t of [40, 60]) {
        const cap = pirCap(t, 'inside');
        const spec = JUNCTION_PRESET[cls](build, cap);
        expect(postCapRects(cls, build, cap)!.map((r) => round([Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])])), `${cls} ${t}`).toEqual(capsOf(spec).map(boxOf).map(round));
      }
    }
  });

  it('sans capot : le logement derrière les poteaux est vide (air fermé), plus de laine derrière les poteaux', () => {
    expect(postSlot(build, 'box-junction')).toEqual({ P: 100, S: 140 });
    expect(postSlot(build, 'corner-in')).toEqual({ P: 100, S: 140 });
    expect(postSlot(build, 'corner-out')).toBeNull();
    const spec = JUNCTION_PRESET['box-junction'](build, undefined);
    dump('jonction-sans-capot', spec);
    expect(materialAt(spec, 0, -120)).toBe('CAVITE');
    expect(materialAt(spec, xL + 10, -130)).toBe('CAVITE');
    // les montants contre les poteaux et la laine entre les montants ne changent pas
    expect(materialAt(spec, xL - 20, -120)).not.toBe('CAVITE');
    expect(materialAt(spec, xL - 300, -120)).toBe('LAINE-ROCHE-035');
    expect(materialAt(spec, 0, -150)).toBe('AIR');
    expect(spec.note).toMatch(/Logement de 40 mm derrière les poteaux vide/);
    // angle rentrant : L vide autour du poteau ; angle sortant : les montants d'angle, rien de vide
    const inner = JUNCTION_PRESET['corner-in'](build, undefined);
    dump('angle-rentrant-sans-capot', inner);
    expect(materialAt(inner, -50, -120)).toBe('CAVITE');
    expect(materialAt(inner, -120, -50)).toBe('CAVITE');
    expect(inner.note).toMatch(/vide \(air/);
    const outer = JUNCTION_PRESET['corner-out'](build, undefined);
    expect(materialAt(outer, 120, -120)).not.toBe('CAVITE');
    for (const sp of [spec, inner, outer]) expect(computeDetail(sp, lookup, { skipCondensation: true }).missing).toEqual([]);
  });

  it('capot plus mince que le logement (PIR 20) : 20 mm de PIR contre les poteaux, le reste vide', () => {
    const spec = JUNCTION_PRESET['box-junction'](build, pirCap(20, 'inside'));
    expect(materialAt(spec, 0, -110)).toBe('PIR-022');
    expect(materialAt(spec, 0, -130)).toBe('CAVITE');
    expect(spec.note).toMatch(/20 mm du logement derrière les poteaux restent vides/);
    const r0 = computeDetail(JUNCTION_PRESET['box-junction'](build, undefined), lookup, { skipCondensation: true });
    const r20 = computeDetail(spec, lookup, { skipCondensation: true });
    const r40 = computeDetail(JUNCTION_PRESET['box-junction'](build, pirCap(40, 'inside')), lookup, { skipCondensation: true });
    expect(r20.missing).toEqual([]);
    expect(r20.psiE!).toBeLessThan(r0.psiE!);
    expect(r40.psiE!).toBeLessThan(r20.psiE!);
  });

  it('capot plein (PIR 40 / 60) : le logement est entièrement rempli, rien de vide', () => {
    for (const cls of ['box-junction', 'corner-in'] as const)
      for (const t of [40, 60]) {
        const spec = JUNCTION_PRESET[cls](build, pirCap(t, 'inside'));
        expect(materialAt(spec, cls === 'box-junction' ? 0 : -50, -135), `${cls} ${t}`).toBe('PIR-022');
        expect(spec.note).not.toMatch(/restent vides/);
      }
  });

  it('panneau Viewbox (pas de paroi dessinée) : capot sur la face intérieure, comme avant', () => {
    const b: ViewboxBuild = BUILD_VIEWBOX;
    expect(postCapFit(b, pirCap(40, 'inside'), 'box-junction')).toBeNull();
    const spec = JUNCTION_PRESET['box-junction'](b, pirCap(40, 'inside'));
    expect(capsOf(spec).map((r) => r.name)).toEqual(['Capot isolant (retrait)', 'Capot isolant intérieur']);
    expect(postCapRects('box-junction', b, pirCap(40, 'inside'))).toBeNull();
    expect(postSlot(b, 'box-junction')).toBeNull();
    expect(JUNCTION_PRESET['box-junction'](b, undefined).regions.some((r) => /Logement/.test(r.name ?? ''))).toBe(false);
  });
});
