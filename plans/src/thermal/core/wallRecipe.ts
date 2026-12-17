// « 🧱 Composer une paroi » : une recette simple (ossature bois KVH / acier C / sans, isolant entre montants,
// pare-vapeur, panneaux intérieur et extérieur, pare-pluie, lame d'air ventilée + bardage) → paroi type de la
// bibliothèque (couches de l'intérieur vers l'extérieur, montants). Les λ viennent de la bibliothèque. Pur.
import type { Battens, Construction, ConstructionLayer } from './types';

export type WallSystem = 'timber' | 'steel' | 'none';
export type InnerBoard = 'none' | 'platre' | 'osb' | 'osb-platre' | 'contreplaque';
export type OuterBoard = 'none' | 'fibre-bois' | 'osb' | 'contreplaque';
export type Cladding = 'bois' | 'tole' | 'fibre-ciment';

/** Genre d'une couche composée à la main. */
export type LayerKind = 'board' | 'insulation' | 'vapour' | 'breather' | 'air' | 'vented' | 'cladding';

/** Couche d'une paroi composée couche par couche (de l'intérieur vers l'extérieur), épaisseur au choix. */
export interface RecipeLayer {
  kind: LayerKind;
  /** clé de matériau (ou de produit si `product`) ; absent pour les lames d'air */
  material?: string;
  product?: boolean;
  /** mm */
  t: number;
  /** membrane : sd saisi depuis la fiche du produit (m) */
  sd?: number;
  /** isolant posé entre les montants (l'épaisseur = la profondeur des montants) */
  framed?: boolean;
  /** posée par l'extérieur, tout autour (devant les poteaux et les rives) : les dernières couches côté extérieur */
  outside?: boolean;
  /** lattage dans la couche (lame d'air, vide technique, isolant entre lattes) : bois tous les `spacing` mm */
  battens?: Battens;
}

/** Lattage proposé quand on le coche : bois résineux 40 mm tous les 600 mm. */
export const DEFAULT_BATTENS: Battens = { material: 'BOIS-RESINEUX-500', width: 40, spacing: 600 };
/** Genres de couche qui peuvent recevoir un lattage. */
export const BATTEN_KINDS: ReadonlySet<LayerKind> = new Set(['air', 'vented', 'insulation']);

/** Couches « par l'extérieur » : à partir de la première couche cochée, toutes les suivantes (côté extérieur). */
export function outsideFrom(layers: RecipeLayer[]): number {
  const i = layers.findIndex((l) => l.outside);
  return i < 0 ? layers.length : i;
}

export interface WallRecipe {
  /** couches composées à la main (prioritaire sur les champs de la recette simple ci-dessous) */
  layers?: RecipeLayer[];
  system: WallSystem;
  /** montants : largeur dans le plan de la paroi × profondeur (mm) ; acier : épaisseur de tôle */
  stud: { width: number; depth: number; wall?: number };
  spacing: number;
  /** isolant entre les montants (clé de matériau) ; épaisseur = profondeur des montants, ou `insT` sans ossature */
  insulation: string;
  insT?: number;
  vapour: boolean;
  inner: InnerBoard;
  outer: OuterBoard;
  /** épaisseur du panneau extérieur (fibre de bois : isolant, 35–100 mm) */
  outerT?: number;
  breather: boolean;
  /** lame d'air fortement ventilée (mm) ; 0 = pas de bardage ventilé */
  vented: number;
  cladding: Cladding;
  /** nom donné à la main */
  name?: string;
  /** lot 4 : même composeur pour les toitures et les planchers (absent = mur) */
  element?: 'wall' | 'roof' | 'floor';
}

/** Sections courantes proposées (largeur × profondeur, mm). */
export const TIMBER_STUDS: Array<[number, number]> = [
  [45, 95],
  [45, 145],
  [60, 100],
  [60, 120],
  [60, 140],
  [60, 160],
  [60, 200],
  [80, 160],
  [80, 200],
];
export const STEEL_STUDS: Array<[number, number, number]> = [
  [50, 75, 1],
  [50, 100, 1],
  [50, 150, 1.5],
];
export const SPACINGS = [400, 500, 600, 625];

