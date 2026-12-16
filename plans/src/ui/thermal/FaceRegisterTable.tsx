// Registre des faces (lot 2, 16.12.2026) : surface brute, baies, surface nette, ce qu'il y a derrière, b et sa
// justification, source de la géométrie (reconnue / saisie / supposée fermée / à qualifier) et état des baies.
import type { FaceRow, FaceSource } from '../../thermal/core/faceRegister';
import { FACE_SOURCE_LABEL, OPENINGS_STATE_LABEL, registerTotals } from '../../thermal/core/faceRegister';
import { CONTRIB_LABELS } from '../../thermal/report/contribI18n';
import { fmtNumber } from '../../thermal/core/units';

export const FACE_SOURCE_COLOR: Record<FaceSource, string> = { reconnue: '#1d4ed8', saisie: '#15803d', 'supposee-fermee': '#b45309', 'a-qualifier': '#dc2626' };
const EL: Record<FaceRow['element'], string> = { wall: 'mur', roof: 'toiture', floor: 'plancher' };
const n = (v: number, d = 2) => fmtNumber(v, d);

export function FaceRegisterTable({ faces, testid = 'face-register' }: { faces: FaceRow[]; testid?: string }) {
  const t = registerTotals(faces);
  return (
    <details data-testid={testid} open={t.toQualify > 0}>
      <summary>
        <b>Registre des faces</b>{' '}
        <span className="hint">
          — {faces.length} faces, brut {n(t.gross, 1)} m², baies {n(t.openings, 1)} m², net {n(t.net, 1)} m², surface de référence {n(t.reference, 1)} m²
          {t.toQualify ? ` · ${t.toQualify} à qualifier` : ''}
        </span>
      </summary>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap', margin: '6px 0' }}>
        {(Object.keys(FACE_SOURCE_LABEL) as FaceSource[]).map((k) => (
          <span key={k} className="hint">
            <span style={{ display: 'inline-block', width: 10, height: 10, background: FACE_SOURCE_COLOR[k], borderRadius: 2, marginRight: 4 }} />
            {FACE_SOURCE_LABEL[k]}
          </span>
        ))}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="list">
          <thead>
            <tr>
              <th>Face</th>
              <th>Paroi</th>
              <th style={{ textAlign: 'right' }}>Brut (m²)</th>
              <th style={{ textAlign: 'right' }}>Baies (m²)</th>
              <th style={{ textAlign: 'right' }}>Net (m²)</th>
              <th>Derrière</th>
              <th style={{ textAlign: 'right' }}>b</th>
              <th>Source</th>
              <th>Baies</th>
            </tr>
          </thead>
          <tbody>
            {faces.map((f) => (
              <tr key={f.id} data-testid={`${testid}-row`} data-face={f.label} data-source={f.source} data-openings={f.openingsState} data-adjacent={f.adjacent}>
                <td>{f.label}</td>
                <td>{EL[f.element]}</td>
                <td style={{ textAlign: 'right' }}>{n(f.gross)}</td>
                <td style={{ textAlign: 'right' }}>{f.openings ? n(f.openings) : '—'}</td>
                <td style={{ textAlign: 'right' }}>{n(f.net)}</td>
                <td>
                  {CONTRIB_LABELS.fr.adjacent[f.adjacent]}
                  {f.party ? <span className="hint"> · hors surface de référence</span> : null}
                </td>
                <td style={{ textAlign: 'right' }} title={f.bSource}>
                  {f.bMissing ? <span style={{ color: '#dc2626' }}>à saisir</span> : n(f.b, 2)}
                  {f.bSource ? <div className="hint">{f.bSource}</div> : null}
                </td>
                <td style={{ color: FACE_SOURCE_COLOR[f.source] }}>{FACE_SOURCE_LABEL[f.source]}</td>
                <td>{OPENINGS_STATE_LABEL[f.openingsState]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
