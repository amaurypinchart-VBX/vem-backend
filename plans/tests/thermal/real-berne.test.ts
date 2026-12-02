// Étude thermique sur le vrai modèle de Berne (test-models/Permabox_installation_BERN.dae, non versionné) :
// lecture du DAE brut → topologie → enveloppe → bilan, comparés à l'analyse de la spec (§ 3.1) et au pré-calcul (§ 3.4).
// Ignoré sans le fichier. Lancer : npx vitest run tests/thermal/real-berne.test.ts   (BERNE_LOG=1 : détail)
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ingest } from '../../src/ingest/pipeline';
import { inlineRunner } from '../../src/ingest/cleanup';
import { exportPackage, loadPackage } from '../../src/ingest/package';
import { DEFAULT_RULES } from '../../src/core/classification';
import { makeLoadedScene } from '../../src/scene/loadedScene';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import type { Envelope } from '../../src/thermal/core/envelope';
import { defaultSettings, runThermalStudy } from '../../src/thermal/core/study';
import type { DetailCache, StudyResult, ThermalStudySettings } from '../../src/thermal/core/study';
import { BUILD_BERNE_A } from '../../src/thermal/core/presets';
import { seedLibrary } from '../../src/thermal/library/seed';

const dir = process.env.VEM_MODELS_DIR ?? join(__dirname, '..', '..', '..', 'test-models');
const file = join(dir, 'Permabox_installation_BERN.dae');
const log = process.env.BERNE_LOG ? console.log : () => {};

/** Bilan du pré-calcul de Berne (spec § 3.4), W/K */
const PRECALC = { floor: 139.7, roofEdge: 103.3, roof: 74.1, door: 64.0, wall: 49.8, junction: 42.9, doorInstall: 11.2, floorEdge: 5.5, corners: 1.2, total: 491.6 };

const area = (p: Array<[number, number]>) => Math.abs(p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0)) / 2 / 1e6;

function logStudy(title: string, r: StudyResult) {
  log(`— ${title} : A ${r.area.toFixed(1)} m² ; H ${r.H?.toFixed(1)} W/K ; U moyen ${r.Umean?.toFixed(3)} ; sans ponts ${(r.Hsurfaces! / r.area).toFixed(3)}`);
  log('U', r.U);
  log('postes', r.postes.map((p) => `${p.label} ${p.qty.toFixed(1)} × ${p.value?.toFixed(3)} = ${p.H?.toFixed(1)} W/K (${(((p.H ?? 0) / r.H!) * 100).toFixed(0)} %)`));
  log('ponts', r.bridges.map((b) => `${b.cls} ${b.length.toFixed(1)} m ψ ${b.psi?.toFixed(3)} fRsi ${b.fRsi?.toFixed(2)}`));
  log('manque', r.missing, 'à vérifier', r.toVerify.length);
}

