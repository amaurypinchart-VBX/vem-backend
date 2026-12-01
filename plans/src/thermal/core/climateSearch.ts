// Climat mensuel du lieu de l'étude cherché automatiquement (A. Pinchart 01.12.2026 : « n'invente pas, mais va faire
// une recherche à chaque fois quand on change de lieu, sur des sites de moyennes ») : le serveur VEM interroge
// OpenStreetMap (Nominatim) pour le lieu et NASA POWER pour les moyennes mensuelles (T2M, RH2M) — aucune valeur ne
// vient de l'IA. Ici, la logique pure : quand chercher, comment remplir l'étude sans jamais écraser des mois saisis.
import type { Climate, ClimateAuto } from './zones';

/** Réponse de POST /thermal/climate (src/services/thermalClimate.ts). */
export interface ClimateSearchAnswer {
  place: string;
  found?: string;
  lat: number;
  lon: number;
  elevation?: number;
  months: Array<{ theta: number; rh: number }>;
  annual?: { theta: number; rh: number };
  period?: string;
  source: string;
  url: string;
}

export const placeKey = (place: string) => place.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Version de la recherche du lieu : 2 depuis le 01.12.2026 (« Berne (CH) » trouvait une église du Minnesota : le pays
 * écrit dans le lieu n'était pas pris en compte). Un climat trouvé par une version plus ancienne est recherché à nouveau.
 */
export const CLIMATE_SEARCH_VERSION = 2;

/** Les 12 mois sont remplis (températures et humidités). */
export const monthsComplete = (c: Pick<Climate, 'months'>) => !!c.months && c.months.length === 12 && c.months.every((m) => Number.isFinite(m?.theta) && Number.isFinite(m?.rh));

/** Des mois ont été saisis à la main (au moins une valeur) : la recherche automatique ne les remplace pas. */
export const monthsTyped = (c: Pick<Climate, 'months' | 'monthsAuto'>) => !c.monthsAuto && !!c.months?.some((m) => Number.isFinite(m?.theta) || Number.isFinite(m?.rh));

/**
 * Faut-il chercher le climat du lieu ? Oui quand il y a un lieu et que les mois sont vides, ou qu'ils viennent d'une
 * recherche faite pour un autre lieu. Jamais quand des mois ont été saisis à la main.
 */
export function needsClimateSearch(c: Pick<Climate, 'place' | 'months' | 'monthsAuto'>): boolean {
  const place = placeKey(c.place ?? '');
  if (place.length < 2) return false;
  if (monthsTyped(c)) return false;
  if (!c.monthsAuto) return true;
  if ((c.monthsAuto.v ?? 1) < CLIMATE_SEARCH_VERSION) return true;
  return placeKey(c.monthsAuto.place) !== place;
}

/** Remplit le climat mensuel de l'étude avec la réponse (le lieu de l'étude ne change pas). */
export function applyClimateSearch(c: Climate, a: ClimateSearchAnswer, at: string): Climate {
  const auto: ClimateAuto = { place: c.place, ...(a.found ? { found: a.found } : {}), lat: a.lat, lon: a.lon, ...(a.elevation !== undefined ? { elevation: a.elevation } : {}), ...(a.period ? { period: a.period } : {}), at, v: CLIMATE_SEARCH_VERSION };
  return { ...c, months: a.months.map((m) => ({ theta: m.theta, rh: m.rh })), monthsSource: a.source, monthsAuto: auto };
}

/** Mois le plus froid du climat mensuel (moyenne, °C) — sert au critère de moisissure. */
export function coldestMonth(c: Pick<Climate, 'months'>): { month: number; theta: number } | null {
  if (!monthsComplete(c)) return null;
  let best = 0;
  c.months!.forEach((m, i) => {
    if (m.theta < c.months![best].theta) best = i;
  });
  return { month: best, theta: c.months![best].theta };
}
