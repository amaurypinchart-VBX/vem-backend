// Étude thermique d'une installation (T3–T7) : enveloppe (envelope.ts) × construction Viewbox (presets.ts) × parois de
// la bibliothèque → U de chaque paroi, ψ de chaque type de jonction (calcul 2D), H_T, U moyen, verdict par rapport à
// l'objectif, porte nécessaire, contrôle de moisissure / condensation par local, puis solutions (capots, portes,
// doublages, épaisseurs) classées par impact et par prix. Pur : tourne dans un Worker et dans les tests.
import type { CalcRecord, Verdict } from './records';
import { num, thermalVerdict } from './records';
import type { ForeignValue, MigrationTrace, ProjectRef, RevisionRef } from './audit';
import type { Jurisdiction } from './jurisdiction';
import { THERMAL_ENGINE_VERSION, confirmationNeedsReview, projectText, requirementApplies } from './audit';
import type { Construction } from './types';
import type { DetailRegion, DetailResult, DetailSpec, MaterialLookup } from './detail';
import { computeDetail, materialsSig } from './detail';
import type { BridgeClass, Envelope, EnvelopeElement } from './envelope';
import type { Cap, JunctionClass, ViewboxBuild, WallPose } from './presets';
import { BUILD_VIEWBOX, JUNCTION_PRESET, POSE_CLADDING, POSE_FLUSH, STACK_BAND, STACK_GAP, capLabel, floorPeriod, joistName, roofPeriod, stackBand, wallPeriod } from './presets';
import type { ThermalLibrary } from '../library/merge';
import { materialLookup } from '../library/merge';
import { computeConstruction } from './layers';
import { buildWithWall, drawWithLining } from './wallDraw';
import type { Point3DResult, PointKind, PointZone } from './detail3d';
import { computePoint3D, point3dSpec } from './detail3d';
import type { ElementResult, PointElement } from './pointElements';
import { computeElement, elementCount } from './pointElements';
import type { Climate, ZoneSetting } from './zones';
import { DEFAULT_CLIMATE, fRsiMin, zoneConditions } from './zones';
import type { LayerSheet, MontageRow, MontageSettings, UnderfloorSetting } from './layerSheet';
import { layerSheet, montageRows } from './layerSheet';
import { suspendedFloor } from './iso13370';
import { DEFAULT_TARGET } from './target';
import type { FaceRow } from './faceRegister';
import { viewboxFaces } from './faceRegister';
import type { RequirementCheck, RequirementSet } from './requirements';
import { checkRequirements } from './requirements';
import { RS } from './surface';
import type { VapourCheck } from './vapour';
import { vapourChecks, vapourElements } from './vapour';
import type { FrozenBaseline } from './scenarios';

/** Portes : classes de performance à demander au fournisseur (W/m²K) — pas des produits. */
export const DOOR_CLASSES = [2.0, 1.6, 1.3, 1.0, 0.8];
/** ψ de pose d'une porte par défaut : hypothèse du pré-calcul de Berne (annexe A), à remplacer. */
export const DOOR_PSI_DEFAULT = 0.15;

export interface DoorSetting {
  /** conseillée = la classe qui suffit pour atteindre l'objectif ; classe choisie ; valeur de la porte réelle */
  mode: 'recommended' | 'class' | 'custom';
  U?: number;
  psi: number;
}

export interface Lining {
  t: number;
  lambda: number;
}

/** Réglage d'un côté de box (mur de ce côté, ce qu'il y a derrière). */
export interface SideSetting {
  wall?: string;
  exposure?: 'heated' | 'unheated';
  /** contre un local non chauffé : facteur b (EN ISO 13789) */
  b?: number;
}
/** b par défaut d'un côté contre un local non chauffé (comme une box non chauffée voisine). */
export const B_UNHEATED_SIDE = 0.5;

/**
 * Bâtiment chauffé voisin tel qu'il est sur place (A. Pinchart 08.12.2026 : « il y aura un écart de 5 ou 10 cm, de l'air
 * entre les deux ; c'est un hall sportif chauffé à une température légère ») — vaut pour tous les côtés « heated ».
 * Absent = contact, chauffé comme la box ⇒ b = 0.
 */
export interface HeatedNeighbour {
  /** ce que c'est (« hall de sport »), repris dans le bilan et le rapport */
  label?: string;
  /** entre la box et le bâtiment : contact ; lame d'air fermée (en tête, en pied, aux extrémités) ; lame d'air ouverte */
  gap: 'contact' | 'closed' | 'open';
  /** largeur de la lame d'air (mm), pour le rapport */
  gapMm?: number;
  /** température la plus basse tenue dans le bâtiment voisin pendant la saison de chauffe, réduit de nuit compris (°C) ; absent = comme la box */
  theta?: number;
}

/**
 * b d'un côté contre le bâtiment chauffé voisin : lame d'air ouverte ⇒ dehors (EN ISO 6946 : lame fortement ventilée,
 * b = 1) ; contact ou lame fermée ⇒ b = (θi − θvoisin) / (θi − θe) (EN ISO 13789), 0 si le voisin est au moins aussi chaud.
 */
export function neighbourB(n: HeatedNeighbour | undefined, thetaI: number, thetaE: number): number {
  if (!n) return 0;
  if (n.gap === 'open') return 1;
  if (n.theta === undefined || !(thetaI - thetaE > 0)) return 0;
  return Math.min(1, Math.max(0, (thetaI - n.theta) / (thetaI - thetaE)));
}

type SideCtx = Pick<ThermalStudySettings, 'sides'> & Partial<Pick<ThermalStudySettings, 'heatedNeighbour' | 'zones' | 'climate'>>;

/** Facteur b d'un côté (1 dehors ; contre un bâtiment chauffé : 0, ou selon sa température et la lame d'air). */
export function sideB(s: SideCtx, sideId: string | undefined): number {
  const x = sideId ? s.sides?.[sideId] : undefined;
  if (!x?.exposure) return 1;
  if (x.exposure === 'heated') {
    if (!s.heatedNeighbour) return 0;
    const k = (sideId as string).lastIndexOf(':');
    const moduleId = k > 0 ? (sideId as string).slice(0, k) : (sideId as string);
    const climate = s.climate ?? DEFAULT_CLIMATE;
    return neighbourB(s.heatedNeighbour, zoneConditions(s.zones?.[moduleId], climate).theta, climate.thetaE);
  }
  return Math.min(1, Math.max(0, x.b ?? B_UNHEATED_SIDE));
}

/** Côté mitoyen d'un bâtiment chauffé (contact ou lame d'air fermée) : hors de la surface de référence, même si b > 0. */
export function sidePartyWall(s: SideCtx, sideId: string | undefined): boolean {
  return !!sideId && s.sides?.[sideId]?.exposure === 'heated' && s.heatedNeighbour?.gap !== 'open';
}

/** Le bâtiment voisin en clair (bilan, questions). */
export function neighbourText(n: HeatedNeighbour): string {
  const mm = n.gapMm ? ` de ${num(n.gapMm, 0)} mm` : '';
  return `${n.label?.trim() || 'bâtiment chauffé'}${n.theta !== undefined ? `, ${num(n.theta, 0)} °C au plus bas` : ', chauffé comme la box'}, ${n.gap === 'contact' ? 'en contact' : n.gap === 'closed' ? `lame d’air fermée${mm}` : `lame d’air ouverte${mm}`}`;
}

/** Type de mur d'un côté. */
export const sideWall = (s: Pick<ThermalStudySettings, 'sides' | 'wall'>, sideId: string | undefined) => (sideId ? s.sides?.[sideId]?.wall : undefined) ?? s.wall;

/** Côtés d'un endroit (rive / jonction entre niveaux : son côté ; poteaux et angles : côtés de ses box qui passent à moins de 200 mm). */
export function locationSides(env: Envelope, l: { id: string; at: [number, number]; modules: string[] }): string[] {
  const m = l.id.match(/^(?:rive-haute|rive-basse|etage):(.+)$/);
  if (m) return [m[1]];
  const out: string[] = [];
  for (const f of env.facades) {
    if (l.modules.length && !l.modules.includes(f.moduleId)) continue;
    const [ax, ay] = f.a;
    const dx = f.b[0] - ax;
    const dy = f.b[1] - ay;
    const L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((l.at[0] - ax) * dx + (l.at[1] - ay) * dy) / L2));
    if (Math.hypot(l.at[0] - (ax + t * dx), l.at[1] - (ay + t * dy)) < 200) out.push(f.id);
  }
  return out;
}

export interface ThermalStudySettings {
  version: 1;
  build: ViewboxBuild;
  /** paroi type des murs (bibliothèque, ou composée dans l'étude : `customWalls`) */
  wall: string;
  /** parois composées pour cette étude (« 🧱 Composer une paroi »), pas forcément dans la bibliothèque */
  customWalls?: Construction[];
  /** ponts ponctuels χ (angles et jonctions de poteaux × rives haute / basse) calculés en 3D — plus long */
  points3d?: boolean;
  /** pieds sous la rive basse et traversées (gaines, tuyaux, fixations) saisis : χ calculé en 3D */
  pointElements?: PointElement[];
  /**
   * côté par côté (id du côté de box, « VBX-01:+x ») : type de mur de ce côté (absent = `wall`) et ce qu'il y a
   * derrière (absent = dehors ; « heated » = contre un bâtiment / local chauffé et isolé ⇒ pas de perte, b = 0 ;
   * « unheated » = contre un local non chauffé ⇒ b saisi, 0,5 par défaut)
   */
  sides?: Record<string, SideSetting>;
  /** bâtiment chauffé voisin (côtés « heated ») : lame d'air, température ; absent = contact, b = 0 */
  heatedNeighbour?: HeatedNeighbour;
  /** doublage intérieur des murs (isolant ajouté sur toute la face intérieure, poteaux compris) */
  lining?: Lining;
  /**
   * pose d'une paroi dessinée (couches, montants) : absent = à fleur de la box, rien par l'extérieur (poteaux et
   * rives réisolés par l'intérieur) ; sinon débord vers l'extérieur, devant les poteaux / les rives ou non
   */
  wallPose?: WallPose;
  /** capots posés aussi par l'extérieur (autour des poteaux, sur les rives) — absent = seulement par l'intérieur */
  capsOutside?: boolean;
  /**
   * box posée sur une box (A. Pinchart 01.12.2026 : « le vide n'est pas fermé réellement, un parement pas isolé la
   * plupart du temps ; on peut réisoler par l'extérieur, et là on isole la totalité ») : absent / « open » = vide
   * derrière un parement non isolé (ou ouvert) compté comme l'air extérieur (toiture du bas et plancher du haut
   * extérieurs) ; « insulated » = isolant posé par l'extérieur sur toute la hauteur (rives + vide), vide chaud, jonction
   * entre niveaux calculée. « closed » = ancienne valeur (vide fermé par une tôle), relue comme « open ».
   */
  stackGap?: 'open' | 'insulated' | 'closed';
  /** épaisseur de l'isolant extérieur de la jonction entre niveaux (mm, absent = STACK_BAND) */
  stackBand?: number;
  /** sd (m) saisis dans l'étude pour les couches sans μ / sd (pare-vapeur, pare-pluie…), par clé de matériau / produit */
  vapourSd?: Record<string, number>;
  /** dessous du plancher (T14) : à l'air libre, plinthe fermée avec ouvertures (EN ISO 13370), fermé ; sol humide */
  underfloor?: UnderfloorSetting;
  /** mise en œuvre (T14) : plaques, produits choisis pour les joints (Soudal, Würth…) */
  montage?: MontageSettings;
  /**
   * joints du PIR alu de la toiture scotchés (A. Pinchart 01.12.2026 : « oui ») — absent = oui ; false = non confirmé
   */
  roofJointsTaped?: boolean;
  /** exigences (T17) : U max par paroi, U moyen, ψ max, fRsi min, avec leur source ; réglée = verdict principal (lot A) */
  requirement?: RequirementSet;
  /**
   * affaire VEM de l'étude (id, numéro) — posée par l'écran ; une exigence ou une valeur d'une autre affaire n'est
   * jamais appliquée (`audit.ts`). Deux affaires ne se rapprochent jamais par la ville ni par l'intitulé.
   */
  project?: ProjectRef;
  /** révision du modèle (version d'export SketchUp) ou du plan sur laquelle l'étude est calculée */
  revision?: RevisionRef;
  /** étude importée d'une autre affaire : affaire d'origine */
  origin?: ProjectRef;
  /** valeurs reprises d'un document d'une autre affaire (jamais validées ; « à vérifier » tant qu'elles restent) */
  foreign?: ForeignValue[];
  /** migrations appliquées aux réglages enregistrés (état d'origine gardé) */
  migrations?: MigrationTrace[];
  /** lot 8 : juridiction, procédure, dérogation, justificatifs tiers (aucun effet sur le calcul) */
  jurisdiction?: Jurisdiction;
  /** ancien préréglage « contrat de Berne » (retiré le 16.12.2026 : autre affaire) — relu par la migration seulement */
  projectPreset?: { id: string; at: string };
  /**
   * orientation (lot B, dossier SIA 380/1) : angle en degrés, sens horaire, du haut du plan (axe vert +Y de SketchUp)
   * vers le nord géographique ; absent = 0 (le nord de SketchUp par défaut). Sans effet sur le calcul.
   */
  north?: number;
  /** capot par défaut de chaque type de jonction (tous les endroits de ce type) */
  caps: Partial<Record<JunctionClass, Cap | null>>;
  /**
   * capot endroit par endroit (poteau, angle, côté de rive, jonction de toiture…) : clé = id de l'endroit dans
   * l'enveloppe ; null = sans capot à cet endroit ; absent = le capot du type
   */
  capsAt?: Partial<Record<JunctionClass, Record<string, Cap | null>>>;
  /** « Mes capots » : capots définis dans l'étude (produit, épaisseur, côté, recouvrement), proposés pour tous les types */
  customCaps?: Cap[];
  /**
   * formes dessinées dans le détail d'un type de jonction et ajoutées à tous ses endroits (capot sur mesure, cale,
   * plaque… ; matériau « vide » = enlever une pièce) — A. Pinchart 01.12.2026 : « dessiner des capots ou autre qui
   * seraient appliqués à tout le projet aux mêmes endroits et qui reprendraient le calcul »
   */
  shapes?: Partial<Record<JunctionClass, DetailRegion[]>>;
  door: DoorSetting;
  /** hypothèses confirmées dans l'étude (vitrages, portes, pose des portes, vide entre niveaux, plancher sur vide) */
  confirmed?: Partial<Record<ConfirmId, Confirmation>>;
  /** U des vitrages (Uw, W/m²K) ; absent = simple vitrage 10 mm calculé */
  glazingU?: number;
  zones: Record<string, ZoneSetting>;
  climate: Climate;
  target: { value: number; source?: string };
  /** valeurs saisies à la main (remplacent celles du modèle) : aires (m²) par élément, longueurs (m) par type */
  overrides: { areas?: Partial<Record<EnvelopeElement, number>>; lengths?: Partial<Record<BridgeClass, number>> };
  locks: Partial<Record<'walls' | 'roof' | 'floor' | 'doors' | 'bridges', boolean>>;
  /** prix unitaires (€ ou CHF) : capot par m et épaisseur, doublage / isolant par m² et épaisseur, porte par pièce et classe */
  prices: Record<string, number>;
  /** lot 7 : état initial figé — chaque scénario lui est comparé (hors de la clé de calcul) */
  baseline?: FrozenBaseline;
  currency: 'CHF' | 'EUR';
}

