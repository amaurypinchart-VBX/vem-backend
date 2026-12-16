// Lot 2 (16.12.2026) — registre des faces, baies, limites de l'enveloppe. Valeurs « essai » = entrées synthétiques.
import { describe, expect, it } from 'vitest';
import { adjacentB, checkOpenings, registerTotals } from '../../src/thermal/core/faceRegister';
import type { FaceRow } from '../../src/thermal/core/faceRegister';
import type { Contribution } from '../../src/thermal/core/contributions';
import { balanceOf, genericContributions } from '../../src/thermal/core/contributions';
import { defaultGenericSettings, runGenericStudy } from '../../src/thermal/core/genericStudy';
import type { GenericStudySettings } from '../../src/thermal/core/genericStudy';
import { rectOutline } from '../../src/thermal/core/genericBuilding';
import { seedLibrary } from '../../src/thermal/library/seed';
import type { SceneIndex } from '../../src/core/types';
import type { ModuleFrame, Vec3 } from '../../src/core/views';
import { makeModuleFrame } from '../../src/core/views';
import { buildTopology } from '../../src/loading/topology/build';
import { SEED_CATALOGUE } from '../../src/loading/library/catalogue';
import { buildEnvelope } from '../../src/thermal/core/envelope';
import { defaultSettings, runThermalStudy } from '../../src/thermal/core/study';

const lib = seedLibrary();
const c = (x: Partial<Contribution> & Pick<Contribution, 'id' | 'family'>): Contribution => ({ label: x.id, multiplicity: 1, b: 1, adjacent: 'exterieur', convention: 'exterieure', method: 'essai', state: 'computed', flags: [], ...x });

describe('registre des faces (pur)', () => {
  it('essai : mur 100 m², baie 10 m², U 0,25, Uw 1,25 → 35 W/K, surface brute 100 m²', () => {
    const face: FaceRow = { id: 'F1', element: 'wall', label: 'F1', gross: 100, openings: 10, net: 90, adjacent: 'exterieur', b: 1, party: false, source: 'saisie', openingsState: 'entered' };
    const t = registerTotals([face]);
    expect(t.gross).toBe(100);
    expect(t.net).toBe(90);
    expect(t.reference).toBe(100);
    const bal = balanceOf([c({ id: 'mur', family: 'surface', qty: face.net, coef: 0.25 }), c({ id: 'baie', family: 'surface', qty: face.openings, coef: 1.25, kind: 'glazing' })]);
    expect(bal.H).toBeCloseTo(35, 12);
    expect(bal.area).toBeCloseTo(100, 12);
    expect(bal.Umean).toBeCloseTo(0.35, 12);
  });
  it('baies refusées : hors du mur, chevauchement, surface dépassée — la première venue garde sa place', () => {
    // mur 5 000 × 3 000 mm
    expect(checkOpenings(5000, 3000, [{ id: 'A', w: 6000, h: 1000, count: 1 }])).toEqual([expect.objectContaining({ id: 'A', kind: 'out-of-support' })]);
    expect(checkOpenings(5000, 3000, [{ id: 'A', w: 1000, h: 3500, count: 1 }])[0].kind).toBe('out-of-support');
    expect(checkOpenings(5000, 3000, [{ id: 'A', x: 4500, y: 0, w: 1000, h: 2000, count: 1 }])[0].kind).toBe('out-of-support');
    expect(checkOpenings(5000, 3000, [{ id: 'A', x: 0, y: 1500, w: 1000, h: 2000, count: 1 }])[0].kind).toBe('out-of-support');
    const ov = checkOpenings(5000, 3000, [
      { id: 'A', x: 0, y: 0, w: 2000, h: 2000, count: 1 },
      { id: 'B', x: 1500, y: 500, w: 1000, h: 1000, count: 1 },
      { id: 'C', x: 2000, y: 0, w: 1000, h: 2000, count: 1 }, // bord commun avec A : pas un chevauchement
    ]);
    expect(ov).toEqual([expect.objectContaining({ id: 'B', kind: 'overlap', text: 'B : chevauche A' })]);
    // répétée : 3 × 1 200 depuis x 1 500 = 5 100 > 5 000
    expect(checkOpenings(5000, 3000, [{ id: 'A', x: 1500, y: 0, w: 1200, h: 1000, count: 3 }])[0].kind).toBe('out-of-support');
    // sans position : place totale
    expect(checkOpenings(5000, 3000, [{ id: 'A', w: 5000, h: 2000, count: 1 }, { id: 'B', w: 5000, h: 1500, count: 1 }])).toEqual([expect.objectContaining({ id: 'B', kind: 'overflow' })]);
    expect(checkOpenings(5000, 3000, [{ id: 'A', w: 2500, h: 3000, count: 2 }])).toEqual([]);
  });
  it('facteur b : bâtiment chauffé à la même consigne ⇒ 0 ; local non chauffé sans b ⇒ manquant, jamais supposé', () => {
    expect(adjacentB({ kind: 'batiment-chauffe', theta: 20 }, 20, -8)).toMatchObject({ b: 0, party: true });
    expect(adjacentB({ kind: 'batiment-chauffe', theta: 22 }, 20, -8).b).toBe(0);
    expect(adjacentB({ kind: 'batiment-chauffe', theta: 13 }, 20, -8).b).toBeCloseTo(7 / 28, 12);
    expect(adjacentB({ kind: 'local-non-chauffe' }, 20, -8)).toMatchObject({ missing: true });
    expect(adjacentB({ kind: 'local-non-chauffe', b: 0.6, source: 'essai' }, 20, -8)).toMatchObject({ b: 0.6, party: false });
    expect(adjacentB(undefined, 20, -8)).toEqual({ b: 1, party: false });
  });
});

