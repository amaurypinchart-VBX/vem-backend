// Bilan en trois parties (lot A, 16.12.2026) : parois opaques, ponts thermiques, portes et vitrages, puis l'ensemble —
// chaque partie avec sa part de H_T et les lignes de l'exigence qui la concernent. Le verdict principal suit
// l'exigence quand un jeu d'exigences est réglé ; le U moyen reste l'objectif interne (indicateur).
import type { StudyResult } from '../../thermal/core/study';
import { bilanOf } from '../../thermal/core/bilanParts';
import type { BilanPart } from '../../thermal/core/bilanParts';
import { VERDICT_LABEL } from '../../thermal/core/records';
import { fmtNumber } from '../../thermal/core/units';

const n2 = (v: number | undefined, d = 2) => (v === undefined || !Number.isFinite(v) ? '—' : fmtNumber(v, d));
const PART_LABEL: Record<BilanPart['key'], string> = { opaque: 'Parois opaques (murs, toiture, plancher)', bridges: 'Ponts thermiques', openings: 'Portes et vitrages' };
const NO_REQ: Record<BilanPart['key'], string> = {
  opaque: 'pas d’exigence par paroi réglée',
  bridges: 'pas d’exigence sur les ponts dans le texte réglé — information',
  openings: 'hors de l’exigence réglée — information',
};

export function BilanPartsTable({ r, target }: { r: StudyResult; target: number }) {
  const b = bilanOf(r, target);
  const labelOf = (key: string) => r.postes.find((p) => p.key === key)?.label ?? key;
  const what = (p: BilanPart) => {
    if (p.key === 'bridges')
      return [p.worstPsi !== undefined ? `ψ le plus fort ${n2(p.worstPsi, 3)} W/mK` : '', p.U !== undefined ? `ΔU ponts = ${n2(p.U, 3)} W/m²K sur ${n2(r.area, 1)} m²` : '']
        .filter(Boolean)
        .join(' · ');
    return p.items.map((i) => `${labelOf(i.key).replace(/\s*\(.*$/, '')} U ${n2(i.value, 3)} (${n2(i.qty, 1)} m²)`).join(' · ') || '—';
  };
  const badge = (v?: StudyResult['verdict']) => (v ? <span className={`badge ${v === 'ok' ? 'ok' : v === 'limit' ? 'orange' : 'ko'}`}>{VERDICT_LABEL[v]}</span> : <span className="hint">information</span>);
  return (
    <table className="list" style={{ margin: '8px 0' }} data-testid="bilan-parts">
      <thead>
        <tr>
          <th>Partie</th>
          <th>Valeurs</th>
          <th style={{ textAlign: 'right' }}>H (W/K)</th>
          <th style={{ textAlign: 'right' }}>part</th>
          <th>Exigence</th>
          <th>État</th>
        </tr>
      </thead>
      <tbody>
        {b.parts.map((p) => (
          <tr key={p.key} data-testid={`bilan-part-${p.key}`} data-verdict={p.verdict ?? 'info'}>
            <td>
              <b>{PART_LABEL[p.key]}</b>
            </td>
            <td className="hint">{what(p)}</td>
            <td style={{ textAlign: 'right' }}>{n2(p.H, 1)}</td>
            <td style={{ textAlign: 'right' }}>{p.share !== undefined ? `${Math.round(p.share * 100)} %` : '—'}</td>
            <td>
              {p.rows.length ? (
                p.rows.map((x) => (
                  <div key={x.key}>
                    {x.label} : {n2(x.value, 3)} {VERDICT_LABEL[x.verdict].split(' ')[0]}
                  </div>
                ))
              ) : (
                <span className="hint">{NO_REQ[p.key]}</span>
              )}
            </td>
            <td>{badge(p.verdict)}</td>
          </tr>
        ))}
        {b.envelope.party && (
          <tr data-testid="bilan-part-party">
            <td>Contre le bâtiment voisin (mitoyen)</td>
            <td className="hint">{n2(b.envelope.party.area, 1)} m² hors de la surface de référence ; perte comptée dans H_T</td>
            <td style={{ textAlign: 'right' }}>{n2(b.envelope.party.H, 1)}</td>
            <td style={{ textAlign: 'right' }}>{b.envelope.party.H !== undefined && r.H ? `${Math.round((b.envelope.party.H / r.H) * 100)} %` : '—'}</td>
            <td />
            <td>
              <span className="hint">information</span>
            </td>
          </tr>
        )}
        <tr data-testid="bilan-part-envelope" data-verdict={b.envelope.verdict ?? b.envelope.targetVerdict}>
          <td>
            <b>Ensemble de l’enveloppe</b>
          </td>
          <td className="hint">
            U moyen {n2(r.Umean, 3)} W/m²K (H_T / {n2(r.area, 1)} m²) · objectif interne ≤ {n2(target, 2)} : {VERDICT_LABEL[b.envelope.targetVerdict]}
          </td>
          <td style={{ textAlign: 'right' }}>
            <b>{n2(r.H, 1)}</b>
          </td>
          <td style={{ textAlign: 'right' }}>100 %</td>
          <td>
            {b.envelope.rows.length ? (
              b.envelope.rows.map((x) => (
                <div key={x.key}>
                  {x.label} : {n2(x.value, 3)}
                </div>
              ))
            ) : (
              <span className="hint">{b.basis === 'requirement' ? 'objectif interne (indicateur, hors exigence)' : 'objectif de l’étude'}</span>
            )}
          </td>
          <td>{badge(b.envelope.verdict ?? (b.basis === 'requirement' ? undefined : b.envelope.targetVerdict))}</td>
        </tr>
      </tbody>
    </table>
  );
}
