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
import { defaultSettings, runThermalStudy } from '../../src/thermal/core/study';
import type { DetailCache } from '../../src/thermal/core/study';
import { seedLibrary } from '../../src/thermal/library/seed';

const dir = process.env.VEM_MODELS_DIR ?? join(__dirname, '..', '..', '..', 'test-models');
const file = join(dir, 'Permabox_installation_BERN.dae');
const log = process.env.BERNE_LOG ? console.log : () => {};

describe.skipIf(!existsSync(file))('Berne — modèle réel', () => {
  it('enveloppe et bilan', async () => {
    const buf = readFileSync(file);
    const data = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
    const res = await ingest({ fileName: 'Permabox_installation_BERN.dae', data, sha256: 'local', rules: DEFAULT_RULES, runner: inlineRunner, skipTextures: true });
    const pkg = await loadPackage(await exportPackage(res.root));
    const scene = makeLoadedScene(pkg.root, pkg.objectsById, res.index, 'local');
    expect(res.index.modules.length).toBe(22);

    const topo = buildTopology({ index: res.index, frames: scene.frames, catalogue: new Map(SEED_CATALOGUE.map((c) => [c.ref, c])) });
    const h = new Map<string, number>();
    const span = new Map<string, [number, number]>();
    for (const n of res.index.nodes) if (n.bboxMm) {
      h.set(n.id, n.bboxMm[4] - n.bboxMm[1]);
      span.set(n.id, [n.bboxMm[1], n.bboxMm[4]]);
    }
    const env = buildEnvelope(topo, { elementHeight: (id) => h.get(id), elementSpan: (id) => span.get(id) });
    const area = (p: Array<[number, number]>) => Math.abs(p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0)) / 2 / 1e6;
    log('modules', env.counts, 'boucles', env.loops.map((l) => ({ level: l.level, kind: l.kind, points: l.loop.length, area: area(l.loop).toFixed(1), perimeter: l.perimeter })));
    const loops = env.loops.filter((l) => l.kind === 'rive-haute');
    log('surfaces', env.totals);
    log('longueurs', env.lengths);
    log('avertissements', env.warnings);
    log('jonctions', env.bridges.filter((b) => b.cls === 'box-junction' || b.cls === 'corner-in').map((b) => `${b.cls} ${b.id} ${b.modules.join('+')} (${b.at.map((v) => v.toFixed(0)).join(', ')}) ${b.length.toFixed(2)} m`));

    // § 3.1 de la spec : emprise 325 m², contour 97,6 m, 7 angles sortants, 3 rentrants, 18 jonctions de box en façade
    expect(loops.length).toBe(1);
    expect(Math.abs(area(loops[0].loop) - 325)).toBeLessThan(3);
    expect(Math.abs(loops[0].perimeter - 97.6)).toBeLessThan(1);
    expect(env.counts.outerCorners).toBe(7);
    expect(env.counts.innerCorners).toBe(3);
    expect(env.counts.facadeJunctions).toBe(18);

    const settings = defaultSettings();
    const cache: DetailCache = new Map();
    const t0 = performance.now();
    const r = runThermalStudy(env, settings, seedLibrary(), { cache });
    log(`étude ${(performance.now() - t0).toFixed(0)} ms ; A ${r.area.toFixed(1)} m² ; H ${r.H?.toFixed(1)} W/K ; U moyen ${r.Umean?.toFixed(3)} ; sans ponts ${(r.Hsurfaces! / r.area).toFixed(3)}`);
    log('U', r.U);
    log('postes', r.postes.map((p) => `${p.label} ${p.qty.toFixed(1)} × ${p.value?.toFixed(3)} = ${p.H?.toFixed(1)} W/K (${(((p.H ?? 0) / r.H!) * 100).toFixed(0)} %)`));
    log('ponts', r.bridges.map((b) => `${b.cls} ${b.length.toFixed(1)} m ψ ${b.psi?.toFixed(3)} H ${b.psi !== undefined ? (b.psi * b.length).toFixed(1) : "?"} fRsi ${b.fRsi?.toFixed(2)}`));
    log('manque', r.missing, 'à vérifier', r.toVerify.length);
    expect(r.H).toBeGreaterThan(0);
  }, 600_000);
});
