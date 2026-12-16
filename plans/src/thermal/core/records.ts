// Étude thermique — verdicts et enregistrements de calcul. Réutilise le CalcRecord de l'étude structure (même
// impression dans les rapports) ; seuils propres au thermique : η = valeur / objectif (U, ψ…) ou objectif / valeur (R).
import type { CalcRecord, Verdict } from '../../structure/core/records';
import { worstVerdict } from '../../structure/core/records';

export type { CalcRecord, Verdict };
export { worstVerdict };

export const VERDICT_LABEL: Record<Verdict, string> = { ok: '✅ atteint', limit: '⚠️ limite', fail: '❌ pas atteint', incomplete: '⛔ incomplet' };

/** Marge sous laquelle un objectif atteint est signalé « limite » (spec § 10 : à moins de 5 %). */
export const LIMIT_MARGIN = 0.05;

/**
 * η ≤ 0,95 : atteint ; ≤ 1 : limite ; au-delà : pas atteint. Une donnée « à vérifier » plafonne à « limite »,
 * une donnée manquante donne « incomplet » (jamais « atteint » sans toutes les données).
 */
export function thermalVerdict(eta: number | undefined, quality: 'ok' | 'suggested' | 'incomplete' = 'ok'): Verdict {
  if (quality === 'incomplete' || eta === undefined || !Number.isFinite(eta)) return 'incomplete';
  // seuils sur le nombre non arrondi (lot 1) : la tolérance n'absorbe que l'erreur d'arrondi des flottants
  // (0,19 / 0,20 = 0,9499999999999998), jamais une valeur réellement au-dessus (0,950001 = limite, 1,000001 = dépassé)
  let v: Verdict = eta <= 1 - LIMIT_MARGIN + 1e-12 ? 'ok' : eta <= 1 + 1e-12 ? 'limit' : 'fail';
  if (quality === 'suggested' && v === 'ok') v = 'limit';
  return v;
}

/** Nombre à la française pour les formules (« 0,035 »). */
export function num(v: number, d = 3): string {
  if (!Number.isFinite(v)) return '∞';
  let s = v.toFixed(d);
  if (s.includes('.')) s = s.replace(/\.?0+$/, '');
  return s.replace('.', ',').replace('-', '−');
}