export const DEFAULT_RECIPE: WallRecipe = {
  system: 'timber',
  stud: { width: 60, depth: 140 },
  spacing: 625,
  insulation: 'LAINE-ROCHE-035',
  vapour: true,
  inner: 'osb',
  outer: 'none',
  breather: true,
  vented: 30,
  cladding: 'bois',
};

const INNER: Record<Exclude<InnerBoard, 'none'>, Array<{ material: string; t: number; word: string }>> = {
  platre: [{ material: 'PLATRE-900', t: 12.5, word: 'plaque de plâtre 12,5' }],
  osb: [{ material: 'OSB-650', t: 15, word: 'OSB 15' }],
  'osb-platre': [
    { material: 'PLATRE-900', t: 12.5, word: 'plaque de plâtre 12,5' },
    { material: 'OSB-650', t: 15, word: 'OSB 15' },
  ],
  contreplaque: [{ material: 'CONTREPLAQUE-500', t: 18, word: 'contreplaqué 18' }],
};
const OUTER: Record<Exclude<OuterBoard, 'none'>, { material: string; t: number; word: string }> = {
  'fibre-bois': { material: 'FIBRE-BOIS-040', t: 60, word: 'panneau fibre de bois' },
  osb: { material: 'OSB-650', t: 12, word: 'OSB 12' },
  contreplaque: { material: 'CONTREPLAQUE-500', t: 15, word: 'contreplaqué 15' },
};
const CLADDING: Record<Cladding, { material: string; t: number; word: string }> = {
  bois: { material: 'BOIS-RESINEUX-500', t: 20, word: 'bardage bois 20' },
  tole: { material: 'ACIER', t: 0.75, word: 'bardage tôle acier' },
  'fibre-ciment': { material: 'FIBRE-CIMENT-1400', t: 8, word: 'bardage fibre-ciment 8' },
};

const fr = (v: number) => String(v).replace('.', ',');

/** Nom des montants : « KVH 60 × 140 », « C 50 × 100 × 1 ». */
export function studName(r: WallRecipe): string {
  if (r.system === 'steel') return `C ${fr(r.stud.width)} × ${fr(r.stud.depth)} × ${fr(r.stud.wall ?? 1)}`;
  return `KVH ${fr(r.stud.width)} × ${fr(r.stud.depth)}`;
}

type RecipeLang = 'fr' | 'en' | 'de';
const WORDS: Record<RecipeLang, { wall: string; framed: string; vapour: string; breather: string; vented: string; inner: Record<string, string>; outer: Record<string, string>; cladding: Record<Cladding, string> }> = {
  fr: { wall: 'Mur', framed: 'Mur ossature', vapour: 'pare-vapeur', breather: 'pare-pluie', vented: 'lame ventilée', inner: Object.fromEntries(Object.entries(INNER).map(([k, v]) => [k, v.map((x) => x.word).join(' + ')])), outer: Object.fromEntries(Object.entries(OUTER).map(([k, v]) => [k, v.word])), cladding: { bois: CLADDING.bois.word, tole: CLADDING.tole.word, 'fibre-ciment': CLADDING['fibre-ciment'].word } },
  en: {
    wall: 'Wall',
    framed: 'Framed wall',
    vapour: 'vapour control layer',
    breather: 'breather membrane',
    vented: 'ventilated cavity',
    inner: { platre: 'plasterboard 12.5', osb: 'OSB 15', 'osb-platre': 'plasterboard 12.5 + OSB 15', contreplaque: 'plywood 18' },
    outer: { 'fibre-bois': 'wood fibre board', osb: 'OSB 12', contreplaque: 'plywood 15' },
    cladding: { bois: 'timber cladding 20', tole: 'steel sheet cladding', 'fibre-ciment': 'fibre cement cladding 8' },
  },
  de: {
    wall: 'Wand',
    framed: 'Ständerwand',
    vapour: 'Dampfbremse',
    breather: 'Unterdeckbahn',
    vented: 'Hinterlüftung',
    inner: { platre: 'Gipskarton 12,5', osb: 'OSB 15', 'osb-platre': 'Gipskarton 12,5 + OSB 15', contreplaque: 'Sperrholz 18' },
    outer: { 'fibre-bois': 'Holzfaserplatte', osb: 'OSB 12', contreplaque: 'Sperrholz 15' },
    cladding: { bois: 'Holzschalung 20', tole: 'Blechbekleidung', 'fibre-ciment': 'Faserzementbekleidung 8' },
  },
};