describe.skipIf(!existsSync(file))('Berne — modèle réel', () => {
  let env: Envelope;

  it('enveloppe : surfaces, angles, jonctions, portes', async () => {
    const buf = readFileSync(file);
    const data = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
    const res = await ingest({ fileName: 'Permabox_installation_BERN.dae', data, sha256: 'local', rules: DEFAULT_RULES, runner: inlineRunner, skipTextures: true });
    const pkg = await loadPackage(await exportPackage(res.root));
    const scene = makeLoadedScene(pkg.root, pkg.objectsById, res.index, 'local');
    expect(res.index.modules.length).toBe(22);

    const topo = buildTopology({ index: res.index, frames: scene.frames, catalogue: new Map(SEED_CATALOGUE.map((c) => [c.ref, c])) });
    const h = new Map<string, number>();
    const span = new Map<string, [number, number]>();
    for (const n of res.index.nodes)
      if (n.bboxMm) {
        h.set(n.id, n.bboxMm[4] - n.bboxMm[1]);
        span.set(n.id, [n.bboxMm[1], n.bboxMm[4]]);
      }
    env = buildEnvelope(topo, { elementHeight: (id) => h.get(id), elementSpan: (id) => span.get(id) });
    log('modules', env.counts, 'boucles', env.loops.map((l) => ({ level: l.level, kind: l.kind, points: l.loop.length, area: area(l.loop).toFixed(1), perimeter: l.perimeter })));
    log('surfaces', env.totals);
    log('longueurs', env.lengths);
    log('avertissements', env.warnings);
    log('portes', env.surfaces.filter((s) => s.element === 'door').map((s) => `${s.label} ${s.sideId} ${s.area.toFixed(2)} m²`));

    // § 3.1 de la spec : emprise 325 m², contour 97,6 m, 7 angles sortants, 3 rentrants, 18 jonctions de box en façade
    const loops = env.loops.filter((l) => l.kind === 'rive-haute');
    expect(loops.length).toBe(1);
    expect(Math.abs(area(loops[0].loop) - 325)).toBeLessThan(3);
    expect(Math.abs(loops[0].perimeter - 97.6)).toBeLessThan(1);
    expect(env.counts.outerCorners).toBe(7);
    expect(env.counts.innerCorners).toBe(3);
    expect(env.counts.facadeJunctions).toBe(18);
    // portes extérieures dessinées en pièces (dormants, traverse, vantaux) dans « _03_Portes », toutes rattachées à
    // une seule box : 11 portes, 16 vantaux, ≈ 32 m² (spec : « ≈ 32 m² ») ; les portes intérieures ne comptent pas
    expect(env.counts.doors).toBe(11);
    expect(Math.abs(env.totals.door - 32.3)).toBeLessThan(0.5);
    expect(Math.abs((env.lengths['door-install'] ?? 0) - 77.8)).toBeLessThan(1);
    expect(env.warnings).toEqual([]);
    // murs = contour × hauteur − portes (pré-calcul : 49,8 W/K / 0,175 ≈ 285 m²)
    expect(Math.abs(env.totals.wall - 285)).toBeLessThan(0.05 * 285);
  }, 600_000);

  it('bilan : réglages par défaut et hypothèses du pré-calcul', () => {
    const lib = seedLibrary();
    const cache: DetailCache = new Map();
    const t0 = performance.now();
    const def = runThermalStudy(env, defaultSettings(), lib, { cache });
    log(`étude ${(performance.now() - t0).toFixed(0)} ms`);
    logStudy('réglages par défaut (Viewbox, UPN 160)', def);
    expect(def.H).toBeGreaterThan(0);
    expect(def.missing).toEqual([]);

    // hypothèses de l'annexe A : rives C 163 × 80 × 4, mousse 11 mm entre poteaux, portes U 2,0 et ψ de pose 0,15
    const pre: ThermalStudySettings = { ...defaultSettings(), build: BUILD_BERNE_A, door: { mode: 'custom', U: 2.0, psi: 0.15 } };
    const r = runThermalStudy(env, pre, lib, { cache });
    logStudy('hypothèses du pré-calcul (annexe A)', r);
    const H = (cls: string) => r.bridges.find((b) => b.cls === cls)!;
    const Hb = (cls: string) => (H(cls).psi ?? 0) * H(cls).length;
    const vs = {
      floor: (r.U.floor ?? 0) * env.totals.floor,
      wall: r.postes.filter((p) => p.key === 'wall' || p.key.startsWith('wall:')).reduce((s, p) => s + (p.H ?? 0), 0),
      door: (r.U.door ?? 0) * env.totals.door,
      doorInstall: 0.15 * (env.lengths['door-install'] ?? 0),
      roof: (r.U.roof ?? 0) * env.totals.roof,
      roofEdge: Hb('roof-edge'),
      junction: Hb('box-junction'),
      floorEdge: Hb('floor-edge'),
      floorJunction: Hb('floor-junction'),
      roofJunction: Hb('roof-junction'),
    };
    log('comparaison au pré-calcul (W/K) :', Object.entries(vs).map(([k, v]) => `${k} ${v.toFixed(1)} / ${(PRECALC as Record<string, number>)[k] ?? '—'}`));
    // mêmes hypothèses, mêmes résultats à ± 10 % : surfaces, plancher avec solives, portes et leur pose
    expect(Math.abs(vs.floor / PRECALC.floor - 1)).toBeLessThan(0.1);
    expect(Math.abs(vs.wall / PRECALC.wall - 1)).toBeLessThan(0.1);
    expect(Math.abs(vs.door / PRECALC.door - 1)).toBeLessThan(0.1);
    expect(Math.abs(vs.doorInstall / PRECALC.doorInstall - 1)).toBeLessThan(0.1);
    // géométrie mesurée dans le DAE (panneau de toiture et plaque de plancher entre les rives) : rives haute et basse
    expect(Math.abs(vs.roofEdge / PRECALC.roofEdge - 1)).toBeLessThan(0.1);
    expect(Math.abs(vs.floorEdge - PRECALC.floorEdge)).toBeLessThan(2);
    // écarts connus (docs/thermique/PLAN.md « Berne — modèle réel ») : la jonction de deux poteaux 100 × 100 × 5 qui se
    // touchent (mesuré dans le DAE) donne ψ ≈ 1,1 (pré-calcul 0,73) ; toiture avec traverses C 60 × 90 plus haute ;
    // jonctions de toiture (deux rives sous l'EPDM seul) et de plancher entre box comptées par VEM, pas par le pré-calcul
    expect(vs.junction).toBeGreaterThan(PRECALC.junction);
    expect(vs.roofJunction).toBeGreaterThan(100);
    expect(vs.floorJunction).toBeGreaterThan(0);
  }, 600_000);
});
