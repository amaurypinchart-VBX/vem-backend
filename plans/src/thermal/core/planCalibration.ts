// Plan de fond calibré (lot 2, 16.12.2026) : un plan PDF ou une image est posé sous le dessin ; deux clics sur une
// cote connue donnent l'échelle (mm par unité de l'image) ; les clics suivants tracent le contour d'un niveau, en mm,
// origine au premier point, y vers le haut. Les côtés presque horizontaux / verticaux peuvent être redressés. Pur.
import type { P2 } from './genericBuilding';

export interface Calibration {
  a: P2;
  b: P2;
  /** longueur réelle de la cote (mm) */
  realMm: number;
  /** mm par unité de l'image */
  mmPerUnit: number;
}

export function calibrate(a: P2, b: P2, realMm: number): Calibration {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!(d > 1e-9)) throw new Error('les deux points de la cote sont confondus');
  if (!(realMm > 0) || !Number.isFinite(realMm)) throw new Error('longueur réelle de la cote à donner (> 0)');
  return { a, b, realMm, mmPerUnit: realMm / d };
}

/** Points cliqués (unités de l'image, y vers le bas) → contour en mm (origine au premier point, y vers le haut), arrondi au mm. */
export function outlineFromClicks(clicks: P2[], cal: Calibration): P2[] {
  if (!clicks.length) return [];
  const [x0, y0] = clicks[0];
  // + 0 : pas de « −0 » dans les contours enregistrés
  return clicks.map(([x, y]) => [Math.round((x - x0) * cal.mmPerUnit) + 0, Math.round((y0 - y) * cal.mmPerUnit) + 0] as P2);
}

/**
 * Redresse les côtés à moins de `tolDeg` de l'horizontale ou de la verticale (le point d'arrivée prend la coordonnée
 * du point de départ) ; les autres restent tels quels. Le contour reste fermé sur le premier point.
 */
export function snapOrtho(pts: P2[], tolDeg = 3): P2[] {
  const out = pts.map((p) => [p[0], p[1]] as P2);
  const tol = Math.tan((tolDeg * Math.PI) / 180);
  for (let i = 1; i < out.length; i++) {
    const [px, py] = out[i - 1];
    const [x, y] = out[i];
    const dx = x - px;
    const dy = y - py;
    if (Math.abs(dx) > 0 && Math.abs(dy) <= Math.abs(dx) * tol) out[i] = [x, py];
    else if (Math.abs(dy) > 0 && Math.abs(dx) <= Math.abs(dy) * tol) out[i] = [px, y];
  }
  return out;
}

/** Longueur réelle (mm) entre deux points de l'image une fois calibrée (contrôle d'une autre cote). */
export function measure(a: P2, b: P2, cal: Calibration): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]) * cal.mmPerUnit;
}
