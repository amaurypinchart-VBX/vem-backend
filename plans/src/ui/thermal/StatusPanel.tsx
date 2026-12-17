// Quatre statuts en tête du bilan (lot 1) : cible, qualité des entrées, humidité, procédure réglementaire, puis la
// conclusion globale ; identification du calcul (affaire, révision, version du moteur) et valeurs reprises d'une
// autre affaire (à remplacer). Même calcul que le PDF et l'Excel (`studyStatuses`, `STATUS_LABELS`).
import type { StudyStatuses } from '../../thermal/core/statuses';
import { STATUS_ICON, studyStatuses } from '../../thermal/core/statuses';
import type { StatusInput } from '../../thermal/core/statuses';
import { STATUS_LABELS } from '../../thermal/report/statusI18n';
import { JUR_LABELS, regulatoryItems } from '../../thermal/report/jurisdictionI18n';
import type { ForeignValue, MigrationTrace, ProjectRef, RevisionRef } from '../../thermal/core/audit';
import { projectText } from '../../thermal/core/audit';
import { fmtNumber } from '../../thermal/core/units';

const T = STATUS_LABELS.fr;
const J = JUR_LABELS.fr;
const n = (v: number | undefined, d = 2) => (v === undefined || !Number.isFinite(v) ? '—' : fmtNumber(v, d));
const CLS: Record<string, string> = { favourable: 'ok', reserved: '', unfavourable: 'blocking', undetermined: 'blocking', 'not-checked': '' };

export function StatusPanel({
  r,
  identity,
  foreign,
  migrations,
  onClearForeign,
  testid = 'status-panel',
}: {
  r: StatusInput & { engine?: string };
  identity?: { project?: ProjectRef; variant?: string; revision?: RevisionRef; origin?: ProjectRef };
  foreign?: ForeignValue[];
  migrations?: MigrationTrace[];
  onClearForeign?: (path: string) => void;
  testid?: string;
}) {
  const st: StudyStatuses = studyStatuses(r);
  const rows: Array<[keyof StudyStatuses, string, string]> = [
    ['target', T.head.target, T.target(st.target, n)],
    ['inputs', T.head.inputs, T.inputs(st.inputs)],
    ['moisture', T.head.moisture, T.moisture(st.moisture)],
    ['regulatory', T.head.regulatory, J.base],
  ];
  const js = st.regulatory.jurisdiction;
  const regItems = regulatoryItems('fr', st.regulatory, r.jurisdiction, n);
  return (
    <div className="card" data-testid={testid}>
      <div className="card-head">
        <h2>{T.title}</h2>
      </div>
      <div className="card-body">
        <div className={`warning ${CLS[st.global.level]}`} data-testid={`${testid}-global`} data-level={st.global.level}>
          <b>
            {STATUS_ICON[st.global.level]} {T.head.global} : {T.global(st.global)}
          </b>
        </div>
        <table className="list" style={{ marginTop: 8 }}>
          <tbody>
            {rows.map(([k, head, text]) => (
              <tr key={k} data-testid={`${testid}-${k}`} data-level={(st[k] as { level: string }).level}>
                <td style={{ width: 24 }}>{STATUS_ICON[(st[k] as { level: keyof typeof STATUS_ICON }).level]}</td>
                <td style={{ width: 190 }}>
                  <b>{head}</b>
                  <div className="hint">{T.level[(st[k] as { level: keyof typeof T.level }).level]}</div>
                </td>
                <td>
                  {text}
                  {k === 'regulatory' && (
                    <ul style={{ margin: '4px 0 0 18px' }} data-testid={`${testid}-jurisdiction`}>
                      {regItems.map((x) => (
                        <li key={x.kind} data-testid={`${testid}-${x.kind}`} data-state={x.kind === 'annual' ? js.annual : x.kind === 'derogation' ? js.derogation : undefined}>
                          {x.kind === 'annual' ? <b>{x.text}</b> : x.text}
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {(r.moistureMissing?.length ?? 0) > 0 && (
          <div className="error-box" style={{ marginTop: 6 }} data-testid={`${testid}-moisture-missing`}>
            Humidité intérieure — données manquantes (le bilan énergétique n’en dépend pas) : {r.moistureMissing!.join(' ; ')}
          </div>
        )}
        {(r.outOfScope?.length ?? 0) > 0 && (
          <div className="hint" style={{ marginTop: 6 }} data-testid={`${testid}-out-of-scope`}>
            Hors périmètre (à part, ne rend pas l’étude « à vérifier ») : {r.outOfScope!.join(' ; ')}
          </div>
        )}
        {foreign && foreign.length > 0 && (
          <div className="warning" style={{ marginTop: 8 }} data-testid={`${testid}-foreign`}>
            <b>Valeurs reprises d’une autre affaire</b> — jamais validées pour celle-ci ; remplacez-les par une donnée de ce projet :
            <ul style={{ margin: '4px 0 0 18px' }}>
              {foreign.map((f) => (
                <li key={f.path} data-testid={`foreign-${f.path}`}>
                  {f.note} — {projectText(f.project)} ({f.path}){' '}
                  {onClearForeign && (
                    <button className="btn small" onClick={() => onClearForeign(f.path)} data-testid={`foreign-${f.path}-clear`} title="La valeur actuelle a été vérifiée ou remplacée par une donnée de ce projet">
                      Remplacée / vérifiée pour ce projet
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        <details style={{ marginTop: 8 }} data-testid={`${testid}-identity`}>
          <summary className="hint">{T.identity.title}</summary>
          <table className="list">
            <tbody>
              <tr>
                <td>{T.identity.project}</td>
                <td>{projectText(identity?.project)}</td>
              </tr>
              {identity?.variant && (
                <tr>
                  <td>{T.identity.variant}</td>
                  <td>{identity.variant}</td>
                </tr>
              )}
              <tr>
                <td>{T.identity.revision}</td>
                <td data-testid={`${testid}-revision`}>{identity?.revision ? `${identity.revision.label ?? identity.revision.id}${identity.revision.at ? ` (${identity.revision.at.slice(0, 10).split('-').reverse().join('.')})` : ''}` : '—'}</td>
              </tr>
              <tr>
                <td>{T.identity.engine}</td>
                <td data-testid={`${testid}-engine`}>{r.engine ?? '—'}</td>
              </tr>
              {identity?.origin && (
                <tr>
                  <td>{T.identity.origin}</td>
                  <td>{projectText(identity.origin)}</td>
                </tr>
              )}
              {migrations && migrations.length > 0 && (
                <tr>
                  <td>{T.identity.migrations}</td>
                  <td>
                    {migrations.map((m) => (
                      <div key={m.id}>
                        {m.at.slice(0, 10).split('-').reverse().join('.')} — {m.text}
                      </div>
                    ))}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </details>
      </div>
    </div>
  );
}
