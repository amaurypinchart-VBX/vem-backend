// Retour d'A. Pinchart du 07.12.2026 : MDF hydrofuge blanc 16 mm, lattage dans les lames d'air / l'isolant, mur à fleur
// et réisolation par l'intérieur (PIR 40 / 60 dans les angles, sans chevaucher la paroi dessinée), questions du Bilan
// avec leur réponse (λ, sd, portes, confirmations), coupes en matériaux du rapport (toiture, plancher, jonctions).
import { describe, expect, it } from 'vitest';
import { seedLibrary } from '../../src/thermal/library/seed';
import { JUNCTION_PRESET } from '../../src/thermal/core/presets';
import type { DetailSpec } from '../../src/thermal/core/detail';
import { prepareDetail } from '../../src/thermal/core/detail';
import { materialLookup } from '../../src/thermal/library/merge';
import { computeConstruction } from '../../src/thermal/core/layers';
import { defaultSettings, runThermalStudy, studyBuild, studyLibrary } from '../../src/thermal/core/study';
import type { ThermalStudySettings } from '../../src/thermal/core/study';
import type { RecipeLayer, WallRecipe } from '../../src/thermal/core/wallRecipe';
import { DEFAULT_BATTENS, DEFAULT_RECIPE, recipeName, wallFromRecipe } from '../../src/thermal/core/wallRecipe';
import { CAP_VARIANTS, insideCapsEverywhere } from '../../src/thermal/core/caps';
import { wallPeriod } from '../../src/thermal/core/presets';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { makeModuleFrame } from '../../src/core/views';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import type { SceneIndex } from '../../src/core/types';
import { buildThermalReport } from '../../src/thermal/report/build';
import { thermalReportData } from '../../src/thermal/report/data';
import { FRENCH_MARKERS } from '../../src/thermal/report/i18n';
import { materialSectionSvg, periodWindow } from '../../src/thermal/report/figures';

const lib = seedLibrary();
const nameFr = (k: string) => lib.materials.get(k)?.name.fr ?? k;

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

// le mur de la capture du 07.12.2026 : MDF hydro 16, pare-vapeur, laine de roche 160 entre KVH 38 × 160 @ 625,
// pare-pluie, lame d'air ventilée 30 avec lattage, bardage
const LAYERS: RecipeLayer[] = [
  { kind: 'board', material: 'MDF-HYDRO-BLANC', t: 16 },
  { kind: 'vapour', material: 'PARE-VAPEUR', t: 0.2, sd: 20 },
  { kind: 'insulation', material: 'LAINE-ROCHE-035', t: 160, framed: true },
  { kind: 'breather', material: 'PARE-PLUIE', t: 0.5, sd: 0.05 },
  { kind: 'vented', t: 30, battens: { ...DEFAULT_BATTENS, width: 40, spacing: 600 } },
  { kind: 'cladding', material: 'BOIS-RESINEUX-500', t: 20 },
];
const RECIPE: WallRecipe = { ...DEFAULT_RECIPE, stud: { width: 38, depth: 160 }, spacing: 625, layers: LAYERS };
const WALL = wallFromRecipe(RECIPE, nameFr);

const boxOf = (r: { rect?: { x: number; y: number; w: number; h: number }; poly?: Array<[number, number]> }): [number, number, number, number] => {
  if (r.rect) return [Math.min(r.rect.x, r.rect.x + r.rect.w), Math.min(r.rect.y, r.rect.y + r.rect.h), Math.max(r.rect.x, r.rect.x + r.rect.w), Math.max(r.rect.y, r.rect.y + r.rect.h)];
  const p = r.poly ?? [];
  return [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))];
};
const overlap = (a: [number, number, number, number], b: [number, number, number, number]) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

describe('MDF hydrofuge blanc 16 mm', () => {
  it('dans la bibliothèque : panneau, 16 mm proposés, λ typique « à vérifier », sd à saisir', () => {
    const m = lib.materials.get('MDF-HYDRO-BLANC');
    expect(m).toBeTruthy();
    expect(m!.family).toBe('board');
    expect(m!.defaultT).toBe(16);
    expect(m!.status).toBe('suggested');
    expect(m!.mu).toBeUndefined();
    expect(m!.name.en).toMatch(/MDF/);
  });
});

