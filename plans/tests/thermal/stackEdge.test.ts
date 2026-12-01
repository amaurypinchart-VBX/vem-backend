// T10 — jonction entre niveaux (box posée sur une box) : coupe verticale avec les deux étages chauffés (deux points
// intérieurs), vide fermé en façade (tôle) ou réisolé par l'extérieur sur toute la hauteur ; capots (canaux + pourtour
// du vide remplis, capot intérieur en L, capot extérieur) ; enveloppe : vide froid derrière un parement non isolé
// (défaut, A. Pinchart 01.12.2026) ou isolé ; bilan sans « incomplet » ; export SketchUp.
import { describe, expect, it } from 'vitest';
import type { SceneIndex } from '../../src/core/types';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import { BUILD_VIEWBOX, STACK_BAND, STACK_BAND_OVERLAP, STACK_GAP, stackBand, stackEdge, stackLevels } from '../../src/thermal/core/presets';
import { computeDetail } from '../../src/thermal/core/detail';
import type { DetailSpec } from '../../src/thermal/core/detail';
import { materialLookup } from '../../src/thermal/library/merge';
import { seedLibrary } from '../../src/thermal/library/seed';
import { CAP_VARIANTS, autoCaps, pirCap } from '../../src/thermal/core/caps';
import { defaultSettings, envelopeStackGap, runThermalStudy, stackMode, studyBuild } from '../../src/thermal/core/study';
import type { DetailCache } from '../../src/thermal/core/study';
import { capsForSketchup } from '../../src/thermal/core/capsExport';
import { bridgeDetail, periodDetails } from '../../src/thermal/core/study';
import { buildThermalReport } from '../../src/thermal/report/build';
import { FRENCH_MARKERS } from '../../src/thermal/report/i18n';

const cat = new Map(SEED_CATALOGUE.map((c) => [c.ref, c]));
const lib = seedLibrary();
const lookup = materialLookup(lib);