export function defaultSettings(): ThermalStudySettings {
  return {
    version: 1,
    build: BUILD_VIEWBOX,
    wall: 'MUR-QUADCORE-100',
    caps: {},
    door: { mode: 'recommended', psi: DOOR_PSI_DEFAULT },
    zones: {},
    climate: DEFAULT_CLIMATE,
    target: { ...DEFAULT_TARGET },
    overrides: {},
    locks: {},
    prices: {},
    currency: 'CHF',
  };
}

export interface Poste {
  key: string;
  label: string;
  kind: 'surface' | 'bridge';
  /** m² ou m */
  qty: number;
  /** U (W/m²K) ou ψ (W/mK) */
  value?: number;
  /** W/K */
  H?: number;
  share?: number;
  status: 'ok' | 'suggested' | 'missing';
  note?: string;
  /** ponts ponctuels : `qty` = nombre de points, `value` = χ moyen (W/K) */
  unit?: 'pt';
  /** paroi hors de la surface de référence (contre un bâtiment chauffé, b = 0) : ligne d'information */
  info?: boolean;
}

export interface MouldCheck {
  /** facteur de température minimal du local (moisissure, point de rosée) */
  fMin: number;
  fDew: number;
  ok: boolean;
  dew: boolean;
  zone: string;
}

/**
 * Partie courante (toiture, plancher, mur à montants) : point le plus froid de la face intérieure, au droit des gîtes /
 * solives / montants qui traversent l'isolant — contrôlé comme un pont thermique (fRsi ≥ fRsi,min du local le plus
 * exigeant). Analyse du 01.12.2026 : le plancher Viewbox (solives acier 60 × 100 sous le multiplex) donne fRsi 0,47
 * (1 × 18 mm) / 0,62 (2 × 18 mm) ⇒ ligne froide au sol au droit de chaque solive, que l'étude ne signalait pas.
 */
export interface FieldCheck {
  element: 'roof' | 'floor' | 'wall';
  /** ce qui traverse l'isolant (gîtes acier, solives acier, montants…) */
  name: string;
  fRsi?: number;
  /** température de surface la plus basse aux conditions de calcul (°C) */
  thetaSi?: number;
  mould?: MouldCheck;
}

/** Un endroit de l'enveloppe (un poteau, un angle, un côté de rive…) avec son capot et son contrôle de moisissure. */
export interface LocationResult {
  id: string;
  cls: JunctionClass;
  label: string;
  /** m */
  length: number;
  modules: string[];
  at: [number, number];
  segment?: [[number, number], [number, number]];
  cap: Cap | null;
  /** capot réglé à cet endroit, ou celui du type */
  capFrom: 'location' | 'class';
  detailKey: string;
  psi?: number;
  /** W/K */
  H?: number;
  fRsi?: number;
  thetaSi?: number;
  /** contrôle par rapport au local le plus exigeant des box de cet endroit */
  mould?: MouldCheck;
  quality: DetailResult['quality'];
  /** côté contre un bâtiment chauffé / local non chauffé : facteur b appliqué à H */
  b?: number;
  /** paroi type des murs de cet endroit quand elle n'est pas celle de l'étude */
  wall?: string;
}

/** Un type de jonction (tous ses endroits). */
export interface BridgeResult {
  cls: JunctionClass;
  label: string;
  length: number;
  /** capot par défaut du type */
  cap: Cap | null;
  detailKey: string;
  /**
   * ψ moyen des détails = Σ ψ·l / Σ l (ψ du détail quand tous les endroits ont le même capot) — sans le facteur b :
   * un endroit contre un bâtiment chauffé garde son ψ, c'est sa contribution qui est nulle (H, `lengthB`).
   */
  psi?: number;
  /** H du type = Σ ψ·b·l (W/K) */
  H?: number;
  /** longueur qui perd (Σ b·l), quand des endroits sont contre un bâtiment chauffé / un local non chauffé */
  lengthB?: number;
  /** endroit le plus froid */
  fRsi?: number;
  thetaSi?: number;
  mould?: MouldCheck;
  quality: DetailResult['quality'];
  missing: string[];
  /** endroits, endroits capotés, endroits à risque */
  count: number;
  capped: number;
  risk: number;
  /** répartition par capot */
  variants: Array<{ cap: Cap | null; count: number; length: number; psi?: number; detailKey: string }>;
}

/** Pont ponctuel χ d'un type d'endroit × rive (calcul 3D), et le nombre d'endroits de l'installation. */
export interface PointResult {
  kind: PointKind;
  zone: PointZone;
  label: string;
  count: number;
  capPlan: Cap | null;
  capRim: Cap | null;
  /** W/K par point */
  chi?: number;
  /** W/K pour tous les points de ce groupe */
  H?: number;
  /** facteur de température le plus bas (Rsi du calcul, information) */
  fRsiCalc?: number;
  cells: number;
  locations: string[];
  quality: 'ok' | 'suggested' | 'incomplete';
  /** ce qui empêche le calcul 3D (fuite d'air, λ manquant…) */
  missing?: string[];
  /** modèles 2D tirés du 3D et U des parties courantes (formule de χ) */
  detail?: Pick<Point3DResult, 'L3D' | 'L2D' | 'U'> & { wallA: number; wallB: number; height: number };
}

/**
 * Hypothèses de l'étude qu'une personne peut confirmer (A. Pinchart 07.12.2026 : « je vois nulle part où répondre aux
 * questions… s'il y a une limite parce que je n'ai pas rempli des informations, que je puisse les remplir ») : une fois
 * confirmée (par qui, quand, pour quelle valeur), l'hypothèse ne rend plus le verdict « limite » ; elle redevient une
 * question si la valeur change.
 */
export type ConfirmId = 'glazing' | 'door-class' | 'door-pose' | 'stack' | 'underfloor' | 'adiabatic' | 'open-facade';
export interface Confirmation {
  at: string;
  by?: string;
  /** valeur confirmée (Uw, U porte, ψ de pose, vide entre niveaux…) */
  value?: number;
  /** révision du modèle / du plan au moment de la confirmation (id, libellé) */
  revision?: string;
  revisionLabel?: string;
  /** ce qui a été confirmé, en clair (« Uw du vitrage 1,1 W/m²K, fiche X ») */
  what?: string;
}

/** Hypothèses qui dépendent de la géométrie : une confirmation faite sur une autre révision est à revoir. */
export const GEOMETRIC_CONFIRMATIONS = new Set<ConfirmId>(['adiabatic', 'open-facade', 'stack']);

/** Ce qu'on peut faire pour répondre à une question du Bilan. */
export type QuestionAction =
  /** matériau / produit « à vérifier » de la bibliothèque : confirmer sur la source, ou saisir la valeur de la fiche */
  | { kind: 'material'; key: string; product: boolean; lambda?: number; source?: string; note?: string }
  /** résistance à la vapeur à saisir (fiche du produit) */
  | { kind: 'sd'; key: string }
  /** U des portes : saisir l'U de la porte réelle, ou prendre la classe conseillée */
  | { kind: 'door'; recommended?: number }
  /** hypothèse à confirmer, avec sa valeur saisissable */
  | { kind: 'confirm'; id: ConfirmId; value?: number; unit?: string; label?: string; /** valeur montrée, pas saisissable (surface tirée du modèle) */ fixed?: boolean }
  /** joints du PIR alu de la toiture fermés au ruban */
  | { kind: 'taped' }
  /** à régler dans une étape */
  | { kind: 'goto'; step: 'envelope' | 'parts' | 'caps' }
  | { kind: 'note' };

/** Question du Bilan : ce qui rend le verdict « limite » au mieux, avec de quoi y répondre sur place. */
export interface StudyQuestion {
  id: string;
  text: string;
  /** où la valeur compte (Murs, Toiture, Plancher…) */
  where?: string[];
  action: QuestionAction;
  /** lignes « à vérifier » auxquelles cette question répond */
  answers: string[];
}

/** Terme surfacique d'une face de l'enveloppe (lot 3) : U, A, b, mitoyen ou non, type de mur. */
export interface SurfaceTerm {
  id: string;
  element: EnvelopeElement;
  moduleId?: string;
  sideId?: string;
  /** m² */
  area: number;
  U?: number;
  /** facteur de réduction (box non chauffée voisine, local non chauffé, bâtiment chauffé décrit) */
  b: number;
  /** contre un bâtiment chauffé (hors surface de référence) */
  party: boolean;
  wall?: string;
  /** contre une box non chauffée de l'installation */
  unheatedBox?: boolean;
  /** surface saisie à la main (remplace le modèle) */
  entered?: boolean;
}

