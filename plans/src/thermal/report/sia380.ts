// Dossier pour l'ingénieur énergie — preuve SIA 380/1 (lot B, 16.12.2026, après le dossier G+P du permis de Berne) :
// les données de l'étude thermique VEM rangées comme un logiciel de preuve suisse les attend (Lesosai : liste des
// éléments A1 toiture / B1 murs / C1 plancher / D1 fenêtres / E1 portes, surfaces par orientation avec b, ponts
// thermiques linéaires typés L1–L5 et ponctuels avec leur ψ / χ calculés, Ath, surface de référence énergétique) —
// pour qu'il remplace dans son calcul les valeurs du catalogue par les nôtres. En allemand. Ce n'est pas une preuve :
// la preuve reste celle du logiciel certifié de l'ingénieur ; la correspondance L1–L5 et la surface AE sont des
// propositions à vérifier. Rien n'est calculé ici qui ne vienne de l'étude (sauf les sommes et l'aire des box). Pur.
import type { Block, Cell, LaidPage, TableCol } from '../../structure/report/doc';
import { A4, GREY, SIZE, paginate, renderPage } from '../../structure/report/doc';
import type { XCell, XSheet, XStyle } from '../../loading/xlsx/write';
import { writeXlsx } from '../../loading/xlsx/write';
import type { Envelope, EnvelopeElement } from '../core/envelope';
import type { StudyResult, ThermalStudySettings } from '../core/study';
import { sideB, sidePartyWall, sideWall } from '../core/study';
import type { ThermalLibrary } from '../library/merge';
import type { Construction } from '../core/types';
import { THERMAL_LABELS, defaultTextIn, nb } from './i18n';
import type { JunctionClass } from '../core/presets';
import { zoneConditions } from '../core/zones';
import { recipeName } from '../core/wallRecipe';
import type { WallRecipe } from '../core/wallRecipe';
import { CONSTRUCTION_NAMES } from './build';

type P2 = [number, number];

export type SiaKind = 'roof' | 'wall' | 'floor' | 'window' | 'door';
/** Lesosai : L1 balcon / avant-toit, L2 isolation interrompue par un élément massif, L3 arête du bâtiment, L4 cadre / caisson de store, L5 raccord de fenêtre */
export type SiaBridgeType = 'L1' | 'L2' | 'L3' | 'L4' | 'L5';

/** Correspondance proposée classe VEM → type SIA (à vérifier par l'ingénieur). */
export const SIA_BRIDGE_TYPE: Record<string, SiaBridgeType> = {
  'box-junction': 'L2',
  'roof-junction': 'L2',
  'floor-junction': 'L2',
  'stack-edge': 'L2',
  'corner-out': 'L3',
  'corner-in': 'L3',
  'roof-edge': 'L3',
  'floor-edge': 'L3',
  'door-install': 'L5',
};

export interface SiaLayer {
  name: string;
  /** mm */
  d: number;
  lambda?: number;
}

export interface SiaElement {
  /** A1, B1, B2, C1, D1, E1 */
  code: string;
  kind: SiaKind;
  name: string;
  U?: number;
  method: string;
  layers: SiaLayer[];
}

export interface SiaArea {
  code: string;
  /** N, NO, O, SO, S, SW, W, NW ; « H » = horizontal ; « — » = surface saisie à la main */
  orientation: string;
  /** azimut de la normale (°, 0 = N) */
  azimuth?: number;
  against: 'aussen' | 'unbeheizt' | 'beheizt';
  /** m² */
  area: number;
  b: number;
  U?: number;
  /** W/K */
  H?: number;
  /** dans Ath (pas un mur mitoyen contre un bâtiment chauffé) */
  inAth: boolean;
}

export interface SiaOpening {
  code: string;
  orientation: string;
  /** mm */
  width?: number;
  height?: number;
  area: number;
  b: number;
  U?: number;
  label: string;
}

export interface SiaBridge {
  code: string;
  type: SiaBridgeType;
  cls: string;
  name: string;
  /** m */
  length: number;
  b: number;
  psi?: number;
  H?: number;
  method: string;
}