describe('lattage', () => {
  it('compté dans une couche d’isolant : λ équivalent = f λ bois + (1 − f) λ isolant (EN ISO 6946 § 6.7.2.3)', () => {
    const c = { ...WALL, layers: WALL.layers.map((l) => (l.ref.material === 'LAINE-ROCHE-035' ? { ...l, battens: { material: 'BOIS-RESINEUX-500', width: 40, spacing: 600 } } : l)) };
    const r = computeConstruction({ ...c, framing: undefined }, lib);
    const lay = r.layers.find((l) => l.battens);
    expect(lay).toBeTruthy();
    const f = 40 / 600;
    const lw = lib.materials.get('BOIS-RESINEUX-500')!.lambda!;
    expect(lay!.lambda).toBeCloseTo(f * lw + (1 - f) * 0.035, 6);
    expect(lay!.name).toMatch(/lattage 40 mm tous les 600 mm/);
  });

  it('dans la lame ventilée : hors calcul, dessiné dans la coupe du mur courant, nommé dans la paroi', () => {
    expect(recipeName(RECIPE, nameFr)).toMatch(/lattage 40 e = 600/);
    expect(recipeName(RECIPE, nameFr, 'en')).toMatch(/battens/);
    const air = WALL.layers.find((l) => l.battens);
    expect(air?.battens?.spacing).toBe(600);
    const { build } = studyBuild({ ...defaultSettings(), wall: WALL.key, customWalls: [WALL] }, lib);
    expect(build.wall.draw?.ventedBattens).toEqual({ material: 'BOIS-RESINEUX-500', width: 40, spacing: 600 });
    const period = wallPeriod(build);
    expect((period.display ?? []).filter((d) => d.style === 'batten').length).toBeGreaterThan(0);
    // hors calcul : aucune région de bois dans la lame d'air
    expect(period.regions.some((r) => /latt/i.test(r.name ?? ''))).toBe(false);
  });
});

describe('réisolation par l’intérieur (mur à fleur)', () => {
  const s0 = { ...defaultSettings(), wall: WALL.key, customWalls: [WALL] } as ThermalStudySettings;
  const { build } = studyBuild(s0, lib);
  const wallRegions = (spec: DetailSpec) => spec.regions.filter((r) => /Laine|Montant|MDF|Lisse|Lame|Pare|Bardage/i.test(r.name ?? '')).map(boxOf);

  // depuis le 18.12.2026 (« capoter sur le poteau, toujours avant le MDF ») : le capot est dans la paroi, derrière le
  // parement — logement derrière les poteaux, puis surépaisseur sous le MDF —, jamais sur les montants ni côté pièce
  const lookup = materialLookup(studyLibrary(s0, lib));
  for (const cls of ['corner-out', 'corner-in', 'box-junction'] as const) {
    it(`${cls} : le capot PIR 60 intérieur est derrière le MDF, hors des montants, sans PIR au contact de la pièce`, () => {
      const cap = CAP_VARIANTS[cls].find((c) => c.side === 'inside' && c.t === 60) ?? CAP_VARIANTS[cls].find((c) => c.side === 'inside' && c.t > 0)!;
      const spec = JUNCTION_PRESET[cls](build, cap);
      const caps = spec.regions.filter((r) => /^Capot isolant/.test(r.name ?? ''));
      expect(caps.length, cls).toBeGreaterThan(0);
      expect(spec.regions.some((r) => r.name === 'Capot isolant (retrait)')).toBe(false);
      expect(wallRegions(spec).length).toBeGreaterThan(0);
      const studs = spec.regions.filter((r) => /Montant/.test(r.name ?? '')).map(boxOf);
      for (const c of caps) for (const w of studs) expect(overlap(boxOf(c), w), `${cls} ${c.name}`).toBeLessThan(1);
      // aucune cellule de PIR ne touche l'air de la pièce : le MDF est toujours devant le capot
      const p = prepareDetail(spec, lookup);
      const nx = p.xs.length - 1;
      const ny = p.ys.length - 1;
      const pir = p.materials.findIndex((m) => m.key === 'PIR-022');
      expect(pir).toBeGreaterThanOrEqual(0);
      let touching = 0;
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          if (p.cellMat[j * nx + i] !== pir) continue;
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const a = i + di;
            const c = j + dj;
            if (a >= 0 && a < nx && c >= 0 && c < ny && p.cellMat[c * nx + a] === -1) touching++;
          }
        }
      expect(touching, cls).toBe(0);
      expect(spec.note).toMatch(/derrière MDF/);
    });
  }

  it('« PIR 40 / 60 partout » pose le capot intérieur de chaque type, « Retirer » n’enlève que les capots intérieurs', () => {
    const classes = ['box-junction', 'corner-out', 'roof-edge'] as const;
    const s60 = insideCapsEverywhere(s0, [...classes], 60);
    for (const cls of classes) {
      expect(s60.caps[cls]?.side, cls).toBe('inside');
      expect([60, 0]).toContain(s60.caps[cls]?.t);
    }
    expect(s60.caps['box-junction']?.t).toBe(60);
    const outside = CAP_VARIANTS['corner-out'].find((c) => c.side === 'outside')!;
    const mixed = { ...s60, caps: { ...s60.caps, 'corner-out': outside } };
    const none = insideCapsEverywhere(mixed, [...classes], null);
    expect(none.caps['box-junction']).toBeFalsy();
    expect(none.caps['corner-out']).toEqual(outside);
  });
});

