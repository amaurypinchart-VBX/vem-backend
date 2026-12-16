// Registre des faces de l'enveloppe (lot 2, 16.12.2026) : pour chaque face, surface brute, baies, surface nette,
// ce qu'il y a derrière, facteur b et sa justification, source de la géométrie et état des baies. Règles :
// - une face n'a qu'un seul côté adjacent (pas de double affectation) ;
// - contre un bâtiment chauffé à la même consigne : b = 0, aucune perte vers l'extérieur, hors surface de référence ;
// - « aucune baie confirmée » ≠ « baies non renseignées » (la seconde est « à qualifier ») ;
// - une baie qui déborde de son mur ou en chevauche une autre est refusée (pas soustraite, pas comptée).
// Pur.
import type { Adjacent } from './contributions';

/** reconnue = lue dans le modèle (DAE + manifeste) ; saisie = cotes saisies ou plan calibré ; supposée fermée = rien
 * dans le modèle, fermée par la paroi de l'étude ; à qualifier = une donnée manque (baies non renseignées, b absent). */
export type FaceSource = 'reconnue' | 'saisie' | 'supposee-fermee' | 'a-qualifier';
/** model = baies lues dans le modèle ; entered = baies saisies ; confirmed-zero = « aucune baie » confirmé ; not-entered = rien */
export type OpeningsState = 'model' | 'entered' | 'confirmed-zero' | 'not-entered';

export interface FaceRow {
  id: string;
  level?: number;
  element: 'wall' | 'roof' | 'floor';
  label: string;
  /** m² */
  gross: number;
  openings: number;
  net: number;
  adjacent: Adjacent;
  b: number;
  bSource?: string;
  /** hors surface de référence (contre un bâtiment chauffé) */
  party: boolean;
  source: FaceSource;
  openingsState: OpeningsState;
  /** b manquant (local non chauffé sans b) */
  bMissing?: boolean;
}

/** Côté adjacent d'un mur saisi (un seul par face). */
export type GenericAdjacent =
  | { kind: 'exterieur' }
  | { kind: 'local-non-chauffe'; b?: number; source?: string }
  | { kind: 'batiment-chauffe'; theta?: number; source?: string };

/**
 * Facteur b d'une face. Bâtiment chauffé : b = (θi − θvoisin) / (θi − θe), 0 si le voisin est au moins aussi chaud
 * (même consigne ⇒ 0) ; sans θ du voisin ⇒ 0 (perte non comptée) et à vérifier. Local non chauffé : b saisi, sinon
 * manquant (jamais supposé).
 */
export function adjacentB(adj: GenericAdjacent | undefined, thetaI: number, thetaE: number): { b: number; party: boolean; source?: string; missing?: boolean; verify?: string } {
  if (!adj || adj.kind === 'exterieur') return { b: 1, party: false };
  if (adj.kind === 'local-non-chauffe') {
    if (adj.b === undefined || !Number.isFinite(adj.b) || adj.b < 0 || adj.b > 1) return { b: 1, party: false, missing: true, source: 'b du local non chauffé à saisir (EN ISO 13789 § 6.5)' };
    return { b: adj.b, party: false, source: adj.source ? `b saisi : ${adj.source}` : 'b saisi (source à noter)' };
  }
  if (adj.theta === undefined || !Number.isFinite(adj.theta)) return { b: 0, party: true, source: 'bâtiment chauffé, température non donnée : perte non comptée', verify: 'température du bâtiment voisin à donner' };
  const d = thetaI - thetaE;
  const b = d > 0 ? Math.max(0, Math.min(1, (thetaI - adj.theta) / d)) : 0;
  return { b, party: true, source: b === 0 ? `bâtiment chauffé à ${adj.theta} °C (même consigne ou plus chaud) : aucune perte vers l’extérieur` : `bâtiment chauffé à ${adj.theta} °C : b = (θi − θvoisin) / (θi − θe)` };
}

export interface PlacedOpening {
  id: string;
  /** mm depuis le début du côté (absent = position non donnée) */
  x?: number;
  /** allège (mm depuis le plancher) ; absent = non donnée */
  y?: number;
  w: number;
  h: number;
  count: number;
}

export interface OpeningIssue {
  id: string;
  kind: 'out-of-support' | 'overlap' | 'overflow';
  text: string;
}

const EPS = 1e-6;

/**
 * Contrôle des baies d'un mur L × H (mm). Une baie répétée (count) occupe n × w côte à côte à partir de x.
 * Sans position : seule la place totale est vérifiée (Σ aires ≤ mur, chaque baie ≤ L et ≤ H).
 * Renvoie les baies refusées (la première venue garde sa place).
 */
