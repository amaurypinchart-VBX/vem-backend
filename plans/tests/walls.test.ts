// Plans de fabrication des murs à ossature : lecture des pièces (analyze), types de murs identiques (group) et
// planches (sheets) sur des murs synthétiques dessinés pièce par pièce comme le modèle de Berne.
import { describe, expect, it } from 'vitest';
import type { ModulePlan, PieceInput, ScopeInput } from '../src/walls/analyze';
import { analyzeScope, baseName, dot3, kindHint } from '../src/walls/analyze';
import { boardJoints, cutList, groupWalls, materialTotals, positionsOf, sectionHeight, studAxes } from '../src/walls/group';
import { wallSheets } from '../src/walls/sheets';
import { assemblyBalloons } from '../src/sheets/balloons';
import type { Linework2D } from '../src/linework/types';
import { generateDrawingSet } from '../src/sheets/generate';
import { emptyTitleBlock } from '../src/sheets/types';
import type { TextItem, ViewportItem } from '../src/sheets/types';
import { DEFAULT_LINE_STYLE } from '../src/linework/types';
import type { SceneIndex } from '../src/core/types';

let seq = 0;

interface Place {
  /** origine en plan (x, z monde) du coin u = 0, w = 0 */
  x: number;
  z: number;
  /** angle de l'axe u en plan (rad) */
  angle: number;
  /** image miroir du mur de cette longueur (u → L − u) */
  mirrorL?: number;
}

/** Boîte (u, v, w) du repère local d'un mur → 8 sommets monde (Y en haut). */
function box(name: string, p: Place, u: [number, number], v: [number, number], w: [number, number], materials?: string[]): PieceInput {
  const c = Math.cos(p.angle);
  const s = Math.sin(p.angle);
  const pts: number[] = [];
  const us = p.mirrorL ? u.map((x) => p.mirrorL! - x) : u;
  for (const uu of us) for (const vv of v) for (const ww of w) pts.push(p.x + uu * c - ww * s, vv, p.z + uu * s + ww * c);
  return { nodeId: `n${++seq}`, name, points: pts, ...(materials ? { materials } : {}) };
}

interface FrameOpts {
  L: number;
  H?: number;
  /** montants : axes depuis u = 0 (sinon tous les 600 mm) */
  studs?: number[];
  /** ouverture de porte [u0, u1] (montants doublés, linteau) */
  door?: [number, number];
  /** parement côté w+ (panneaux MDF 16 mm sur membrane) */
  boards?: boolean;
  /** parement côté w− aussi (cloison) */
  boardsBack?: boolean;
  depth?: number;
}

/** Pièces d'un mur à ossature : lisses, montants, entretoises, isolant, membrane, panneaux. */
function frame(p: Place, o: FrameOpts): PieceInput[] {
  const H = o.H ?? 2700;
  const T = o.depth ?? 140;
  const out: PieceInput[] = [];
  out.push(box('Lisse', p, [0, o.L], [0, 38], [0, T]));
  out.push(box('Lisse', p, [0, o.L], [H - 38, H], [0, T]));
  const axes = o.studs ?? [...Array.from({ length: Math.floor((o.L - 38) / 600) + 1 }, (_, i) => 19 + i * 600), o.L - 19];
  const studs = [...new Set(axes.map((a) => Math.round(a)))].sort((a, b) => a - b);
  for (const a of studs) {
    if (o.door && a > o.door[0] && a < o.door[1]) continue;
    out.push(box('Montant_38x140', p, [a - 19, a + 19], [38, H - 38], [0, T]));
  }
  if (o.door) {
    out.push(box('Montant_38x140', p, [o.door[0] - 38, o.door[0]], [38, H - 38], [0, T]));
    out.push(box('Montant_38x140', p, [o.door[1], o.door[1] + 38], [38, H - 38], [0, T]));
    out.push(box('Linteau_ouverture', p, [o.door[0], o.door[1]], [2100, 2138], [0, T]));
  }
  // entretoises à mi-hauteur dans chaque travée, isolant au-dessus et en dessous
  const bays = studs.filter((a) => !(o.door && a > o.door[0] && a < o.door[1]));
  for (let i = 0; i + 1 < bays.length; i++) {
    const a = bays[i] + 19;
    const b = bays[i + 1] - 19;
    if (b - a < 50 || (o.door && a >= o.door[0] - 40 && b <= o.door[1] + 40)) continue;
    out.push(box('Entretoise_decalee', p, [a, b], [1300, 1338], [0, T]));
    out.push(box('Laine_roche_decoupe', p, [a, b], [38, 1300], [0, T]));
    out.push(box('Laine_roche_decoupe', p, [a, b], [1338, H - 38], [0, T]));
  }
  if (o.boards) {
    out.push(box('Voile_air_vapeur', p, [0, o.L], [0, H], [T, T + 0.6]));
    for (let u = 0; u < o.L; u += 1220) out.push(box('MDF_HPL_chants_blancs', p, [u, Math.min(o.L, u + 1220)], [0, H], [T + 0.6, T + 16.6]));
  }
  if (o.boardsBack) for (let u = 0; u < o.L; u += 1220) out.push(box('MDF_HPL_chants_blancs', p, [u, Math.min(o.L, u + 1220)], [0, H], [-16, 0]));
  return out;
}