describe('questions du Bilan', () => {
  const env = env1();
  // une porte saisie (2 m², 6 m de pose)
  const base = { ...defaultSettings(), wall: WALL.key, customWalls: [WALL], overrides: { areas: { door: 2 }, lengths: { 'door-install': 6 } } } as ThermalStudySettings;

  it('chaque valeur à vérifier a une question avec de quoi répondre', () => {
    const r = runThermalStudy(env, base, lib, { fast: true });
    const qs = r.questions ?? [];
    expect(qs.length).toBeGreaterThan(0);
    const mdf = qs.find((q) => q.id === 'mat:MDF-HYDRO-BLANC');
    expect(mdf?.action.kind).toBe('material');
    expect(mdf?.where).toContain('Murs');
    // toutes les lignes « à vérifier » sont reprises par une question
    const answered = new Set(qs.flatMap((q) => q.answers));
    for (const t of r.toVerify) expect(answered.has(t), `${t} — ${JSON.stringify(qs.map((q) => q.answers))}`).toBe(true);
    // portes : la classe conseillée ou l'U réel
    expect(qs.some((q) => q.action.kind === 'door')).toBe(true);
  });

  it('une hypothèse confirmée (avec sa valeur) n’est plus une question ; changer la valeur la rouvre', () => {
    const s = { ...base, door: { ...base.door, mode: 'class' as const, U: 1.0 } };
    const r0 = runThermalStudy(env, s, lib, { fast: true });
    expect(r0.questions?.some((q) => q.id === 'door-class')).toBe(true);
    const sc = { ...s, confirmed: { 'door-class': { at: '2026-12-07T10:00:00Z', by: 'Test', value: 1.0 } } };
    const r1 = runThermalStudy(env, sc, lib, { fast: true });
    expect(r1.questions?.some((q) => q.id === 'door-class')).toBe(false);
    expect(r1.confirmed?.some((c) => c.id === 'door-class' && /confirmé par Test/.test(c.text))).toBe(true);
    expect(r1.toVerify.length).toBe(r0.toVerify.length - 1);
    const r2 = runThermalStudy(env, { ...sc, door: { ...sc.door, U: 0.8 } }, lib, { fast: true });
    expect(r2.questions?.some((q) => q.id === 'door-class')).toBe(true);
  });

  it('confirmer un matériau sur sa source le retire des questions', () => {
    const r0 = runThermalStudy(env, base, lib, { fast: true });
    expect(r0.questions?.some((q) => q.id === 'mat:MDF-HYDRO-BLANC')).toBe(true);
    const lib2 = seedLibrary();
    const m = lib2.materials.get('MDF-HYDRO-BLANC')!;
    lib2.materials.set('MDF-HYDRO-BLANC', { ...m, status: 'known' });
    const r1 = runThermalStudy(env, base, lib2, { fast: true });
    expect(r1.questions?.some((q) => q.id === 'mat:MDF-HYDRO-BLANC')).toBe(false);
  });
});

