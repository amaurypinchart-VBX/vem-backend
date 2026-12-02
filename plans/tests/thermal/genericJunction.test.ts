// Jonctions génériques (T16) : coupes 2D entre deux parois types quelconques, ψ en dimensions extérieures, fRsi,
// continuité de l'isolant et de l'étanchéité à l'air, raccords.
import { describe, expect, it } from 'vitest';
import type { Construction } from '../../src/thermal/core/types';
import { computeDetail } from '../../src/thermal/core/detail';
import { computeConstruction } from '../../src/thermal/core/layers';
import { constructionStack, genericJunction } from '../../src/thermal/core/genericJunction';
import type { GenericJunctionKind, GenericJunctionInput } from '../../src/thermal/core/genericJunction';
import { slabOnGround } from '../../src/thermal/core/iso13370';
import { seedLibrary } from '../../src/thermal/library/seed';
import { materialLookup } from '../../src/thermal/library/merge';

const lib = seedLibrary();
const look = materialLookup(lib);
const LOG = !!process.env.GENERIC_JUNCTION_LOG;

const wall = (key: string, layers: Construction['layers'], extra: Partial<Construction> = {}): Construction => ({ key, name: key, element: 'wall', layers, placement: 'drawn', ...extra });
const ETICS = wall('BETON-ITE', [
  { ref: { material: 'PLATRE-900' }, thickness: 12.5, role: 'finish' },
  { ref: { material: 'BETON-ARME-1' }, thickness: 200, role: 'structure' },
  { ref: { material: 'EPS-032' }, thickness: 160, role: 'insulation' },
]);
const ITI = wall('BETON-ITI', [
  { ref: { material: 'PLATRE-900' }, thickness: 12.5, role: 'finish' },
  { ref: { material: 'EPS-032' }, thickness: 100, role: 'insulation' },
  { ref: { material: 'BETON-ARME-1' }, thickness: 200, role: 'structure' },
]);
const KVH = lib.constructions.get('MUR-OSSATURE-KVH-120') as Construction;
const ROOF: Construction = {
  key: 'TOIT-BOIS',
  name: 'Toiture bois',
  element: 'roof',
  layers: [
    { ref: { material: 'PLATRE-900' }, thickness: 12.5, role: 'finish' },
    { ref: { material: 'PARE-VAPEUR' }, thickness: 0.2, role: 'vapour-barrier' },
    { ref: { material: 'LAINE-ROCHE-035' }, thickness: 200, role: 'insulation' },
    { ref: { material: 'OSB-650' }, thickness: 18, role: 'board' },
    { ref: { material: 'EPDM' }, thickness: 1.5, role: 'membrane' },
  ],
  framing: { material: 'BOIS-RESINEUX-500', width: 60, depth: 200, spacing: 600, layer: 2, name: 'Chevrons 60 × 200' },
  placement: 'drawn',
};
const SLAB: Construction = {
  key: 'DALLE',
  name: 'Dalle béton',
  element: 'floor',
  layers: [
    { ref: { material: 'LINOLEUM' }, thickness: 5, role: 'finish' },
    { ref: { material: 'BETON-ARME-1' }, thickness: 200, role: 'structure' },
  ],
  placement: 'drawn',
};
const GROUND: Construction = {
  key: 'DALLE-SOL',
  name: 'Dalle sur terre-plein',
  element: 'floor',
  layers: [
    { ref: { material: 'LINOLEUM' }, thickness: 5, role: 'finish' },
    { ref: { material: 'BETON-ARME-1' }, thickness: 150, role: 'structure' },
    { ref: { material: 'XPS-034' }, thickness: 100, role: 'insulation' },
  ],
  placement: 'drawn',
  below: 'ground',
};

function run(kind: GenericJunctionKind, inp: Omit<GenericJunctionInput, 'lib'>) {
  const g = genericJunction(kind, { ...inp, lib });
  const d = computeDetail(g.spec, look);
  if (LOG) console.log(kind, inp.wall.key, inp.other?.key ?? '', 'ψe', d.psiE?.toFixed(4), 'L2D', d.L2D.toFixed(4), 'fRsi', d.fRsi?.toFixed(3), 'U', g.u, g.continuity, g.raccords.map((r) => r.kind), d.missing, d.cells);
  return { g, d };
}