/** Nom automatique d'une paroi composée (dans la langue demandée ; `insName` = nom de l'isolant dans cette langue). */
export function recipeName(r: WallRecipe, insName: (key: string) => string, lang: RecipeLang = 'fr'): string {
  const W = WORDS[lang];
  const n = (v: number) => (lang === 'en' ? String(v) : fr(v));
  if (r.layers?.length) {
    const L = r.layers;
    const fi = r.system === 'none' ? -1 : framedIndex(L);
    const stud = r.system === 'steel' ? `C ${n(r.stud.width)} × ${n(fi >= 0 ? L[fi].t : r.stud.depth)} × ${n(r.stud.wall ?? 1)}` : `KVH ${n(r.stud.width)} × ${n(fi >= 0 ? L[fi].t : r.stud.depth)}`;
    const AIR = { fr: 'vide technique', en: 'service cavity', de: 'Installationsebene' }[lang];
    const BAT = { fr: 'lattage', en: 'battens', de: 'Lattung' }[lang];
    const bat = (l: RecipeLayer) => (l.battens && !l.framed ? ` (${BAT} ${n(l.battens.width)} e = ${n(l.battens.spacing)})` : '');
    const parts = L.map((l) => {
      if (l.kind === 'vapour') return W.vapour;
      if (l.kind === 'breather') return W.breather;
      if (l.kind === 'air') return `${AIR} ${n(l.t)}${bat(l)}`;
      if (l.kind === 'vented') return `${W.vented} ${n(l.t)}${bat(l)}`;
      return `${`${(l.material ? insName(l.material) : '').toLowerCase()} ${n(l.t)}`.trim()}${bat(l)}`;
    });
    return `${fi >= 0 ? `${W.framed} ${stud} e = ${r.spacing}` : W.wall} : ${parts.join(', ')}`;
  }
  const insT = r.system === 'none' ? (r.insT ?? 100) : r.stud.depth;
  const stud = r.system === 'steel' ? `C ${n(r.stud.width)} × ${n(r.stud.depth)} × ${n(r.stud.wall ?? 1)}` : `KVH ${n(r.stud.width)} × ${n(r.stud.depth)}`;
  const parts = [
    r.system === 'none' ? `${W.wall} ${insName(r.insulation).toLowerCase()} ${n(insT)}` : `${W.framed} ${stud} e = ${r.spacing}, ${insName(r.insulation).toLowerCase()} ${n(insT)}`,
    r.vapour ? W.vapour : '',
    r.inner !== 'none' ? W.inner[r.inner] : '',
    r.outer === 'fibre-bois' ? `${W.outer[r.outer]} ${n(r.outerT ?? OUTER[r.outer].t)}` : r.outer !== 'none' ? W.outer[r.outer] : '',
    r.breather ? W.breather : '',
    r.vented > 0 ? `${W.vented} ${n(r.vented)}, ${W.cladding[r.cladding]}` : '',
  ];
  return parts.filter(Boolean).join(', ');
}

/** Clé stable d'une recette (même recette = même paroi). */
export function recipeKey(r: WallRecipe): string {
  const str = JSON.stringify({ ...r, name: undefined });
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
  return `${r.element === 'roof' ? 'TOIT' : r.element === 'floor' ? 'PLANCHER' : 'MUR'}-COMPOSE-${h.toString(36).toUpperCase()}`;
}

/** Épaisseur par défaut d'une couche ajoutée (mm). */
export const LAYER_DEFAULT_T: Record<LayerKind, number> = { board: 15, insulation: 100, vapour: 0.2, breather: 0.5, air: 40, vented: 30, cladding: 20 };
/** Matériau par défaut d'une couche ajoutée. */
export const LAYER_DEFAULT_MATERIAL: Partial<Record<LayerKind, string>> = { board: 'OSB-650', insulation: 'LAINE-ROCHE-035', vapour: 'PARE-VAPEUR', breather: 'PARE-PLUIE', cladding: 'BOIS-RESINEUX-500' };

