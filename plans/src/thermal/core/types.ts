// Étude thermique — modèle de données (spec docs/thermique/PROMPT_Etude_Thermique.md § 6).
// Géométrie en mm (comme la scène) ; calcul thermique en SI (m, W, K) : conversions dans units.ts uniquement.

export type Lang = 'fr' | 'de' | 'en';
export type I18nText = { fr: string; de: string; en: string };

/** D'où vient une valeur. Une valeur sans source vérifiée reste « suggested » (orange, à vérifier). */
export interface Source {
  kind: 'norm' | 'datasheet' | 'dop' | 'user' | 'ai' | 'spec';
  /** « EN ISO 10456:2007 tableau 3 », « Fiche Kingspan KS1000RW », « saisi par … » */
  ref: string;
  url?: string;
  quote?: string;
  page?: string;
  /** date de la saisie / consultation (AAAA-MM-JJ) */
  date: string;
  by?: string;
  note?: string;
}

/** known = vérifié sur la source ; suggested = à vérifier (plafonne le verdict à « limite ») ; missing = bloquant. */
export type Status = 'known' | 'suggested' | 'missing';

export type MaterialFamily =
  | 'insulation'
  | 'steel'
  | 'aluminium'
  | 'stainless'
  | 'timber'
  | 'board'
  | 'membrane'
  | 'glass'
  | 'air'
  | 'concrete'
  | 'polymer'
  | 'other';

/** Familles métalliques : un tel matériau qui traverse l'isolant impose le calcul numérique (règle 3). */
export const METAL_FAMILIES: ReadonlySet<MaterialFamily> = new Set(['steel', 'aluminium', 'stainless']);

/** Matériau générique (valeurs de calcul EN ISO 10456…). */
export interface ThermalMaterial {
  key: string;
  name: I18nText;
  family: MaterialFamily;
  /** λ de calcul, W/(m·K) ; absent = donnée manquante */
  lambda?: number;
  /** masse volumique kg/m³ */
  rho?: number;
  /** capacité thermique J/(kg·K) */
  cp?: number;
  /** facteur de résistance à la diffusion de vapeur (sec) ; absent si `vapourTight` */
  mu?: number;
  /** étanche à la vapeur (métaux, verre) */
  vapourTight?: boolean;
  euroclass?: string;
  /** couleur d'affichage (détails 2D) ; défaut = couleur de la famille */
  color?: string;
  /** épaisseur courante (mm), proposée quand on choisit ce matériau dans « Composer une paroi » */
  defaultT?: number;
  source: Source;
  status: Status;
}

/**
 * Lattage dans une couche (lame d'air, vide technique, isolant entre lattes) : lattes de `width` mm (dans le plan de la
 * paroi) tous les `spacing` mm, sur toute l'épaisseur de la couche (A. Pinchart 07.12.2026 : « dans la lame d'air il y
 * a un bois, un lattage tous les X »). Dans une couche calculée : compté par la méthode des couches (λ équivalent,
 * limite inférieure d'EN ISO 6946, prudent) ; dans une lame fortement ventilée : dessiné, hors calcul.
 */
export interface Battens {
  material: string;
  width: number;
  spacing: number;
}

export interface ProductLayer {
  role: 'skin' | 'core' | 'facing';
  thickness: number; // mm ; pour l'âme d'un produit à épaisseur variable : 0 = « le reste »
  material?: string; // clé de matériau
  lambda?: number; // sinon λ propre à la couche
  name?: string;
}

export type ProductKind = 'insulation' | 'sandwich' | 'membrane' | 'board' | 'cladding' | 'door' | 'window' | 'thermal-break' | 'tape' | 'foam' | 'sealant' | 'other';

/**
 * Résistance à la vapeur variable avec l'humidité (frein-vapeur hygrovariable) : points {humidité relative 0–1, sd m}
 * de la fiche du produit, humidité croissante (T14).
 */
export type SdCurve = Array<{ rh: number; sd: number }>;

/** Rôle d'une membrane / d'un accessoire de mise en œuvre (T14). */
export type AccessoryRole = 'vapour' | 'hygrovariable' | 'breather' | 'airtight-tape' | 'exterior-tape' | 'alu-tape' | 'foam' | 'sealant' | 'liquid-membrane' | 'joint-tape';

