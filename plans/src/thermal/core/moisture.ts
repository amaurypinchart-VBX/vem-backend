// Humidité intérieure calculée (T14) : au lieu d'une humidité fixe par usage, l'humidité d'une box d'après ce qui
// l'humidifie (personnes, douches, cuisine, chauffage d'appoint au gaz sans évacuation) et ce qui la ventile
// (EN ISO 13788 annexe A : Δv = G / (n·V)). Analyse du 01.12.2026 : 15 personnes dans une box de 41 m³ avec 2 volumes
// par heure ⇒ 96 % d'humidité ; avec 30 m³/h par personne ⇒ 36 %. Les productions par défaut sont des valeurs
// courantes, à confirmer et modifiables. Pur.
import type { CalcRecord } from '../../structure/core/records';
import { psat } from './zones';

export interface ZoneMoisture {
  /** personnes présentes (pendant l'occupation) */
  persons?: number;
  /** eau dégagée par personne (g/h) ; défaut PERSON_G_H */
  gPerPerson?: number;
  /** air neuf : m³/h par personne, ou débit total (m³/h), ou renouvellements par heure */
  perPerson?: number;
  airflow?: number;
  ach?: number;
  /** volume de la box (m³) ; défaut = Viewbox 5 900 */
  volume?: number;
  /** autres sources (g/h) : douches, cuisine, plantes… */
  otherGh?: number;
  /** chauffage d'appoint à combustion (kW) et combustible */
  gasKW?: number;
  fuel?: 'propane' | 'natural-gas';
  /** lot 6 : appareil raccordé à un conduit (fumées évacuées dehors, appareil étanche / ventouse) — la vapeur de
   *  combustion ne va pas dans le local ; absent / false = combustion directe dans le local */
  gasFlue?: boolean;
  /** lot 6 : douches — nombre par jour et eau dégagée par douche (g, saisie avec sa source, jamais supposée) ;
   *  `hours` = heures d'occupation sur lesquelles on moyenne (défaut 24 : moyenne de la journée) */
  showers?: ShowerInput;
}

export interface ShowerInput {
  perDay: number;
  gPerShower?: number;
  source?: string;
  hours?: number;
}

/** Eau dégagée par une personne (g/h) : valeur courante pour une activité légère, à confirmer selon l'usage. */
export const PERSON_G_H = 70;
/** Volume intérieur d'une Viewbox 5 900 (5,9 × 2,5 × 2,79 m). */
export const VIEWBOX_VOLUME = 41.2;

/**
 * Eau produite par un chauffage à combustion sans évacuation (g/h par kW) : chimie de la combustion complète et
 * pouvoir calorifique inférieur — propane C3H8 + 5 O2 → 3 CO2 + 4 H2O : 72 / 44 = 1,64 kg d'eau par kg, PCI ≈ 46,4 MJ/kg ;
 * méthane CH4 + 2 O2 → CO2 + 2 H2O : 36 / 16 = 2,25 kg/kg, PCI ≈ 50,0 MJ/kg.
 */
export const COMBUSTION_G_PER_KWH = {
  propane: (3600 / 46.4e3) * 1636,
  'natural-gas': (3600 / 50.0e3) * 2250,
};

/** Teneur en eau de l'air (g/m³). */
export function vapourContent(theta: number, rh: number): number {
  return ((rh * psat(theta)) / (461.5 * (theta + 273.15))) * 1000;
}

export interface MoistureResult {
  /** production (g/h) */
  G: number;
  /** débit d'air neuf (m³/h) */
  Q: number;
  /** supplément d'humidité (g/m³) */
  dv: number;
  /** humidité relative intérieure (0–1, plafonnée à 0,95) */
  rh: number;
  /** au-delà de 0,95 avant plafond (saturation) */
  saturated: boolean;
  volume: number;
  alerts: Array<'no-ventilation' | 'gas-heater' | 'humid' | 'saturated'>;
  record: CalcRecord;
  /** lot 6 : eau des douches (g/h, moyenne) et données manquantes / remarques */
  showerGh: number;
  missing: string[];
  notes: string[];
}

/** Limites de la méthode (humidité intérieure par bilan de vapeur moyen). */
export const MOISTURE_METHOD_LIMITS =
  'bilan de vapeur moyen en régime permanent (EN ISO 13788 annexe A) : pas de pointes (après les douches, à l’ouverture des portes), pas d’inertie hygroscopique des matériaux, air supposé bien mélangé — une douche se ventile à part, sa ventilation se dimensionne à part';