export interface StudyResult {
  inputKey: string;
  /** lot 2 : registre des faces (brut, baies, net, derrière, b, source) */
  faces?: FaceRow[];
  /** termes surfaciques face par face (lot 3) */
  surfaceTerms?: SurfaceTerm[];
  /** questions à régler (une par valeur à vérifier, avec l'action pour y répondre) */
  questions?: StudyQuestion[];
  /** hypothèses confirmées dans l'étude et appliquées (texte français, pour l'écran ; le rapport le refait par langue) */
  confirmed?: Array<{ id: ConfirmId; text: string; by?: string; at?: string; revision?: string; revisionLabel?: string; value?: number; what?: string }>;
  /** version du moteur qui a produit ce résultat (`audit.ts` THERMAL_ENGINE_VERSION) */
  engine?: string;
  /** lignes « à vérifier » dont dépend le bilan énergétique (H, U moyen) */
  energyToVerify?: string[];
  /** lignes « à vérifier » qui ne touchent que l'humidité (condensation, sd, joints, humidité des locaux) */
  moistureToVerify?: string[];
  /** lot 6 : données manquantes qui ne touchent que l'humidité intérieure */
  moistureMissing?: string[];
  /** hors périmètre : ce que l'étude n'applique pas (exigence d'une autre affaire…) — à part de « à vérifier » */
  outOfScope?: string[];
  /** ponts ponctuels calculés en 3D (option « points3d ») */
  points?: PointResult[];
  /** W/K des ponts ponctuels (déjà dans H) */
  Hpoints?: number;
  /** pieds et traversées saisis (χ en 3D) */
  elements?: ElementResult[];
  /** W/K des pieds et traversées (déjà dans H) */
  Helements?: number;
  U: { wall?: number; roof?: number; floor?: number; door?: number; doorFrom: string; glazing?: number };
  postes: Poste[];
  bridges: BridgeResult[];
  /** endroit par endroit (plan des capots) */
  locations: LocationResult[];
  /**
   * Surface de référence du U moyen : parois déperditives (b > 0 : dehors, box ou local non chauffé). Une paroi contre
   * un bâtiment chauffé (b = 0) ne perd rien et n'en fait pas partie (audit de Berne du 08.12.2026 : la façade K était
   * retirée du numérateur mais gardée au dénominateur, ce qui flattait le U moyen).
   */
  area: number;
  /** toutes les surfaces de l'enveloppe du modèle, contre bâtiment chauffé comprises (information) */
  areaAll?: number;
  /** surfaces contre un bâtiment chauffé (mitoyen), hors de la surface de référence */
  areaAdiabatic?: number;
  /** b de ces surfaces (0 sans description du voisin ; sinon selon sa température), plus petit / plus grand / moyen */
  bAdiabatic?: { min: number; max: number; mean: number };
  /** m² de façade sans élément dans le modèle (« ouvert »), comptés fermés par le mur de l'étude */
  openFacadeArea?: number;
  /** H_T / toutes les surfaces (information, convention flatteuse quand il y a des parois b = 0) */
  UmeanAll?: number;
  H?: number;
  Umean?: number;
  /** H sans les ponts thermiques (parois seules) */
  Hsurfaces?: number;
  /** η de l'objectif interne (U moyen / objectif) */
  eta?: number;
  /**
   * verdict principal : celui de l'exigence applicable quand un jeu d'exigences est réglé (`verdictBasis`
   * 'requirement', lot A du 16.12.2026 : le contrat de Berne demande U ≤ 0,20 paroi par paroi, pas un U moyen), sinon
   * celui de l'objectif interne sur le U moyen
   */
  verdict: Verdict;
  verdictBasis: 'requirement' | 'target';
  /** verdict de l'objectif interne (U moyen ≤ objectif), toujours calculé ; indicateur quand une exigence est réglée */
  targetVerdict: Verdict;
  quality: 'ok' | 'suggested' | 'incomplete';
  /** U de porte nécessaire pour atteindre l'objectif (le reste inchangé) ; négatif = même une porte parfaite ne suffit pas */
  doorNeeded?: number;
  doorRecommended?: number;
  missing: string[];
  toVerify: string[];
  warnings: string[];
  records: CalcRecord[];
  notVerified: string[];
  /** condensation dans les parois (Glaser) : murs, toiture, plancher */
  vapour?: VapourCheck[];
  /** moisissure / condensation de surface en partie courante (au droit des gîtes, solives, montants) */
  fields?: FieldCheck[];
  /** fiche des couches de chaque paroi (T14) : rôles, pare-vapeur conseillé, séchage, montage */
  sheets?: LayerSheet[];
  /** mètres de joints à fermer et produits (T14) */
  montage?: MontageRow[];
  /** humidité calculée des box (occupation, ventilation, chauffage) */
  moisture?: Array<{ id: string; rh: number; G: number; Q: number; alerts: string[]; missing?: string[]; notes?: string[] }>;
  /** contrôle des exigences saisies (T17) */
  requirements?: RequirementCheck;
}

export const BRIDGE_LABEL: Record<BridgeClass, string> = {
  'box-junction': 'Jonctions de box en façade (poteaux)',
  'corner-out': 'Angles sortants',
  'corner-in': 'Angles rentrants',
  'roof-edge': 'Rive haute',
  'floor-edge': 'Rive basse',
  'roof-junction': 'Jonctions de toiture entre box',
  'floor-junction': 'Jonctions de plancher entre box',
  'stack-edge': 'Jonctions entre niveaux',
  'door-install': 'Pose des portes',
};
export const ELEMENT_LABEL: Record<EnvelopeElement, string> = { wall: 'Murs', roof: 'Toiture', floor: 'Plancher', door: 'Portes', glazing: 'Vitrages' };

/** Cache des calculs 2D d'une session (clé = détail sérialisé) : les solutions recalculent les mêmes détails. */
export type DetailCache = Map<string, DetailResult>;

function runDetail(spec: DetailSpec, lookup: MaterialLookup, cache?: DetailCache, skipCondensation = false): DetailResult {
  const key = JSON.stringify([spec.regions.map((r) => [r.rect, r.poly, r.material, r.lambda]), spec.seeds, spec.flanks, spec.kind, spec.section, spec.periodWidth, skipCondensation, materialsSig(lookup, spec.regions)]);
  const hit = cache?.get(key);
  if (hit) return hit;
  const r = computeDetail(spec, lookup, { skipCondensation });
  cache?.set(key, r);
  return r;
}

/** Bibliothèque de l'étude : la bibliothèque + les parois composées pour l'étude. */
export function studyLibrary(settings: ThermalStudySettings, lib: ThermalLibrary): ThermalLibrary {
  if (!settings.customWalls?.length) return lib;
  const constructions = new Map(lib.constructions);
  for (const c of settings.customWalls) if (!constructions.has(c.key)) constructions.set(c.key, c);
  return { ...lib, constructions };
}

/** Coupes des murs courants déjà calculées (U équivalent des parois à montants), hors Worker aussi. */
const WALL_CACHE: DetailCache = new Map();

/**
 * Construction Viewbox de l'étude : la paroi type des murs dessinée dans les détails (panneau, ou couches + montants
 * + membranes + bardage), le doublage, et le U équivalent du mur courant (coupe en plan d'une période, en 2D) pour
 * les flancs des coupes en plan.
 */
export function studyBuild(settings: ThermalStudySettings, lib0: ThermalLibrary, cache?: DetailCache): { build: ViewboxBuild; wall: { spec: DetailSpec; d: DetailResult } } {
  const lib = studyLibrary(settings, lib0);
  let build = withStack(withLining(withPose(buildWithWall(settings.build, lib.constructions.get(settings.wall), lib), settings.wallPose), settings.lining), settings);
  const spec = wallPeriod(build);
  if (WALL_CACHE.size > 40) WALL_CACHE.clear();
  const d = runDetail(spec, materialLookup(lib), cache ?? WALL_CACHE, true);
  const dw = build.wall.draw;
  if (dw?.framing && d.Ueq !== undefined && d.quality !== 'incomplete') build = { ...build, wall: { ...build.wall, draw: { ...dw, Ueq: d.Ueq } } };
  return { build, wall: { spec, d } };
}

/** Détail 2D d'un type de jonction avec un capot, pour la construction de l'étude (cache partagé). */
/**
 * Détail d'un type de jonction pour l'étude : la coupe Viewbox (avec la paroi, le capot) + les formes dessinées par
 * l'utilisateur pour ce type (`settings.shapes`), posées par-dessus (la dernière forme l'emporte).
 */
export function junctionSpec(cls: JunctionClass, build: ViewboxBuild, cap: Cap | null | undefined, settings: Pick<ThermalStudySettings, 'shapes'>): DetailSpec {
  const spec = JUNCTION_PRESET[cls](build, cap ?? undefined);
  const extra = (settings.shapes?.[cls] ?? []).filter((r) => r.rect || r.poly);
  if (!extra.length) return spec;
  const sig = JSON.stringify(extra.map((r) => [r.rect, r.poly, r.material, r.lambda]));
  let h = 2166136261;
  for (let i = 0; i < sig.length; i++) h = Math.imul(h ^ sig.charCodeAt(i), 16777619) >>> 0;
  return {
    ...spec,
    key: `${spec.key}+FORMES-${h.toString(36)}`,
    name: `${spec.name} + ${extra.length} forme${extra.length > 1 ? 's' : ''} dessinée${extra.length > 1 ? 's' : ''}`,
    regions: [...spec.regions, ...extra.map((r, i) => ({ ...r, id: `forme-${i + 1}`, from: 'drawn' as const }))],
  };
}

export function bridgeDetail(settings: ThermalStudySettings, lib: ThermalLibrary, cls: JunctionClass, cap: Cap | null, cache?: DetailCache, fast = false): { spec: DetailSpec; d: DetailResult } {
  const spec = junctionSpec(cls, studyBuild(settings, lib, cache).build, cap, settings);
  return { spec, d: runDetail(spec, materialLookup(studyLibrary(settings, lib)), cache, fast) };
}

/** Périodes 2D de la toiture, du plancher et du mur courant (U équivalent) pour l'étude (rapport, figures). */
export function periodDetails(
  settings: ThermalStudySettings,
  lib: ThermalLibrary,
  cache?: DetailCache,
): { roof: { spec: DetailSpec; d: DetailResult }; floor: { spec: DetailSpec; d: DetailResult }; wall: { spec: DetailSpec; d: DetailResult } } {
  const sb = studyBuild(settings, lib, cache);
  const lookup = materialLookup(studyLibrary(settings, lib));
  const roof = roofPeriod(sb.build);
  const floor = floorPeriod(sb.build);
  return { roof: { spec: roof, d: runDetail(roof, lookup, cache, true) }, floor: { spec: floor, d: runDetail(floor, lookup, cache, true) }, wall: sb.wall };
}

/** Pose de la paroi dessinée (défaut : à fleur de la box). Sans effet sur un panneau sandwich (déjà au nu des poteaux). */
/** Vide entre deux box superposées : parement non isolé (ouvert, défaut) ou isolé par l'extérieur sur toute la hauteur. */
export type StackGapMode = 'open' | 'insulated';
export const stackMode = (s: Pick<ThermalStudySettings, 'stackGap'>): StackGapMode => (s.stackGap === 'insulated' ? 'insulated' : 'open');
/** Option de l'enveloppe : jonctions entre niveaux calculées (vide isolé) ou toiture / plancher extérieurs (vide froid). */
export const envelopeStackGap = (s: Pick<ThermalStudySettings, 'stackGap'>): 'closed' | 'open' => (stackMode(s) === 'insulated' ? 'closed' : 'open');

/** Isolant extérieur de la jonction entre niveaux dans la construction (vide isolé par l'extérieur). */
export function withStack(b: ViewboxBuild, s: Pick<ThermalStudySettings, 'stackGap' | 'stackBand'>): ViewboxBuild {
  if (stackMode(s) !== 'insulated') return b;
  const t = Math.max(10, s.stackBand ?? STACK_BAND);
  return { ...b, stack: { gap: b.stack?.gap ?? STACK_GAP, band: stackBand(t) } };
}

export function withPose(b: ViewboxBuild, pose?: WallPose): ViewboxBuild {
  if (!b.wall.draw) return b;
  // couches cochées « par l'extérieur, tout autour » dans la paroi : elles décident de la pose
  const own = b.wall.draw.pose?.fromLayers ? b.wall.draw.pose : undefined;
  const q = own ?? pose;
  // « à fleur » (absent) : pare-pluie au nu des poteaux, lame d'air et bardage devant (`effectivePose`)
  const p: WallPose = q && q.out > 0 ? { out: Math.round(q.out * 10) / 10, overPosts: !!q.overPosts, overRims: !!q.overRims, ...(own ? { fromLayers: true } : {}) } : q?.cladding ? POSE_CLADDING : POSE_FLUSH;
  const key = p.out > 0 ? `${b.key}+pose${p.out}${p.overPosts ? 'P' : ''}${p.overRims ? 'R' : ''}` : p.cladding ? `${b.key}+bardage-a-fleur` : b.key;
  return { ...b, key, wall: { ...b.wall, draw: { ...b.wall.draw, pose: p } } };
}

/** Construction Viewbox avec un doublage intérieur des murs (dessiné sur toute la face intérieure, poteaux compris). */
export function withLining(b: ViewboxBuild, lining?: Lining): ViewboxBuild {
  if (!lining || !(lining.t > 0)) return b;
  if (b.wall.draw) return { ...b, key: `${b.key}+doublage${lining.t}`, wall: { ...b.wall, draw: drawWithLining(b.wall.draw, lining.t, lining.lambda) } };
  return { ...b, key: `${b.key}+doublage${lining.t}`, wall: { ...b.wall, lining: { t: lining.t, lambda: lining.lambda } } };
}

/** U des murs : paroi type de la bibliothèque ou de l'étude (+ doublage intérieur). */
export function wallConstruction(settings: ThermalStudySettings, lib0: ThermalLibrary): Construction | undefined {
  const c = studyLibrary(settings, lib0).constructions.get(settings.wall);
  if (!c) return undefined;
  if (!settings.lining?.t) return c;
  return {
    ...c,
    key: `${c.key}+doublage`,
    layers: [{ ref: { material: 'PIR-022' }, thickness: settings.lining.t, role: 'insulation' }, ...c.layers],
  };
}

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

/** Fingerprint des entrées (résultat « périmé » quand elles changent). */
export function studyKey(env: Envelope, s: ThermalStudySettings): string {
  const str = JSON.stringify([env.totals, env.lengths, s.build, s.wall, s.customWalls ?? [], s.points3d ?? false, s.pointElements ?? [], s.sides ?? {}, s.lining, s.wallPose ?? null, s.capsOutside ?? false, stackMode(s), s.stackBand ?? STACK_BAND, s.vapourSd ?? {}, s.caps, s.capsAt ?? {}, s.customCaps ?? [], s.shapes ?? {}, s.door, s.glazingU, s.zones, s.climate, s.target, s.overrides, ...(s.confirmed ? [s.confirmed] : []), ...(s.requirement ? [{ requirement: s.requirement }] : []), ...(s.heatedNeighbour ? [{ neighbour: s.heatedNeighbour }] : []), ...(s.project ? [{ project: s.project }] : []), ...(s.revision ? [{ revision: s.revision.id }] : []), ...(s.foreign?.length ? [{ foreign: s.foreign }] : [])]);
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
  return h.toString(36);
}