export function checkOpenings(L: number, H: number, ops: PlacedOpening[]): OpeningIssue[] {
  const issues: OpeningIssue[] = [];
  const kept: Array<{ id: string; x0: number; x1: number; y0: number; y1: number }> = [];
  let used = 0;
  for (const o of ops) {
    const n = Math.max(1, Math.round(o.count));
    const w = o.w * n;
    if (w > L + EPS || o.h > H + EPS) {
      issues.push({ id: o.id, kind: 'out-of-support', text: `${o.id} : ${w > L + EPS ? `${w} mm de large pour un mur de ${Math.round(L)} mm` : `${o.h} mm de haut pour un mur de ${Math.round(H)} mm`}` });
      continue;
    }
    if (o.x !== undefined || o.y !== undefined) {
      const x0 = o.x ?? 0;
      const y0 = o.y ?? 0;
      if (x0 < -EPS || y0 < -EPS || x0 + w > L + EPS || y0 + o.h > H + EPS) {
        issues.push({ id: o.id, kind: 'out-of-support', text: `${o.id} : sort du mur (x ${x0} à ${x0 + w} mm sur ${Math.round(L)}, hauteur ${y0} à ${y0 + o.h} mm sur ${Math.round(H)})` });
        continue;
      }
      const hit = kept.find((k) => x0 < k.x1 - EPS && x0 + w > k.x0 + EPS && y0 < k.y1 - EPS && y0 + o.h > k.y0 + EPS);
      if (hit) {
        issues.push({ id: o.id, kind: 'overlap', text: `${o.id} : chevauche ${hit.id}` });
        continue;
      }
      kept.push({ id: o.id, x0, x1: x0 + w, y0, y1: y0 + o.h });
    }
    const a = w * o.h;
    if (used + a > L * H + EPS) {
      issues.push({ id: o.id, kind: 'overflow', text: `${o.id} : les baies du mur dépassent sa surface` });
      continue;
    }
    used += a;
  }
  return issues;
}

/** Totaux du registre : brut, baies, net, surface de référence (b > 0, hors mitoyen). */
export function registerTotals(rows: FaceRow[]): { gross: number; openings: number; net: number; reference: number; toQualify: number } {
  let gross = 0;
  let openings = 0;
  let net = 0;
  let reference = 0;
  for (const r of rows) {
    gross += r.gross;
    openings += r.openings;
    net += r.net;
    if (!r.party && r.b > 0) reference += r.gross;
  }
  return { gross, openings, net, reference, toQualify: rows.filter((r) => r.source === 'a-qualifier').length };
}

export const FACE_SOURCE_LABEL: Record<FaceSource, string> = { reconnue: 'reconnue (modèle)', saisie: 'saisie', 'supposee-fermee': 'supposée fermée', 'a-qualifier': 'à qualifier' };
export const OPENINGS_STATE_LABEL: Record<OpeningsState, string> = { model: 'lues dans le modèle', entered: 'saisies', 'confirmed-zero': 'aucune (confirmé)', 'not-entered': 'non renseignées' };

/**
 * Registre d'une étude Viewbox : une ligne par côté de box (mur + ses portes et vitrages lus dans le modèle), une par
 * partie de côté contre une box non chauffée, une par toiture et par plancher. Source : reconnue (modèle), saisie
 * (surface remplacée à la main), supposée fermée (partie de façade sans rien dans le modèle, fermée par la paroi).
 */
export function viewboxFaces(
  terms: Array<{ id: string; element: string; moduleId?: string; sideId?: string; area: number; b: number; party: boolean; unheatedBox?: boolean; entered?: boolean }>,
  facades: Array<{ id: string; parts: Array<{ kind: string }> }>,
  bSourceOf: (sideId?: string) => string | undefined = () => undefined,
): FaceRow[] {
  const rows = new Map<string, FaceRow>();
  const openSide = new Set(facades.filter((f) => f.parts.some((p) => p.kind === 'ouvert')).map((f) => f.id));
  const adjacentOf = (t: (typeof terms)[number]): Adjacent => (t.party ? 'batiment-chauffe' : t.unheatedBox || Math.abs(t.b - 1) > 1e-9 ? 'local-non-chauffe' : 'exterieur');
  for (const t of terms) {
    const opening = t.element === 'door' || t.element === 'glazing';
    const el: FaceRow['element'] = t.element === 'roof' ? 'roof' : t.element === 'floor' ? 'floor' : 'wall';
    const key = el === 'wall' ? `${t.sideId ?? t.id}${t.unheatedBox ? ':nc' : ''}` : t.id;
    let r = rows.get(key);
    if (!r) {
      const src: FaceSource = t.entered ? 'saisie' : el === 'wall' && t.sideId && openSide.has(t.sideId) ? 'supposee-fermee' : 'reconnue';
      const bs = t.unheatedBox ? 'contre une box non chauffée de l’installation' : bSourceOf(t.sideId);
      r = {
        id: key,
        element: el,
        label: el === 'wall' ? `${t.sideId ?? t.id}${t.unheatedBox ? ' (b)' : ''}` : (t.moduleId ?? t.id),
        gross: 0,
        openings: 0,
        net: 0,
        adjacent: adjacentOf(t),
        b: t.b,
        ...(bs && (t.b !== 1 || t.party) ? { bSource: bs } : {}),
        party: t.party,
        source: src,
        openingsState: 'model',
      };
      rows.set(key, r);
    }
    r.gross += t.area;
    if (opening) r.openings += t.area;
    else r.net += t.area;
  }
  return [...rows.values()];
}
