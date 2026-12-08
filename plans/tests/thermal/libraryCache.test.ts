// Retour d'A. Pinchart du 08.12.2026 (Bilan de Berne) : « quand je réponds aux questions, tout passe sauf ces deux
// ci » — Acier et Aluminium (toiture, plancher) restaient « à vérifier » après « ✔ λ vérifié sur la source » : les
// calculs 2D gardés en mémoire (Worker) étaient retrouvés par une clé sans le λ ni le statut des matériaux, donc avec
// leurs anciens « à vérifier ». Et chaque clic empilait « (avant : vérifié sur la source …) » dans la note.
import { describe, expect, it } from 'vitest';
import { seedLibrary } from '../../src/thermal/library/seed';
import type { ThermalLibrary } from '../../src/thermal/library/merge';
import { materialLookup } from '../../src/thermal/library/merge';
import type { DetailCache, ThermalStudySettings } from '../../src/thermal/core/study';
import { defaultSettings, runThermalStudy, studyElements, studyBuild } from '../../src/thermal/core/study';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { makeModuleFrame } from '../../src/core/views';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import type { SceneIndex } from '../../src/core/types';
import { originalNote, shortNote, verifiedNote } from '../../src/thermal/library/sourceNote';

const lib = seedLibrary();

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

/** La bibliothèque après « ✔ λ vérifié sur la source » (ou une valeur de fiche) sur quelques matériaux. */
function withKnown(l: ThermalLibrary, keys: string[], lambda?: Record<string, number>): ThermalLibrary {
  const materials = new Map(l.materials);
  const products = new Map(l.products);
  for (const k of keys) {
    const m = materials.get(k);
    if (m) materials.set(k, { ...m, status: 'known', ...(lambda?.[k] !== undefined ? { lambda: lambda[k] } : {}) });
    const p = products.get(k);
    if (p) products.set(k, { ...p, status: 'known' });
  }
  return { ...l, materials, products };
}

const matQuestions = (r: ReturnType<typeof runThermalStudy>) => (r.questions ?? []).filter((q) => q.id.startsWith('mat:')).map((q) => q.id.slice(4));

describe('questions « matériau à vérifier » du Bilan après confirmation, avec la mémoire des calculs', () => {
  const env = env1();
  const s: ThermalStudySettings = defaultSettings();

  it('Acier et Aluminium (toiture, plancher) disparaissent des questions une fois vérifiés, même calculs gardés en mémoire', () => {
    const cache: DetailCache = new Map();
    const before = runThermalStudy(env, s, lib, { cache });
    const asked = matQuestions(before);
    expect(asked).toContain('ACIER');
    const roofFloor = (before.questions ?? []).filter((q) => q.id === 'mat:ACIER' || q.id === 'mat:ALU');
    expect(roofFloor.some((q) => (q.where ?? []).includes('Toiture') || (q.where ?? []).includes('Plancher'))).toBe(true);
    // toutes les valeurs à vérifier confirmées d'un coup : plus aucune question de matériau, même cache
    const after = runThermalStudy(env, s, withKnown(lib, asked), { cache });
    expect(matQuestions(after)).toEqual([]);
    expect((after.toVerify ?? []).filter((t) => /λ à vérifier/.test(t))).toEqual([]);
    // et sans cache, le même résultat
    const fresh = runThermalStudy(env, s, withKnown(lib, asked), { cache: new Map() });
    expect(after.Umean).toBeCloseTo(fresh.Umean ?? NaN, 9);
    expect(matQuestions(fresh)).toEqual([]);
  });

  it('un λ corrigé (valeur de la fiche) recalcule la toiture et le plancher au lieu de reprendre l’ancien calcul', () => {
    const cache: DetailCache = new Map();
    const a = runThermalStudy(env, s, lib, { cache });
    const steel = runThermalStudy(env, s, withKnown(lib, ['ACIER'], { ACIER: 17 }), { cache }); // inox
    expect(steel.U.roof).toBeDefined();
    expect(Math.abs((steel.U.roof ?? 0) - (a.U.roof ?? 0))).toBeGreaterThan(1e-4);
    expect(Math.abs((steel.U.floor ?? 0) - (a.U.floor ?? 0))).toBeGreaterThan(1e-4);
  });

  it('pieds et traversées : un matériau confirmé après le calcul 3D n’est plus « à vérifier »', () => {
    const build = studyBuild(s, lib).build;
    const el = { id: 'p1', name: 'Tuyau', kind: 'through' as const, element: 'wall' as const, material: 'ACIER', shape: 'round' as const, d: 48, t: 3, out: 100, in: 100, count: 1 };
    const [a] = studyElements([el], build, materialLookup(lib), 1);
    expect(a.quality).toBe('suggested');
    const [b] = studyElements([el], build, materialLookup(withKnown(lib, ['ACIER'])), 1);
    expect(b.quality).toBe('ok');
    expect(b.chi).toBeCloseTo(a.chi ?? NaN, 9);
  });
});

describe('note de la source quand on confirme plusieurs fois', () => {
  const orig = 'valeur saisie sans relecture du texte de la norme — à vérifier';
  it('garde la note d’origine une seule fois', () => {
    const n1 = verifiedNote(orig, 'Amaury Pinchart', '2026-12-08');
    expect(n1).toBe(`vérifié sur la source par Amaury Pinchart le 2026-12-08 (avant : ${orig})`);
    const n3 = verifiedNote(verifiedNote(n1, 'Amaury Pinchart', '2026-12-08'), 'Jean le Bon', '2026-12-09');
    expect(n3).toBe(`vérifié sur la source par Jean le Bon le 2026-12-09 (avant : ${orig})`);
    expect(originalNote(n3)).toBe(orig);
    expect(verifiedNote(undefined, 'X', '2026-12-08')).toBe('vérifié sur la source par X le 2026-12-08');
  });
  it('raccourcit une note déjà empilée (données enregistrées avant la correction)', () => {
    const stacked = `vérifié sur la source par Amaury Pinchart le 2026-12-08 (avant : vérifié sur la source par Amaury Pinchart le 2026-12-08 (avant : vérifié sur la source par Amaury Pinchart le 2026-12-08 (avant : ${orig})))`;
    expect(shortNote(stacked)).toBe(`vérifié sur la source par Amaury Pinchart le 2026-12-08 (avant : ${orig})`);
    expect(shortNote(orig)).toBe(orig);
    expect(shortNote('note (avec parenthèses)')).toBe('note (avec parenthèses)');
  });
});
