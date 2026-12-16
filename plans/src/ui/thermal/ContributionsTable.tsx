// Bilan détaillé terme par terme (lot 3, 16.12.2026) : chaque terme de H_T (surfacique, linéique, ponctuel) avec sa
// quantité, son coefficient (signe gardé), n, b et sa justification, ce qu'il y a derrière, la méthode et son état —
// « non saisi », « non applicable » et « zéro calculé » distincts. Même liste que le rapport et l'Excel.
import type { Contribution } from '../../thermal/core/contributions';
import { FLAG_TEXT, balanceOf, contributionH } from '../../thermal/core/contributions';
import { CONTRIB_LABELS, contribState } from '../../thermal/report/contribI18n';
import { fmtNumber } from '../../thermal/core/units';

const n = (v: number | undefined, d = 2) => (v === undefined || !Number.isFinite(v) ? '—' : fmtNumber(v, d));
const UNIT = { surface: 'm²', linear: 'm', point: 'pt' } as const;
const CL = CONTRIB_LABELS.fr;

export function ContributionsTable({ cs, testid = 'bilan-terms' }: { cs: Contribution[]; testid?: string }) {
  const bal = balanceOf(cs);
  const fv = (v?: number) => (v === undefined ? '?' : n(v, 2));
  return (
    <details data-testid={testid} style={{ marginTop: 10 }}>
      <summary>
        <b>Bilan détaillé terme par terme</b> <span className="hint">— {bal.formula}</span>
      </summary>
      <div className="hint" style={{ margin: '6px 0' }}>{CL.intro} {CL.conventionLine(CL.convention.exterieure)}</div>
      <div style={{ overflowX: 'auto' }}>
        <table className="list">
          <thead>
            <tr>
              {CL.cols.map((t, k) => (
                <th key={k} style={k >= 2 && k <= 5 ? { textAlign: 'right' } : k === 8 ? { textAlign: 'right' } : undefined}>
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(['surface', 'linear', 'point'] as const).map((f) => [
              ...cs
                .filter((c) => c.family === f)
                .map((c) => {
                  const H = contributionH(c);
                  return (
                    <tr key={c.id} data-testid={`${testid}-row`} data-family={c.family} data-state={c.state} data-flags={c.flags.join(' ')} style={c.state === 'not-applicable' ? { color: '#888' } : undefined}>
                      <td>
                        {c.label}
                        {c.bSource ? <div className="hint">b : {c.bSource}</div> : null}
                        {c.reason ? <div className="hint">{c.reason}</div> : null}
                        {c.flags.map((x) => (
                          <div key={x} className="hint" style={{ color: '#b45309' }}>
                            ⚠ {FLAG_TEXT[x]}
                          </div>
                        ))}
                      </td>
                      <td>{CL.family[c.family]}</td>
                      <td style={{ textAlign: 'right' }}>
                        {c.qty !== undefined ? n(c.qty, c.family === 'point' ? 0 : 2) : '—'} {UNIT[c.family]}
                      </td>
                      <td style={{ textAlign: 'right', ...(c.coef !== undefined && c.coef < 0 ? { color: '#b45309' } : {}) }}>{c.coef !== undefined ? n(c.coef, 3) : '—'}</td>
                      <td style={{ textAlign: 'right' }}>{c.multiplicity}</td>
                      <td style={{ textAlign: 'right' }}>{n(c.b, 2)}</td>
                      <td>{CL.adjacent[c.adjacent]}</td>
                      <td>{c.methodKey ? CL.method[c.methodKey] : c.method}</td>
                      <td style={{ textAlign: 'right' }}>{H === undefined ? <span style={{ color: '#b91c1c' }}>?</span> : n(H, 2)}</td>
                      <td style={c.state === 'not-entered' ? { color: '#b91c1c' } : undefined}>
                        {contribState('fr', c)}
                        {c.status && c.status !== 'ok' ? ` · ${CL.status[c.status]}` : ''}
                      </td>
                    </tr>
                  );
                }),
              <tr key={`sub-${f}`} data-testid={`${testid}-sub-${f}`}>
                <td colSpan={8}>
                  <b>{CL.subtotal(CL.family[f])}</b>
                </td>
                <td style={{ textAlign: 'right' }}>
                  <b>{fv(bal.families[f].H)}</b>
                </td>
                <td />
              </tr>,
            ])}
            <tr data-testid={`${testid}-total`}>
              <td colSpan={8}>
                <b>H_T</b>
              </td>
              <td style={{ textAlign: 'right' }}>
                <b>{fv(bal.H)}</b>
              </td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      <div className="hint" data-testid={`${testid}-formula`}>
        H_T = {fv(bal.families.surface.H)} (surfacique) + {fv(bal.families.linear.H)} (linéique) + {fv(bal.families.point.H)} (ponctuel) = {fv(bal.H)} W/K
      </div>
      {bal.notEntered.length ? <div className="warning blocking" style={{ marginTop: 6 }}>{CL.notEnteredLine(bal.notEntered.length)}</div> : null}
    </details>
  );
}