export interface SiaPoint {
  code: string;
  name: string;
  count: number;
  chi?: number;
  H?: number;
  method: string;
}

export interface SiaDossier {
  project: { name: string; number: string; client: string; address?: string };
  place: string;
  thetaE: number;
  /** degrés : nord par rapport au haut du plan */
  north: number;
  elements: SiaElement[];
  areas: SiaArea[];
  openings: SiaOpening[];
  bridges: SiaBridge[];
  points: SiaPoint[];
  rooms: Array<{ use: string; theta: number; count: number }>;
  /** surface d'enveloppe thermique (m²) : sans les murs mitoyens contre un bâtiment chauffé */
  Ath: number;
  /** surface de référence énergétique, approchée par l'emprise extérieure des box chauffées, niveau par niveau (m²) */
  AE: number;
  heatedBoxes: number;
  /** H_T de l'étude et somme du dossier (contrôle) */
  HT?: number;
  sum: { areas: number; bridges: number; points: number; total: number };
  notes: string[];
}

export interface SiaInput {
  env: Envelope;
  settings: ThermalStudySettings;
  result: StudyResult;
  lib: ThermalLibrary;
  modules: Array<{ id: string; outline: P2[]; level: number }>;
  project: { name: string; number: string; client: string; address?: string };
}

const SECTORS = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
/**
 * Azimut (0 = N, 90 = O) d'une normale extérieure en plan (x, z) monde. Haut du plan = −z (axe vert de SketchUp), droite
 * = +x ; le nord est à `north` degrés du haut du plan, sens horaire.
 */
export function azimuthOf(normal: P2, north = 0): number {
  const planAngle = (Math.atan2(normal[0], -normal[1]) * 180) / Math.PI;
  return (((planAngle - north) % 360) + 360) % 360;
}
export function sectorOf(az: number): string {
  return SECTORS[Math.round(az / 45) % 8];
}

const polyArea = (p: P2[]) => Math.abs(p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0)) / 2;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Nom d'un matériau / produit en allemand. */
function nameDe(lib: ThermalLibrary, key: string | undefined, fallback: string): string {
  if (!key) return fallback;
  const m = lib.materials.get(key);
  if (m) return m.name.de || m.name.fr;
  const p = lib.products.get(key);
  return p ? `${p.brand ? `${p.brand} ` : ''}${defaultTextIn('de', p.name)}`.trim() : fallback;
}

