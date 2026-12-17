// Juridiction et justificatif local (lot 8) : pays, canton / région, commune, usage, durée, date de référence, régime,
// responsable ; dérogation (demandée ≠ accordée : l'accord ne compte qu'avec qui, quand et la référence) ; contrôle
// d'un justificatif tiers (.xlsx / .pdf lu dans le navigateur, rien n'est envoyé) dont les valeurs restent avec leur
// affaire et leur emplacement. Aucun effet sur le calcul : VEM prépare des données, ne signe pas.
import { useState } from 'react';
import type { ProjectRef } from '../../thermal/core/audit';
import { projectText } from '../../thermal/core/audit';
import type { Country, Jurisdiction } from '../../thermal/core/jurisdiction';
import { ANNUAL_INPUTS, BE_REGIONS, CANTONS, REGIMES, annualFromDossier, jurisdictionStatus } from '../../thermal/core/jurisdiction';
import type { DossierCheck, DossierSheet } from '../../thermal/core/externalDossier';
import { DOSSIER_MAX_BYTES, checkExternalDossier, dossierRecord, pageRows } from '../../thermal/core/externalDossier';
import { JUR_LABELS } from '../../thermal/report/jurisdictionI18n';
import { fmtNumber } from '../../thermal/core/units';
import { readXlsx } from '../../loading/xlsx/read';

const J = JUR_LABELS.fr;
const today = () => new Date().toISOString().slice(0, 10);

async function readDossier(file: File): Promise<DossierSheet[]> {
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46) {
    const pdfjs = await import('pdfjs-dist');
    const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default as string;
    pdfjs.GlobalWorkerOptions.workerSrc = worker;
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    const doc = await task.promise;
    const sheets: DossierSheet[] = [];
    for (let p = 1; p <= Math.min(doc.numPages, 200); p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const items = (tc.items as Array<{ str?: string; transform?: number[]; width?: number }>).filter((i) => typeof i.str === 'string' && i.transform).map((i) => ({ str: i.str as string, x: i.transform![4], y: i.transform![5], w: i.width ?? 0 }));
      sheets.push({ name: `p. ${p}`, kind: 'page', rows: pageRows(items) });
    }
    await task.destroy();
    return sheets;
  }
  if (head[0] === 0x50 && head[1] === 0x4b) {
    const wb = readXlsx(await file.arrayBuffer());
    return wb.sheets.map((s) => ({ name: s.name, kind: 'sheet' as const, rows: s.rows.map((row) => row.map((c) => (c ? { v: c.v, ...(c.error ? { error: true } : {}) } : undefined))) }));
  }
  throw new Error('ni un classeur .xlsx, ni un PDF (contenu du fichier)');
}