const fmt = (v: number, d = 1) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/ /g, ' ');

/** Humidité intérieure d'une box occupée, pour l'extérieur donné (température, humidité relative). */
export function indoorHumidity(m: ZoneMoisture, thetaI: number, outside: { theta: number; rh: number }): MoistureResult {
  const volume = m.volume && m.volume > 0 ? m.volume : VIEWBOX_VOLUME;
  const persons = Math.max(0, m.persons ?? 0);
  const gp = m.gPerPerson ?? PERSON_G_H;
  const gasKW = Math.max(0, m.gasKW ?? 0);
  // lot 6 : un appareil raccordé à un conduit rejette sa vapeur dehors avec les fumées
  const gas = m.gasFlue ? 0 : gasKW * COMBUSTION_G_PER_KWH[m.fuel ?? 'propane'];
  const missing: string[] = [];
  const notes: string[] = [];
  if (gasKW > 0 && m.gasFlue) notes.push(`chauffage à combustion de ${fmt(gasKW, 1)} kW raccordé à un conduit : vapeur de combustion évacuée avec les fumées, non comptée dans le local — à confirmer (appareil étanche ou raccordé, conduit en état)`);
  // lot 6 : douches — eau par douche saisie avec sa source, sinon manquante (jamais supposée)
  let showerGh = 0;
  const sh = m.showers;
  if (sh && sh.perDay > 0) {
    if (!(sh.gPerShower !== undefined && sh.gPerShower > 0)) missing.push('douches : eau dégagée par douche à saisir (g par douche, avec sa source) — jamais supposée');
    else {
      const hours = sh.hours && sh.hours > 0 && sh.hours <= 24 ? sh.hours : 24;
      showerGh = (sh.perDay * sh.gPerShower) / hours;
      if (!sh.source) notes.push('douches : source de l’eau dégagée par douche à noter');
      notes.push(`douches : ${fmt(sh.perDay, 0)} par jour × ${fmt(sh.gPerShower, 0)} g moyennés sur ${fmt(hours, 0)} h = ${fmt(showerGh, 0)} g/h (moyenne ; les pointes après les douches ne sont pas couvertes)`);
    }
  }
  const G = persons * gp + Math.max(0, m.otherGh ?? 0) + gas + showerGh;
  const Q = m.airflow ?? (m.perPerson !== undefined ? m.perPerson * persons : m.ach !== undefined ? m.ach * volume : 0);
  const ve = vapourContent(outside.theta, outside.rh);
  const alerts: MoistureResult['alerts'] = [];
  if (G > 0 && !(Q > 0)) alerts.push('no-ventilation');
  if (gas > 0) alerts.push('gas-heater');
  const dv = Q > 0 ? G / Q : G > 0 ? Infinity : 0;
  const vi = ve + dv;
  const raw = vi / vapourContent(thetaI, 1);
  const saturated = raw > 0.95;
  const rh = Math.min(0.95, raw);
  if (saturated) alerts.push('saturated');
  else if (rh >= 0.6) alerts.push('humid');
  return {
    G,
    Q,
    dv,
    rh,
    saturated,
    volume,
    alerts,
    record: {
      key: 'thermal.moisture',
      title: 'Humidité intérieure calculée',
      clause: 'EN ISO 13788:2012 annexe A (Δv = G / (n·V))',
      formula: 'v_i = v_e + G / Q ; φ_i = v_i / v_sat(θi)',
      withValues: `G = ${fmt(persons, 0)} × ${fmt(gp, 0)}${m.otherGh ? ` + ${fmt(m.otherGh, 0)}` : ''}${showerGh ? ` + ${fmt(showerGh, 0)} (douches)` : ''}${gas ? ` + ${fmt(gas, 0)} (combustion)` : ''} = ${fmt(G, 0)} g/h ; Q = ${fmt(Q, 0)} m³/h ; v_e = ${fmt(ve, 1)} g/m³ ; v_i = ${Number.isFinite(vi) ? fmt(vi, 1) : '∞'} g/m³ ; φ_i = ${Number.isFinite(raw) ? fmt(raw * 100, 0) : '∞'} %`,
      result: rh,
    },
    showerGh,
    missing,
    notes,
  };
}
