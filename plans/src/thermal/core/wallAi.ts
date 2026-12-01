// Réponse de l'IA (POST /thermal/ai/wall, contrôlée côté serveur : matériaux de la bibliothèque, nombres du texte) →
// paroi composée couche par couche. Ce que l'IA n'a pas pu donner reste vide (épaisseur 0 = à saisir) ; les films
// (pare-vapeur, pare-pluie) prennent l'épaisseur mince par défaut (résistance thermique négligée). Pur.
import type { LayerKind, RecipeLayer, WallRecipe } from './wallRecipe';
import { DEFAULT_RECIPE, LAYER_DEFAULT_MATERIAL, LAYER_DEFAULT_T } from './wallRecipe';

export interface WallAiAnswer {
  system: 'timber' | 'steel' | 'none';
  stud: { width: number | null; spacing: number | null; wall: number | null } | null;
  layers: Array<{ kind: LayerKind; material: string | null; t: number | null; framed: boolean; label?: string }>;
  questions: string[];
  notes?: string;
  removed?: string[];
}

/** Composition proposée ; `products` = clés de produits (pas de matériaux) de la bibliothèque. */
export function recipeFromAi(a: WallAiAnswer, base: WallRecipe = DEFAULT_RECIPE, products: ReadonlySet<string> = new Set()): { recipe: WallRecipe; questions: string[] } {
  const questions = [...a.questions];
  const layers: RecipeLayer[] = a.layers.map((l) => {
    const film = l.kind === 'vapour' || l.kind === 'breather';
    const material = l.kind === 'air' || l.kind === 'vented' ? undefined : (l.material ?? (film ? LAYER_DEFAULT_MATERIAL[l.kind] : undefined));
    return { kind: l.kind, ...(material ? { material, ...(products.has(material) ? { product: true } : {}) } : {}), t: film ? LAYER_DEFAULT_T[l.kind] : (l.t ?? 0), ...(l.framed ? { framed: true } : {}) };
  });
  const system = a.system;
  const width = a.stud?.width ?? (system === 'steel' ? 50 : 60);
  if (system !== 'none' && !a.stud?.width) questions.push(`largeur des montants : ${width} mm par défaut, à vérifier`);
  const spacing = a.stud?.spacing ?? base.spacing;
  if (system !== 'none' && !a.stud?.spacing) questions.push(`entraxe des montants : ${spacing} mm par défaut, à vérifier`);
  const framed = layers.find((l) => l.framed);
  const recipe: WallRecipe = {
    ...base,
    name: undefined,
    system,
    stud: { width, depth: framed?.t || base.stud.depth, ...(system === 'steel' ? { wall: a.stud?.wall ?? 1 } : {}) },
    spacing,
    layers,
  };
  return { recipe, questions: [...new Set(questions)] };
}
