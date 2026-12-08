// T9 : la paroi choisie (ex. ossature KVH 60 × 140 + laine de roche + pare-vapeur + bardage ventilé) est dessinée
// dans tous les détails : montants à l'entraxe en plan, lisses en coupe verticale, membranes et bardage affichés ; le U
// équivalent 2D du mur sert aux flancs des coupes en plan et au bilan ; le panneau Viewbox reste dessiné comme avant.
import { describe, expect, it } from 'vitest';
import { seedLibrary } from '../../src/thermal/library/seed';
import { BUILD_VIEWBOX, JUNCTION_PRESET, POSE_CLADDING, POSE_FLUSH, effectivePose, placedBands, wallBands } from '../../src/thermal/core/presets';
import type { DetailSpec } from '../../src/thermal/core/detail';
import { computeDetail } from '../../src/thermal/core/detail';
import { materialLookup } from '../../src/thermal/library/merge';
import { computeConstruction } from '../../src/thermal/core/layers';
import { defaultSettings, runThermalStudy, studyBuild } from '../../src/thermal/core/study';
import type { DetailCache } from '../../src/thermal/core/study';
import { DEFAULT_RECIPE, recipeKey, wallFromRecipe } from '../../src/thermal/core/wallRecipe';
import { buildWithWall } from '../../src/thermal/core/wallDraw';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { makeModuleFrame } from '../../src/core/views';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import type { SceneIndex } from '../../src/core/types';
import { evaluateLevers } from '../../src/thermal/core/levers';
import { buildThermalReport } from '../../src/thermal/report/build';
import { thermalReportData } from '../../src/thermal/report/data';
import { FRENCH_MARKERS } from '../../src/thermal/report/i18n';

const lib = seedLibrary();
const lookup = materialLookup(lib);
const KVH = wallFromRecipe(DEFAULT_RECIPE, (k) => lib.materials.get(k)?.name.fr ?? k);

