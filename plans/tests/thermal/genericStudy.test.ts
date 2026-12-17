// T15 — étude d'un bâtiment saisi (sans SketchUp) : parois types de la bibliothèque (systèmes T15), plancher bas
// EN ISO 13370, baies EN ISO 10077-1, ponts thermiques par le générateur de jonctions (T16), exigences (T17),
// condensation et fiche des couches (T14).
import { describe, expect, it } from 'vitest';
import { defaultGenericSettings, genericJunctionDetail, runGenericStudy } from '../../src/thermal/core/genericStudy';
import type { GenericStudySettings, GenericDetailCache } from '../../src/thermal/core/genericStudy';
import { seedLibrary } from '../../src/thermal/library/seed';

const lib = seedLibrary();
const cache: GenericDetailCache = new Map();
const LOG = !!process.env.GENERIC_STUDY_LOG;

function show(name: string, r: ReturnType<typeof runGenericStudy>) {
  if (!LOG) return;
  console.log(`\n== ${name}: U moyen ${r.Umean?.toFixed(3)} H ${r.H?.toFixed(1)} verdict ${r.verdict} (${r.quality})`);
  for (const s of r.surfaces) console.log(`  ${s.element} ${s.label} A=${s.area.toFixed(1)} U=${s.U?.toFixed(3)} H=${s.H?.toFixed(1)}`);
  for (const j of r.junctions) console.log(`  ψ ${j.label} [${j.wall}/${j.other ?? ''}] L=${j.length.toFixed(1)} ψ=${j.psi?.toFixed(3)} fRsi=${j.fRsi?.toFixed(2)} ${j.continuity?.insulation ?? ''} ${j.missing.join(',')}`);
  console.log('  missing', r.missing, '\n  raccords', r.raccords.map((x) => `${x.kind} ${x.where} ${x.m.toFixed(1)} m`));
}

describe('étude d’un bâtiment saisi (T15–T17)', () => {
  it('maison ossature bois 10 × 6 m sur terre-plein : complète, U moyen plausible, ponts calculés', () => {
    const s = defaultGenericSettings();
    s.building.openings = [
      { id: 'F1', edge: 'L0:0', kind: 'window', w: 1200, h: 1400, count: 2, Ug: 1.1, Uf: 1.3, psiG: 0.06, frame: 100, position: 'middle' },
      { id: 'P1', edge: 'L0:2', kind: 'door', w: 1000, h: 2100, count: 1, Uw: 1.4 },
    ];
    const t0 = Date.now();
    const r = runGenericStudy(s, lib, { cache });
    show('ossature bois', r);
    expect(r.missing).toEqual([]);
    expect(r.Umean).toBeGreaterThan(0.15);
    expect(r.Umean).toBeLessThan(0.8);
    expect(r.floorU).toBeGreaterThan(0.1);
    expect(r.floorU).toBeLessThan(0.5);
    const kinds = new Set(r.junctions.map((j) => j.kind));
    for (const k of ['corner-out', 'wall-roof', 'wall-floor-ground', 'window-jamb', 'window-sill', 'window-head']) expect(kinds.has(k as never)).toBe(true);
    expect(r.junctions.every((j) => j.psi !== undefined)).toBe(true);
    const win = r.openings.find((o) => o.id === 'F1')!;
    expect(win.from).toBe('calculé');
    expect(win.U).toBeGreaterThan(1.1);
    expect(win.U).toBeLessThan(1.6);
    expect(r.sheets.length).toBeGreaterThan(0);
    expect(r.raccords.some((x) => x.kind === 'airtight')).toBe(true);
    expect(Date.now() - t0).toBeLessThan(60000);
  }, 90000);

  it('structure acier + murs bois (sa priorité) : les poteaux acier dans le mur sont un pont thermique compté', () => {
    const s = defaultGenericSettings();
    s.building.walls.construction = 'SYS-MUR-ACIER-REMPLISSAGE-BOIS';
    s.building.columns = [{ edge: 'corners', count: 1, material: 'ACIER', b: 160, h: 160, shape: 'H' }, { edge: 'L0:0', count: 2, material: 'ACIER', b: 160, h: 160, shape: 'H' }];
    const r = runGenericStudy(s, lib, { cache });
    show('acier + bois', r);
    const col = r.junctions.filter((j) => j.kind === 'column-in-wall');
    expect(col.length).toBeGreaterThan(0);
    expect(col.every((j) => (j.psi ?? 0) > 0.02)).toBe(true);
    const noCol = runGenericStudy({ ...s, building: { ...s.building, columns: [] } }, lib, { cache });
    expect(r.H!).toBeGreaterThan(noCol.H!);
  }, 90000);

  it('béton + ETICS sur deux niveaux, plancher intermédiaire traversant : isolant continu, raccords ; exigences', () => {
    const s: GenericStudySettings = {
      ...defaultGenericSettings(),
      building: {
        version: 1,
        levels: [
          { id: 'N0', name: 'RDC', outline: [[0, 0], [12000, 0], [12000, 8000], [0, 8000]], height: 3000, use: 'bureau' },
          { id: 'N1', name: 'Étage', outline: [[0, 0], [12000, 0], [12000, 8000], [0, 8000]], height: 3000, use: 'bureau' },
        ],
        floor: { kind: 'ground', construction: 'SYS-PLANCHER-TP-PIR80-CHAPE' },
        roof: { construction: 'SYS-TOIT-BETON-PIR160' },
        walls: { construction: 'SYS-MUR-BETON-ETICS-EPS160' },
        intermediate: { slab: 'through' },
        openings: [],
      },
      requirement: { id: 'TEST', name: 'Exigence de test', source: { kind: 'user', ref: 'test', date: '2026-12-02' }, status: 'known', umax: { wall: 0.24, roof: 0.2 }, umean: 0.5 },
    };
    const r = runGenericStudy(s, lib, { cache });
    show('béton ETICS', r);
    const inter = r.junctions.find((j) => j.kind === 'wall-intermediate');
    expect(inter?.continuity?.insulation).toBe('continuous');
    expect(r.requirements?.rows.length).toBe(3);
    expect(r.requirements?.rows.find((x) => x.key === 'umax.wall')?.value).toBeCloseTo(r.U['SYS-MUR-BETON-ETICS-EPS160']!, 6);
  }, 120000);

  it('vide sanitaire sans hauteur / ouvertures : incomplet avec le message ; avec : U EN ISO 13370', () => {
    const s = defaultGenericSettings();
    s.building.floor = { kind: 'crawl', construction: 'SYS-PLANCHER-BOIS-VIDE-SANITAIRE' };
    const a = runGenericStudy(s, lib, { cache, fast: true });
    expect(a.verdict).toBe('incomplete');
    expect(a.missing.some((m) => /vide sanitaire/.test(m))).toBe(true);
    s.building.floor = { kind: 'crawl', construction: 'SYS-PLANCHER-BOIS-VIDE-SANITAIRE', h: 500, eps: 0.003, lambdaGround: 2, lambdaGroundSource: 'essai' }; // lot 4 : λ du sol demandé
    const b = runGenericStudy(s, lib, { cache, fast: true });
    expect(b.floorU).toBeLessThan(b.U['SYS-PLANCHER-BOIS-VIDE-SANITAIRE']!);
  }, 90000);

  it('baie sans valeurs : incomplet (rien d’inventé) ; détail d’une jonction redessiné', () => {
    const s = defaultGenericSettings();
    s.building.openings = [{ id: 'F9', edge: 'L0:1', kind: 'window', w: 1000, h: 1000, count: 1 }];
    const r = runGenericStudy(s, lib, { cache, fast: true });
    expect(r.openings[0].from).toBe('manquant');
    expect(r.verdict).toBe('incomplete');
    const corner = r.junctions.find((j) => j.kind === 'corner-out')!;
    const det = genericJunctionDetail(s, lib, r, corner.key, cache);
    expect(det?.d.psiE).toBeCloseTo(corner.psi!, 6);
  }, 90000);
});

