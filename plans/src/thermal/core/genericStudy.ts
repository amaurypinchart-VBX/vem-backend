// Étude thermique d'un bâtiment saisi (T15) — n'importe quel bâtiment, sans modèle SketchUp ni Viewbox : contour de
// chaque niveau, parois types de la bibliothèque (ossature bois, métal léger, béton, maçonnerie, CLT, panneau
// sandwich…, `library/systems.data.ts`), plancher sur terre-plein / vide sanitaire / air extérieur / local non chauffé
// (EN ISO 13370, `iso13370.ts`), baies (EN ISO 10077-1, `windows.ts`), ponts thermiques calculés en 2D par le
// générateur de jonctions (T16, `genericJunction.ts`) avec la continuité de l'isolant et de l'étanchéité à l'air et les
// raccords à faire, exigences (T17, `requirements.ts`), condensation (Glaser) et fiche des couches (T14).
// A. Pinchart 01.12.2026 : « que l'outil soit utilisable pour une structure bois, béton, métal léger, metal stud… par
// tout le monde » ; « métal acier puis bois dans les murs ». Même règle que le reste : aucun chiffre inventé —
// une donnée manquante rend l'étude « incomplète », une valeur à vérifier la plafonne à « limite ». Pur.
import type { ThermalLibrary } from '../library/merge';
import { materialLookup } from '../library/merge';
import type { CalcRecord, Verdict } from './records';
import { num, thermalVerdict } from './records';
import type { Construction } from './types';
import type { DetailResult, DetailSpec } from './detail';
import { computeDetail, materialsSig } from './detail';
import { computeConstruction } from './layers';
import { computeConstructionFull, constructionPeriod } from './period';
import type { GenericBuilding, GenericEnvelope, GenericJunction, GenericJunctionKind } from './genericBuilding';
import { genericEnvelope, rectOutline } from './genericBuilding';
import type { Raccord } from './genericJunction';
import { GENERIC_JUNCTION_LABEL, genericJunction } from './genericJunction';
import { outsideFloor, slabOnGround, suspendedFloor } from './iso13370';
import { doorU, windowU } from './windows';
import type { RequirementCheck, RequirementSet } from './requirements';
import { checkRequirements } from './requirements';
import type { Climate, ZoneSetting } from './zones';
import { DEFAULT_CLIMATE, fRsiMin, zoneConditions } from './zones';
import type { VapourCheck } from './vapour';
import { constructionVapour, vapourChecks } from './vapour';
import type { LayerSheet } from './layerSheet';
import { layerSheet } from './layerSheet';
import { RS } from './surface';
import type { MigrationTrace, ProjectRef, RevisionRef } from './audit';
import type { Jurisdiction } from './jurisdiction';
import { THERMAL_ENGINE_VERSION, projectText, requirementApplies } from './audit';
import type { StatusInput } from './statuses';
import type { FaceRow, OpeningsState } from './faceRegister';
import { adjacentB } from './faceRegister';
import type { Adjacent } from './contributions';

export interface GenericStudySettings {
  version: 1;
  mode: 'generic';
  building: GenericBuilding;
  /** locaux : un par niveau (clé = id du niveau) — usage, θi, HR ou humidité calculée */
  zones: Record<string, ZoneSetting>;
  climate: Climate;
  target: { value: number; source?: string };
  /** jeu d'exigences (U max par paroi, U moyen, ψ max, fRsi min) avec sa source */
  requirement?: RequirementSet;
  /** ψ saisis depuis un catalogue (remplacent le calcul 2D de ce type de jonction) */
  psiOverrides?: Partial<Record<GenericJunctionKind, { psi: number; source: string }>>;
  /** profondeur des dormants des fenêtres (mm) — 70 par défaut, à vérifier */
  frameDepth?: number;
  vapourSd?: Record<string, number>;
  /** lot 4 : murs, toitures et planchers composés dans l'étude (même composeur) */
  customConstructions?: Construction[];
  /** lot 1 : affaire, révision du plan, origine d'une étude importée, migrations (voir `audit.ts`) */
  project?: ProjectRef;
  revision?: RevisionRef;
  origin?: ProjectRef;
  migrations?: MigrationTrace[];
  /** lot 8 : juridiction, procédure, dérogation, justificatifs tiers (aucun effet sur le calcul) */
  jurisdiction?: Jurisdiction;
}

/** Bâtiment d'exemple : rectangle 10 × 6 m, un niveau de 3 m, ossature bois, plancher sur terre-plein. */
export function defaultGenericSettings(): GenericStudySettings {
  return {
    version: 1,
    mode: 'generic',
    building: {
      version: 1,
      levels: [{ id: 'N0', name: 'Rez-de-chaussée', outline: rectOutline(10000, 6000), height: 3000, use: 'bureau' }],
      floor: { kind: 'ground', construction: 'SYS-PLANCHER-TP-XPS100', lambdaGround: 2, lambdaGroundSource: 'exemple — à remplacer par la nature du sol du site' },
      roof: { construction: 'SYS-TOIT-CHEVRONS-200' },
      walls: { construction: 'SYS-MUR-OSSATURE-BOIS-160' },
      openings: [],
    },
    zones: {},
    climate: DEFAULT_CLIMATE,
    target: { value: 0.2, source: 'objectif à saisir (exigence du projet)' },
  };
}

export interface GenericSurfaceResult {
  key: string;
  element: 'wall' | 'roof' | 'floor' | 'window' | 'door';
  label: string;
  construction?: string;
  area: number;
  U?: number;
  /** facteur de réduction (local non chauffé, vide sanitaire déjà dans U) */
  b: number;
  H?: number;
  from?: string;
  /** contre un bâtiment chauffé : hors surface de référence (lot 2) */
  party?: boolean;
  bSource?: string;
  /** lot 5 : surface d'un hall */
  hall?: string;
}