export function sia380Dossier(inp: SiaInput): SiaDossier {
  const { env, settings: s, result: r, lib } = inp;
  const north = s.north ?? 0;
  const D = THERMAL_LABELS.de;
  const notes: string[] = [];
  const normalOf = new Map(env.facades.map((f) => [f.id, f.normal]));
  const layersOf = (el: 'wall' | 'roof' | 'floor'): SiaLayer[] =>
    (r.vapour?.find((v) => v.element === el)?.layers ?? []).map((l) => ({ name: nameDe(lib, l.key, l.name), d: l.d, ...(l.R > 0 && l.d > 0 ? { lambda: l.d / 1000 / l.R } : {}) }));
  const posteU = (key: string) => r.postes.find((p) => p.key === key)?.value;

  // ─── éléments (types) ───
  const elements: SiaElement[] = [];
  if ((env.totals.roof ?? 0) > 0 || s.overrides.areas?.roof) elements.push({ code: 'A1', kind: 'roof', name: 'Dach (Viewbox)', U: r.U.roof, method: 'U der 2D-Periode mit Stahlträgern (EN ISO 10211, VEM)', layers: layersOf('roof') });
  const wallKeys = [...new Set([s.wall, ...env.surfaces.filter((x) => x.element === 'wall').map((x) => sideWall(s, x.sideId))])];
  const wallCode = new Map<string, string>();
  wallKeys.forEach((k, i) => {
    const c = (lib.constructions.get(k) ?? s.customWalls?.find((w) => w.key === k)) as (Construction & { recipe?: WallRecipe }) | undefined;
    const code = `B${i + 1}`;
    wallCode.set(k, code);
    const framed = !!c?.framing;
    elements.push({
      code,
      kind: 'wall',
      name: `${CONSTRUCTION_NAMES[k]?.de ?? (c?.recipe && !c.recipe.name?.trim() ? recipeName(c.recipe, (key) => nameDe(lib, key, key).replace(/\s*\((générique|generisch|generic)[^)]*\)/i, ''), 'de') : (c?.name ?? k))}`,
      U: posteU(k === s.wall ? 'wall' : `wall:${k}`),
      method: framed ? 'U der 2D-Periode mit Ständern (EN ISO 10211, VEM)' : 'U nach EN ISO 6946 (VEM)',
      layers: k === s.wall ? layersOf('wall') : (c?.layers ?? []).map((l) => ({ name: nameDe(lib, l.ref.product ?? l.ref.material, l.ref.product ?? l.ref.material ?? '—'), d: l.thickness })),
    });
  });
  if ((env.totals.floor ?? 0) > 0 || s.overrides.areas?.floor)
    elements.push({
      code: 'C1',
      kind: 'floor',
      name: 'Boden (Viewbox)',
      U: r.U.floor,
      method: s.underfloor && s.underfloor.mode !== 'open' ? 'U der 2D-Periode, Boden über Hohlraum nach EN ISO 13370 (VEM)' : 'U der 2D-Periode mit Stahlträgern, gegen Aussenluft (EN ISO 10211, VEM)',
      layers: layersOf('floor'),
    });
  if (env.totals.glazing > 0 || s.overrides.areas?.glazing) elements.push({ code: 'D1', kind: 'window', name: 'Verglasung / Fenster', U: r.U.glazing, method: s.glazingU ? 'Uw eingegeben (Produktdatenblatt zu bestätigen)' : 'Einfachverglasung 10 mm nach EN ISO 6946 — durch das Uw des Produkts zu ersetzen', layers: [] });
  if (env.totals.door > 0 || s.overrides.areas?.door)
    elements.push({ code: 'E1', kind: 'door', name: 'Türen', U: r.U.door, method: s.door.mode === 'custom' ? 'U der realen Tür (eingegeben)' : s.door.mode === 'class' ? 'gewählte Leistungsklasse, vom Lieferanten zu bestätigen' : 'von der Studie empfohlene Klasse, vom Lieferanten zu bestätigen', layers: [] });
  const codeOfElement = (e: EnvelopeElement, sideId?: string) => (e === 'roof' ? 'A1' : e === 'floor' ? 'C1' : e === 'glazing' ? 'D1' : e === 'door' ? 'E1' : (wallCode.get(sideWall(s, sideId)) ?? 'B1'));
  const UofCode = new Map(elements.map((e) => [e.code, e.U]));

  // ─── surfaces par orientation ───
  const groups = new Map<string, SiaArea>();
  const openings: SiaOpening[] = [];
  for (const e of ['roof', 'wall', 'floor', 'glazing', 'door'] as EnvelopeElement[]) {
    const ov = s.overrides.areas?.[e];
    const list = env.surfaces.filter((x) => x.element === e);
    if (ov !== undefined) {
      const code = codeOfElement(e);
      groups.set(`${code}|ov`, { code, orientation: '—', against: 'aussen', area: ov, b: 1, U: UofCode.get(code), inAth: true });
      notes.push(`${code}: Fläche von Hand eingegeben (${nb('de', ov, 1)} m²), ohne Orientierung.`);
      continue;
    }
    for (const x of list) {
      const code = codeOfElement(e, x.sideId);
      const party = sidePartyWall(s, x.sideId);
      const b = (x.b ?? 1) * sideB(s, x.sideId);
      const exp = x.sideId ? s.sides?.[x.sideId]?.exposure : undefined;
      const against: SiaArea['against'] = party || exp === 'heated' ? 'beheizt' : (x.b ?? 1) < 1 || exp === 'unheated' ? 'unbeheizt' : 'aussen';
      const n = x.sideId ? normalOf.get(x.sideId) : undefined;
      const az = e === 'roof' || e === 'floor' ? undefined : n ? azimuthOf(n, north) : undefined;
      const orientation = e === 'roof' || e === 'floor' ? 'H' : az !== undefined ? sectorOf(az) : '?';
      if (e === 'glazing' || e === 'door')
        openings.push({ code, orientation, ...(x.width ? { width: x.width } : {}), ...(x.height ? { height: x.height } : {}), area: x.area, b, U: UofCode.get(code), label: `${e === 'door' ? 'Tür' : 'Verglasung'}${x.width && x.height ? ` ${Math.round(x.width)} × ${Math.round(x.height)} mm` : ''} (${x.moduleId})` });
      const key = `${code}|${orientation}|${against}|${b.toFixed(3)}`;
      const g = groups.get(key);
      if (g) g.area += x.area;
      else groups.set(key, { code, orientation, ...(az !== undefined ? { azimuth: Math.round(az / 45) * 45 % 360 } : {}), against, area: x.area, b, U: UofCode.get(code), inAth: !party && b > 0 });
    }
  }
  const order = (c: string) => 'ABCDE'.indexOf(c[0]) * 100 + Number(c.slice(1));
  const areas = [...groups.values()]
    .map((g) => ({ ...g, ...(g.U !== undefined ? { H: g.U * g.b * g.area } : {}) }))
    .sort((a, b) => order(a.code) - order(b.code) || SECTORS.indexOf(a.orientation) - SECTORS.indexOf(b.orientation) || a.against.localeCompare(b.against));

  // ─── ponts thermiques ───
  const bridges: SiaBridge[] = [];
  let k = 0;
  for (const p of r.postes.filter((x) => x.kind === 'bridge' && x.unit !== 'pt')) {
    const br = r.bridges.find((x) => x.cls === p.key);
    const b = br?.lengthB !== undefined && p.qty > 0 ? br.lengthB / p.qty : 1;
    const calc = p.key !== 'door-install';
    bridges.push({
      code: `WB${++k}`,
      type: SIA_BRIDGE_TYPE[p.key] ?? 'L2',
      cls: p.key,
      name: D.classes[p.key as JunctionClass] ?? p.key,
      length: p.qty,
      b,
      psi: p.value,
      H: p.H,
      method: calc ? `berechnet EN ISO 10211 (VEM, 2D)${br && br.count > 1 && br.variants.length > 1 ? `, Mittelwert aus ${br.count} Stellen` : ''}` : 'angenommen (Vorberechnung), mit dem realen Rahmen zu berechnen',
    });
  }
  const points: SiaPoint[] = [];
  let kp = 0;
  const PK: Record<string, string> = { 'corner-out': 'Aussenecke', 'corner-in': 'Innenecke', 'box-junction': 'Boxenstoss (Stützen)' };
  const PZ: Record<string, string> = { top: 'Dachrand', bottom: 'Sockel', stack: 'Geschossstoss' };
  for (const p of r.points ?? []) points.push({ code: `P${++kp}`, name: `${PK[p.kind] ?? p.kind} × ${PZ[p.zone] ?? p.zone}`, count: p.count, chi: p.chi, H: p.H, method: 'berechnet EN ISO 10211 (VEM, 3D)' });
  for (const e of r.elements ?? []) points.push({ code: `P${++kp}`, name: e.name, count: e.count, chi: e.chi, H: e.H, method: 'berechnet EN ISO 10211 (VEM, 3D)' });

  // ─── chiffres clés ───
  const heated = inp.modules.filter((m) => s.zones[m.id]?.heated !== false);
  const AE = sum(heated.map((m) => polyArea(m.outline))) / 1e6;
  const Ath = sum(areas.filter((a) => a.inAth).map((a) => a.area));
  const rooms = new Map<string, { use: string; theta: number; count: number }>();
  for (const m of heated) {
    const z = zoneConditions(s.zones[m.id], s.climate);
    const use = z.use;
    const theta = z.theta;
    const key = `${use}|${theta}`;
    const x = rooms.get(key);
    if (x) x.count++;
    else rooms.set(key, { use: D.uses[use] ?? use, theta, count: 1 });
  }
  const sAreas = sum(areas.map((a) => a.H ?? 0));
  const sBridges = sum(bridges.map((b) => b.H ?? 0));
  const sPoints = sum(points.map((p) => p.H ?? 0));
  if (areas.some((a) => a.orientation === '?')) notes.push('Einige Flächen ohne Orientierung (Seite ohne Fassadenrichtung im Modell).');
  if (north === 0) notes.push('Nordrichtung: Standard von SketchUp (grüne Achse = Norden) — in der Studie zu prüfen (Schritt 1, Nordrichtung).');
  notes.push('Zuordnung der Wärmebrücken zu den Typen L1–L5 ist ein Vorschlag von VEM, vom Energieingenieur zu prüfen.');
  notes.push(`Energiebezugsfläche AE angenähert durch die Aussenmasse der beheizten Boxen je Geschoss (${heated.length} Boxen) — nach SIA 416/1 zu prüfen.`);
  if (areas.some((a) => a.against === 'beheizt')) notes.push('Wände gegen das beheizte Nachbargebäude separat aufgeführt (b nach dessen Temperatur), nicht in Ath.');
  if (!r.points?.length) notes.push('Punktuelle Wärmebrücken der Ecken / Stösse nicht berechnet (Option « Ponts ponctuels 3D » der Studie).');
  return {
    project: inp.project,
    place: s.climate.place,
    thetaE: s.climate.thetaE,
    north,
    elements,
    areas,
    openings,
    bridges,
    points,
    rooms: [...rooms.values()],
    Ath,
    AE,
    heatedBoxes: heated.length,
    HT: r.H,
    sum: { areas: sAreas, bridges: sBridges, points: sPoints, total: sAreas + sBridges + sPoints },
    notes,
  };
}

