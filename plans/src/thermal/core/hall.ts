// Hall / tente Spantech paramétrique (lot 5, 17.12.2026) : longueur, portée, hauteur à l'égout, hauteur du faîtage
// au-dessus de l'égout, toiture à deux pans ou à un pan, bandes translucides par pan. Donne les surfaces (pans nets
// de leurs bandes, longs pans de mur, pignons, sol) et les longueurs de raccords. Un hall garde son identité (« H1 »)
// à côté des niveaux et des box d'un projet mixte. Pur.
import type { GenericFloorKind, P2 } from './genericBuilding';
import type { OpeningIssue } from './faceRegister';
import type { UseKey } from './zones';

export interface HallStrip {
  id: string;
  name?: string;
  /** mm, dans le sens de la pente */
  width: number;
  /** mm, le long du faîtage */
  length: number;
  /** U de la bande (fiche du produit) ; absent = à saisir */
  U?: number;
  source?: string;
}

export interface HallSlope {
  /** paroi type du pan (absent = celle du hall) */
  construction?: string;
  strips?: HallStrip[];
}

export interface HallParams {
  id: string;
  name: string;
  /** mm */
  length: number;
  span: number;
  /** hauteur à l'égout (mm) */
  eaves: number;
  /** hauteur du faîtage au-dessus de l'égout (mm) ; un pan : différence entre les deux égouts */
  rise: number;
  roof: 'two' | 'mono';
  roofConstruction: string;
  /** pan A (et pan B pour deux pans) */
  slopes: HallSlope[];
  walls: { long: string; gable?: string };
  /** plancher bas du hall : mêmes données que celui d'un bâtiment saisi (λ du sol, b, vide sanitaire), jamais supposées */
  floor: { kind: GenericFloorKind; construction: string; lambdaGround?: number; lambdaGroundSource?: string; b?: number; bSource?: string; h?: number; eps?: number; skirtUw?: number };
  use?: UseKey;
  /** azimut de la normale extérieure du long pan A (°, 0 = N, 90 = E) ; absent = orientation non saisie */
  azimuth?: number;
  /** position en plan (mm), pour le dessin seulement */
  at?: P2;
}

export interface HallFace {
  id: string;
  element: 'wall' | 'roof' | 'floor' | 'window';
  /** m² */
  area: number;
  construction?: string;
  label: string;
  /** bandes translucides : U saisi */
  U?: number;
  strip?: boolean;
  slope?: number;
}

export interface HallGeometry {
  /** largeur d'un pan dans le sens de la pente (m) */
  slopeWidth: number;
  faces: HallFace[];
  /** m */
  lengths: { eaves: number; rake: number; ridge: number; corners: number; base: number; stripEdges: number };
  /** m², m, m³ */
  floorArea: number;
  perimeter: number;
  volume: number;
  refused: OpeningIssue[];
  warnings: string[];
}

const EPS = 1e-6;

/** Géométrie d'un hall (dimensions extérieures). */
export function hallGeometry(h: HallParams): HallGeometry {
  const L = h.length / 1000;
  const S = h.span / 1000;
  const E = h.eaves / 1000;
  const R = Math.max(0, h.rise / 1000);
  const warnings: string[] = [];
  const refused: OpeningIssue[] = [];
  if (!(L > 0 && S > 0 && E > 0)) warnings.push(`${h.name || h.id} : longueur, portée et hauteur à l'égout à donner`);
  const two = h.roof === 'two';
  const w = two ? Math.hypot(S / 2, R) : Math.hypot(S, R);
  const faces: HallFace[] = [];
  const nSlopes = two ? 2 : 1;
  let stripEdges = 0;
  for (let k = 0; k < nSlopes; k++) {
    const sl = h.slopes[k] ?? {};
    const gross = L * w;
    let used = 0;
    const tag = String.fromCharCode(65 + k);
    for (const st of sl.strips ?? []) {
      const a = (st.width / 1000) * (st.length / 1000);
      if (!(st.width > 0 && st.length > 0)) {
        refused.push({ id: st.id, kind: 'out-of-support', text: `${st.id} : dimensions de la bande à donner` });
        continue;
      }
      if (st.width / 1000 > w + EPS || st.length / 1000 > L + EPS || used + a > gross + EPS) {
        refused.push({ id: st.id, kind: 'out-of-support', text: `${st.id} : bande plus grande que le pan ${tag} (${(w).toFixed(2)} × ${L.toFixed(2)} m)` });
        continue;
      }
      used += a;
      stripEdges += 2 * (st.width / 1000 + st.length / 1000);
      faces.push({ id: `${h.id}:pan-${tag}:${st.id}`, element: 'window', area: a, label: `${h.name} — bande ${st.name || st.id} (pan ${tag})`, ...(st.U !== undefined ? { U: st.U } : {}), strip: true, slope: k });
    }
    faces.push({ id: `${h.id}:pan-${tag}`, element: 'roof', area: gross - used, construction: sl.construction ?? h.roofConstruction, label: `${h.name} — pan ${tag}`, slope: k });
  }
  const gableC = h.walls.gable ?? h.walls.long;
  if (two) {
    faces.push({ id: `${h.id}:long-A`, element: 'wall', area: L * E, construction: h.walls.long, label: `${h.name} — long pan A` });
    faces.push({ id: `${h.id}:long-B`, element: 'wall', area: L * E, construction: h.walls.long, label: `${h.name} — long pan B` });
  } else {
    faces.push({ id: `${h.id}:long-A`, element: 'wall', area: L * E, construction: h.walls.long, label: `${h.name} — long pan A (égout bas)` });
    faces.push({ id: `${h.id}:long-B`, element: 'wall', area: L * (E + R), construction: h.walls.long, label: `${h.name} — long pan B (égout haut)` });
  }
  const gable = S * E + (S * R) / 2;
  faces.push({ id: `${h.id}:pignon-A`, element: 'wall', area: gable, construction: gableC, label: `${h.name} — pignon A` });
  faces.push({ id: `${h.id}:pignon-B`, element: 'wall', area: gable, construction: gableC, label: `${h.name} — pignon B` });
  faces.push({ id: `${h.id}:sol`, element: 'floor', area: L * S, construction: h.floor.construction, label: `${h.name} — sol` });
  return {
    slopeWidth: w,
    faces,
    lengths: {
      eaves: 2 * L,
      rake: 2 * (two ? 2 * w : w),
      ridge: two ? L : 0,
      corners: two ? 4 * E : 2 * E + 2 * (E + R),
      base: 2 * (L + S),
      stripEdges,
    },
    floorArea: L * S,
    perimeter: 2 * (L + S),
    volume: L * S * (E + R / 2),
    refused,
    warnings,
  };
}

/** Hall d'exemple (essai du lot 5) : deux pans, L 20 m, portée 10 m, faîtage 3 m au-dessus de l'égout à 4 m. */
export function exampleHall(id = 'H1', walls = 'SYS-MUR-METAL-STUD-C100', roof = 'SYS-TOIT-BAC-ACIER-PIR140', floor = 'SYS-PLANCHER-TP-XPS100'): HallParams {
  return { id, name: `Hall ${id}`, length: 20000, span: 10000, eaves: 4000, rise: 3000, roof: 'two', roofConstruction: roof, slopes: [{}, {}], walls: { long: walls }, floor: { kind: 'ground', construction: floor }, use: 'sport' };
}