export function JurisdictionCard({
  j,
  onChange,
  project,
  who,
  AE,
  Ath,
  testid = 'jurisdiction',
}: {
  j: Jurisdiction | undefined;
  onChange: (f: (j: Jurisdiction) => Jurisdiction) => void;
  project?: ProjectRef;
  who: string;
  AE?: number;
  Ath?: number;
  testid?: string;
}) {
  const x = j ?? {};
  const st = jurisdictionStatus(x, project);
  const [check, setCheck] = useState<DossierCheck | null>(null);
  const [msg, setMsg] = useState('');
  const set = <K extends keyof Jurisdiction>(k: K, v: Jurisdiction[K] | undefined) =>
    onChange((o) => {
      const n = { ...o } as Jurisdiction;
      if (v === undefined || v === '') delete n[k];
      else n[k] = v;
      return n;
    });
  const regimes = REGIMES[x.country ?? 'other'];
  const d = x.derogation ?? {};
  const setDer = (part: 'requested' | 'granted', v: Record<string, string | undefined> | undefined) =>
    onChange((o) => {
      const der = { ...(o.derogation ?? {}) } as NonNullable<Jurisdiction['derogation']>;
      if (v) (der as Record<string, unknown>)[part] = v;
      else delete der[part];
      if (!der.requested && !der.granted) {
        const { derogation: _drop, ...rest } = o;
        void _drop;
        return rest;
      }
      return { ...o, derogation: der };
    });
  const onFile = async (file: File) => {
    setMsg('');
    setCheck(null);
    if (file.size > DOSSIER_MAX_BYTES) {
      setMsg(`Fichier de ${(file.size / 1048576).toFixed(1)} Mo : au-delà de ${DOSSIER_MAX_BYTES / 1048576} Mo, non lu.`);
      return;
    }
    try {
      setMsg('Lecture du justificatif…');
      const sheets = await readDossier(file);
      const chk = checkExternalDossier({ file: file.name, size: file.size, sheets }, { project, jurisdiction: x, AE, Ath });
      setCheck(chk);
      setMsg('');
      onChange((o) => ({ ...o, external: [...(o.external ?? []).filter((e) => e.file !== file.name), dossierRecord(chk, new Date().toISOString(), who)] }));
    } catch (e) {
      setMsg(`Justificatif illisible : ${(e as Error).message}`);
    }
  };
  const takeAnnual = (v: DossierCheck['values'][number], chk: { file: string; project?: ProjectRef }) => {
    try {
      const a = annualFromDossier(v, chk, project, new Date().toISOString(), who);
      set('annual', a);
      setMsg('');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const sameProj = (p?: ProjectRef) => !!p && !!project && ((p.id && project.id && p.id === project.id) || (!!p.number && !!project.number && p.number.trim().toUpperCase() === project.number.trim().toUpperCase()));
  return (
    <div className="card" data-testid={testid}>
      <div className="card-head">
        <h2>Juridiction et justificatif local</h2>
      </div>
      <div className="card-body">
        <div className="hint">VEM prépare des données pour le bureau d’études ; il ne calcule pas le besoin annuel de chauffage et ne signe aucun justificatif. Rien ici ne change le calcul.</div>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap', marginTop: 6 }}>
          <label>
            Pays{' '}
            <select value={x.country ?? ''} onChange={(e) => onChange((o) => ({ ...o, country: (e.target.value || undefined) as Country | undefined, region: undefined, regime: undefined }))} data-testid={`${testid}-country`}>
              <option value="">— à choisir —</option>
              {(['CH', 'BE', 'FR', 'DE', 'other'] as const).map((c) => (
                <option key={c} value={c}>
                  {J.country[c]}
                </option>
              ))}
            </select>
          </label>
          {x.country === 'CH' && (
            <label>
              Canton{' '}
              <select value={x.region ?? ''} onChange={(e) => set('region', e.target.value || undefined)} data-testid={`${testid}-region`}>
                <option value="">— à choisir —</option>
                {CANTONS.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.names[0]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {x.country === 'BE' && (
            <label>
              Région{' '}
              <select value={x.region ?? ''} onChange={(e) => set('region', e.target.value || undefined)} data-testid={`${testid}-region`}>
                <option value="">— à choisir —</option>
                {BE_REGIONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(x.country === 'FR' || x.country === 'DE' || x.country === 'other') && (
            <label>
              {x.country === 'DE' ? 'Land' : x.country === 'FR' ? 'Département' : 'Région'} <input value={x.region ?? ''} onChange={(e) => set('region', e.target.value || undefined)} style={{ width: 110 }} data-testid={`${testid}-region`} />
            </label>
          )}
          <label>
            Commune <input value={x.commune ?? ''} onChange={(e) => set('commune', e.target.value || undefined)} style={{ width: 130 }} data-testid={`${testid}-commune`} />
          </label>
          <label>
            Usage <input value={x.use ?? ''} onChange={(e) => set('use', e.target.value || undefined)} style={{ width: 170 }} placeholder="vestiaires provisoires" data-testid={`${testid}-use`} />
          </label>
          <label>
            Durée (mois){' '}
            <input
              type="number"
              min={1}
              value={x.durationMonths ?? ''}
              onChange={(e) => set('durationMonths', e.target.value === '' ? undefined : Number(e.target.value))}
              style={{ width: 60 }}
              data-testid={`${testid}-duration`}
            />
          </label>
          <label title="Date de référence de la procédure (dépôt de la demande de permis…)">
            Date de référence <input type="date" value={x.referenceDate ?? ''} onChange={(e) => set('referenceDate', e.target.value || undefined)} data-testid={`${testid}-date`} />
          </label>
        </div>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap', marginTop: 6 }}>
          <label>
            Régime / procédure{' '}
            <select value={x.regime ?? ''} onChange={(e) => set('regime', e.target.value || undefined)} data-testid={`${testid}-regime`}>
              <option value="">— à choisir —</option>
              {regimes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          {x.regime === 'other' && <input value={x.regimeText ?? ''} onChange={(e) => set('regimeText', e.target.value || undefined)} placeholder="intitulé du régime" style={{ width: 220 }} data-testid={`${testid}-regime-text`} />}
          <label title="Édition retenue du référentiel, telle que le bureau d’études l’indique — jamais supposée">
            Édition <input value={x.edition ?? ''} onChange={(e) => set('edition', e.target.value || undefined)} placeholder="SIA 380/1:2016" style={{ width: 120 }} data-testid={`${testid}-edition`} />
          </label>
          <label>
            Responsable du justificatif <input value={x.responsible ?? ''} onChange={(e) => set('responsible', e.target.value || undefined)} style={{ width: 200 }} data-testid={`${testid}-responsible`} />
          </label>
        </div>
        {x.regime && <div className="hint">{regimes.find((r) => r.id === x.regime)?.note}</div>}
        {(st.missing.length > 0 || st.invalid.length > 0) && (
          <div className="warning" style={{ marginTop: 6 }} data-testid={`${testid}-missing`}>
            {st.missing.length > 0 && <div>{J.toChoose(st.missing.map((f) => J.field(f, x.country)).join(', '))}</div>}
            {st.invalid.map((i) => (
              <div key={i.id}>{J.invalid(i)}</div>
            ))}
          </div>
        )}

        <h3 style={{ marginTop: 12 }}>Besoin de chauffage annuel</h3>
        <div className={st.annual === 'external' ? 'hint' : 'warning'} data-testid={`${testid}-annual`} data-state={st.annual}>
          {st.annual === 'external' && x.annual
            ? `${J.annualExternal(`${fmtNumber(x.annual.value, 1)} ${x.annual.unit}`.trim(), x.annual.label, `${x.annual.file}, ${x.annual.where}`)} — affaire ${projectText(x.annual.project)}`
            : J.annualNone}
          {st.annualForeign && <div>{J.annualForeign}</div>}
          {x.annual && (
            <button className="btn small" style={{ marginLeft: 8 }} onClick={() => set('annual', undefined)} data-testid={`${testid}-annual-clear`}>
              Retirer
            </button>
          )}
        </div>
        <details style={{ marginTop: 6 }}>
          <summary className="hint">{J.annualInputsTitle}</summary>
          <table className="list" data-testid={`${testid}-annual-inputs`}>
            <tbody>
              {ANNUAL_INPUTS.map((a) => (
                <tr key={a.id}>
                  <td>{a.label}</td>
                  <td className="hint">{a.vem}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>

        <h3 style={{ marginTop: 12 }}>Dérogation</h3>
        <label>
          <input
            type="checkbox"
            checked={!!d.requested}
            onChange={(e) => setDer('requested', e.target.checked ? { at: today(), by: who } : undefined)}
            data-testid={`${testid}-derog-requested`}
          />{' '}
          Dérogation demandée
        </label>
        {d.requested && (
          <span className="row" style={{ gap: 8, display: 'inline-flex', marginLeft: 8 }}>
            <input type="date" value={d.requested.at ?? ''} onChange={(e) => setDer('requested', { ...d.requested, at: e.target.value || undefined })} data-testid={`${testid}-derog-requested-at`} />
            <input value={d.requested.note ?? ''} onChange={(e) => setDer('requested', { ...d.requested, note: e.target.value || undefined })} placeholder="objet de la demande" style={{ width: 220 }} data-testid={`${testid}-derog-requested-note`} />
          </span>
        )}
        <div style={{ marginTop: 6 }}>
          <label>
            <input type="checkbox" checked={!!d.granted} onChange={(e) => setDer('granted', e.target.checked ? {} : undefined)} data-testid={`${testid}-derog-decision`} /> Décision d’accord reçue
          </label>
          {d.granted && (
            <span className="row" style={{ gap: 8, display: 'inline-flex', marginLeft: 8, flexWrap: 'wrap' }}>
              <input value={d.granted.by ?? ''} onChange={(e) => setDer('granted', { ...d.granted, by: e.target.value || undefined })} placeholder="autorité" style={{ width: 160 }} data-testid={`${testid}-derog-by`} />
              <input type="date" value={d.granted.at ?? ''} onChange={(e) => setDer('granted', { ...d.granted, at: e.target.value || undefined })} data-testid={`${testid}-derog-at`} />
              <input value={d.granted.ref ?? ''} onChange={(e) => setDer('granted', { ...d.granted, ref: e.target.value || undefined })} placeholder="référence de la décision" style={{ width: 170 }} data-testid={`${testid}-derog-ref`} />
            </span>
          )}
        </div>
        <div className="hint" data-testid={`${testid}-derog-state`} data-state={st.derogation}>
          {st.derogation === 'none'
            ? 'Aucune dérogation.'
            : st.derogation === 'requested'
              ? J.derogation.requested(d.requested?.at, d.requested?.by)
              : st.derogation === 'granted-incomplete'
                ? J.derogation.incomplete(st.derogationMissing.map((k) => J.decision[k]).join(', '))
                : J.derogation.granted(d.granted?.by ?? '', d.granted?.at ?? '', d.granted?.ref ?? '')}
        </div>

        <h3 style={{ marginTop: 12 }}>Justificatif tiers</h3>
        <div className="hint">Classeur .xlsx ou PDF d’un autre logiciel ou d’un bureau d’études : contrôle des formules en erreur, du canton, des surfaces de référence, des versions et de l’affaire. Lu dans ce navigateur ; les valeurs restent avec leur fichier, leur page / cellule et leur affaire.</div>
        <input type="file" accept=".xlsx,application/pdf,.pdf" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} data-testid={`${testid}-dossier-file`} />
        {msg && (
          <div className="error-box" data-testid={`${testid}-msg`}>
            {msg}
          </div>
        )}
        {check && (
          <div style={{ marginTop: 6 }} data-testid={`${testid}-dossier`}>
            <div className="hint">
              {check.file} — affaire du fichier : {check.project ? projectText(check.project) : 'non identifiée'}
              {!sameProj(check.project) && ' (pas cette affaire : valeurs pour mémoire seulement)'}
            </div>
            {check.findings.length > 0 && (
              <ul style={{ margin: '4px 0 0 18px' }} data-testid={`${testid}-findings`}>
                {check.findings.map((f, i) => (
                  <li key={i} data-kind={f.kind} data-severity={f.severity} style={{ color: f.severity === 'error' ? '#b42318' : '#9a6700' }}>
                    {f.severity === 'error' ? '⛔' : '⚠️'} {J.findingKind[f.kind]} : {f.text}
                    {f.where ? ` — ${f.where}` : ''}
                  </li>
                ))}
              </ul>
            )}
            <table className="list" style={{ marginTop: 6 }} data-testid={`${testid}-values`}>
              <tbody>
                {check.values.map((v, i) => (
                  <tr key={i} data-key={v.key}>
                    <td>{v.label}</td>
                    <td>
                      {typeof v.value === 'number' ? fmtNumber(v.value, 1) : v.value} {v.unit ?? ''}
                    </td>
                    <td className="hint">{v.where}</td>
                    <td>
                      {v.key === 'Qh' && (
                        <button className="btn small" disabled={!sameProj(check.project)} title={sameProj(check.project) ? '' : 'justificatif d’une autre affaire ou affaire non identifiée'} onClick={() => takeAnnual(v, check)} data-testid={`${testid}-take-annual-${i}`}>
                          Reprendre comme besoin de chauffage (justificatif externe)
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(x.external?.length ?? 0) > 0 && (
          <details style={{ marginTop: 6 }}>
            <summary className="hint">Justificatifs déjà contrôlés ({x.external!.length})</summary>
            <ul data-testid={`${testid}-external`}>
              {x.external!.map((e) => (
                <li key={e.file}>
                  {e.file} — {e.project ? projectText(e.project) : 'affaire non identifiée'} — {e.findings.length} constat(s), {e.values.length} valeur(s) — contrôlé le {e.at.slice(0, 10).split('-').reverse().join('.')}
                  {e.by ? ` par ${e.by}` : ''}{' '}
                  <button className="btn small" onClick={() => onChange((o) => ({ ...o, external: (o.external ?? []).filter((y) => y.file !== e.file) }))}>
                    Retirer
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </div>
  );
}