describe('rapport : coupes en matériaux', () => {
  const env = env1();
  // une porte saisie (2 m², 6 m de pose) pour avoir une hypothèse « ψ de pose » à confirmer
  const settings = {
    ...defaultSettings(),
    wall: WALL.key,
    customWalls: [WALL],
    overrides: { areas: { door: 2 }, lengths: { 'door-install': 6 } },
    confirmed: { 'door-pose': { at: '2026-12-07T10:00:00Z', by: 'A. Test', value: defaultSettings().door.psi } },
  } as ThermalStudySettings;
  const result = runThermalStudy(env, settings, lib);
  const data = thermalReportData(env, settings, lib);
  const report = (lang: 'fr' | 'en' | 'de') =>
    buildThermalReport({
      lang,
      variant: 'compact',
      project: { name: 'Test', number: '6100RTEST', client: 'Client', address: 'Bern' },
      author: 'Test',
      date: new Date('2026-12-07'),
      model: { fileName: 'test.zip', date: '2026-12-07' },
      version: 'test',
      env,
      sides: [],
      modules: [],
      settings,
      result,
      lib,
      details: data.details,
      periods: data.periods,
    });

  it('toiture, plancher et chaque type de jonction ont leur coupe en matériaux (FR)', () => {
    const svg = report('fr').pages.map((p) => p.svg).join('\n');
    expect(svg).toMatch(/Coupe en matériaux : toiture courante/);
    expect(svg).toMatch(/Coupe en matériaux : plancher courant/);
    for (const b of result.bridges) expect(svg, b.cls).toMatch(/Coupe en matériaux : /);
    expect((svg.match(/Coupe en matériaux : /g) ?? []).length).toBeGreaterThanOrEqual(2 + result.bridges.length);
    expect(svg).toMatch(/Hypothèses confirmées/);
    expect(svg).toMatch(/ψ de pose des portes : 0,15 W\/mK — confirmé par A\. Test/);
    // le MDF est nommé dans la coupe du mur
    expect(svg).toMatch(/MDF hydrofuge/);
  });

  for (const lang of ['en', 'de'] as const)
    it(`${lang} : coupes en matériaux sans français`, () => {
      const svg = report(lang).pages.map((p) => p.svg).join('\n');
      expect(svg).toMatch(lang === 'en' ? /Section by material: plain roof/ : /Schnitt nach Baustoffen: Regeldach/);
      expect(svg).toMatch(lang === 'en' ? /Confirmed assumptions/ : /Bestätigte Annahmen/);
      const text = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join(' ');
      for (const w of FRENCH_MARKERS.filter((x) => !(lang === 'de' && x === ' des '))) {
        const i = text.indexOf(w);
        expect(i < 0 ? '' : text.slice(Math.max(0, i - 120), i + 80), `${lang} « ${w} »`).toBe('');
      }
    });

  it('la période de toiture est recadrée autour de la solive (couches lisibles)', () => {
    const roof = data.periods.roof!;
    const w = periodWindow(roof.spec);
    expect(w[2] - w[0]).toBeLessThan(500);
    const svg = materialSectionSvg(roof.spec, roof.res, { x: 0, y: 0, w: 170, h: 60 }, { colorOf: () => '#ccc', label: (k) => k, air: { inside: 'IN', outside: 'OUT' }, window: w });
    expect(svg).toContain('ACIER');
    expect(svg).toMatch(/>OUT</);
  });
});
