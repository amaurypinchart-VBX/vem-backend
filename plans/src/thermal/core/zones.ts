// Usages des locaux, conditions intérieures par défaut et contrôle de moisissure / condensation (spec § 5.2, § 7.1).
// Valeurs « de base » demandées par A. Pinchart (30.11.2026 : « prends une valeur logique, estimée de base dans des
// rapports normaux, puis on change s'il faut ») : températures des catégories d'ouvrage de SIA 380/1, classes
// d'humidité intérieure d'EN ISO 13788 annexe A — saisies sans relecture des textes, donc « à confirmer ». Pur.
import { dewPoint } from './units';
import type { MoistureResult, ZoneMoisture } from './moisture';
import { indoorHumidity } from './moisture';

export type UseKey = 'bureau' | 'vestiaire' | 'douche' | 'sport' | 'reunion' | 'couloir' | 'stockage' | 'technique' | 'autre';

export interface ZoneUse {
  key: UseKey;
  label: string;
  /** température intérieure de calcul (°C) */
  theta: number;
  /** humidité relative intérieure de calcul (0–1) */
  rh: number;
  /** classe d'humidité intérieure (EN ISO 13788 annexe A) */
  humidityClass: 1 | 2 | 3 | 4 | 5;
}

export const USE_SOURCE =
  'Valeurs de base : température standard de la catégorie SIA 380/1 (bureaux, locaux de réunion 20 °C, couloirs / circulations à la température de la catégorie du bâtiment, 20 °C pour des bureaux, installations sportives 18 °C, dépôts 15 °C), humidité relative moyenne du mois froid (locaux humides ventilés : 55–60 %), classe d’humidité EN ISO 13788 annexe A — à confirmer sur les textes';

export const ZONE_USES: ZoneUse[] = [
  { key: 'bureau', label: 'Bureau / accueil', theta: 20, rh: 0.5, humidityClass: 3 },
  { key: 'reunion', label: 'Salle de réunion / lounge', theta: 20, rh: 0.5, humidityClass: 3 },
  { key: 'couloir', label: 'Couloir / circulation', theta: 20, rh: 0.5, humidityClass: 3 },
  { key: 'vestiaire', label: 'Vestiaire', theta: 22, rh: 0.55, humidityClass: 4 },
  { key: 'douche', label: 'Douches / sanitaires', theta: 22, rh: 0.6, humidityClass: 4 },
  { key: 'sport', label: 'Salle de sport / force', theta: 18, rh: 0.55, humidityClass: 4 },
  { key: 'stockage', label: 'Stockage', theta: 15, rh: 0.5, humidityClass: 2 },
  { key: 'technique', label: 'Local technique', theta: 15, rh: 0.5, humidityClass: 2 },
  { key: 'autre', label: 'Autre', theta: 20, rh: 0.5, humidityClass: 3 },
];
export const useOf = (k: UseKey | undefined) => ZONE_USES.find((u) => u.key === k) ?? ZONE_USES[0];

export interface ZoneSetting {
  use: UseKey;
  heated: boolean;
  /** valeurs saisies à la place de celles de l'usage */
  theta?: number;
  rh?: number;
  /**
   * humidité calculée d'après l'occupation, la ventilation et les sources (T14) : remplace l'humidité de l'usage
   * quand `rh` n'est pas saisie
   */
  moisture?: ZoneMoisture;
}

export interface Climate {
  place: string;
  /** température extérieure de calcul (°C) : condensation, températures de surface affichées */
  thetaE: number;
  /** température extérieure moyenne du mois le plus froid (°C) : critère de moisissure (EN ISO 13788) */
  thetaEMould?: number;
  /** humidité relative extérieure (0–1) */
  rhE: number;
  source: string;
  /**
   * climat mensuel du lieu (janvier → décembre : température moyenne °C, humidité relative 0–1), saisi depuis une source
   * (MétéoSuisse, SIA 2028…) — pour la condensation dans les parois mois par mois (EN ISO 13788 § 7) ; absent = calcul
   * aux seules conditions de calcul
   */
  months?: Array<{ theta: number; rh: number }>;
  monthsSource?: string;
  /**
   * les 12 mois viennent de la recherche automatique du lieu (NASA POWER, lieu par OpenStreetMap) : lieu cherché, point,
   * altitude de la maille, période des moyennes. Absent = mois saisis à la main (jamais remplacés automatiquement).
   */
  monthsAuto?: ClimateAuto;
}

/** Climat mensuel trouvé par la recherche du lieu (voir `core/climateSearch.ts`). */
export interface ClimateAuto {
  place: string;
  found?: string;
  lat: number;
  lon: number;
  elevation?: number;
  period?: string;
  /** date de la recherche (ISO) */
  at: string;
  /** version de la recherche (2 = pays écrit dans le lieu pris en compte, communes d'abord) */
  v?: number;
}

export const DEFAULT_CLIMATE: Climate = {
  place: 'Berne (CH)',
  thetaE: -8,
  thetaEMould: 0,
  rhE: 0.8,
  source: 'θe −8 °C : exemple du pré-calcul de Berne (spec § 3.4) ; mois le plus froid 0 °C : valeur d’attente — à confirmer sur SIA 2028 / MétéoSuisse',
};

/** Conditions intérieures d'une box (usage + valeurs saisies). */
export function zoneConditions(z: ZoneSetting | undefined, climate?: Pick<Climate, 'thetaE' | 'thetaEMould' | 'rhE'>): { theta: number; rh: number; label: string; use: UseKey; moisture?: MoistureResult } {
  const u = useOf(z?.use);
  const theta = z?.theta ?? u.theta;
  if (z?.rh === undefined && z?.moisture && climate) {
    // humidité du mois froid (moisissure) : l'air extérieur le plus sec en eau est aussi le plus froid
    const m = indoorHumidity(z.moisture, theta, { theta: climate.thetaEMould ?? climate.thetaE, rh: climate.rhE });
    return { theta, rh: m.rh, label: u.label, use: u.key, moisture: m };
  }
  return { theta, rh: z?.rh ?? u.rh, label: u.label, use: u.key };
}

/** Pression de vapeur saturante (Pa), formule de Magnus (EN ISO 13788 annexe E). */
export function psat(theta: number): number {
  return theta >= 0 ? 610.5 * Math.exp((17.269 * theta) / (237.3 + theta)) : 610.5 * Math.exp((21.875 * theta) / (265.5 + theta));
}

/** Température de surface la plus basse sans moisissure : humidité de surface ≤ 80 % (EN ISO 13788 § 5). */
export function thetaSiMould(theta: number, rh: number): number {
  const pv = rh * psat(theta);
  // psat(θs) = pv / 0,8 → inversion de Magnus (au-dessus de 0 °C)
  const r = Math.log(pv / 0.8 / 610.5);
  return (237.3 * r) / (17.269 - r);
}

/**
 * Facteur de température minimal : moisissure (humidité de surface ≤ 80 %, avec la moyenne du mois le plus froid,
 * EN ISO 13788 § 5) et condensation (point de rosée, avec la température extérieure de calcul).
 */
export function fRsiMin(theta: number, rh: number, thetaE: number, thetaEMould = thetaE) {
  const tMould = thetaSiMould(theta, rh);
  const tDew = dewPoint(theta, rh);
  return { fMould: (tMould - thetaEMould) / (theta - thetaEMould), fDew: (tDew - thetaE) / (theta - thetaE), tMould, tDew };
}