/** Couches d'une recette (composée à la main, sinon traduite depuis la recette simple). */
export function recipeLayers(r: WallRecipe): RecipeLayer[] {
  if (r.layers?.length) return r.layers;
  const out: RecipeLayer[] = [];
  if (r.inner !== 'none') for (const b of INNER[r.inner]) out.push({ kind: 'board', material: b.material, t: b.t });
  if (r.vapour) out.push({ kind: 'vapour', material: 'PARE-VAPEUR', t: 0.2 });
  out.push({ kind: 'insulation', material: r.insulation, t: r.system === 'none' ? (r.insT ?? 100) : r.stud.depth, ...(r.system !== 'none' ? { framed: true } : {}) });
  if (r.outer !== 'none') {
    const o = OUTER[r.outer];
    out.push({ kind: r.outer === 'fibre-bois' ? 'insulation' : 'board', material: o.material, t: r.outer === 'fibre-bois' ? (r.outerT ?? o.t) : o.t });
  }
  if (r.breather) out.push({ kind: 'breather', material: 'PARE-PLUIE', t: 0.5 });
  if (r.vented > 0) {
    out.push({ kind: 'vented', t: r.vented });
    const c = CLADDING[r.cladding];
    out.push({ kind: 'cladding', material: c.material, t: c.t });
  }
  return out;
}

/** Recette composée à la main (couches) depuis n'importe quelle recette. */
export function toLayered(r: WallRecipe): WallRecipe {
  return { ...r, layers: recipeLayers(r).map((l) => ({ ...l })) };
}

/** Couche des montants : celle marquée « entre les montants », sinon le premier isolant. */
export function framedIndex(layers: RecipeLayer[]): number {
  const i = layers.findIndex((l) => l.framed);
  return i >= 0 ? i : layers.findIndex((l) => l.kind === 'insulation');
}

/** Contrôle d'une composition : messages (couche sans matériau, lame ventilée mal placée…). */
export function checkLayers(r: WallRecipe): string[] {
  const L = recipeLayers(r);
  const m: string[] = [];
  if (!L.some((l) => l.kind === 'insulation' || l.kind === 'board')) m.push('au moins une couche d’isolant ou un panneau');
  L.forEach((l, i) => {
    if (l.kind !== 'air' && l.kind !== 'vented' && !l.material) m.push(`couche ${i + 1} : matériau`);
    if (!(l.t > 0)) m.push(`couche ${i + 1} : épaisseur`);
  });
  const v = L.findIndex((l) => l.kind === 'vented');
  if (v >= 0 && L.slice(v + 1).some((l) => l.kind !== 'cladding')) m.push('après la lame d’air ventilée, seulement le bardage (ce qui est dehors n’isole pas)');
  if (L.filter((l) => l.kind === 'vented').length > 1) m.push('une seule lame d’air ventilée');
  if (r.system !== 'none' && framedIndex(L) < 0) m.push('ossature : marquer l’isolant posé entre les montants');
  L.forEach((l, i) => {
    const b = l.battens;
    if (!b) return;
    if (!b.material) m.push(`couche ${i + 1} : matériau du lattage`);
    if (!(b.width > 0)) m.push(`couche ${i + 1} : largeur des lattes`);
    if (!(b.spacing > b.width)) m.push(`couche ${i + 1} : entraxe du lattage plus grand que la largeur des lattes`);
  });
  return m;
}

const ROLE: Record<LayerKind, ConstructionLayer['role']> = { board: 'board', insulation: 'insulation', vapour: 'vapour-barrier', breather: 'membrane', air: 'air', vented: 'air', cladding: 'cladding' };

/** Couches composées → couches de la paroi type. */
function layersToConstruction(L: RecipeLayer[]): ConstructionLayer[] {
  const k = outsideFrom(L);
  return L.map((l, i) => {
    const out = { ...(i >= k ? { outside: true } : {}), ...(l.battens && BATTEN_KINDS.has(l.kind) && !l.framed ? { battens: { ...l.battens } } : {}) };
    if (l.kind === 'air') return { ref: {}, thickness: l.t, role: 'air', air: 'unventilated', ...out };
    if (l.kind === 'vented') return { ref: {}, thickness: l.t, role: 'air', air: 'ventilated', ...out };
    const ref = l.product ? { product: l.material } : { material: l.material };
    return { ref, thickness: l.t, role: ROLE[l.kind], ...(l.sd !== undefined ? { sd: l.sd } : {}), ...out };
  });
}