export interface StudyLocation {
  id: string;
  cls: JunctionClass;
  label: string;
  length: number;
  modules: string[];
  at: [number, number];
  segment?: [[number, number], [number, number]];
  cap: Cap | null;
  capFrom: 'location' | 'class';
}

const JUNCTION_CLASSES = new Set(Object.keys(JUNCTION_PRESET));

/**
 * Endroits de l'enveloppe qui ont un détail (poteaux, angles, côtés de rive, jonctions de toiture / plancher), avec le
 * capot de chacun. Une longueur saisie à la main pour un type répartit les endroits au prorata ; sans endroit dans le
 * modèle, une longueur saisie devient un endroit « saisi ».
 */
export function studyLocations(env: Envelope, s: ThermalStudySettings): StudyLocation[] {
  const out: StudyLocation[] = [];
  for (const cls of Object.keys(JUNCTION_PRESET) as JunctionClass[]) {
    const model = env.bridges.filter((b) => b.cls === cls);
    const modelL = sum(model.map((b) => b.length));
    const override = s.overrides.lengths?.[cls];
    const at = s.capsAt?.[cls] ?? {};
    const capOf = (id: string): [Cap | null, 'location' | 'class'] => (id in at ? [at[id] ?? null, 'location'] : [s.caps[cls] ?? null, 'class']);
    if (!model.length || !(modelL > 0)) {
      if (override && override > 0) {
        const [cap, capFrom] = capOf(`${cls}:saisie`);
        out.push({ id: `${cls}:saisie`, cls, label: `${BRIDGE_LABEL[cls]} (longueur saisie)`, length: override, modules: [], at: [0, 0], cap, capFrom });
      }
      continue;
    }
    const f = override !== undefined && override >= 0 ? override / modelL : 1;
    for (const b of model) {
      if (!JUNCTION_CLASSES.has(b.cls)) continue;
      const [cap, capFrom] = capOf(b.id);
      out.push({ id: b.id, cls, label: b.label, length: b.length * f, modules: b.modules, at: b.at, segment: b.segment, cap, capFrom });
    }
  }
  return out;
}

export interface RunOptions {
  cache?: DetailCache;
  /** calcul rapide (solutions) : sans le second calcul de condensation, sans les ponts ponctuels 3D */
  fast?: boolean;
  /** ponts ponctuels 3D (si l'étude les demande) ; false = jamais (solutions, capots automatiques) */
  points?: boolean;
}

/** Calculs 3D déjà faits (clé = les deux coupes sérialisées), hors Worker aussi. */
const POINT_CACHE = new Map<string, Point3DResult>();

const POINT_LABEL: Record<PointKind, string> = { 'corner-out': 'Angle sortant', 'corner-in': 'Angle rentrant', 'box-junction': 'Jonction de 2 box (poteaux)' };
const capId = (c: Cap | null | undefined) => (c ? `${c.side}:${c.t}:${c.material ?? 'PIR-022'}:${c.lambda}:${c.overlap}` : '');