function env1() {
  const frame = makeModuleFrame('VBX-01', { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [0, 0, 0] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]);
  const frames = new Map<string, ModuleFrame>([['VBX-01', frame]]);
  const index = {
    modules: [{ id: 'VBX-01', nodeId: 'VBX-01', name: 'VBX-01', level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' }],
    nodes: [],
    levels: [],
  } as unknown as SceneIndex;
  const t = buildTopology({ index, frames, catalogue: new Map(SEED_CATALOGUE.map((c) => [c.ref, c])) });
  return buildEnvelope(t, { elementHeight: () => undefined });
}

// boîte (x0, y0, x1, y1) d'une région ou d'un élément affiché
const boxOf = (r: { rect?: { x: number; y: number; w: number; h: number }; poly?: Array<[number, number]>; line?: Array<[number, number]> }): [number, number, number, number] => {
  if (r.rect) return [r.rect.x, r.rect.y, r.rect.x + r.rect.w, r.rect.y + r.rect.h];
  const pts = r.poly ?? r.line ?? [];
  return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
};
/** régions de la paroi (pas les poteaux, rives, joints, capots) et éléments affichés */
const wallItems = (spec: DetailSpec) => [
  ...spec.regions.filter((r) => !/Poteau|Rive|UPN|Silicone|Capot|Toiture|Plancher|Joint|EPDM|Bakélite|Multiplex|PIR|Tôle|Panneau/i.test(r.name ?? '') || /Laine|Lame|Montant|Lisse|OSB|Doublage/.test(r.name ?? '')),
  ...(spec.display ?? []),
];

describe('pose de la paroi dessinée (à fleur de la box par défaut)', () => {
  const sOf = (wallPose?: { out: number; overPosts: boolean; overRims: boolean; cladding?: boolean }) => ({ ...defaultSettings(), wall: KVH.key, customWalls: [KVH], wallPose });
  const posts = (spec: DetailSpec) => spec.regions.filter((r) => /^Poteau/.test(r.name ?? '')).map(boxOf);
  const xs = (spec: DetailSpec) => {
    const p = posts(spec);
    return [Math.min(...p.map((b) => b[0])), Math.max(...p.map((b) => b[2]))];
  };

  it('par défaut : à fleur = pare-pluie au nu des poteaux et revenant sur eux, lame d’air et bardage devant les poteaux et les rives (retour du 08.12.2026)', () => {
    const { build } = studyBuild(sOf(), lib);
    const dw = build.wall.draw!;
    expect(dw.pose).toEqual(POSE_FLUSH);
    const ext = wallBands(dw).ext;
    expect(ext).toBeGreaterThan(0);
    expect(effectivePose(dw)).toMatchObject({ out: ext, overPosts: true, overRims: true, flush: true });
    const bands = placedBands(dw);
    // tout ce qui est calculé (couches, membranes de la paroi) est dans la box ; le pare-pluie au nu extérieur
    const inside = bands.filter((b) => b.index >= 0);
    for (const b of inside) expect(b.d0, b.l?.name).toBeGreaterThanOrEqual(-1e-6);
    expect(Math.min(...inside.map((b) => b.d0))).toBeCloseTo(0, 6);
    expect(Math.min(...bands.map((b) => b.d0))).toBeCloseTo(-ext, 6); // bardage devant, à ext de la box
    // jonction de box : bardage et pare-pluie continus devant les poteaux ; l'isolant passe dans l'épaisseur des poteaux
    const bj = JUNCTION_PRESET['box-junction'](build);
    const [px0, px1] = xs(bj);
    const clad = (bj.display ?? []).filter((d) => d.rect && d.style === 'outside').map(boxOf);
    expect(clad.some((c) => c[0] <= px0 && c[2] >= px1 && c[1] >= -1e-6)).toBe(true);
    const breather = (bj.display ?? []).filter((d) => d.line && d.style === 'membrane').map(boxOf);
    expect(breather.some((l) => l[0] <= px0 && l[2] >= px1 && Math.abs(l[1]) < 1e-6 && Math.abs(l[3]) < 1e-6)).toBe(true);
    const ins = bj.regions.filter((r) => r.material === 'LAINE-ROCHE-035').map(boxOf);
    expect(ins.some((b) => b[3] >= -1e-6 && b[1] <= -build.post.b)).toBe(true); // de la face de la box jusque derrière les poteaux
    // angle sortant : le pare-pluie fait le tour du poteau d'angle
    const co = JUNCTION_PRESET['corner-out'](build);
    const corner = (co.display ?? []).filter((d) => d.line && d.style === 'membrane' && d.line.length === 3);
    expect(corner.some((d) => d.line!.some((p) => Math.abs(p[0]) < 1e-6 && Math.abs(p[1]) < 1e-6))).toBe(true);
    // rive haute : la lame ventilée passe devant la rive, rien de calculé de la paroi dehors
    const roof = JUNCTION_PRESET['roof-edge'](build);
    const wallTop = Math.max(...roof.regions.filter((r) => /Laine|Montant/.test(r.name ?? '')).map((r) => boxOf(r)[3]));
    const vent = roof.regions.filter((r) => /Lame d’air fortement ventilée/.test(r.name ?? '')).map(boxOf);
    expect(vent.length).toBeGreaterThan(0);
    for (const v of vent) expect(v[2]).toBeLessThanOrEqual(1e-6);
    expect(Math.max(...vent.map((v) => v[3]))).toBeGreaterThan(wallTop + 50);
    for (const r of roof.regions.filter((x) => /Laine|Montant|Lisse/.test(x.name ?? ''))) expect(boxOf(r)[0], r.name).toBeGreaterThanOrEqual(-1e-6);
  });

  it('« bardage à fleur » (choix) : tout dans la box, lame d’air et bardage entre les poteaux, rien devant ni sur les rives', () => {
    const { build } = studyBuild(sOf({ out: 0, overPosts: false, overRims: false, cladding: true }), lib);
    const dw = build.wall.draw!;
    expect(dw.pose).toEqual(POSE_CLADDING);
    expect(Math.min(...placedBands(dw).map((b) => b.d0))).toBeCloseTo(0, 6); // bardage à fleur de la face de la box
    for (const cls of ['box-junction', 'corner-out'] as const) {
      const spec = JUNCTION_PRESET[cls](build);
      for (const it of wallItems(spec)) expect(boxOf(it)[3], `${cls} ${it.name}`).toBeLessThanOrEqual(1e-6); // y ≤ 0 = dans la box
    }
    const roof = JUNCTION_PRESET['roof-edge'](build);
    for (const it of wallItems(roof)) {
      expect(boxOf(it)[0], it.name).toBeGreaterThanOrEqual(-1e-6); // rien dehors
      expect(boxOf(it)[3], it.name).toBeLessThanOrEqual(1e-6); // le mur s'arrête sous la rive
    }
    const floor = JUNCTION_PRESET['floor-edge'](build);
    for (const it of wallItems(floor)) expect(boxOf(it)[0], it.name).toBeGreaterThanOrEqual(-1e-6);
    // le bardage s'arrête contre les poteaux
    const [px0, px1] = xs(JUNCTION_PRESET['box-junction'](build));
    const clad = (JUNCTION_PRESET['box-junction'](build).display ?? []).filter((d) => d.rect).map(boxOf);
    expect(clad.length).toBe(2);
    for (const c of clad) expect(c[2] <= px0 + 1e-6 || c[0] >= px1 - 1e-6).toBe(true);
    // la clé du détail change avec le choix
    expect(build.key).not.toBe(studyBuild(sOf(), lib).build.key);
  });

  it('débord de 60 mm : entre les poteaux seulement, puis devant les poteaux, puis devant les rives si on le décide', () => {
    const between = studyBuild(sOf({ out: 60, overPosts: false, overRims: false }), lib).build;
    expect(Math.min(...placedBands(between.wall.draw!).map((b) => b.d0))).toBeCloseTo(-60, 6);
    const bj = JUNCTION_PRESET['box-junction'](between);
    const [px0, px1] = xs(bj);
    const outside = wallItems(bj).filter((it) => boxOf(it)[3] > 1e-6);
    expect(outside.length).toBeGreaterThan(0);
    for (const it of outside) {
      const b = boxOf(it);
      expect(b[2] <= px0 + 1e-6 || b[0] >= px1 - 1e-6, it.name).toBe(true); // pas devant les poteaux
      expect(b[3]).toBeLessThanOrEqual(60 + 1e-6);
    }
    const roof = JUNCTION_PRESET['roof-edge'](between);
    for (const it of wallItems(roof)) expect(boxOf(it)[3], it.name).toBeLessThanOrEqual(1e-6); // ne remonte pas sur la rive
    const over = studyBuild(sOf({ out: 60, overPosts: true, overRims: false }), lib).build;
    const bj2 = JUNCTION_PRESET['box-junction'](over);
    expect(wallItems(bj2).some((it) => boxOf(it)[3] > 1e-6 && boxOf(it)[0] < px0 && boxOf(it)[2] > px1)).toBe(true); // continu devant
    expect(wallItems(JUNCTION_PRESET['roof-edge'](over)).every((it) => boxOf(it)[3] <= 1e-6)).toBe(true);
    const rims = studyBuild(sOf({ out: 60, overPosts: true, overRims: true }), lib).build;
    expect(wallItems(JUNCTION_PRESET['roof-edge'](rims)).some((it) => boxOf(it)[3] > 1e-6 && boxOf(it)[0] < 0)).toBe(true);
    expect(wallItems(JUNCTION_PRESET['floor-edge'](rims)).some((it) => boxOf(it)[1] < 1 && boxOf(it)[0] < 0)).toBe(true);
    // la pose change le détail et le ψ ; au même débord, passer devant les poteaux réduit le pont thermique
    const psi = (b: typeof between) => computeDetail(JUNCTION_PRESET['box-junction'](b), lookup, { skipCondensation: true }).psiE as number;
    const flush = studyBuild(sOf(), lib).build;
    expect(new Set([flush.key, between.key, over.key, rims.key]).size).toBe(4);
    expect(psi(over)).toBeLessThan(psi(between));
  });
});

describe('paroi dessinée dans les détails', () => {
  it('recette par défaut = KVH 60 × 140 e = 625, laine de roche, pare-vapeur, OSB, pare-pluie, lame ventilée, bardage bois', () => {
    expect(KVH.name).toContain('KVH 60 × 140');
    expect(KVH.name).toContain('pare-vapeur');
    expect(KVH.framing).toMatchObject({ width: 60, depth: 140, spacing: 625, material: 'BOIS-RESINEUX-500' });
    expect(KVH.layers[KVH.framing!.layer].ref.material).toBe('LAINE-ROCHE-035');
    expect(recipeKey(DEFAULT_RECIPE)).toBe(recipeKey({ ...DEFAULT_RECIPE, name: 'autre nom' }));
  });

  it('KVH 60 × 140 : montants, lisses, membranes et bardage dans chaque détail ; ψ et fRsi calculés', () => {
    const s = { ...defaultSettings(), wall: KVH.key, customWalls: [KVH] };
    const { build, wall } = studyBuild(s, lib);
    const dw = build.wall.draw!;
    expect(dw.framing?.name).toBe('KVH 60 × 140');
    expect(wallBands(dw).T).toBeCloseTo(155, 3); // OSB 15 + laine 140 (membranes : épaisseur nulle dans le calcul)
    expect(dw.vented).toBe(30);
    for (const [cls, f] of Object.entries(JUNCTION_PRESET)) {
      const spec = f(build);
      const d = computeDetail(spec, lookup, { skipCondensation: true });
      expect(d.missing, cls).toEqual([]);
      const studs = spec.regions.filter((r) => /Montant|Lisse/.test(r.name ?? ''));
      const names = (spec.display ?? []).map((x) => x.name).join(' | ');
      if (['box-junction', 'corner-out', 'corner-in'].includes(cls)) {
        expect(studs.length, cls).toBeGreaterThanOrEqual(4); // montants des deux côtés, à l'entraxe
        expect(names).toContain('Pare-vapeur');
        expect(names).toContain('Bois résineux');
        expect(spec.flanks[0].U).toBeCloseTo(wall.d.Ueq as number, 6);
      }
      if (cls === 'roof-edge' || cls === 'floor-edge') {
        expect(studs.length, cls).toBe(1); // lisse haute / basse
        expect(spec.regions.some((r) => r.name?.startsWith('Lame d’air fortement ventilée'))).toBe(true);
      }
    }
    // U 2D ≈ méthode combinée (bois)
    const one = computeConstruction(KVH, lib);
    expect(Math.abs((wall.d.Ueq as number) - (one.combined?.U as number))).toBeLessThan(0.01);
  });

  it('le panneau Viewbox reste dessiné comme avant (même détail, même clé)', () => {
    const s = defaultSettings();
    const { build } = studyBuild(s, lib);
    expect(build).toBe(BUILD_VIEWBOX);
    for (const f of Object.values(JUNCTION_PRESET)) expect(f(build).display).toBeUndefined();
    expect(buildWithWall(BUILD_VIEWBOX, lib.constructions.get('MUR-QUADCORE-100'), lib)).toBe(BUILD_VIEWBOX);
  });

  it('montants acier C : U seulement en 2D, utilisé par l’étude', () => {
    const steel = wallFromRecipe({ ...DEFAULT_RECIPE, system: 'steel', stud: { width: 50, depth: 150, wall: 1.5 }, insulation: 'LAINE-VERRE-032' });
    const s = { ...defaultSettings(), wall: steel.key, customWalls: [steel] };
    const { build, wall } = studyBuild(s, lib);
    expect(build.wall.draw?.framing?.shape).toBe('c');
    expect(wall.d.Ueq).toBeGreaterThan(0.15);
    expect(computeConstruction(steel, lib).method).toBe('numerical-required');
    const cache: DetailCache = new Map();
    const r = runThermalStudy(env1(), s, lib, { cache, fast: true });
    expect(r.U.wall).toBeCloseTo(wall.d.Ueq as number, 3);
    expect(r.missing.filter((m) => m.startsWith('Murs'))).toEqual([]);
  });

  it('étude avec un mur KVH : U mur 2D, ψ par endroit, levier « autre mur », rapport avec la coupe du mur', () => {
    const env = env1();
    const cache: DetailCache = new Map();
    const s = { ...defaultSettings(), wall: KVH.key, customWalls: [KVH] };
    const r = runThermalStudy(env, s, lib, { cache, fast: true });
    expect(r.U.wall).toBeGreaterThan(0.2);
    expect(r.bridges.find((b) => b.cls === 'corner-out')?.psi).toBeDefined();
    // le levier « murs en … » propose aussi les parois composées de l'étude, meilleures que l'actuelle
    const KVH200 = wallFromRecipe({ ...DEFAULT_RECIPE, stud: { width: 60, depth: 200 }, outer: 'fibre-bois', outerT: 60 });
    const s2 = { ...s, customWalls: [KVH, KVH200] };
    const levers = evaluateLevers(env, s2, lib, r, cache);
    const ids = levers.map((l) => l.lever.id);
    expect(ids).toContain(`wall:${KVH200.key}`);
    expect(ids).toContain('wall:MUR-QUADCORE-100');
    expect(levers.find((l) => l.lever.id === `wall:${KVH200.key}`)!.dH).toBeGreaterThan(0);
    // rapport : figure de la coupe du mur + note « dessinées avec cette paroi » + U équivalent
    const data = thermalReportData(env, s, lib, cache);
    for (const lang of ['fr', 'en', 'de'] as const) {
      const rep = buildThermalReport({
        lang,
        variant: 'compact',
        project: { name: 'Test', number: '1', client: 'C', address: 'Bern' },
        author: 'A',
        date: new Date(2026, 10, 30),
        model: { fileName: 'm.zip', date: '30.11.2026' },
        version: 'T9',
        env,
        sides: [],
        modules: [{ id: 'VBX-01', outline: [[0, 0], [5900, 0], [5900, 2500], [0, 2500]], level: 0 }],
        settings: s,
        result: data.result,
        lib,
        details: data.details,
        periods: data.periods,
        levers: null,
        plan: null,
        capPlan: false,
      });
      const txt = rep.pages.map((p) => p.svg).join('');
      expect(txt).toContain(lang === 'fr' ? 'Coupe en plan du mur courant' : lang === 'en' ? 'Horizontal section of the plain wall' : 'Horizontalschnitt der Regelwand');
      expect(txt).toContain(lang === 'fr' ? 'pare-vapeur' : lang === 'en' ? 'vapour control layer' : 'Dampfbremse');
      expect(txt).toContain('stroke-dasharray="1.4 0.7"'); // pare-vapeur dessiné
      if (lang !== 'fr') {
        const words = [...txt.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join('\n');
        const left = FRENCH_MARKERS.filter((w) => !(lang === 'de' && w === ' des ') && words.includes(w));
        expect(left, `${lang}: ${left.join(' | ')}`).toEqual([]);
        expect(words).toContain(lang === 'en' ? 'Framed wall KVH 60 × 140' : 'Ständerwand KVH 60 × 140');
      }
    }
  });
});
