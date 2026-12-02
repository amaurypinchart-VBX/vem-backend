// T14 — couches et humidité : courbe hygrovariable, réserve de séchage, plage de sd du pare-vapeur, fiche des couches
// (murs, toiture, plancher Viewbox ; mur à ossature bois), humidité intérieure calculée, métrés des joints.
import { describe, expect, it } from 'vitest';
import type { SceneIndex } from '../../src/core/types';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import { defaultSettings, runThermalStudy } from '../../src/thermal/core/study';
import { seedLibrary } from '../../src/thermal/library/seed';
import { dryingReserve, glaserHygro, parseSdCurve, sdAt, vapourRange } from '../../src/thermal/core/hygro';
import type { VapourLayer } from '../../src/thermal/core/glaser';
import { indoorHumidity, VIEWBOX_VOLUME } from '../../src/thermal/core/moisture';
import { sheetText } from '../../src/thermal/report/layersI18n';
import { wallFromRecipe } from '../../src/thermal/core/wallRecipe';
import type { WallRecipe } from '../../src/thermal/core/wallRecipe';

const lib = seedLibrary();
const cat = new Map(SEED_CATALOGUE.map((c) => [c.ref, c]));
const frame = makeModuleFrame('VBX-01', { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [0, 0, 0] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]);
const index = {
  modules: [{ id: 'VBX-01', nodeId: 'VBX-01', name: 'VBX-01', level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' }],
  nodes: [],
  levels: [],
} as unknown as SceneIndex;
const env = buildEnvelope(buildTopology({ index, frames: new Map<string, ModuleFrame>([['VBX-01', frame]]), catalogue: cat }));

const L = (name: string, d: number, lambda: number, sd?: number, tight = false): VapourLayer => ({ name, d, R: lambda ? d / 1000 / lambda : 0, ...(tight ? { tight: true } : { sd: sd ?? 0 }) });
const rs = { rsi: 0.13, rse: 0.13 };
const design = { thetaI: 20, phiI: 0.5, thetaE: -8, phiE: 0.8 };
const isIns = (layers: VapourLayer[]) => (k: number) => /laine|PIR/.test(layers[k].name);

describe('T14 — moteur hygro', () => {
  it('courbe hygrovariable : interpolation log, saisie « 40 % = 10 ; 80 % = 0,3 »', () => {
    const c = parseSdCurve('40 % = 10 ; 80 % = 0,3')!;
    expect(c).toEqual([{ rh: 0.4, sd: 10 }, { rh: 0.8, sd: 0.3 }]);
    expect(sdAt(c, 0.4)).toBe(10);
    expect(sdAt(c, 0.9)).toBe(0.3);
    expect(sdAt(c, 0.6)).toBeCloseTo(Math.sqrt(10 * 0.3), 6);
    expect(parseSdCurve('rien')).toBeUndefined();
  });
  it('mur ossature bois, pare-pluie dehors : l’OSB intérieur suffit (pas de pare-vapeur à ajouter)', () => {
    const layers = [L('OSB 15', 15, 0.13, 0.75), L('laine 140', 140, 0.035, 0.14), L('pare-pluie', 0.5, 0, 0.05)];
    const r = vapourRange(layers, 0, { rs, design, element: 'wall', isInsulation: isIns(layers) });
    expect(r.advice).toBe('none-needed');
    expect(r.sdMin).toBeLessThanOrEqual(0.75);
    expect(r.currentOk).toBe(true);
  });
  it('mur ossature bois, OSB dehors : pare-vapeur très fermé ou hygrovariable — et le séchage est faible avec un PE', () => {
    const layers = [L('pare-vapeur', 0.2, 0, 0.75), L('laine 140', 140, 0.035, 0.14), L('OSB 12 dehors', 12, 0.13, 2.4)];
    const r = vapourRange(layers, 0, { rs, design, element: 'wall', isInsulation: isIns(layers) });
    expect(['range', 'hygrovariable']).toContain(r.advice);
    expect(r.sdMin).toBeGreaterThanOrEqual(10);
    const pe = dryingReserve([L('PE', 0.2, 0, 100), L('laine 140', 140, 0.035, 0.14), L('OSB 12', 12, 0.13, 2.4)], rs, 'wall', (k) => k === 1)!;
    const hy = dryingReserve([{ ...L('hygro', 0.2, 0, 10), sdCurve: [{ rh: 0.4, sd: 20 }, { rh: 0.8, sd: 0.3 }] }, L('laine 140', 140, 0.035, 0.14), L('OSB 12', 12, 0.13, 2.4)], rs, 'wall', (k) => k === 1)!;
    expect(hy.evapIn).toBeGreaterThan(20 * pe.evapIn);
    expect(hy.reserve).toBeGreaterThan(pe.reserve);
  });
  it('Glaser avec un frein-vapeur hygrovariable : sd de la couche à son humidité (point fixe)', () => {
    const layers: VapourLayer[] = [{ ...L('hygro', 0.2, 0, 1), sdCurve: [{ rh: 0.3, sd: 20 }, { rh: 0.9, sd: 0.2 }] }, L('laine', 140, 0.035, 0.14), L('pare-pluie', 0.5, 0, 0.05)];
    const g = glaserHygro(layers, { ...design, ...rs });
    expect(g.layers[0].sd).toBeGreaterThan(0.2);
    expect(g.layers[0].sd).toBeLessThan(20);
    expect(g.rh[0]).toBeGreaterThan(0.3);
  });
  it('toiture fermée dehors (EPDM, tôle) : il faut une couche intérieure étanche', () => {
    const layers = [L('PIR non revêtu', 60, 0.022, 3.6), L('panneau', 45, 0.022, undefined, true), L('EPDM', 1.2, 0.25, undefined, true)];
    const r = vapourRange(layers, 0, { rs: { rsi: 0.1, rse: 0.04 }, design, element: 'roof', isInsulation: (k) => k === 0 });
    expect(r.advice).toBe('tight-both');
    expect(r.currentOk).toBe(false);
  });
});

describe('T14 — humidité intérieure calculée', () => {
  it('15 personnes, 2 volumes / h : saturation ; 30 m³/h par personne : ≈ 36 %', () => {
    const out = { theta: 0, rh: 0.8 };
    const a = indoorHumidity({ persons: 15, ach: 2 }, 20, out);
    expect(a.saturated).toBe(true);
    expect(a.alerts).toContain('saturated');
    const b = indoorHumidity({ persons: 15, perPerson: 30 }, 20, out);
    expect(b.rh).toBeGreaterThan(0.33);
    expect(b.rh).toBeLessThan(0.39);
    expect(b.volume).toBe(VIEWBOX_VOLUME);
    const g = indoorHumidity({ gasKW: 10, ach: 2 }, 20, out);
    expect(g.alerts).toContain('gas-heater');
    expect(g.G).toBeGreaterThan(1200);
    expect(g.G).toBeLessThan(1350);
  });
  it('l’humidité calculée remplace celle de l’usage dans l’étude (moisissure, Glaser)', () => {
    const s = defaultSettings();
    s.zones = { 'VBX-01': { use: 'reunion', heated: true, moisture: { persons: 15, ach: 2 } } };
    const r = runThermalStudy(env, s, lib);
    expect(r.moisture?.[0].rh).toBeCloseTo(0.95, 6);
    expect(r.vapour?.[0].room.rh).toBeCloseTo(0.95, 6);
    expect(r.toVerify.some((t) => /saturation/.test(t))).toBe(true);
  });
});

describe('T14 — fiche des couches de l’étude Viewbox', () => {
  const r = runThermalStudy(env, defaultSettings(), lib);
  const sheet = (e: string) => r.sheets!.find((x) => x.element === e)!;
  it('murs QuadCore : étanches des deux côtés, l’étanchéité se joue aux joints ; extrémités des poteaux', () => {
    const w = sheet('wall');
    expect(w.items.map((i) => i.id)).toContain('sealed');
    expect(w.montage.map((i) => i.id)).toContain('m-post-ends');
  });
  it('toiture : PIR alu = couche étanche à l’air / vapeur, extérieur étanche ⇒ « fermé des deux côtés »', () => {
    const t = sheet('roof');
    const ids = t.items.map((i) => i.id);
    expect(ids.some((i) => i === 'sealed' || i === 'vapour-tight-both')).toBe(true);
    expect(t.montage.map((i) => i.id)).toContain('m-alu-joints');
    expect(t.montage.find((i) => i.id === 'm-alu-joints')?.level).toBe('ok');
    expect(t.layers.find((l) => l.airtight)?.name).toMatch(/PIR/);
  });
  it('plancher : pas de pare-vapeur à ajouter, fermeture du dessous ouverte à la vapeur calculée', () => {
    const f = sheet('floor');
    const ids = f.items.map((i) => i.id);
    expect(ids).toContain('floor-close');
    expect(ids).toContain('floor-open');
    const close = f.items.find((i) => i.id === 'floor-close')!;
    expect(close.p?.sdBelow === 'tight' || Number(close.p?.sdBelow) > 0).toBe(true);
    expect(f.products.vapour.length + f.products.tapes.length).toBeGreaterThan(0);
  });
  it('textes FR / EN / DE de chaque conseil', () => {
    for (const s of r.sheets!)
      for (const i of [...s.items, ...s.montage])
        for (const lang of ['fr', 'en', 'de'] as const) {
          const t = sheetText(i, lang);
          expect(t).not.toBe(i.id);
          expect(t).not.toMatch(/undefined|NaN/);
        }
  });
  it('métrés des joints : PIR de toiture (2 par gîte + transversaux + pourtour), rives, plancher', () => {
    const rows = r.montage!;
    const roof = rows.find((x) => x.id === 'roof-joints')!;
    // 14,75 m² : 2 × 14,75 / 1 m + 14,75 / 2,4 m + 16,8 m de pourtour
    expect(roof.m).toBeCloseTo(2 * 14.75 + 14.75 / 2.4 + 16.8, 0);
    expect(rows.find((x) => x.id === 'roof-edge-joint')!.m).toBeCloseTo(16.8, 1);
    expect(rows.find((x) => x.id === 'floor-board-joints')!.m).toBeCloseTo(14.75 * 1.2, 1);
  });
  it('un ruban dont la fiche donne le rouleau donne un nombre de rouleaux', () => {
    const l2 = seedLibrary();
    const p = l2.products.get('WURTH-RUBAN-ALU')!;
    l2.products.set('WURTH-RUBAN-ALU', { ...p, accessory: { ...p.accessory!, roll: 50 } });
    const s = defaultSettings();
    s.montage = { products: { 'roof-joints': 'WURTH-RUBAN-ALU' } };
    const rr = runThermalStudy(env, s, l2);
    const row = rr.montage!.find((x) => x.id === 'roof-joints')!;
    expect(row.unit).toBe('roll');
    expect(row.units).toBe(Math.ceil((row.m * 1.1) / 50));
  });
  it('mur composé ossature bois + OSB dehors : plage de sd calculée, pas « étanche des deux côtés »', () => {
    const recipe: WallRecipe = {
      system: 'timber',
      stud: { width: 60, depth: 140 },
      spacing: 625,
      layers: [
        { kind: 'board', material: 'OSB-650', t: 15 },
        { kind: 'vapour', material: 'PARE-VAPEUR', t: 0.2 },
        { kind: 'insulation', material: 'LAINE-ROCHE-035', t: 140, framed: true },
        { kind: 'board', material: 'OSB-650', t: 12 },
        { kind: 'vented', t: 30 },
        { kind: 'cladding', material: 'BOIS-RESINEUX-500', t: 20 },
      ],
    } as unknown as WallRecipe;
    const c = wallFromRecipe(recipe);
    const s = defaultSettings();
    s.customWalls = [c];
    s.wall = c.key;
    const rr = runThermalStudy(env, s, lib);
    const w = rr.sheets!.find((x) => x.element === 'wall')!;
    const ids = w.items.map((i) => i.id);
    expect(ids).not.toContain('sealed');
    // le pare-vapeur sans sd saisi est signalé
    expect(ids.some((i) => i === 'vapour-missing' || i.startsWith('vapour-'))).toBe(true);
  });
});

describe('T14 — dessous du plancher fermé par une plinthe (EN ISO 13370)', () => {
  it('plinthe fermée : U du plancher plus bas qu’à l’air libre ; sans hauteur saisie : à vérifier, rien ne change', () => {
    const s0 = defaultSettings();
    const open = runThermalStudy(env, s0, lib).U.floor!;
    const s1 = { ...s0, underfloor: { mode: 'closed' as const, h: 400 } };
    const closed = runThermalStudy(env, s1, lib);
    expect(closed.U.floor!).toBeLessThan(open);
    expect(closed.records.some((r) => /Plancher/.test(r.title) && /13370/.test(r.clause ?? ''))).toBe(true);
    const s2 = { ...s0, underfloor: { mode: 'skirt' as const } };
    const miss = runThermalStudy(env, s2, lib);
    expect(miss.U.floor).toBeCloseTo(open, 6);
    expect(miss.toVerify.some((t) => /hauteur sous plancher/.test(t))).toBe(true);
    // beaucoup d'ouvertures : le vide est presque l'air extérieur
    const s3 = { ...s0, underfloor: { mode: 'skirt' as const, h: 400, eps: 0.5 } };
    const vent = runThermalStudy(env, s3, lib).U.floor!;
    expect(vent).toBeGreaterThan(closed.U.floor!);
    expect(vent).toBeLessThanOrEqual(open * 1.05);
  });
});

describe('T17 — exigences dans l’étude Viewbox', () => {
  it('U max des murs dépassé : ligne « non respectée », verdict « pas atteint » ; rapport FR / EN / DE', async () => {
    const s = defaultSettings();
    s.target = { value: 5 };
    s.requirement = { id: 'R1', name: 'Exigence test', source: { kind: 'user', ref: 'texte test, art. 1', date: '2026-12-02' }, status: 'known', umax: { wall: 0.1, roof: 1 } };
    const r = runThermalStudy(env, s, lib);
    const wall = r.requirements!.rows.find((x) => x.key === 'umax.wall')!;
    expect(wall.value).toBeCloseTo(r.U.wall!, 6);
    expect(wall.verdict).toBe('fail');
    expect(r.requirements!.rows.find((x) => x.key === 'umax.roof')!.ok).toBe(true);
    expect(r.verdict).toBe('fail');
    const { thermalReportData } = await import('../../src/thermal/report/data');
    const { buildThermalReport } = await import('../../src/thermal/report/build');
    const topo = buildTopology({ index, frames: new Map<string, ModuleFrame>([['VBX-01', frame]]), catalogue: cat });
    const data = thermalReportData(env, s, lib);
    const textOf = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join('\n');
    for (const [lang, word] of [['fr', 'non respectée'], ['en', 'not met'], ['de', 'nicht erfüllt']] as const) {
      const out = buildThermalReport({ lang, variant: 'compact', project: { name: 'T', number: '1', client: 'C', address: 'A' }, author: 'A', date: new Date(2026, 11, 2), model: { fileName: 'x.zip', date: '02.12.2026' }, version: 'T17', env, sides: topo.sides.map((x) => ({ id: x.id, a: x.a as [number, number], b: x.b as [number, number] })), modules: topo.modules.map((m) => ({ id: m.id, outline: m.outline as Array<[number, number]>, level: m.level })), settings: s, result: data.result, lib, details: data.details, periods: data.periods });
      expect(out.pages.map((p) => textOf(p.svg)).join('\n')).toContain(word);
    }
  }, 60000);
});