function hall25(): GenericStudySettings {
  const s = defaultGenericSettings();
  // 25 × 1 m, 4 m de haut : le côté L0:0 fait 100 m² brut
  s.building.levels = [{ id: 'N0', name: 'RdC', outline: rectOutline(25000, 1000), height: 4000, use: 'bureau' }];
  s.building.openings = [{ id: 'B1', edge: 'L0:0', kind: 'window', w: 2500, h: 4000, count: 1, Uw: 1.25 }];
  return s;
}

describe('bâtiment saisi : registre, baies, mitoyen', () => {
  it('surface brute 100 m², baie 10 m², net 90 m² ; la baie compte Uw × A', () => {
    const r = runGenericStudy(hall25(), lib, { fast: true });
    const f = r.faces.find((x) => x.label === 'L0:0')!;
    expect(f.gross).toBeCloseTo(100, 9);
    expect(f.openings).toBeCloseTo(10, 9);
    expect(f.net).toBeCloseTo(90, 9);
    expect(f.openingsState).toBe('entered');
    expect(r.surfaces.find((x) => x.element === 'window')?.H).toBeCloseTo(12.5, 12);
    expect(r.env.refused).toEqual([]);
  });
  it('une baie qui sort du mur ou en chevauche une autre est refusée : ni soustraite ni comptée, étude incomplète', () => {
    const s = hall25();
    s.building.openings = [
      { id: 'B1', edge: 'L0:0', kind: 'window', w: 2500, h: 2000, count: 1, Uw: 1.25, x: 0, y: 0 },
      { id: 'B2', edge: 'L0:0', kind: 'window', w: 2500, h: 2000, count: 1, Uw: 1.25, x: 1000, y: 1000 },
      { id: 'B3', edge: 'L0:1', kind: 'door', w: 1200, h: 2100, count: 1, Uw: 1.4 }, // côté de 1 m
    ];
    const r = runGenericStudy(s, lib, { fast: true });
    expect(r.env.refused.map((x) => [x.id, x.kind])).toEqual([
      ['B2', 'overlap'],
      ['B3', 'out-of-support'],
    ]);
    expect(r.faces.find((x) => x.label === 'L0:0')!.openings).toBeCloseTo(5, 9);
    expect(r.faces.find((x) => x.label === 'L0:1')!.openings).toBe(0);
    expect(r.surfaces.filter((x) => x.element === 'window' || x.element === 'door').map((x) => x.key)).toEqual(['window:B1']);
    expect(r.missing.some((m) => m.includes('baie refusée — B2 : chevauche B1'))).toBe(true);
    expect(r.verdict).toBe('incomplete');
  });
  it('contre un bâtiment chauffé à la même consigne : aucune perte vers l’extérieur, hors surface de référence, une seule affectation', () => {
    const base = runGenericStudy(hall25(), lib, { fast: true });
    const s = hall25();
    s.building.walls.adjacent = { 'L0:2': { kind: 'batiment-chauffe', theta: 20 } };
    const r = runGenericStudy(s, lib, { fast: true });
    const rows = r.faces.filter((x) => x.label === 'L0:2');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ adjacent: 'batiment-chauffe', b: 0, party: true });
    const party = r.surfaces.filter((x) => x.party);
    expect(party).toHaveLength(1);
    expect(party[0].H).toBe(0);
    // surface de référence : moins le côté mitoyen (25 × 4 = 100 m²)
    expect(base.area - r.area).toBeCloseTo(100, 9);
    // perte des murs : celle d'avant moins U × 100 m²
    const Uw = base.surfaces.find((x) => x.element === 'wall')!.U as number;
    const Hw = (rr: typeof r) => rr.surfaces.filter((x) => x.element === 'wall').reduce((t, x) => t + (x.H ?? 0), 0);
    expect(Hw(base) - Hw(r)).toBeCloseTo(Uw * 100, 9);
    // bilan détaillé : le terme mitoyen est à 0 W/K et hors de la surface de référence
    const cs = genericContributions(r);
    const t = cs.find((x) => x.adjacent === 'batiment-chauffe')!;
    expect(t.b).toBe(0);
    expect(balanceOf(cs).area).toBeCloseTo(r.area, 9);
  });
  it('« aucune baie confirmée » ≠ « non renseignée » : la seconde reste à qualifier', () => {
    const s = hall25();
    let r = runGenericStudy(s, lib, { fast: true });
    expect(r.faces.filter((x) => x.element === 'wall' && x.openingsState === 'not-entered').map((x) => x.label)).toEqual(['L0:1', 'L0:2', 'L0:3']);
    expect(r.faces.find((x) => x.label === 'L0:1')!.source).toBe('a-qualifier');
    expect(r.toVerify.some((t) => t.includes('à qualifier'))).toBe(true);
    s.building.walls.noOpenings = ['L0:1', 'L0:2', 'L0:3'];
    r = runGenericStudy(s, lib, { fast: true });
    expect(r.faces.filter((x) => x.element === 'wall').map((x) => x.openingsState)).toEqual(['entered', 'confirmed-zero', 'confirmed-zero', 'confirmed-zero']);
    expect(r.toVerify.some((t) => t.includes('à qualifier'))).toBe(false);
  });
  it('local non chauffé sans b : étude incomplète (b jamais supposé)', () => {
    const s = hall25();
    s.building.walls.adjacent = { 'L0:2': { kind: 'local-non-chauffe' } };
    const r = runGenericStudy(s, lib, { fast: true });
    expect(r.missing.some((m) => m.includes('sans facteur b : L0:2'))).toBe(true);
    expect(r.faces.find((x) => x.label === 'L0:2')).toMatchObject({ source: 'a-qualifier', bMissing: true });
  });
});

