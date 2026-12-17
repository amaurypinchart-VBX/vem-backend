// Rapport PDF de l'étude thermique (T8), français / anglais / allemand, avec le moteur de mise en page du rapport
// structure (structure/report/doc.ts : pages A4, titres numérotés, tableaux coupés avec en-tête répété, formules,
// encadrés, figures, sommaire). Contenu : couverture (verdict, sommaire), 1 Synthèse, 2 Bases et hypothèses,
// 3 Enveloppe, 4 Parois, 5 Ponts thermiques (une coupe calculée par type avec son champ de températures),
// 6 Humidité de surface, 7 Capots (plan par vue), 8 Bilan, 9 Solutions, 10 Non vérifié ; annexe (version détaillée) :
// formules, endroits, matériaux et sources ; plan des capots A3 joint au besoin. Aucun nombre n'est écrit ici qui ne
// vienne du calcul. Pur (React seulement pour rendre le plan des capots en SVG).
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Block, Cell, LaidPage, TableCol } from '../../structure/report/doc';
import { A4, BRAND, GREY, INK, PAGE, RULE, SIZE, VERDICT_COLORS, paginate, r2, renderPage, svgLine, svgRect, svgText, tocEntries, verdictIcon, watermarkSvg, wordmark } from '../../structure/report/doc';
import { textWidth, wrapText } from '../../structure/report/metrics';
import type { CalcRecord, Verdict } from '../core/records';
import type { Envelope, EnvelopeElement } from '../core/envelope';
import type { Cap, JunctionClass } from '../core/presets';
import type { DetailResult, DetailSpec } from '../core/detail';
import type { LocationResult, StudyResult, ThermalStudySettings } from '../core/study';
import { DOOR_CLASSES, HT_FORMULA, htWithValues, sideB, stackMode, studyLibrary, wallConstruction, withLining, withPose } from '../core/study';
import { buildWithWall } from '../core/wallDraw';
import type { WallRecipe } from '../core/wallRecipe';
import { recipeName } from '../core/wallRecipe';
import type { LeverResult, Plan } from '../core/levers';
import type { ThermalLibrary } from '../library/merge';
import { computeConstruction } from '../core/layers';
import { ZONE_USES, fRsiMin, thetaSiMould, zoneConditions } from '../core/zones';
import { capCodes, fmtCapLength, fabricatedCap } from '../core/caps';
import { CAP_VIEWS, CapPlanDrawing, capPlanPages, capTextIn, capViewsUsed, locationLabelIn, viewLevels } from './capPlan';
import type { PlanModule } from './capPlan';
import { CAP_LABELS } from './capPlan';
import type { Lang, ThermalLabels } from './i18n';
import { THERMAL_LABELS, defaultTextIn, nb, warningIn } from './i18n';
import { detailFigureHeight, detailSvg, envelopePlanSvg, glaserSvg, layeredSectionSvg, materialFigureHeight, materialLegendGroups, materialSectionSvg, periodWindow, postesBarsSvg } from './figures';
import type { VapourCheck } from '../core/vapour';
import type { GlaserPoint, VapourLayer } from '../core/glaser';
import type { FacadeRun } from './facades';
import { FACADE_LABELS, facadeRuns, facadesLayout, facadesSvg } from './facades';
import { FAMILY_COLOR } from '../core/detail';
import { KIND_NAMES, LAYERS_REPORT, MONTAGE_ROW_LABELS, sheetText } from './layersI18n';
import type { SheetItem } from '../core/layerSheet';
import { STACK_BAND, STACK_GAP, effectivePose, placedBands } from '../core/presets';
import { bilanOf } from '../core/bilanParts';
import { BILAN_LABELS, requirementTextIn } from './bilanI18n';
import { GLOBAL_VERDICT, STATUS_LABELS } from './statusI18n';
import { JUR_LABELS, jurisdictionBlocks, regulatoryTextIn } from './jurisdictionI18n';
import { studyStatuses } from '../core/statuses';
import { projectText } from '../core/audit';
import { studyContributions } from '../core/contributions';
import { CONTRIB_LABELS, contribLabel } from './contribI18n';
import { contributionBlocks, faceRegisterBlocks, qualificationBlocks } from './contribTable';
import { compareFRsi, fmtFRsi, fmtFRsiGap } from '../core/fRsiCompare';
import { compareToBaseline, figuresOf } from '../core/scenarios';


type P2 = [number, number];

export interface ThermalReportDetail {
  cls: JunctionClass;
  cap: Cap | null;
  spec: DetailSpec;
  res: DetailResult;
}

export interface ThermalReportInput {
  lang: Lang;
  variant: 'compact' | 'detailed';
  project: { name: string; number: string; client: string; address: string };
  author: string;
  date: Date;
  model: { fileName: string; date: string };
  version: string;
  env: Envelope;
  /** côtés de box (topologie) : murs extérieurs sur le plan */
  sides: Array<{ id: string; a: P2; b: P2 }>;
  modules: PlanModule[];
  settings: ThermalStudySettings;
  result: StudyResult;
  lib: ThermalLibrary;
  /** coupes calculées de chaque type de jonction et de chaque capot utilisé */
  details: ThermalReportDetail[];
  periods: { roof?: { spec: DetailSpec; res: DetailResult }; floor?: { spec: DetailSpec; res: DetailResult }; wall?: { spec: DetailSpec; res: DetailResult } };
  levers?: LeverResult[] | null;
  plan?: Plan | null;
  /** joindre le plan des capots A3 */
  capPlan?: boolean;
}

export interface ThermalReportPage {
  svg: string;
  size: { w: number; h: number };
}

export interface ThermalReportOutput {
  pages: ThermalReportPage[];
  mainPages: number;
  annexPages: number;
  a3Pages: number;
  verdict: Verdict;
  toc: Array<{ level: number; num: string; text: string; page: string }>;
}

/** Noms des parois types de la base dans les trois langues (les parois ajoutées gardent leur nom). */
export const CONSTRUCTION_NAMES: Record<string, { en: string; de: string }> = {
  'MUR-QUADCORE-100': { en: 'Kingspan QuadCore 100 mm wall', de: 'Wand Kingspan QuadCore 100 mm' },
  'MUR-OSSATURE-KVH-120': { en: 'Timber frame wall KVH 60 × 120 @ 625, rock wool 120, ventilated cavity, cladding', de: 'Holzständerwand KVH 60 × 120 a = 625, Steinwolle 120, hinterlüftet, Bekleidung' },
};

const HUM: Record<Lang, { ok: string; mould: string; dew: string; showers: (room: string) => string; limits: string }> = {
  fr: { ok: 'au-dessus du minimum', mould: 'moisissure', dew: 'condensation', showers: (r) => `${r} : douches — eau dégagée par douche à saisir (g par douche, avec sa source) ; l’humidité intérieure de ce local n’est pas déterminable sans elle`, limits: 'Humidité calculée (EN ISO 13788 annexe A) : bilan de vapeur moyen en régime permanent — pas de pointes (après les douches, à l’ouverture des portes), pas d’inertie hygroscopique, air supposé bien mélangé ; une douche se ventile et se dimensionne à part.' },
  en: { ok: 'above the minimum', mould: 'mould', dew: 'condensation', showers: (r) => `${r}: showers — water released per shower to enter (g per shower, with its source); the indoor humidity of this room cannot be determined without it`, limits: 'Calculated humidity (EN ISO 13788 annex A): mean steady-state vapour balance — no peaks (after showers, when doors open), no hygroscopic inertia, air assumed well mixed; a shower is ventilated and sized separately.' },
  de: { ok: 'über dem Mindestwert', mould: 'Schimmel', dew: 'Tauwasser', showers: (r) => `${r}: Duschen — Wasserabgabe pro Dusche einzugeben (g pro Dusche, mit Quelle); ohne sie ist die Raumluftfeuchte dieses Raums nicht bestimmbar`, limits: 'Berechnete Raumluftfeuchte (EN ISO 13788 Anhang A): mittlere stationäre Dampfbilanz — keine Spitzen (nach dem Duschen, beim Öffnen der Türen), keine hygroskopische Trägheit, Luft als gut durchmischt angenommen; eine Dusche wird separat gelüftet und bemessen.' },
};

// lot 7 : scénarios comparés à l'état figé, classement par prix indisponible
const SCN: Record<Lang, { title: string; cols: string[]; rows: Record<'H' | 'Umean' | 'Hbridges' | 'risky', string>; frozen: (d: string) => string; noPrice: (n: number, list: string) => string }> = {
  fr: { title: 'Scénario comparé à l’état initial figé', cols: ['Grandeur', 'État figé', 'Étude actuelle', 'Écart'], rows: { H: 'H_T (W/K)', Umean: 'U moyen (W/m²K)', Hbridges: 'Ponts thermiques (W/K)', risky: 'Endroits sous le minimum (humidité)' }, frozen: (d) => `État initial figé le ${d} ; chaque scénario lui est comparé, pas à l’état précédent.`, noPrice: (n, list) => `Classement par prix indisponible : ${n} prix manquant${n > 1 ? 's' : ''} (${list}).` },
  en: { title: 'Scenario compared with the frozen initial state', cols: ['Quantity', 'Frozen state', 'Current study', 'Difference'], rows: { H: 'H_T (W/K)', Umean: 'Mean U (W/m²K)', Hbridges: 'Thermal bridges (W/K)', risky: 'Locations below the minimum (moisture)' }, frozen: (d) => `Initial state frozen on ${d}; each scenario is compared with it, not with the previous state.`, noPrice: (n) => `Ranking by price not available: ${n} price${n > 1 ? 's' : ''} missing.` },
  de: { title: 'Szenario im Vergleich zum eingefrorenen Ausgangszustand', cols: ['Größe', 'Eingefroren', 'Aktuelle Studie', 'Differenz'], rows: { H: 'H_T (W/K)', Umean: 'Mittlerer U-Wert (W/m²K)', Hbridges: 'Wärmebrücken (W/K)', risky: 'Stellen unter dem Minimum (Feuchte)' }, frozen: (d) => `Ausgangszustand eingefroren am ${d}; jedes Szenario wird damit verglichen, nicht mit dem vorherigen Zustand.`, noPrice: (n) => `Rangfolge nach Preis nicht verfügbar: ${n} ${n > 1 ? 'Preise fehlen' : 'Preis fehlt'}.` },
};

const LEV: Record<Lang, { everywhere: string; wall: (n: string) => string; panel: (t: number, from: number) => string; door: (u: string) => string; glazing: (u: string) => string; under: (t: number) => string; lining: (t: number) => string; ceiling: (t: number) => string; roofAbove: (t: number) => string }> = {
  fr: {
    everywhere: 'partout',
    wall: (n) => `Murs en « ${n} »`,
    panel: (t, f) => `Panneau de toiture de ${t} mm au lieu de ${f} mm`,
    door: (u) => `Portes U ≤ ${u} W/m²K`,
    glazing: (u) => `Vitrages Uw ≤ ${u} W/m²K`,
    under: (t) => `Isolant continu sous le plancher : PIR ${t} mm`,
    lining: (t) => `Doublage intérieur des murs en PIR ${t} mm`,
    ceiling: (t) => `Plafond isolé sous les gîtes : PIR ${t} mm`,
    roofAbove: (t) => `Isolant PIR ${t} mm par-dessus la toiture (rive comprise)`,
  },
  en: {
    everywhere: 'everywhere',
    wall: (n) => `Walls in “${n}”`,
    panel: (t, f) => `Roof panel ${t} mm instead of ${f} mm`,
    door: (u) => `Doors U ≤ ${u} W/m²K`,
    glazing: (u) => `Glazing Uw ≤ ${u} W/m²K`,
    under: (t) => `Continuous insulation under the floor: PIR ${t} mm`,
    lining: (t) => `Internal PIR wall lining ${t} mm`,
    ceiling: (t) => `Insulated ceiling under the joists: PIR ${t} mm`,
    roofAbove: (t) => `PIR ${t} mm on top of the roof (rim included)`,
  },
  de: {
    everywhere: 'überall',
    wall: (n) => `Wände aus „${n}“`,
    panel: (t, f) => `Dachpaneel ${t} mm statt ${f} mm`,
    door: (u) => `Türen U ≤ ${u} W/m²K`,
    glazing: (u) => `Verglasungen Uw ≤ ${u} W/m²K`,
    under: (t) => `Durchgehende Dämmung unter dem Boden: PIR ${t} mm`,
    lining: (t) => `Innendämmung der Wände PIR ${t} mm`,
    ceiling: (t) => `Gedämmte Decke unter den Pfetten: PIR ${t} mm`,
    roofAbove: (t) => `PIR ${t} mm auf dem Dach (Randträger inbegriffen)`,
  },
};