function scope(name: string, pieces: PieceInput[], module?: ModulePlan): ScopeInput {
  return { id: `g${++seq}`, name, path: `ENVELOPPE / ${name}`, moduleId: module?.id ?? null, ...(module ? { module } : {}), pieces };
}

/** Viewbox 5900 × 2500 dont le côté long sud (z = 0) porte le mur, intérieur vers z+. */
const box5900 = (id: string, x: number): ModulePlan => ({ id, center: [x + 2950, 1250], axis: [1, 0], halfLong: 2950, halfShort: 1250 });

describe('nature des pièces', () => {
  it('lit les noms et la matière', () => {
    expect(kindHint('Montant_38x140')).toBe('stud');
    expect(kindHint('Lisse')).toBe('plate');
    expect(kindHint('Entretoise_decalee')).toBe('nogging');
    expect(kindHint('Voile_air_vapeur_a_dimensionner')).toBe('membrane');
    expect(kindHint('Lattage_horizontal_vide_technique_38')).toBe('batten');
    expect(kindHint('Lame_verticale')).toBe('board');
    expect(kindHint('Objet', ['BERN_laine'])).toBe('insulation');
    expect(kindHint('Objet')).toBeNull();
  });

  it('enlève le numéro de copie, pas les dimensions', () => {
    expect(baseName('MDF_HPL_chants_blancs_3')).toBe('MDF_HPL_chants_blancs');
    expect(baseName('Lisse#12')).toBe('Lisse');
    expect(baseName('Montant_38x140')).toBe('Montant_38x140');
  });
});

describe('analyse d’un mur', () => {
  it('trouve le mur, son repère et la nature de chaque pièce', () => {
    const p: Place = { x: 0, z: 0, angle: 0 };
    const r = analyzeScope(scope('VB20', frame(p, { L: 2500, boards: true }), box5900('VBX-01', 0)));
    expect(r.walls).toHaveLength(1);
    expect(r.unassigned).toHaveLength(0);
    const w = r.walls[0];
    expect(w.L).toBeCloseTo(2500, 0);
    expect(w.H).toBeCloseTo(2700, 0);
    expect(w.T).toBeCloseTo(156.6, 0);
    // façade : w vers l'intérieur de la Viewbox (z+), le parement est donc côté vu
    expect(w.facing).toBe('inside');
    expect(dot3(w.w, [0, 0, 1])).toBeGreaterThan(0.99);
    expect(w.frame.w1 - w.frame.w0).toBeCloseTo(140, 0);
    const count = (k: string) => w.pieces.filter((x) => x.kind === k).length;
    expect(count('stud')).toBe(6);
    expect(count('plate')).toBe(2);
    // dernière travée de 24 mm : ni entretoise ni isolant
    expect(count('nogging')).toBe(4);
    expect(count('insulation')).toBe(8);
    expect(count('membrane')).toBe(1);
    expect(count('board')).toBe(3);
    expect(studAxes(w).map(Math.round)).toEqual([19, 619, 1219, 1819, 2419, 2481]);
    // coupe horizontale hors des lisses et entretoises
    const h = sectionHeight(w);
    expect(h > 1338 && h < 2662).toBe(true);
  });

  it('mur tourné en plan : même mur dans son propre repère', () => {
    const a = analyzeScope(scope('A', frame({ x: 0, z: 0, angle: 0 }, { L: 2500 }))).walls[0];
    const b = analyzeScope(scope('B', frame({ x: 4000, z: 900, angle: 0.6 }, { L: 2500 }))).walls[0];
    expect(b.L).toBeCloseTo(a.L, 0);
    expect(b.T).toBeCloseTo(a.T, 0);
    expect(groupWalls([a, b])).toHaveLength(1);
  });

  it('cabines : plusieurs murs dans un même groupe', () => {
    const pieces = [...frame({ x: 0, z: 0, angle: 0 }, { L: 1200, boardsBack: true }), ...frame({ x: 0, z: 1500, angle: 0 }, { L: 1200, boardsBack: true }), ...frame({ x: 1300, z: 0, angle: Math.PI / 2 }, { L: 1500, boardsBack: true })];
    const r = analyzeScope(scope('Cabines', pieces));
    expect(r.walls).toHaveLength(3);
    expect(r.walls.every((w) => w.facing === 'unknown')).toBe(true);
    expect(r.unassigned).toHaveLength(0);
  });
});