function box(id: string, x: number, z: number, y = 0) {
  return { id, y, frame: makeModuleFrame(id, { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [x, y, z] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]) };
}
function topoOf(boxes: ReturnType<typeof box>[]) {
  const frames = new Map<string, ModuleFrame>(boxes.map((b) => [b.id, b.frame]));
  const index = {
    modules: boxes.map((b) => ({ id: b.id, nodeId: b.id, name: b.id, level: b.y > 0 ? 1 : 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' })),
    nodes: [],
    levels: [],
  } as unknown as SceneIndex;
  return buildTopology({ index, frames, catalogue: cat });
}
const stacked = () => topoOf([box('VBX-01', 0, 0), box('VBX-02', 0, 0, 3080)]);
const close = (a: number, b: number, tol = 0.02) => Math.abs(a - b) <= tol;

describe('coupe « jonction entre niveaux »', () => {
  const run = (spec: DetailSpec) => computeDetail(spec, lookup, {});
  const none = run(stackEdge(BUILD_VIEWBOX));

  it('deux étages chauffés, vide fermé : calculable, ψ positif, flancs = hauteur des deux murs', () => {
    const spec = stackEdge(BUILD_VIEWBOX);
    expect(none.missing).toEqual([]);
    expect(spec.seeds.inMore).toHaveLength(1);
    expect(spec.flanks).toHaveLength(2);
    const L = stackLevels(BUILD_VIEWBOX);
    expect(L.gap).toBe(STACK_GAP);
    expect(L.roofTop).toBe(160 + 45 + 5);
    // flancs : du bas de la coupe au plancher du haut, puis jusqu'au haut de la coupe
    expect(spec.flanks[0].lengthExt + spec.flanks[1].lengthExt).toBeCloseTo(L.fin + 1000 + 1000, 6);
    expect(none.psiE as number).toBeGreaterThan(0.3);
    expect(none.fRsi as number).toBeLessThan(0.5); // rive du bas à nu côté plénum
    expect(spec.regions.some((r) => /Bande de fermeture/.test(r.name ?? ''))).toBe(true);
  });

  it('l’étage du haut est bien de l’air intérieur (sans le 2e point, il devient une cavité et ψ change)', () => {
    const spec = stackEdge(BUILD_VIEWBOX);
    const one = run({ ...spec, seeds: { in: spec.seeds.in, out: spec.seeds.out } });
    expect(Math.abs((one.psiE as number) - (none.psiE as number))).toBeGreaterThan(0.05);
    // un point intérieur dans un matériau : signalé
    const bad = run({ ...spec, seeds: { ...spec.seeds, inMore: [[10, 10]] } });
    expect(bad.missing.some((m) => /intérieur placé dans un matériau/.test(m))).toBe(true);
  });

  it('capots : remplir réduit ψ, le capot intérieur 40 règle la moisissure, l’extérieur couvre les deux rives', () => {
    const r = (side: 'inside' | 'outside' | 'both', t: number) => run(stackEdge(BUILD_VIEWBOX, pirCap(t, side)));
    const fill = r('inside', 0);
    const in40 = r('inside', 40);
    const out40 = r('outside', 40);
    expect(fill.psiE as number).toBeLessThan((none.psiE as number) * 0.5);
    expect(in40.psiE as number).toBeLessThan(fill.psiE as number);
    expect(in40.fRsi as number).toBeGreaterThan(0.85);
    expect(out40.psiE as number).toBeLessThan(none.psiE as number);
    expect(CAP_VARIANTS['stack-edge'][0]).toMatchObject({ side: 'inside', t: 0 });
    // un vide plus haut : même coupe, autre clé
    const g150 = stackEdge({ ...BUILD_VIEWBOX, stack: { gap: 150 } });
    expect(g150.key).not.toBe(stackEdge(BUILD_VIEWBOX).key);
    expect(run(g150).missing).toEqual([]);
  });

  it('réisolé par l’extérieur sur toute la hauteur : PIR devant les rives et le vide (débord sur les murs), plus de tôle, ψ bien plus bas', () => {
    const b = { ...BUILD_VIEWBOX, stack: { gap: STACK_GAP, band: stackBand(STACK_BAND) } };
    const spec = stackEdge(b);
    const L = stackLevels(b);
    const band = spec.regions.find((r) => /posé par l’extérieur/.test(r.name ?? ''));
    expect(band?.rect).toMatchObject({ x: -STACK_BAND, y: -STACK_BAND_OVERLAP, w: STACK_BAND, h: L.topU + 2 * STACK_BAND_OVERLAP });
    expect(spec.regions.some((r) => /Bande de fermeture/.test(r.name ?? ''))).toBe(false);
    expect(spec.key).not.toBe(stackEdge(BUILD_VIEWBOX).key);
    // le point extérieur est dehors, devant l'isolant
    expect(spec.seeds.out[0]).toBeLessThan(-STACK_BAND);
    const ins = run(spec);
    expect(ins.missing).toEqual([]);
    expect(ins.psiE as number).toBeLessThan((none.psiE as number) * 0.6);
    expect(ins.fRsi as number).toBeGreaterThan(none.fRsi as number);
    // un capot extérieur se pose devant l'isolant de la jonction
    const out = stackEdge(b, pirCap(40, 'outside'));
    const cap = out.regions.find((r) => /Capot isolant extérieur/.test(r.name ?? ''));
    expect(cap?.rect?.x).toBeCloseTo(-STACK_BAND - 40, 6);
    expect(cap?.rect?.w).toBeCloseTo(40, 6);
  });
});

describe('enveloppe : vide fermé ou ouvert', () => {
  it('fermé (défaut) : jonction entre niveaux sur le pourtour du haut, toiture du bas et plancher du haut intérieurs', () => {
    const e = buildEnvelope(stacked());
    expect(close(e.lengths['stack-edge'] as number, 16.8)).toBe(true);
    expect(close(e.totals.roof, 14.75)).toBe(true);
    expect(close(e.totals.floor, 14.75)).toBe(true);
    expect(close(e.lengths['roof-edge'] as number, 16.8)).toBe(true); // box du haut seulement
    expect(close(e.lengths['floor-edge'] as number, 16.8)).toBe(true); // box du bas seulement
    expect(e.warnings.some((w) => /isolé en façade/.test(w))).toBe(true);
  });
  it('ouvert : toiture et plancher des deux box extérieurs, rives haute et basse partout, pas de jonction entre niveaux', () => {
    const e = buildEnvelope(stacked(), { stackGap: 'open' });
    expect(e.lengths['stack-edge']).toBeUndefined();
    expect(close(e.totals.roof, 2 * 14.75)).toBe(true);
    expect(close(e.totals.floor, 2 * 14.75)).toBe(true);
    expect(close(e.lengths['roof-edge'] as number, 2 * 16.8)).toBe(true);
    expect(close(e.lengths['floor-edge'] as number, 2 * 16.8)).toBe(true);
    expect(e.surfaces.some((s) => /vide froid/.test(s.label))).toBe(true);
  });
  it('réglages de l’étude : parement non isolé par défaut (vide froid), « isolé » = jonction calculée ; ancienne valeur « fermé » relue comme parement', () => {
    expect(stackMode(defaultSettings())).toBe('open');
    expect(envelopeStackGap(defaultSettings())).toBe('open');
    expect(envelopeStackGap({ stackGap: 'closed' })).toBe('open');
    expect(envelopeStackGap({ stackGap: 'insulated' })).toBe('closed');
    // l'isolant extérieur entre dans la construction de l'étude (épaisseur saisie)
    const sb = studyBuild({ ...defaultSettings(), stackGap: 'insulated', stackBand: 80 }, lib).build;
    expect(sb.stack?.band?.t).toBe(80);
    expect(studyBuild(defaultSettings(), lib).build.stack?.band).toBeUndefined();
  });
});

describe('bilan et capots sur une installation à étages', () => {
  const cache: DetailCache = new Map();
  const env = buildEnvelope(stacked());
  const s = { ...defaultSettings(), stackGap: 'insulated' as const, zones: { 'VBX-01': { use: 'douche' as const, heated: true }, 'VBX-02': { use: 'bureau' as const, heated: true } } };
  const r = runThermalStudy(env, s, lib, { cache, fast: true });

  it('la jonction entre niveaux est calculée : plus de « détail à dessiner », ψ et H comptés', () => {
    expect(r.missing.filter((m) => /niveaux/.test(m))).toEqual([]);
    const b = r.bridges.find((x) => x.cls === 'stack-edge');
    expect(b?.psi).toBeGreaterThan(0);
    expect(r.locations.filter((l) => l.cls === 'stack-edge')).toHaveLength(4);
    expect(r.toVerify.some((t) => /jonctions entre niveaux : vide de 80 mm .* isolé par l’extérieur sur toute la hauteur \(PIR 60 mm\)/.test(t))).toBe(true);
    expect(r.quality).not.toBe('incomplete');
  });

  it('parement non isolé (défaut) : plus de pertes (toiture et plancher entre les deux box comptés dehors), signalé', () => {
    const open = runThermalStudy(buildEnvelope(stacked(), { stackGap: 'open' }), { ...s, stackGap: undefined }, lib, { cache, fast: true });
    expect(open.H as number).toBeGreaterThan(r.H as number);
    expect(open.toVerify.some((t) => /derrière un parement non isolé, compté comme l’air extérieur/.test(t))).toBe(true);
  });

  it('capots automatiques : intérieur par défaut, aux jonctions entre niveaux à risque ; export SketchUp entre les deux rives', () => {
    const a = autoCaps(env, s, lib, { cache });
    const stack = a.after.locations.filter((l) => l.cls === 'stack-edge');
    expect(stack.some((l) => l.cap)).toBe(true);
    for (const l of stack) if (l.cap) expect(l.cap.side).toBe('inside');
    const file = capsForSketchup(stacked(), a.after.locations, BUILD_VIEWBOX, { date: '2026-12-01' });
    const caps = file.caps.filter((c) => c.location.startsWith('etage:'));
    expect(caps.length).toBeGreaterThan(0);
    expect(file.skipped.filter((x) => x.location.startsWith('etage:'))).toEqual([]);
    // les blocs sont autour du niveau 3 080 mm (repère SketchUp : z = hauteur), entre −1 m et +1 m
    for (const c of caps)
      for (const b of c.boxes) {
        const zs = [b.origin[2], b.origin[2] + b.u[2], b.origin[2] + b.v[2], b.origin[2] + b.w[2]];
        expect(Math.min(...zs)).toBeGreaterThan(3080 - 1000);
        expect(Math.max(...zs)).toBeLessThan(3080 + 1000);
      }
  });
});

describe('rapport d’une installation à étages', () => {
  it('FR / EN / DE : la jonction entre niveaux est décrite et calculée, plus de « détail à dessiner », pas de français en EN / DE', () => {
    const cache: DetailCache = new Map();
    const topo = stacked();
    const env = buildEnvelope(topo);
    const base = { ...defaultSettings(), stackGap: 'insulated' as const, zones: { 'VBX-01': { use: 'douche' as const, heated: true } } };
    const settings = autoCaps(env, base, lib, { cache }).settings;
    const result = runThermalStudy(env, settings, lib, { cache });
    const details = result.bridges.flatMap((b) => b.variants.map((v) => ({ cls: b.cls, cap: v.cap, ...(({ spec, d }) => ({ spec, res: d }))(bridgeDetail(settings, lib, b.cls, v.cap, cache)) })));
    const per = periodDetails(settings, lib, cache);
    const textOf = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"')).join('\n');
    for (const lang of ['fr', 'en', 'de'] as const) {
      const out = buildThermalReport({
        lang,
        variant: 'detailed',
        project: { name: 'Stack', number: '6100RSTACK', client: 'Client SA', address: 'Bern' },
        author: 'A. Test',
        date: new Date(2026, 11, 1),
        model: { fileName: 'stack.zip', date: '01.12.2026' },
        version: 'T10',
        env,
        sides: topo.sides.map((x) => ({ id: x.id, a: x.a as [number, number], b: x.b as [number, number] })),
        modules: topo.modules.map((m) => ({ id: m.id, outline: m.outline as Array<[number, number]>, level: m.level })),
        settings,
        result,
        lib,
        details,
        periods: { roof: { spec: per.roof.spec, res: per.roof.d }, floor: { spec: per.floor.spec, res: per.floor.d } },
        capPlan: true,
      });
      const all = out.pages.map((p) => textOf(p.svg)).join('\n').replace(/\s+/g, ' ');
      if (lang === 'fr') {
        expect(all).toContain('Jonctions entre niveaux');
        expect(all).not.toContain('détail à dessiner');
        expect(all).toContain('réisolé par l’extérieur sur toute la hauteur');
      } else {
        const left = FRENCH_MARKERS.filter((w) => !(lang === 'de' && w === ' des ') && all.includes(w));
        expect(left, `${lang}: ${left.join(' | ')}`).toEqual([]);
        expect(all).toContain(lang === 'en' ? 'Junctions between levels' : 'Stöße zwischen Ebenen');
      }
    }
  });
});