const BUILD_WORDS: Record<Lang, { panel: string; tube: string; channel: string; joistC: string; solid: string; ceiling: string; underAll: string }> = {
  fr: { panel: 'panneau sandwich', tube: 'tube', channel: 'C', joistC: 'acier', solid: 'section pleine', ceiling: 'plafond sous les gîtes', underAll: 'sous tout le plancher' },
  en: { panel: 'sandwich panel', tube: 'tube', channel: 'C', joistC: 'steel', solid: 'solid section', ceiling: 'ceiling under the joists', underAll: 'under the whole floor' },
  de: { panel: 'Sandwichpaneel', tube: 'Rohr', channel: 'C', joistC: 'Stahl', solid: 'Vollquerschnitt', ceiling: 'Decke unter den Pfetten', underAll: 'unter dem ganzen Boden' },
};

function fmtDate(d: Date): string {
  const z = (n: number) => String(n).padStart(2, '0');
  return `${z(d.getDate())}.${z(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/** Nom d'un matériau / produit de la bibliothèque dans la langue du rapport. */
function nameOf(lib: ThermalLibrary, ref: { material?: string; product?: string } | string, lang: Lang): string {
  const key = typeof ref === 'string' ? ref : (ref.product ?? ref.material ?? '');
  const m = lib.materials.get(key);
  if (m) return m.name[lang] || m.name.fr;
  const p = lib.products.get(key);
  if (p) return `${p.brand ? `${p.brand} ` : ''}${defaultTextIn(lang, p.name)}`.trim();
  return key;
}

/** Libellé d'un levier dans la langue (reconstruit depuis son id). */
export function leverLabelIn(lang: Lang, l: Pick<LeverResult['lever'], 'id' | 'label'>, lib: ThermalLibrary, s: ThermalStudySettings): string {
  if (lang === 'fr') return l.label;
  const V = LEV[lang];
  const p = l.id.split(':');
  const L = THERMAL_LABELS[lang];
  if (p[0] === 'cap') {
    const cls = p[1] as JunctionClass;
    const own = p[4] ? s.customCaps?.find((c) => c.id === p[4]) : undefined;
    const cap: Cap = own ?? { side: p[2] as Cap['side'], t: Number(p[3]), lambda: 0.022, overlap: 50 };
    return `${L.classes[cls]}: ${capTextIn(lang, cls, cap)} (${V.everywhere})`;
  }
  if (p[0] === 'ceiling') return V.ceiling(Number(p[1]));
  if (p[0] === 'roof-above') return V.roofAbove(Number(p[1]));
  if (p[0] === 'lining') return V.lining(Number(p[1]));
  if (p[0] === 'under') return V.under(Number(p[1]));
  if (p[0] === 'roof-panel') return V.panel(Number(p[1]), s.build.roof.panel.t);
  if (p[0] === 'door') return V.door(nb(lang, Number(p[1]), 1));
  if (p[0] === 'glazing') return V.glazing(nb(lang, Number(p[1]), 1));
  if (p[0] === 'wall') {
    const key = p.slice(1).join(':');
    const c = lib.constructions.get(key);
    return V.wall(CONSTRUCTION_NAMES[key]?.[lang] ?? c?.name ?? key);
  }
  return l.label;
}

/** Local le plus exigeant des box d'un endroit (pour l'afficher dans la langue). */
/** « gîtes C 60 × 90 × 3 », « solives tube 60 × 100 × 3 », « montants … » dans la langue du rapport. */
function fieldName(name: string, lang: Lang): string {
  if (lang === 'fr') return name;
  const words: Record<string, { en: string; de: string }> = {
    gîtes: { en: 'roof joists', de: 'Dachträger' },
    solives: { en: 'floor joists', de: 'Bodenträger' },
    montants: { en: 'studs', de: 'Ständer' },
    tube: { en: 'tube', de: 'Rohr' },
    acier: { en: 'steel', de: 'Stahl' },
    bois: { en: 'timber', de: 'Holz' },
    alu: { en: 'aluminium', de: 'Aluminium' },
    plein: { en: 'solid', de: 'massiv' },
    inox: { en: 'stainless', de: 'Edelstahl' },
    résineux: { en: 'softwood', de: 'Nadelholz' },
    feuillu: { en: 'hardwood', de: 'Laubholz' },
  };
  return name.replace(/[A-Za-zÀ-ÿ]+/g, (w) => words[w]?.[lang] ?? w).replace(/(\d),(\d)/g, lang === 'en' ? '$1.$2' : '$1,$2');
}

/** Exigences saisies (T17) : libellés dans la langue du rapport (les valeurs viennent de `checkRequirements`). */
const REQ_TEXT: Record<Lang, { title: string; noSource: string; cols: string[]; verdict: Record<Verdict, string>; row: (key: string, lim: string) => string }> = {
  fr: {
    title: 'Exigences',
    noSource: 'source à saisir',
    cols: ['Exigence', 'Valeur', 'Limite', 'η', 'État'],
    verdict: { ok: 'respectée', limit: 'limite', fail: 'non respectée', incomplete: 'incomplet' },
    row: (k, l) => (k.startsWith('umax.') ? `${({ wall: 'Murs', roof: 'Toiture', floor: 'Plancher', window: 'Fenêtres', door: 'Portes' } as Record<string, string>)[k.slice(5)]} : U ≤ ${l} W/m²K` : k === 'umean' ? `U moyen ≤ ${l} W/m²K` : k === 'psiMax' ? `ψ ≤ ${l} W/mK` : `fRsi ≥ ${l}`),
  },
  en: {
    title: 'Requirements',
    noSource: 'source to enter',
    cols: ['Requirement', 'Value', 'Limit', 'η', 'Status'],
    verdict: { ok: 'met', limit: 'limit', fail: 'not met', incomplete: 'incomplete' },
    row: (k, l) => (k.startsWith('umax.') ? `${({ wall: 'Walls', roof: 'Roof', floor: 'Floor', window: 'Windows', door: 'Doors' } as Record<string, string>)[k.slice(5)]}: U ≤ ${l} W/m²K` : k === 'umean' ? `Mean U ≤ ${l} W/m²K` : k === 'psiMax' ? `ψ ≤ ${l} W/mK` : `fRsi ≥ ${l}`),
  },
  de: {
    title: 'Anforderungen',
    noSource: 'Quelle einzugeben',
    cols: ['Anforderung', 'Wert', 'Grenze', 'η', 'Zustand'],
    verdict: { ok: 'erfüllt', limit: 'knapp', fail: 'nicht erfüllt', incomplete: 'unvollständig' },
    row: (k, l) => (k.startsWith('umax.') ? `${({ wall: 'Wände', roof: 'Dach', floor: 'Boden', window: 'Fenster', door: 'Türen' } as Record<string, string>)[k.slice(5)]}: U ≤ ${l} W/m²K` : k === 'umean' ? `Mittlerer U-Wert ≤ ${l} W/m²K` : k === 'psiMax' ? `ψ ≤ ${l} W/mK` : `fRsi ≥ ${l}`),
  },
};

function worstRoom(modules: string[], s: ThermalStudySettings): { id: string; use: string; f: number } | null {
  let best: { id: string; use: string; f: number } | null = null;
  for (const id of modules) {
    if (s.zones[id]?.heated === false) continue;
    const z = zoneConditions(s.zones[id], s.climate);
    const f = fRsiMin(z.theta, z.rh, s.climate.thetaE, s.climate.thetaEMould ?? s.climate.thetaE);
    const v = Math.max(f.fMould, f.fDew);
    if (!best || v > best.f) best = { id, use: z.use, f: v };
  }
  return best;
}

export function buildThermalReport(inp: ThermalReportInput): ThermalReportOutput {
  const { lang, settings: s, result: r, env, lib } = inp;
  const L = THERMAL_LABELS[lang];
  const C = CAP_LABELS[lang];
  const N = (v: number | undefined, d = 2) => nb(lang, v, d);
  const blocks: Block[] = [];
  const recLabels = L.record;
  const h1 = (num: string, text: string) => blocks.push({ t: 'heading', level: 1, num, text });
  const h2 = (num: string, text: string) => blocks.push({ t: 'heading', level: 2, num, text });
  const para = (text: string, o: Partial<{ size: number; bold: boolean; italic: boolean; color: string; after: number }> = {}) => blocks.push({ t: 'para', text, ...o });
  const table = (cols: TableCol[], rows: Cell[][], note?: string) => blocks.push({ t: 'table', cols, rows, note });
  const record = (rec: CalcRecord) => blocks.push({ t: 'record', rec, labels: recLabels });
  const elementLabel = (e: EnvelopeElement) => L.elements[e];
  const verdict = r.verdict;
  const target = s.target.value;
  const records: CalcRecord[] = [];

  // ─── données ───
  const wc = wallConstruction(s, lib);
  const wlib = studyLibrary(s, lib);
  const wr = wc ? computeConstruction(wc, wlib) : null;
  // paroi dessinée couche par couche dans les détails (montants, membranes, bardage) : pas pour le panneau Viewbox
  const drawn = withLining(withPose(buildWithWall(s.build, wlib.constructions.get(s.wall), wlib), s.wallPose), s.lining).wall.draw;
  const framingIn = (t: string) => L.t.framingWords.reduce((a, [fr, x]) => a.replace(new RegExp(`(^|\\s)${fr}(\\s|$)`, 'g'), `$1${x}$2`), t);
  const displayLegend = L.t.displayLegend;
  // coupes en matériaux (toiture, plancher, jonctions) : couleur et nom de chaque matériau dans la langue du rapport
  const colorOfKey = (key: string) => {
    const m = wlib.materials.get(key);
    if (m) return m.color ?? FAMILY_COLOR[m.family];
    const p = wlib.products.get(key);
    return p?.color ?? FAMILY_COLOR[p?.family ?? 'other'];
  };
  const shortName = (key: string) => nameOf(wlib, key, lang).replace(/\s*\((générique|generisch|generic)[^)]*\)/i, '');
  const matLabel = (key: string) => (key === 'AIR' ? L.t.layerAir : shortName(key));
  const displayName = (g: { material?: string; style: string }) =>
    !g.material ? null : g.style === 'batten' ? `${shortName(g.material)} — ${L.t.battenShort}` : g.style === 'outside' ? `${shortName(g.material)} — ${L.t.notCalculated}` : shortName(g.material);
  const materialFigure = (spec: DetailSpec, res: DetailResult | undefined, caption: string, period = false) => {
    const named = new Set((spec.display ?? []).map((g) => displayName(g)).filter(Boolean));
    const win = period ? periodWindow(spec) : undefined;
    const groups = materialLegendGroups(spec, win);
    blocks.push({
      t: 'figure',
      h: materialFigureHeight(spec, 170, groups.length + named.size, win),
      svg: (x, y, w, h) =>
        materialSectionSvg(spec, res, { x: x + 4, y, w: w - 8, h }, { colorOf: colorOfKey, label: (k) => matLabel(k), air: L.t.airLabels, display: displayLegend, displayNames: displayName, mm: (t) => `${N(t, t < 10 && t % 1 ? 1 : 0)} mm`, ...(win ? { window: win } : {}) }),
      caption,
    });
  };
  // paroi composée sans nom saisi : son nom refait dans la langue du rapport
  const wallNameOf = (key: string) => {
    const c = wlib.constructions.get(key);
    const rc = (c as (typeof c & { recipe?: WallRecipe }) | undefined)?.recipe;
    if (!c) return key;
    return lang !== 'fr' && rc && !rc.name?.trim() ? recipeName(rc, (k) => nameOf(lib, k, lang).replace(/\s*\((générique|generisch|generic)[^)]*\)/i, ''), lang) : (CONSTRUCTION_NAMES[key]?.[lang as 'en' | 'de'] ?? c.name);
  };
  const wallName = wc ? wallNameOf(s.wall) : s.wall;
  const capped = r.locations.filter((l) => fabricatedCap(l)).length;
  const risky = r.locations.filter((l) => l.mould && !l.mould.ok);
  const codes = capCodes(r.locations);
  const heated = inp.modules.filter((m) => s.zones[m.id]?.heated !== false);
  const levels = [...new Set(inp.modules.map((m) => m.level))].length;
  const bridgesH = r.postes.filter((p) => p.kind === 'bridge').reduce((a, p) => a + (p.H ?? 0), 0);
  // bâtiment chauffé voisin décrit (lame d'air, température) : b des façades mitoyennes
  const nbS = s.heatedNeighbour;
  const nbDesc = nbS ? L.t.neighbourDesc(nbS.label, nbS.theta !== undefined ? N(nbS.theta, 0) : undefined, nbS.gap, nbS.gapMm ? N(nbS.gapMm, 0) : undefined) : '';
  const bRange = (b?: { min: number; max: number; mean: number }) => (!b ? N(0, 0) : b.max - b.min < 0.005 ? N(b.mean, 2) : L.t.range(N(b.min, 2), N(b.max, 2)));
  const posteLabel = (key: string, kind: 'surface' | 'bridge'): string => {
    if (key === 'adiabatic') return L.t.adiabaticRow(bRange(r.bAdiabatic));
    if (kind === 'surface' && key.startsWith('wall:')) return `${elementLabel('wall')} — ${wallNameOf(key.slice(5))}`;
    if (kind === 'surface') return elementLabel(key as EnvelopeElement);
    if (key === 'points3d') return L.t.pointsTitle;
    if (key === 'elements') return L.t.elementsTitle;
    const b = r.bridges.find((x) => x.cls === key);
    const base = L.classes[key as JunctionClass] ?? key;
    if (!b) return base;
    if (b.variants.length === 1) return b.variants[0].cap ? `${base} (${capTextIn(lang, b.cls, b.variants[0].cap)})` : base;
    return `${base} (${L.t.capsCount(b.capped, b.count)})`;
  };
  const postes = r.postes.map((p) => ({ ...p, label: posteLabel(p.key, p.kind) }));
  const reasons: string[] = [];
  const BL = BILAN_LABELS[lang];
  const RQ = REQ_TEXT[lang];
  const byReq = r.verdictBasis === 'requirement' && !!s.requirement && !!r.requirements;
  const reqText = s.requirement ? requirementTextIn(lang, s.requirement) : undefined;
  const verdictSentence = byReq ? BL.verdictSentence : L.verdictSentence;
  if (byReq && r.requirements) {
    for (const x of r.requirements.rows) if (x.verdict !== 'ok') reasons.push(BL.reasonRow(RQ.row(x.key, N(x.limit, 2)), x.value !== undefined ? N(x.value, 3) : '—', x.verdict));
    if (r.Umean !== undefined) reasons.push(BL.reasonTarget(N(r.Umean, 3), N(target, 2), r.targetVerdict));
  } else if (r.Umean !== undefined) reasons.push(verdict === 'fail' ? L.t.reasonFail(N(r.Umean, 3), N(target, 2)) : L.t.reasonOk(N(r.Umean, 3), N(target, 2)));
  if (r.quality === 'incomplete') reasons.push(L.t.reasonIncomplete);
  else if (r.quality === 'suggested') reasons.push(L.t.reasonSuggested);
  if (!byReq && verdict === 'limit' && r.eta !== undefined && r.eta > 0.95) reasons.push(L.t.reasonLimit);
  if (risky.length) reasons.push(L.t.riskLeft(risky.length));
  const fieldRisk = (r.fields ?? []).filter((f) => f.mould && !f.mould.ok);
  if (fieldRisk.length) reasons.push(L.t.fieldsRisk(fieldRisk.length));

  // ─── 1 synthèse ───
  h1('1', L.s.summary);
  para(L.t.intro(heated.length, levels, defaultTextIn(lang, s.climate.place)));
  // lot 1 : quatre statuts séparés (cible, entrées, humidité, procédure) et la conclusion globale en tête
  const SL = STATUS_LABELS[lang];
  const st = studyStatuses({ ...r, jurisdiction: s.jurisdiction, project: s.project });
  blocks.push({
    t: 'callout',
    verdict: GLOBAL_VERDICT[st.global.level],
    title: `${SL.head.global} : ${SL.global(st.global)}`,
    lines: [
      `${SL.head.target} — ${SL.level[st.target.level]} : ${SL.target(st.target, N)}`,
      `${SL.head.inputs} — ${SL.level[st.inputs.level]} : ${SL.inputs(st.inputs)}`,
      `${SL.head.moisture} — ${SL.level[st.moisture.level]} : ${SL.moisture(st.moisture)}`,
      // lot 8 : juridiction choisie ou à compléter, besoin de chauffage non calculé, dérogation (jamais « accordée » sans preuve)
      `${SL.head.regulatory} — ${SL.level[st.regulatory.level]} : ${regulatoryTextIn(lang, st.regulatory, s.jurisdiction, N)}`,
    ],
  });
  para(`${verdictSentence[verdict]}. ${byReq && reqText ? BL.basisReq(reqText.name) : BL.basisTarget}`, { size: SIZE.small, color: GREY });
  para(L.t.statusTitle, { bold: true });
  blocks.push({ t: 'bullets', items: reasons.length ? reasons : [L.t.comparedQuantity(N(target, 2))] });
  para(L.t.statusProvisional, { size: SIZE.small, color: GREY });
  // identification du calcul : affaire, révision du modèle, version du moteur (de l'affaire jusqu'à la grandeur affichée)
  para(SL.identity.title, { bold: true });
  blocks.push({
    t: 'kv',
    rows: [
      [SL.identity.project, s.project?.number || s.project?.name ? projectText(s.project) : `${inp.project.number || '—'} — ${inp.project.name || '—'}`],
      [SL.identity.variant, inp.version],
      [SL.identity.revision, s.revision ? `${s.revision.label ?? s.revision.id}${s.revision.at ? ` (${fmtDate(new Date(s.revision.at))})` : ''}` : `${inp.model.fileName} (${inp.model.date})`],
      [SL.identity.engine, r.engine ?? '—'],
      [SL.identity.date, fmtDate(inp.date)],
      ...(s.origin ? ([[SL.identity.origin, projectText(s.origin)]] as Array<[string, string]>) : []),
      ...(s.migrations?.length ? ([[SL.identity.migrations, s.migrations.map((m) => m.id).join(', ')]] as Array<[string, string]>) : []),
    ],
    labelWidth: 70,
  });
  h2('1.1', L.t.keyFigures);
  const kv: Array<[string, string]> = [
    ...(byReq && reqText ? ([[BL.kvRequirement, `${reqText.name} — ${RQ.verdict[verdict]}`]] as Array<[string, string]>) : []),
    [L.t.Umean, `${N(r.Umean, 3)} W/m²K`],
    [byReq ? BL.kvTarget : L.t.target, `≤ ${N(target, 2)} W/m²K`],
    [L.t.eta, N(r.eta, 2)],
    [L.t.Req, r.Umean ? `${N(1 / r.Umean, 2)} m²K/W` : '—'],
    [L.t.HT, `${N(r.H, 1)} W/K`],
    [L.t.area, `${N(r.area, 1)} m²`],
    ...(r.areaAdiabatic ? ([[L.t.areaAdiabatic, `${N(r.areaAdiabatic, 1)} m²`], [L.t.UmeanAll, `${N(r.UmeanAll, 3)} W/m²K`]] as Array<[string, string]>) : []),
    [L.t.bridgesShare, r.H ? `${N((bridgesH / r.H) * 100, 0)} %` : '—'],
  ];
  if (r.doorNeeded !== undefined) kv.push([L.t.doorNeeded, r.doorNeeded > 0 ? `≤ ${N(r.doorNeeded, 2)} W/m²K` : L.t.doorNeededNone]);
  if (r.doorRecommended !== undefined && env.totals.door > 0) kv.push([L.t.doorRecommended, `U ≤ ${N(r.doorRecommended, 1)} W/m²K`]);
  blocks.push({ t: 'kv', rows: kv, labelWidth: 95 });
  para(L.t.comparedQuantity(N(target, 2)), { size: SIZE.small, color: GREY });
  h2('1.2', L.t.weighsMost);
  blocks.push({ t: 'figure', h: Math.min(10, postes.filter((p) => (p.H ?? 0) > 0).length) * 5.2 + 2, svg: (x, y, w, h) => postesBarsSvg(postes, { x, y, w, h }, (v, d) => N(v, d)) });
  para(r.locations.length ? L.t.mouldSummary(risky.length, capped, r.locations.length) : L.t.mouldNone);

  // ─── 2 bases ───
  h1('2', L.s.basis);
  h2('2.1', L.s.norms);
  blocks.push({ t: 'bullets', items: L.t.normsList });
  h2('2.2', L.s.conventions);
  blocks.push({ t: 'bullets', items: L.t.conventionsList });
  table(
    [
      { title: L.t.rsTable.face, w: 1.2 },
      { title: L.t.rsTable.flow, w: 2.5 },
      { title: L.t.rsTable.value, w: 1, align: 'end' },
    ],
    L.t.rsTable.rows,
  );
  h2('2.3', L.s.climate);
  blocks.push({
    t: 'kv',
    rows: [
      [L.t.climateRows.place, defaultTextIn(lang, s.climate.place)],
      [L.t.climateRows.thetaE, `${N(s.climate.thetaE, 1)} °C`],
      [L.t.climateRows.thetaEMould, `${N(s.climate.thetaEMould ?? s.climate.thetaE, 1)} °C`],
      [L.t.climateRows.source, defaultTextIn(lang, s.climate.source)],
    ],
    labelWidth: 80,
  });
  h2('2.4', L.s.rooms);
  table(
    L.t.roomsCols.map((t, k) => ({ title: t, w: k === 1 ? 2.4 : 1, align: k >= 3 ? ('end' as const) : undefined })),
    inp.modules.map((m) => {
      const z = zoneConditions(s.zones[m.id], s.climate);
      const on = s.zones[m.id]?.heated !== false;
      const f = fRsiMin(z.theta, z.rh, s.climate.thetaE, s.climate.thetaEMould ?? s.climate.thetaE);
      return [m.id, L.uses[z.use], on ? L.t.heated : L.t.unheated, N(z.theta, 0), N(z.rh * 100, 0), on ? fmtFRsi(Math.max(f.fMould, f.fDew), lang) : '—'];
    }),
  );
  // lot 6 : limites de la méthode dès qu'une humidité est calculée (occupation, douches, combustion)
  if (inp.modules.some((m) => s.zones[m.id]?.moisture && s.zones[m.id]?.rh === undefined)) para(HUM[lang].limits, { size: SIZE.small, color: GREY });
  h2('2.5', L.s.target);
  para(L.t.comparedQuantity(N(target, 2)));
  if (s.target.source) para(`${L.t.targetSource} : ${defaultTextIn(lang, s.target.source)}`.replace(' : ', lang === 'fr' ? ' : ' : ': '), { size: SIZE.small, color: GREY });

  // ─── 3 enveloppe ───
  h1('3', L.s.envelope);
  para(L.t.envelopeIntro);
  h2('3.1', L.s.envelopePlan);
  const sidesMap = new Map(inp.sides.map((x) => [x.id, { a: x.a, b: x.b }]));
  blocks.push({ t: 'figure', h: 90, svg: (x, y, w, h) => envelopePlanSvg(inp.modules, env, sidesMap, s.zones, { x, y, w, h }, { uses: L.uses, kinds: FACADE_LABELS[lang].kinds, unheated: L.t.unheated }) });
  // façades vues de l'extérieur (une figure par groupe de façades, même échelle partout)
  const runs = facadeRuns(env.facades);
  if (runs.length) {
    h2('3.2', L.s.facades);
    para(FACADE_LABELS[lang].note, { size: SIZE.small, color: GREY });
    const FW = A4.w - PAGE.left - PAGE.right;
    const FT = 2.3;
    const scale = facadesLayout(runs, FW, { maxScale: 1 / 75, text: FT, lang }).s;
    const chunks: FacadeRun[][] = [];
    for (const r of runs) {
      const last = chunks[chunks.length - 1];
      if (last && facadesSvg([...last, r], { x: 0, y: 0, w: FW }, lang, { maxScale: scale, text: FT }).height <= 120) last.push(r);
      else chunks.push([r]);
    }
    for (const c of chunks) {
      const h = facadesSvg(c, { x: 0, y: 0, w: FW }, lang, { maxScale: scale, text: FT }).height + 2;
      blocks.push({ t: 'figure', h, svg: (x, y, w) => facadesSvg(c, { x, y, w }, lang, { maxScale: scale, text: FT }).svg });
    }
  }
  h2(runs.length ? '3.3' : '3.2', L.s.surfaces);
  const els: EnvelopeElement[] = ['wall', 'roof', 'floor', 'door', 'glazing'];
  table(
    L.t.surfacesCols.map((t, k) => ({ title: t, w: k === 0 ? 2 : 1.2, align: k ? ('end' as const) : undefined })),
    els
      .filter((e) => (s.overrides.areas?.[e] ?? env.totals[e]) > 0)
      .map((e) => [elementLabel(e), N(s.overrides.areas?.[e] ?? env.totals[e], 2), N(env.surfaces.filter((x) => x.element === e && x.b !== undefined).reduce((a, x) => a + x.area, 0), 2)]),
  );
  if (env.surfaces.some((x) => x.b !== undefined)) para(L.t.unheatedNote, { size: SIZE.small, color: GREY });
  h2(runs.length ? '3.4' : '3.3', L.s.lengths);
  const classes = Object.keys(L.classes) as Array<keyof typeof L.classes>;
  table(
    L.t.lengthsCols.map((t, k) => ({ title: t, w: k === 0 ? 2.6 : 1, align: k ? ('end' as const) : undefined })),
    classes
      .filter((c) => (s.overrides.lengths?.[c] ?? env.lengths[c] ?? 0) > 0)
      .map((c) => [L.classes[c], String(env.bridges.filter((b) => b.cls === c).length), N(s.overrides.lengths?.[c] ?? env.lengths[c] ?? 0, 1)]),
  );
  // registre des faces (lot 2)
  if (r.faces?.length) {
    h2(runs.length ? '3.5' : '3.4', CONTRIB_LABELS[lang].register.title);
    blocks.push(...faceRegisterBlocks(lang, r.faces));
  }

  // ─── 4 parois ───
  h1('4', L.s.parts);
  h2('4.1', L.s.walls);
  para(L.t.wallIntro(wallName));
  if (wr && wc) {
    table(
      L.t.layersCols.map((t, k) => ({ title: t, w: k === 0 ? 3 : 1, align: k && k < 4 ? ('end' as const) : undefined })),
      wr.layers.map((l, k) => {
        const ref = wc.layers[k]?.ref ?? {};
        const bt = wc.layers[k]?.battens;
        const nm = `${l.role === 'air' ? L.t.layerAir : nameOf(lib, ref, lang) || l.name}${bt ? ` ${L.t.battensIn(N(bt.width, 0), N(bt.spacing, 0), !l.excluded && l.vent !== 'ventilated')}` : ''}`;
        const st = l.status === 'known' ? L.t.statusKnown : l.status === 'suggested' ? L.t.statusSuggested : L.t.statusMissing;
        if (l.excluded) return [nm, N(l.thickness, l.thickness < 1 ? 1 : 0), '—', '—', { text: L.t.notCalculated, color: GREY }];
        return [nm, N(l.thickness, l.thickness < 1 ? 1 : 0), N(l.lambda, 3), N(l.R, 3), { text: st, color: l.status === 'known' ? VERDICT_COLORS.ok : l.status === 'suggested' ? VERDICT_COLORS.limit : VERDICT_COLORS.fail }];
      }),
    );
    if (s.lining?.t) para(L.t.lining(s.lining.t));
    const wp = inp.periods.wall;
    if (wp) {
      // coupe en matériaux, couches numérotées de l'intérieur vers l'extérieur
      const colorOf = (key: string) => {
        const m = wlib.materials.get(key);
        if (m) return m.color ?? FAMILY_COLOR[m.family];
        const p = wlib.products.get(key);
        return p?.color ?? FAMILY_COLOR[p?.family ?? 'other'];
      };
      const short = (t: string) => t.replace(/\s*\((générique|generisch|generic)[^)]*\)/i, '');
      const callouts: Array<{ y: number; text: string }> = [];
      if (drawn) {
        const bands = placedBands(drawn);
        const warm = bands.filter((b) => b.index >= 0).sort((a, b) => a.index - b.index);
        for (const b of warm) {
          const l = drawn.layers[b.index];
          const nm = l.material === 'AIR' ? `${L.t.layerAir} ${N(l.t, 0)} mm` : l.material.startsWith('PIR-022') && b.index === 0 && s.lining?.t ? L.t.lining(s.lining.t).replace(/\.$/, '') : `${short(nameOf(wlib, l.material, lang))}${l.membrane ? '' : ` ${N(l.t, l.t < 1 ? 1 : 0)} mm`}`;
          const studs = drawn.framing?.layer === b.index ? ` ${L.t.studsIn(framingIn(drawn.framing.name), N(drawn.framing.spacing, 0))}` : '';
          const bat = l.battens ? ` ${L.t.battensIn(N(l.battens.width, 0), N(l.battens.spacing, 0), true)}` : '';
          callouts.push({ y: -(b.d0 + b.d1) / 2, text: `${nm}${studs}${bat}` });
        }
        const vb = bands.find((x) => x.kind === 'vented');
        if (vb && drawn.vented) callouts.push({ y: -(vb.d0 + vb.d1) / 2, text: `${L.t.ventedLayer(N(drawn.vented, 0))}${drawn.ventedBattens ? ` ${L.t.battensIn(N(drawn.ventedBattens.width, 0), N(drawn.ventedBattens.spacing, 0), false)}` : ''}` });
        for (const b of bands.filter((x) => x.index <= -2)) {
          const l = b.l;
          if (l) callouts.push({ y: -(b.d0 + b.d1) / 2, text: `${short(nameOf(wlib, l.material, lang))} ${N(l.t, l.t < 1 ? 2 : 0)} mm — ${L.t.notCalculated}` });
        }
      } else {
        const bw0 = s.build.wall;
        if (s.lining?.t) callouts.push({ y: -(bw0.recess + bw0.t + s.lining.t / 2), text: L.t.lining(s.lining.t).replace(/\.$/, '') });
        callouts.push({ y: -(bw0.recess + bw0.t / 2), text: `${wallName} (${N(bw0.t, 0)} mm)` });
      }
      blocks.push({
        t: 'figure',
        h: 62,
        svg: (x, y, w, h) => layeredSectionSvg(wp.spec, { x: x + 6, y, w: w - 12, h }, colorOf, callouts, L.t.sectionSides),
        caption: L.t.wallSectionCaption(wallName),
      });
    }
    if (drawn) {
      const ep = effectivePose(drawn);
      const poseText = ep.flush ? L.t.wallPoseFlush(N(ep.out, 0)) : ep.cladding ? L.t.wallPoseCladding : L.t.wallPose(ep.out > 0 ? N(ep.out, 0) : null, ep.overPosts, ep.overRims);
      para(`${L.t.wallDrawnNote} ${poseText}`, { size: SIZE.small, color: GREY });
    }
  }
  if (wr && wc && drawn?.framing && inp.periods.wall?.res.Ueq !== undefined) {
    const wp = inp.periods.wall;
    para(L.t.wallFraming(framingIn(drawn.framing.name), N(drawn.framing.spacing, 0), N(wp.res.Ueq, 3)));
    const recP: CalcRecord = {
      key: 'thermal.Ueq',
      title: L.rec.Ueq(wallName),
      clause: L.rec.clauseUeq,
      formula: 'U = L2D / b',
      withValues: `U = ${N(wp.res.L2D, 4)} / ${N((wp.res.periodWidth ?? 1000) / 1000, 3)} = ${N(wp.res.Ueq, 3)} W/m²K`,
      result: wp.res.Ueq,
    };
    record(recP);
    records.push(recP);
  } else if (wr && wc) {
    const recW: CalcRecord = {
      key: 'thermal.U',
      title: L.rec.U(wallName),
      clause: L.rec.clauseU,
      formula: 'R_T = Rsi + Σ R + Rse ; U = 1 / R_T',
      withValues: `R_T = ${N(wr.rsi, 2)} + ${wr.layers.filter((l) => l.R !== undefined && !l.excluded).map((l) => N(l.R as number, 3)).join(' + ')} + ${N(wr.rse, 2)} = ${N(wr.RT, 3)} m²K/W ; U = ${N(wr.Uc ?? wr.U, 3)} W/m²K`,
      result: wr.Uc ?? wr.U,
    };
    if (lang === 'en') recW.formula = recW.formula.replace(' ; ', '; ');
    if (lang === 'en') recW.withValues = recW.withValues.replace(' ; ', '; ');
    record(recW);
    records.push(recW);
  }
  // murs façade par façade : autres types de mur, côtés contre un bâtiment chauffé / un local non chauffé
  const otherWalls = r.postes.filter((p) => p.key.startsWith('wall:'));
  if (otherWalls.length) {
    para(L.t.otherWalls);
    table(
      L.t.otherWallsCols.map((t, k) => ({ title: t, w: k === 0 ? 3 : 1, align: k ? ('end' as const) : undefined })),
      otherWalls.map((p) => [wallNameOf(p.key.slice(5)), N(p.value, 3), N(p.qty, 1), N(p.H, 1)]),
    );
  }
  const runsS = facadeRuns(env.facades);
  const exposed = runsS.flatMap((run) => {
    const ex = run.sides.map((id) => s.sides?.[id]?.exposure).find(Boolean);
    if (!ex) return [];
    const b = s.sides?.[run.sides[0]]?.b;
    if (ex === 'heated' && nbS) {
      const bs = run.sides.map((id) => sideB(s, id));
      return [nbS.gap === 'open' ? L.t.sideNeighbourOpen(run.letter, nbDesc) : L.t.sideNeighbour(run.letter, nbDesc, bRange({ min: Math.min(...bs), max: Math.max(...bs), mean: bs[0] }))];
    }
    return [ex === 'heated' ? L.t.sideHeated(run.letter) : L.t.sideUnheated(run.letter, N(b ?? 0.5, 2))];
  });
  if (exposed.length) blocks.push({ t: 'bullets', items: exposed, size: SIZE.small });
  const bw = s.build;
  const W = BUILD_WORDS[lang];
  const periodRecord = (name: string, p: { spec: DetailSpec; res: DetailResult }): CalcRecord => ({
    key: 'thermal.Ueq',
    title: L.rec.Ueq(name),
    clause: L.rec.clauseUeq,
    formula: 'U = L2D / b',
    withValues: `U = ${N(p.res.L2D, 4)} / ${N((p.res.periodWidth ?? 1000) / 1000, 3)} = ${N(p.res.Ueq, 3)} W/m²K`,
    result: p.res.Ueq,
  });
  h2('4.2', L.s.roof);
  para(L.t.roofIntro);
  // couches libres (toiture / plancher composés dans l'étude) : nom du matériau dans la langue + épaisseur
  const lay = (l: { material: string; t: number }) => `${nameOf(lib, l.material, lang)} ${N(l.t, l.t < 1 ? 1 : 0)} mm`;
  const joistText = (j: { b: number; h: number; t: number; shape?: string; material?: string }, def: 'c' | 'tube') => {
    const shape = j.shape ?? def;
    if (shape === 'solid') return `${j.material ? nameOf(lib, j.material, lang) : W.solid} ${j.b} × ${j.h}`;
    return `${shape === 'tube' ? W.tube : W.channel} ${j.b} × ${j.h} × ${j.t}${j.material && j.material !== 'ACIER' ? ` (${nameOf(lib, j.material, lang)})` : ''}`;
  };
  const panelIsSandwich = !!bw.roof.panel.skins;
  para(
    L.t.roofBuild(
      `${nameOf(lib, bw.roof.ins.material, lang)} ${bw.roof.ins.t} mm`,
      `${joistText(bw.roof.joist, 'c')} @ ${N(bw.roof.joist.spacing, 0)} mm`,
      [panelIsSandwich ? `${W.panel} ${bw.roof.panel.t} mm` : lay(bw.roof.panel), ...(bw.roof.above ?? []).map(lay)].join(', '),
      [bw.roof.membrane ? lay(bw.roof.membrane) : '', (bw.roof.below ?? []).length ? `${W.ceiling} : ${(bw.roof.below ?? []).map(lay).join(' + ')}`.replace(' : ', lang === 'fr' ? ' : ' : ': ') : ''].filter(Boolean).join(' ; '),
    ),
  );
  if (inp.periods.roof) {
    materialFigure(inp.periods.roof.spec, inp.periods.roof.res, L.t.materialCaption(L.t.roofSectionName), true);
    para(L.t.periodLine(N(inp.periods.roof.res.Ueq, 3), N(inp.periods.roof.res.periodWidth ?? 0, 0)));
    const rec = periodRecord(L.s.roof, inp.periods.roof);
    record(rec);
    records.push(rec);
  }
  h2('4.3', L.s.floor);
  para(L.t.floorIntro);
  para(
    L.t.floorBuild(
      [...(bw.floor.finish ? [lay(bw.floor.finish)] : []), ...[...(bw.floor.above ?? [])].reverse().map(lay), lay(bw.floor.board)].join(', '),
      `${nameOf(lib, bw.floor.ins.material, lang)} ${bw.floor.ins.t} mm`,
      `${joistText(bw.floor.joist, 'tube')} @ ${N(bw.floor.joist.spacing, 0)} mm`,
      [bw.floor.under ? L.t.under(bw.floor.under.t) : '', (bw.floor.below ?? []).length ? `${W.underAll} : ${(bw.floor.below ?? []).map(lay).join(' + ')}`.replace(' : ', lang === 'fr' ? ' : ' : ': ') : ''].filter(Boolean).join(', '),
      bw.floor.channel === 'filled' ? L.t.floorChannel.filled : L.t.floorChannel.underFlange,
    ),
  );
  if (inp.periods.floor) {
    materialFigure(inp.periods.floor.spec, inp.periods.floor.res, L.t.materialCaption(L.t.floorSectionName), true);
    para(L.t.periodLine(N(inp.periods.floor.res.Ueq, 3), N(inp.periods.floor.res.periodWidth ?? 0, 0)));
    const rec = periodRecord(L.s.floor, inp.periods.floor);
    record(rec);
    records.push(rec);
  }
  h2('4.4', L.s.openings);
  const doorFrom =
    s.door.mode === 'custom' && s.door.U ? L.t.doorFrom.custom : s.door.mode === 'class' && s.door.U ? L.t.doorFrom.class : r.doorRecommended === undefined ? L.t.doorFrom.default : (r.doorNeeded ?? 0) < DOOR_CLASSES[DOOR_CLASSES.length - 1] ? L.t.doorFrom.best : L.t.doorFrom.recommended;
  const openRows: Cell[][] = [];
  if (env.totals.door > 0 || (s.overrides.areas?.door ?? 0) > 0) openRows.push([L.elements.door, N(s.overrides.areas?.door ?? env.totals.door, 2), N(r.U.door, 2), doorFrom]);
  if (r.U.glazing !== undefined) openRows.push([L.elements.glazing, N(s.overrides.areas?.glazing ?? env.totals.glazing, 2), N(r.U.glazing, 2), s.glazingU ? L.t.glazingFrom.typed : L.t.glazingFrom.single]);
  if (openRows.length)
    table(
      L.t.openingsCols.map((t, k) => ({ title: t, w: k === 3 ? 3 : 1, align: k && k < 3 ? ('end' as const) : undefined })),
      openRows,
    );
  else para(L.t.noOpenings);
  if (r.openFacadeArea) para(L.t.openFacade(N(r.openFacadeArea, 1)), { size: SIZE.small, color: GREY });
  if ((env.lengths['door-install'] ?? 0) > 0) para(L.t.doorPsi(N(s.door.psi, 2)), { size: SIZE.small, color: GREY });

  // ─── 5 ponts thermiques ───
  h1('5', L.s.bridges);
  para(L.t.bridgesIntro);
  h2('5.1', L.s.bridgeOverview);
  const hum = HUM[lang];
  table(
    L.t.bridgesCols.map((t, k) => ({ title: t, w: k === 0 ? 2.8 : k === 6 ? 1.5 : 1, align: k && k < 6 ? ('end' as const) : undefined })),
    r.bridges.map((b) => {
      const st: Cell = b.mould ? { text: b.mould.ok ? hum.ok : b.mould.dew ? hum.dew : hum.mould, icon: b.mould.ok ? 'ok' : 'fail' } : '—';
      return [L.classes[b.cls], N(b.length, 1), N(b.psi, 3), N(b.H, 1), L.t.capsCount(b.capped, b.count), fmtFRsi(b.fRsi, lang), st];
    }),
  );
  const stackL = s.overrides.lengths?.['stack-edge'] ?? env.lengths['stack-edge'] ?? 0;
  const stackGapMm = N(s.build.stack?.gap ?? STACK_GAP, 0);
  const stackBandMm = stackMode(s) === 'insulated' ? N(s.stackBand ?? STACK_BAND, 0) : '';
  const stackOpenNote = stackL <= 0 && stackMode(s) === 'open' && env.counts.levels > 1;
  if (stackL > 0) para(stackBandMm ? L.t.stackNoteBand(stackGapMm, stackBandMm) : L.t.stackNote(stackGapMm), { size: SIZE.small, color: GREY });
  else if (stackOpenNote) para(L.t.stackOpen, { size: SIZE.small, color: GREY });
  let n5 = 1;
  for (const b of r.bridges) {
    n5++;
    h2(`5.${n5}`, L.classes[b.cls]);
    const variants = inp.variant === 'detailed' ? b.variants : b.variants.slice(0, 1);
    if (b.variants.length > 1)
      para(`${L.t.capVariants} : ${b.variants.map((v) => `${capTextIn(lang, b.cls, v.cap)} — ${v.count} × (${N(v.length, 1)} m), ψ ${N(v.psi, 3)}`).join(' ; ')}`.replace(' : ', lang === 'fr' ? ' : ' : ': '), { size: SIZE.small });
    for (const v of variants) {
      const d = inp.details.find((x) => x.cls === b.cls && JSON.stringify(x.cap) === JSON.stringify(v.cap));
      if (!d) continue;
      const name = `${L.classes[b.cls]} — ${capTextIn(lang, b.cls, v.cap)}`;
      const theta = d.spec.theta ?? { in: 20, out: -10 };
      // la coupe en matériaux d'abord (de quoi c'est fait), puis le champ de températures calculé
      if (v === variants[0]) materialFigure(d.spec, d.res, L.t.materialCaption(name));
      blocks.push({
        t: 'figure',
        h: detailFigureHeight(d.spec, 150),
        svg: (x, y, w, h) =>
          detailSvg(d.spec, d.res, { x: x + (w - 150) / 2, y, w: 150, h }, { legend: L.t.tempLegend(N(theta.out, 0), N(theta.in, 0)), cold: L.t.coldPoint, thetaE: theta.out, thetaI: theta.in, fmt: (t) => N(t, 0), display: displayLegend, air: L.t.airLabels, sides: L.t.sectionSides }),
        caption: L.t.detailCaption(name),
      });
      para(L.t.detailFacts(N(d.res.psiE, 3), fmtFRsi(d.res.fRsi, lang), N(d.res.thetaSiMin, 1)), { size: SIZE.small });
      const flanks = d.res.flanks.filter((f) => f.Uused !== undefined);
      const recPsi: CalcRecord = {
        key: 'thermal.psi',
        title: L.rec.psi(name),
        clause: L.rec.clausePsi,
        formula: 'ψ = L2D − Σ Uj · lj',
        withValues: `ψ = ${N(d.res.L2D, 4)} − (${flanks.map((f) => `${N(f.Uused as number, 3)} × ${N(f.lengthExt / 1000, 3)}`).join(' + ')}) = ${N(d.res.psiE, 3)} W/mK (${L.rec.dimsExt})`,
        result: d.res.psiE,
      };
      records.push(recPsi);
      if (inp.variant === 'detailed') record(recPsi);
      if (d.res.fRsi !== undefined) {
        const recF: CalcRecord = {
          key: 'thermal.fRsi',
          title: L.rec.fRsi(name),
          clause: L.rec.clauseFRsi,
          formula: 'fRsi = (θsi,min − θe) / (θi − θe)',
          withValues: `fRsi = ${N(d.res.fRsi, 3)} ; θsi,min = ${N(theta.out, 1)} + ${N(d.res.fRsi, 3)} × ${N(theta.in - theta.out, 1)} = ${N(d.res.thetaSiMin, 1)} °C`.replace(' ; ', lang === 'en' ? '; ' : ' ; '),
          result: d.res.fRsi,
        };
        records.push(recF);
      }
    }
  }

  if (r.points?.length) {
    h2(`5.${n5 + 1}`, L.t.pointsTitle);
    para(L.t.pointsIntro);
    const capsOf = (p: NonNullable<typeof r.points>[number]) =>
      [p.capPlan ? capTextIn(lang, p.kind, p.capPlan) : '', p.capRim ? `${L.t.pointZones[p.zone]} : ${capTextIn(lang, p.zone === 'top' ? 'roof-edge' : p.zone === 'bottom' ? 'floor-edge' : 'stack-edge', p.capRim)}`.replace(' : ', lang === 'fr' ? ' : ' : ': ') : '']
        .filter(Boolean)
        .join(' ; ') || L.t.noCap;
    table(
      L.t.pointsCols.map((t, k) => ({ title: t, w: k === 0 ? 2.2 : k === 1 ? 3 : 1, align: k >= 2 ? ('end' as const) : undefined })),
      r.points.map((p) => [`${L.t.pointKinds[p.kind]} × ${L.t.pointZones[p.zone]}`, capsOf(p), String(p.count), N(p.chi, 3), N(p.H, 2)]),
    );
    para(L.t.pointsTotal(N(r.Hpoints, 2)), { size: SIZE.small });
    for (const p of r.points)
      if (p.chi !== undefined && p.detail) {
        const d = p.detail;
        const rec: CalcRecord = {
          key: `thermal.chi.${p.kind}.${p.zone}`,
          title: `χ — ${L.t.pointKinds[p.kind]} × ${L.t.pointZones[p.zone]} (${capsOf(p)})`,
          clause: 'EN ISO 10211:2017 § 10.4',
          formula: 'χ = L3D − Σ L2D·l + Σ U·A',
          withValues: `χ = ${N(d.L3D, 3)} − ${N(d.L2D.plan, 3)} × ${N(d.height / 1000, 3)} − ${N(d.L2D.a, 3)} × ${N(d.wallA / 1000, 3)}${d.wallB ? ` − ${N(d.L2D.b, 3)} × ${N(d.wallB / 1000, 3)}` : ''} + Σ U·A = ${N(p.chi, 3)} W/K`,
          result: p.chi,
        };
        records.push(rec);
        if (inp.variant === 'detailed') record(rec);
      }
  }
  if (r.elements?.length) {
    h2(`5.${n5 + (r.points?.length ? 2 : 1)}`, L.t.elementsTitle);
    para(L.t.elementsIntro);
    table(
      L.t.elementsCols.map((t, k) => ({ title: t, w: k === 0 ? 2 : k === 1 ? 2.6 : 1, align: k >= 2 ? ('end' as const) : undefined })),
      r.elements.map((e) => [e.name === THERMAL_LABELS.fr.t.elementDefault[e.kind] ? L.t.elementDefault[e.kind] : e.name, e.kind === 'foot' ? L.t.elementWhere.foot : L.t.elementWhere[e.element ?? 'wall'], String(e.count), e.missing.length ? L.t.elementMissing : N(e.chi, 4), N(e.H, 2)]),
    );
    para(L.t.elementsTotal(N(r.Helements, 2)), { size: SIZE.small });
  }

  // ─── 6 humidité ───
  h1('6', L.s.moisture);
  const vap = r.vapour ?? [];
  if (vap.length) h2('6.1', L.s.surfaceMoisture);
  para(L.t.moistureIntro);
  const usesHere = [...new Set(heated.map((m) => zoneConditions(s.zones[m.id], s.climate).use))];
  table(
    L.t.roomsMouldCols.map((t, k) => ({ title: t, w: k === 0 ? 2.2 : 1, align: k ? ('end' as const) : undefined })),
    usesHere.map((u) => {
      const id = heated.find((m) => zoneConditions(s.zones[m.id], s.climate).use === u)!.id;
      const z = zoneConditions(s.zones[id], s.climate);
      const f = fRsiMin(z.theta, z.rh, s.climate.thetaE, s.climate.thetaEMould ?? s.climate.thetaE);
      return [L.uses[u as keyof typeof L.uses], N(z.theta, 0), N(z.rh * 100, 0), N(thetaSiMould(z.theta, z.rh), 1), N(f.fMould, 2), N(f.fDew, 2)];
    }),
  );
  if (!risky.length) {
    // audit Bern 08.12.2026 : pas de « aucun risque » général — combien d'endroits / de calculs, la marge la plus faible
    // et ce qu'elle devient avec 10 points d'humidité en plus
    const checked = r.locations.filter((l) => l.mould && l.fRsi !== undefined);
    const tight = checked.reduce<{ l: (typeof checked)[number]; m: number } | null>((acc, l) => {
      const m = (l.fRsi as number) - Math.max(l.mould!.fMin, l.mould!.fDew);
      return !acc || m < acc.m ? { l, m } : acc;
    }, null);
    if (tight) {
      const l = tight.l;
      const room = worstRoom(l.modules, s);
      const where = locationLabelIn(lang, l);
      para(L.t.mouldMargin(N(checked.length, 0), N(new Set(checked.map((x) => x.detailKey)).size, 0), fmtFRsi(l.fRsi, lang), fmtFRsi(Math.max(l.mould!.fMin, l.mould!.fDew), lang), where, room ? `${L.uses[room.use as keyof typeof L.uses]} (${room.id})` : '—'));
      if (room) {
        const z = zoneConditions(s.zones[room.id], s.climate);
        const rh = Math.min(0.95, z.rh + 0.1);
        const f = fRsiMin(z.theta, rh, s.climate.thetaE, s.climate.thetaEMould ?? s.climate.thetaE);
        const fmin = Math.max(f.fMould, f.fDew);
        para(L.t.mouldSensitivity(N(rh * 100, 0), fmtFRsi(fmin, lang), (l.fRsi as number) >= fmin), { size: SIZE.small });
      }
    }
    para(L.t.mouldLimits, { size: SIZE.small, color: GREY });
  } else {
    para(L.t.riskLeft(risky.length), { bold: true, color: VERDICT_COLORS.fail });
    table(
      L.t.riskCols.map((t, k) => ({ title: t, w: k === 0 ? 3 : k === 1 ? 2.2 : k === 4 ? 1.8 : 0.8, align: k === 2 || k === 3 ? ('end' as const) : undefined })),
      risky.slice(0, 60).map((l) => {
        const room = worstRoom(l.modules, s);
        // lot 6 : trois décimales et l'écart signé (deux décimales peuvent afficher 0,79 / 0,79 sous le seuil)
        const c = compareFRsi(l.fRsi, l.mould ? Math.max(l.mould.fMin, l.mould.fDew) : undefined);
        return [locationLabelIn(lang, l), capTextIn(lang, l.cls, l.cap), c ? `${fmtFRsi(l.fRsi, lang)} (${fmtFRsiGap(c.diff, lang)})` : fmtFRsi(l.fRsi, lang), fmtFRsi(l.mould ? Math.max(l.mould.fMin, l.mould.fDew) : undefined, lang), room ? `${L.uses[room.use as keyof typeof L.uses]} (${room.id})` : '—'];
      }),
    );
  }

  if (r.fields?.length) {
    para(L.t.fieldsIntro);
    table(
      L.t.fieldsCols.map((t, k) => ({ title: t, w: k === 0 ? 1.8 : k === 1 ? 2.4 : 1, align: k >= 2 && k <= 4 ? ('end' as const) : undefined })),
      r.fields.map((f) => [
        L.t.fieldElements[f.element],
        fieldName(f.name, lang),
        N(f.thetaSi, 1),
        fmtFRsi(f.fRsi, lang),
        fmtFRsi(f.mould ? Math.max(f.mould.fMin, f.mould.fDew) : undefined, lang),
        f.mould ? { text: f.mould.ok ? L.t.fieldOk : L.t.fieldRisk, color: f.mould.ok ? VERDICT_COLORS.ok : VERDICT_COLORS.fail } : '—',
      ]),
    );
  }

  // ─── 6.2 condensation dans les parois (Glaser) ───
  if (vap.length) {
    h2('6.2', L.s.interstitial);
    const v0 = vap[0];
    const roomName = v0.room.use && v0.room.use in L.uses ? L.uses[v0.room.use as keyof typeof L.uses] : v0.room.label;
    para(L.t.glaserIntro(roomName, N(v0.room.theta, 0), N(v0.room.rh * 100, 0), N(v0.thetaE, 0), N(v0.phiE * 100, 0)));
    const vName = (l: VapourLayer) => (l.key ? `${nameOf(wlib, l.key, lang)}${l.d >= 1 ? ` ${N(l.d, 0)} mm` : ''}` : /^Lame d/.test(l.name) ? L.t.layerAir : l.name);
    const atName = (v: VapourCheck, at: GlaserPoint['at'] | undefined) => {
      if (!at) return '—';
      if (at.kind === 'surface-in') return L.t.glaserAt.surfaceIn;
      if (at.kind === 'surface-out') return L.t.glaserAt.surfaceOut;
      if (at.kind === 'in') return L.t.glaserAt.in(vName(v.layers[at.layer]));
      return L.t.glaserAt.between(vName(v.layers[at.layer]), vName(v.layers[at.layer + 1]));
    };
    const G = L.t.glaserStatus;
    table(
      L.t.glaserCols.map((t, k) => ({ title: t, w: k === 1 ? 3.2 : k === 3 ? 2.4 : k === 2 || k === 5 ? 1.8 : 1, align: k === 4 ? ('end' as const) : undefined })),
      vap.map((v) => {
        const res = v.result;
        const status: Cell = res.missing.length
          ? { text: G.missing, color: VERDICT_COLORS.incomplete }
          : res.sealed
            ? { text: G.sealed, color: VERDICT_COLORS.ok }
            : res.planes.length
              ? { text: G.cond, color: VERDICT_COLORS.fail }
              : { text: res.barrier ? G.barrier : G.none, color: VERDICT_COLORS.ok };
        const monthly = v.monthly ? (v.monthly.none ? G.noneMonthly : v.monthly.dries ? G.dries(N(v.monthly.max, 0)) : G.notDry(N(v.monthly.left, 0))) : '—';
        return [L.t.glaserElements[v.element], v.layers.map(vName).join(' · '), status, res.planes.length ? atName(v, res.points[res.planes[0].index].at) : '—', res.planes.length ? N(res.perDay, 1) : '—', monthly];
      }),
    );
    const miss = vap.flatMap((v) => v.layers.filter((l) => !l.tight && l.sd === undefined).map(vName));
    if (miss.length) para(L.t.glaserMissing([...new Set(miss)].join(', ')), { size: SIZE.small, color: VERDICT_COLORS.incomplete });
    const monthsSrc = s.climate.monthsAuto ? L.t.powerSource(s.climate.monthsAuto) : (s.climate.monthsSource ?? '');
    para(vap.some((v) => v.monthly) ? L.t.glaserMonths(monthsSrc) : L.t.glaserNoMonths, { size: SIZE.small, color: GREY });
    const designOnly = vap.filter((v) => v.result.planes.length && !v.result.missing.length && v.monthly && (v.monthly.none || v.monthly.dries));
    if (designOnly.length) para(L.t.glaserDesignVsMonthly(designOnly.map((v) => L.t.glaserElements[v.element]).join(', ')), { size: SIZE.small });
    for (const v of vap.filter((x) => x.result.planes.length && !x.result.missing.length))
      blocks.push({ t: 'figure', h: 46, svg: (x, y, w, h) => glaserSvg(v, { x, y, w, h }, { title: L.t.glaserElements[v.element], legend: L.t.glaserLegend, fmt: (n, d) => N(n, d) }) });
    para(L.t.glaserNote, { size: SIZE.small, color: GREY });
  }

  // ─── 6.3 couches à mettre en œuvre (T14) ───
  if (r.sheets?.length) {
    const LR = LAYERS_REPORT[lang];
    h2(vap.length ? '6.3' : '6.2', LR.title);
    para(LR.intro);
    for (const [k, sh] of r.sheets.entries()) {
      const vl = r.vapour?.[k]?.element === sh.element ? r.vapour[k].layers : undefined;
      // noms des couches dans la langue du rapport (même ordre que la condensation dans les parois)
      const names = sh.layers.map((l, i) => (vl?.[i]?.key ? nameOf(wlib, vl[i].key as string, lang) : l.name));
      const tr = new Map(sh.layers.map((l, i) => [l.name, names[i]]));
      const loc = (it: SheetItem): SheetItem => (it.p && typeof it.p.layer === 'string' && tr.has(it.p.layer) ? { ...it, p: { ...it.p, layer: tr.get(it.p.layer) as string } } : it);
      para(`${L.t.glaserElements[sh.element]}`, { bold: true });
      table(
        LR.cols.map((t, i) => ({ title: t, w: i === 0 ? 3.4 : i === 1 ? 2.2 : i === 4 ? 1.8 : 0.8, align: i === 2 || i === 3 ? ('end' as const) : undefined })),
        sh.layers.map((l, i) => [
          names[i],
          KIND_NAMES[lang][l.kind],
          l.t >= 1 ? N(l.t, 0) : '—',
          l.sd === undefined ? '—' : l.sd >= 1000 ? '∞' : N(l.sd, l.sd < 1 ? 2 : 1),
          [l.airtight ? LR.airtight : '', l.vapour ? LR.vapour : ''].filter(Boolean).join(', '),
        ]),
      );
      blocks.push({ t: 'bullets', items: sh.items.map((it) => `${sheetText(loc(it), lang)}${it.computed ? '' : ` ${LR.rule}`}`), size: SIZE.small });
      if (sh.montage.length) {
        para(LR.montage, { bold: true, size: SIZE.small });
        blocks.push({ t: 'bullets', items: sh.montage.map((it) => sheetText(loc(it), lang)), size: SIZE.small });
      }
    }
    if (r.montage?.length) {
      para(LR.quantities, { bold: true });
      table(
        LR.qcols.map((t, i) => ({ title: t, w: i === 1 ? 3.2 : i === 0 ? 2.4 : i === 3 ? 2.4 : 0.9, align: i === 2 || i === 4 ? ('end' as const) : undefined })),
        r.montage.map((row) => {
          const p = row.product ? wlib.products.get(row.product) : undefined;
          return [MONTAGE_ROW_LABELS[lang][row.id], lang === 'fr' ? row.detail : '', N(row.m, 1), p ? `${p.brand} — ${p.name}` : '—', row.units !== undefined ? `${row.units} ${LR.units[row.unit ?? 'roll']}` : p ? LR.toComplete : '—'];
        }),
      );
    }
    para(LR.dryingSource, { size: SIZE.small, color: GREY });
  }

  // ─── 7 capots ───
  h1('7', L.s.caps);
  para(L.t.capsIntro);
  if (!codes.length) para(L.t.noCaps);
  else {
    table(
      L.t.capsCols.map((t, k) => ({ title: t, w: k === 1 ? 4 : 0.8, align: k >= 2 ? ('end' as const) : undefined })),
      codes.map((c) => [{ text: c.code, bold: true, color: '#16a34a' }, `${L.classes[c.cls]} — ${capTextIn(lang, c.cls, c.cap)}`, String(c.count), fmtCapLength(c.length, (v, d) => N(v, d), 1)]),
    );
    let k7 = 0;
    for (const view of capViewsUsed(r.locations)) {
      for (const level of viewLevels(view, inp.modules)) {
        const cls = CAP_VIEWS.find((v) => v.key === view)!.classes;
        if (!r.locations.some((l) => cls.includes(l.cls) && (l.cap || (l.mould && !l.mould.ok)))) continue;
        k7++;
        blocks.push({
          t: 'figure',
          h: 80,
          svg: (x, y, w, h) =>
            renderToStaticMarkup(createElement(CapPlanDrawing, { modules: inp.modules, locations: r.locations, codes, view, level, frame: { x, y, w, h }, text: 2.3 })),
          caption: `${C.views[view]}${level !== undefined ? ` — ${C.level(level)}` : ''}`,
        });
      }
    }
    void k7;
    if (inp.capPlan) para(L.t.capsNote, { size: SIZE.small, color: GREY });
  }

  // ─── 8 bilan ───
  h1('8', L.s.balance);
  // bilan en trois parties (lot A) : parois, ponts, portes et vitrages, puis l'ensemble
  {
    const bl = bilanOf(r, target);
    const st = (v?: Verdict): Cell => (v ? { text: BL.verdict[v], color: VERDICT_COLORS[v] } : { text: BL.info, color: GREY });
    const itemName = (key: string) => (key === 'wall' || key.startsWith('wall:') ? (key === 'wall' ? BL.elements.wall : `${BL.elements.wall} — ${wallNameOf(key.slice(5))}`) : (BL.elements[key as 'roof'] ?? key));
    const what = (p: (typeof bl.parts)[number]) =>
      p.key === 'bridges'
        ? [p.worstPsi !== undefined ? BL.worstPsi(N(p.worstPsi, 3)) : '', p.U !== undefined ? BL.dU(N(p.U, 3), N(r.area, 1)) : ''].filter(Boolean).join(lang === 'fr' ? ' ; ' : '; ')
        : p.items.map((i) => `${itemName(i.key)} U ${N(i.value, 3)} (${N(i.qty, 1)} m²)`).join(lang === 'fr' ? ' ; ' : '; ') || '—';
    const reqCell = (rows: typeof bl.envelope.rows, none: string): Cell => (rows.length ? rows.map((x) => `${RQ.row(x.key, N(x.limit, 2))} → ${x.value !== undefined ? N(x.value, 3) : '—'}`).join(lang === 'fr' ? ' ; ' : '; ') : { text: none, color: GREY });
    h2('8.1', BL.title);
    para(BL.intro);
    table(
      BL.cols.map((t, k) => ({ title: t, w: [2.2, 3.2, 0.9, 0.7, 2.4, 1.1][k], align: k === 2 || k === 3 ? ('end' as const) : undefined })),
      [
        ...bl.parts.map((p) => [{ text: BL.parts[p.key], bold: true }, what(p), N(p.H, 1), p.share !== undefined ? `${N(p.share * 100, 0)} %` : '—', reqCell(p.rows, BL.noReq[p.key]), st(p.verdict)] as Cell[]),
        ...(bl.envelope.party ? [[BL.party, BL.partyWhat(N(bl.envelope.party.area, 1)), N(bl.envelope.party.H, 1), bl.envelope.party.H !== undefined && r.H ? `${N((bl.envelope.party.H / r.H) * 100, 0)} %` : '—', '', st(undefined)] as Cell[]] : []),
        [
          { text: BL.envelope, bold: true },
          BL.envelopeWhat(N(r.Umean, 3), N(r.area, 1), N(target, 2), BL.verdict[r.targetVerdict]),
          { text: N(r.H, 1), bold: true },
          '100 %',
          reqCell(bl.envelope.rows, byReq ? BL.internal : BL.studyTarget),
          st(bl.envelope.verdict ?? (byReq ? undefined : r.targetVerdict)),
        ],
      ],
    );
    h2('8.2', BL.byPoste);
  }
  para(L.t.balanceIntro);
  table(
    L.t.balanceCols.map((t, k) => ({ title: t, w: k === 0 ? 3.2 : 1, align: k ? ('end' as const) : undefined })),
    [
      ...postes.map(
        (p) =>
          [
            p.info ? { text: p.label, color: GREY } : p.label,
            p.unit === 'pt' ? L.t.pointsQty(N(p.qty, 0)) : `${N(p.qty, p.kind === 'surface' ? 2 : 1)} ${p.kind === 'surface' ? 'm²' : 'm'}`,
            p.unit === 'pt' ? `χ ${N(p.value, 3)} W/K` : N(p.value, 3),
            N(p.H, 1),
            p.share !== undefined ? `${N(p.share * 100, 0)} %` : '—',
          ] as Cell[],
      ),
      [{ text: L.t.total, bold: true }, { text: `${N(r.area, 1)} m²`, bold: true }, { text: N(r.Umean, 3), bold: true }, { text: N(r.H, 1), bold: true }, { text: '100 %', bold: true }],
    ],
  );
  const recHT: CalcRecord = {
    key: 'thermal.HT',
    title: L.rec.HT,
    clause: L.rec.clauseHT,
    formula: HT_FORMULA,
    withValues: htWithValues(r.postes, r.H ?? NaN, (v) => N(v, 1), CONTRIB_LABELS[lang].words),
    result: r.H,
  };
  const recU: CalcRecord = {
    key: 'thermal.Umean',
    title: L.rec.Umean,
    clause: L.rec.clauseHT,
    formula: 'U = H_T / A',
    withValues: `U = ${N(r.H, 1)} / ${N(r.area, 1)} = ${N(r.Umean, 3)} W/m²K ≤ ${N(target, 2)} ?`,
    result: r.Umean,
  };
  record(recHT);
  record(recU);
  records.push(recHT, recU);
  blocks.push({ t: 'eta', eta: r.eta, label: byReq ? `${L.t.eta} — ${BL.kvTarget}` : L.t.eta, verdict: r.targetVerdict });
  // exigences saisies (T17)
  if (r.requirements && s.requirement && reqText) {
    para(`${RQ.title} — ${reqText.name || '—'} (${reqText.ref || RQ.noSource})`, { bold: true });
    if (s.requirement.source.quote) para(BL.quote(s.requirement.source.quote), { size: SIZE.small, italic: true });
    if (reqText.note) para(BL.readingLine(reqText.note), { size: SIZE.small, color: GREY });
    table(
      RQ.cols.map((t, k) => ({ title: t, w: k === 0 ? 3.2 : 1, align: k && k < 4 ? ('end' as const) : undefined })),
      r.requirements.rows.map((x) => [RQ.row(x.key, N(x.limit, 2)), x.value !== undefined ? N(x.value, 3) : '—', N(x.limit, 2), N(x.eta, 2), { text: RQ.verdict[x.verdict], color: VERDICT_COLORS[x.verdict] }]),
    );
  }

  // bilan détaillé terme par terme (lot 3) : chaque terme élémentaire, les trois familles, les contrôles
  h2('8.3', CONTRIB_LABELS[lang].title);
  blocks.push(...contributionBlocks(lang, studyContributions(r), (c) => contribLabel(lang, c, wallNameOf)));

  // ─── 9 solutions ───
  h1('9', L.s.solutions);
  para(L.t.solutionsIntro);
  const money = (v: number | undefined) => (v === undefined ? '—' : `${N(v, 0)} ${s.currency}`);
  const unit = (u: string) => (u === 'm' ? L.t.perUnit.m : u === 'm²' ? L.t.perUnit.m2 : L.t.perUnit.piece);
  if (inp.plan && inp.plan.steps.length) {
    h2('9.1', L.s.plan);
    table(
      L.t.planCols.map((t, k) => ({ title: t, w: k === 1 ? 4 : 1, align: k !== 1 ? ('end' as const) : undefined })),
      inp.plan.steps.map((st, k) => [String(k + 1), leverLabelIn(lang, st.lever, lib, s), N(st.Umean, 3), money(st.cost)]),
    );
    para(inp.plan.reached ? L.t.planReached : L.t.planNotReached, { bold: true, color: inp.plan.reached ? VERDICT_COLORS.ok : VERDICT_COLORS.fail });
  }
  // seulement les solutions qui gagnent quelque chose (≥ 0,05 W/K)
  const useful = (inp.levers ?? []).filter((l) => l.dH >= 0.05);
  if (useful.length) {
    h2(inp.plan?.steps.length ? '9.2' : '9.1', L.s.levers);
    table(
      L.t.leversCols.map((t, k) => ({ title: t, w: k === 0 ? 4 : 1, align: k ? ('end' as const) : undefined })),
      useful.slice(0, inp.variant === 'detailed' ? 40 : 12).map((l) => [leverLabelIn(lang, l.lever, lib, s), `${N(l.lever.qty, 1)} ${unit(l.lever.unit)}`, N(l.dH, 1), N(l.Umean, 3), money(l.cost)]),
    );
  }
  if (inp.plan?.unavailable?.length) para(SCN[lang].noPrice(inp.plan.unavailable.length, inp.plan.unavailable.join(' ; ')), { color: VERDICT_COLORS.incomplete });
  if (!(inp.plan && inp.plan.steps.length) && !useful.length) para(L.t.noSolutions, { color: GREY });
  // lot 7 : étude actuelle comparée à l'état initial figé
  if (s.baseline) {
    const SC = SCN[lang];
    para(SC.title, { bold: true });
    para(SC.frozen(fmtDate(new Date(s.baseline.at))), { size: SIZE.small, color: GREY });
    const dec = { H: 1, Umean: 3, Hbridges: 1, risky: 0 } as const;
    table(
      SC.cols.map((t, k) => ({ title: t, w: k === 0 ? 3 : 1, align: k ? ('end' as const) : undefined })),
      compareToBaseline(s.baseline, figuresOf(r)).map((x) => [SC.rows[x.key], N(x.before, dec[x.key]), N(x.after, dec[x.key]), x.delta === undefined ? '—' : `${x.delta > 0 ? '+' : ''}${N(x.delta, dec[x.key])}`]),
    );
  }

  // ─── 10 non vérifié ───
  h1('10', L.s.notVerified);
  blocks.push({ t: 'bullets', items: [r.points ? L.t.pointsNotVerified.done : L.t.pointsNotVerified.off, r.elements?.length ? L.t.elementsNotVerified.done : L.t.elementsNotVerified.off, ...L.t.notVerifiedList] });
  // à vérifier : matériaux et produits « suggested » utilisés, portes, vitrages
  const verify = new Set<string>();
  if (wr && wc) wr.layers.forEach((l, k) => l.status === 'suggested' && verify.add(L.t.verifyMaterial(nameOf(lib, wc.layers[k]?.ref ?? {}, lang) || l.name)));
  for (const d of [...inp.details, ...(inp.periods.roof ? [{ res: inp.periods.roof.res }] : []), ...(inp.periods.floor ? [{ res: inp.periods.floor.res }] : [])])
    for (const m of d.res.materials) {
      const st = lib.materials.get(m.key)?.status ?? lib.products.get(m.key)?.status;
      if (st === 'suggested') verify.add(L.t.verifyMaterial(nameOf(lib, m.key, lang)));
    }
  if (r.U.glazing !== undefined) verify.add(s.glazingU ? L.t.verifyGlazingTyped(N(s.glazingU, 2)) : L.t.verifyGlazingSingle);
  if (env.totals.door > 0 && !(s.door.mode === 'custom' && s.door.U)) verify.add(L.t.verifyDoorClass(N(r.U.door, 1)));
  if ((env.lengths['door-install'] ?? 0) > 0) verify.add(L.t.verifyDoorPsi(N(s.door.psi, 2)));
  if (stackL > 0) verify.add(stackBandMm ? L.t.verifyStackBand(stackGapMm, stackBandMm) : L.t.verifyStack(stackGapMm));
  else if (stackOpenNote) verify.add(L.t.verifyStackOpen);
  const confirmedIds = new Set((r.confirmed ?? []).map((c) => c.id));
  if (r.areaAdiabatic && !confirmedIds.has('adiabatic')) verify.add(nbS ? L.t.verifyNeighbour(N(r.areaAdiabatic, 1), nbDesc, bRange(r.bAdiabatic)) : L.t.verifyAdiabatic(N(r.areaAdiabatic, 1)));
  if (r.openFacadeArea && !confirmedIds.has('open-facade')) verify.add(L.t.verifyOpenFacade(N(r.openFacadeArea, 1)));
  for (const v of r.vapour ?? []) {
    if (v.result.missing.length) continue;
    if (!v.monthly && v.result.planes.length) verify.add(L.t.glaserVerify(L.t.glaserElements[v.element]));
    else if (v.monthly && !v.monthly.none && !v.monthly.dries) verify.add(`${L.t.glaserElements[v.element]} : ${L.t.glaserStatus.notDry(N(v.monthly.left, 0))}`.replace(' : ', lang === 'fr' ? ' : ' : ': '));
    for (const l of v.layers) if (l.tight && l.key && lib.materials.get(l.key)?.family === 'insulation') verify.add(L.t.foilVerify(L.t.glaserElements[v.element], nameOf(lib, l.key, lang)));
  }
  if (s.requirement && reqText && s.requirement.status !== 'known') verify.add(BL.verifyRequirement(reqText.name));
  let sub = 0;
  if (verify.size) {
    h2(`10.${++sub}`, L.s.toVerify);
    blocks.push({ t: 'bullets', items: [...verify], size: SIZE.small });
  }
  // hypothèses confirmées dans l'étude (Bilan › Questions à régler) : qui, quand, quelle valeur
  const conf = (r.confirmed ?? []).map(({ id }) => {
    const c = inp.settings.confirmed?.[id];
    const date = c?.at ? (lang === 'en' ? c.at.slice(0, 10) : c.at.slice(0, 10).split('-').reverse().join('.')) : '';
    const area = id === 'adiabatic' || id === 'open-facade';
    const unit = id === 'stack' ? ' mm' : id === 'door-pose' ? ' W/mK' : area ? ' m²' : ' W/m²K';
    return L.t.confirmedLine(id, c?.value !== undefined ? `${N(c.value, id === 'stack' ? 0 : area ? 1 : 2)}${unit}` : undefined, c?.by ?? '—', date);
  });
  if (conf.length) {
    h2(`10.${++sub}`, L.s.confirmed);
    blocks.push({ t: 'bullets', items: conf, size: SIZE.small });
  }
  const missing: string[] = [];
  if (lang === 'fr') missing.push(...r.missing, ...(r.moistureMissing ?? []));
  else {
    // lot 6 : données manquantes de l'humidité seule (seul cas connu : eau par douche)
    for (const x of r.moistureMissing ?? []) missing.push(HUM[lang].showers(x.split(' : ')[0]));
    if (!wc) missing.push(L.t.missingWall);
    if (inp.periods.roof?.res.missing.length) missing.push(L.t.missingPeriod(L.s.roof));
    if (inp.periods.floor?.res.missing.length) missing.push(L.t.missingPeriod(L.s.floor));
    for (const b of r.bridges) if (b.missing.length) missing.push(L.t.missingDetail(L.classes[b.cls]));
  }
  if (missing.length) {
    h2(`10.${++sub}`, L.s.missing);
    blocks.push({ t: 'bullets', items: [...new Set(missing)], size: SIZE.small, color: VERDICT_COLORS.incomplete });
  }
  if (env.warnings.length) {
    h2(`10.${++sub}`, L.s.warnings);
    blocks.push({ t: 'bullets', items: env.warnings.map((w) => warningIn(lang, w)), size: SIZE.small, color: GREY });
  }
  // lot 8 : procédure réglementaire et justificatif local (préparation des données, pas de signature)
  h2(`10.${++sub}`, JUR_LABELS[lang].section);
  blocks.push(...jurisdictionBlocks(lang, st.regulatory, s.jurisdiction, N, SIZE.small));
  // qualification des moteurs numériques (lot 3) : rien n'est « validé sur référence » sans rapport de test
  h2(`10.${++sub}`, CONTRIB_LABELS[lang].qualTitle);
  blocks.push(...qualificationBlocks(lang));
  blocks.push({ t: 'callout', verdict: 'incomplete', title: L.watermark, lines: [L.t.reserve] });

  // ─── annexe ───
  if (inp.variant === 'detailed') {
    blocks.push({ t: 'series', prefix: 'B', title: L.s.annex });
    h1('B', L.s.annex);
    h2('B.1', L.s.allRecords);
    for (const rec of records.filter((x) => x.key !== 'thermal.psi' && x.key !== 'thermal.HT' && x.key !== 'thermal.Umean' && x.key !== 'thermal.U')) record(rec);
    h2('B.2', L.s.allLocations);
    table(
      L.t.locationsCols.map((t, k) => ({ title: t, w: k === 0 ? 3.4 : k === 2 ? 2.4 : 0.9, align: k && k !== 2 ? ('end' as const) : undefined })),
      [...r.locations]
        .sort((a, b) => a.cls.localeCompare(b.cls) || a.label.localeCompare(b.label))
        .map((l: LocationResult) => [locationLabelIn(lang, l), N(l.length, 2), capTextIn(lang, l.cls, l.cap), N(l.psi, 3), N(l.H, 2), { text: fmtFRsi(l.fRsi, lang), color: l.mould && !l.mould.ok ? VERDICT_COLORS.fail : INK }]),
    );
    h2('B.3', L.s.sources);
    const used = new Map<string, { name: string; lambda?: number; status: string; source: string }>();
    const addKey = (key: string) => {
      const m = lib.materials.get(key);
      const p = lib.products.get(key);
      if (m) used.set(key, { name: m.name[lang] || m.name.fr, lambda: m.lambda, status: m.status, source: defaultTextIn(lang, m.source.ref) });
      else if (p) used.set(key, { name: nameOf(lib, key, lang), lambda: p.lambdaDesign ?? p.lambdaD, status: p.status, source: defaultTextIn(lang, p.source.ref) });
    };
    if (wc) for (const l of wc.layers) addKey(l.ref.product ?? l.ref.material ?? '');
    for (const d of [...inp.details, ...(inp.periods.roof ? [{ res: inp.periods.roof.res }] : []), ...(inp.periods.floor ? [{ res: inp.periods.floor.res }] : [])]) for (const m of d.res.materials) addKey(m.key);
    table(
      L.t.sourcesCols.map((t, k) => ({ title: t, w: k === 0 ? 2.4 : k === 3 ? 3.2 : 0.9, align: k === 1 ? ('end' as const) : undefined })),
      [...used.values()].map((u) => [u.name, N(u.lambda, 3), u.status === 'known' ? L.t.statusKnown : u.status === 'suggested' ? L.t.statusSuggested : L.t.statusMissing, u.source]),
    );
  }

  // ─── pages ───
  const laid = paginate(blocks, (v, d) => N(v, d));
  const mainPages = laid.filter((p) => p.prefix === 'A').length;
  const annexPages = laid.filter((p) => p.prefix === 'B').length;
  const a3 = inp.capPlan && codes.length ? capPlanPages(inp.modules, r.locations, { project: inp.project.name || '—', date: fmtDate(inp.date), basis: `${defaultTextIn(lang, s.climate.place)} · θe ${N(s.climate.thetaE, 0)} °C · U ≤ ${N(target, 2)} W/m²K` }, lang).map((p) => renderToStaticMarkup(p)) : [];
  const toc = tocEntries(laid);
  const template = {
    header: [
      [L.header.number, inp.project.number || '—'],
      [L.header.client, inp.project.client || '—'],
      [L.header.project, inp.project.name || '—'],
    ] as Array<[string, string]>,
    footer: L.footer,
    watermark: L.watermark,
  };
  const pages: ThermalReportPage[] = [{ svg: renderCover(inp, L, verdict, reasons, toc, { main: mainPages, annex: annexPages, a3: a3.length }), size: A4 }];
  const pushLaid = (p: LaidPage) => pages.push({ svg: renderPage(p, template), size: A4 });
  laid.filter((p) => p.prefix === 'A').forEach(pushLaid);
  laid.filter((p) => p.prefix !== 'A').forEach(pushLaid);
  for (const svg of a3) pages.push({ svg, size: { w: 420, h: 297 } });
  return { pages, mainPages, annexPages, a3Pages: a3.length, verdict, toc };
}

function renderCover(inp: ThermalReportInput, L: ThermalLabels, verdict: Verdict, reasons: string[], toc: ThermalReportOutput['toc'], counts: { main: number; annex: number; a3: number }): string {
  const W = A4.w;
  const x = PAGE.left;
  const right = W - PAGE.right;
  const p: string[] = [];
  const s = inp.settings;
  const N = (v: number | undefined, d = 2) => nb(inp.lang, v, d);
  p.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${A4.h}mm" viewBox="0 0 ${W} ${A4.h}">`);
  p.push(svgRect(0, 0, W, A4.h, '#ffffff'));
  p.push(watermarkSvg(L.watermark));
  p.push(wordmark(x - 1, 12, 62));
  ['Viewbox International SA', 'Avenue Robert Schuman 112', '1480 Tubize', 'Belgium'].forEach((l, k) => p.push(svgText(right, 16 + k * 3.6, l, { size: 2.6, color: GREY, anchor: 'end' })));
  p.push(svgLine(x, 38, right, 38, BRAND, 0.4));
  p.push(svgText(x, 54, L.coverTitle, { size: 9, bold: true, color: BRAND }));
  wrapText(L.coverSubtitle, right - x, 4).forEach((l, k) => p.push(svgText(x, 62 + k * 5, l, { size: 4, color: INK })));
  const wy = 62 + wrapText(L.coverSubtitle, right - x, 4).length * 5;
  p.push(svgRect(x, wy, right - x, 8, '#ffffff', VERDICT_COLORS.fail, 0.4, 1));
  p.push(svgText((x + right) / 2, wy + 5.4, L.coverWarning, { size: 3.4, bold: true, color: VERDICT_COLORS.fail, anchor: 'middle' }));
  const f = L.coverFields;
  const rows: Array<[string, string]> = [
    [f.client, inp.project.client || '—'],
    [f.project, inp.project.name || '—'],
    [f.number, inp.project.number || '—'],
    [f.address, inp.project.address || '—'],
    [f.place, `${defaultTextIn(inp.lang, s.climate.place)} · θe ${N(s.climate.thetaE, 0)} °C`],
    [f.model, `${inp.model.fileName} (${inp.model.date})`],
    [f.variant, inp.variant === 'detailed' ? L.variant.detailed : L.variant.compact],
    [f.author, inp.author || '—'],
    [f.date, fmtDate(inp.date)],
    [f.software, `VEM · Plans Viewbox · ${L.coverTitle} ${inp.version}`],
  ];
  let y = wy + 17;
  for (const [k, v] of rows) {
    p.push(svgText(x, y, k, { size: 3, color: GREY }));
    const lines = wrapText(v, right - x - 42, 3).slice(0, 2);
    lines.forEach((l, j) => p.push(svgText(x + 42, y + j * 3.8, l, { size: 3, color: INK })));
    y += 4.6 + (lines.length - 1) * 3.8;
  }
  y += 2;
  // lot 1 : la couverture porte la conclusion globale (cible + entrées + humidité), la cible en première ligne
  const gst = studyStatuses(inp.result);
  const gv = GLOBAL_VERDICT[gst.global.level];
  const SLc = STATUS_LABELS[inp.lang];
  const c = VERDICT_COLORS[gv];
  const targetHead =
    inp.result.verdictBasis === 'requirement' && s.requirement
      ? `${BILAN_LABELS[inp.lang].verdictSentence[verdict]} — ${BILAN_LABELS[inp.lang].coverReq(N(inp.result.Umean, 3), N(s.target.value, 2))}`
      : `${L.verdictSentence[verdict]} — U ${N(inp.result.Umean, 3)} / ${N(s.target.value, 2)} W/m²K`;
  const head = `${SLc.head.global} : ${SLc.level[gst.global.level]}`;
  const lines = [targetHead, SLc.global(gst.global), ...reasons.slice(0, 3)].flatMap((r) => wrapText(r, right - x - 20, 2.6)).slice(0, 7);
  const boxH = 13 + lines.length * 3.5;
  p.push(svgRect(x, y, right - x, boxH, '#ffffff', c, 0.5, 1.5));
  p.push(`<rect x="${r2(x)}" y="${r2(y)}" width="${r2(right - x)}" height="${r2(boxH)}" rx="1.5" fill="${c}" fill-opacity="0.07"/>`);
  p.push(verdictIcon(gv, x + 8, y + 7, 8));
  p.push(svgText(x + 15, y + 8.6, head, { size: textWidth(head, 5, true) > right - x - 20 ? 4 : 5, bold: true, color: c }));
  lines.forEach((l, k) => p.push(svgText(x + 15, y + 13.5 + k * 3.5, l, { size: 2.6, color: INK })));
  y += boxH + 6;
  p.push(svgText(x, y, L.coverPages(counts.main, counts.annex, counts.a3), { size: 2.8, color: GREY }));
  y += 8;
  p.push(svgText(x, y, L.toc, { size: 4.2, bold: true, color: BRAND }));
  y += 3;
  // sommaire : niveaux 1 et 2 s'ils tiennent sur la couverture, sinon niveau 1 seulement
  let entries = toc.filter((e) => e.level <= 2);
  let size = entries.length > 30 ? 2.4 : 2.8;
  if (y + entries.length * size * 1.5 > 284) {
    entries = toc.filter((e) => e.level === 1);
    size = 2.8;
  }
  const step = size * 1.5;
  for (const e of entries) {
    y += step;
    if (y > 284) break;
    const ix = x + (e.level - 1) * 4;
    const label = e.num ? `${e.num}   ${e.text}` : e.text;
    p.push(svgText(ix, y, label, { size, bold: e.level === 1, color: INK }));
    const tw = textWidth(label, size, e.level === 1);
    const pw = textWidth(e.page, size);
    const x0 = ix + tw + 2;
    const x1 = right - pw - 2;
    if (x1 > x0) p.push(`<line x1="${r2(x0)}" y1="${r2(y)}" x2="${r2(x1)}" y2="${r2(y)}" stroke="${GREY}" stroke-width="0.25" stroke-dasharray="0.25 1.1" stroke-linecap="round"/>`);
    p.push(svgText(right, y, e.page, { size, color: INK, anchor: 'end' }));
  }
  p.push(svgLine(x, 286, right, 286, RULE, 0.2));
  p.push(svgText(x, 290.5, L.footer, { size: SIZE.header, color: GREY }));
  p.push('</svg>');
  return p.join('');
}

/** Libellés des usages (réexport pratique pour l'interface). */
export const REPORT_USES = ZONE_USES.map((u) => u.key);
