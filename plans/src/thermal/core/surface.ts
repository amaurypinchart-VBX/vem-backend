// Résistances superficielles et lames d'air — EN ISO 6946:2017 (§ 6.8, § 6.9, annexe D). Fonctions pures.
// Les formules sont celles de la norme ; les références de clause sont reprises dans les CalcRecords.

export type FlowDirection = 'up' | 'horizontal' | 'down';

/** Résistances superficielles conventionnelles (m²K/W), EN ISO 6946 tableau 7 (surfaces planes). */
export const RS = {
  si: { up: 0.1, horizontal: 0.13, down: 0.17 } as Record<FlowDirection, number>,
  se: 0.04,
};
export const RS_SOURCE = 'EN ISO 6946:2017 § 6.8, tableau 7';

/** Résistance superficielle intérieure pour le contrôle de condensation (EN ISO 13788 : 0,25 m²K/W, mobilier, angles). */
export const RSI_CONDENSATION = 0.25;
export const RSI_CONDENSATION_SOURCE = 'EN ISO 13788 / SIA 180 : Rsi = 0,25 m²K/W pour le facteur de température (à confirmer sur le texte)';

/** Sens du flux de chaleur (déperditions) selon l'élément : mur → horizontal, toiture → montant, plancher → descendant. */
export function flowOf(element: 'wall' | 'roof' | 'floor' | 'partition'): FlowDirection {
  return element === 'roof' ? 'up' : element === 'floor' ? 'down' : 'horizontal';
}

/** Constante de Stefan-Boltzmann (W/m²K⁴) */
const SIGMA = 5.67e-8;

/** hr0 = 4 σ Tm³ (EN ISO 6946 annexe D, Tm = 10 °C par défaut). */
export function hr0(tmCelsius = 10): number {
  const t = tmCelsius + 273.15;
  return 4 * SIGMA * t * t * t;
}

/** Coefficient de convection ha (W/m²K) d'une lame d'air d'épaisseur d (m), EN ISO 6946 annexe D (D.2). */
export function haOf(d: number, flow: FlowDirection): number {
  const cond = 0.025 / Math.max(d, 1e-6);
  if (flow === 'horizontal') return Math.max(1.25, cond);
  if (flow === 'up') return Math.max(1.95, cond);
  return Math.max(0.12 * Math.pow(Math.max(d, 1e-6), -0.44), cond);
}

/**
 * Lame d'air non ventilée (largeur ≥ 10 × épaisseur), EN ISO 6946 annexe D (D.2) :
 * R = 1 / (ha + E · hr0), E = 1 / (1/ε1 + 1/ε2 − 1). d en m.
 */
export function airLayerR(d: number, flow: FlowDirection, eps: [number, number] = [0.9, 0.9], tm = 10): number {
  if (d <= 0) return 0;
  const E = 1 / (1 / eps[0] + 1 / eps[1] - 1);
  return 1 / (haOf(d, flow) + E * hr0(tm));
}

/**
 * Petite cavité d'air fermée (largeur b < 10 × épaisseur d), EN ISO 6946 annexe D (D.4) :
 * R = 1 / (ha + hr0 / (1/ε1 + 1/ε2 − 2 + 2 / (1 + √(1 + d²/b²) − d/b))). d dans le sens du flux, b en travers (m).
 * Pour b → ∞ on retrouve la lame d'air (D.2).
 */
export function cavityR(d: number, b: number, flow: FlowDirection, eps: [number, number] = [0.9, 0.9], tm = 10): number {
  if (d <= 0) return 0;
  const r = b > 0 ? d / b : 0;
  const geo = 2 / (1 + Math.sqrt(1 + r * r) - r);
  return 1 / (haOf(d, flow) + hr0(tm) / (1 / eps[0] + 1 / eps[1] - 2 + geo));
}

/** Conductivité équivalente d'une cavité fermée (W/mK) : λ = d / R (sert au calcul numérique 2D). */
export function cavityLambda(d: number, b: number, flow: FlowDirection, eps: [number, number] = [0.9, 0.9]): number {
  const R = cavityR(d, b, flow, eps);
  return R > 0 ? d / R : 0.025;
}

/**
 * Lame d'air faiblement ventilée (500 < Av ≤ 1 500 mm²/m), EN ISO 6946 § 6.9.3 :
 * R_T = (1 500 − Av)/1 000 · R_T,u + (Av − 500)/1 000 · R_T,v.
 */
export function slightlyVentilatedRT(av: number, rtUnventilated: number, rtVentilated: number): number {
  const a = Math.min(1500, Math.max(500, av));
  return ((1500 - a) / 1000) * rtUnventilated + ((a - 500) / 1000) * rtVentilated;
}

/** Classe de ventilation d'une lame d'air d'après ses ouvertures (mm² par m ou par m²), EN ISO 6946 § 6.9. */
export function ventilationOf(av: number | undefined): 'unventilated' | 'slightly' | 'ventilated' {
  if (av === undefined || av <= 500) return 'unventilated';
  return av <= 1500 ? 'slightly' : 'ventilated';
}
