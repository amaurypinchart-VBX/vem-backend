// Migration des réglages enregistrés d'une étude thermique Viewbox (lot 1, 16.12.2026). Une migration ne change
// aucune valeur calculée en silence et ne remplace jamais une inconnue par zéro : elle marque, elle trace, elle garde
// l'état d'origine (`MigrationTrace.before`). Idempotente (une migration déjà tracée n'est pas refaite). Pur.
import type { ForeignValue, MigrationTrace } from './audit';
import { GP_NEUFELD, GP_NEUFELD_IDS } from './audit';
import type { ThermalStudySettings } from './study';
import type { GenericStudySettings } from './genericStudy';

/** Texte de source que posait l'ancien préréglage « contrat de Berne » (retiré) sur le climat. */
export const OLD_GP_CLIMATE_SOURCE = 'θe −7 °C : dossier du permis G+P du 24.08.2024 (Lesosai, station SIA 2028 Berne-Liebefeld) ; mois le plus froid : valeur précédente gardée';

export const MIGRATION_GP_SEPARATION = 'separation-gp-neufeld-2026-12-16';

export interface MigrationResult {
  settings: ThermalStudySettings;
  /** migrations faites à cette lecture (vide = rien changé) */
  applied: MigrationTrace[];
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/**
 * Séparation des affaires : une étude où l'ancien bouton « Gymnasium Neufeld (LV K02001) » avait été appliqué garde
 * ses valeurs, mais l'exigence est rattachée à son affaire (non appliquée) et chaque valeur reprise du dossier G+P /
 * LV devient « reprise d'une autre affaire » (à remplacer). Le préréglage disparaît, sa trace reste.
 */
function separateGp(s: ThermalStudySettings, at: string): MigrationTrace | null {
  const presetApplied = s.projectPreset?.id === GP_NEUFELD_IDS.preset;
  const gpRequirement = s.requirement?.id === GP_NEUFELD_IDS.requirement;
  const gpClimate = s.climate?.source === OLD_GP_CLIMATE_SOURCE;
  if (!presetApplied && !gpRequirement && !gpClimate) return null;
  const before = clone({ projectPreset: s.projectPreset ?? null, requirement: s.requirement ?? null, climate: { thetaE: s.climate.thetaE, source: s.climate.source }, door: s.door, heatedNeighbour: s.heatedNeighbour ?? null });
  const foreign: ForeignValue[] = [...(s.foreign ?? [])];
  const mark = (path: string, note: string) => {
    if (!foreign.some((f) => f.path === path)) foreign.push({ path, project: { ...GP_NEUFELD }, note });
  };
  if (gpRequirement && s.requirement && !s.requirement.project) s.requirement = { ...s.requirement, project: { ...GP_NEUFELD } };
  if (gpClimate) mark('climate.thetaE', `climat : θe ${s.climate.thetaE} °C`);
  if (presetApplied) {
    if (s.door?.mode === 'class' && s.door.U === 1) mark('door', 'portes : U 1,0 W/m²K');
    if (s.heatedNeighbour?.theta === 16) mark('heatedNeighbour.theta', 'bâtiment voisin : 16 °C');
    for (const [id, z] of Object.entries(s.zones ?? {})) {
      if ((z.use === 'vestiaire' || z.use === 'douche') && z.theta === 22) mark(`zones.${id}.theta`, `${id} : 22 °C`);
      if (z.moisture?.ach === 8) mark(`zones.${id}.moisture.ach`, `${id} : 8 vol/h`);
    }
  }
  if (foreign.length) s.foreign = foreign;
  delete s.projectPreset;
  return {
    id: MIGRATION_GP_SEPARATION,
    at,
    text: `séparation des affaires : valeurs reprises du dossier ${GP_NEUFELD.number} (${GP_NEUFELD.name}) marquées « autre affaire », exigence gardée mais non appliquée ; aucune valeur changée`,
    before,
  };
}

export function migrateThermalSettings(s0: ThermalStudySettings, at = new Date().toISOString()): MigrationResult {
  const done = new Set((s0.migrations ?? []).map((m) => m.id));
  const s = clone(s0);
  const applied: MigrationTrace[] = [];
  if (!done.has(MIGRATION_GP_SEPARATION)) {
    const t = separateGp(s, at);
    if (t) applied.push(t);
  }
  if (applied.length) s.migrations = [...(s.migrations ?? []), ...applied];
  return { settings: applied.length ? s : s0, applied };
}

/** Une valeur marquée « autre affaire » remplacée à la main : la marque disparaît (la trace de migration reste). */
export function clearForeign(s: ThermalStudySettings, path: string): ThermalStudySettings {
  const foreign = (s.foreign ?? []).filter((f) => f.path !== path);
  const { foreign: _old, ...rest } = s;
  void _old;
  return foreign.length ? { ...rest, foreign } : rest;
}

export const MIGRATION_GENERIC_GROUND = 'generic-ground-defaults-2026-12-17';

/**
 * Bâtiment saisi (lot 4) : le moteur ne suppose plus λ du sol (2,0 W/mK) ni b d'un plancher sur local non chauffé
 * (0,5) — il les demande. Une étude enregistrée avant reçoit ces valeurs telles que l'ancienne version les prenait,
 * écrites avec leur source « valeur par défaut des versions antérieures, à vérifier » et une trace : même résultat
 * qu'avant, mais la valeur est visible et à confirmer. Idempotente.
 */
export function migrateGenericSettings(s0: GenericStudySettings, at = new Date().toISOString()): { settings: GenericStudySettings; applied: MigrationTrace[] } {
  if ((s0.migrations ?? []).some((m) => m.id === MIGRATION_GENERIC_GROUND)) return { settings: s0, applied: [] };
  const f = s0.building?.floor;
  if (!f) return { settings: s0, applied: [] };
  const needLambda = (f.kind === 'ground' || f.kind === 'crawl') && f.lambdaGround === undefined;
  const needB = f.kind === 'unheated' && f.b === undefined;
  if (!needLambda && !needB) return { settings: s0, applied: [] };
  const s = clone(s0);
  const before = clone(f);
  const fl = s.building.floor;
  const parts: string[] = [];
  if (needLambda) {
    fl.lambdaGround = 2;
    fl.lambdaGroundSource = 'valeur par défaut des versions antérieures au 17.12.2026 (sol non identifié) — à vérifier';
    parts.push('λ du sol 2,0 W/mK');
  }
  if (needB) {
    fl.b = 0.5;
    fl.bSource = 'valeur par défaut des versions antérieures au 17.12.2026 — à vérifier';
    parts.push('b du local non chauffé 0,5');
  }
  const trace: MigrationTrace = { id: MIGRATION_GENERIC_GROUND, at, text: `valeurs que l'ancienne version supposait, écrites dans l'étude avec leur source (« à vérifier ») : ${parts.join(', ')} — résultat inchangé`, before };
  s.migrations = [...(s.migrations ?? []), trace];
  return { settings: s, applied: [trace] };
}
