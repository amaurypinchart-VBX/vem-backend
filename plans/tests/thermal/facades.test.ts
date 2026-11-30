// Façades (A. Pinchart 30.11.2026 : « qu'on voie les murs ou les fenêtres, ou les endroits ouverts, ou les endroits
// murs avec une fenêtre dedans, ou des fenêtres complètes ») : chaque côté de box découpé en parties, façades = côtés
// alignés, dessin des élévations et du plan (écran et rapport FR / EN / DE).
import { describe, expect, it } from 'vitest';
import type { NodeInfo, SceneIndex } from '../../src/core/types';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import type { FacadePart } from '../../src/thermal/core/envelope';
import { FACADE_LABELS, facadeRuns, facadeStrips, facadesSvg } from '../../src/thermal/report/facades';

const cat = new Map(SEED_CATALOGUE.map((c) => [c.ref, c]));
function box(id: string, x: number, z: number, y = 0) {
  return { id, y, frame: makeModuleFrame(id, { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [x, y, z] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]) };
}
let seq = 0;
const item = (moduleId: string, category: string, bbox: [number, number, number, number, number, number]): NodeInfo => ({
  id: `n${++seq}`,
  name: category,
  parentId: null,
  kind: 'group',
  role: 'item',
  category,
  categorySource: 'manifest',
  moduleId,
  assignment: 'hierarchy',
  level: 0,
  bboxMm: bbox,
  triangles: 10,
});
function envOf(boxes: ReturnType<typeof box>[], extra: NodeInfo[] = [], unheated?: Set<string>) {
  const frames = new Map<string, ModuleFrame>(boxes.map((b) => [b.id, b.frame]));
  const index = {
    modules: boxes.map((b) => ({ id: b.id, nodeId: b.id, name: b.id, level: b.y > 0 ? 1 : 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' })),
    nodes: extra,
    levels: [],
  } as unknown as SceneIndex;
  const t = buildTopology({ index, frames, catalogue: cat });
  const span = new Map(extra.map((n) => [n.id, [n.bboxMm![1], n.bboxMm![4]] as [number, number]]));
  return buildEnvelope(t, { elementHeight: (id) => (span.has(id) ? span.get(id)![1] - span.get(id)![0] : undefined), elementSpan: (id) => span.get(id), unheated });
}
const kinds = (ps: FacadePart[]) => ps.map((p) => p.kind);

describe('parties d’une façade', () => {
  const door = item('VBX-01', 'PORTE-SIMPLE', [1000, 0, -40, 2000, 2200, 40]);
  const full = item('VBX-01', 'VITRE-10', [2100, 0, -40, 3100, 3080, 40]);
  const win = item('VBX-01', 'VITRE-10', [3300, 900, -40, 4200, 2100, 40]);
  const wall = item('VBX-01', 'MUR-LEGER', [4300, 0, -40, 5400, 3080, 40]);
  const env = envOf([box('VBX-01', 0, 0)], [door, full, win, wall]);
  const front = env.facades.find((f) => f.parts.some((p) => p.kind === 'porte'))!;

  it('porte, vitrage toute hauteur, mur avec fenêtre, mur, et le reste ouvert — sans chevauchement, tout le côté', () => {
    expect(env.facades).toHaveLength(4);
    const seqK = kinds(front.parts);
    expect(seqK.filter((k) => k !== 'ouvert')).toEqual(['porte', 'vitre', 'fenetre', 'mur']);
    expect(seqK[0]).toBe('ouvert');
    expect(seqK[seqK.length - 1]).toBe('ouvert');
    for (let i = 1; i < front.parts.length; i++) expect(front.parts[i].start).toBeGreaterThanOrEqual(front.parts[i - 1].end - 1e-6);
    const covered = front.parts.reduce((s, p) => s + p.end - p.start, 0);
    expect(covered).toBeGreaterThan(front.length - 300); // petits jeux entre éléments
    const w = front.parts.find((p) => p.kind === 'fenetre')!;
    expect([w.z0, w.z1]).toEqual([900, 2100]);
    expect(front.parts.find((p) => p.kind === 'porte')!.z1).toBe(2200);
    // les trois autres côtés : rien dans le modèle
    for (const f of env.facades.filter((x) => x !== front)) expect(kinds(f.parts)).toEqual(['ouvert']);
  });

  it('un vitrage posé sur un mur du modèle = mur avec fenêtre, même s’il est haut', () => {
    const e = envOf([box('VBX-01', 0, 0)], [item('VBX-01', 'MUR-LEGER', [0, 0, -40, 2000, 3080, 40]), item('VBX-01', 'VITRE-10', [500, 0, -40, 1500, 3000, 40])]);
    const f = e.facades.find((x) => x.parts.some((p) => p.kind !== 'ouvert'))!;
    expect(kinds(f.parts).filter((k) => k !== 'ouvert')).toEqual(['mur', 'fenetre', 'mur']);
  });

  it('contre une autre box : partie « box » (non chauffée signalée), côté tout contre une box chauffée = pas de façade', () => {
    const e = envOf([box('VBX-01', 0, 0), box('VBX-02', 0, 2520)]);
    expect(e.facades).toHaveLength(6); // 2 grands côtés dehors + 4 petits
    expect(e.facades.every((f) => f.parts.every((p) => p.kind !== 'box'))).toBe(true);
    const n = envOf([box('VBX-01', 0, 0), box('VBX-02', 0, 2520)], [], new Set(['VBX-02']));
    const shared = n.facades.find((f) => f.parts.some((p) => p.kind === 'box'))!;
    expect(shared.moduleId).toBe('VBX-01');
    expect(shared.parts.find((p) => p.kind === 'box')).toMatchObject({ other: 'VBX-02', unheated: true });
    // décalée : la partie contre l'autre box et le reste ouvert
    const off = envOf([box('VBX-01', 0, 0), box('VBX-02', 3000, 2520)]);
    const half = off.facades.filter((f) => f.parts.some((p) => p.kind === 'box'));
    expect(half).toHaveLength(2);
    for (const f of half) expect(new Set(kinds(f.parts))).toEqual(new Set(['box', 'ouvert']));
  });
});

describe('façades alignées et dessin', () => {
  it('rangée de 4 box : 4 façades (2 longues de 4 côtés, 2 bouts), lettres dans l’ordre du tour', () => {
    const e = envOf([0, 1, 2, 3].map((i) => box(`VBX-0${i + 1}`, 0, i * 2520)));
    const runs = facadeRuns(e.facades);
    expect(runs).toHaveLength(4);
    expect(runs.map((r) => r.letter)).toEqual(['A', 'B', 'C', 'D']);
    const long = runs.filter((r) => r.modules.length === 4);
    expect(long).toHaveLength(2);
    for (const r of long) expect(r.length).toBeCloseTo(4 * 2500 + 3 * 20, 0);
    // A = en bas du plan (normale vers +z)
    expect(runs[0].normal[1]).toBeCloseTo(1, 6);
    // bandes du plan : une par partie hors « box », dehors
    const strips = facadeStrips(e.facades, 150);
    expect(strips.length).toBe(e.facades.reduce((s, f) => s + f.parts.length, 0));
  });

  it('deux niveaux : une seule élévation par ligne, box du haut au-dessus', () => {
    const e = envOf([box('VBX-01', 0, 0), box('VBX-02', 0, 0, 3080)]);
    const runs = facadeRuns(e.facades);
    expect(runs).toHaveLength(4);
    for (const r of runs) {
      expect(r.boxes).toHaveLength(2);
      expect(r.yMax - r.yMin).toBeCloseTo(6160, 0);
    }
  });

  it('élévations FR / EN / DE : titres, légende des parties présentes, hauteur rendue', () => {
    const e = envOf([box('VBX-01', 0, 0)], [item('VBX-01', 'PORTE-SIMPLE', [1000, 0, -40, 2000, 2200, 40]), item('VBX-01', 'VITRE-10', [3300, 900, -40, 4200, 2100, 40])]);
    const runs = facadeRuns(e.facades);
    for (const lang of ['fr', 'en', 'de'] as const) {
      const d = facadesSvg(runs, { x: 0, y: 0, w: 175 }, lang, { maxScale: 1 / 75, text: 2.3 });
      expect(d.height).toBeGreaterThan(20);
      const L = FACADE_LABELS[lang];
      expect(d.svg).toContain(L.title('A', 'VBX-01').split(' — ')[0]);
      for (const k of ['porte', 'fenetre', 'ouvert'] as const) expect(d.svg).toContain(L.kinds[k].replace(/’/g, '’'));
      expect(d.svg).not.toContain(L.kinds.vitre);
    }
  });
});