// ─── sorties ───

const N = (v: number | undefined, d = 2) => nb('de', v, d);
const AGAINST: Record<SiaArea['against'], string> = { aussen: 'Aussenluft', unbeheizt: 'unbeheizt', beheizt: 'beheizt (Nachbar)' };
const KIND_DE: Record<SiaKind, string> = { roof: 'Dach', wall: 'Wand', floor: 'Boden', window: 'Fenster', door: 'Tür' };
export const SIA_TITLE = 'Grundlagen für den Energienachweis SIA 380/1 — Bauteile und Wärmebrücken aus der Thermik-Studie VEM';
const DISCLAIMER =
  'Grundlagendaten für den Energieingenieur: U-Werte, Flächen, ψ- und χ-Werte der thermischen Studie VEM, geordnet wie in einem Nachweisprogramm (Lesosai). Dies ist kein Energienachweis; der Nachweis bleibt beim Ingenieur mit zertifizierter Software. Die mit « zu prüfen » bezeichneten Angaben sind Vorschläge.';

export interface SiaPdfPage {
  svg: string;
  size: { w: number; h: number };
}

export function sia380Pages(d: SiaDossier, date: Date): SiaPdfPage[] {
  const blocks: Block[] = [];
  const h1 = (num: string, text: string) => blocks.push({ t: 'heading', level: 1, num, text });
  const h2 = (num: string, text: string) => blocks.push({ t: 'heading', level: 2, num, text });
  const para = (text: string, o: Partial<{ size: number; bold: boolean; color: string }> = {}) => blocks.push({ t: 'para', text, ...o });
  const table = (cols: TableCol[], rows: Cell[][]) => blocks.push({ t: 'table', cols, rows, size: SIZE.small });
  const col = (title: string, w: number, end = false): TableCol => ({ title, w, ...(end ? { align: 'end' as const } : {}) });
  para(SIA_TITLE, { bold: true, size: SIZE.h1 });
  para(DISCLAIMER, { size: SIZE.small, color: GREY });
  h1('1', 'Übersicht');
  blocks.push({
    t: 'kv',
    labelWidth: 70,
    rows: [
      ['Projekt', `${d.project.number ? `${d.project.number} · ` : ''}${d.project.name}`],
      ['Bauherr / Kunde', d.project.client || '—'],
      ['Standort (Studie)', defaultTextIn('de', d.place)],
      ['Aussentemperatur der Studie θe', `${N(d.thetaE, 0)} °C`],
      ['Beheizte Boxen', String(d.heatedBoxes)],
      ['Thermische Gebäudehüllfläche Ath', `${N(d.Ath, 1)} m²`],
      ['Energiebezugsfläche AE (Näherung, zu prüfen)', `${N(d.AE, 1)} m²`],
      ['Gebäudehüllzahl Ath / AE', N(d.AE > 0 ? d.Ath / d.AE : undefined, 3)],
      ['H_T der Studie', `${N(d.HT, 1)} W/K`],
      ['Nordrichtung (zum oberen Planrand, im Uhrzeigersinn)', `${N(d.north, 0)}°`],
      ['Stand', date.toLocaleDateString('de-CH')],
    ],
  });
  if (d.rooms.length) {
    h2('1.1', 'Räume (Studie)');
    table([col('Nutzung', 3), col('θi (°C)', 1, true), col('Boxen', 1, true)], d.rooms.map((x) => [x.use, N(x.theta, 0), String(x.count)]));
    para('Raumtemperaturen der Studie (Bemessung); der Nachweis SIA 380/1 rechnet mit den Standardwerten der Gebäudekategorie.', { size: SIZE.small, color: GREY });
  }
  h1('2', 'Bauteile');
  table(
    [col('Code', 0.6), col('Bauteil', 3), col('U (W/m²K)', 1, true), col('Methode', 3.4)],
    d.elements.map((e) => [e.code, e.name, N(e.U, 3), e.method]),
  );
  let n2 = 0;
  for (const e of d.elements.filter((x) => x.layers.length)) {
    h2(`2.${++n2}`, `${e.code} ${e.name} — Schichten (innen → aussen)`);
    table([col('Schicht', 4), col('d (mm)', 1, true), col('λ (W/mK)', 1, true)], e.layers.map((l) => [l.name, N(l.d, l.d < 10 ? 1 : 0), N(l.lambda, 3)]));
  }
  h1('3', 'Flächen nach Orientierung');
  table(
    [col('Code', 0.6), col('Orient.', 0.8), col('gegen', 1.6), col('A (m²)', 1, true), col('b', 0.8, true), col('U (W/m²K)', 1, true), col('b·U·A (W/K)', 1.2, true)],
    [
      ...d.areas.map((a) => [a.code, a.orientation, AGAINST[a.against], N(a.area, 2), N(a.b, 2), N(a.U, 3), N(a.H, 2)] as Cell[]),
      [{ text: 'Summe', bold: true }, '', '', { text: N(d.areas.reduce((s, a) => s + a.area, 0), 2), bold: true }, '', '', { text: N(d.sum.areas, 2), bold: true }],
    ],
  );
  para('Orientierung: N, NO, O, SO, S, SW, W, NW = Richtung der Aussennormalen; H = horizontal. Aussenmasse.', { size: SIZE.small, color: GREY });
  if (d.openings.length) {
    h1('4', 'Fenster und Türen');
    table(
      [col('Code', 0.6), col('Element', 3), col('Orient.', 0.8), col('B × H (mm)', 1.6, true), col('A (m²)', 1, true), col('U (W/m²K)', 1, true)],
      d.openings.map((o) => [o.code, o.label, o.orientation, o.width && o.height ? `${N(o.width, 0)} × ${N(o.height, 0)}` : '—', N(o.area, 2), N(o.U, 2)]),
    );
    para('Ug, Uf und ψg sind in der Studie nicht getrennt erfasst: Werte aus den Produktdatenblättern einzusetzen.', { size: SIZE.small, color: GREY });
  }
  h1('5', 'Wärmebrücken linear');
  table(
    [col('Code', 0.6), col('Typ', 0.5), col('Beschreibung', 3), col('l (m)', 0.9, true), col('b', 0.6, true), col('ψ (W/mK)', 0.9, true), col('b·ψ·l (W/K)', 1, true), col('Methode', 2.4)],
    [
      ...d.bridges.map((b) => [b.code, b.type, b.name, N(b.length, 2), N(b.b, 2), N(b.psi, 3), N(b.H, 2), b.method] as Cell[]),
      [{ text: 'Summe', bold: true }, '', '', '', '', '', { text: N(d.sum.bridges, 2), bold: true }, ''],
    ],
  );
  para('Typen: L1 Balkon / Vordach, L2 Unterbrechung der Dämmung durch ein Bauteil, L3 Gebäudekante, L4 Rahmenverbreiterung / Storenkasten, L5 Fensteranschlag. ψ bezogen auf Aussenmasse.', { size: SIZE.small, color: GREY });
  if (d.points.length) {
    h1('6', 'Wärmebrücken punktuell');
    table(
      [col('Code', 0.6), col('Beschreibung', 3.4), col('Anzahl', 0.8, true), col('χ (W/K)', 1, true), col('Summe (W/K)', 1, true), col('Methode', 2.2)],
      [...d.points.map((p) => [p.code, p.name, String(p.count), N(p.chi, 3), N(p.H, 2), p.method] as Cell[]), [{ text: 'Summe', bold: true }, '', '', '', { text: N(d.sum.points, 2), bold: true }, '']],
    );
  }
  h1(d.points.length ? '7' : '6', 'Kontrolle und Hinweise');
  blocks.push({
    t: 'kv',
    labelWidth: 80,
    rows: [
      ['Σ Flächen b·U·A', `${N(d.sum.areas, 1)} W/K`],
      ['Σ Wärmebrücken linear', `${N(d.sum.bridges, 1)} W/K`],
      ['Σ Wärmebrücken punktuell', `${N(d.sum.points, 1)} W/K`],
      ['Summe = H_T', `${N(d.sum.total, 1)} W/K (Studie: ${N(d.HT, 1)} W/K)`],
    ],
  });
  blocks.push({ t: 'bullets', items: d.notes, size: SIZE.small });
  const laid = paginate(blocks, (v, dd) => N(v, dd));
  const template = {
    header: [
      ['Projekt-Nr.', d.project.number || '—'],
      ['Bauherr', d.project.client || '—'],
      ['Projekt', d.project.name || '—'],
    ] as Array<[string, string]>,
    footer: 'Viewbox International SA · Grundlagen Energienachweis (VEM)',
    watermark: 'Grundlagen — kein Energienachweis',
  };
  return laid.map((p: LaidPage) => ({ svg: renderPage(p, template), size: A4 }));
}