function distSeg(p: [number, number], s: [[number, number], [number, number]]): number {
  const [a, b] = s;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/**
 * Ponts ponctuels : chaque angle (sortant, rentrant) et chaque jonction de poteaux en façade rencontre la rive haute
 * (toiture) en haut et la rive basse (plancher) en bas, quand elles existent à cet endroit. Un calcul 3D par
 * combinaison (type × haut / bas × capot du poteau × capot de la rive), mis en cache.
 */
export function studyPoints(locations: LocationResult[], build: ViewboxBuild, lookup: MaterialLookup, shapes: ThermalStudySettings['shapes'] = {}): PointResult[] {
  const rims = locations.filter((l) => (l.cls === 'roof-edge' || l.cls === 'floor-edge' || l.cls === 'stack-edge') && l.segment);
  const groups = new Map<string, PointResult>();
  for (const l of locations) {
    if (l.cls !== 'corner-out' && l.cls !== 'corner-in' && l.cls !== 'box-junction') continue;
    // jonction entre niveaux : l'angle / la jonction de la box du haut au-dessus de sa jonction avec la box du bas
    for (const zone of ['top', 'bottom', 'stack'] as const) {
      const rimCls = zone === 'top' ? 'roof-edge' : zone === 'bottom' ? 'floor-edge' : 'stack-edge';
      const rim = rims.find((r) => r.cls === rimCls && r.modules.some((m) => l.modules.includes(m)) && distSeg(l.at, r.segment as [[number, number], [number, number]]) < 200);
      if (!rim) continue;
      const key = `${l.cls}|${zone}|${capId(l.cap)}|${capId(rim.cap)}`;
      let g = groups.get(key);
      if (!g) {
        g = { kind: l.cls, zone, label: `${POINT_LABEL[l.cls]} × ${zone === 'top' ? 'rive haute' : zone === 'bottom' ? 'rive basse' : 'jonction entre niveaux'}`, count: 0, capPlan: l.cap, capRim: rim.cap, cells: 0, locations: [], quality: 'ok' };
        groups.set(key, g);
      }
      g.count++;
      g.locations.push(l.id);
    }
  }
  for (const g of groups.values()) {
    const spec = point3dSpec(build, g.kind, g.zone, { plan: g.capPlan ?? undefined, rim: g.capRim ?? undefined }, shapes);
    const ck = JSON.stringify([g.kind, g.zone, spec.plan.regions.map((r) => [r.rect, r.poly, r.material, r.lambda]), spec.vert.regions.map((r) => [r.rect, r.poly, r.material, r.lambda]), materialsSig(lookup, spec.plan.regions, spec.vert.regions)]);
    let r = POINT_CACHE.get(ck);
    if (!r) {
      r = computePoint3D(spec, lookup);
      if (POINT_CACHE.size > 60) POINT_CACHE.clear();
      POINT_CACHE.set(ck, r);
    }
    g.chi = r.quality === 'incomplete' ? undefined : r.chi;
    g.H = g.chi !== undefined ? g.chi * g.count : undefined;
    g.fRsiCalc = r.fRsiCalc;
    g.cells = r.cells;
    g.quality = r.quality;
    if (r.missing.length) g.missing = [...new Set(r.missing)];
    g.detail = { L3D: r.L3D, L2D: r.L2D, U: r.U, wallA: spec.dims.wallA, wallB: spec.dims.wallB, height: spec.dims.height };
  }
  return [...groups.values()].sort((a, b) => Math.abs(b.H ?? 0) - Math.abs(a.H ?? 0));
}

/** U d'une paroi type de murs (2D d'une période pour une paroi à montants dessinée, sinon 1D) avec sa construction. */
function wallU(c: Construction, sb: ReturnType<typeof studyBuild>, lib: ThermalLibrary): { U?: number; missing: string[]; toVerify: string[]; verifyKeys: string[]; record?: CalcRecord } {
  const dw = sb.build.wall.draw;
  const numerical =
    dw?.framing && c.framing && dw.Ueq !== undefined
      ? { U: dw.Ueq, record: { key: 'thermal.periodU', title: 'U équivalent du mur (calcul 2D d’une période des montants)', clause: 'EN ISO 10211:2017 (calcul numérique) ; EN ISO 6946:2017 § 6.7.1', formula: 'U = L2D / entraxe', withValues: `U = ${num(sb.wall.d.L2D, 4)} / ${num((dw.framing.spacing ?? 0) / 1000, 3)} = ${num(dw.Ueq, 3)} W/m²K`, result: dw.Ueq } }
      : undefined;
  const r = computeConstruction(c, lib, numerical ? { numerical } : {});
  return { U: r.Uc, missing: r.missing, toVerify: r.toVerify, verifyKeys: r.verifyKeys, record: r.records.find((x) => x.key === 'thermal.U') };
}

/** Calculs 3D des pieds / traversées, avec les matériaux lus pendant le calcul (λ, statut) pour savoir s'ils ont changé. */
const ELEMENT_CACHE = new Map<string, { r: ReturnType<typeof computeElement>; seen: Map<string, string> }>();
const lookupSnap = (m: ReturnType<MaterialLookup>) => JSON.stringify(m ? [m.lambda, m.family, m.status] : null);

/** Pieds et traversées saisis : χ de chacun (3D, même construction que l'étude), nombre, H. */
export function studyElements(list: PointElement[], build: ViewboxBuild, lookup: MaterialLookup, groundBoxes: number): ElementResult[] {
  return list.map((el) => {
    const ck = JSON.stringify([el.kind, el.element ?? 'wall', el.material, el.shape, el.d, el.w, el.h, el.t, el.out, el.in, el.offset, build.key, build.rev, build.wall, build.roof, build.floor, build.stack]);
    const hit = ELEMENT_CACHE.get(ck);
    // un matériau corrigé ou vérifié dans la bibliothèque depuis le calcul : recalculer
    let r = hit && [...hit.seen].every(([k, v]) => lookupSnap(lookup(k)) === v) ? hit.r : undefined;
    if (!r) {
      const seen = new Map<string, string>();
      const rec: MaterialLookup = (k) => {
        const m = lookup(k);
        seen.set(k, lookupSnap(m));
        return m;
      };
      r = computeElement(el, build, rec);
      if (ELEMENT_CACHE.size > 60) ELEMENT_CACHE.clear();
      if (!r.missing.length || r.cells) ELEMENT_CACHE.set(ck, { r, seen });
    }
    const count = elementCount(el, groundBoxes);
    return { id: el.id, name: el.name || (el.kind === 'foot' ? 'Pieds' : 'Traversée'), kind: el.kind, element: el.element, count, chi: r.chi, H: r.chi !== undefined ? r.chi * count : undefined, fRsiCalc: r.fRsiCalc, cells: r.cells, missing: r.missing, quality: r.quality, note: r.note };
  });
}

/** Calcule toute l'étude. */
/** Lot 3 : la formule de H_T écrit toujours les trois familles (surfacique, linéique, ponctuel), même à zéro. */
export const HT_FORMULA = 'H_T = Σ b·U·A + Σ b·ψ·l + Σ b·χ';

/** H par famille tiré des postes (les postes d'information, contre un bâtiment chauffé, en font partie avec leur H). */
export function htFamilies(postes: Poste[]): { surface: number; linear: number; point: number } {
  const f = { surface: 0, linear: 0, point: 0 };
  for (const p of postes) {
    if (p.H === undefined || !Number.isFinite(p.H)) continue;
    if (p.unit === 'pt') f.point += p.H;
    else if (p.kind === 'bridge') f.linear += p.H;
    else f.surface += p.H;
  }
  return f;
}

/** « H_T = 120,4 (surfacique) + 30,1 (linéique) + 2,0 (ponctuel) = 152,5 W/K » — les mots dans la langue voulue. */
export function htWithValues(postes: Poste[], H: number, fmt: (v: number) => string, words: [string, string, string] = ['surfacique', 'linéique', 'ponctuel']): string {
  const f = htFamilies(postes);
  return `H_T = ${fmt(f.surface)} (${words[0]}) + ${fmt(f.linear)} (${words[1]}) + ${fmt(f.point)} (${words[2]}) = ${fmt(H)} W/K`;
}

export function runThermalStudy(env: Envelope, settings: ThermalStudySettings, lib0: ThermalLibrary, opts: RunOptions = {}): StudyResult {
  const lib = studyLibrary(settings, lib0);
  const lookup = materialLookup(lib);
  const missing: string[] = [];
  const toVerify: string[] = [];
  // lot 1 : une ligne « à vérifier » qui ne touche que l'humidité (Glaser, sd, joints de l'alu, humidité des locaux) ne
  // plafonne pas le verdict énergétique ; une ligne qui ne touche que l'exigence ne plafonne pas l'objectif interne
  const moistureOnly = new Set<string>();
  // lot 6 : données manquantes de l'humidité seule (eau par douche…) — l'humidité est indéterminée, pas le bilan
  const moistureMissing: string[] = [];
  const requirementOnly = new Set<string>();
  const verifyMoisture = (t: string) => {
    toVerify.push(t);
    moistureOnly.add(t);
  };
  // hors périmètre : ce que l'étude ne traite pas ou n'applique pas (gardé à part, jamais compté comme « à vérifier »)
  const outOfScope: string[] = [];
  const warnings: string[] = [...env.warnings];
  const records: CalcRecord[] = [];
  // questions du Bilan : matériaux à confirmer (clé → où ils comptent, lignes « à vérifier »), autres questions
  const matQ = new Map<string, { where: Set<string>; answers: Set<string> }>();
  const askMaterials = (keys: string[] | undefined, where: string, answers: string[]) => {
    for (const k of keys ?? []) {
      const q = matQ.get(k) ?? { where: new Set<string>(), answers: new Set<string>() };
      q.where.add(where);
      answers.forEach((a) => q.answers.add(a));
      matQ.set(k, q);
    }
  };
  const questions: StudyQuestion[] = [];
  const ask = (id: string, text: string, action: QuestionAction, answers: string[] = [text], where?: string[]) => {
    if (!questions.some((q) => q.id === id)) questions.push({ id, text, action, answers, ...(where ? { where } : {}) });
  };
  const confirmed: Array<{ id: ConfirmId; text: string }> = [];
  const reviewed = new Set<ConfirmId>();
  const isConfirmed = (id: ConfirmId, value?: number) => {
    const c = settings.confirmed?.[id];
    if (!c || !(value === undefined || c.value === undefined || Math.abs(c.value - value) < 1e-9)) return false;
    // hypothèse liée à la géométrie confirmée sur une autre révision du modèle / du plan : à revoir
    if (confirmationNeedsReview(c, settings.revision, GEOMETRIC_CONFIRMATIONS.has(id))) {
      reviewed.add(id);
      return false;
    }
    return true;
  };
  const confirmedText = (id: ConfirmId, text: string) => {
    const c = settings.confirmed?.[id];
    confirmed.push({
      id,
      text: `${text} — confirmé${c?.by ? ` par ${c.by}` : ''}${c?.at ? ` le ${c.at.slice(0, 10).split('-').reverse().join('.')}` : ''}${c?.revisionLabel || c?.revision ? ` (révision ${c.revisionLabel ?? c.revision})` : ''}`,
      ...(c ? { by: c.by, at: c.at, ...(c.revision ? { revision: c.revision } : {}), ...(c.revisionLabel ? { revisionLabel: c.revisionLabel } : {}), ...(c.value !== undefined ? { value: c.value } : {}), ...(c.what ? { what: c.what } : {}) } : {}),
    });
  };
  const sb = studyBuild(settings, lib, opts.cache);
  const build = sb.build;
  // ─── types de murs : celui de l'étude, et ceux choisis côté par côté ───
  const wallKeys = [...new Set([settings.wall, ...Object.values(settings.sides ?? {}).map((x) => x.wall).filter((k): k is string => !!k)])];
  const builds = new Map<string, ReturnType<typeof studyBuild>>([[settings.wall, sb]]);
  const buildOf = (key: string) => {
    let b = builds.get(key);
    if (!b) {
      b = studyBuild({ ...settings, wall: key }, lib, opts.cache);
      builds.set(key, b);
    }
    return b;
  };
  const wallTypes = new Map<string, { name: string; U?: number }>();
  for (const key of wallKeys.slice(1)) {
    const c = lib.constructions.get(key);
    if (!c) {
      missing.push(`paroi type « ${key} » (choisie pour un côté) absente de la bibliothèque`);
      continue;
    }
    const w = wallU(c, buildOf(key), lib);
    wallTypes.set(key, { name: c.name, U: w.U });
    missing.push(...w.missing.map((m) => `Murs ${c.name} : ${m}`));
    toVerify.push(...w.toVerify);
    askMaterials(w.verifyKeys, `Murs — ${c.name}`, w.toVerify);
    if (w.record) records.push({ ...w.record, title: `Murs — ${c.name}` });
  }

  // ─── U des parois ───
  const wc = wallConstruction(settings, lib);
  let Uwall: number | undefined;
  if (!wc) missing.push(`paroi type des murs « ${settings.wall} » absente de la bibliothèque`);
  else {
    // paroi à montants dessinée : U équivalent de sa coupe en plan (2D), le même que les flancs des détails
    const dw = build.wall.draw;
    const wd = sb.wall.d;
    const numerical =
      dw?.framing && wc.framing && dw.Ueq !== undefined
        ? {
            U: dw.Ueq,
            record: {
              key: 'thermal.periodU',
              title: 'U équivalent du mur (calcul 2D d’une période des montants)',
              clause: 'EN ISO 10211:2017 (calcul numérique) ; EN ISO 6946:2017 § 6.7.1',
              formula: 'U = L2D / entraxe',
              withValues: `U = ${num(wd.L2D, 4)} / ${num((dw.framing.spacing ?? 0) / 1000, 3)} = ${num(dw.Ueq, 3)} W/m²K`,
              result: dw.Ueq,
            },
          }
        : undefined;
    const r = computeConstruction(wc, lib, numerical ? { numerical } : {});
    Uwall = r.Uc;
    missing.push(...r.missing.map((m) => `Murs : ${m}`));
    toVerify.push(...r.toVerify);
    askMaterials(r.verifyKeys, 'Murs', r.toVerify);
    const rec = r.records.find((x) => x.key === 'thermal.U');
    if (rec) records.push({ ...rec, title: `Murs — ${wc.name}` });
  }
  // facteur de température en partie courante aussi (sauf calcul rapide des solutions) : contrôlé plus bas
  const roofD = runDetail(roofPeriod(build), lookup, opts.cache, !!opts.fast);
  const floorD = runDetail(floorPeriod(build), lookup, opts.cache, !!opts.fast);
  const Uroof = roofD.Ueq;
  let Ufloor = floorD.Ueq;
  // dessous du plancher fermé par une plinthe (T14) : vide sous plancher, EN ISO 13370 « plancher sur vide sanitaire »
  const uf = settings.underfloor;
  if (uf && uf.mode !== 'open' && Ufloor !== undefined && env.totals.floor > 0) {
    const eps = uf.mode === 'closed' ? 0 : uf.eps;
    if (!uf.h || eps === undefined) {
      const t = 'dessous du plancher : hauteur sous plancher et ouvertures de la plinthe à saisir (étape 2) — calculé comme à l’air libre en attendant';
      toVerify.push(t);
      ask('underfloor-input', t, { kind: 'goto', step: 'parts' });
    }
    else {
      const sus = suspendedFloor({
        area: env.totals.floor,
        perimeter: env.lengths['floor-edge'] ?? 0,
        wallThickness: 0.1,
        Rf: Math.max(0, 1 / Ufloor - RS.si.down - RS.se),
        h: uf.h / 1000,
        // plinthe : tôle ou panneau mince sans isolant, U = 1 / (Rsi + Rse) si rien n'est saisi
        Uw: uf.skirtU ?? 1 / (RS.si.horizontal + RS.se),
        eps,
      });
      Ufloor = sus.U;
      records.push(...sus.records.map((r) => ({ ...r, title: `Plancher — ${r.title}` })));
      const t13370 = 'plancher sur vide fermé par une plinthe : EN ISO 13370 § 9.3 (formules saisies sans relecture du texte), vent 4 m/s, facteur d’abri 0,05 — les jonctions de la rive basse restent comptées à l’air libre (prudent)';
      if (isConfirmed('underfloor')) confirmedText('underfloor', 'plancher sur vide fermé par une plinthe : EN ISO 13370 § 9.3');
      else {
        toVerify.push(t13370);
        ask('underfloor', t13370, { kind: 'confirm', id: 'underfloor', label: 'Méthode EN ISO 13370 relue et acceptée' });
      }
      if (uf.wetGround && eps === 0) {
        const t = 'vide sous plancher fermé sans ouverture au-dessus d’un sol humide : risque de condensation sous le plancher — ventiler la plinthe et poser une bâche au sol';
        verifyMoisture(t);
        ask('underfloor-wet', t, { kind: 'goto', step: 'parts' });
      }
    }
  }
  for (const [d, name] of [
    [roofD, 'Toiture'],
    [floorD, 'Plancher'],
  ] as Array<[DetailResult, string]>) {
    missing.push(...d.missing.map((m) => `${name} : ${m}`));
    if (d.quality === 'suggested') {
      toVerify.push(`${name} (λ à vérifier)`);
      askMaterials(d.verifyKeys, name, [`${name} (λ à vérifier)`]);
    }
    const rec = d.records.find((x) => x.key === 'thermal.Ueq');
    if (rec) records.push({ ...rec, title: `${name} — ${rec.title}` });
  }

  // ─── condensation dans les parois (Glaser) : local le plus humide, conditions de calcul (+ mois par mois) ───
  const heatedRooms = [...new Set(env.surfaces.map((x) => x.moduleId))].filter((id) => settings.zones[id]?.heated !== false).map((id) => zoneConditions(settings.zones[id], settings.climate));
  const vapour = vapourChecks(vapourElements({ construction: wc }, build, lib, settings.vapourSd ?? {}), heatedRooms.length ? heatedRooms : [zoneConditions(undefined)], settings.climate);
  for (const v of vapour) {
    const nm = v.element === 'wall' ? 'les murs' : v.element === 'roof' ? 'la toiture' : 'le plancher';
    const whereV = v.element === 'wall' ? 'Murs' : v.element === 'roof' ? 'Toiture' : 'Plancher';
    if (v.result.missing.length) {
      const t = `condensation dans ${nm} : ${v.result.missing.join(', ')} à saisir (fiche du produit)`;
      verifyMoisture(t);
      // une question par couche sans sd (clé de matériau / produit) : le sd se saisit sur place
      for (const l of v.layers)
        if (l.sd === undefined && !l.tight && l.key) {
          const prev = questions.find((q) => q.id === `sd:${l.key}`);
          if (prev) {
            prev.answers.push(t);
            if (!prev.where?.includes(whereV)) prev.where?.push(whereV);
          } else ask(`sd:${l.key}`, `sd (résistance à la vapeur) de « ${l.name} »`, { kind: 'sd', key: l.key }, [t], [whereV]);
        }
    } else if (v.monthly && !v.monthly.none && !v.monthly.dries) {
      const t = `condensation dans ${nm} qui ne sèche pas en un an (${num(v.monthly.left, 0)} g/m² restent ${v.monthly.maxPlane})`;
      verifyMoisture(t);
      ask(`glaser-dry:${v.element}`, t, { kind: 'goto', step: 'parts' });
    } else if (!v.monthly && v.result.planes.length) {
      const t = `condensation possible dans ${nm} (${v.result.planes[0].name}) aux conditions de calcul, ${num(v.result.perDay, 1)} g/m² par jour : à vérifier mois par mois avec le climat du lieu`;
      verifyMoisture(t);
      ask(`glaser-month:${v.element}`, t, { kind: 'goto', step: 'envelope' });
    }
    // isolant compté étanche par ses parements aluminium : seulement si les joints sont fermés
    if (settings.roofJointsTaped === false)
      for (const l of v.layers)
        if (l.tight && l.key && lib.materials.get(l.key)?.family === 'insulation') {
          const t = `${nm} : « ${l.name} » compté étanche à la vapeur (parements aluminium) — joints entre plaques et le long des gîtes à fermer au ruban aluminium`;
          verifyMoisture(t);
          ask(`taped:${v.element}`, t, { kind: 'taped' });
        }
    if (v.result.planes.length) {
      const pl = v.result.planes[0];
      const pt = v.result.points[pl.index];
      records.push({
        key: `thermal.glaser.${v.element}`,
        title: `Condensation dans la paroi — ${v.name} (${pl.name})`,
        clause: 'EN ISO 13788:2012 § 7 (Glaser)',
        formula: 'g_c = δ0 · (Δp / Δsd entrant − Δp / Δsd sortant)',
        withValues: `θi ${num(v.room.theta, 0)} °C / ${num(v.room.rh * 100, 0)} %, θe ${num(v.thetaE, 0)} °C / ${num(v.phiE * 100, 0)} % ; à l’interface : θ ${num(pt.theta, 1)} °C, psat ${num(pt.psat, 0)} Pa ; g_c = ${num(v.result.perDay, 1)} g/m² par jour`,
        result: v.result.perDay,
      });
    }
  }

  // ─── fiche des couches (T14) : pare-vapeur conseillé, séchage, montage ; humidité calculée des box ───
  const monthsOk = settings.climate.months?.length === 12 && settings.climate.months.every((m) => Number.isFinite(m?.theta) && Number.isFinite(m?.rh));
  const sheets = opts.fast
    ? undefined
    : vapour.map((v) =>
        layerSheet(v, {
          lib,
          months: monthsOk ? settings.climate.months!.map((m) => ({ thetaI: v.room.theta, phiI: v.room.rh, thetaE: m.theta, phiE: m.rh })) : undefined,
          ventedCladding: !!wc?.layers.some((l) => (l.role === 'air' && l.air === 'ventilated') || l.role === 'cladding'),
          underfloor: settings.underfloor,
          roofJointsTaped: settings.roofJointsTaped !== false,
          viewbox: build.key === 'viewbox' || build.key.startsWith('viewbox'),
        }),
      );
  const montage = opts.fast ? undefined : montageRows(env, build, settings.montage ?? {}, lib);
  const moisture = Object.entries(settings.zones)
    .filter(([, z]) => z?.moisture && z.rh === undefined && z.heated !== false)
    .map(([id, z]) => {
      const c = zoneConditions(z, settings.climate);
      return { id, rh: c.rh, G: c.moisture?.G ?? 0, Q: c.moisture?.Q ?? 0, alerts: c.moisture?.alerts ?? [], missing: c.moisture?.missing ?? [], notes: c.moisture?.notes ?? [] };
    });
  for (const m of moisture) {
    // lot 6 : douches sans eau par douche = manquant ; conduit d'évacuation, moyenne des douches = à vérifier
    for (const x of m.missing) moistureMissing.push(`${m.id} : ${x}`);
    for (const x of m.notes) verifyMoisture(`${m.id} : ${x}`);
    let t = '';
    if (m.alerts.includes('gas-heater')) t = `${m.id} : chauffage à combustion sans évacuation — ${num(m.G, 0)} g d'eau par heure dans la box (humidité ${num(m.rh * 100, 0)} %) ; chauffer à l'électricité ou évacuer les fumées`;
    else if (m.alerts.includes('saturated') || m.alerts.includes('no-ventilation')) t = `${m.id} : humidité calculée ${num(m.rh * 100, 0)} % (saturation) — ventilation insuffisante pour l'occupation saisie`;
    if (t) {
      verifyMoisture(t);
      ask(`moisture:${m.id}`, t, { kind: 'goto', step: 'envelope' });
    }
  }

  // ─── quantités (modèle ou saisies) ───
  const area = (e: EnvelopeElement) => settings.overrides.areas?.[e] ?? env.totals[e];
  const length = (c: BridgeClass) => settings.overrides.lengths?.[c] ?? env.lengths[c] ?? 0;
  // côté mitoyen d'un bâtiment chauffé (contact ou lame d'air fermée) : hors de la surface de référence ; sa perte (b > 0
  // selon la température du voisin) va sur sa ligne du bilan, pas sur celle des murs / portes / vitrages (`own`)
  const party = (x: { sideId?: string }) => sidePartyWall(settings, x.sideId);
  const bWeighted = (e: EnvelopeElement, own = false) => {
    // parois vers une box non chauffée : b < 1 ; côté contre un bâtiment chauffé : b = 0 ou selon sa température ; contre un local non chauffé : b saisi
    if (settings.overrides.areas?.[e] !== undefined) return area(e);
    return sum(env.surfaces.filter((s) => s.element === e && !(own && party(s))).map((s) => s.area * (s.b ?? 1) * sideB(settings, s.sideId)));
  };
  // murs d'un autre type choisi côté par côté : leur aire (pondérée par b) sort du type de l'étude
  const wallAreaOf = (key: string, own = false) => (settings.overrides.areas?.wall !== undefined ? (key === settings.wall ? area('wall') : 0) : sum(env.surfaces.filter((x) => x.element === 'wall' && sideWall(settings, x.sideId) === key && !(own && party(x))).map((x) => x.area * (x.b ?? 1) * sideB(settings, x.sideId))));
  // surface déperditive (b > 0, hors mitoyen) des murs d'un type
  const wallLossyOf = (key: string) =>
    settings.overrides.areas?.wall !== undefined ? (key === settings.wall ? area('wall') : 0) : sum(env.surfaces.filter((x) => x.element === 'wall' && sideWall(settings, x.sideId) === key && (x.b ?? 1) * sideB(settings, x.sideId) > 0 && !party(x)).map((x) => x.area));
  const Hwalls = (Uwall ?? NaN) * wallAreaOf(settings.wall) + sum([...wallTypes].map(([k, t]) => (t.U ?? NaN) * wallAreaOf(k)));
  const ELEMS: EnvelopeElement[] = ['wall', 'roof', 'floor', 'door', 'glazing'];
  const AtotAll = ELEMS.reduce((s, e) => s + area(e), 0);
  // surface de référence du U moyen : les parois déperditives seulement (b > 0) ; une aire saisie à la main reste telle quelle
  const areaLossy = (e: EnvelopeElement) => {
    if (settings.overrides.areas?.[e] !== undefined) return area(e);
    const list = env.surfaces.filter((x) => x.element === e);
    if (!list.length) return area(e);
    return sum(list.filter((x) => (x.b ?? 1) * sideB(settings, x.sideId) > 0 && !party(x)).map((x) => x.area));
  };
  const Atot = ELEMS.reduce((s, e) => s + areaLossy(e), 0);
  const Aadiabatic = Math.max(0, AtotAll - Atot);
  // surfaces mitoyennes et leur b (0, ou (θi − θvoisin) / (θi − θe) quand le voisin est décrit)
  const partyS = env.surfaces.filter((x) => party(x) && settings.overrides.areas?.[x.element] === undefined);
  const partyBs = partyS.map((x) => (x.b ?? 1) * sideB(settings, x.sideId));
  const partyA = sum(partyS.map((x) => x.area));
  const bAdiabatic = partyA > 0 ? { min: Math.min(...partyBs), max: Math.max(...partyBs), mean: sum(partyS.map((x, k) => x.area * partyBs[k])) / partyA } : { min: 0, max: 0, mean: 0 };
  const bTxt = (b: { min: number; max: number; mean: number }) => (b.max - b.min < 0.005 ? num(b.mean, 2) : `${num(b.min, 2)} à ${num(b.max, 2)}`);
  const nb = settings.heatedNeighbour;
  // audit Bern 08.12.2026 : une façade contre un bâtiment chauffé (b = 0) sort de la surface de référence et ne perd
  // rien — hypothèse forte, à confirmer ; des parties de façade sans rien dans le modèle (« ouvert ») sont comptées
  // fermées par le mur de l'étude, ce qui doit se dire
  const r2 = (v: number) => Math.round(v * 100) / 100;
  if (Aadiabatic > 0.005) {
    const v = r2(Aadiabatic);
    // A. Pinchart 08.12.2026 : le voisin réel (lame d'air, hall chauffé « à une température légère ») se décrit et recalcule b
    if (isConfirmed('adiabatic', v)) confirmedText('adiabatic', nb ? `façade contre ${neighbourText(nb)} (mitoyen, b = ${bTxt(bAdiabatic)}, hors surface de référence) : ${num(v, 1)} m²` : `façade contre un bâtiment chauffé (b = 0) : ${num(v, 1)} m²`);
    else {
      const t = nb
        ? `${num(v, 1)} m² de façade contre ${neighbourText(nb)} : b = ${bTxt(bAdiabatic)}, perte comptée, hors de la surface de référence (mitoyen) — à confirmer sur place : ${nb.gap === 'closed' ? 'lame d’air fermée en tête, en pied et aux extrémités, ' : nb.gap === 'contact' ? 'contact réel, ' : ''}température tenue dans le bâtiment voisin pendant toute la saison de chauffe`
        : `${num(v, 1)} m² de façade contre un bâtiment chauffé (b = 0) : aucune perte comptée et hors de la surface de référence — à confirmer : contact réel, pas de vide ventilé ni de local non chauffé entre les deux, bâtiment chauffé en permanence ; sinon décrire la situation réelle (lame d’air, température du bâtiment voisin)`;
      toVerify.push(t);
      ask('adiabatic', t, { kind: 'confirm', id: 'adiabatic', value: v, unit: 'm²', label: nb ? 'Situation confirmée' : 'Contre un bâtiment chauffé : confirmé', fixed: true });
    }
  }
  const openFacade =
    settings.overrides.areas?.wall !== undefined
      ? 0
      : r2(sum(env.facades.flatMap((f) => (sideB(settings, f.id) > 0 ? f.parts.filter((p) => p.kind === 'ouvert').map((p) => ((p.end - p.start) * (p.z1 > p.z0 ? p.z1 - p.z0 : f.height)) / 1e6) : []))));
  if (openFacade > 0.05) {
    if (isConfirmed('open-facade', openFacade)) confirmedText('open-facade', `façades sans élément dans le modèle fermées par le mur de l’étude : ${num(openFacade, 1)} m²`);
    else {
      const t = `${num(openFacade, 1)} m² de façade sans rien dans le modèle (ni mur, ni vitrage, ni porte) comptés fermés par le mur de l’étude — à confirmer, sinon dessiner les éléments dans SketchUp ou saisir les surfaces (étape 1)`;
      toVerify.push(t);
      ask('open-facade', t, { kind: 'confirm', id: 'open-facade', value: openFacade, unit: 'm²', label: 'Fermé par le mur de l’étude : confirmé', fixed: true });
    }
  }

  // ─── ponts thermiques : endroit par endroit ───
  const heatedIds = [...new Set(env.surfaces.map((x) => x.moduleId))].filter((id) => settings.zones[id]?.heated !== false);
  const climate = settings.climate;
  const zoneCheck = (id: string) => {
    const z = zoneConditions(settings.zones[id], settings.climate);
    return { id, ...z, ...fRsiMin(z.theta, z.rh, climate.thetaE, climate.thetaEMould ?? climate.thetaE) };
  };
  const zoneChecks = new Map((heatedIds.length ? heatedIds : ['']).map((id) => [id, zoneCheck(id)]));
  const worstOf = (ids: string[]) => {
    const list = ids.map((id) => zoneChecks.get(id)).filter((z): z is NonNullable<typeof z> => !!z);
    const all = list.length ? list : [...zoneChecks.values()];
    return all.reduce((a, b) => (Math.max(b.fMould, b.fDew) > Math.max(a.fMould, a.fDew) ? b : a), all[0]);
  };
  const locations = studyLocations(env, settings);
  const locResults: LocationResult[] = [];
  const bridges: BridgeResult[] = [];
  for (const cls of Object.keys(JUNCTION_PRESET) as JunctionClass[]) {
    const locs = locations.filter((l) => l.cls === cls);
    if (!locs.length) continue;
    const out: LocationResult[] = [];
    const missingCls = new Set<string>();
    for (const l of locs) {
      // côté(s) de l'endroit : le mur de ce côté, et rien n'est perdu si tous ses côtés sont contre un bâtiment chauffé
      const lsides = settings.sides ? locationSides(env, l) : [];
      const wkey = lsides.map((id) => settings.sides?.[id]?.wall).find((k): k is string => !!k && lib.constructions.has(k)) ?? settings.wall;
      const lb = lsides.length ? Math.max(...lsides.map((id) => sideB(settings, id))) : 1;
      const spec = junctionSpec(cls, wkey === settings.wall ? build : buildOf(wkey).build, l.cap, settings);
      const d = runDetail(spec, lookup, opts.cache, !!opts.fast);
      d.missing.forEach((m) => missingCls.add(m));
      const z = worstOf(l.modules);
      const mould: MouldCheck | undefined = d.fRsi !== undefined ? { fMin: z.fMould, fDew: z.fDew, ok: d.fRsi >= z.fMould && d.fRsi >= z.fDew, dew: d.fRsi < z.fDew, zone: `${z.label}${z.id ? ` (${z.id})` : ''}` } : undefined;
      out.push({
        ...l,
        detailKey: spec.key,
        psi: d.psiE,
        H: d.psiE !== undefined ? d.psiE * l.length * lb : undefined,
        ...(lb < 1 ? { b: lb } : {}),
        ...(wkey !== settings.wall ? { wall: wkey } : {}),
        fRsi: d.fRsi,
        thetaSi: d.fRsi !== undefined ? climate.thetaE + d.fRsi * (z.theta - climate.thetaE) : undefined,
        mould,
        quality: d.quality,
      });
    }
    locResults.push(...out);
    const L = sum(out.map((l) => l.length));
    const H = sum(out.map((l) => l.H ?? NaN));
    const PL = sum(out.map((l) => (l.psi ?? NaN) * l.length));
    const LB = sum(out.map((l) => l.length * (l.b ?? 1)));
    const margin = (l: LocationResult) => (l.fRsi ?? 9) - Math.max(l.mould?.fMin ?? 0, l.mould?.fDew ?? 0);
    const coldest = out.reduce((a, b) => (margin(b) < margin(a) ? b : a), out[0]);
    const variants = new Map<string, BridgeResult['variants'][number]>();
    for (const l of out) {
      const v = variants.get(l.detailKey) ?? { cap: l.cap, count: 0, length: 0, psi: l.psi, detailKey: l.detailKey };
      v.count++;
      v.length += l.length;
      variants.set(l.detailKey, v);
    }
    const defCap = settings.caps[cls] ?? null;
    bridges.push({
      cls,
      label: BRIDGE_LABEL[cls],
      length: L,
      cap: defCap,
      detailKey: junctionSpec(cls, build, defCap, settings).key,
      psi: L > 0 && Number.isFinite(PL) ? PL / L : undefined,
      ...(Number.isFinite(H) ? { H } : {}),
      ...(LB < L - 0.005 ? { lengthB: LB } : {}),
      fRsi: coldest.fRsi,
      thetaSi: coldest.thetaSi,
      mould: coldest.mould,
      quality: out.some((l) => l.quality === 'incomplete') ? 'incomplete' : out.some((l) => l.quality === 'suggested') ? 'suggested' : 'ok',
      missing: [...missingCls],
      count: out.length,
      capped: out.filter((l) => l.cap).length,
      risk: out.filter((l) => l.mould && !l.mould.ok).length,
      variants: [...variants.values()].sort((a, b) => b.length - a.length),
    });
    missing.push(...[...missingCls].map((m) => `${BRIDGE_LABEL[cls]} : ${m}`));
  }
  const stack = length('stack-edge');

  // ─── parties courantes : surface au droit des gîtes / solives / montants (local le plus exigeant) ───
  const fields: FieldCheck[] = [];
  if (!opts.fast) {
    const z = worstOf([]);
    const field = (element: FieldCheck['element'], name: string, d: DetailResult) => {
      if (d.fRsi === undefined) return;
      fields.push({
        element,
        name,
        fRsi: d.fRsi,
        thetaSi: climate.thetaE + d.fRsi * (z.theta - climate.thetaE),
        mould: { fMin: z.fMould, fDew: z.fDew, ok: d.fRsi >= z.fMould && d.fRsi >= z.fDew, dew: d.fRsi < z.fDew, zone: `${z.label}${z.id ? ` (${z.id})` : ''}` },
      });
    };
    field('roof', `gîtes ${joistName(build.roof.joist, 'c')}`, roofD);
    field('floor', `solives ${joistName(build.floor.joist, 'tube')}`, floorD);
    const fr = build.wall.draw?.framing;
    if (fr) field('wall', `montants ${fr.name}`, runDetail(wallPeriod(build), lookup, opts.cache, false));
  }

  // ─── portes ───
  const Adoor = area('door');
  const Lpose = length('door-install');
  const H0 = Hwalls + (Uroof ?? NaN) * bWeighted('roof') + (Ufloor ?? NaN) * bWeighted('floor');
  // simple vitrage 10 mm (EN ISO 6946) tant que l'Uw du produit n'est pas saisi
  const glazingU = settings.glazingU ?? 1 / (0.13 + 0.01 / 1.0 + 0.04);
  const Hglazing = area('glazing') > 0 ? glazingU * bWeighted('glazing') : 0;
  if (area('glazing') > 0) {
    if (settings.glazingU && isConfirmed('glazing', settings.glazingU)) confirmedText('glazing', `vitrages : Uw ${num(glazingU, 2)} W/m²K (fiche)`);
    else {
      const t = settings.glazingU ? `vitrages : Uw ${num(glazingU, 2)} saisi, à confirmer par la fiche` : 'vitrages : U d’un simple vitrage 10 mm calculé, à remplacer par l’Uw du produit';
      toVerify.push(t);
      ask('glazing', t, { kind: 'confirm', id: 'glazing', value: settings.glazingU, unit: 'W/m²K', label: 'Uw du vitrage (fiche du produit)' });
    }
  }
  const Hbridges = sum(bridges.map((b) => b.H ?? NaN));
  const HdoorPose = settings.door.psi * Lpose;
  const target = settings.target.value;
  // ─── ponts ponctuels (option 3D) ───
  const points = settings.points3d && !opts.fast && opts.points !== false ? studyPoints(locResults, build, lookup, settings.shapes) : undefined;
  const Hpoints = points ? sum(points.map((p) => p.H ?? 0)) : 0;
  for (const p of points ?? []) if (p.chi === undefined) missing.push(`ponts ponctuels 3D — ${p.label} : ${p.missing?.join(', ') || 'calcul 3D impossible'} (décocher « Ponts ponctuels 3D » à l’étape 2 pour continuer sans eux)`);
  // ─── pieds et traversées saisis (χ en 3D, pas en calcul rapide) ───
  const elements = settings.pointElements?.length && !opts.fast ? studyElements(settings.pointElements, build, lookup, env.counts.ground ?? env.counts.modules) : undefined;
  const Helements = elements ? sum(elements.map((e) => e.H ?? 0)) : 0;
  for (const e of elements ?? []) {
    const t = e.missing.length ? `${e.name} : ${e.missing.join(', ')} à saisir — pas compté` : e.quality === 'suggested' ? `${e.name} : λ du matériau à vérifier` : '';
    if (!t) continue;
    toVerify.push(t);
    const el = settings.pointElements?.find((x) => x.id === e.id);
    if (e.quality === 'suggested' && !e.missing.length && el?.material) askMaterials([el.material], e.name, [t]);
    else ask(`element:${e.id}`, t, { kind: 'goto', step: 'parts' });
  }
  const Hrest = H0 + Hglazing + Hbridges + HdoorPose + Hpoints + Helements;
  const AdoorB = bWeighted('door');
  const doorNeeded = Adoor > 0 && AdoorB > 0 ? (target * Atot - Hrest) / AdoorB : undefined;
  const doorRecommended = doorNeeded === undefined || !Number.isFinite(doorNeeded) ? undefined : (DOOR_CLASSES.find((u) => u <= doorNeeded + 1e-9) ?? DOOR_CLASSES[DOOR_CLASSES.length - 1]);
  let Udoor: number | undefined;
  let doorFrom: string;
  if (settings.door.mode === 'custom' && settings.door.U) {
    Udoor = settings.door.U;
    doorFrom = 'porte réelle (saisie)';
  } else if (settings.door.mode === 'class' && settings.door.U) {
    Udoor = settings.door.U;
    doorFrom = `classe choisie (U ≤ ${num(Udoor, 1)}, à demander au fournisseur)`;
    if (isConfirmed('door-class', Udoor)) confirmedText('door-class', `portes : U ≤ ${num(Udoor, 1)} W/m²K (fournisseur)`);
    else {
      const t = 'portes : classe de performance à confirmer par la fiche du fournisseur';
      toVerify.push(t);
      ask('door-class', t, { kind: 'confirm', id: 'door-class', value: Udoor, unit: 'W/m²K', label: 'U de la porte (fiche du fournisseur)' });
    }
  } else {
    Udoor = doorRecommended ?? DOOR_CLASSES[0];
    doorFrom =
      doorRecommended === undefined
        ? 'classe par défaut (le reste n’est pas encore calculable)'
        : (doorNeeded as number) < DOOR_CLASSES[DOOR_CLASSES.length - 1]
          ? 'meilleure classe proposée (ne suffit pas seule)'
          : 'classe conseillée pour atteindre l’objectif';
    if (Adoor > 0) {
      const t = `portes : U ≤ ${num(Udoor, 1)} conseillé — à demander au fournisseur`;
      toVerify.push(t);
      ask('door', t, { kind: 'door', recommended: Udoor });
    }
  }
  if (Lpose > 0) {
    if (isConfirmed('door-pose', settings.door.psi)) confirmedText('door-pose', `pose des portes : ψ ${num(settings.door.psi, 2)} W/mK`);
    else {
      const t = `pose des portes : ψ ${num(settings.door.psi, 2)} W/mK supposé (pré-calcul de Berne), à calculer avec le dormant réel`;
      toVerify.push(t);
      ask('door-pose', t, { kind: 'confirm', id: 'door-pose', value: settings.door.psi, unit: 'W/mK', label: 'ψ de pose des portes' });
    }
  }
  const Hdoor = bWeighted('door') * Udoor;

  // ─── bilan ───
  const H = Hrest + Hdoor;
  const Umean = Atot > 0 ? H / Atot : undefined;
  const postes: Poste[] = [];
  // quantité de chaque poste = sa surface déperditive (celle du U moyen) ; H = U · Σ b·A
  const bNote = (A: number, Ab: number) => (Ab < A - 0.005 ? `dont une partie contre un local non chauffé : b·A = ${num(Ab, 2)} m²` : undefined);
  const pushS = (key: EnvelopeElement, U: number | undefined, status: Poste['status'], note?: string) => {
    const A = areaLossy(key);
    if (!(A > 0)) return;
    const Ab = bWeighted(key, true);
    postes.push({ key, label: ELEMENT_LABEL[key], kind: 'surface', qty: A, value: U, H: U !== undefined ? U * Ab : undefined, status, note: [note, bNote(A, Ab)].filter(Boolean).join(' ; ') || undefined });
  };
  pushS('floor', Ufloor, floorD.quality === 'ok' ? 'ok' : floorD.quality === 'suggested' ? 'suggested' : 'missing', 'avec les solives acier (calcul 2D)');
  pushS('roof', Uroof, roofD.quality === 'ok' ? 'ok' : roofD.quality === 'suggested' ? 'suggested' : 'missing', 'avec les gîtes acier (calcul 2D)');
  // murs : le type de l'étude, puis chaque type choisi côté par côté
  const pushWall = (key: string, U: number | undefined, name: string | undefined) => {
    const A = wallLossyOf(key);
    if (!(A > 0)) return;
    const Ab = wallAreaOf(key, true);
    postes.push({ key: key === settings.wall ? 'wall' : `wall:${key}`, label: key === settings.wall ? ELEMENT_LABEL.wall : `Murs — ${name ?? key}`, kind: 'surface', qty: A, value: U, H: U !== undefined ? U * Ab : undefined, status: U === undefined ? 'missing' : 'suggested', note: [name, bNote(A, Ab)].filter(Boolean).join(' ; ') || undefined });
  };
  pushWall(settings.wall, Uwall, wc?.name);
  for (const [k, t] of wallTypes) pushWall(k, t.U, t.name);
  // parois contre un bâtiment chauffé : hors de la surface de référence ; perte U · b · A (0 sans description du voisin)
  if (Aadiabatic > 0.005) {
    const Uparty = (x: (typeof partyS)[number]) => {
      const k = sideWall(settings, x.sideId);
      return x.element === 'wall' ? (k === settings.wall ? Uwall : wallTypes.get(k)?.U) : x.element === 'door' ? Udoor : x.element === 'glazing' ? glazingU : undefined;
    };
    const Hparty = sum(partyS.map((x, k) => (partyBs[k] > 0 ? (Uparty(x) ?? NaN) * x.area * partyBs[k] : 0)));
    const lossy = bAdiabatic.max > 0;
    postes.push({
      key: 'adiabatic',
      label: lossy ? `Contre ${nb?.label?.trim() || 'le bâtiment chauffé voisin'} (mitoyen, b = ${bTxt(bAdiabatic)}) — hors surface de référence` : 'Contre un bâtiment chauffé (b = 0) — hors surface de référence',
      kind: 'surface',
      qty: Aadiabatic,
      H: lossy ? (Number.isFinite(Hparty) ? Hparty : undefined) : 0,
      status: 'suggested',
      info: true,
      note: nb ? `${neighbourText(nb)} ; perte U · b · A comptée dans H_T, surface hors du U moyen` : 'aucune perte comptée ; à confirmer : contact réel, pas de vide ventilé entre les deux, bâtiment chauffé en permanence',
    });
  }
  pushS('door', Udoor, 'suggested', doorFrom);
  pushS('glazing', glazingU, 'suggested', settings.glazingU ? 'Uw saisi' : 'simple vitrage 10 mm (à remplacer)');
  for (const b of bridges) {
    const capNote = b.variants.length === 1 ? (b.variants[0].cap ? ` (${capLabel(b.variants[0].cap)})` : '') : ` (${b.capped} / ${b.count} capotés)`;
    postes.push({
      key: b.cls,
      label: `${b.label}${capNote}`,
      kind: 'bridge',
      qty: b.length,
      value: b.psi,
      H: b.H,
      status: b.psi === undefined ? 'missing' : b.quality === 'ok' ? 'ok' : 'suggested',
      ...(b.lengthB !== undefined ? { note: `longueur qui perd Σ b·l = ${num(b.lengthB, 1)} m (le reste contre un bâtiment chauffé ou un local non chauffé)` } : {}),
    });
  }
  if (Lpose > 0) postes.push({ key: 'door-install', label: BRIDGE_LABEL['door-install'], kind: 'bridge', qty: Lpose, value: settings.door.psi, H: HdoorPose, status: 'suggested', note: 'ψ supposé' });
  if (points?.length) {
    const n = sum(points.map((p) => p.count));
    postes.push({ key: 'points3d', label: 'Ponts ponctuels (angles et jonctions × rives, 3D)', kind: 'bridge', unit: 'pt', qty: n, value: n ? Hpoints / n : undefined, H: Hpoints, status: points.some((p) => p.quality === 'incomplete') ? 'missing' : points.some((p) => p.quality === 'suggested') ? 'suggested' : 'ok', note: `${n} points` });
    for (const p of points)
      if (p.chi !== undefined && p.detail) {
        const d = p.detail;
        records.push({
          key: `thermal.chi.${p.kind}.${p.zone}`,
          title: `χ — ${p.label}${p.capPlan || p.capRim ? ` (${[p.capPlan ? capLabel(p.capPlan) : '', p.capRim ? `rive : ${capLabel(p.capRim)}` : ''].filter(Boolean).join(' ; ')})` : ''}`,
          clause: 'EN ISO 10211:2017 § 10.4 (calcul numérique 3D)',
          formula: 'χ = L3D − Σ L2D·l + Σ U·A (aires comptées deux fois)',
          withValues: `χ = ${num(d.L3D, 3)} − ${num(d.L2D.plan, 3)} × ${num(d.height / 1000, 3)} − ${num(d.L2D.a, 3)} × ${num(d.wallA / 1000, 3)}${d.wallB ? ` − ${num(d.L2D.b, 3)} × ${num(d.wallB / 1000, 3)}` : ''} + … = ${num(p.chi, 3)} W/K ; × ${p.count} = ${num(p.H ?? 0, 2)} W/K`,
          result: p.chi,
        });
      }
  }
  if (elements?.length) {
    const n = sum(elements.map((e) => e.count));
    postes.push({ key: 'elements', label: 'Pieds et traversées (3D)', kind: 'bridge', unit: 'pt', qty: n, value: n ? Helements / n : undefined, H: Helements, status: elements.some((e) => e.chi === undefined) ? 'missing' : elements.some((e) => e.quality === 'suggested') ? 'suggested' : 'ok', note: `${n} élément${n > 1 ? 's' : ''}` });
    for (const e of elements)
      if (e.chi !== undefined)
        records.push({
          key: `thermal.chi.element.${e.id}`,
          title: `χ — ${e.name}`,
          clause: 'EN ISO 10211:2017 § 10.4 (calcul numérique 3D)',
          formula: 'χ = L3D (avec l’élément) − L3D (sans l’élément), même modèle',
          withValues: `χ = ${num(e.chi, 4)} W/K ; × ${e.count} = ${num(e.H ?? 0, 2)} W/K${e.note ? ` (${e.note})` : ''}`,
          result: e.chi,
        });
  }
  for (const p of postes) if (p.H !== undefined && Number.isFinite(H)) p.share = p.H / H;
  postes.sort((a, b) => (b.H ?? 0) - (a.H ?? 0));
  // lot 3 : termes surfaciques face par face (U, A, b, ce qu'il y a derrière) — le bilan détaillé et la formule en
  // sont tirés ; deux faces à b différents restent séparées
  const UofSurface = (e: EnvelopeElement, sideId?: string) =>
    e === 'wall' ? (sideWall(settings, sideId) === settings.wall ? Uwall : wallTypes.get(sideWall(settings, sideId))?.U) : e === 'roof' ? Uroof : e === 'floor' ? Ufloor : e === 'door' ? Udoor : glazingU;
  const surfaceTerms: SurfaceTerm[] = [];
  for (const e of ELEMS) {
    if (settings.overrides.areas?.[e] !== undefined) {
      if (area(e) > 0) surfaceTerms.push({ id: `${e}:saisi`, element: e, area: area(e), ...(UofSurface(e) !== undefined ? { U: UofSurface(e) } : {}), b: 1, party: false, ...(e === 'wall' ? { wall: settings.wall } : {}), entered: true });
      continue;
    }
    for (const x of env.surfaces.filter((y) => y.element === e)) {
      const U = UofSurface(e, x.sideId);
      surfaceTerms.push({ id: x.id, element: e, moduleId: x.moduleId, ...(x.sideId ? { sideId: x.sideId } : {}), area: x.area, ...(U !== undefined ? { U } : {}), b: (x.b ?? 1) * sideB(settings, x.sideId), party: party(x), ...(e === 'wall' ? { wall: sideWall(settings, x.sideId) } : {}), ...(x.b !== undefined && x.b !== 1 ? { unheatedBox: true } : {}) });
    }
  }

  // exigence d'une autre affaire (dossier d'un autre projet, étude importée) : gardée, jamais appliquée
  const reqApplies = requirementApplies(settings.requirement, settings.project);
  if (settings.requirement && !reqApplies) {
    const t = `exigence « ${settings.requirement.name || 'sans nom'} » de l’affaire ${projectText(settings.requirement.project)} : autre affaire, non appliquée (gardée pour mémoire)`;
    outOfScope.push(t);
    warnings.push(t);
  }
  if (settings.requirement && reqApplies && settings.requirement.status !== 'known') {
    const t = `exigence « ${settings.requirement.name || 'sans nom'} » : ${settings.requirement.status === 'missing' ? 'texte de référence à saisir' : 'lecture du texte à confirmer (cocher « vérifié sur le texte » à l’étape 4 une fois confirmée)'}`;
    toVerify.push(t);
    requirementOnly.add(t);
  }
  // valeurs reprises d'un document d'une autre affaire : jamais validées, à remplacer par une source du projet
  for (const f of settings.foreign ?? []) toVerify.push(`${f.note} — valeur reprise d’un document de l’affaire ${projectText(f.project)} (${f.path}) : à remplacer par une donnée de ce projet`);
  for (const id of reviewed) {
    const c = settings.confirmed?.[id];
    toVerify.push(`hypothèse « ${id} » confirmée sur la révision ${c?.revisionLabel ?? c?.revision ?? '?'} du modèle : la géométrie a pu changer — à revoir pour la révision ${settings.revision?.label ?? settings.revision?.id ?? ''}`.trim());
  }
  const Hsurfaces = H0 + Hglazing + Hdoor;
  const incomplete = missing.length > 0 || !Number.isFinite(H);
  // qualité des entrées du bilan énergétique : seulement les lignes dont H dépend (pas l'humidité, pas l'exigence)
  const energyVerify = toVerify.filter((t) => !moistureOnly.has(t) && !requirementOnly.has(t));
  const quality: StudyResult['quality'] = incomplete ? 'incomplete' : energyVerify.length ? 'suggested' : 'ok';
  const eta = Umean !== undefined && Number.isFinite(Umean) ? Umean / target : undefined;
  const verdict0 = thermalVerdict(eta, quality);
  // exigences saisies (T17) : U de chaque paroi, U moyen, pire ψ, pire fRsi des endroits
  const requirements = settings.requirement && reqApplies
    ? checkRequirements(settings.requirement, {
        U: { wall: Math.max(Uwall ?? NaN, ...[...wallTypes.values()].map((t) => t.U ?? -Infinity)), roof: Uroof, floor: Ufloor, window: area('glazing') > 0 ? glazingU : undefined, door: Adoor > 0 ? Udoor : undefined },
        Umean: Umean !== undefined && Number.isFinite(Umean) ? Umean : undefined,
        worstPsi: bridges.some((b) => b.psi !== undefined) ? Math.max(...bridges.map((b) => b.psi ?? -Infinity)) : undefined,
        worstFRsi: locResults.some((l) => l.fRsi !== undefined) ? Math.min(...locResults.map((l) => l.fRsi ?? Infinity)) : undefined,
      })
    : undefined;
  // exigence réglée : elle fait le verdict (données manquantes = incomplet, données à vérifier = limite au mieux) ;
  // le U moyen reste l'objectif interne, affiché comme indicateur
  const verdict: Verdict = requirements ? (quality === 'incomplete' ? 'incomplete' : quality === 'suggested' && requirements.verdict === 'ok' ? 'limit' : requirements.verdict) : verdict0;
  if (Number.isFinite(H)) {
    records.push({
      key: 'thermal.HT',
      title: 'Coefficient de transmission de l’enveloppe',
      clause: 'EN ISO 13789:2017 (dimensions extérieures)',
      formula: HT_FORMULA,
      withValues: htWithValues(postes, H, (v) => num(v, 1)),
      result: H,
    });
    records.push({
      key: 'thermal.Umean',
      title: 'U moyen de l’enveloppe (ponts thermiques compris)',
      clause: 'EN ISO 13789:2017',
      formula: 'U = H_T / A (A = parois déperditives, b > 0)',
      withValues: `U = ${num(H, 1)} / ${num(Atot, 1)} = ${num(Umean as number, 3)} W/m²K ≤ ${num(target, 2)} ?${Aadiabatic > 0.005 ? ` — ${num(Aadiabatic, 1)} m² contre un bâtiment chauffé (mitoyen, b = ${bTxt(bAdiabatic)}) hors de A ; rapporté à toutes les surfaces (${num(AtotAll, 1)} m²) : ${num(H / AtotAll, 3)} W/m²K, pour information` : ''}`,
      result: Umean,
      limit: target,
      eta,
    });
  }
  const notVerified = [
    ...(points ? [] : ['Ponts ponctuels des angles et jonctions de poteaux × rives / jonctions entre niveaux : non comptés — option « Ponts ponctuels 3D » à l’étape 2']),
    elements?.length
      ? 'Platines, fixations et traversées non saisies dans « Pieds et traversées »'
      : 'Pieds, platines et traversées techniques (gaines, tuyaux, fixations) : non comptés — à saisir dans « Pieds et traversées » (étape 2)',
    'Étanchéité à l’air, ventilation, apports solaires, régime dynamique, besoins de chauffage',
    'Jonctions des parois intérieures (cloisons) avec l’enveloppe',
  ];
  if (stack > 0) {
    const band = build.stack?.band;
    const gap = build.stack?.gap ?? STACK_GAP;
    if (isConfirmed('stack', gap)) confirmedText('stack', `jonctions entre niveaux : vide de ${num(gap, 0)} mm`);
    else {
      const t = band
        ? `jonctions entre niveaux : vide de ${num(gap, 0)} mm entre la toiture du bas et le plancher du haut, isolé par l’extérieur sur toute la hauteur (PIR ${num(band.t, 0)} mm) — hauteur du vide : hypothèse à confirmer`
        : `jonctions entre niveaux : vide de ${num(gap, 0)} mm entre la toiture du bas et le plancher du haut, fermé en façade par une bande — hypothèse à confirmer`;
      toVerify.push(t);
      ask('stack', t, { kind: 'confirm', id: 'stack', value: gap, unit: 'mm', label: 'Hauteur du vide entre niveaux (mesurée)' });
    }
  } else if (env.counts.levels > 1 && stackMode(settings) === 'open') {
    const t = 'box superposées : vide entre la toiture du bas et le plancher du haut derrière un parement non isolé, compté comme l’air extérieur (prudent) — ou l’isoler par l’extérieur (étape 1)';
    toVerify.push(t);
    ask('stack-open', t, { kind: 'goto', step: 'envelope' });
  }
  // matériaux à confirmer en premier, puis les autres questions ; toute ligne « à vérifier » sans question = note
  const matList: StudyQuestion[] = [...matQ].map(([key, q]) => {
    const m = lib.materials.get(key);
    const p = m ? undefined : lib.products.get(key);
    const name = m?.name.fr ?? (p ? `${p.brand ? `${p.brand} ` : ''}${p.name}` : key);
    const lambda = m?.lambda ?? p?.lambdaDesign ?? p?.lambdaD;
    const src = m?.source ?? p?.source;
    return {
      id: `mat:${key}`,
      text: `${name}${lambda !== undefined ? ` — λ ${num(lambda, 3)} W/mK` : ''}`,
      where: [...q.where],
      action: { kind: 'material', key, product: !m, ...(lambda !== undefined ? { lambda } : {}), ...(src ? { source: src.ref, ...(src.note ? { note: src.note } : {}) } : {}) },
      answers: [...q.answers],
    };
  });
  const linked = new Set([...matList, ...questions].flatMap((q) => q.answers));
  const notes: StudyQuestion[] = [...new Set(toVerify)].filter((t) => !linked.has(t)).map((t, i) => ({ id: `note:${i}`, text: t, action: { kind: 'note' }, answers: [t] }));
  const allQuestions = [...matList, ...questions, ...notes];
  return {
    inputKey: studyKey(env, settings),
    surfaceTerms,
    faces: viewboxFaces(surfaceTerms, env.facades, (sid) => (sid && settings.sides?.[sid]?.exposure === 'heated' ? 'contre un bâtiment chauffé : b selon sa température (0 sans description)' : sid && settings.sides?.[sid]?.exposure === 'unheated' ? 'côté contre un local non chauffé : b saisi' : undefined)),
    ...(allQuestions.length ? { questions: allQuestions } : {}),
    ...(confirmed.length ? { confirmed } : {}),
    vapour,
    ...(fields.length ? { fields } : {}),
    ...(sheets ? { sheets } : {}),
    ...(montage ? { montage } : {}),
    ...(moisture.length ? { moisture } : {}),
    ...(requirements ? { requirements } : {}),
    ...(points ? { points, Hpoints } : {}),
    ...(elements ? { elements, Helements } : {}),
    U: { wall: Uwall, roof: Uroof, floor: Ufloor, door: Udoor, doorFrom, glazing: area('glazing') > 0 ? glazingU : undefined },
    postes,
    bridges,
    locations: locResults,
    area: Atot,
    ...(openFacade > 0.05 ? { openFacadeArea: openFacade } : {}),
    ...(Aadiabatic > 0.005 ? { areaAll: AtotAll, areaAdiabatic: Aadiabatic, bAdiabatic, ...(Number.isFinite(H) && AtotAll > 0 ? { UmeanAll: H / AtotAll } : {}) } : {}),
    H: Number.isFinite(H) ? H : undefined,
    Umean: Umean !== undefined && Number.isFinite(Umean) ? Umean : undefined,
    Hsurfaces: Number.isFinite(Hsurfaces) ? Hsurfaces : undefined,
    eta,
    verdict,
    verdictBasis: requirements ? 'requirement' : 'target',
    targetVerdict: verdict0,
    quality,
    engine: THERMAL_ENGINE_VERSION,
    energyToVerify: [...new Set(energyVerify)],
    moistureToVerify: [...new Set(toVerify.filter((t) => moistureOnly.has(t)))],
    ...(moistureMissing.length ? { moistureMissing: [...new Set(moistureMissing)] } : {}),
    ...(outOfScope.length ? { outOfScope } : {}),
    doorNeeded,
    doorRecommended,
    missing: [...new Set(missing)],
    toVerify: [...new Set(toVerify)],
    warnings,
    records,
    notVerified,
  };
}

/** Vérifie que l'U de toiture / plancher et le mur des détails restent cohérents (information). */

