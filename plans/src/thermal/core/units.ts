// Étude thermique — unités. La géométrie arrive en mm ; tout le calcul se fait en m, W, K. Fonctions pures.
import { fmtNumber } from '../../structure/core/units';

export { fmtNumber };

/** mm → m */
export const mm = (v: number) => v / 1000;

/** « 0,18 W/m²K » */
export const fmtU = (u: number, d = 3) => `${fmtNumber(u, d)} W/m²K`;
/** « 5,56 m²K/W » */
export const fmtR = (r: number, d = 2) => `${fmtNumber(r, d)} m²K/W`;
/** « 0,73 W/mK » */
export const fmtPsi = (p: number, d = 3) => `${fmtNumber(p, d)} W/mK`;
/** « 0,035 W/mK » */
export const fmtLambda = (l: number) => `${fmtNumber(l, l < 0.1 ? 3 : l < 1 ? 2 : l < 10 ? 2 : 0)} W/mK`;
/** « 12,5 °C » */
export const fmtTemp = (t: number, d = 1) => `${fmtNumber(t, d)} °C`;

/** Point de rosée (°C) de l'air à θ (°C) et humidité relative φ (0–1) : formule de Magnus (EN ISO 13788 annexe E). */
export function dewPoint(theta: number, phi: number): number {
  // pression de vapeur saturante (Pa) : 610,5 exp(17,269 θ / (237,3 + θ)) au-dessus de 0 °C
  const p = phi * 610.5 * Math.exp((17.269 * theta) / (237.3 + theta));
  const r = Math.log(p / 610.5);
  return (237.3 * r) / (17.269 - r);
}