describe('étude Viewbox : registre des faces', () => {
  const cat = new Map(SEED_CATALOGUE.map((x) => [x.ref, x]));
  const mk = (id: string, x: number) => makeModuleFrame(id, { xAxis: [1, 0, 0] as Vec3, yAxis: [0, 0, 1] as Vec3, up: [0, 1, 0] as Vec3, origin: [x, 0, 0] as Vec3 }, [0, 0, 0], [5900, 2500, 3080]);
  const mod = (id: string) => ({ id, nodeId: id, name: id, level: 0, planDimsMm: [5900, 2500], heightMm: 3080, expected: { label: 'Viewbox 5900', long: 5900, short: 2500, source: 'standard' }, dimsOk: true, bboxMm: [0, 0, 0, 0, 0, 0], itemIds: [], detectedBy: 'name' });
  const env = buildEnvelope(buildTopology({ index: { modules: [mod('VBX-01'), mod('VBX-02')], nodes: [], levels: [] } as unknown as SceneIndex, frames: new Map<string, ModuleFrame>([['VBX-01', mk('VBX-01', 0)], ['VBX-02', mk('VBX-02', 5900)]]), catalogue: cat }));
  it('Σ brut des faces déperditives = surface de référence ; un côté mitoyen est une seule ligne, hors référence', () => {
    const sid = env.surfaces.find((x) => x.element === 'wall' && x.sideId)!.sideId!;
    for (const s of [defaultSettings(), { ...defaultSettings(), sides: { [sid]: { exposure: 'heated' as const } } }]) {
      const r = runThermalStudy(env, s, lib, { fast: true });
      const faces = r.faces!;
      expect(registerTotals(faces).reference).toBeCloseTo(r.area, 9);
      expect(faces.every((f) => f.source === 'reconnue' || f.source === 'supposee-fermee')).toBe(true);
      if (s.sides) {
        const rows = faces.filter((f) => f.id === sid);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ adjacent: 'batiment-chauffe', party: true, b: 0 });
      }
    }
  });
});
