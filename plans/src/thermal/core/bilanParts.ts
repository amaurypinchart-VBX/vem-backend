// Bilan en trois parties (lot A, 16.12.2026, après le dossier G+P du permis de Berne) : les parois opaques, les ponts
// thermiques, les portes et vitrages — chacune avec sa part de H_T, ses U et les lignes de l'exigence qui la
// concernent — puis l'ensemble (U moyen, objectif interne). Le contrat de Berne demande U ≤ 0,20 paroi par paroi :
// un U moyen ponts compris ne se compare pas à cette exigence, et un bon U de paroi ne dit rien des ponts. Tiré du
// résultat de l'étude (écran, rapport, Excel lisent la même chose). Pur.
import type { RequirementRow } from './requirements';
import { partOfRequirementRow } from './requirements';
import type { BilanPartKey } from './requirements';
import type { Verdict } from './records';
import { worstVerdict } from './records';
import type { StudyResult } from './study';

export type { BilanPartKey };

export interface BilanItem {
  /** clé du poste (wall, wall:<type>, roof, floor, door, glazing, classe de pont, points3d, elements) */
  key: string;
  /** U (W/m²K), ψ (W/mK) ou χ moyen (W/K) */
  value?: number;
  /** m², m ou nombre de points */
  qty: number;
  unit?: 'pt';
  H?: number;
}

export interface BilanPart {
  key: Exclude<BilanPartKey, 'envelope'>;
  items: BilanItem[];
  /** W/K */
  H?: number;
  /** part de H_T */
  share?: number;
  /** m² (parois, portes et vitrages) */
  area?: number;
  /** parois / portes et vitrages : H / A ; ponts : ΔU = H / surface de référence (W/m²K) */
  U?: number;
  /** ponts : le plus grand ψ (W/mK) */
  worstPsi?: number;
  /** lignes de l'exigence réglée qui concernent cette partie */
  rows: RequirementRow[];
  /** absent = aucune exigence pour cette partie (information) */
  verdict?: Verdict;
}

export interface BilanEnvelope {
  H?: number;
  area: number;
  Umean?: number;
  target: number;
  targetVerdict: Verdict;
  /** parois contre un bâtiment chauffé : perte comptée dans H_T, surface hors du U moyen */
  party?: { H?: number; area: number };
  rows: RequirementRow[];
  verdict?: Verdict;
}

export interface Bilan {
  parts: BilanPart[];
  envelope: BilanEnvelope;
  basis: StudyResult['verdictBasis'];
  verdict: Verdict;
}

const OPAQUE = (k: string) => k === 'wall' || k.startsWith('wall:') || k === 'roof' || k === 'floor';
const OPENINGS = (k: string) => k === 'door' || k === 'glazing';
const sumH = (xs: Array<{ H?: number }>) => (xs.length && xs.every((x) => x.H !== undefined && Number.isFinite(x.H)) ? xs.reduce((s, x) => s + (x.H as number), 0) : xs.length ? undefined : 0);

export function bilanOf(r: StudyResult, target: number): Bilan {
  const rows = r.requirements?.rows ?? [];
  const rowsOf = (k: BilanPartKey) => rows.filter((x) => partOfRequirementRow(x.key) === k);
  const verdictOf = (rs: RequirementRow[]): Verdict | undefined => (rs.length ? worstVerdict(rs.map((x) => x.verdict)) : undefined);
  const share = (H?: number) => (H !== undefined && r.H ? H / r.H : undefined);
  const surfaces = (pred: (k: string) => boolean): Omit<BilanPart, 'key' | 'rows' | 'verdict'> => {
    const ps = r.postes.filter((p) => p.kind === 'surface' && !p.info && pred(p.key));
    const H = sumH(ps);
    const area = ps.reduce((s, p) => s + p.qty, 0);
    return { items: ps.map((p) => ({ key: p.key, value: p.value, qty: p.qty, H: p.H })), H, share: share(H), area, ...(H !== undefined && area > 0 ? { U: H / area } : {}) };
  };
  const opaque = surfaces(OPAQUE);
  const openings = surfaces(OPENINGS);
  const bp = r.postes.filter((p) => p.kind === 'bridge');
  const Hb = sumH(bp);
  const psis = r.bridges.map((b) => b.psi).filter((v): v is number => v !== undefined && Number.isFinite(v));
  const parts: BilanPart[] = [
    { key: 'opaque', ...opaque, rows: rowsOf('opaque'), verdict: verdictOf(rowsOf('opaque')) },
    {
      key: 'bridges',
      items: bp.map((p) => ({ key: p.key, value: p.value, qty: p.qty, ...(p.unit ? { unit: p.unit } : {}), H: p.H })),
      H: Hb,
      share: share(Hb),
      ...(Hb !== undefined && r.area > 0 ? { U: Hb / r.area } : {}),
      ...(psis.length ? { worstPsi: Math.max(...psis) } : {}),
      rows: rowsOf('bridges'),
      verdict: verdictOf(rowsOf('bridges')),
    },
    { key: 'openings', ...openings, rows: rowsOf('openings'), verdict: verdictOf(rowsOf('openings')) },
  ];
  for (const p of parts) if (p.verdict === undefined) delete p.verdict;
  const party = r.postes.find((p) => p.key === 'adiabatic');
  const envRows = rowsOf('envelope');
  return {
    parts,
    envelope: {
      H: r.H,
      area: r.area,
      Umean: r.Umean,
      target,
      targetVerdict: r.targetVerdict,
      ...(party ? { party: { H: party.H, area: party.qty } } : {}),
      rows: envRows,
      ...(envRows.length ? { verdict: verdictOf(envRows) } : {}),
    },
    basis: r.verdictBasis,
    verdict: r.verdict,
  };
}