describe('jonctions génériques — angles', () => {
  it('angle sortant d’un mur homogène (béton + ITE) : U des flancs = U 1D, ψe < 0 en dimensions extérieures', () => {
    const { g, d } = run('corner-out', { wall: ETICS });
    expect(g.missing).toEqual([]);
    expect(d.missing).toEqual([]);
    const U1 = computeConstruction(ETICS, lib).U as number;
    expect(Math.abs((g.u.wall as number) - U1) / U1).toBeLessThan(0.01);
    expect(d.psiE).toBeLessThan(0);
    // ψ = L2D − U · (Le1 + Le2)
    const le = g.spec.flanks.reduce((s, f) => s + f.lengthExt / 1000, 0);
    expect(d.psiE as number).toBeCloseTo(d.L2D - (g.u.wall as number) * le, 9);
    expect(g.continuity.insulation).toBe('continuous');
  });
  it('mur à ossature KVH : angle sortant et angle rentrant calculés sans donnée manquante', () => {
    for (const kind of ['corner-out', 'corner-in'] as const) {
      const { g, d } = run(kind, { wall: KVH });
      expect(g.missing).toEqual([]);
      expect(d.missing).toEqual([]);
      expect(d.fRsi).toBeGreaterThan(0);
      expect(d.fRsi).toBeLessThanOrEqual(1);
      expect(g.spec.regions.some((r) => r.id.startsWith('fr-'))).toBe(true);
      expect(g.spec.display?.some((x) => x.style === 'outside')).toBe(true);
      expect(g.continuity.insulation).toBe('continuous');
    }
  });
});

describe('jonctions génériques — mur ↔ toiture / planchers', () => {
  it('mur KVH ↔ toiture bois : calculé, un raccord d’étanchéité à l’air (pare-vapeur du mur sur celui de la toiture)', () => {
    const { g, d } = run('wall-roof', { wall: KVH, other: ROOF });
    expect(g.missing).toEqual([]);
    expect(d.missing).toEqual([]);
    expect(d.fRsi).toBeGreaterThan(0);
    expect(d.fRsi).toBeLessThanOrEqual(1);
    expect(g.raccords.filter((r) => r.kind === 'airtight')).toHaveLength(1);
    expect(g.continuity.airtight).toBe('raccord');
    expect(g.continuity.insulation).toBe('continuous');
    expect(Number.isFinite(d.psiE)).toBe(true);
  });
  it('plancher intermédiaire : dalle traversante derrière une ITE ⇒ isolant continu, ψ faible ; ITI ⇒ isolant interrompu, ψ bien plus fort', () => {
    const ite = run('wall-intermediate', { wall: ETICS, other: SLAB, options: { slab: 'through' } });
    const iti = run('wall-intermediate', { wall: ITI, other: SLAB, options: { slab: 'through' } });
    expect(ite.g.missing).toEqual([]);
    expect(iti.g.missing).toEqual([]);
    expect(ite.g.continuity.insulation).toBe('continuous');
    expect(iti.g.continuity.insulation).toBe('interrupted');
    expect(iti.g.raccords.some((r) => r.kind === 'insulation-gap')).toBe(true);
    expect(ite.d.psiE as number).toBeLessThan(0.15);
    expect(iti.d.psiE as number).toBeGreaterThan(0.4);
    expect(iti.d.psiE as number).toBeGreaterThan(3 * Math.max(0.05, ite.d.psiE as number));
    // la dalle arrêtée derrière l'isolant intérieur : continu
    const inside = run('wall-intermediate', { wall: ITI, other: SLAB, options: { slab: 'inside' } });
    expect(inside.g.continuity.insulation).toBe('continuous');
    expect(inside.d.psiE as number).toBeLessThan(iti.d.psiE as number);
  });
  it('plancher sur terre-plein : sol dessiné, ψg fini avec Ug d’EN ISO 13370', () => {
    const Rf = 0.005 / 0.17 + 0.15 / 2.3 + 0.1 / 0.034;
    const Ug = slabOnGround({ area: 100, perimeter: 40, wallThickness: 0.37, Rf }).U;
    const { g, d } = run('wall-floor-ground', { wall: ETICS, other: GROUND, options: { ground: { Ug }, floorWidth: 5000 } });
    expect(g.missing).toEqual([]);
    expect(d.missing).toEqual([]);
    expect(g.spec.regions.some((r) => r.material === 'SOL')).toBe(true);
    expect(Number.isFinite(d.psiE)).toBe(true);
    expect(Math.abs(d.psiE as number)).toBeLessThan(2);
    expect(g.spec.note).toMatch(/ψg = L2D/);
    // sans Ug : manquant
    expect(genericJunction('wall-floor-ground', { wall: ETICS, other: GROUND, lib }).missing.join(' ')).toMatch(/13370/);
  });
  it('plancher sur l’air extérieur et sur vide sanitaire : calculés', () => {
    const FLOOR: Construction = { ...GROUND, key: 'PL-AIR', name: 'Plancher isolé dessous', below: 'air' };
    for (const kind of ['wall-floor-outside', 'wall-floor-crawl'] as const) {
      const { g, d } = run(kind, { wall: ETICS, other: FLOOR });
      expect(g.missing).toEqual([]);
      expect(d.missing).toEqual([]);
      expect(Number.isFinite(d.psiE)).toBe(true);
    }
  });
});

