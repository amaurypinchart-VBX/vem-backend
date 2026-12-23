// Modèle de document des planches (§10.1) : un jeu de plans = un cartouche + des planches ; une planche = une pile
// d'éléments positionnés en mm papier. Les fenêtres de vue ne stockent pas de traits, seulement leur demande au moteur
// 2D (LineworkRequest) : les traits sont recalculés (et mis en cache) à l'ouverture.
import type { LineworkRequest } from '../linework/types';
import type { Vec3 } from '../core/views';

export type Paper = 'A1' | 'A3';

export interface RectMm {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PointMm {
  x: number;
  y: number;
}

export interface Person {
  name: string;
  email: string;
}

/** Champs du cartouche (§3.2), pré-remplis depuis le projet VEM, modifiables. */
export interface TitleBlockData {
  client: string;
  address: string;
  projectName: string;
  projectNumber: string;
  projectDate: string;
  issue: string;
  salesEngineer: Person;
  technicalManager: Person;
  projectManager: Person;
  drawnBy: string;
  createdDate: string;
  drawingVersion: string;
  deadline: string;
  /** description (bandeau de la couverture) */
  description: string;
}

/** Calques de l'éditeur : on peut en masquer ou en verrouiller. */
export type LayerKey = 'drawing' | 'annotations';

interface ItemBase {
  id: string;
  locked?: boolean;
}

/** Plaque de calage dessinée à l'échelle sur un plan (étude structure) : emprise et étiquette, coordonnées monde (mm). */
export interface CalagePlateSpec {
  id: string;
  /** « 2 × 55 × 55 × 40 mm » */
  label: string;
  /** « Rz,k 54 kN » */
  sub?: string;
  color: string;
  /** contour en plan (monde, mm, Y vers le haut) */
  corners: Vec3[];
  /** point d'attache de l'étiquette (centre du groupe d'appuis) */
  at: Vec3;
  /** pas d'étiquette sur le plan (madriers, plaques de roulage : décrits dans la colonne de texte) */
  noLabel?: boolean;
  /** opacité du fond (défaut 0,28) et contour en tirets (plaques de roulage) */
  fillOpacity?: number;
  dashed?: boolean;
  /** traits fins dans le contour (joints entre madriers), monde */
  joints?: Array<[Vec3, Vec3]>;
  /** étiquette centrée sur `at` (zones de dalle) au lieu d'au-dessus du contour */
  labelCenter?: boolean;
}

/** Niveau du sol relevé sous un pied (plan de calage) : repère ▽ avec sa valeur et la rehausse à apporter. */
export interface LevelMarkSpec {
  id: string;
  /** « −15 » (mm) */
  text: string;
  /** « ↑15 » */
  sub?: string;
  color: string;
  /** pied (monde, mm, Y vers le haut) */
  at: Vec3;
}

/** Unité montrée sur une vue de l'ensemble : ses Viewbox, encadrées, avec son nom. */
export interface UnitOverlaySpec {
  name: string;
  moduleIds: string[];
}

/** Repère de coupe verticale (A–A) sur une vue en plan : trait mixte, flèches dans le sens du regard, lettres. */
export interface SectionMarkSpec {
  label: string;
  /** extrémités du trait de coupe (monde, mm) */
  a: Vec3;
  b: Vec3;
  /** sens du regard (monde, unitaire) */
  look: Vec3;
}

/** Niveau d'une coupe horizontale sur une élévation : « ▽ +2 550 ». */
export interface CutLevelSpec {
  /** hauteur (monde, mm, Y) */
  y: number;
  text: string;
}

/** Vue spéciale posée sur une planche : la vue (réglages du modèle) et le bloc dessiné. */
export interface CustomViewportRef {
  viewId: string;
  /** bloc de la vue : 'assembled', 'm:VBX-01'… */
  block: string;
  /** orientation dite sous le titre (« Vue de dessous (miroir du plan) ») */
  subtitle?: string;
  /** l'échelle est écrite dans le titre (« … — 1:50 ») */
  scaleInTitle?: boolean;
}

export interface ViewportItem extends ItemBase {
  type: 'viewport';
  rect: RectMm;
  request: LineworkRequest;
  /** échelle : 50 = 1:50 */
  scale: number;
  /** point du dessin (mm modèle) placé au centre du cadre ; défaut = centre de l'encombrement de la vue */
  center?: [number, number];
  label?: string;
  showLabel: boolean;
  /** position du titre de vue (mm papier) ; défaut = au-dessus à gauche du cadre */
  labelPos?: PointMm;
  /** hauteur du titre de vue (mm papier) ; défaut = titre de planche Viewbox */
  labelSize?: number;
  renderStyle: 'trait';
  /**
   * contour de chaque Viewbox (plan d'implantation), numéros de Viewbox (plan d'assemblage), cadre + nom de chaque
   * unité (vue aérienne de l'ensemble)
   */
  overlays?: {
    moduleOutlines?: boolean;
    moduleNumbers?: boolean;
    statusColors?: Record<string, string>;
    units?: UnitOverlaySpec[];
    hideUnits?: boolean;
    calage?: CalagePlateSpec[];
    levels?: LevelMarkSpec[];
    /** repères des coupes verticales des vues spéciales du jeu (vues en plan) */
    sectionMarks?: SectionMarkSpec[];
    /** niveaux des coupes horizontales des vues spéciales du jeu (élévations) */
    cutLevels?: CutLevelSpec[];
    /** Viewbox dont on dessine le contour / le numéro même si elles ne sont pas dans la vue (plan de repérage des murs) */
    outlineModules?: string[];
  };
  /** vue spéciale (absent = vue standard) */
  custom?: CustomViewportRef;
  /** clé du calcul utilisé pour le rendu : si elle ne correspond plus, la vue est obsolète */
  lineworkKey?: string;
  /** peinture sur cette vue : repères (défaut dès qu'une face peinte est visible), couleurs (P3), rien */
  paint?: 'marks' | 'fill' | 'off';
  /** jeu généré sur téléphone : cotes automatiques à poser dès que la vue est calculée */
  pendingAutoDims?: boolean;
  /**
   * vue de détail d'un cadre textile (planches « Cadres textile ») : le cadre seul, de face ; cotes automatiques =
   * largeur et hauteur hors tout
   */
  frameView?: { nodeId: string; ref: string };
  /** « Coter automatiquement » ajoute les cotes des cadres textile visibles dans la vue (position + dimensions) */
  dimFrames?: boolean;
  /** détail toiture / plancher (vue spéciale) : cotes et repères des couches coupées */
  layerDims?: 'roof' | 'floor';
  /**
   * vue d'une pièce sur un plan de production (`production/sheets.ts`) : la pièce seule, dans ses axes ; cotes
   * automatiques = longueur, hauteur et positions des perçages vus de face (chaînes depuis le bout) + repères des
   * perçages ; `common` = même échelle que les autres vues `common` de la planche (élévation et dessus d'un profil)
   */
  partView?: {
    nodeId: string;
    mark: string;
    holes: PartViewHole[];
    common?: boolean;
    /**
     * vue de détail agrandie d'un bout de profil : région dessinée (deux coins opposés de la boîte, monde) et un point de
     * la face du bout (les cotes partent de ce bout)
     */
    window?: { a: Vec3; b: Vec3; end: Vec3 };
  };
  /**
   * vue d'ensemble d'un plan d'assemblage de production : chaque pièce (nœud) avec son repère ; « Coter
   * automatiquement » pose aussi une bulle par repère visible dans la vue (une seule fois par planche)
   */
  /**
   * `at` = points 3D de la pièce où la ligne d'attache peut partir (murs : les traits fusionnés ne disent plus la pièce) ;
   * `inside` = bulle posée dans le dessin juste au-dessus de la pièce (entretoise dans sa travée) quand elle y tient
   */
  assembly?: { parts: Array<{ nodeId: string; mark: string; at?: Vec3[]; inside?: boolean }> };
  /**
   * vue d'un plan de fabrication de murs (`walls/sheets.ts`) : « Coter automatiquement » pose les chaînes des points
   * `dimX` (en haut) et `dimY` (à droite) et les cotes hors tout (sauf plan de repérage) ; `marks` = repères W1, W2…
   * posés sur le plan de repérage ; `common` = même échelle que les autres vues `common` de la planche (ossature et coupe)
   */
  wallView?: WallViewSpec;
}

export interface WallViewSpec {
  /** type de mur (« W1 ») ; vide pour le plan de repérage */
  mark: string;
  kind: 'framing' | 'section' | 'boards' | 'plan';
  dimX?: Vec3[];
  dimY?: Vec3[];
  common?: boolean;
  /** repère de chaque mur (centre, en haut), et le côté où poser le texte (vers l'intérieur) */
  marks?: Array<{ at: Vec3; text: string; dir?: Vec3 }>;
}

/** Perçage d'une pièce (monde, mm) : centre, axe unitaire, repère de la nomenclature et désignation (« A », « M8×1.25 »). */
export interface PartViewHole {
  c: Vec3;
  axis: Vec3;
  ref: string;
  name: string;
}

export interface Image3dItem extends ItemBase {
  type: 'image3d';
  rect: RectMm;
  /** capture enregistrée (PNG) */
  url: string;
  width: number;
  height: number;
  label?: string;
  showLabel?: boolean;
  labelPos?: PointMm;
  labelSize?: number;
  /** image importée (capture d'écran collée, fichier) : pas une vue du modèle, jamais « à recapturer » */
  imported?: boolean;
  /** planche copiée pour une autre Viewbox : image à refaire avec ce sous-ensemble (« Recapturer ») */
  retake?: { include: string[] };
  /** jeu généré sur téléphone : image à rendre à la prochaine ouverture sur ordinateur (rendu 3D trop lourd) */
  pendingCapture?: { include: string[]; hideCategories: string[]; view: 'iso-ne' | 'iso-nw' | 'iso-se' | 'iso-sw'; projection: 'perspective' | 'orthographic' };
}

export interface LabelItem extends ItemBase {
  type: 'label';
  /** repère attaché à une fenêtre de vue : ancré sur un point 3D du modèle (il suit la vue) */
  viewportId?: string;
  anchor3d?: Vec3;
  /** sinon ancré sur un point de la planche */
  anchorPaper?: PointMm;
  textPos: PointMm;
  text: string;
  style: 'bold' | 'normal';
  /** repère posé automatiquement (cadres textile « F1 », couches d'un détail) : remplacé quand on le repose */
  auto?: 'frame' | 'layer' | 'hole' | 'balloon' | 'wall';
  /** bulle (plan d'assemblage) : le texte dans un cercle centré sur `textPos` */
  balloon?: boolean;
}

/**
 * Cote associative (§9.1) : ancrée sur des points 3D du modèle vus dans une fenêtre de vue ; sa valeur est calculée
 * à partir de la géométrie et elle suit la vue (échelle, cadrage, recalcul).
 */
export interface DimensionItem extends ItemBase {
  type: 'dimension';
  viewportId: string;
  /** linéaire (2 points) ou en chaîne (n points alignés sur une même ligne de cote) */
  kind: 'linear' | 'chain';
  /** horizontale / verticale (dans le dessin) ou alignée sur les deux points */
  orient: 'h' | 'v' | 'aligned';
  anchors3d: Vec3[];
  /**
   * distance (mm papier) de la ligne de cote aux points d'ancrage, perpendiculairement : négative = au-dessus / à
   * gauche du point le plus haut / le plus à gauche, positive = en dessous / à droite du point le plus bas / à droite
   */
  offsetMm: number;
  /** texte imposé (affiché en italique, signalé) */
  textOverride?: string;
  ends?: 'tick' | 'arrow';
  /** créée par « Coter automatiquement » (remplacée si on relance) */
  auto?: boolean;
}

export interface TextItem extends ItemBase {
  type: 'text';
  rect: RectMm;
  text: string;
  /** hauteur de texte (mm papier) */
  size: number;
  bold?: boolean;
  font?: 'serif' | 'sans';
  align?: 'left' | 'center' | 'right';
}

export interface ShapeItem extends ItemBase {
  type: 'shape';
  rect: RectMm;
  shape: 'rect' | 'line';
  strokeMm: number;
  stroke?: string;
  fill?: string;
}

export interface LogoItem extends ItemBase {
  type: 'logo';
  rect: RectMm;
  logo: 'vb' | 'wordmark';
}

/** Détail type (dessin fixe et vectoriel de la bibliothèque `details/`), placé à l'échelle de son cadre. */
export interface DetailItem extends ItemBase {
  type: 'detail';
  rect: RectMm;
  /** identifiant dans DETAILS */
  detail: string;
  label?: string;
  showLabel?: boolean;
  labelPos?: PointMm;
  labelSize?: number;
}

/**
 * Symbole d'équipement (prise, éclairage, tableau… : `sheets/symbols.ts`) : taille constante sur le papier. Posé sur
 * une vue, il est attaché à un point du dessin de cette vue (mm modèle, repère 2D de la vue) et la suit (échelle,
 * cadrage, déplacement du cadre) ; sinon il est fixe sur la planche.
 */
export interface SymbolItem extends ItemBase {
  type: 'symbol';
  /** clé dans SYMBOLS */
  symbol: string;
  viewportId?: string;
  /** point du dessin de la vue (mm modèle) */
  model?: [number, number];
  /** position sur la planche (mm papier) : utilisée sans vue, et dernière position connue sinon */
  at: PointMm;
  /** rotation (°, sens horaire sur le papier) */
  rotation?: number;
  /** taille (mm papier) ; défaut SYMBOL_SIZE × échelle du gabarit */
  size?: number;
  /** texte à côté (« 32 A », « C3 », « IP44 ») */
  note?: string;
  /** hauteur de pose au-dessus du sol fini (mm) : « h 1,10 m » */
  heightMm?: number;
  /** symboles linéaires : longueur réelle (mm modèle) */
  length?: number;
  /** couleur imposée (sinon celle du corps d'état) */
  color?: string;
  /** aperçu de déplacement (éditeur, jamais enregistré) */
  nudge?: PointMm;
}

/** Légende des symboles posés sur la planche (comptés automatiquement). */
export interface SymbolLegendItem extends ItemBase {
  type: 'symbolLegend';
  rect: RectMm;
  lang: 'fr' | 'en' | 'de';
  title?: string;
  /** nombre de symboles posés à côté de chaque ligne */
  counts: boolean;
}

/** Légende de la peinture (« PAINTING ») : repère, code, nom, finition, surface de chaque couleur visible. */
export interface PaintLegendItem extends ItemBase {
  type: 'paintLegend';
  rect: RectMm;
  lang: 'fr' | 'en' | 'de';
  /** couleurs visibles sur cette planche, ou toutes celles du jeu */
  scope: 'sheet' | 'set';
  /** surface peinte (m²) à côté de chaque couleur */
  areas: boolean;
  title?: string;
}

export type SheetItem = ViewportItem | Image3dItem | LabelItem | DimensionItem | TextItem | ShapeItem | LogoItem | DetailItem | SymbolItem | SymbolLegendItem | PaintLegendItem;
export type BoxItem = Exclude<SheetItem, LabelItem | DimensionItem | SymbolItem>;

export interface Sheet {
  id: string;
  /** « A0.1 » */
  number: string;
  /** « Extract - Plan View - VBX Unit 12 » */
  title: string;
  paper: Paper;
  orientation: 'landscape';
  /** couverture : bandeau bas sans colonne cartouche */
  kind: 'standard' | 'cover';
  /** unité de l'installation (série A1.x, A2.x…) ; absent = vue d'ensemble (série A0.x) */
  unit?: number;
  /**
   * planche générée : « frames » = détail des cadres textile (remplacée quand on les régénère), « production » = plan
   * de production (liste de débit, une planche par pièce ; numérotée PR.1, PR.2…)
   */
  role?: 'frames' | 'production' | 'walls';
  /**
   * numéros des Viewbox avec lesquels la planche est dessinée (identifiant SketchUp → nom affiché, seulement ceux
   * renumérotés dans l'application) ; absent = numéros SketchUp. Ils diffèrent de ceux du modèle ⇒ « numéros à mettre
   * à jour » (voir sheets/moduleLabels.ts)
   */
  moduleLabels?: Record<string, string>;
  items: SheetItem[];
}

/** Unité d'un jeu de plans séparé en unités (Viewbox espacées de plus de 2,5 m). */
export interface DrawingSetUnit {
  n: number;
  name: string;
  moduleIds: string[];
  /** éléments communs rattachés à l'unité */
  commonIds: string[];
}

export interface DrawingSet {
  id: string;
  projectId: string;
  modelVersionId: string | null;
  /** empreinte du modèle source (les fenêtres de vue en dépendent) */
  modelKey: string;
  title: string;
  templateId: 'viewbox';
  titleBlock: TitleBlockData;
  /** texte « GENERAL NOTES VIEWBOX » */
  notes: string;
  sheets: Sheet[];
  /** unités de l'installation, quand le jeu est séparé en unités */
  units?: DrawingSetUnit[];
  /** plans de production : Viewbox mesurée (pour refaire les planches PR quand les trous / taraudages changent) */
  production?: { moduleId: string; moduleLabel: string; typeLabel: string };
  /** incrémentée à l'export officiel (P5) */
  revision: number;
  /** valeurs du projet VEM lors de la dernière reprise dans le cartouche (détecte ce qui a changé depuis) */
  projectSync?: { at: string; values: Partial<Pick<TitleBlockData, 'client' | 'address' | 'projectName' | 'projectNumber' | 'projectDate' | 'salesEngineer' | 'technicalManager' | 'projectManager'>> };
  updatedAt: string;
}

export const EMPTY_PERSON: Person = { name: '', email: '' };

export function emptyTitleBlock(): TitleBlockData {
  return {
    client: '',
    address: '',
    projectName: '',
    projectNumber: '',
    projectDate: '',
    issue: '',
    salesEngineer: { ...EMPTY_PERSON },
    technicalManager: { ...EMPTY_PERSON },
    projectManager: { ...EMPTY_PERSON },
    drawnBy: '',
    createdDate: '',
    drawingVersion: '1',
    deadline: '',
    description: '',
  };
}

export function hasRect(i: SheetItem): i is BoxItem {
  return i.type !== 'label' && i.type !== 'dimension' && i.type !== 'symbol';
}