export interface GenericJunctionResult {
  key: string;
  kind: GenericJunctionKind;
  label: string;
  wall: string;
  other?: string;
  length: number;
  psi?: number;
  H?: number;
  fRsi?: number;
  mould?: { fMin: number; ok: boolean; zone: string };
  continuity?: { insulation: 'continuous' | 'interrupted'; airtight: 'continuous' | 'raccord' | 'none'; notes: string[] };
  raccords: Raccord[];
  /** ψ saisi depuis un catalogue */
  override?: { psi: number; source: string };
  missing: string[];
  /** paramètres du détail (pour le redessiner) */
  detail: { opening?: string; column?: number; hall?: string };
  /** lot 5 : jonction d'un hall */
  hall?: string;
}

export interface GenericOpeningResult {
  id: string;
  kind: 'window' | 'door';
  edge: string;
  w: number;
  h: number;
  count: number;
  area: number;
  U?: number;
  from: 'saisi' | 'calculé' | 'manquant';
  record?: CalcRecord;
  missing: string[];
}

export interface GenericStudyResult {
  env: GenericEnvelope;
  /** lot 2 : registre des faces (brut, baies, net, derrière, b, source, état des baies) */
  faces: FaceRow[];
  surfaces: GenericSurfaceResult[];
  openings: GenericOpeningResult[];
  junctions: GenericJunctionResult[];
  /** U de chaque paroi type utilisée */
  U: Record<string, number | undefined>;
  floorU?: number;
  area: number;
  H?: number;
  Hsurfaces?: number;
  Hbridges?: number;
  Umean?: number;
  eta?: number;
  verdict: Verdict;
  /** verdict de l'objectif interne (U moyen), sans l'exigence */
  targetVerdict?: Verdict;
  quality: 'ok' | 'suggested' | 'incomplete';
  engine?: string;
  /** hors périmètre (exigence d'une autre affaire…) */
  outOfScope?: string[];
  requirements?: RequirementCheck;
  vapour: VapourCheck[];
  sheets: LayerSheet[];
  /** parties courantes à ossature (fRsi au droit des montants / chevrons / solives) */
  fields: Array<{ construction: string; name: string; fRsi?: number; ok?: boolean; fMin?: number }>;
  /** mètres de raccords à faire (étanchéité à l'air, au vent, isolant interrompu) */
  raccords: Array<{ kind: Raccord['kind']; where: string; m: number }>;
  missing: string[];
  toVerify: string[];
  /** lot 6 : données manquantes de l'humidité intérieure seule (eau par douche…) */
  moistureMissing?: string[];
  records: CalcRecord[];
  postes: Array<{ key: string; label: string; H: number; share?: number }>;
  /** lot 5 : halls (identité, géométrie, U du plancher) */
  halls: Array<{ id: string; name: string; floorU?: number; floorArea: number; perimeter: number; volume: number; slopeWidth: number }>;
}

export type GenericDetailCache = Map<string, DetailResult>;

function runDetail(spec: DetailSpec, lib: ThermalLibrary, cache?: GenericDetailCache, fast = false): DetailResult {
  const lookup = materialLookup(lib);
  // λ et statut actuels des matériaux dans la clé : une valeur corrigée ou vérifiée recalcule le détail
  const key = JSON.stringify([spec.regions.map((r) => [r.rect, r.poly, r.material, r.lambda]), spec.seeds, spec.flanks, spec.kind, spec.section, spec.periodWidth, fast, materialsSig(lookup, spec.regions)]);
  const hit = cache?.get(key);
  if (hit) return hit;
  const r = computeDetail(spec, lookup, { skipCondensation: fast });
  cache?.set(key, r);
  return r;
}

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const FRAME_DEPTH = 70;

/** Paramètres du détail d'une jonction (fenêtre, poteau, sol) — partagé par le calcul et l'affichage du détail. */
export function junctionInput(s: GenericStudySettings, lib: ThermalLibrary, env: GenericEnvelope, j: GenericJunction, floorUg?: number) {
  const b = s.building;
  const wall = lib.constructions.get(j.wall);
  const other = j.other ? lib.constructions.get(j.other) : undefined;
  const lvl = env.levels[j.level];
  const options: Parameters<typeof genericJunction>[1]['options'] = { wallHeight: Math.min(1000, lvl?.height ?? 3000) };
  const notes: string[] = [];
  if (j.kind === 'wall-floor-ground') {
    // lot 5 : un hall a son propre plancher (aire, périmètre, λ du sol)
    const hall = j.hall ? env.halls.find((h) => h.id === j.hall) : undefined;
    const g = hall ? { area: hall.geometry.floorArea, perimeter: hall.geometry.perimeter } : env.ground;
    const Bp = g.perimeter > 0 ? g.area / (0.5 * g.perimeter) : 8;
    options.floorWidth = Math.min(4000, (Bp * 1000) / 2);
    if (floorUg !== undefined) options.ground = { lambda: hall ? hall.params.floor.lambdaGround : b.floor.lambdaGround, Ug: floorUg };
  }
  if (j.kind === 'wall-intermediate') options.slab = b.intermediate?.slab ?? 'inside';
  if (j.opening) {
    const o = b.openings.find((x) => x.id === j.opening);
    if (o) {
      const Ug = o.Ug ?? o.Uw;
      const Uf = o.Uf ?? o.Uw;
      if (Ug !== undefined && Uf !== undefined) {
        options.window = { depth: s.frameDepth ?? FRAME_DEPTH, Uf, Ug, frameWidth: o.frame ?? 80, position: o.position ?? 'middle' };
        if (o.Ug === undefined || o.Uf === undefined) notes.push(`baie ${o.id} : Ug / Uf non saisis, dormant et vitrage dessinés avec Uw`);
      }
    }
  }
  if (j.column !== undefined) {
    const c = b.columns?.[j.column];
    if (c) options.column = { material: c.material, b: c.b, h: c.h, shape: c.shape ?? 'solid', ...(c.shape === 'tube' || c.shape === 'H' ? { t: Math.max(3, Math.round(Math.min(c.b, c.h) / 20)) } : {}) };
  }
  return { wall, other, options, notes };
}