const STYLES: Record<string, XStyle> = {
  title: { bold: true, size: 14 },
  head: { bold: true, fill: 'DDEBF7', border: true },
  cell: { border: true },
  num: { border: true, number: 'dec', align: 'right' },
  bold: { bold: true, border: true },
  note: { color: '6B7280' },
};

export function sia380Xlsx(d: SiaDossier): Uint8Array {
  const h = (v: string): XCell => ({ v, s: 'head' });
  const c = (v: string | number | null | undefined): XCell => ({ v: v === undefined ? null : v, s: typeof v === 'number' ? 'num' : 'cell' });
  const r = (v: number | undefined, dd = 3) => (v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10 ** dd) / 10 ** dd);
  const sheets: XSheet[] = [
    {
      name: 'Übersicht',
      columns: [52, 40],
      rows: [
        [{ v: SIA_TITLE, s: 'title' }],
        [{ v: DISCLAIMER, s: 'note' }],
        [],
        [h('Grösse'), h('Wert')],
        [c('Projekt'), c(`${d.project.number ? `${d.project.number} · ` : ''}${d.project.name}`)],
        [c('Standort (Studie)'), c(defaultTextIn('de', d.place))],
        [c('θe der Studie (°C)'), c(d.thetaE)],
        [c('Beheizte Boxen'), c(d.heatedBoxes)],
        [c('Ath (m²)'), c(r(d.Ath, 1))],
        [c('AE (m², Näherung, zu prüfen)'), c(r(d.AE, 1))],
        [c('Ath / AE'), c(r(d.AE > 0 ? d.Ath / d.AE : undefined, 3))],
        [c('H_T der Studie (W/K)'), c(r(d.HT, 1))],
        [c('Σ b·U·A (W/K)'), c(r(d.sum.areas, 1))],
        [c('Σ Wärmebrücken linear (W/K)'), c(r(d.sum.bridges, 1))],
        [c('Σ Wärmebrücken punktuell (W/K)'), c(r(d.sum.points, 1))],
        [c('Nordrichtung (°)'), c(d.north)],
        [],
        ...d.notes.map((n) => [{ v: n, s: 'note' } as XCell]),
      ],
    },
    {
      name: 'Bauteile',
      columns: [8, 44, 12, 56],
      freezeRows: 1,
      rows: [
        [h('Code'), h('Bauteil'), h('U (W/m²K)'), h('Methode')],
        ...d.elements.map((e) => [c(e.code), c(e.name), c(r(e.U)), c(e.method)]),
        [],
        [h('Code'), h('Schicht (innen → aussen)'), h('d (mm)'), h('λ (W/mK)')],
        ...d.elements.flatMap((e) => e.layers.map((l) => [c(e.code), c(l.name), c(r(l.d, 1)), c(r(l.lambda))])),
      ],
    },
    {
      name: 'Flächen',
      columns: [8, 10, 10, 20, 12, 8, 12, 14],
      freezeRows: 1,
      rows: [
        [h('Code'), h('Typ'), h('Orient.'), h('gegen'), h('A (m²)'), h('b'), h('U (W/m²K)'), h('b·U·A (W/K)')],
        ...d.areas.map((a) => [c(a.code), c(KIND_DE[d.elements.find((e) => e.code === a.code)?.kind ?? 'wall']), c(a.orientation), c(AGAINST[a.against]), c(r(a.area, 2)), c(r(a.b, 3)), c(r(a.U)), c(r(a.H, 2))]),
      ],
    },
    {
      name: 'Fenster und Türen',
      columns: [8, 40, 10, 10, 10, 10, 10],
      freezeRows: 1,
      rows: [[h('Code'), h('Element'), h('Orient.'), h('B (mm)'), h('H (mm)'), h('A (m²)'), h('U (W/m²K)')], ...d.openings.map((o) => [c(o.code), c(o.label), c(o.orientation), c(r(o.width, 0)), c(r(o.height, 0)), c(r(o.area, 2)), c(r(o.U, 2))])],
    },
    {
      name: 'Wärmebrücken linear',
      columns: [8, 6, 40, 10, 8, 10, 12, 44],
      freezeRows: 1,
      rows: [[h('Code'), h('Typ'), h('Beschreibung'), h('l (m)'), h('b'), h('ψ (W/mK)'), h('b·ψ·l (W/K)'), h('Methode')], ...d.bridges.map((b) => [c(b.code), c(b.type), c(b.name), c(r(b.length, 2)), c(r(b.b, 3)), c(r(b.psi)), c(r(b.H, 2)), c(b.method)])],
    },
    {
      name: 'Wärmebrücken punktuell',
      columns: [8, 44, 10, 10, 12, 36],
      freezeRows: 1,
      rows: [[h('Code'), h('Beschreibung'), h('Anzahl'), h('χ (W/K)'), h('Summe (W/K)'), h('Methode')], ...d.points.map((p) => [c(p.code), c(p.name), c(p.count), c(r(p.chi)), c(r(p.H, 2)), c(p.method)])],
    },
    {
      name: 'Orientierung',
      columns: [10, 14, 14, 14],
      freezeRows: 1,
      rows: [
        [h('Orient.'), h('Wand (m²)'), h('Fenster (m²)'), h('Tür (m²)')],
        ...['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW', 'H', '?', '—']
          .map((o) => {
            const of = (k: SiaKind) => d.areas.filter((a) => a.orientation === o && d.elements.find((e) => e.code === a.code)?.kind === k).reduce((s, a) => s + a.area, 0);
            return [o, of('wall'), of('window'), of('door')] as const;
          })
          .filter(([, a, b2, c2]) => a + b2 + c2 > 0)
          .map(([o, a, b2, c2]) => [c(o), c(r(a, 2)), c(r(b2, 2)), c(r(c2, 2))]),
      ],
    },
  ];
  return writeXlsx(sheets, STYLES);
}
