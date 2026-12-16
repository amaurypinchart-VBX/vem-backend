// Étape « 6 Rapport » de l'étude thermique (T8) : langue (FR / EN / DE), version (rapport / détaillé avec annexe),
// plan des capots A3 joint, solutions cherchées pour le rapport ; « 👁 Aperçu » (pages dans l'onglet), « ⬇ PDF du
// rapport », « 💾 Enregistrer dans le projet » (Fichiers du projet, catégorie thermique), « ⬇ Tableau Excel » et
// liste des rapports enregistrés. Les coupes 2D (avec leur champ de températures) sont calculées dans le Worker.
import { useEffect, useMemo, useState } from 'react';
import type { ModelVersion, Project, ThermalReportRecord, VemUser } from '../../api/vem';
import { PROJECT_ID, vem } from '../../api/vem';
import type { Envelope } from '../../thermal/core/envelope';
import type { StudyResult, ThermalStudySettings } from '../../thermal/core/study';
import type { LeverResult, Plan } from '../../thermal/core/levers';
import type { ThermalLibrary } from '../../thermal/library/merge';
import type { PlanModule } from '../../thermal/report/capPlan';
import type { ThermalReportOutput } from '../../thermal/report/build';
import type { Lang } from '../../thermal/report/i18n';
import { studyAsync } from '../../thermal/worker/studyClient';
import { titleBlockFromProject, fmtDate } from '../../sheets/titleBlock';
import { downloadBlob } from '../common';
import { freshImport } from '../newVersion';
import { VERDICT_LABEL } from '../../thermal/core/records';

const LANG_KEY = 'vem_thermal_pdf_lang';
const readLang = (): Lang => {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return v === 'en' || v === 'de' ? v : 'fr';
  } catch {
    return 'fr';
  }
};
/** nom de fichier sans accents ; titre du PDF avec */
const TITLE: Record<Lang, string> = { fr: 'Etude thermique', en: 'Thermal study', de: 'Waermeschutz-Studie' };
const PDF_TITLE: Record<Lang, string> = { fr: 'Étude thermique', en: 'Thermal study', de: 'Wärmetechnische Studie' };
const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').trim();