describe('types de murs identiques', () => {
  // montants qui ne sont pas symétriques : 19, 619, 1219, 1819, 2419, 2481 → le miroir commence par une travée courte
  const facade = (id: string, x: number) => analyzeScope(scope(id, frame({ x, z: 0, angle: 0 }, { L: 2500, boards: true }), box5900(`VBX-${id}`, x))).walls[0];
  const mirrored = (id: string, x: number) => analyzeScope(scope(id, frame({ x, z: 0, angle: 0, mirrorL: 2500 }, { L: 2500, boards: true }), box5900(`VBX-${id}`, x))).walls[0];

  it('regroupe les murs pareils, compte les miroirs à part et sépare les autres tailles', () => {
    const walls = [facade('1', 0), facade('2', 6000), facade('3', 12000), mirrored('4', 18000), analyzeScope(scope('5', frame({ x: 30000, z: 0, angle: 0 }, { L: 1600, boards: true }), box5900('VBX-5', 30000))).walls[0]];
    const types = groupWalls(walls);
    expect(types.map((t) => t.instances.length)).toEqual([4, 1]);
    expect(types[0].mark).toBe('W1');
    expect(types[0].instances.filter((i) => i.mirrored)).toHaveLength(1);
    expect(types[1].rep.L).toBeCloseTo(1600, 0);
  });

  it('une façade n’est jamais retournée (couches côté intérieur), une cloison oui', () => {
    // même ossature, parement de l'autre côté : façade (intérieur connu) ≠ ; cloison sans Viewbox = même mur vu de l'autre côté
    const front = analyzeScope(scope('F', frame({ x: 0, z: 0, angle: 0 }, { L: 2500, boards: true }), box5900('VBX-1', 0))).walls[0];
    const back = analyzeScope(scope('B', frame({ x: 0, z: 0, angle: 0 }, { L: 2500, boardsBack: true }), box5900('VBX-1', 0))).walls[0];
    expect(groupWalls([front, back])).toHaveLength(2);
    const p1 = analyzeScope(scope('P1', frame({ x: 50000, z: 0, angle: 0 }, { L: 2500, boardsBack: true }))).walls[0];
    const p2 = analyzeScope(scope('P2', frame({ x: 50000, z: 4000, angle: Math.PI }, { L: 2500, boardsBack: true }))).walls[0];
    expect(groupWalls([p1, p2])).toHaveLength(1);
  });

  it('une porte décalée fait un autre type', () => {
    const a = analyzeScope(scope('A', frame({ x: 0, z: 0, angle: 0 }, { L: 2500, door: [600, 1500] }))).walls[0];
    const b = analyzeScope(scope('B', frame({ x: 0, z: 3000, angle: 0 }, { L: 2500, door: [700, 1600] }))).walls[0];
    expect(a.pieces.some((p) => p.kind === 'lintel')).toBe(true);
    expect(groupWalls([a, b])).toHaveLength(2);
  });
});