describe('jonctions génériques — fenêtres et poteaux', () => {
  it('tableau de fenêtre : ψ de pose plus faible quand le dormant est dans le plan de l’isolant', () => {
    const win = { depth: 70, frameWidth: 80, Uf: 1.3, Ug: 1.1 };
    const inIns = run('window-jamb', { wall: ETICS, options: { window: { ...win, position: 45 } } });
    const inner = run('window-jamb', { wall: ETICS, options: { window: { ...win, position: 'inner' } } });
    expect(inIns.g.missing).toEqual([]);
    expect(inIns.d.missing).toEqual([]);
    expect(inIns.g.continuity.insulation).toBe('continuous');
    expect(inner.g.continuity.insulation).toBe('interrupted');
    expect(inIns.d.psiE as number).toBeLessThan(inner.d.psiE as number);
    // béton = couche étanche à l'air du mur ⇒ raccord intérieur dormant ↔ béton, et raccord extérieur
    expect(inIns.g.raccords.map((r) => r.kind).sort()).toEqual(['airtight', 'wind']);
    for (const kind of ['window-head', 'window-sill'] as const) {
      const r = run(kind, { wall: KVH, options: { window: { ...win, position: 'middle' } } });
      expect(r.d.missing).toEqual([]);
      expect(Number.isFinite(r.d.psiE)).toBe(true);
      expect(r.g.raccords.some((x) => x.kind === 'airtight')).toBe(true);
    }
  });
  it('poteau acier dans un mur à ossature bois : ψ plus fort qu’un poteau bois', () => {
    // poteau sur toute l'épaisseur de la laine (120 mm)
    const steel = run('column-in-wall', { wall: KVH, options: { column: { material: 'ACIER', b: 100, h: 120, shape: 'tube', t: 5 } } });
    const wood = run('column-in-wall', { wall: KVH, options: { column: { material: 'BOIS-RESINEUX-500', b: 100, h: 120 } } });
    // poteau moins profond que l'isolant : il reste de la laine derrière, le crayon passe
    expect(run('column-in-wall', { wall: KVH, options: { column: { material: 'ACIER', b: 100, h: 100, shape: 'tube', t: 5 } } }).g.continuity.insulation).toBe('continuous');
    expect(steel.g.missing).toEqual([]);
    expect(steel.d.missing).toEqual([]);
    expect(steel.d.psiE as number).toBeGreaterThan(wood.d.psiE as number);
    expect(steel.g.continuity.insulation).toBe('interrupted');
    expect(wood.g.continuity.insulation).toBe('continuous');
    expect(genericJunction('column-in-wall', { wall: KVH, lib, options: { column: { material: 'ACIER', b: 100, h: 100, shape: 'H' } } }).missing.join(' ')).toMatch(/épaisseur/);
  });
});

describe('pile de couches', () => {
  it('rôles reconnus : isolant principal, étanchéité à l’air, pare-pluie, structure, bardage hors calcul', () => {
    const s = constructionStack(KVH, lib);
    expect(s.main?.material).toBe('LAINE-ROCHE-035');
    expect(s.airtight?.material).toBe('PARE-VAPEUR');
    expect(s.wind?.material).toBe('PARE-PLUIE');
    expect(s.framing?.f.material).toBe('BOIS-RESINEUX-500');
    expect(s.bands.filter((b) => !b.calc).map((b) => b.material)).toEqual(['BOIS-RESINEUX-500']);
    const c = constructionStack(ETICS, lib);
    expect(c.structure?.material).toBe('BETON-ARME-1');
    expect(c.airtight?.material).toBe('BETON-ARME-1');
    const flagged = constructionStack(wall('OSB', [{ ref: { material: 'OSB-650' }, thickness: 15, role: 'board', airtight: true } as Construction['layers'][number], { ref: { material: 'LAINE-ROCHE-035' }, thickness: 140, role: 'insulation' }]), lib);
    expect(flagged.airtight?.material).toBe('OSB-650');
  });
});
