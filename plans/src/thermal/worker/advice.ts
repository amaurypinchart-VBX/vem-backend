// Conseils sur une paroi composée, situés par le bilan actuel de l'étude (Worker de l'étude et calcul direct).
import type { StudyResult, ThermalStudySettings } from '../core/study';
import type { ThermalLibrary } from '../library/merge';
import type { WallRecipe } from '../core/wallRecipe';
import type { WallAdvice } from '../core/wallAdvice';
import { wallAdvice } from '../core/wallAdvice';
import { zoneConditions } from '../core/zones';

/** Conseils sur une paroi composée, situés par le bilan actuel de l'étude (Worker et calcul direct). */
export function adviceFor(base: StudyResult, settings: ThermalStudySettings, lib: ThermalLibrary, recipe: WallRecipe): WallAdvice[] {
  const wall = base.postes.find((p) => p.key === 'wall');
  const room = base.vapour?.[0]?.room ?? zoneConditions(undefined);
  const name = (k: string) => (lib.materials.get(k)?.name.fr ?? lib.products.get(k)?.name ?? k).replace(/ \(générique.*\)$/, '');
  return wallAdvice(recipe, { build: settings.build, lib, target: settings.target.value, H: base.H, Umean: base.Umean, Hwall: wall?.H, Uwall: base.U.wall, room, climate: settings.climate }, name);
}