describe('rapport de l’étude d’un bâtiment saisi', () => {
  it('FR / EN / DE : couverture, sections, coupes des jonctions, sans « undefined » ni « NaN »', async () => {
    const { buildGenericReport } = await import('../../src/thermal/report/genericReport');
    const s = defaultGenericSettings();
    s.building.openings = [{ id: 'F1', edge: 'L0:0', kind: 'window', w: 1200, h: 1400, count: 2, Ug: 1.1, Uf: 1.3, psiG: 0.06, frame: 100 }];
    const r = runGenericStudy(s, lib, { cache });
    const details = r.junctions.map((j) => ({ key: j.key, detail: genericJunctionDetail(s, lib, r, j.key, cache) }));
    const textOf = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join('\n');
    for (const lang of ['fr', 'en', 'de'] as const) {
      const out = buildGenericReport({ lang, project: { name: 'Pavillon', number: '6200RTEST', client: 'Client', address: 'Berne' }, author: 'A. Test', date: new Date(2026, 11, 2), version: 'T15', studyName: 'Étude test', settings: s, result: r, lib, details });
      expect(out.pages.length).toBeGreaterThan(5);
      const all = out.pages.map((p) => textOf(p.svg)).join('\n');
      expect(all).not.toMatch(/undefined|NaN/);
      expect(all).toContain(lang === 'fr' ? 'Ponts thermiques' : lang === 'en' ? 'Thermal bridges' : 'Wärmebrücken');
      // lots 2 et 3 : registre des faces, bilan détaillé, qualification des moteurs
      expect(all).toContain(lang === 'fr' ? 'Registre des faces' : lang === 'en' ? 'Register of faces' : 'Flächenverzeichnis');
      expect(all).toContain(lang === 'fr' ? '(surfacique)' : lang === 'en' ? '(surface)' : '(flächig)');
      expect(out.pages.filter((p) => /<rect[^>]*fill="#/.test(p.svg)).length).toBeGreaterThan(0);
    }
  }, 120000);
});