/** Clé de regroupement d'une jonction : mêmes parois, même type, mêmes paramètres ⇒ un seul calcul 2D. */
function groupKey(s: GenericStudySettings, j: GenericJunction): string {
  const o = j.opening ? s.building.openings.find((x) => x.id === j.opening) : undefined;
  const op = o ? [o.kind, o.Uw, o.Ug, o.Uf, o.frame, o.position].join('/') : '';
  const k = [j.kind, j.wall, j.other ?? '', op, j.column ?? ''].join('|');
  // lot 5 : pied de mur d'un hall = son propre plancher (calcul 2D à part)
  return j.hall && j.kind.startsWith('wall-floor') ? `${k}|${j.hall}` : k;
}

/** Jonctions sans coupe 2D (lot 5) : ψ d'un catalogue, sinon manquant. */
const NO_2D: ReadonlySet<GenericJunctionKind> = new Set<GenericJunctionKind>(['ridge', 'roof-light']);

export function runGenericStudy(s: GenericStudySettings, lib0: ThermalLibrary, opts: { cache?: GenericDetailCache; fast?: boolean } = {}): GenericStudyResult {
  // lot 4 : compositions faites dans l'étude (murs, toitures, planchers du composeur commun)
  const lib: ThermalLibrary = s.customConstructions?.length ? { ...lib0, constructions: new Map([...lib0.constructions, ...s.customConstructions.map((c) => [c.key, c] as const)]) } : lib0;
  const b = s.building;
  const env = genericEnvelope(b);
  const missing: string[] = [];
  const toVerify: string[] = [...env.warnings];
  const records: CalcRecord[] = [];
  const climate = s.climate;

  // ─── U des parois types ───
  const U: Record<string, number | undefined> = {};
  const cons = (key: string | undefined): Construction | undefined => (key ? lib.constructions.get(key) : undefined);
  const uOf = (key: string | undefined, label: string): number | undefined => {
    if (!key) {
      missing.push(`${label} : paroi type à choisir`);
      return undefined;
    }
    if (key in U) return U[key];
    const c = cons(key);
    if (!c) {
      missing.push(`${label} : paroi type « ${key} » absente de la bibliothèque`);
      U[key] = undefined;
      return undefined;
    }
    let r = computeConstruction(c, lib);
    if (r.method === 'numerical-required') r = computeConstructionFull(c, lib);
    missing.push(...r.missing.map((m) => `${c.name} : ${m}`));
    toVerify.push(...r.toVerify.map((m) => `${c.name} : ${m}`));
    const rec = r.records.find((x) => x.key === 'thermal.U' || x.key === 'thermal.periodU') ?? r.records[r.records.length - 1];
    if (rec) records.push({ ...rec, title: `${c.name} — ${rec.title}` });
    U[key] = r.Uc ?? r.U;
    return U[key];
  };
  // lot 5 : un projet fait seulement de halls n'a pas de niveau — les parois des niveaux ne sont alors pas demandées
  const hasLevels = b.levels.length > 0;
  const wallKeys = hasLevels ? [...new Set([b.walls.construction, ...Object.values(b.walls.byEdge ?? {})])] : [];
  for (const k of wallKeys) uOf(k, 'Murs');
  const Uroof = hasLevels ? uOf(b.roof.construction, 'Toiture') : undefined;
  const UfloorC = hasLevels ? uOf(b.floor.construction, 'Plancher') : undefined;

  // ─── plancher bas (EN ISO 13370) ───
  // lot 5 : même calcul pour le plancher des niveaux et pour celui de chaque hall (préfixe = nom du hall)
  const floorCalc = (floor: GenericBuilding['floor'], g: { area: number; perimeter: number }, wallKey: string, prefix: string) => {
    let fU: number | undefined;
    let fUg: number | undefined;
    let fB = 1;
    const UfC = uOf(floor.construction, `${prefix}Plancher`);
    const fC = cons(floor.construction);
    if (UfC !== undefined && fC) {
      const r0 = computeConstruction(fC, lib);
      const Rf = Math.max(0, 1 / UfC - r0.rsi - r0.rse);
      const wallT = (cons(wallKey)?.layers.reduce((a, l) => a + l.thickness, 0) ?? 300) / 1000;
      // lot 4 : sol (EN ISO 13370) — λ du sol demandé, jamais supposé ; changer de cas redemande les données
      const lambdaMissing = (floor.kind === 'ground' || floor.kind === 'crawl') && !(floor.lambdaGround !== undefined && floor.lambdaGround > 0);
      if (lambdaMissing) missing.push(`${prefix}plancher ${floor.kind === 'ground' ? 'sur terre-plein' : 'sur vide sanitaire'} : λ du sol à saisir (EN ISO 13370, selon la nature du sol du site)`);
      if (floor.kind === 'ground' && !lambdaMissing) {
        const sl = slabOnGround({ area: g.area, perimeter: g.perimeter, wallThickness: wallT, Rf, lambdaGround: floor.lambdaGround });
        fU = sl.U;
        fUg = sl.U;
        records.push(prefix ? { ...sl.record, title: `${prefix}${sl.record.title}` } : sl.record);
        toVerify.push(`${prefix}plancher sur terre-plein : EN ISO 13370 (formules saisies sans relecture du texte), λ du sol ` + num(floor.lambdaGround as number, 1) + ' W/mK' + (floor.lambdaGroundSource ? ` (${floor.lambdaGroundSource})` : ' (source à noter)'));
      } else if (floor.kind === 'crawl' && !lambdaMissing) {
        if (!floor.h || floor.eps === undefined) {
          missing.push(`${prefix}vide sanitaire : hauteur du plancher au-dessus du sol et ouvertures de ventilation à saisir`);
        } else {
          const sp = suspendedFloor({ area: g.area, perimeter: g.perimeter, wallThickness: wallT, Rf, h: floor.h / 1000, Uw: floor.skirtUw ?? 1 / (RS.si.horizontal + RS.se), eps: floor.eps, lambdaGround: floor.lambdaGround });
          fU = sp.U;
          records.push(...(prefix ? sp.records.map((x) => ({ ...x, title: `${prefix}${x.title}` })) : sp.records));
          toVerify.push(`${prefix}plancher sur vide sanitaire : EN ISO 13370 § 9.3 (formules saisies sans relecture du texte)`);
        }
      } else if (floor.kind === 'outside') {
        const o = outsideFloor({ Rf });
        fU = UfC;
        records.push(prefix ? { ...o.record, title: `${prefix}${o.record.title}` } : o.record);
      } else if (floor.kind === 'unheated') {
        fU = UfC;
        if (floor.b === undefined || !(floor.b >= 0 && floor.b <= 1)) missing.push(`${prefix}plancher sur local non chauffé : facteur b à saisir (EN ISO 13789 § 6.5) — jamais supposé`);
        else {
          fB = floor.b;
          toVerify.push(`${prefix}plancher sur local non chauffé : b ${num(floor.b, 2)}${floor.bSource ? ` (${floor.bSource})` : ' (source à noter)'}`);
        }
      }
    }
    return { U: fU, Ug: fUg, b: fB, UC: UfC };
  };
  let floorU: number | undefined;
  let floorUg: number | undefined;
  let floorB = 1;
  if (hasLevels) {
    const f = floorCalc(b.floor, env.ground, b.walls.construction, '');
    floorU = f.U;
    floorUg = f.Ug;
    floorB = f.b;
  }
  // ─── halls (lot 5) : parois, plancher de chaque hall (son aire et son périmètre) ───
  const hallCalc = new Map<string, { U?: number; Ug?: number; b: number; UC?: number; name: string; theta: number }>();
  for (const h of env.halls) {
    const p = h.params;
    const prefix = `${p.name || p.id} — `;
    uOf(p.walls.long, `${prefix}Murs longs`);
    if (p.walls.gable) uOf(p.walls.gable, `${prefix}Pignons`);
    uOf(p.roofConstruction, `${prefix}Toiture`);
    for (const sl of p.slopes) if (sl?.construction) uOf(sl.construction, `${prefix}Pan`);
    const f = floorCalc(p.floor, { area: h.geometry.floorArea, perimeter: h.geometry.perimeter }, p.walls.long, prefix);
    const z = s.zones[p.id] ?? { use: p.use ?? 'sport', heated: true };
    hallCalc.set(p.id, { ...f, name: p.name || p.id, theta: zoneConditions(z, climate).theta });
  }

  // ─── baies (EN ISO 10077-1) ───
  // seules les baies acceptées par l'enveloppe (côté trouvé, dimensions, ni refusées) sont comptées
  const accepted = new Set(env.surfaces.filter((x) => x.opening).map((x) => x.opening as string));
  const openings: GenericOpeningResult[] = b.openings.filter((o) => accepted.has(o.id)).map((o) => {
    const area = (o.w / 1000) * (o.h / 1000) * o.count;
    if (o.Uw !== undefined) return { id: o.id, kind: o.kind, edge: o.edge, w: o.w, h: o.h, count: o.count, area, U: o.Uw, from: 'saisi', missing: [] };
    const r = o.kind === 'window' ? windowU({ w: o.w, h: o.h, frame: o.frame ?? 0, Ug: o.Ug, Uf: o.Uf, psiG: o.psiG }) : doorU({ w: o.w, h: o.h, frame: o.frame ?? 0, Up: o.Ug, Uf: o.Uf });
    if (r.record) records.push({ ...r.record, title: `${o.kind === 'window' ? 'Fenêtre' : 'Porte'} ${o.id} — ${r.record.title}` });
    const miss = r.missing.map((m) => `baie ${o.id} : ${m}`);
    missing.push(...miss);
    return { id: o.id, kind: o.kind, edge: o.edge, w: o.w, h: o.h, count: o.count, area, U: r.U, from: r.U !== undefined ? 'calculé' : 'manquant', ...(r.record ? { record: r.record } : {}), missing: miss };
  });
  if (openings.some((o) => o.from === 'saisi')) toVerify.push('baies : U saisis, à confirmer par la fiche du fabricant');

  // ─── surfaces ───
  // lot 2 : baies refusées (hors du mur, chevauchement, surface dépassée) : ni soustraites ni comptées ⇒ incomplet
  for (const x of env.refused) missing.push(`baie refusée — ${x.text}`);
  // lot 2 : chaque mur a un seul côté adjacent ; b selon ce qu'il y a derrière (bâtiment chauffé à la même consigne : 0)
  const thetaOfLevel = (level: number) => {
    const L = b.levels[level];
    return zoneConditions(s.zones[L?.id ?? ''] ?? { use: L?.use ?? 'bureau', heated: true }, climate).theta;
  };
  const thetaOf = (sf: { level: number; hall?: string }) => (sf.hall ? (hallCalc.get(sf.hall)?.theta ?? thetaOfLevel(-1)) : thetaOfLevel(sf.level));
  const adjOf = (edge?: string) => (edge ? b.walls.adjacent?.[edge] : undefined);
  const wallB = new Map<string, ReturnType<typeof adjacentB>>();
  for (const sf of env.surfaces) if (sf.element === 'wall' && sf.edge) wallB.set(sf.edge, adjacentB(adjOf(sf.edge), thetaOf(sf), climate.thetaE));
  const bMissing = [...wallB.entries()].filter(([, x]) => x.missing).map(([e]) => e);
  if (bMissing.length) missing.push(`côtés contre un local non chauffé sans facteur b : ${bMissing.join(', ')}`);
  for (const [e, x] of wallB) if (x.verify) toVerify.push(`côté ${e} : ${x.verify}`);
  const surfaces: GenericSurfaceResult[] = [];
  const byKey = new Map<string, GenericSurfaceResult>();
  const hallStrips: GenericSurfaceResult[] = [];
  for (const sf of env.surfaces) {
    if (sf.strip) {
      // lot 5 : bande translucide d'un pan de hall — U de la fiche du produit, sinon manquant
      const st = (env.halls.find((h) => h.id === sf.hall)?.params.slopes ?? []).flatMap((x) => x?.strips ?? []).find((x) => sf.id.endsWith(`:${x.id}`));
      const Ust = st?.U !== undefined && st.U > 0 ? st.U : undefined;
      if (Ust === undefined) missing.push(`${sf.label ?? sf.id} : U de la bande translucide à saisir (fiche du produit)`);
      else toVerify.push(`${sf.label ?? sf.id} : U ${num(Ust, 2)} W/m²K saisi${st?.source ? ` (${st.source})` : ' (source à noter)'}`);
      hallStrips.push({ key: `strip:${sf.id}`, element: 'window', label: sf.label ?? sf.id, area: sf.area, U: Ust, b: 1, H: Ust !== undefined ? Ust * sf.area : undefined, hall: sf.hall });
      continue;
    }
    if (sf.element === 'window' || sf.element === 'door') continue;
    const wb = sf.element === 'wall' && sf.edge ? wallB.get(sf.edge) : undefined;
    const hc = sf.hall ? hallCalc.get(sf.hall) : undefined;
    // lot 5 : les surfaces d'un hall sont regroupées à part (identités hall et niveaux distinctes)
    const key = `${sf.hall ? `${sf.hall}:` : ''}${sf.element}:${sf.construction ?? ''}:${sf.below ?? ''}${wb && (wb.b !== 1 || wb.party) ? `:b${Math.round(wb.b * 1e6) / 1e6}${wb.party ? ':mitoyen' : ''}` : ''}`;
    let cur = byKey.get(key);
    if (!cur) {
      const c = cons(sf.construction);
      const Uv = hc
        ? sf.element === 'floor'
          ? hc.U
          : U[sf.construction ?? '']
        : sf.element === 'floor'
          ? sf.below && sf.below !== b.floor.kind
            ? UfloorC
            : floorU
          : sf.element === 'roof'
            ? sf.construction === b.roof.construction
              ? Uroof
              : U[sf.construction ?? '']
            : U[sf.construction ?? ''];
      const bb = sf.element === 'floor' && sf.below === 'unheated' ? (hc ? hc.b : floorB) : (wb?.b ?? 1);
      const label = hc ? `${hc.name} — ${c?.name ?? sf.element}` : (c?.name ?? sf.element);
      const fromKind = sf.element === 'floor' ? (hc ? env.halls.find((h) => h.id === sf.hall)?.params.floor.kind : b.floor.kind) : undefined;
      cur = { key, element: sf.element, label, construction: sf.construction, area: 0, U: Uv, b: bb, from: fromKind, ...(wb?.party ? { party: true } : {}), ...(wb?.source ? { bSource: wb.source } : {}), ...(sf.hall ? { hall: sf.hall } : {}) };
      byKey.set(key, cur);
      surfaces.push(cur);
    }
    cur.area += sf.area;
  }
  // registre des faces (lot 2) : brut, baies, net, derrière, b, source, état des baies
  const confirmedZero = new Set(b.walls.noOpenings ?? []);
  const withOpenings = new Set((b.openings ?? []).map((o) => o.edge));
  const faces: FaceRow[] = env.surfaces
    .filter((sf) => sf.element === 'wall' || sf.element === 'roof' || sf.element === 'floor')
    .map((sf) => {
      const wb = sf.element === 'wall' && sf.edge ? wallB.get(sf.edge) : undefined;
      const adj = adjOf(sf.edge);
      const adjacent: Adjacent = sf.element === 'floor' ? (sf.below === 'ground' ? 'sol' : sf.below === 'crawl' ? 'vide-sanitaire' : sf.below === 'unheated' ? 'local-non-chauffe' : 'exterieur') : adj?.kind ?? 'exterieur';
      const state: OpeningsState = sf.element !== 'wall' ? 'model' : withOpenings.has(sf.edge ?? '') ? 'entered' : confirmedZero.has(sf.edge ?? '') ? 'confirmed-zero' : 'not-entered';
      const gross = sf.gross ?? sf.area;
      const hc = sf.hall ? hallCalc.get(sf.hall) : undefined;
      const bb = sf.element === 'floor' && sf.below === 'unheated' ? (hc ? hc.b : floorB) : (wb?.b ?? 1);
      return {
        id: sf.id,
        level: sf.level,
        element: sf.element as FaceRow['element'],
        label: sf.label ?? sf.edge ?? b.levels[sf.level]?.name ?? sf.id,
        gross,
        openings: sf.openingsArea ?? 0,
        net: sf.area,
        adjacent,
        b: bb,
        ...(wb?.source ? { bSource: wb.source } : sf.element === 'floor' && sf.below === 'unheated' ? { bSource: (hc ? env.halls.find((h) => h.id === sf.hall)?.params.floor.b : b.floor.b) === undefined ? 'b à saisir' : 'b saisi' } : {}),
        party: !!wb?.party,
        source: wb?.missing || state === 'not-entered' ? 'a-qualifier' : 'saisie',
        openingsState: state,
        ...(wb?.missing ? { bMissing: true } : {}),
      } satisfies FaceRow;
    });
  const toQualify = faces.filter((f) => f.element === 'wall' && f.openingsState === 'not-entered' && !f.party).map((f) => f.label);
  if (toQualify.length) toVerify.push(`côtés sans baie renseignée (à qualifier) : ${toQualify.join(', ')} — saisir les baies ou confirmer « aucune baie »`);
  for (const sf of surfaces) sf.H = sf.U !== undefined ? sf.U * sf.area * sf.b : undefined;
  surfaces.push(...hallStrips);
  for (const o of openings)
    surfaces.push({ key: `${o.kind}:${o.id}`, element: o.kind, label: `${o.kind === 'window' ? 'Fenêtre' : 'Porte'} ${o.id} (${o.count} × ${num(o.w / 1000, 2)} × ${num(o.h / 1000, 2)} m)`, area: o.area, U: o.U, b: 1, H: o.U !== undefined ? o.U * o.area : undefined });

  // ─── locaux (un par niveau) ───
  const zoneOf = (level: number) => {
    const L = b.levels[level];
    const z = s.zones[L?.id ?? ''] ?? { use: L?.use ?? 'bureau', heated: true };
    const info = env.levels[level];
    const zz = z.moisture && !z.moisture.volume && info ? { ...z, moisture: { ...z.moisture, volume: info.area * (info.height / 1000) } } : z;
    return { id: L?.id ?? '', ...zoneConditions(zz, climate) };
  };
  const hallRoom = (h: GenericEnvelope['halls'][number]) => {
    const z = s.zones[h.id] ?? { use: h.params.use ?? 'sport', heated: true };
    const zz = z.moisture && !z.moisture.volume ? { ...z, moisture: { ...z.moisture, volume: h.geometry.volume } } : z;
    return { id: h.id, ...zoneConditions(zz, climate) };
  };
  const rooms = [...b.levels.map((_, i) => zoneOf(i)), ...env.halls.map(hallRoom)];
  if (!rooms.length) rooms.push({ id: '', ...zoneConditions({ use: 'bureau', heated: true }, climate) });
  const moistureMissing: string[] = [];
  const worst = rooms
    .map((z) => ({ z, f: fRsiMin(z.theta, z.rh, climate.thetaE, climate.thetaEMould ?? climate.thetaE) }))
    .reduce((a, x) => (Math.max(x.f.fMould, x.f.fDew) > Math.max(a.f.fMould, a.f.fDew) ? x : a));
  const fMin = Math.max(worst.f.fMould, worst.f.fDew);
  for (const r of rooms) {
    if (r.moisture?.alerts.includes('gas-heater')) toVerify.push(`${r.label} (${r.id}) : chauffage à combustion sans évacuation — ${num(r.moisture.G, 0)} g d'eau par heure`);
    // lot 6 : douches sans eau par douche = manquant ; conduit, moyenne des douches = à vérifier
    for (const x of r.moisture?.missing ?? []) moistureMissing.push(`${r.label} (${r.id}) : ${x}`);
    for (const x of r.moisture?.notes ?? []) toVerify.push(`${r.label} (${r.id}) : ${x}`);
  }

  // ─── ponts thermiques (T16 : générateur de jonctions, calcul 2D) ───
  const groups = new Map<string, { j: GenericJunction; length: number }>();
  for (const j of env.junctions) {
    const k = groupKey(s, j);
    const g = groups.get(k);
    if (g) g.length += j.length;
    else groups.set(k, { j, length: j.length });
  }
  const junctions: GenericJunctionResult[] = [];
  for (const [key, { j, length }] of groups) {
    const isDoor = !!j.opening && b.openings.find((o) => o.id === j.opening)?.kind === 'door';
    const label0 = isDoor ? GENERIC_JUNCTION_LABEL[j.kind].replace('Fenêtre', 'Porte') : GENERIC_JUNCTION_LABEL[j.kind];
    const ov = s.psiOverrides?.[j.kind];
    const hc = j.hall ? hallCalc.get(j.hall) : undefined;
    const label = hc ? `${hc.name} — ${label0}` : label0;
    const base: GenericJunctionResult = { key, kind: j.kind, label, wall: j.wall, other: j.other, length, raccords: [], missing: [], detail: { opening: j.opening, column: j.column, ...(j.hall ? { hall: j.hall } : {}) }, ...(j.hall ? { hall: j.hall } : {}) };
    const jUg = hc ? hc.Ug : floorUg;
    if (NO_2D.has(j.kind)) {
      // faîtage, bord de bande translucide : pas de coupe 2D dans l'outil — ψ d'un catalogue, sinon manquant
      if (ov) {
        base.override = ov;
        base.psi = ov.psi;
        toVerify.push(`${label} : ψ ${num(ov.psi, 3)} W/mK saisi (${ov.source})`);
      } else {
        base.missing.push('ψ à saisir depuis un catalogue (pas de coupe 2D de cette jonction dans l’outil)');
        missing.push(`${label} : ψ à saisir depuis un catalogue (pas de coupe 2D de cette jonction dans l’outil)`);
      }
      base.H = base.psi !== undefined ? base.psi * length : undefined;
      junctions.push(base);
      continue;
    }
    const inp = junctionInput(s, lib, env, j, jUg);
    if (!inp.wall) {
      base.missing.push(`paroi type « ${j.wall} » absente`);
      missing.push(`${label} : paroi type « ${j.wall} » absente`);
      junctions.push(base);
      continue;
    }
    if (j.kind === 'wall-floor-ground' && jUg === undefined) base.missing.push('U du plancher sur terre-plein non calculé');
    if (j.opening && !inp.options?.window) base.missing.push('baie : Uw ou Ug / Uf à saisir pour dessiner le dormant');
    let gj: ReturnType<typeof genericJunction> | undefined;
    if (!base.missing.length) {
      try {
        gj = genericJunction(j.kind, { wall: inp.wall, other: inp.other, lib, options: inp.options });
      } catch (e) {
        base.missing.push(`dessin impossible : ${(e as Error).message}`);
      }
    }
    if (gj) {
      base.continuity = gj.continuity;
      base.raccords = gj.raccords;
      base.missing.push(...gj.missing);
      toVerify.push(...inp.notes);
      if (!gj.missing.length && !ov) {
        const d = runDetail(gj.spec, lib, opts.cache, !!opts.fast);
        base.missing.push(...d.missing);
        base.psi = j.kind === 'wall-floor-ground' ? (d.psiE ?? undefined) : d.psiE;
        base.fRsi = d.fRsi;
        if (d.fRsi !== undefined) base.mould = { fMin, ok: d.fRsi >= fMin, zone: `${worst.z.label} (${worst.z.id})` };
        const rec = d.records.find((x) => x.key === 'thermal.psi' || /ψ/.test(x.title));
        if (rec) records.push({ ...rec, title: `${label} — ${rec.title}` });
        if (d.quality === 'suggested') toVerify.push(`${label} : λ à vérifier`);
      }
      if (gj.continuity.insulation === 'interrupted') toVerify.push(`${label} : isolant interrompu (${gj.continuity.notes.join(' ; ') || 'voir le détail'})`);
    }
    if (ov) {
      base.override = ov;
      base.psi = ov.psi;
      toVerify.push(`${label} : ψ ${num(ov.psi, 3)} W/mK saisi (${ov.source})`);
    }
    if (base.missing.length) missing.push(...base.missing.map((m) => `${label} : ${m}`));
    base.H = base.psi !== undefined ? base.psi * length : undefined;
    junctions.push(base);
  }

  // ─── bilan ───
  // surface de référence : sans les parois contre un bâtiment chauffé (mitoyen) — leur perte reste comptée dans H_T
  const area = sum(surfaces.filter((x) => !x.party).map((x) => x.area));
  const Hsurfaces = sum(surfaces.map((x) => x.H ?? NaN));
  const Hbridges = sum(junctions.map((x) => x.H ?? NaN));
  const H = Hsurfaces + Hbridges;
  const Umean = area > 0 ? H / area : undefined;
  const target = s.target.value;
  const eta = Umean !== undefined && Number.isFinite(Umean) ? Umean / target : undefined;
  const incomplete = missing.length > 0 || !Number.isFinite(H);
  const quality: GenericStudyResult['quality'] = incomplete ? 'incomplete' : toVerify.length ? 'suggested' : 'ok';
  const verdict = thermalVerdict(eta, quality);
  if (Number.isFinite(H)) {
    records.push({ key: 'thermal.HT', title: 'Coefficient de transmission de l’enveloppe', clause: 'EN ISO 13789:2017 (dimensions extérieures)', formula: 'H_T = Σ b·U·A + Σ b·ψ·l + Σ b·χ', withValues: `H_T = ${num(Hsurfaces, 1)} + ${num(Hbridges, 1)} + 0 = ${num(H, 1)} W/K`, result: H });
    records.push({ key: 'thermal.Umean', title: 'U moyen de l’enveloppe (ponts thermiques compris)', clause: 'EN ISO 13789:2017', formula: 'U = H_T / A', withValues: `U = ${num(H, 1)} / ${num(area, 1)} = ${num(Umean as number, 3)} W/m²K ≤ ${num(target, 2)} ?`, result: Umean, limit: target, eta });
  }
  const postes = [
    ...surfaces.filter((x) => x.H !== undefined).map((x) => ({ key: x.key, label: x.label, H: x.H as number })),
    ...junctions.filter((x) => x.H !== undefined).map((x) => ({ key: x.key, label: x.label, H: x.H as number })),
  ]
    .map((p) => ({ ...p, share: Number.isFinite(H) && H > 0 ? p.H / H : undefined }))
    .sort((a, c) => c.H - a.H);

  // ─── exigences (T17) ───
  const worstU = (el: 'wall' | 'roof' | 'floor' | 'window' | 'door') => {
    const xs = surfaces.filter((x) => x.element === el).map((x) => x.U);
    if (!xs.length) return undefined;
    if (xs.some((x) => x === undefined)) return undefined;
    return Math.max(...(xs as number[]));
  };
  // exigence d'une autre affaire : gardée pour mémoire, jamais appliquée (lot 1)
  const outOfScope: string[] = [];
  const reqApplies = requirementApplies(s.requirement, s.project);
  if (s.requirement && !reqApplies) outOfScope.push(`exigence « ${s.requirement.name} » de l’affaire ${projectText(s.requirement.project)} : autre affaire, non appliquée`);
  const requirements = s.requirement && reqApplies
    ? checkRequirements(s.requirement, {
        U: { wall: worstU('wall'), roof: worstU('roof'), floor: worstU('floor'), window: worstU('window'), door: worstU('door') },
        Umean,
        worstPsi: junctions.some((x) => x.psi !== undefined) ? Math.max(...junctions.map((x) => x.psi ?? -Infinity)) : undefined,
        worstFRsi: junctions.some((x) => x.fRsi !== undefined) ? Math.min(...junctions.map((x) => x.fRsi ?? Infinity)) : undefined,
      })
    : undefined;

  // ─── condensation (Glaser) et fiche des couches (T14) ───
  const elements0: Array<{ element: 'wall' | 'roof' | 'floor'; key: string; floorBelow?: GenericBuilding['floor']['kind'] }> = [
    ...wallKeys.map((k) => ({ element: 'wall' as const, key: k })),
    ...(hasLevels ? [{ element: 'roof' as const, key: b.roof.construction }] : []),
    ...(hasLevels && b.floor.kind !== 'ground' ? [{ element: 'floor' as const, key: b.floor.construction, floorBelow: b.floor.kind }] : []),
    // lot 5 : parois des halls
    ...env.halls.flatMap((h) => {
      const p = h.params;
      return [
        { element: 'wall' as const, key: p.walls.long },
        ...(p.walls.gable ? [{ element: 'wall' as const, key: p.walls.gable }] : []),
        { element: 'roof' as const, key: p.roofConstruction },
        ...p.slopes.filter((x) => x?.construction).map((x) => ({ element: 'roof' as const, key: x.construction as string })),
        ...(p.floor.kind !== 'ground' ? [{ element: 'floor' as const, key: p.floor.construction, floorBelow: p.floor.kind }] : []),
      ];
    }),
  ];
  const seenEl = new Set<string>();
  const elements = elements0.filter((e) => {
    const k = `${e.element}|${e.key}`;
    if (seenEl.has(k)) return false;
    seenEl.add(k);
    return true;
  });
  const vEls = elements
    .map((e) => {
      const c = cons(e.key);
      return c ? { element: e.element, ...constructionVapour(c, lib, s.vapourSd ?? {}) } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x);
  const vapour = vapourChecks(vEls, rooms, climate);
  for (const v of vapour) {
    if (v.result.missing.length) toVerify.push(`condensation dans « ${v.name} » : ${v.result.missing.join(', ')} à saisir`);
    else if (v.monthly && !v.monthly.none && !v.monthly.dries) toVerify.push(`condensation dans « ${v.name} » qui ne sèche pas en un an`);
    else if (!v.monthly && v.result.planes.length) toVerify.push(`condensation possible dans « ${v.name} » (${v.result.planes[0].name}) aux conditions de calcul : à vérifier mois par mois avec le climat du lieu`);
  }
  const monthsOk = climate.months?.length === 12 && climate.months.every((m) => Number.isFinite(m?.theta) && Number.isFinite(m?.rh));
  const sheets = opts.fast
    ? []
    : vapour.map((v) =>
        layerSheet(v, {
          lib,
          months: monthsOk ? climate.months!.map((m) => ({ thetaI: v.room.theta, phiI: v.room.rh, thetaE: m.theta, phiE: m.rh })) : undefined,
          ventedCladding: !!cons(elements.find((e) => cons(e.key)?.name === v.name)?.key)?.layers.some((l) => (l.role === 'air' && l.air === 'ventilated') || l.role === 'cladding'),
          floorBelow: v.element === 'floor' ? (elements.find((e) => e.element === 'floor' && cons(e.key)?.name === v.name)?.floorBelow ?? b.floor.kind) : undefined,
        }),
      );

  // ─── parties courantes à ossature : fRsi au droit des montants / chevrons ───
  const fields: GenericStudyResult['fields'] = [];
  if (!opts.fast)
    for (const e of elements) {
      const c = cons(e.key);
      if (!c?.framing) continue;
      const spec = constructionPeriod(c, lib);
      if (!spec) continue;
      const d = runDetail(spec, lib, opts.cache, false);
      fields.push({ construction: c.key, name: c.name, fRsi: d.fRsi, fMin, ok: d.fRsi !== undefined ? d.fRsi >= fMin : undefined });
    }

  // ─── raccords à faire (mètres) ───
  const rmap = new Map<string, { kind: Raccord['kind']; where: string; m: number }>();
  for (const j of junctions)
    for (const r of j.raccords) {
      const k = `${r.kind}|${r.where}`;
      const cur = rmap.get(k) ?? { kind: r.kind, where: r.where, m: 0 };
      cur.m += r.lengthPerM * j.length;
      rmap.set(k, cur);
    }

  return {
    env,
    faces,
    surfaces,
    openings,
    junctions,
    U,
    floorU,
    area,
    H: Number.isFinite(H) ? H : undefined,
    Hsurfaces: Number.isFinite(Hsurfaces) ? Hsurfaces : undefined,
    Hbridges: Number.isFinite(Hbridges) ? Hbridges : undefined,
    Umean: Umean !== undefined && Number.isFinite(Umean) ? Umean : undefined,
    eta,
    verdict: requirements && requirements.verdict === 'fail' && verdict === 'ok' ? 'fail' : verdict,
    targetVerdict: verdict,
    quality,
    engine: THERMAL_ENGINE_VERSION,
    ...(outOfScope.length ? { outOfScope } : {}),
    ...(requirements ? { requirements } : {}),
    vapour,
    sheets,
    fields,
    raccords: [...rmap.values()],
    halls: env.halls.map((h) => ({ id: h.id, name: h.name, ...(hallCalc.get(h.id)?.U !== undefined ? { floorU: hallCalc.get(h.id)?.U } : {}), floorArea: h.geometry.floorArea, perimeter: h.geometry.perimeter, volume: h.geometry.volume, slopeWidth: h.geometry.slopeWidth })),
    missing: [...new Set(missing)],
    toVerify: [...new Set(toVerify)],
    ...(moistureMissing.length ? { moistureMissing: [...new Set(moistureMissing)] } : {}),
    records,
    postes,
  };
}

/** Détail 2D d'une jonction du résultat (pour l'éditeur de détail et le rapport). */
export function genericJunctionDetail(s: GenericStudySettings, lib: ThermalLibrary, r: GenericStudyResult, key: string, cache?: GenericDetailCache): { spec: DetailSpec; d: DetailResult } | null {
  const jr = r.junctions.find((x) => x.key === key);
  if (!jr) return null;
  const j = r.env.junctions.find((x) => groupKey(s, x) === key);
  if (!j) return null;
  const hall = j.hall ? r.halls?.find((h) => h.id === j.hall) : undefined;
  const hallP = j.hall ? s.building.halls?.find((h) => h.id === j.hall) : undefined;
  const floorUg = hall ? (hallP?.floor.kind === 'ground' ? hall.floorU : undefined) : s.building.floor.kind === 'ground' ? r.floorU : undefined;
  if ((NO_2D as Set<string>).has(j.kind)) return null;
  const inp = junctionInput(s, lib, r.env, j, floorUg);
  if (!inp.wall) return null;
  const gj = genericJunction(j.kind, { wall: inp.wall, other: inp.other, lib, options: inp.options });
  return { spec: gj.spec, d: runDetail(gj.spec, lib, cache, false) };
}

/** Entrée des quatre statuts (lot 1) pour une étude « bâtiment saisi » : jonctions et parties courantes contrôlées. */
export function genericStatusInput(r: GenericStudyResult): StatusInput {
  return {
    verdict: r.verdict,
    verdictBasis: 'target',
    targetVerdict: r.targetVerdict ?? r.verdict,
    ...(r.eta !== undefined ? { eta: r.eta } : {}),
    quality: r.quality,
    missing: r.missing,
    toVerify: r.toVerify,
    ...(r.outOfScope ? { outOfScope: r.outOfScope } : {}),
    ...(r.moistureMissing ? { moistureMissing: r.moistureMissing } : {}),
    locations: r.junctions.filter((j) => j.mould).map((j) => ({ mould: { ok: !!j.mould?.ok } })),
    fields: r.fields.filter((f) => f.ok !== undefined).map((f) => ({ mould: { ok: !!f.ok } })),
  };
}