describe('liste de débit et quantités', () => {
  const w = analyzeScope(scope('VB20', frame({ x: 0, z: 0, angle: 0 }, { L: 2500, boards: true }), box5900('VBX-01', 0))).walls[0];

  it('regroupe les pièces identiques, l’isolant par épaisseur', () => {
    const rows = cutList(w);
    const studs = rows.find((r) => r.kind === 'stud')!;
    expect(studs).toMatchObject({ pos: 1, section: '38 × 140', size: '2 624', qty: 6, name: 'Montant_38x140' });
    const ins = rows.filter((r) => r.kind === 'insulation');
    expect(ins).toHaveLength(1);
    expect(ins[0].qty).toBe(8);
    expect(ins[0].size).toMatch(/^cut to fit, \d+\.\d\d m²$/);
    // chaque pièce a sa position
    const pos = positionsOf(w);
    expect(w.pieces.every((p) => pos.has(p.nodeId))).toBe(true);
  });

  it('totaux pour la commande : bois au mètre, panneaux et isolant au m²', () => {
    const types = groupWalls([w]);
    types[0].instances.push({ wall: w, mirrored: false });
    const totals = materialTotals(types);
    const studs = totals.find((t) => t.kind === 'stud')!;
    expect(studs.pieces).toBe(12);
    expect(studs.metres).toBeCloseTo((12 * 2624) / 1000, 1);
    const ins = totals.find((t) => t.kind === 'insulation')!;
    expect(ins.area).toBeGreaterThan(10);
    expect(ins.metres).toBeUndefined();
  });

  it('joints des panneaux : quelques mm d’écart = un seul joint', () => {
    expect(boardJoints(w, 'a').us.map(Math.round)).toEqual([0, 1220, 2440, 2500]);
    const gap = analyzeScope(
      scope('G', [...frame({ x: 0, z: 0, angle: 0 }, { L: 2500 }), box('MDF_a', { x: 0, z: 0, angle: 0 }, [0, 1219], [0, 2700], [140, 156]), box('MDF_b', { x: 0, z: 0, angle: 0 }, [1222, 2500], [0, 2700], [140, 156])]),
    ).walls[0];
    const side = gap.pieces.find((p) => p.kind === 'board')!.w0 > gap.frame.w0 ? 'a' : 'b';
    expect(boardJoints(gap, side).us.length).toBe(3);
  });
});

describe('planches', () => {
  const walls = [0, 6000, 12000].map((x, i) => analyzeScope(scope(`VB${i}`, frame({ x, z: 0, angle: 0 }, { L: 2500, boards: true }), box5900(`VBX-0${i + 1}`, x))).walls[0]);
  walls.push(analyzeScope(scope('Refend', frame({ x: 0, z: 2000, angle: 0 }, { L: 5600, boardsBack: true, boards: true }))).walls[0]);
  const types = groupWalls(walls);

  it('repérage, quantités, une planche par type', () => {
    expect(types).toHaveLength(2);
    const r = wallSheets(types, { paper: 'A1', modelKey: 'm', style: DEFAULT_LINE_STYLE, moduleLabels: { 'VBX-01': 'VBX-1' } });
    expect(r.sheets.map((s) => s.title)).toEqual(['Walls - Schedule', 'Walls - Material totals', 'Walls - W1 - 2 500 × 2 700 × 157', 'Walls - W2 - 5 600 × 2 700 × 173']);
    expect(r.sheets.every((s) => s.role === 'walls')).toBe(true);
    // plan de repérage : repères W1 (×3) et W2 sur le plan
    const plan = r.sheets[0].items.find((i): i is ViewportItem => i.type === 'viewport')!;
    expect(plan.wallView?.kind).toBe('plan');
    expect(plan.wallView?.marks?.map((m) => m.text).sort()).toEqual(['W1', 'W1', 'W1', 'W2']);
    // planche de type : ossature + coupe à la même échelle, parements avec bulles posées sur les pièces
    const vps = r.sheets[2].items.filter((i): i is ViewportItem => i.type === 'viewport');
    expect(vps.map((v) => v.wallView?.kind)).toEqual(['framing', 'section', 'boards']);
    expect(vps.filter((v) => v.wallView?.common)).toHaveLength(2);
    const framing = vps[0];
    expect(framing.assembly?.parts.length).toBeGreaterThan(10);
    expect(framing.assembly?.parts.every((p) => p.at?.length === 5)).toBe(true);
    expect(framing.assembly?.parts.filter((p) => p.inside).length).toBe(4);
    // une seule face de parement sur une façade : la place libre prend l'image 3D
    expect(r.sheets[2].items.some((i) => i.type === 'image3d')).toBe(true);
    expect(r.captures).toHaveLength(1);
    // cloison : parements des deux côtés, pas d'image
    expect(r.sheets[3].items.filter((i): i is ViewportItem => i.type === 'viewport').map((v) => v.wallView?.kind)).toEqual(['framing', 'section', 'boards', 'boards']);
    const texts = r.sheets[2].items.filter((i): i is TextItem => i.type === 'text').map((t) => t.text);
    expect(texts.filter((t) => t.includes('QTY') || t.includes('VBX-'))).toEqual(['W1  ·  QTY 3', 'VBX-1 · ENVELOPPE / VB0, VBX-02 · ENVELOPPE / VB1, VBX-03 · ENVELOPPE / VB2']);
    expect(r.dimensioned.length).toBe(1 + 3 + 4);
  });

  it('série WA dans un jeu de plans', () => {
    const index = { modules: [], nodes: [], levels: [], warnings: [], accessories: [], commonIds: [], unclassified: [] } as unknown as SceneIndex;
    const g = generateDrawingSet(
      { modules: [], kinds: ['walls'], paper: 'A1', style: DEFAULT_LINE_STYLE, title: 'Murs', walls: { types } },
      { index, projectId: 'p', modelVersionId: null, modelKey: 'm', titleBlock: emptyTitleBlock() },
    );
    expect(g.set.sheets.map((s) => s.number)).toEqual(['WA.1', 'WA.2', 'WA.3', 'WA.4']);
    // la colonne « Sheet » du tableau des types renvoie aux planches
    const sched = g.set.sheets[0].items.filter((i): i is TextItem => i.type === 'text').map((t) => t.text);
    expect(sched).toContain('WA.3');
    expect(sched).toContain('WA.4');
  });

  it('sans mur : aucune planche', () => {
    expect(wallSheets([], { paper: 'A1', modelKey: 'm', style: DEFAULT_LINE_STYLE }).sheets).toHaveLength(0);
  });
});