/** Produit de marque (fiche technique / DoP). */
export interface ThermalProduct {
  key: string;
  brand: string;
  name: string;
  kind: ProductKind;
  /** épaisseurs disponibles (mm) */
  thicknesses: number[] | { min: number; max: number; step: number };
  /** λ déclaré (EN 13162…13171) */
  lambdaD?: number;
  /** λ de calcul si différent du déclaré (corrections EN ISO 10456) */
  lambdaDesign?: number;
  /** panneau sandwich : peaux + âme */
  layers?: ProductLayer[];
  /** U déclaré (EN 14509 : joints courants compris) par épaisseur ; `rs` = Rsi + Rse de la déclaration (défaut 0,17 = mur) */
  declaredU?: Array<{ t: number; U: number; rs?: number }>;
  /** lot 4 : domaine de validité du U déclaré (usage mur / toiture, portées, fixations…) tel que la fiche le donne */
  declaredUDomain?: { use?: 'wall' | 'roof' | 'both'; text?: string; source?: string };
  Ud?: number;
  Uw?: number;
  mu?: number;
  /** épaisseur d'air équivalente pour la diffusion (m) — membranes */
  sd?: number;
  /** frein-vapeur hygrovariable : sd selon l'humidité (fiche) */
  sdCurve?: SdCurve;
  /** membranes, rubans, mousses, mastics (T14) : rôle, côté, conditionnement */
  accessory?: {
    role: AccessoryRole;
    side?: 'interior' | 'exterior' | 'both';
    /** rouleau : longueur (m) et largeur (mm) ; cartouche / aérosol : volume (ml) ; rendement (m par unité) */
    roll?: number;
    width?: number;
    volume?: number;
    yieldM?: number;
    /** résistance aux UV (bardage à joints ouverts), texte de la fiche */
    uv?: string;
  };
  rho?: number;
  euroclass?: string;
  family?: MaterialFamily;
  color?: string;
  price?: { value: number; unit: 'm2' | 'm' | 'piece'; currency: 'CHF' | 'EUR' };
  odoo?: string;
  source: Source;
  status: Status;
}

export type LayerRole = 'insulation' | 'structure' | 'vapour-barrier' | 'membrane' | 'cladding' | 'finish' | 'air' | 'board';
export type AirVentilation = 'unventilated' | 'slightly' | 'ventilated';

export interface ConstructionLayer {
  ref: { material?: string; product?: string };
  /** mm */
  thickness: number;
  role: LayerRole;
  /** lame d'air : degré de ventilation (EN ISO 6946 § 6.9) */
  air?: AirVentilation;
  /** lame faiblement ventilée : ouvertures Av en mm² par m de longueur (vertical) ou par m² (horizontal) */
  airOpenings?: number;
  /** émissivités des deux faces de la lame d'air (défaut 0,9 : surfaces courantes) */
  emissivity?: [number, number];
  /** couche contenant des vides / joints (correction ΔUg d'EN ISO 6946 annexe F) */
  gapLevel?: 0 | 1 | 2;
  /** sandwich : utiliser les couches du produit au lieu de son U déclaré */
  ignoreDeclaredU?: boolean;
  /** résistance à la vapeur de cette couche (m), saisie depuis la fiche du produit (prime sur μ de la bibliothèque) */
  sd?: number;
  /** lattage dans la couche (lame d'air, vide technique, isolant entre lattes) */
  battens?: Battens;
  /**
   * couche posée par l'extérieur, tout autour de la box (lattage, bardage…) : passe devant les poteaux et les rives —
   * seulement les dernières couches côté extérieur (A. Pinchart 01.12.2026)
   */
  outside?: boolean;
  note?: string;
}

/** Ossature qui occupe une partie d'une couche (montants, solives, chevrons…). */
export interface Framing {
  material: string;
  /** largeur dans le plan de la paroi (mm) */
  width: number;
  /** hauteur dans l'épaisseur (mm) ; défaut = épaisseur de la couche */
  depth?: number;
  /** entraxe (mm) */
  spacing: number;
  /** indice de la couche concernée (ordre intérieur → extérieur) */
  layer: number;
  /** profil acier creux / en C : épaisseur de paroi (mm) ; absent = section pleine */
  wall?: number;
  /** forme du profil métallique (calcul 2D de la période) */
  shape?: 'solid' | 'tube' | 'c';
  /** nom affiché des montants (« KVH 60 × 140 ») */
  name?: string;
}

/** Fixations mécaniques qui traversent l'isolant (correction ΔUf d'EN ISO 6946 annexe F). */
export interface Fasteners {
  /** nombre par m² */
  perM2: number;
  /** diamètre (mm) */
  diameter: number;
  /** λ de la fixation (W/mK) */
  lambda: number;
  /** couche d'isolant traversée (indice) */
  layer: number;
  /** fixation encastrée : longueur dans l'isolant (mm) ; absent = traverse toute la couche */
  penetration?: number;
}

export type ElementKind = 'wall' | 'roof' | 'floor' | 'partition';

/** Paroi type, couches de l'intérieur vers l'extérieur. */
export interface Construction {
  key: string;
  name: string;
  element: ElementKind;
  layers: ConstructionLayer[];
  framing?: Framing;
  fasteners?: Fasteners;
  /** où l'outil insère ces couches dans les coupes (T3) */
  placement: 'between-framing' | 'over-outside' | 'over-inside' | 'replace-drawn' | 'drawn';
  /** plancher : sur air extérieur (défaut), vide sanitaire, terre-plein (T5) */
  below?: 'air' | 'crawl' | 'ground';
  note?: string;
  source?: Source;
}

/** Objectif (T5) : pour une paroi seule en T1, U max, R min (sans Rsi/Rse) ou R_T min (avec). */
export interface Target {
  kind: 'U-mean' | 'R-eq' | 'U-element' | 'R-element' | 'RT-element' | 'H_T' | 'psi-max' | 'chi-max' | 'fRsi-min';
  element?: string;
  value: number;
  withBridges: boolean;
  source?: Source;
}

/** Entrée de bibliothèque thermique (seed du module ou table thermal_library_items). */
export type ThermalKind = 'material' | 'product' | 'construction' | 'detail' | 'opening' | 'psi' | 'requirement';
