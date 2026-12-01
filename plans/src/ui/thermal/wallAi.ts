// « 🤖 Décrire la paroi » : la description en texte est rangée en couches par l'IA (serveur VEM), puis composée ici
// (thermal/core/wallAi.ts). Caché sans clé d'IA.
import { useEffect, useState } from 'react';
import { vem } from '../../api/vem';
import type { ThermalLibrary } from '../../thermal/library/merge';
import type { WallRecipe } from '../../thermal/core/wallRecipe';
import { recipeFromAi } from '../../thermal/core/wallAi';

export function useWallAi() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let alive = true;
    vem
      .thermalAiStatus()
      .then((s) => alive && setEnabled(!!s.enabled))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  const run = async (text: string, lib: ThermalLibrary): Promise<{ recipe: WallRecipe; questions: string[]; notes?: string }> => {
    const materials = [
      ...[...lib.materials.values()].filter((m) => m.key !== 'AIR').map((m) => ({ key: m.key, name: m.name.fr, family: m.family })),
      ...[...lib.products.values()].map((p) => ({ key: p.key, name: `${p.brand ? `${p.brand} ` : ''}${p.name}`, family: p.family, product: true })),
    ];
    const a = await vem.thermalWallAi({ text, materials });
    const products = new Set([...lib.products.keys()]);
    const { recipe, questions } = recipeFromAi(a, undefined, products);
    return { recipe, questions, notes: a.notes };
  };
  return { enabled, run };
}