describe('bulles posées depuis les pièces', () => {
  it('entretoise large : bulle dans la travée ; trop courte : autour du dessin ; une fois par planche', () => {
    const basis = { right: [1, 0, 0] as [number, number, number], up: [0, 1, 0] as [number, number, number], toward: [0, 0, 1] as [number, number, number] };
    const along = (u0: number, u1: number, v: number) => [0.15, 0.3, 0.5, 0.7, 0.85].map((f) => [u0 + (u1 - u0) * f, v, 140] as [number, number, number]);
    const vp = {
      id: 'v',
      type: 'viewport',
      rect: { x: 0, y: 0, w: 300, h: 200 },
      assembly: {
        parts: [
          { nodeId: 'a', mark: '3', at: along(38, 600, 1319), inside: true },
          { nodeId: 'b', mark: '4', at: along(600, 640, 1319), inside: true },
          { nodeId: 'c', mark: '1', at: [[19, 300, 140], [19, 1350, 140], [19, 2400, 140]] as Array<[number, number, number]> },
        ],
      },
    } as unknown as ViewportItem;
    const lw = { boundsMm: { minX: 0, minY: 0, maxX: 2500, maxY: 2700 }, layers: [] } as unknown as Linework2D;
    const taken = new Set<string>();
    const scene = { look: { byId: new Map() }, index: { nodes: [] } } as never;
    const fit = { scale: 20, center: [1250, 1350] as [number, number] };
    const margins = { top: 10, bottom: 10, left: 10, right: 10 };
    const labels = assemblyBalloons(vp, lw, basis, scene, fit, margins, taken);
    expect(labels.map((l) => l.text).sort()).toEqual(['1', '3', '4']);
    const b3 = labels.find((l) => l.text === '3')!;
    // dans la travée, juste au-dessus de l'entretoise (papier : y vers le bas)
    const nogY = 100 - (1319 - 1350) / 20;
    expect(b3.textPos.y).toBeLessThan(nogY);
    expect(nogY - b3.textPos.y).toBeLessThan(10);
    expect(b3.textPos.x).toBeCloseTo(150 + (319 - 1250) / 20, 0);
    // 40 mm à 1:20 = 2 mm : la bulle ne tient pas, elle part sur le pourtour du dessin
    const b4 = labels.find((l) => l.text === '4')!;
    const inDrawing = (x: number, y: number) => x > 150 - 62.5 && x < 150 + 62.5 && y > 100 - 67.5 && y < 100 + 67.5;
    expect(inDrawing(b4.textPos.x, b4.textPos.y)).toBe(false);
    // une deuxième vue de la même planche ne repose pas ces repères
    expect(assemblyBalloons(vp, lw, basis, scene, fit, margins, taken)).toHaveLength(0);
  });
});