export function ReportStep({
  env,
  modules,
  sides,
  settings,
  result,
  lib,
  levers,
  plan,
  studyId,
  model,
  sourceFile,
}: {
  env: Envelope;
  modules: PlanModule[];
  sides: Array<{ id: string; a: [number, number]; b: [number, number] }>;
  settings: ThermalStudySettings;
  result: StudyResult | null;
  lib: ThermalLibrary;
  levers: LeverResult[] | null;
  plan: Plan | null;
  studyId: string | null;
  model?: ModelVersion;
  sourceFile: string;
}) {
  const [lang, setLangState] = useState<Lang>(readLang);
  const [variant, setVariant] = useState<'compact' | 'detailed'>('compact');
  const [capPlan, setCapPlan] = useState(true);
  const [withSolutions, setWithSolutions] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [preview, setPreview] = useState<ThermalReportOutput | null>(null);
  const [reports, setReports] = useState<ThermalReportRecord[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [me, setMe] = useState<VemUser | null>(null);
  const setLang = (l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem(LANG_KEY, l);
    } catch {
      /* stockage indisponible */
    }
  };
  useEffect(() => {
    if (PROJECT_ID) vem.project(PROJECT_ID).then(setProject).catch(() => {});
    vem.me().then(setMe).catch(() => {});
  }, []);
  const refresh = () => {
    if (studyId) vem.thermalReports(studyId).then(setReports).catch(() => {});
  };
  useEffect(refresh, [studyId]);
  useEffect(() => setPreview(null), [settings, lang, variant, capPlan, withSolutions]);

  const tb = useMemo(() => titleBlockFromProject(project, me), [project, me]);
  const title = tb.projectName || model?.fileName || sourceFile;
  const baseName = `${TITLE[lang]} ${safe(`${tb.projectNumber ? `${tb.projectNumber} ` : ''}${title}`)}`;

  const build = async (): Promise<ThermalReportOutput | null> => {
    setError('');
    setDone('');
    try {
      setBusy('Calcul des coupes 2D…');
      const data = (await studyAsync('report', env, settings, lib)).report;
      if (!data) throw new Error('coupes non calculées');
      let lv = levers;
      let pl = plan;
      if (withSolutions && !lv) {
        setBusy('Solutions : évaluation de chaque levier…');
        lv = (await studyAsync('levers', env, settings, lib, { progress: (f) => setBusy(`Solutions : ${Math.round(f * 100)} %`) })).levers ?? null;
      }
      if (withSolutions && !pl && data.result.Umean !== undefined && data.result.Umean > settings.target.value) {
        setBusy('Solutions : plan pour atteindre l’objectif…');
        pl = (await studyAsync('plan', env, settings, lib, { mode: 'impact' })).plan ?? null;
      }
      setBusy('Mise en page…');
      const { buildThermalReport } = await freshImport(() => import('../../thermal/report/build'));
      const out = buildThermalReport({
        lang,
        variant,
        project: { name: title, number: tb.projectNumber, client: tb.client, address: tb.address },
        author: tb.drawnBy,
        date: new Date(),
        model: { fileName: sourceFile, date: model ? fmtDate(model.createdAt).replace(/ \/ /g, '.') : fmtDate(new Date()).replace(/ \/ /g, '.') },
        version: 'T8',
        env,
        sides,
        modules,
        settings,
        result: data.result,
        lib,
        details: data.details,
        periods: data.periods,
        levers: withSolutions ? lv : null,
        plan: withSolutions ? pl : null,
        capPlan,
      });
      setBusy('');
      return out;
    } catch (e) {
      setBusy('');
      if ((e as Error).message !== 'remplacé') setError(`Rapport impossible : ${(e as Error).message}`);
      return null;
    }
  };

  const pdfOf = async (out: ThermalReportOutput): Promise<Blob> => {
    setBusy('PDF…');
    const [{ buildPdf, fontsUsed }, { loadFonts }] = await Promise.all([freshImport(() => import('../../sheets/pdf/pdf')), freshImport(() => import('../../sheets/pdf/assets'))]);
    const svgs = out.pages.map((p) => p.svg);
    const fonts = await loadFonts(fontsUsed(svgs));
    const pdf = await buildPdf(
      out.pages.map((p) => ({ svg: p.svg, paper: 'A3' as const, size: p.size })),
      fonts,
      { title: `${PDF_TITLE[lang]} — ${title}`, subject: 'VEM · Plans Viewbox' },
      (n, total) => setBusy(`PDF : page ${n} / ${total}…`),
    );
    setBusy('');
    return pdf.output('blob');
  };

  const onPreview = async () => {
    const out = await build();
    if (out) setPreview(out);
  };
  const onPdf = async () => {
    const out = preview ?? (await build());
    if (!out) return;
    try {
      downloadBlob(`${baseName}.pdf`, await pdfOf(out));
      setDone(`✓ PDF téléchargé (${out.pages.length} pages)`);
    } catch (e) {
      setBusy('');
      setError(`PDF impossible : ${(e as Error).message}`);
    }
  };
  const onSave = async () => {
    if (!studyId) return;
    const out = preview ?? (await build());
    if (!out) return;
    try {
      const blob = await pdfOf(out);
      setBusy('Enregistrement dans le projet…');
      await vem.uploadThermalReport(studyId, blob, { fileName: `${baseName}.pdf`, lang, variant, verdict: out.verdict, pages: out.pages.length });
      setBusy('');
      setDone('✓ Rapport enregistré dans les fichiers du projet');
      refresh();
    } catch (e) {
      setBusy('');
      setError(`Non enregistré : ${(e as Error).message}`);
    }
  };
  const xlsxBlob = async () => {
    if (!result) throw new Error('bilan pas encore calculé');
    const { thermalXlsx } = await freshImport(() => import('../../thermal/report/excel'));
    return new Blob([thermalXlsx(lang, title, env, settings, result) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  };
  const onXlsx = async (save: boolean) => {
    setError('');
    setDone('');
    try {
      const blob = await xlsxBlob();
      if (!save) {
        downloadBlob(`${baseName}.xlsx`, blob);
        return;
      }
      if (!studyId) return;
      setBusy('Enregistrement dans le projet…');
      await vem.uploadThermalReport(studyId, blob, { fileName: `${baseName}.xlsx`, lang, variant: 'compact', verdict: result?.verdict ?? 'incomplete', pages: 0 });
      setBusy('');
      setDone('✓ Tableau Excel enregistré dans les fichiers du projet');
      refresh();
    } catch (e) {
      setBusy('');
      setError(`Excel impossible : ${(e as Error).message}`);
    }
  };

  // dossier SIA 380/1 pour l'ingénieur énergie (lot B, en allemand) : Excel + PDF tirés du bilan affiché
  const siaName = `SIA380-Grundlagen ${safe(`${tb.projectNumber ? `${tb.projectNumber} ` : ''}${title}`)}`;
  const siaDossier = async () => {
    if (!result) throw new Error('bilan pas encore calculé');
    const { sia380Dossier } = await freshImport(() => import('../../thermal/report/sia380'));
    return sia380Dossier({ env, settings, result, lib, modules, project: { name: title, number: tb.projectNumber, client: tb.client, address: tb.address } });
  };
  const onSia = async (what: 'xlsx' | 'pdf', save: boolean) => {
    setError('');
    setDone('');
    try {
      setBusy('Dossier SIA 380/1…');
      const d = await siaDossier();
      const { sia380Xlsx, sia380Pages } = await freshImport(() => import('../../thermal/report/sia380'));
      let blob: Blob;
      let pages = 0;
      if (what === 'xlsx') blob = new Blob([sia380Xlsx(d) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      else {
        const ps = sia380Pages(d, new Date());
        pages = ps.length;
        const [{ buildPdf, fontsUsed }, { loadFonts }] = await Promise.all([freshImport(() => import('../../sheets/pdf/pdf')), freshImport(() => import('../../sheets/pdf/assets'))]);
        const fonts = await loadFonts(fontsUsed(ps.map((x) => x.svg)));
        const pdf = await buildPdf(ps.map((x) => ({ svg: x.svg, paper: 'A3' as const, size: x.size })), fonts, { title: `Grundlagen Energienachweis SIA 380/1 — ${title}`, subject: 'VEM · Plans Viewbox' });
        blob = pdf.output('blob');
      }
      const fileName = `${siaName}.${what}`;
      if (!save) {
        downloadBlob(fileName, blob);
        setBusy('');
        setDone(`✓ ${what === 'pdf' ? `PDF téléchargé (${pages} pages)` : 'Excel téléchargé'}`);
        return;
      }
      if (!studyId) return;
      setBusy('Enregistrement dans le projet…');
      await vem.uploadThermalReport(studyId, blob, { fileName, lang: 'de', variant: 'compact', verdict: result?.verdict ?? 'incomplete', pages });
      setBusy('');
      setDone(`✓ Dossier SIA 380/1 (${what === 'pdf' ? 'PDF' : 'Excel'}) enregistré dans les fichiers du projet`);
      refresh();
    } catch (e) {
      setBusy('');
      setError(`Dossier SIA 380/1 impossible : ${(e as Error).message}`);
    }
  };

  return (
    <div style={{ display: 'grid', gap: 12 }} data-testid="report-step">
      <div className="card">
        <div className="card-head">
          <h2>Rapport de l’étude thermique</h2>
        </div>
        <div className="card-body">
          <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
            <label className="row" style={{ gap: 4 }}>
              🌐 Langue
              <select value={lang} onChange={(e) => setLang(e.target.value as Lang)} style={{ width: 'auto' }} data-testid="report-lang">
                <option value="fr">Français</option>
                <option value="en">English</option>
                <option value="de">Deutsch</option>
              </select>
            </label>
            <label className="row" style={{ gap: 4 }}>
              Version
              <select value={variant} onChange={(e) => setVariant(e.target.value as 'compact' | 'detailed')} style={{ width: 'auto' }} data-testid="report-variant">
                <option value="compact">Rapport</option>
                <option value="detailed">Détaillé (annexe : formules, endroits, sources)</option>
              </select>
            </label>
            <label className="row" style={{ gap: 4 }}>
              <input type="checkbox" checked={capPlan} onChange={(e) => setCapPlan(e.target.checked)} data-testid="report-capplan" /> Joindre le plan des capots (A3)
            </label>
            <label className="row" style={{ gap: 4 }}>
              <input type="checkbox" checked={withSolutions} onChange={(e) => setWithSolutions(e.target.checked)} data-testid="report-solutions" /> Solutions dans le rapport
            </label>
          </div>
          <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
            <button className="btn" disabled={!!busy || !result} onClick={onPreview} data-testid="report-preview">
              👁 Aperçu
            </button>
            <button className="btn primary" disabled={!!busy || !result} onClick={onPdf} data-testid="report-pdf">
              ⬇ PDF du rapport
            </button>
            <button className="btn" disabled={!!busy || !result || !studyId} onClick={onSave} data-testid="report-save">
              💾 Enregistrer dans le projet
            </button>
            <button className="btn" disabled={!!busy || !result} onClick={() => onXlsx(false)} data-testid="report-xlsx">
              ⬇ Tableau Excel
            </button>
            <button className="btn" disabled={!!busy || !result || !studyId} onClick={() => onXlsx(true)} data-testid="report-xlsx-save">
              💾 Excel dans le projet
            </button>
          </div>
          {busy && <div className="hint" style={{ marginTop: 6 }}>{busy}</div>}
          {error && <div className="error-box" style={{ marginTop: 6 }}>{error}</div>}
          {done && <div className="hint" style={{ marginTop: 6 }} data-testid="report-done">{done}</div>}
          <div className="hint" style={{ marginTop: 6 }}>
            Rapport en A4 : synthèse et verdict, bases (normes, Rsi / Rse, climat, locaux), enveloppe, parois, une coupe calculée par pont thermique avec son champ de températures, humidité de surface, capots, bilan, solutions, ce qui n’est pas vérifié. Pré-étude interne : à faire vérifier par un
            ingénieur avant de la transmettre.
          </div>
        </div>
      </div>
      <div className="card" data-testid="sia-card">
        <div className="card-head">
          <h2>Dossier pour l’ingénieur énergie (SIA 380/1, en allemand)</h2>
        </div>
        <div className="card-body">
          <div className="hint">
            Les U, surfaces par orientation (avec b), ponts thermiques linéaires typés L1–L5 et ponctuels de cette étude, rangés comme dans un logiciel de preuve suisse (Lesosai : A1 toiture, B murs, C1 plancher, D1 fenêtres, E1
            portes), avec Ath et une surface de référence énergétique approchée. Pour que l’ingénieur remplace les valeurs du catalogue par nos valeurs calculées ; ce n’est pas une preuve. Nord : réglé à l’étape 1 (
            {settings.north ?? 0}°).
          </div>
          <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
            <button className="btn" disabled={!!busy || !result} onClick={() => onSia('xlsx', false)} data-testid="sia-xlsx">
              ⬇ Excel (Bauteile, Flächen, Wärmebrücken)
            </button>
            <button className="btn" disabled={!!busy || !result} onClick={() => onSia('pdf', false)} data-testid="sia-pdf">
              ⬇ PDF
            </button>
            <button className="btn" disabled={!!busy || !result || !studyId} onClick={() => onSia('xlsx', true)} data-testid="sia-xlsx-save">
              💾 Excel dans le projet
            </button>
            <button className="btn" disabled={!!busy || !result || !studyId} onClick={() => onSia('pdf', true)} data-testid="sia-pdf-save">
              💾 PDF dans le projet
            </button>
          </div>
        </div>
      </div>
      {reports.length > 0 && (
        <div className="card">
          <div className="card-head">
            <h2>Rapports enregistrés</h2>
          </div>
          <div className="card-body">
            <table className="list" data-testid="report-list">
              <tbody>
                {reports.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <a href={r.url} target="_blank" rel="noreferrer">
                        {r.kind === 'xlsx' ? '📊' : '📄'} {r.fileName}
                      </a>
                    </td>
                    <td>{r.lang.toUpperCase()}</td>
                    <td>{r.verdict ? VERDICT_LABEL[r.verdict as keyof typeof VERDICT_LABEL] : ''}</td>
                    <td className="hint">{new Date(r.createdAt).toLocaleString('fr-FR')}</td>
                    <td>
                      <button
                        className="btn small"
                        onClick={async () => {
                          if (!confirm(`Supprimer « ${r.fileName} » (aussi des fichiers du projet) ?`)) return;
                          await vem.deleteThermalReport(r.id).catch(() => {});
                          refresh();
                        }}
                      >
                        🗑
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {preview && (
        <div className="card" data-testid="report-pages">
          <div className="card-head">
            <h2>
              Aperçu — {preview.pages.length} pages ({preview.mainPages} + annexe {preview.annexPages}
              {preview.a3Pages ? ` + ${preview.a3Pages} A3` : ''})
            </h2>
          </div>
          <div className="card-body" style={{ display: 'grid', gap: 12, justifyItems: 'center', background: '#1f2937' }}>
            {preview.pages.map((p, k) => (
              <div
                key={k}
                className="report-page"
                style={{ width: p.size.w > p.size.h ? 'min(100%, 1100px)' : 'min(100%, 760px)', background: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,0.4)' }}
                dangerouslySetInnerHTML={{ __html: p.svg.replace(/width="[\d.]+mm" height="[\d.]+mm"/, 'width="100%" height="100%" style="display:block"') }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