/** Recette → paroi type (couches de l'intérieur vers l'extérieur, montants dans la couche d'isolant). */
export function wallFromRecipe(r: WallRecipe, insName: (key: string) => string = (k) => k): Construction & { recipe: WallRecipe } {
  if (r.layers?.length) return wallFromLayers(r, insName);
  const layers: ConstructionLayer[] = [];
  if (r.inner !== 'none') for (const b of INNER[r.inner]) layers.push({ ref: { material: b.material }, thickness: b.t, role: 'board' });
  if (r.vapour) layers.push({ ref: { material: 'PARE-VAPEUR' }, thickness: 0.2, role: 'vapour-barrier' });
  const insT = r.system === 'none' ? (r.insT ?? 100) : r.stud.depth;
  const insIndex = layers.length;
  layers.push({ ref: { material: r.insulation }, thickness: insT, role: 'insulation' });
  if (r.outer !== 'none') {
    const o = OUTER[r.outer];
    layers.push({ ref: { material: o.material }, thickness: r.outer === 'fibre-bois' ? (r.outerT ?? o.t) : o.t, role: r.outer === 'fibre-bois' ? 'insulation' : 'board' });
  }
  if (r.breather) layers.push({ ref: { material: 'PARE-PLUIE' }, thickness: 0.5, role: 'membrane' });
  if (r.vented > 0) {
    layers.push({ ref: {}, thickness: r.vented, role: 'air', air: 'ventilated' });
    const c = CLADDING[r.cladding];
    layers.push({ ref: { material: c.material }, thickness: c.t, role: 'cladding' });
  }
  const name = r.name?.trim() || recipeName(r, insName);
  return {
    key: recipeKey(r),
    name,
    element: 'wall',
    layers,
    ...(r.system === 'none'
      ? {}
      : {
          framing: {
            material: r.system === 'steel' ? 'ACIER' : 'BOIS-RESINEUX-500',
            width: r.stud.width,
            depth: r.stud.depth,
            spacing: r.spacing,
            layer: insIndex,
            ...(r.system === 'steel' ? { wall: r.stud.wall ?? 1, shape: 'c' as const } : {}),
            name: studName(r),
          },
        }),
    placement: 'replace-drawn',
    note: 'Paroi composée dans l’étude thermique (« Composer une paroi ») : posée dans le plan de l’ossature Viewbox, au nu extérieur des poteaux.',
    recipe: r,
  };
}

/** Paroi composée couche par couche → paroi type (montants dans la couche « entre les montants »). */
function wallFromLayers(r: WallRecipe, insName: (key: string) => string): Construction & { recipe: WallRecipe } {
  const L = r.layers as RecipeLayer[];
  const fi = r.system === 'none' ? -1 : framedIndex(L);
  // la profondeur des montants suit l'épaisseur de l'isolant posé entre eux
  const depth = fi >= 0 ? L[fi].t : r.stud.depth;
  const recipe: WallRecipe = fi >= 0 ? { ...r, stud: { ...r.stud, depth } } : r;
  const name = r.name?.trim() || recipeName(recipe, insName);
  return {
    key: recipeKey(recipe),
    name,
    element: r.element ?? 'wall',
    layers: layersToConstruction(L),
    ...(fi < 0
      ? {}
      : {
          framing: {
            material: r.system === 'steel' ? 'ACIER' : 'BOIS-RESINEUX-500',
            width: r.stud.width,
            depth,
            spacing: r.spacing,
            layer: fi,
            ...(r.system === 'steel' ? { wall: r.stud.wall ?? 1, shape: 'c' as const } : {}),
            name: studName(recipe),
          },
        }),
    placement: 'replace-drawn',
    note: r.element && r.element !== 'wall' ? `${r.element === 'roof' ? 'Toiture' : 'Plancher'} composé(e) couche par couche dans l’étude thermique (même composeur que les murs).` : 'Paroi composée dans l’étude thermique (« Composer une paroi ») : posée dans le plan de l’ossature Viewbox, au nu extérieur des poteaux.',
    recipe,
  };
}
