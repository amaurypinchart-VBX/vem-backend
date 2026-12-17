// Onglet « 🌡 Étude thermique » d'un modèle analysé (T3–T7). Étapes : 1 Enveloppe & locaux (ce que l'app a compris du
// modèle : murs, toitures, planchers, portes, contour, jonctions ; usage et conditions de chaque box ; climat) ·
// 2 Parois, portes & ponts (paroi des murs, construction Viewbox du toit et du plancher, portes, chaque type de pont
// thermique avec son ψ calculé en 2D, son contrôle de moisissure et son capot éventuel) · 3 Bilan (U moyen vs
// objectif, ce qui pèse le plus, porte nécessaire) · 4 Solutions (verrous, prix, leviers classés par importance ou par
// prix, plan pour atteindre l'objectif, « Appliquer »). Calculs dans un Worker ; enregistrement automatique (2 s).
import type { ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { LoadedScene } from '../../scene/loadedScene';
import type { ModelVersion } from '../../api/vem';
import { PROJECT_ID, vem } from '../../api/vem';
import { SEED_CATALOGUE } from '../../loading/library/catalogue';
import { buildTopology } from '../../loading/topology/build';
import type { Envelope, EnvelopeElement, BridgeClass } from '../../thermal/core/envelope';
import { buildEnvelope } from '../../thermal/core/envelope';
import type { FacadePartKind } from '../../thermal/core/envelope';
import { FACADE_COLORS, FACADE_LABELS, facadeRuns, facadeStrips, facadesSvg } from '../../thermal/report/facades';
import type { StudyResult, ThermalStudySettings } from '../../thermal/core/study';
import { BRIDGE_LABEL, DOOR_CLASSES, ELEMENT_LABEL, defaultSettings, envelopeStackGap, junctionSpec, neighbourText, stackMode, studyBuild, studyKey, studyLibrary } from '../../thermal/core/study';
import type { Construction } from '../../thermal/core/types';
import { WallComposerDialog, WallSection, recipeOf, wallLegend } from './WallComposer';
import type { ThermalLibraryState } from './useThermalLibrary';
import type { LeverResult, Plan } from '../../thermal/core/levers';
import { applyLever, wallsEverywhere } from '../../thermal/core/levers';
import type { Cap, JunctionClass } from '../../thermal/core/presets';
import { BUILD_BERNE_A, BUILD_VIEWBOX, STACK_BAND, STACK_BAND_OVERLAP, STACK_GAP, upgradeBuild, wallBands } from '../../thermal/core/presets';
import type { AutoCapsResult } from '../../thermal/core/caps';
import type { MouldRescue } from '../../thermal/core/levers';
import { capAllowed, capKeyOf, capText, capVariants, setClassCap } from '../../thermal/core/caps';
import { InsideCapsBlock } from './InsideCapsCard';
import { QuestionsCard } from './QuestionsCard';
import type { CapLang, PlanModule } from '../../thermal/report/capPlan';
import { CapsCard } from './CapsCard';
import { ClimateSearchLine, VapourCard } from './VapourCard';
import { ElementsCard } from './ElementsCard';
import { LayersCard } from './LayersCard';
import { RequirementFields } from './RequirementFields';
import { BilanPartsTable } from './BilanPartsTable';
import { ContributionsTable } from './ContributionsTable';
import { FaceRegisterTable } from './FaceRegisterTable';
import { studyContributions } from '../../thermal/core/contributions';
import { StatusPanel } from './StatusPanel';
import { JurisdictionCard } from './JurisdictionCard';
import { heatedAE } from '../../thermal/core/jurisdiction';
import { STATUS_ICON, studyStatuses } from '../../thermal/core/statuses';
import { STATUS_LABELS } from '../../thermal/report/statusI18n';
import { clearForeign, migrateThermalSettings } from '../../thermal/core/migrate';
import { SideControls, SidesCard } from './SidesCard';
import { WallTrialCard } from './WallTrialCard';
import { useWallAi } from './wallAi';
import type { ClimateSearchState } from './VapourCard';
import { applyClimateSearch, monthsTyped, needsClimateSearch, placeKey } from '../../thermal/core/climateSearch';
import { capsForSketchup } from '../../thermal/core/capsExport';
import { ReportStep } from './ReportStep';
import { downloadBlob } from '../common';
import { freshImport } from '../newVersion';
import type { UseKey, ZoneSetting } from '../../thermal/core/zones';
import { USE_SOURCE, ZONE_USES, fRsiMin, useOf, zoneConditions } from '../../thermal/core/zones';
import { VERDICT_LABEL } from '../../thermal/core/records';
import { fmtNumber } from '../../thermal/core/units';
import type { DetailRegion, DetailSpec } from '../../thermal/core/detail';
import { studyAsync } from '../../thermal/worker/studyClient';
import { useThermalLibrary } from './useThermalLibrary';
import type { ThermalLibrary } from '../../thermal/library/merge';
import { DetailEditor } from './DetailEditor';
import { MyCapsCard } from './MyCapsCard';
import { FloorEditor, RoofEditor } from './RoofFloorEditor';
import { Records } from './ConstructionsPanel';
import { compareFRsi, fRsiSentence, fmtFRsi } from '../../thermal/core/fRsiCompare';
import { MoistureExtras } from './MoistureExtras';
import { MOISTURE_METHOD_LIMITS } from '../../thermal/core/moisture';
import type { ScenarioRow } from '../../thermal/core/scenarios';
import { changedSinceBaseline, clearBaseline, compareToBaseline, figuresOf, freezeBaseline } from '../../thermal/core/scenarios';

type Step = 'envelope' | 'parts' | 'caps' | 'bilan' | 'solutions' | 'report';
const STEPS: Array<[Step, string]> = [
  ['envelope', '1 Enveloppe & locaux'],
  ['parts', '2 Parois, portes & ponts'],
  ['caps', '3 Capots'],
  ['bilan', '4 Bilan'],
  ['solutions', '5 Solutions'],
  ['report', '6 Rapport'],
];
const USE_COLOR: Record<UseKey, string> = {
  bureau: '#3b82f6',
  reunion: '#6366f1',
  couloir: '#84cc16',
  vestiaire: '#14b8a6',
  douche: '#06b6d4',
  sport: '#f59e0b',
  stockage: '#64748b',
  technique: '#94a3b8',
  autre: '#a855f7',
};
const BRIDGE_COLOR: Record<BridgeClass, string> = {
  'box-junction': '#f97316',
  'corner-out': '#ef4444',
  'corner-in': '#eab308',
  'roof-edge': '#e11d48',
  'floor-edge': '#8b5cf6',
  'roof-junction': '#fb7185',
  'floor-junction': '#a78bfa',
  'stack-edge': '#f43f5e',
  'door-install': '#22c55e',
};
/** Capots proposés pour un type : les permis (intérieur seulement par défaut) + celui déjà choisi pour le type. */
const capOptions = (cls: JunctionClass, s: ThermalStudySettings): Array<Cap | null> => {
  const cur = s.caps[cls];
  return [null, ...capVariants(cls, s), ...(cur && !capAllowed(s, cur) ? [cur] : [])];
};
const capId = (c: Cap | null) => capKeyOf(c);
const n2 = (v: number | undefined, d = 2) => (v === undefined || !Number.isFinite(v) ? '—' : fmtNumber(v, d));

interface Props {
  scene: LoadedScene;
  model?: ModelVersion;
  active: boolean;
  framesVersion: number;
  /** numéros affichés des Viewbox (renumérotées dans l'app) */
  moduleLabels?: Record<string, string>;
  /** donne un nouveau numéro à une Viewbox (toutes les planches suivent) ; rend le message à afficher */
  onRenumber?: (moduleId: string, input: string) => string;
}

/** Réglages enregistrés relus (champs inconnus ignorés, valeurs par défaut sinon). */
function loadSettings(raw: Record<string, unknown> | undefined): ThermalStudySettings {
  const d = defaultSettings();
  if (!raw || raw.version !== 1) return d;
  const r = raw as unknown as Partial<ThermalStudySettings>;
  return { ...d, ...r, build: r.build ? upgradeBuild(r.build) : d.build, door: { ...d.door, ...(r.door ?? {}) }, climate: { ...d.climate, ...(r.climate ?? {}) }, target: { ...d.target, ...(r.target ?? {}) }, overrides: r.overrides ?? {}, locks: r.locks ?? {}, prices: r.prices ?? {}, caps: r.caps ?? {}, capsAt: r.capsAt ?? {}, zones: r.zones ?? {} };
}

export function ThermalPage({ scene, model, active, framesVersion, moduleLabels, onRenumber }: Props) {
  const state = useThermalLibrary();
  const { lib } = state;
  const [step, setStep] = useState<Step>('envelope');
  const [studyId, setStudyId] = useState<string | null>(null);
  const [settings, setSettings] = useState<ThermalStudySettings>(defaultSettings);
  const [loaded, setLoaded] = useState(!model);
  const [result, setResult] = useState<StudyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [levers, setLevers] = useState<LeverResult[] | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [searching, setSearching] = useState<string>('');
  const [detail, setDetail] = useState<DetailSpec | null>(null);
  // type de jonction du détail ouvert (pour « garder mes formes » sur tous ses endroits)
  const [detailCls, setDetailCls] = useState<JunctionClass | null>(null);
  const openDetail = (cls: JunctionClass, cap: Cap | null) => {
    setDetailCls(cls);
    setDetail(junctionSpec(cls, studyBuild(settings, lib).build, cap, settings));
  };
  const [capsBusy, setCapsBusy] = useState('');
  const [autoRes, setAutoRes] = useState<(AutoCapsResult & { rescue?: MouldRescue }) | null>(null);
  // réglages d'avant « Capoter là où il y a un risque » (bouton « ↩ Annuler »)
  const [capsUndo, setCapsUndo] = useState<ThermalStudySettings | null>(null);
  // box ou côté cliqué sur le plan de l'étape 1
  const [pick, setPick] = useState<PlanPick | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const firstSave = useRef(true);

  // étude de cette version du modèle (créée au besoin, réglages repris de la dernière étude du projet)
  useEffect(() => {
    if (!model) return;
    let alive = true;
    (async () => {
      try {
        const studies = await vem.thermalStudies(PROJECT_ID);
        // les études « bâtiment saisi » (T15, sans modèle) ne servent jamais de base à une étude Viewbox
        const viewboxStudies = studies.filter((x) => (x.settings as { mode?: string } | null)?.mode !== 'generic');
        let st = viewboxStudies.find((x) => x.modelVersionId === model.id) ?? null;
        if (!st) {
          const prev = viewboxStudies[0];
          const base = loadSettings(prev?.settings);
          st = await vem.createThermalStudy(PROJECT_ID, { modelVersionId: model.id, settings: { ...base, zones: {}, capsAt: {}, baseline: undefined } as unknown as Record<string, unknown> });
        }
        if (!alive) return;
        setStudyId(st.id);
        // lot 1 : migration tracée (aucune valeur changée en silence), affaire et révision du modèle de cette étude
        const { settings: migrated } = migrateThermalSettings(loadSettings(st.settings));
        const revision = { id: model.id, label: `${model.fileName}`, at: model.createdAt };
        setSettings({ ...migrated, project: { ...(migrated.project ?? {}), id: PROJECT_ID }, revision });
      } catch (e) {
        setError(`Étude non chargée : ${(e as Error).message}`);
      } finally {
        if (alive) setLoaded(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [model]);

  // numéro et nom de l'affaire VEM (identification du calcul ; jamais un rapprochement par ville ou intitulé)
  useEffect(() => {
    if (!loaded || !PROJECT_ID) return;
    let alive = true;
    vem
      .project(PROJECT_ID)
      .then((p) => {
        if (!alive || !p) return;
        setSettings((s) => (s.project?.number === (p.internalNumber ?? undefined) && s.project?.name === p.name ? s : { ...s, project: { id: PROJECT_ID, ...(p.internalNumber ? { number: p.internalNumber } : {}), name: p.name } }));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [loaded]);

  const catMap = useMemo(() => new Map(SEED_CATALOGUE.map((c) => [c.ref, c])), []);
  const topology = useMemo(
    () => buildTopology({ index: scene.index, frames: scene.frames, catalogue: catMap }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scene, framesVersion, catMap],
  );
  const nodeHeight = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of scene.index.nodes) if (n.bboxMm) m.set(n.id, n.bboxMm[4] - n.bboxMm[1]);
    return m;
  }, [scene]);
  const nodeSpan = useMemo(() => {
    const m = new Map<string, [number, number]>();
    for (const n of scene.index.nodes) if (n.bboxMm) m.set(n.id, [n.bboxMm[1], n.bboxMm[4]]);
    return m;
  }, [scene]);
  // clé stable : des réglages copiés (Worker, solutions appliquées) ne recalculent pas l'enveloppe
  const unheatedKey = Object.entries(settings.zones)
    .filter(([, z]) => z.heated === false)
    .map(([id]) => id)
    .sort()
    .join('|');
  const unheated = useMemo(() => new Set(unheatedKey ? unheatedKey.split('|') : []), [unheatedKey]);
  const env: Envelope = useMemo(() => buildEnvelope(topology, { elementHeight: (id) => nodeHeight.get(id), elementSpan: (id) => nodeSpan.get(id), unheated, stackGap: envelopeStackGap(settings) }), [topology, nodeHeight, nodeSpan, unheated, settings.stackGap]);

  // bilan recalculé 0,5 s après un changement
  useEffect(() => {
    if (!loaded || !active) return;
    let alive = true;
    setBusy(true);
    const t = setTimeout(() => {
      studyAsync('run', env, settings, lib)
        .then((a) => {
          if (!alive) return;
          setResult(a.result);
          setBusy(false);
          setError('');
        })
        .catch((e: Error) => {
          if (!alive || e.message === 'remplacé') return;
          setBusy(false);
          setError(e.message);
        });
    }, 500);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [env, settings, lib, loaded, active]);
  // les solutions ne valent que pour les réglages où elles ont été cherchées (calcul, prix, verrous) — figer l'état
  // initial ou remplir la juridiction ne les efface pas (lots 7 / 8 : aucun effet sur le calcul)
  const solutionsKey = useMemo(() => (env ? `${studyKey(env, settings)}|${JSON.stringify([settings.prices ?? {}, settings.locks ?? {}, settings.currency])}` : ''), [env, settings]);
  useEffect(() => {
    setLevers(null);
    setPlan(null);
  }, [solutionsKey]);

  // enregistrement automatique
  useEffect(() => {
    if (!studyId || !loaded) return;
    if (firstSave.current) {
      firstSave.current = false;
      return;
    }
    const t = setTimeout(async () => {
      try {
        const summary = result
          ? { Umean: result.Umean, H: result.H, area: result.area, verdict: result.verdict, verdictBasis: result.verdictBasis, targetVerdict: result.targetVerdict, ...(settings.requirement ? { requirement: settings.requirement.name } : {}), target: settings.target.value, inputKey: result.inputKey, at: new Date().toISOString() }
          : {};
        await vem.saveThermalStudy(studyId, { settings: settings as unknown as Record<string, unknown>, resultsSummary: summary });
        setSaved('✓ Enregistré');
      } catch (e) {
        setSaved(`Non enregistré : ${(e as Error).message}`);
      }
    }, 2000);
    return () => clearTimeout(t);
  }, [settings, result, studyId, loaded]);

  const set = (f: (s: ThermalStudySettings) => ThermalStudySettings) => setSettings((s) => f(s));

  // climat mensuel du lieu : cherché automatiquement quand le lieu change (NASA POWER, lieu par OpenStreetMap — pas
  // d'IA) ; des mois saisis à la main ne sont jamais remplacés ; un échec n'est pas relancé en boucle pour ce lieu
  const [climateSearch, setClimateSearch] = useState<ClimateSearchState>({ status: 'idle' });
  const searchClimate = async (place: string, force = false) => {
    setClimateSearch({ status: 'busy', place });
    try {
      const a = await vem.thermalClimate({ place });
      set((s) => {
        if (placeKey(s.climate.place) !== placeKey(place)) return s;
        if (!force && monthsTyped(s.climate)) return s;
        return { ...s, climate: applyClimateSearch(s.climate, a, new Date().toISOString()) };
      });
      setClimateSearch({ status: 'done', place, found: a.found });
    } catch (e) {
      setClimateSearch({ status: 'error', place, message: (e as Error).message });
    }
  };
  useEffect(() => {
    if (!loaded || !active || !needsClimateSearch(settings.climate)) return;
    const place = settings.climate.place;
    if (climateSearch.place !== undefined && placeKey(climateSearch.place) === placeKey(place) && (climateSearch.status === 'busy' || climateSearch.status === 'error')) return;
    const t = setTimeout(() => void searchClimate(place), 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, active, settings.climate.place, settings.climate.months, settings.climate.monthsAuto, climateSearch.status, climateSearch.place]);
  const setZone = (id: string, patch: Partial<ZoneSetting>) =>
    set((s) => {
      const cur: ZoneSetting = s.zones[id] ?? { use: 'bureau', heated: true };
      return { ...s, zones: { ...s.zones, [id]: { ...cur, ...patch } } };
    });

  const search = async (kind: 'levers' | 'plan', mode: 'impact' | 'price' = 'impact') => {
    setSearching(kind === 'levers' ? 'Évaluation de chaque solution…' : 'Recherche du plan…');
    try {
      const a = await studyAsync(kind, env, settings, lib, { mode, progress: (f) => setSearching(`Évaluation des solutions… ${Math.round(f * 100)} %`) });
      if (kind === 'levers') setLevers(a.levers ?? []);
      else setPlan(a.plan ?? null);
    } catch (e) {
      if ((e as Error).message !== 'remplacé') setError((e as Error).message);
    } finally {
      setSearching('');
    }
  };

  const planModules: PlanModule[] = useMemo(() => topology.modules.map((m) => ({ id: m.id, outline: m.outline, level: m.level })), [topology]);
  useEffect(() => setAutoRes(null), [env]);

  const autoCaps = async (toTarget: boolean) => {
    setCapsBusy(toTarget ? 'Pose des capots jusqu’à l’objectif… (calculs 2D)' : 'Recherche des endroits à risque et du plus petit capot qui suffit… (calculs 2D)');
    try {
      const before = settings;
      const a = await studyAsync('caps', env, settings, lib, { toTarget, progress: (f) => setCapsBusy(`Aucun capot ne suffit à certains endroits : essai des autres solutions… ${Math.round(f * 100)} %`) });
      if (a.caps) {
        setAutoRes(a.caps);
        setResult(a.result);
        setCapsUndo(before);
        set(() => a.caps!.settings);
      }
    } catch (e) {
      if ((e as Error).message !== 'remplacé') setError((e as Error).message);
    } finally {
      setCapsBusy('');
    }
  };

  // capots de l'étude → fichier lu par l'extension SketchUp (blocs à leur place, une balise par code C1, C2…)
  const capsSketchup = () => {
    if (!result) return;
    const file = capsForSketchup(topology, result.locations, studyBuild(settings, lib).build, { model: scene.index.source.fileName, date: new Date().toISOString().slice(0, 10) });
    if (file.skipped.length) setError(`${file.skipped.length} endroit(s) capoté(s) non placés dans le fichier SketchUp : ${file.skipped.map((x) => `${x.label} (${x.reason})`).join(' ; ')}`);
    const base = (scene.index.source.fileName || 'modele').replace(/\.(zip|dae)$/i, '');
    downloadBlob(`${base}_capots-thermiques.json`, new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' }));
  };
  const capsPdf = async (lang: CapLang) => {
    if (!result) return;
    setPdfBusy(true);
    try {
      const [{ renderToStaticMarkup }, { buildPdf, fontsUsed }, { loadFonts }, { capPlanPages, CAP_LABELS }, project] = await Promise.all([
        freshImport(() => import('react-dom/server')),
        freshImport(() => import('../../sheets/pdf/pdf')),
        freshImport(() => import('../../sheets/pdf/assets')),
        freshImport(() => import('../../thermal/report/capPlan')),
        PROJECT_ID ? vem.project(PROJECT_ID).catch(() => null) : Promise.resolve(null),
      ]);
      const name = project ? `${project.internalNumber ? project.internalNumber + ' · ' : ''}${project.name}` : 'Projet';
      const locale = lang === 'en' ? 'en-GB' : lang === 'de' ? 'de-DE' : 'fr-FR';
      const basis = {
        fr: `${settings.climate.place} · θe ${settings.climate.thetaE} °C · objectif U ≤ ${fmtNumber(settings.target.value, 2)} W/m²K · U moyen ${fmtNumber(result.Umean ?? NaN, 3)}`,
        en: `${settings.climate.place} · θe ${settings.climate.thetaE} °C · target U ≤ ${settings.target.value.toFixed(2)} W/m²K · mean U ${(result.Umean ?? NaN).toFixed(3)}`,
        de: `${settings.climate.place} · θe ${settings.climate.thetaE} °C · Ziel U ≤ ${fmtNumber(settings.target.value, 2)} W/m²K · mittleres U ${fmtNumber(result.Umean ?? NaN, 3)}`,
      }[lang];
      const svgs = capPlanPages(planModules, result.locations, { project: name, date: new Date().toLocaleDateString(locale), basis }, lang).map((p) => renderToStaticMarkup(p));
      const fonts = await loadFonts(fontsUsed(svgs));
      const title = CAP_LABELS[lang].title;
      const pdf = await buildPdf(svgs.map((svg) => ({ svg, paper: 'A3' as const, size: { w: 420, h: 297 } })), fonts, { title: `${title} — ${name}`, subject: CAP_LABELS[lang].internal });
      downloadBlob(`${title} ${name.replace(/[\\/:*?"<>|]+/g, '-')}.pdf`, pdf.output('blob'));
    } catch (e) {
      setError(`PDF impossible : ${(e as Error).message}`);
    }
    setPdfBusy(false);
  };

  const stepState = (k: Step) => {
    if (!result) return '·';
    if (k === 'bilan') return result.verdict === 'ok' ? '✔' : result.verdict === 'limit' ? '⚠' : '✖';
    if (k === 'parts') return result.missing.length ? '✖' : '✔';
    if (k === 'caps') return result.locations.some((l) => l.mould && !l.mould.ok) ? '⚠' : '✔';
    if (k === 'envelope') return env.warnings.length ? '⚠' : '✔';
    return '·';
  };

  if (!loaded) return <div className="card"><div className="card-body">Chargement de l’étude thermique…</div></div>;

  return (
    <div data-testid="thermal-page">
      <div className="row" style={{ marginBottom: 10 }}>
        <nav className="tabs">
          {STEPS.map(([k, l]) => (
            <button key={k} className={`tab ${step === k ? 'active' : ''}`} onClick={() => setStep(k)} data-testid={`thermal-step-${k}`}>
              {l} <span style={{ opacity: 0.7 }}>{stepState(k)}</span>
            </button>
          ))}
        </nav>
        <div style={{ flex: 1 }} />
        {result && <Headline r={result} target={settings.target.value} busy={busy} onGo={setStep} />}
        <span className="hint">{saved}</span>
      </div>
      {error && <div className="error-box" style={{ marginBottom: 8 }}>{error}</div>}

      {step === 'envelope' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 3fr) minmax(320px, 2fr)', gap: 12 }} className="thermal-split">
          <div className="card">
            <div className="card-head">
              <h2>Ce que l’app a compris du modèle</h2>
            </div>
            <div className="card-body">
              <EnvelopePlan env={env} topology={topology} zones={settings.zones} labels={moduleLabels} sides={settings.sides} pick={pick} onPick={setPick} north={settings.north ?? 0} />
              <div className="row" style={{ gap: 6, marginTop: 4 }}>
                Nord à
                <input type="number" step={5} style={{ width: 70 }} value={settings.north ?? 0} onChange={(e) => set((s) => ({ ...s, north: ((Number(e.target.value) % 360) + 360) % 360 }))} data-testid="north" />
                ° <span className="hint">sens horaire depuis le haut du plan (0 = axe vert de SketchUp) — orientation des façades du dossier SIA 380/1, sans effet sur le calcul</span>
              </div>
              {pick && <PlanPickPanel pick={pick} env={env} topology={topology} settings={settings} set={set} lib={lib} labels={moduleLabels} onRenumber={onRenumber} setZone={setZone} onClose={() => setPick(null)} />}
              <FacadesView env={env} />
              <div className="hint" style={{ marginTop: 6 }}>
                {env.counts.modules} box chauffées · {env.counts.levels} niveau(x) · {env.counts.facadeJunctions} jonctions de box en façade · {env.counts.outerCorners} angles sortants ·{' '}
                {env.counts.innerCorners} angles rentrants · {env.counts.doors} portes dessinées. Dimensions extérieures.
              </div>
              {env.warnings.map((w) => (
                <div key={w} className="warning" style={{ marginTop: 6 }}>⚠ {w}</div>
              ))}
              <SidesCard env={env} settings={settings} set={set} lib={lib} />
              {(env.counts.levels > 1 || topology.modules.some((m) => m.below.length)) && <StackChoice settings={settings} set={set} />}
              <Quantities env={env} settings={settings} set={set} />
              {result?.faces && <FaceRegisterTable faces={result.faces} />}
            </div>
          </div>
          <div className="card">
            <div className="card-head">
              <h2>Locaux et climat</h2>
            </div>
            <div className="card-body">
              <Climate settings={settings} set={set} search={climateSearch} />
              <table className="list" style={{ marginTop: 10 }} data-testid="zones">
                <thead>
                  <tr>
                    <th>Box</th>
                    <th>Usage</th>
                    <th>Chauffée</th>
                    <th>θi (°C)</th>
                    <th>HR (%)</th>
                    <th title="Humidité calculée d’après l’occupation, l’air neuf et un chauffage à combustion sans évacuation (EN ISO 13788 annexe A)">Personnes</th>
                    <th>Air neuf (m³/h par pers.)</th>
                    <th title="Renouvellements d’air par heure (volume de la box) ; un débit par personne saisi passe avant">Air (vol/h)</th>
                    <th title="Chauffage d’appoint à combustion (propane par défaut) ; cocher « conduit » s’il est raccordé à une évacuation des fumées">Chauffage gaz (kW)</th>
                    <th>Conduit, douches</th>
                  </tr>
                </thead>
                <tbody>
                  {topology.modules.map((m) => {
                    const z = settings.zones[m.id];
                    const c = zoneConditions(z, settings.climate);
                    return (
                      <tr key={m.id}>
                        <td>
                          <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: USE_COLOR[c.use], marginRight: 4 }} />
                          {moduleLabels?.[m.id] ?? m.id}
                        </td>
                        <td>
                          <select value={c.use} onChange={(e) => setZone(m.id, { use: e.target.value as UseKey, theta: undefined, rh: undefined })} data-testid={`zone-${m.id}-use`}>
                            {ZONE_USES.map((u) => (
                              <option key={u.key} value={u.key}>
                                {u.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input type="checkbox" checked={z?.heated !== false} onChange={(e) => setZone(m.id, { heated: e.target.checked })} />
                        </td>
                        <td>
                          <input type="number" style={{ width: 60 }} value={c.theta} onChange={(e) => setZone(m.id, { theta: Number(e.target.value) })} />
                        </td>
                        <td>
                          <input
                            type="number"
                            style={{ width: 60, ...(c.moisture ? { background: '#eff6ff' } : {}) }}
                            value={Math.round(c.rh * 100)}
                            title={c.moisture ? 'Calculée (occupation, air neuf) — taper une valeur la remplace' : undefined}
                            onChange={(e) => setZone(m.id, { rh: Number(e.target.value) / 100 })}
                            data-testid={`zone-${m.id}-rh`}
                          />
                          {c.moisture && (
                            <span title={c.moisture.record.withValues} style={{ color: c.moisture.alerts.length ? '#b45309' : '#1d4ed8' }}>
                              {' '}
                              💧{c.moisture.alerts.includes('saturated') ? ' saturé' : c.moisture.alerts.includes('gas-heater') ? ' gaz' : ''}
                            </span>
                          )}
                        </td>
                        {(['persons', 'perPerson', 'ach', 'gasKW'] as const).map((k) => (
                          <td key={k}>
                            <input
                              type="number"
                              min={0}
                              style={{ width: 56 }}
                              value={z?.moisture?.[k] ?? ''}
                              onChange={(e) => {
                                const v = e.target.value === '' ? undefined : Math.max(0, Number(e.target.value));
                                const mo = { ...(z?.moisture ?? {}), [k]: v };
                                const empty = Object.values(mo).every((x) => x === undefined);
                                setZone(m.id, { moisture: empty ? undefined : mo, rh: undefined });
                              }}
                              data-testid={`zone-${m.id}-${k}`}
                            />
                          </td>
                        ))}
                        <td>
                          <MoistureExtras mo={z?.moisture} onChange={(mo) => setZone(m.id, { moisture: mo, rh: undefined })} testid={`zone-${m.id}`} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {Object.values(settings.zones).some((z) => z?.moisture && z.rh === undefined) && (
                <div className="hint" style={{ marginTop: 4 }} data-testid="moisture-limits">
                  💧 Limites : {MOISTURE_METHOD_LIMITS}.
                </div>
              )}
              <div className="row" style={{ marginTop: 6 }}>
                <span className="hint">Toutes les box :</span>
                <select
                  onChange={(e) => {
                    const use = e.target.value as UseKey;
                    if (!use) return;
                    set((s) => ({ ...s, zones: Object.fromEntries(topology.modules.map((m) => [m.id, { use, heated: s.zones[m.id]?.heated ?? true }])) }));
                    e.target.value = '';
                  }}
                  defaultValue=""
                  style={{ width: 'auto' }}
                >
                  <option value="">— usage —</option>
                  {ZONE_USES.map((u) => (
                    <option key={u.key} value={u.key}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="hint" style={{ marginTop: 6 }}>{USE_SOURCE}.</div>
            </div>
          </div>
        </div>
      )}

      {step === 'parts' && (
        <div style={{ display: 'grid', gap: 12 }}>
          <BuildCard settings={settings} set={set} result={result} lib={lib} state={state} env={env} />
          <VapourCard settings={settings} set={set} result={result} search={climateSearch} onSearch={(force) => void searchClimate(settings.climate.place, force)} />
          <LayersCard settings={settings} set={set} result={result} lib={studyLibrary(settings, lib)} />
          <DoorsCard settings={settings} set={set} result={result} env={env} />
          <BridgesCard settings={settings} set={set} result={result} onDetail={(cls, cap) => openDetail(cls, cap)} />
          <ElementsCard settings={settings} set={set} result={result} lib={lib} />
        </div>
      )}

      {step === 'caps' && (
        <CapsCard
          env={env}
          modules={planModules}
          settings={settings}
          set={set}
          result={result}
          busy={capsBusy}
          auto={autoRes}
          onAuto={autoCaps}
          onUndo={
            capsUndo
              ? () => {
                  const prev = capsUndo;
                  setCapsUndo(null);
                  setAutoRes(null);
                  set(() => prev);
                }
              : undefined
          }
          onDetail={(cls, cap) => openDetail(cls, cap)}
          onPdf={capsPdf}
          pdfBusy={pdfBusy}
          onSketchup={capsSketchup}
        />
      )}
      {step === 'caps' && <MyCapsCard settings={settings} set={set} lib={studyLibrary(settings, lib)} result={result} onDetail={(cls, cap) => openDetail(cls, cap)} />}

      {step === 'bilan' && result && <BilanCard r={result} settings={settings} set={set} env={env} questions={<QuestionsCard result={result} settings={settings} set={set} state={state} onGo={setStep} />} />}
      {step === 'bilan' && result && (
        <JurisdictionCard
          j={settings.jurisdiction}
          onChange={(f) => set((s) => ({ ...s, jurisdiction: f(s.jurisdiction ?? {}) }))}
          project={settings.project}
          who={`${state.me?.firstName ?? ''} ${state.me?.lastName ?? ''}`.trim() || 'utilisateur'}
          AE={topology ? heatedAE(topology.modules.map((m) => ({ id: m.id, outline: m.outline as Array<[number, number]> })), settings.zones) : undefined}
          Ath={result.area}
        />
      )}

      {step === 'solutions' && result && (
        <SolutionsCard
          r={result}
          settings={settings}
          set={set}
          levers={levers}
          plan={plan}
          searching={searching}
          onSearch={search}
          onApply={(change) => set((s) => applyLever(s, { change }))}
          onApplyPlan={(p) => set(() => ({ ...p.settings }))}
        />
      )}
      {step === 'solutions' && result && <WallTrialCard env={env} settings={settings} set={set} lib={lib} result={result} state={state} />}

      {step === 'report' && (
        <ReportStep
          env={env}
          modules={planModules}
          sides={topology.sides.map((x) => ({ id: x.id, a: x.a as [number, number], b: x.b as [number, number] }))}
          settings={settings}
          result={result}
          lib={lib}
          levers={levers}
          plan={plan}
          studyId={studyId}
          model={model}
          sourceFile={scene.index.source.fileName}
        />
      )}

      {detail && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 50, overflow: 'auto', padding: 20 }}>
          <div style={{ maxWidth: 1100, margin: '0 auto' }}>
            <div className="row" style={{ justifyContent: 'flex-end', marginBottom: 6 }}>
              <span className="hint" style={{ flex: 1, color: '#fff' }}>
                Détail calculé pour l’étude (modifiable ici pour essayer ; les modifications ne sont pas gardées dans l’étude).
              </span>
              <button className="btn" onClick={() => setDetail(null)} data-testid="detail-close">
                ✕ Fermer
              </button>
            </div>
            <DetailEditor
              key={detail.key}
              lib={studyLibrary(settings, lib)}
              draft={detail}
              setDraft={(f) => setDetail((d) => (d ? f(d) : d))}
              footer={
                detailCls && (
                  <ShapesFooter
                    cls={detailCls}
                    draft={detail}
                    count={result?.locations.filter((l) => l.cls === detailCls).length ?? 0}
                    onApply={(regions) => {
                      set((s) => ({ ...s, shapes: { ...(s.shapes ?? {}), [detailCls]: regions } }));
                      setDetail(null);
                    }}
                  />
                )
              }
            />
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Verdict en tête de l'étude ; un clic dit pourquoi (A. Pinchart 01.12.2026 : « je ne sais pas changer le fait que ce
 * soit incomplet ») : ce qui manque et où le régler, l'objectif, les endroits à risque, ce qui est à vérifier.
 */
const FIELD_ELEMENT: Record<'roof' | 'floor' | 'wall', string> = { roof: 'toiture', floor: 'plancher', wall: 'murs' };

function Headline({ r, target, busy, onGo }: { r: StudyResult; target: number; busy: boolean; onGo: (s: Step) => void }) {
  const [open, setOpen] = useState(false);
  const risky = r.locations.filter((l) => l.mould && !l.mould.ok).length;
  const fieldRisk = (r.fields ?? []).filter((f) => f.mould && !f.mould.ok);
  return (
    <span style={{ position: 'relative' }}>
      <button className={`badge ${r.verdict === 'ok' ? 'ok' : r.verdict === 'limit' ? 'orange' : 'ko'}`} style={{ fontSize: 13, padding: '4px 10px', cursor: 'pointer', border: 'none' }} onClick={() => setOpen((o) => !o)} data-testid="thermal-headline" title="Pourquoi ?">
        {STATUS_ICON[studyStatuses(r).global.level]} {r.verdictBasis === 'requirement' ? `Exigence ${VERDICT_LABEL[r.verdict]} · U moyen ${n2(r.Umean, 3)} / objectif interne ${n2(target, 2)}` : `U moyen ${n2(r.Umean, 3)} / objectif interne ${n2(target, 2)} W/m²K · ${r.targetVerdict === 'fail' ? '❌ objectif interne dépassé' : VERDICT_LABEL[r.verdict]}`}
        {busy ? ' · calcul…' : ''} ▾
      </button>
      {open && (
        <div className="card" style={{ position: 'absolute', right: 0, top: '110%', zIndex: 30, width: 460, maxHeight: 420, overflow: 'auto' }} data-testid="thermal-why">
          <div className="card-body">
            {r.missing.length > 0 && (
              <>
                <b>Incomplet — il manque :</b>
                <ul style={{ margin: '4px 0 8px 18px' }}>
                  {r.missing.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
                <button className="btn small" onClick={() => onGo('parts')}>
                  Aller à l’étape 2
                </button>
              </>
            )}
            {r.requirements?.rows.some((x) => x.verdict === 'fail') && (
              <div style={{ marginTop: 6 }} data-testid="thermal-why-requirement">
                Exigence non respectée : {r.requirements.rows.filter((x) => x.verdict === 'fail').map((x) => `${x.label} (calculé ${n2(x.value, 3)})`).join(' ; ')}.{' '}
                <button className="btn small" onClick={() => onGo('solutions')}>
                  Voir les solutions
                </button>
              </div>
            )}
            {r.Umean !== undefined && r.Umean > target + 1e-9 && (
              <div style={{ marginTop: 6 }}>
                U moyen {n2(r.Umean, 3)} &gt; {r.verdictBasis === 'requirement' ? 'objectif interne' : 'objectif'} {n2(target, 2)} W/m²K.{' '}
                <button className="btn small" onClick={() => onGo('solutions')}>
                  Voir les solutions
                </button>
              </div>
            )}
            {risky > 0 && (
              <div style={{ marginTop: 6 }}>
                {risky} endroit{risky > 1 ? 's' : ''} avec risque de moisissure / condensation (ne rend pas l’étude incomplète).{' '}
                <button className="btn small" onClick={() => onGo('caps')}>
                  Étape 3 Capots
                </button>
              </div>
            )}
            {fieldRisk.length > 0 && (
              <div style={{ marginTop: 6 }} data-testid="thermal-why-fields">
                Ligne froide en partie courante : {fieldRisk.map((f) => `${FIELD_ELEMENT[f.element]} au droit des ${f.name} (fRsi ${(() => { const c = compareFRsi(f.fRsi, f.mould ? Math.max(f.mould.fMin, f.mould.fDew) : undefined); return c ? fRsiSentence(c) : fmtFRsi(f.fRsi); })()})`).join(' ; ')}.{' '}
                <button className="btn small" onClick={() => onGo('parts')}>
                  Étape 2
                </button>
              </div>
            )}
            {r.toVerify.length > 0 && (
              <div className="hint" style={{ marginTop: 6 }}>
                {r.toVerify.length} valeur{r.toVerify.length > 1 ? 's' : ''} à vérifier
                {r.moistureToVerify?.length ? ` (dont ${r.moistureToVerify.length} pour l’humidité seulement : sans effet sur le bilan énergétique)` : ' (rendent le verdict « limite » au mieux)'}.{' '}
                <button className="btn small" onClick={() => onGo('bilan')} data-testid="thermal-why-questions">
                  Répondre aux questions
                </button>
              </div>
            )}
            {!r.missing.length && r.verdict === 'ok' && <div>{r.verdictBasis === 'requirement' ? 'Exigence respectée, rien ne manque.' : 'Objectif interne atteint, rien ne manque.'}</div>}
            <div className="hint" style={{ marginTop: 6 }} data-testid="thermal-why-global">
              Conclusion globale : {STATUS_LABELS.fr.global(studyStatuses(r).global)} — détail des quatre statuts à l’étape 4 Bilan.
            </div>
          </div>
        </div>
      )}
    </span>
  );
}

function EnvelopePlan({
  env,
  topology,
  zones,
  labels,
  sides,
  pick,
  onPick,
  north,
}: {
  env: Envelope;
  topology: ReturnType<typeof buildTopology>;
  zones: Record<string, ZoneSetting>;
  labels?: Record<string, string>;
  sides?: ThermalStudySettings['sides'];
  pick?: PlanPick | null;
  onPick?: (p: PlanPick | null) => void;
  /** direction du nord (°, sens horaire depuis le haut du plan) : flèche « N » */
  north?: number;
}) {
  const pts = topology.modules.flatMap((m) => m.outline);
  if (!pts.length) return <div className="hint">Aucune Viewbox dans le modèle.</div>;
  const x0 = Math.min(...pts.map((p) => p[0])) - 1500;
  const x1 = Math.max(...pts.map((p) => p[0])) + 1500;
  const y0 = Math.min(...pts.map((p) => p[1])) - 1500;
  const y1 = Math.max(...pts.map((p) => p[1])) + 1500;
  const W = x1 - x0;
  const H = y1 - y0;
  const sw = Math.max(W, H) / 400;
  const runs = facadeRuns(env.facades);
  const kindsUsed = (['mur', 'vitre', 'fenetre', 'porte', 'ouvert'] as FacadePartKind[]).filter((k) => env.facades.some((f) => f.parts.some((p) => p.kind === k)));
  return (
    <svg viewBox={`${x0} ${y0} ${W} ${H}`} style={{ width: '100%', maxHeight: 460, background: '#0c0e12', borderRadius: 6 }} data-testid="thermal-plan">
      {topology.modules.map((m) => {
        const z = zoneConditions(zones[m.id]);
        const heated = zones[m.id]?.heated !== false;
        const c = m.outline.reduce((a, p) => [a[0] + p[0] / m.outline.length, a[1] + p[1] / m.outline.length], [0, 0]);
        return (
          <g key={m.id}>
            <polygon
              points={m.outline.map((p) => p.join(',')).join(' ')}
              fill={heated ? USE_COLOR[z.use] : '#334155'}
              fillOpacity={heated ? 0.35 : 0.2}
              stroke={pick?.kind === 'box' && pick.id === m.id ? '#facc15' : '#475569'}
              strokeWidth={pick?.kind === 'box' && pick.id === m.id ? sw * 4 : sw}
              strokeDasharray={heated ? undefined : `${sw * 4} ${sw * 3}`}
              style={{ cursor: onPick ? 'pointer' : undefined }}
              onClick={() => onPick?.({ kind: 'box', id: m.id })}
              data-testid={`plan-box-${m.id}`}
            />
            <text x={c[0]} y={c[1]} fontSize={Math.max(W, H) / 60} fill="#e2e8f0" textAnchor="middle" dominantBaseline="middle" style={{ pointerEvents: 'none' }}>
              {labels?.[m.id] ?? m.id}
            </text>
          </g>
        );
      })}
      {facadeStrips(env.facades, sw * 3).map((st) => (
        <line key={st.key} x1={st.p0[0]} y1={st.p0[1]} x2={st.p1[0]} y2={st.p1[1]} stroke={st.color} strokeWidth={sw * 4} strokeDasharray={st.kind === 'ouvert' ? `${sw * 5} ${sw * 3}` : undefined} data-facade={st.kind} style={{ pointerEvents: 'none' }} />
      ))}
      {/* côtés extérieurs cliquables : ce qu'il y a derrière (dehors / bâtiment chauffé / local non chauffé) */}
      {env.facades.map((f) => {
        const ex = sides?.[f.id]?.exposure;
        const sel = pick?.kind === 'side' && pick.id === f.id;
        const o = sw * 10;
        const a: [number, number] = [f.a[0] + f.normal[0] * o, f.a[1] + f.normal[1] * o];
        const b: [number, number] = [f.b[0] + f.normal[0] * o, f.b[1] + f.normal[1] * o];
        return (
          <g key={`side-${f.id}`}>
            {(ex || sel) && <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={sel ? '#facc15' : ex === 'heated' ? '#22c55e' : '#f59e0b'} strokeWidth={sw * 3} strokeDasharray={sel ? undefined : `${sw * 6} ${sw * 3}`} style={{ pointerEvents: 'none' }} />}
            <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="transparent" strokeWidth={sw * 14} style={{ cursor: onPick ? 'pointer' : undefined }} onClick={() => onPick?.({ kind: 'side', id: f.id })} data-testid={`plan-side-${f.id}`} data-exposure={ex ?? 'outside'} />
          </g>
        );
      })}
      {runs.map((r) => (
        <text key={r.letter} x={r.mid[0] + r.normal[0] * sw * 22} y={r.mid[1] + r.normal[1] * sw * 22} fontSize={Math.max(W, H) / 45} fontWeight={700} fill="#f8fafc" textAnchor="middle" dominantBaseline="middle" data-testid={`facade-letter-${r.letter}`}>
          {r.letter}
        </text>
      ))}
      {env.bridges
        .filter((b) => b.segment)
        .map((b) => (
          <line key={b.id} x1={b.segment![0][0]} y1={b.segment![0][1]} x2={b.segment![1][0]} y2={b.segment![1][1]} stroke={BRIDGE_COLOR[b.cls]} strokeWidth={sw * 2.5} strokeDasharray={`${sw * 6} ${sw * 4}`} />
        ))}
      {env.bridges
        .filter((b) => b.cls === 'box-junction' || b.cls === 'corner-out' || b.cls === 'corner-in' || b.cls === 'door-install')
        .map((b) => (
          <circle key={b.id} cx={b.at[0]} cy={b.at[1]} r={sw * (b.cls === 'door-install' ? 6 : 9)} fill={BRIDGE_COLOR[b.cls]} stroke="#000" strokeWidth={sw} />
        ))}
      <g fontSize={Math.max(W, H) / 70}>
        {(['box-junction', 'corner-out', 'corner-in', 'roof-junction', 'door-install'] as BridgeClass[]).map((k, i) => (
          <g key={k} transform={`translate(${x0 + W * 0.02}, ${y0 + H * 0.04 + i * (Math.max(W, H) / 45)})`}>
            <circle r={sw * 8} fill={BRIDGE_COLOR[k]} />
            <text x={sw * 14} dominantBaseline="middle" fill="#cbd5e1">
              {BRIDGE_LABEL[k]}
            </text>
          </g>
        ))}
        {kindsUsed.map((k, i) => (
          <g key={k} transform={`translate(${x0 + W * 0.02}, ${y0 + H * 0.04 + (5 + i) * (Math.max(W, H) / 45)})`}>
            <rect x={-sw * 8} y={-sw * 3} width={sw * 16} height={sw * 6} fill={FACADE_COLORS[k].plan} />
            <text x={sw * 14} dominantBaseline="middle" fill="#cbd5e1">
              {FACADE_LABELS.fr.kinds[k]}
            </text>
          </g>
        ))}
      </g>
      {north !== undefined && (
        <g transform={`translate(${x1 - 700} ${y0 + 700}) rotate(${north})`} data-testid="plan-north">
          <path d={`M 0 -500 L 160 250 L 0 120 L -160 250 Z`} fill="#e5e7eb" />
          <text x={0} y={-560} fontSize={260} fill="#e5e7eb" textAnchor="middle">
            N
          </text>
        </g>
      )}
    </svg>
  );
}

/**
 * Box posée sur une box : ce qu'il y a entre la toiture du bas et le plancher du haut (A. Pinchart 01.12.2026 : un
 * parement pas isolé la plupart du temps, ou réisolé par l'extérieur sur toute la hauteur).
 */
function StackChoice({ settings, set }: { settings: ThermalStudySettings; set: (f: (s: ThermalStudySettings) => ThermalStudySettings) => void }) {
  const insulated = stackMode(settings) === 'insulated';
  const gap = settings.build.stack?.gap ?? STACK_GAP;
  const band = settings.stackBand ?? STACK_BAND;
  return (
    <div style={{ marginTop: 10, padding: 8, border: '1px solid var(--line, #e5e7eb)', borderRadius: 6 }} data-testid="stack-choice">
      <b>Entre deux niveaux (box posée sur une box)</b>
      <label className="row" style={{ marginTop: 4, gap: 6 }}>
        <input type="radio" name="stack-gap" checked={!insulated} onChange={() => set((s) => ({ ...s, stackGap: undefined }))} data-testid="stack-open" />
        Parement non isolé (ou rien) : le vide est froid, toiture du bas et plancher du haut comptés comme extérieurs
      </label>
      <label className="row" style={{ marginTop: 2, gap: 6 }}>
        <input type="radio" name="stack-gap" checked={insulated} onChange={() => set((s) => ({ ...s, stackGap: 'insulated' }))} data-testid="stack-insulated" />
        Réisolé par l’extérieur sur toute la hauteur (rive du bas, vide, rive du haut) : le vide est chaud
      </label>
      {insulated && (
        <div className="row" style={{ marginTop: 4, gap: 12, flexWrap: 'wrap' }}>
          <label className="row" style={{ gap: 6 }}>
            Isolant PIR
            <input
              type="number"
              min={10}
              step={10}
              style={{ width: 70 }}
              value={band}
              onChange={(e) => {
                const v = Math.max(10, Number(e.target.value) || STACK_BAND);
                set((s) => ({ ...s, stackBand: v === STACK_BAND ? undefined : v }));
              }}
              data-testid="stack-band"
            />
            mm
          </label>
          <label className="row" style={{ gap: 6 }}>
            Hauteur du vide entre la toiture du bas et la rive de plancher du haut
            <input
              type="number"
              min={0}
              step={5}
              style={{ width: 70 }}
              value={gap}
              onChange={(e) => {
                const v = Math.max(0, Number(e.target.value) || 0);
                set((s) => ({ ...s, build: { ...s.build, stack: v === STACK_GAP ? undefined : { gap: v } } }));
              }}
              data-testid="stack-gap"
            />
            mm
          </label>
        </div>
      )}
      <div className="hint">
        {insulated
          ? `Coupe « Jonction entre niveaux » calculée (étape 2) avec ${band} mm de PIR devant les rives et le vide (débord de ${STACK_BAND_OVERLAP} mm sur les murs). Vide de ${gap} mm = gabarit Viewbox (rives à 290 mm d’entraxe), à confirmer sur une installation à étages.`
          : 'Le parement abrite du vent mais n’isole pas : le vide est compté comme l’air extérieur (prudent). La box du bas a une toiture et une rive haute exposées, la box du haut un plancher et une rive basse exposés.'}
      </div>
    </div>
  );
}

/** Façades vues de l'extérieur (une par ligne de côtés de box), sur fond clair. */
function FacadesView({ env }: { env: Envelope }) {
  const [open, setOpen] = useState(true);
  const runs = useMemo(() => facadeRuns(env.facades), [env]);
  const drawn = useMemo(() => facadesSvg(runs, { x: 10, y: 10, w: 980 }, 'fr', { maxScale: 0.1, text: 15 }), [runs]);
  if (!runs.length) return null;
  return (
    <div style={{ marginTop: 10 }} data-testid="facades">
      <div className="row">
        <b style={{ flex: 1 }}>Façades ({runs.length}) — vues de l’extérieur</b>
        <button className="btn small" onClick={() => setOpen(!open)}>
          {open ? 'Masquer' : 'Afficher'}
        </button>
      </div>
      {open && (
        <>
          <svg viewBox={`0 0 1000 ${Math.ceil(drawn.height + 20)}`} style={{ width: '100%', background: '#fff', borderRadius: 6, marginTop: 6 }} data-testid="facades-svg" dangerouslySetInnerHTML={{ __html: drawn.svg }} />
          <div className="hint">{FACADE_LABELS.fr.note}</div>
        </>
      )}
    </div>
  );
}

function Quantities({ env, settings, set }: { env: Envelope; settings: ThermalStudySettings; set: (f: (s: ThermalStudySettings) => ThermalStudySettings) => void }) {
  const areas: EnvelopeElement[] = ['wall', 'roof', 'floor', 'door', 'glazing'];
  const lens: BridgeClass[] = ['box-junction', 'corner-out', 'corner-in', 'roof-edge', 'floor-edge', 'roof-junction', 'floor-junction', 'stack-edge', 'door-install'];
  const row = (key: string, label: string, detected: number, value: number | undefined, unit: string, onSet: (v: number | undefined) => void) => (
    <tr key={key}>
      <td>{label}</td>
      <td style={{ textAlign: 'right' }}>{fmtNumber(detected, 1)}</td>
      <td>
        <input type="number" step={0.1} style={{ width: 90 }} value={value ?? ''} placeholder="modèle" onChange={(e) => onSet(e.target.value === '' ? undefined : Number(e.target.value))} data-testid={`qty-${key}`} />
      </td>
      <td className="hint">{unit}</td>
    </tr>
  );
  return (
    <table className="list" style={{ marginTop: 10 }} data-testid="quantities">
      <thead>
        <tr>
          <th>Quantité</th>
          <th style={{ textAlign: 'right' }}>Modèle</th>
          <th>Saisie</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {areas.map((e) =>
          row(e, ELEMENT_LABEL[e], env.totals[e], settings.overrides.areas?.[e], 'm²', (v) =>
            set((s) => ({ ...s, overrides: { ...s.overrides, areas: { ...s.overrides.areas, [e]: v } } })),
          ),
        )}
        {lens.map((c) =>
          row(c, BRIDGE_LABEL[c], env.lengths[c] ?? 0, settings.overrides.lengths?.[c], 'm', (v) =>
            set((s) => ({ ...s, overrides: { ...s.overrides, lengths: { ...s.overrides.lengths, [c]: v } } })),
          ),
        )}
      </tbody>
    </table>
  );
}

function Climate({ settings, set, search }: { settings: ThermalStudySettings; set: (f: (s: ThermalStudySettings) => ThermalStudySettings) => void; search: ClimateSearchState }) {
  const c = settings.climate;
  const upd = (patch: Partial<typeof c>) =>
    set((s) => ({ ...s, climate: { ...s.climate, ...patch, source: patch.thetaE !== undefined || patch.thetaEMould !== undefined ? 'saisi dans l’étude' : s.climate.source } }));
  return (
    <div>
      <div className="row">
        <label style={{ flex: 1, minWidth: 140 }}>
          Lieu
          <input type="text" value={c.place} onChange={(e) => upd({ place: e.target.value })} data-testid="climate-place" />
        </label>
        <label style={{ width: 120 }}>
          θe de calcul (°C)
          <input type="number" value={c.thetaE} onChange={(e) => upd({ thetaE: Number(e.target.value) })} data-testid="climate-thetaE" />
        </label>
        <label style={{ width: 150 }}>
          Mois le plus froid (°C)
          <input type="number" value={c.thetaEMould ?? c.thetaE} onChange={(e) => upd({ thetaEMould: Number(e.target.value) })} data-testid="climate-thetaEMould" />
        </label>
      </div>
      <div className="hint" style={{ marginTop: 4 }}>
        {c.source}. Le U et le R ne dépendent pas du climat ; θe de calcul sert à la condensation, la moyenne du mois le plus froid au risque de moisissure (EN ISO 13788).
      </div>
      <ClimateSearchLine climate={c} search={search} />
    </div>
  );
}

function BuildCard({
  settings,
  set,
  result,
  lib,
  state,
  env,
}: {
  settings: ThermalStudySettings;
  set: (f: (s: ThermalStudySettings) => ThermalStudySettings) => void;
  result: StudyResult | null;
  lib: ThermalLibrary;
  state: ThermalLibraryState;
  env: Envelope;
}) {
  const b = settings.build;
  const wlib = useMemo(() => studyLibrary(settings, lib), [settings, lib]);
  const walls = [...wlib.constructions.values()].filter((c) => c.element === 'wall');
  const [compose, setCompose] = useState<'new' | 'edit' | null>(null);
  // paroi des murs telle que dessinée dans les détails (coupe en plan d'une période des montants)
  const drawn = useMemo(() => {
    try {
      return studyBuild(settings, lib);
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.wall, settings.customWalls, settings.lining, settings.wallPose, settings.build, lib]);
  const current = wlib.constructions.get(settings.wall);
  const pose = settings.wallPose && settings.wallPose.out > 0 ? settings.wallPose : null;
  const claddingFlush = !pose && !!settings.wallPose?.cladding;
  // lame d'air ventilée + bardage de la paroi dessinée (hors calcul) : « à fleur » les met devant les poteaux
  const ventedExt = drawn?.build.wall.draw ? wallBands(drawn.build.wall.draw).ext : 0;
  const setPose = (p: ThermalStudySettings['wallPose'] | undefined) => set((s) => ({ ...s, wallPose: p && (p.out > 0 || p.cladding) ? p : undefined }));
  const useWall = (c: Construction) => {
    set((s) => ({ ...s, customWalls: [...(s.customWalls ?? []).filter((x) => x.key !== c.key), c], wall: c.key }));
    setCompose(null);
  };
  const aiWall = useWallAi();
  const setB = (f: (x: typeof b) => typeof b) => set((s) => ({ ...s, build: f(s.build) }));
  const num = (v: number, onChange: (n: number) => void, testid?: string, w = 70) => (
    <input type="number" style={{ width: w }} value={v} onChange={(e) => onChange(Number(e.target.value))} data-testid={testid} />
  );
  return (
    <div className="card" data-testid="build-card">
      <div className="card-head">
        <h2>Parois</h2>
        <div style={{ flex: 1 }} />
        <button className="btn small" onClick={() => setB(() => BUILD_VIEWBOX)} title="Construction décrite le 30.11.2026" data-testid="build-viewbox">
          ↺ Viewbox standard
        </button>
        <button
          className="btn small"
          onClick={() => setB(() => BUILD_BERNE_A)}
          title="Rives C 163 × 80 × 4, panneau de toiture 45 et plaque de plancher posés entre les rives (seul l’EPDM couvre l’acier des rives) — mesuré dans le DAE de Berne le 02.12.2026"
          data-testid="build-permabox"
        >
          Permabox (Berne)
        </button>
      </div>
      <div className="card-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
        <div>
          <b>Murs</b> — U = {n2(result?.U.wall, 3)} W/m²K
          <select value={settings.wall} onChange={(e) => set((s) => ({ ...s, wall: e.target.value }))} style={{ marginTop: 4 }} data-testid="wall-construction">
            {walls.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name}
              </option>
            ))}
          </select>
          <label className="row" style={{ marginTop: 6 }}>
            Doublage intérieur PIR (mm)
            {num(settings.lining?.t ?? 0, (t) => set((s) => ({ ...s, lining: t > 0 ? { t, lambda: 0.022 } : undefined })), 'lining-t')}
          </label>
          <div className="row" style={{ marginTop: 6, gap: 6, flexWrap: 'wrap' }}>
            <button className="btn small" onClick={() => setCompose('new')} data-testid="wall-compose">
              🧱 Composer une paroi…
            </button>
            {recipeOf(current) && (
              <button className="btn small" onClick={() => setCompose('edit')} data-testid="wall-compose-edit">
                ✎ Modifier cette paroi
              </button>
            )}
          </div>
          {drawn?.build.wall.draw ? (
            <div className="hint" data-testid="wall-drawn-note">
              Les coupes des ponts thermiques dessinent cette paroi : couches, montants{drawn.build.wall.draw.framing ? ` ${drawn.build.wall.draw.framing.name} tous les ${drawn.build.wall.draw.framing.spacing} mm` : ''}, membranes, lame d’air ventilée et bardage.
            </div>
          ) : (
            <div className="hint">Les détails des jonctions utilisent un panneau de {drawn?.build.wall.t ?? b.wall.t} mm (âme λ {fmtNumber(drawn?.build.wall.core ?? b.wall.core, 3)}) posé à {b.wall.recess} mm de la face extérieure.</div>
          )}
          {drawn?.build.wall.draw && (
            <div className="wall-pose" data-testid="wall-pose" style={{ marginTop: 8, padding: 8, border: '1px solid var(--line, #e5e7eb)', borderRadius: 6 }}>
              <b>Pose de la paroi</b>
              {drawn.build.wall.draw.pose?.fromLayers ? (
                <div className="hint" data-testid="wall-pose-layers" style={{ marginTop: 4 }}>
                  Donnée par la paroi : ses couches cochées « par l’extérieur » ({fmtNumber(drawn.build.wall.draw.pose.out, 0)} mm) passent tout autour, devant les poteaux et les rives ; le reste est entre les poteaux. Pour changer : « ✎ Modifier cette paroi ».
                </div>
              ) : (
              <>
              <label className="row" style={{ marginTop: 4, gap: 6 }}>
                <input type="radio" name="wall-pose" checked={!pose && !claddingFlush} onChange={() => setPose(undefined)} data-testid="wall-pose-flush" />
                {ventedExt > 0 ? `À fleur de la box — pare-pluie au nu des poteaux, lame d’air et bardage devant (${fmtNumber(ventedExt, 0)} mm)` : 'À fleur de la box — rien par l’extérieur'}
              </label>
              {ventedExt > 0 && (
                <label className="row" style={{ marginTop: 2, gap: 6 }}>
                  <input type="radio" name="wall-pose" checked={claddingFlush} onChange={() => setPose({ out: 0, overPosts: false, overRims: false, cladding: true })} data-testid="wall-pose-cladding" />
                  Bardage à fleur de la box — lame d’air et bardage entre les poteaux
                </label>
              )}
              <label className="row" style={{ marginTop: 2, gap: 6 }}>
                <input type="radio" name="wall-pose" checked={!!pose} onChange={() => setPose({ out: 40, overPosts: false, overRims: false })} data-testid="wall-pose-out" />
                Dépasse vers l’extérieur de
                <input
                  type="number"
                  min={0}
                  step={5}
                  style={{ width: 70 }}
                  value={pose?.out ?? 0}
                  disabled={!pose}
                  onChange={(e) => setPose({ out: Math.max(0, Number(e.target.value) || 0), overPosts: pose?.overPosts ?? false, overRims: pose?.overRims ?? false })}
                  data-testid="wall-pose-mm"
                />
                mm
              </label>
              {pose && (
                <div style={{ marginLeft: 22 }}>
                  <label className="row" style={{ gap: 6 }}>
                    <input type="checkbox" checked={pose.overPosts} onChange={(e) => setPose({ ...pose, overPosts: e.target.checked })} data-testid="wall-pose-posts" />
                    passe aussi devant les poteaux
                  </label>
                  <label className="row" style={{ gap: 6 }}>
                    <input type="checkbox" checked={pose.overRims} onChange={(e) => setPose({ ...pose, overRims: e.target.checked })} data-testid="wall-pose-rims" />
                    remonte / descend devant les rives (toiture, plancher)
                  </label>
                </div>
              )}
              <div className="hint">
                {!pose && ventedExt > 0 && !claddingFlush
                  ? 'Tout ce qui est calculé (isolant, montants, pare-vapeur, plaque) est dans l’épaisseur de la box ; le pare-pluie est au nu extérieur des poteaux et revient sur eux ; la lame d’air ventilée et le bardage passent devant les poteaux et les rives (hors calcul). Les poteaux et les rives se réisolent par l’intérieur (« Réisolation par l’intérieur » ci-dessous, ou endroit par endroit à l’étape 3).'
                  : !pose
                  ? `${claddingFlush ? 'Le bardage est au nu de la box : lame d’air et bardage entre les poteaux, rien devant. ' : ''}Le mur reste dans l’épaisseur de la box : les poteaux et les rives ne sont pas couverts par l’extérieur, ils se réisolent par l’intérieur (« Réisolation par l’intérieur » ci-dessous, ou endroit par endroit à l’étape 3).`
                  : `Le mur sort de ${pose.out} mm ${pose.overPosts ? 'et couvre les poteaux' : 'entre les poteaux (les poteaux restent à nu dehors)'}, ${pose.overRims ? 'et couvre les rives' : 'sans remonter sur la toiture ni descendre sur le plancher (rives réisolées par l’intérieur)'}.`}
              </div>
              </>
              )}
            </div>
          )}
          <InsideCapsBlock settings={settings} set={set} env={env} result={result} />
          {drawn && (
            <div style={{ marginTop: 8 }}>
              <WallSection spec={drawn.wall.spec} lib={wlib} legend={wallLegend(drawn.build, wlib)} height={150} />
              {drawn.build.wall.draw?.framing && drawn.wall.d.Ueq !== undefined && (
                <div className="hint">U avec les montants (calcul 2D d’une période) : {fmtNumber(drawn.wall.d.Ueq, 3)} W/m²K</div>
              )}
            </div>
          )}
          {compose && (
            <WallComposerDialog
              lib={wlib}
              initial={compose === 'edit' ? recipeOf(current) : undefined}
              canEdit={state.canEdit}
              onClose={() => setCompose(null)}
              onUse={useWall}
              onMemorize={async (c) => {
                await state.save('construction', c);
                useWall(c);
              }}
              advise={async (r) => (await studyAsync('advice', env, settings, lib, { recipe: r })).advice ?? []}
              trial={async (c) => {
                const t = await studyAsync('trial', env, { ...settings, customWalls: [...(settings.customWalls ?? []).filter((x) => x.key !== c.key), c], wall: c.key, sides: wallsEverywhere(settings.sides) }, lib);
                return { Umean: t.result.Umean, H: t.result.H, before: result?.Umean };
              }}
              aiDescribe={aiWall.enabled ? (text) => aiWall.run(text, lib) : undefined}
            />
          )}
        </div>
        <RoofEditor b={b} setB={setB} lib={wlib} U={result?.U.roof} field={result?.fields?.find((f) => f.element === 'roof')} />
        <FloorEditor b={b} setB={setB} lib={wlib} U={result?.U.floor} field={result?.fields?.find((f) => f.element === 'floor')} />
        <div className="hint" style={{ gridColumn: '1 / -1' }}>
          Rives {b.rim.name}, poteaux {b.post.b} × {b.post.b} × {b.post.t} vides, {b.postJoint.name.toLowerCase()} entre les poteaux de deux box
          {b.roof.inRim ? ', panneau de toiture posé entre les rives (seule la membrane couvre les rives)' : ''}
          {b.floor.inRim ? ', plaque de plancher posée entre les rives (revêtement au niveau du haut des rives)' : ''}. Source : {b.source.ref}.
        </div>
      </div>
    </div>
  );
}

function DoorsCard({ settings, set, result, env }: { settings: ThermalStudySettings; set: (f: (s: ThermalStudySettings) => ThermalStudySettings) => void; result: StudyResult | null; env: Envelope }) {
  const d = settings.door;
  const A = settings.overrides.areas?.door ?? env.totals.door;
  const needed = result?.doorNeeded;
  return (
    <div className="card" data-testid="doors-card">
      <div className="card-head">
        <h2>Portes et vitrages ({fmtNumber(A, 1)} m² de portes)</h2>
      </div>
      <div className="card-body">
        <div className="row">
          <label className="row">
            <input type="radio" checked={d.mode === 'recommended'} onChange={() => set((s) => ({ ...s, door: { ...s.door, mode: 'recommended' } }))} data-testid="door-recommended" />
            Porte conseillée par l’outil
          </label>
          <label className="row">
            <input type="radio" checked={d.mode === 'class'} onChange={() => set((s) => ({ ...s, door: { ...s.door, mode: 'class', U: s.door.U ?? 1.3 } }))} data-testid="door-class" />
            Classe
            <select value={d.mode === 'class' ? d.U : ''} disabled={d.mode !== 'class'} onChange={(e) => set((s) => ({ ...s, door: { ...s.door, U: Number(e.target.value) } }))} style={{ width: 'auto' }}>
              {DOOR_CLASSES.map((u) => (
                <option key={u} value={u}>
                  U ≤ {fmtNumber(u, 1)}
                </option>
              ))}
            </select>
          </label>
          <label className="row">
            <input type="radio" checked={d.mode === 'custom'} onChange={() => set((s) => ({ ...s, door: { ...s.door, mode: 'custom', U: s.door.U ?? 2 } }))} data-testid="door-custom" />
            Ma porte : U =
            <input type="number" step={0.1} style={{ width: 70 }} value={d.mode === 'custom' ? (d.U ?? '') : ''} disabled={d.mode !== 'custom'} onChange={(e) => set((s) => ({ ...s, door: { ...s.door, U: Number(e.target.value) } }))} data-testid="door-u" />
            W/m²K
          </label>
          <label className="row">
            ψ de pose
            <input type="number" step={0.01} style={{ width: 70 }} value={d.psi} onChange={(e) => set((s) => ({ ...s, door: { ...s.door, psi: Number(e.target.value) } }))} />
            W/mK
          </label>
        </div>
        {(settings.overrides.areas?.glazing ?? env.totals.glazing) > 0 && (
          <div className="row" style={{ marginTop: 8 }}>
            <b>Vitrages ({fmtNumber(settings.overrides.areas?.glazing ?? env.totals.glazing, 1)} m²)</b> Uw =
            <input
              type="number"
              step={0.1}
              style={{ width: 80 }}
              value={settings.glazingU ?? ''}
              placeholder={fmtNumber(result?.U.glazing ?? 5.56, 2)}
              onChange={(e) => set((s) => ({ ...s, glazingU: e.target.value === '' ? undefined : Number(e.target.value) }))}
              data-testid="glazing-u"
            />
            W/m²K <span className="hint">(vide = simple vitrage 10 mm calculé)</span>
          </div>
        )}
        <div style={{ marginTop: 8 }} data-testid="door-needed">
          {needed === undefined ? (
            <span className="hint">Aucune porte dans le modèle (saisis la surface à l’étape 1 s’il en faut).</span>
          ) : needed < 0 ? (
            <span className="badge ko">Même une porte parfaite ne suffit pas : le reste de l’enveloppe dépasse déjà l’objectif (voir Solutions).</span>
          ) : (
            <span className={`badge ${needed >= 0.8 ? 'ok' : 'orange'}`}>
              Pour atteindre U moyen ≤ {fmtNumber(settings.target.value, 2)}, il faut des portes de U ≤ {fmtNumber(needed, 2)} W/m²K (le reste inchangé).
            </span>
          )}
          <span className="hint" style={{ marginLeft: 8 }}>
            Retenu : U {n2(result?.U.door, 2)} — {result?.U.doorFrom}.
          </span>
        </div>
      </div>
    </div>
  );
}

function BridgesCard({
  settings,
  set,
  result,
  onDetail,
}: {
  settings: ThermalStudySettings;
  set: (f: (s: ThermalStudySettings) => ThermalStudySettings) => void;
  result: StudyResult | null;
  onDetail: (cls: JunctionClass, cap: Cap | null) => void;
}) {
  return (
    <div className="card" data-testid="bridges-card">
      <div className="card-head">
        <h2>Ponts thermiques (calcul 2D EN ISO 10211, dimensions extérieures)</h2>
      </div>
      <div className="card-body">
        <table className="list">
          <thead>
            <tr>
              <th>Type</th>
              <th style={{ textAlign: 'right' }}>Longueur (m)</th>
              <th style={{ textAlign: 'right' }}>ψ (W/mK)</th>
              <th style={{ textAlign: 'right' }}>H (W/K)</th>
              <th>Moisissure / condensation</th>
              <th>Capotés</th>
              <th>Capot partout</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(result?.bridges ?? []).map((b) => (
              <tr key={b.cls} data-testid={`bridge-${b.cls}`}>
                <td>{b.label}</td>
                <td style={{ textAlign: 'right' }}>{fmtNumber(b.length, 1)}</td>
                <td style={{ textAlign: 'right' }}>{n2(b.psi, 3)}</td>
                <td style={{ textAlign: 'right' }}>{b.H !== undefined ? fmtNumber(b.H, 1) : '—'}</td>
                <td>
                  {b.mould ? (
                    <span className={`badge ${b.mould.ok ? 'ok' : 'ko'}`} title={`Endroit le plus défavorable : fRsi ${fmtFRsi(b.fRsi)} ; minimum ${fmtFRsi(Math.max(b.mould.fMin, b.mould.fDew))} pour « ${b.mould.zone} » (surface ≤ 80 % HR, sans rosée)`}>
                      {b.mould.ok ? '✔' : b.mould.dew ? '💧 condensation' : '⚠ moisissure'} · fRsi {(() => { const c = compareFRsi(b.fRsi, Math.max(b.mould.fMin, b.mould.fDew)); return c ? fRsiSentence(c) : fmtFRsi(b.fRsi); })()} · θsi {n2(b.thetaSi, 1)} °C
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
                <td data-testid={`bridge-capped-${b.cls}`}>
                  {b.capped} / {b.count}
                  {b.risk ? <span className="badge ko" style={{ marginLeft: 4 }}>⚠ {b.risk}</span> : null}
                </td>
                <td>
                  <select
                    value={Object.keys(settings.capsAt?.[b.cls] ?? {}).length ? 'mixed' : capId(settings.caps[b.cls] ?? null)}
                    onChange={(e) => {
                      if (e.target.value === 'mixed') return;
                      const c = capOptions(b.cls, settings).find((x) => capId(x) === e.target.value) ?? null;
                      set((s) => setClassCap(s, b.cls, c));
                    }}
                    data-testid={`cap-${b.cls}`}
                    title="Le même capot à tous les endroits de ce type (les réglages endroit par endroit de l’étape 3 sont remplacés)"
                  >
                    {Object.keys(settings.capsAt?.[b.cls] ?? {}).length > 0 && <option value="mixed">endroit par endroit (étape 3)</option>}
                    {capOptions(b.cls, settings).map((c) => (
                      <option key={capId(c)} value={capId(c)}>
                        {capText(b.cls, c)}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <button className="btn small" onClick={() => onDetail(b.cls, b.cap)} data-testid={`bridge-detail-${b.cls}`}>
                    📐 Détail
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!result && <div className="hint">Calcul en cours…</div>}
        <div style={{ marginTop: 10 }} data-testid="points3d-card">
          <label className="row" style={{ gap: 6 }}>
            <input type="checkbox" checked={!!settings.points3d} onChange={(e) => set((s) => ({ ...s, points3d: e.target.checked }))} data-testid="points3d" />
            <b>Ponts ponctuels en 3D</b>
            <span className="hint">— angles et jonctions de poteaux × rive haute / rive basse / jonction entre niveaux (χ, EN ISO 10211) ; calcul plus long (quelques secondes par type), refait quand les capots changent</span>
          </label>
          {settings.points3d && result?.points && (
            <table className="list" style={{ marginTop: 6 }} data-testid="points3d-table">
              <thead>
                <tr>
                  <th>Point</th>
                  <th>Capots</th>
                  <th style={{ textAlign: 'right' }}>Nombre</th>
                  <th style={{ textAlign: 'right' }}>χ (W/K)</th>
                  <th style={{ textAlign: 'right' }}>H (W/K)</th>
                </tr>
              </thead>
              <tbody>
                {result.points.map((p) => (
                  <tr key={`${p.kind}|${p.zone}|${capId(p.capPlan)}|${capId(p.capRim)}`}>
                    <td>{p.label}</td>
                    <td className="hint">
                      {[p.capPlan ? capText(p.kind, p.capPlan) : '', p.capRim ? `${p.zone === 'stack' ? 'jonction' : 'rive'} : ${capText(p.zone === 'top' ? 'roof-edge' : p.zone === 'bottom' ? 'floor-edge' : 'stack-edge', p.capRim)}` : ''].filter(Boolean).join(' ; ') || 'sans capot'}
                    </td>
                    <td style={{ textAlign: 'right' }}>{p.count}</td>
                    <td style={{ textAlign: 'right' }}>{n2(p.chi, 3)}</td>
                    <td style={{ textAlign: 'right' }}>{n2(p.H, 2)}</td>
                  </tr>
                ))}
                <tr>
                  <td colSpan={4}>
                    <b>Total des ponts ponctuels</b> <span className="hint">(compté dans H_T ; un χ négatif = le 2D comptait déjà un peu trop à cet endroit)</span>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <b>{n2(result.Hpoints, 2)}</b>
                  </td>
                </tr>
              </tbody>
            </table>
          )}
          {settings.points3d && result && !result.points && <div className="hint">Calcul 3D en cours…</div>}
        </div>
        <div className="hint" style={{ marginTop: 6 }}>
          Contrôle de moisissure : facteur de température fRsi (Rsi 0,25) comparé au minimum du local le plus exigeant (humidité de surface ≤ 80 %, EN ISO 13788). Les capots PIR (λ 0,022) entourent les poteaux ou
          les rives ; « canal rempli » = le canal de la rive rempli de PIR. ψ = moyenne des endroits du type ; l’étape 3 « Capots » montre et règle chaque endroit. Le détail s’ouvre pour vérifier le dessin et le champ de températures.
        </div>
      </div>
    </div>
  );
}

function BilanCard({ r, settings, set, env, questions }: { r: StudyResult; settings: ThermalStudySettings; set: (f: (s: ThermalStudySettings) => ThermalStudySettings) => void; env: Envelope; questions?: ReactNode }) {
  const max = Math.max(...r.postes.map((p) => p.H ?? 0), 1);
  const bridgesH = r.postes.filter((p) => p.kind === 'bridge').reduce((s, p) => s + (p.H ?? 0), 0);
  void env;
  return (
    <div style={{ display: 'grid', gap: 12 }} data-testid="bilan">
      <StatusPanel r={{ ...r, jurisdiction: settings.jurisdiction, project: settings.project }} identity={{ project: settings.project, revision: settings.revision, origin: settings.origin }} foreign={settings.foreign} migrations={settings.migrations} onClearForeign={(path) => set((s) => clearForeign(s, path))} />
      <div className="card">
        <div className="card-head">
          <h2>Objectif</h2>
        </div>
        <div className="card-body">
          <RequirementFields req={settings.requirement} onChange={(requirement) => set((s) => ({ ...s, requirement }))} testid="viewbox-requirement" />
          {r.requirements && (
            <table className="list" style={{ margin: '6px 0 10px' }} data-testid="viewbox-requirement-rows">
              <tbody>
                {r.requirements.rows.map((x) => (
                  <tr key={x.key}>
                    <td>{x.label}</td>
                    <td style={{ textAlign: 'right' }}>{n2(x.value, 3)}</td>
                    <td>{VERDICT_LABEL[x.verdict]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className={`warning ${r.verdict === 'ok' ? 'ok' : r.verdict === 'fail' || r.verdict === 'incomplete' ? 'blocking' : ''}`} style={{ margin: '6px 0' }} data-testid="bilan-verdict" data-basis={r.verdictBasis}>
            <b>{VERDICT_LABEL[r.verdict]}</b> —{' '}
            {r.verdictBasis === 'requirement'
              ? `verdict sur l’exigence « ${settings.requirement?.name || 'sans nom'} » ; le U moyen ci-dessous est l’objectif interne (indicateur).`
              : 'verdict sur l’objectif interne du U moyen (aucune exigence réglée : choisir un « jeu connu » ou saisir le texte applicable ci-dessus).'}
          </div>
          <BilanPartsTable r={r} target={settings.target.value} />
          <ContributionsTable cs={studyContributions(r)} />
          <div className="row">
            {r.verdictBasis === 'requirement' ? 'Objectif interne (indicateur) : ' : ''}U moyen de l’enveloppe, ponts thermiques compris ≤
            <input type="number" step={0.01} style={{ width: 80 }} value={settings.target.value} onChange={(e) => set((s) => ({ ...s, target: { ...s.target, value: Number(e.target.value), source: 'saisi dans l’étude' } }))} data-testid="target" />
            W/m²K <span className="hint">({settings.target.source})</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, marginTop: 10 }}>
            <div className={`stat ${r.targetVerdict === 'ok' ? '' : 'bad'}`} data-testid="bilan-umean">
              <div className="v" style={{ fontSize: 24 }}>{n2(r.Umean, 3)}</div>
              <div className="l">
                U moyen (W/m²K) — {r.verdictBasis === 'requirement' ? 'objectif interne : ' : ''}
                {VERDICT_LABEL[r.targetVerdict]}
              </div>
            </div>
            <div className="stat">
              <div className="v">{r.Umean ? fmtNumber(1 / r.Umean, 2) : '—'}</div>
              <div className="l">R équivalent = 1 / U (m²K/W, Rsi + Rse compris)</div>
            </div>
            <div className="stat">
              <div className="v">{n2(r.H, 0)}</div>
              <div className="l">H_T (W/K) sur {fmtNumber(r.area, 0)} m² déperditifs</div>
            </div>
            <div className="stat">
              <div className="v">{r.H ? `${Math.round((bridgesH / r.H) * 100)} %` : '—'}</div>
              <div className="l">part des ponts thermiques</div>
            </div>
          </div>
          {r.areaAdiabatic !== undefined && (
            <div className="hint" style={{ marginTop: 6 }} data-testid="bilan-adiabatic">
              U moyen = H_T / {fmtNumber(r.area, 1)} m² de parois qui perdent (b &gt; 0, hors mitoyen). {fmtNumber(r.areaAdiabatic, 1)} m² contre{' '}
              {settings.heatedNeighbour ? `le bâtiment voisin (${neighbourText(settings.heatedNeighbour)})` : 'un bâtiment chauffé'} ne comptent pas dans la surface
              {r.bAdiabatic && r.bAdiabatic.max > 0
                ? ` ; leur perte est comptée dans H_T avec b = ${fmtNumber(r.bAdiabatic.mean, 2)} (température du bâtiment voisin)`
                : ' et ne perdent rien (b = 0)'}
              ; rapporté à toutes les surfaces ({fmtNumber(r.areaAll ?? 0, 1)} m²), on aurait {n2(r.UmeanAll, 3)} W/m²K — pour information seulement, cette convention flatte le résultat.
              {settings.heatedNeighbour ? '' : ' Situation réelle (lame d’air, bâtiment voisin moins chauffé) : « Décrire la situation réelle » dans les questions, ou étape 1 › Murs façade par façade.'}
            </div>
          )}
          {r.missing.length > 0 && <div className="warning blocking" style={{ marginTop: 8 }}>⛔ Il manque : {r.missing.join(' ; ')}</div>}
          {r.toVerify.length > 0 && (
            <div className="warning" style={{ marginTop: 8 }} data-testid="bilan-to-verify">
              🟠 {r.questions?.filter((q) => q.action.kind !== 'note').length || r.toVerify.length} question{(r.questions?.filter((q) => q.action.kind !== 'note').length || r.toVerify.length) > 1 ? 's' : ''} à régler (verdict au mieux « limite ») : réponds dans « Questions à régler » juste en dessous.
            </div>
          )}
        </div>
      </div>
      {questions}
      <div className="card">
        <div className="card-head">
          <h2>Ce qui pèse le plus</h2>
        </div>
        <div className="card-body">
          <table className="list" data-testid="pareto">
            <tbody>
              {r.postes.map((p) => (
                <tr key={p.key}>
                  <td style={{ width: '34%' }}>
                    {p.label}
                    {p.note && <div className="hint">{p.note}</div>}
                  </td>
                  <td style={{ width: '18%' }} className="hint">
                    {p.unit === 'pt' ? `${fmtNumber(p.qty, 0)} points × χ moyen ${n2(p.value, 3)} W/K` : p.info ? `${fmtNumber(p.qty, 1)} m² — b = ${fmtNumber(r.bAdiabatic?.mean ?? 0, 2)}` : `${fmtNumber(p.qty, 1)} ${p.kind === 'surface' ? 'm²' : 'm'} × ${p.kind === 'surface' ? 'U' : 'ψ'} ${n2(p.value, 3)}`}
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <div style={{ height: 12, width: `${Math.max(0, ((p.H ?? 0) / max) * 100)}%`, background: p.kind === 'bridge' ? '#f97316' : '#38bdf8', borderRadius: 3 }} />
                      <span>{p.H !== undefined ? `${fmtNumber(p.H, 1)} W/K` : '—'}</span>
                      <span className="hint">{p.share !== undefined ? `${Math.round(p.share * 100)} %` : ''}</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Records records={r.records} />
          <div className="hint" style={{ marginTop: 8 }}>Non vérifié : {r.notVerified.join(' · ')}.</div>
        </div>
      </div>
    </div>
  );
}

function SolutionsCard({
  r,
  settings,
  set,
  levers,
  plan,
  searching,
  onSearch,
  onApply,
  onApplyPlan,
}: {
  r: StudyResult;
  settings: ThermalStudySettings;
  set: (f: (s: ThermalStudySettings) => ThermalStudySettings) => void;
  levers: LeverResult[] | null;
  plan: Plan | null;
  searching: string;
  onSearch: (k: 'levers' | 'plan', mode?: 'impact' | 'price') => void;
  onApply: (change: Partial<ThermalStudySettings> | ((s: ThermalStudySettings) => ThermalStudySettings)) => void;
  onApplyPlan: (p: Plan) => void;
}) {
  const [sort, setSort] = useState<'impact' | 'price'>('impact');
  // lot 7 : classement par prix seulement si chaque solution a son prix (sinon il n'est pas fait)
  const noPrice = levers ? [...new Set(levers.filter((l) => l.cost === undefined).map((l) => l.lever.priceLabel))] : [];
  const byPrice = sort === 'price' && !noPrice.length;
  const list = levers ? [...levers].sort((a, b) => (byPrice ? (a.costPerWK as number) - (b.costPerWK as number) || b.dH - a.dH : b.dH - a.dH)) : null;
  const priceKeys = levers ? [...new Map(levers.map((l) => [l.lever.priceKey, l.lever])).values()] : [];
  const cur = settings.currency;
  const lockLabel: Record<string, string> = { walls: 'Murs', roof: 'Toiture', floor: 'Plancher', doors: 'Portes', bridges: 'Ponts thermiques (capots)' };
  return (
    <div style={{ display: 'grid', gap: 12 }} data-testid="solutions">
      <BaselineCard settings={settings} r={r} set={set} plan={plan} />
      <div className="card">
        <div className="card-head">
          <h2>Qu’est-ce que je peux changer ?</h2>
        </div>
        <div className="card-body">
          <div className="row">
            <span className="hint">Je ne peux pas toucher :</span>
            {Object.entries(lockLabel).map(([k, l]) => (
              <label key={k} className="row" style={{ gap: 4 }}>
                <input type="checkbox" checked={!!settings.locks[k as keyof ThermalStudySettings['locks']]} onChange={(e) => set((s) => ({ ...s, locks: { ...s.locks, [k]: e.target.checked } }))} data-testid={`lock-${k}`} />
                {l}
              </label>
            ))}
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn primary" disabled={!!searching} onClick={() => onSearch('levers')} data-testid="levers-search">
              🔎 Chercher les solutions
            </button>
            <button className="btn" disabled={!!searching} onClick={() => onSearch('plan', 'impact')} data-testid="plan-impact">
              🎯 Plan pour atteindre l’objectif (par importance)
            </button>
            <button className="btn" disabled={!!searching} onClick={() => onSearch('plan', 'price')} data-testid="plan-price">
              💰 Plan le moins cher
            </button>
            {searching && <span className="hint">{searching}</span>}
          </div>
          <div className="hint" style={{ marginTop: 6 }}>
            U moyen actuel {n2(r.Umean, 3)} W/m²K, objectif {fmtNumber(settings.target.value, 2)}. Chaque solution est recalculée en entier (détails 2D compris) ; le plan les ajoute une à une et recalcule tout.
          </div>
        </div>
      </div>
      {plan && (
        <div className="card" data-testid="plan">
          <div className="card-head">
            <h2>Plan proposé</h2>
            <div style={{ flex: 1 }} />
            {plan.steps.length > 0 && (
              <button className="btn primary small" onClick={() => onApplyPlan(plan)} data-testid="plan-apply">
                ✔ Appliquer ce plan
              </button>
            )}
          </div>
          <div className="card-body">
            {plan.unavailable && (
              <div className="error-box" data-testid="plan-price-unavailable">
                Classement par prix indisponible : prix manquants pour {plan.unavailable.join(' ; ')}. Saisir ces prix (« Prix unitaires » ci-dessous, après « Chercher les solutions ») ou utiliser le plan par importance.
              </div>
            )}
            <ol style={{ paddingLeft: 18 }}>
              {plan.steps.map((s, i) => (
                <li key={i} style={{ marginBottom: 4 }}>
                  {s.lever.label} → U moyen {n2(s.Umean, 3)}
                  {s.cost !== undefined ? ` · ${fmtNumber(s.cost, 0)} ${cur}` : ''}
                </li>
              ))}
            </ol>
            {!plan.unavailable && <div className={`badge ${plan.reached ? 'ok' : 'ko'}`}>
              {plan.reached ? `Objectif atteint : U moyen ${n2(plan.Umean, 3)}` : `Objectif pas atteint avec ce qui peut être changé (U moyen ${n2(plan.Umean, 3)}) — enlève un verrou ou ajoute une solution`}
              {plan.cost !== undefined ? ` · ${fmtNumber(plan.cost, 0)} ${cur}${plan.priceMissing ? ' + postes sans prix' : ''}` : ''}
            </div>}
          </div>
        </div>
      )}
      {list && (
        <div className="card" data-testid="levers">
          <div className="card-head">
            <h2>Solutions une par une</h2>
            <div style={{ flex: 1 }} />
            <label className="row">
              Classer par
              <select value={sort} onChange={(e) => setSort(e.target.value as 'impact')} style={{ width: 'auto' }} data-testid="levers-sort">
                <option value="impact">importance (W/K gagnés)</option>
                <option value="price">prix par W/K gagné</option>
              </select>
            </label>
          </div>
          <div className="card-body">
            {sort === 'price' && noPrice.length > 0 && (
              <div className="error-box" style={{ marginBottom: 6 }} data-testid="levers-price-unavailable">
                Classement par prix indisponible : {noPrice.length} prix manquant{noPrice.length > 1 ? 's' : ''} ({noPrice.join(' ; ')}). Liste gardée par importance.
              </div>
            )}
            <table className="list">
              <thead>
                <tr>
                  <th>Solution</th>
                  <th style={{ textAlign: 'right' }}>Gain (W/K)</th>
                  <th style={{ textAlign: 'right' }}>U moyen après</th>
                  <th style={{ textAlign: 'right' }}>Quantité</th>
                  <th style={{ textAlign: 'right' }}>Coût</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((l) => (
                  <tr key={l.lever.id} data-testid={`lever-${l.lever.id}`}>
                    <td>
                      {l.lever.label}
                      {l.mouldFixed > 0 && <span className="badge ok" style={{ marginLeft: 6 }}>règle {l.mouldFixed} risque de moisissure</span>}
                      {l.reaches && <span className="badge ok" style={{ marginLeft: 6 }}>atteint l’objectif seul</span>}
                    </td>
                    <td style={{ textAlign: 'right' }}>{fmtNumber(l.dH, 1)}</td>
                    <td style={{ textAlign: 'right' }}>{n2(l.Umean, 3)}</td>
                    <td style={{ textAlign: 'right' }}>
                      {fmtNumber(l.lever.qty, l.lever.unit === 'pièce' ? 0 : 1)} {l.lever.unit}
                    </td>
                    <td style={{ textAlign: 'right' }}>{l.cost !== undefined ? `${fmtNumber(l.cost, 0)} ${cur}` : <span className="hint">prix ?</span>}</td>
                    <td>
                      <button
                        className="btn small"
                        onClick={() => {
                          const full = LEVER_CHANGE(l, settings);
                          if (full) onApply(full);
                        }}
                        data-testid={`lever-apply-${l.lever.id}`}
                      >
                        Appliquer
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {priceKeys.length > 0 && (
              <details style={{ marginTop: 10 }} open={sort === 'price'}>
                <summary className="hint" style={{ cursor: 'pointer' }}>
                  Prix unitaires ({cur}) — à saisir pour classer par prix
                </summary>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 6, marginTop: 6 }}>
                  {priceKeys.map((p) => (
                    <label key={p.priceKey} className="row" style={{ justifyContent: 'space-between' }}>
                      <span>{p.priceLabel}</span>
                      <input
                        type="number"
                        style={{ width: 90 }}
                        value={settings.prices[p.priceKey] ?? ''}
                        onChange={(e) => set((s) => ({ ...s, prices: { ...s.prices, [p.priceKey]: e.target.value === '' ? (undefined as unknown as number) : Number(e.target.value) } }))}
                        data-testid={`price-${p.priceKey}`}
                      />
                    </label>
                  ))}
                  <label className="row">
                    Devise
                    <select value={cur} onChange={(e) => set((s) => ({ ...s, currency: e.target.value as 'CHF' }))} style={{ width: 'auto' }}>
                      <option value="CHF">CHF</option>
                      <option value="EUR">EUR</option>
                    </select>
                  </label>
                </div>
                <div className="hint" style={{ marginTop: 4 }}>Pas de prix dans Odoo pour ces produits : prix du marché à saisir (fournitures + pose).</div>
              </details>
            )}
          </div>
        </div>
      )}
      <div className="hint">
        Conditions de base : {useOf(undefined).label} {useOf(undefined).theta} °C sauf usage choisi par box ; fRsi minimum d’un bureau{' '}
        {fmtNumber(fRsiMin(20, 0.5, settings.climate.thetaE, settings.climate.thetaEMould ?? settings.climate.thetaE).fMould, 2)}.
      </div>
    </div>
  );
}

/** Lot 7 : état initial figé — chaque scénario (étude courante, plan proposé) lui est comparé. */
function BaselineCard({ settings, r, set, plan }: { settings: ThermalStudySettings; r: StudyResult; set: (f: (s: ThermalStudySettings) => ThermalStudySettings) => void; plan: Plan | null }) {
  const b = settings.baseline;
  const label: Record<ScenarioRow['key'], [string, number, string]> = { H: ['H_T', 1, 'W/K'], Umean: ['U moyen', 3, 'W/m²K'], Hbridges: ['Ponts thermiques', 1, 'W/K'], risky: ['Endroits sous le minimum (humidité)', 0, ''] };
  const cell = (v: number | undefined, d: number) => (v === undefined || !Number.isFinite(v) ? '—' : fmtNumber(v, d));
  const rows = b ? compareToBaseline(b, figuresOf(r)) : [];
  const planRows = b && plan && plan.steps.length ? compareToBaseline(b, { verdict: r.verdict, risky: NaN, ...(plan.steps[plan.steps.length - 1].H !== undefined ? { H: plan.steps[plan.steps.length - 1].H } : {}), ...(plan.Umean !== undefined ? { Umean: plan.Umean } : {}) }).filter((x) => x.key === 'H' || x.key === 'Umean') : [];
  return (
    <div className="card" data-testid="baseline">
      <div className="card-head">
        <h2>État initial et scénarios</h2>
        <div style={{ flex: 1 }} />
        <button className="btn small" onClick={() => set((s) => freezeBaseline(s, r, new Date().toISOString()))} data-testid="baseline-freeze">
          📌 {b ? 'Figer l’état actuel à la place' : 'Figer l’état initial'}
        </button>
        {b && (
          <button className="btn small ghost" onClick={() => set((s) => clearBaseline(s))} data-testid="baseline-clear">
            Retirer
          </button>
        )}
      </div>
      <div className="card-body">
        {!b && <div className="hint">Figer l’état initial avant d’appliquer des solutions : chaque scénario est ensuite comparé à cet état, pas à l’état précédent.</div>}
        {b && (
          <>
            <div className="hint" data-testid="baseline-info">
              État figé le {new Date(b.at).toLocaleString('fr-BE')}
              {changedSinceBaseline(settings) ? ' — l’étude a changé depuis (comparaison ci-dessous)' : ' — l’étude n’a pas changé depuis'}
            </div>
            <table className="list" style={{ marginTop: 6 }} data-testid="baseline-compare">
              <thead>
                <tr>
                  <th />
                  <th style={{ textAlign: 'right' }}>État figé</th>
                  <th style={{ textAlign: 'right' }}>Étude actuelle</th>
                  <th style={{ textAlign: 'right' }}>Écart</th>
                  {planRows.length > 0 && <th style={{ textAlign: 'right' }}>Plan proposé (écart)</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => {
                  const [name, d, unit] = label[x.key];
                  const pr = planRows.find((p) => p.key === x.key);
                  return (
                    <tr key={x.key} data-testid={`baseline-row-${x.key}`}>
                      <td>{name}</td>
                      <td style={{ textAlign: 'right' }}>{cell(x.before, d)} {unit}</td>
                      <td style={{ textAlign: 'right' }}>{cell(x.after, d)} {unit}</td>
                      <td style={{ textAlign: 'right' }}>
                        {x.delta === undefined ? '—' : `${x.delta > 0 ? '+' : ''}${fmtNumber(x.delta, d)}`}
                        {x.rel !== undefined && x.key !== 'risky' ? ` (${x.rel > 0 ? '+' : ''}${fmtNumber(x.rel * 100, 0)} %)` : ''}
                      </td>
                      {planRows.length > 0 && <td style={{ textAlign: 'right' }}>{pr?.delta === undefined ? '—' : `${pr.delta > 0 ? '+' : ''}${fmtNumber(pr.delta, d)}`}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        )}
      </div>
    </div>
  );
}

/** Réglages que change un levier (les leviers venant du Worker n'ont plus leur fonction : on la retrouve par l'id). */
function LEVER_CHANGE(l: LeverResult, s: ThermalStudySettings): ((x: ThermalStudySettings) => ThermalStudySettings) | null {
  const id = l.lever.id;
  const parts = id.split(':');
  if (parts[0] === 'cap') {
    const cls = parts[1] as JunctionClass;
    // capot de l'étude (« Mes capots ») : retrouvé par son identifiant, avec son produit
    const own = parts[4] ? s.customCaps?.find((c) => c.id === parts[4]) : undefined;
    const cap: Cap = own ?? { side: parts[2] as Cap['side'], t: Number(parts[3]), lambda: 0.022, overlap: 50 };
    return (x) => setClassCap(x, cls, cap);
  }
  if (parts[0] === 'ceiling') {
    const t = Number(parts[1]);
    return (x) => ({ ...x, build: { ...x.build, roof: { ...x.build.roof, below: [{ t, lambda: 0.022, material: 'PIR-022', name: `PIR ${t} mm sous les gîtes` }, ...(x.build.roof.below ?? [])] } } });
  }
  if (parts[0] === 'roof-above') {
    const t = Number(parts[1]);
    return (x) => ({ ...x, build: { ...x.build, roof: { ...x.build.roof, above: [...(x.build.roof.above ?? []), { t, lambda: 0.022, material: 'PIR-022', name: `PIR ${t} mm par-dessus` }] } } });
  }
  if (parts[0] === 'lining') return (x) => ({ ...x, lining: { t: Number(parts[1]), lambda: 0.022 } });
  if (parts[0] === 'wall') return (x) => ({ ...x, wall: parts.slice(1).join(':'), sides: wallsEverywhere(x.sides) });
  if (parts[0] === 'under') {
    const t = Number(parts[1]);
    return (x) => ({ ...x, build: { ...x.build, floor: { ...x.build.floor, under: { t, lambda: 0.022, material: 'PIR-022', name: `PIR ${t} mm sous le plancher` } } } });
  }
  if (parts[0] === 'roof-panel') {
    const t = Number(parts[1]);
    return (x) => ({ ...x, build: { ...x.build, roof: { ...x.build.roof, panel: { ...x.build.roof.panel, t, name: `Panneau sandwich ${t}` } } } });
  }
  if (parts[0] === 'door') {
    const u = Number(parts[1]);
    return (x) => ({ ...x, door: { ...x.door, mode: 'class', U: u } });
  }
  if (parts[0] === 'glazing') {
    const u = Number(parts[1]);
    return (x) => ({ ...x, glazingU: u });
  }
  void s;
  return null;
}

/**
 * Pied de l'éditeur d'un détail de l'étude : garder les formes dessinées (rectangles ajoutés, matériau « vide » pour
 * enlever une pièce) et les appliquer à tous les endroits de ce type de jonction (A. Pinchart 01.12.2026).
 */
function ShapesFooter({ cls, draft, count, onApply }: { cls: JunctionClass; draft: DetailSpec; count: number; onApply: (regions: DetailRegion[]) => void }) {
  const mine = draft.regions.filter((r) => r.from !== 'preset' && r.from !== 'cavity' && (r.rect || r.poly));
  return (
    <div className="card" style={{ marginTop: 8 }} data-testid="shapes-footer">
      <div className="card-body">
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn primary" disabled={!mine.length} onClick={() => onApply(mine.map((r) => ({ ...r, from: 'drawn' as const })))} data-testid="shapes-apply">
            ➕ Garder {mine.length ? `ces ${mine.length} forme${mine.length > 1 ? 's' : ''}` : 'mes formes'} pour {BRIDGE_LABEL[cls].toLowerCase()} ({count} endroit{count > 1 ? 's' : ''})
          </button>
          <span className="hint">
            Dessine avec « Rectangle » (capot sur mesure, cale, plaque… ; matériau « Vide » pour enlever une pièce) : les formes sont posées sur tous les endroits de ce type et l’étude est recalculée. Elles se règlent ensuite (produit, épaisseur, ✕) à l’étape 3 « Capots ».
          </span>
        </div>
      </div>
    </div>
  );
}

/** Box ou côté extérieur cliqué sur le plan de l'étape 1. */
type PlanPick = { kind: 'box'; id: string } | { kind: 'side'; id: string };

/**
 * Ce qu'on règle en cliquant sur le plan (A. Pinchart 01.12.2026 : « je préférerais cliquer sur l'unité, pour aussi
 * permettre de changer de numéro — ça changerait pour tous les plans ; dire l'affectation de la box ; cliquer sur le mur
 * extérieur et dire : là il y a un bâtiment chauffé ou non ou autre ») : une box = numéro (toutes les planches), usage,
 * chauffée, θi / HR ; un côté = son mur et ce qu'il y a derrière (ou toute sa façade).
 */
function PlanPickPanel({
  pick,
  env,
  topology,
  settings,
  set,
  lib,
  labels,
  onRenumber,
  setZone,
  onClose,
}: {
  pick: PlanPick;
  env: Envelope;
  topology: ReturnType<typeof buildTopology>;
  settings: ThermalStudySettings;
  set: (f: (s: ThermalStudySettings) => ThermalStudySettings) => void;
  lib: ThermalLibrary;
  labels?: Record<string, string>;
  onRenumber?: (moduleId: string, input: string) => string;
  setZone: (id: string, patch: Partial<ZoneSetting>) => void;
  onClose: () => void;
}) {
  const [num, setNum] = useState('');
  const [note, setNote] = useState('');
  const runs = useMemo(() => facadeRuns(env.facades), [env]);
  useEffect(() => {
    setNum('');
    setNote('');
  }, [pick.kind, pick.id]);
  const box = (
    <button className="btn small" onClick={onClose} data-testid="plan-pick-close">
      ✕
    </button>
  );
  if (pick.kind === 'box') {
    const m = topology.modules.find((x) => x.id === pick.id);
    if (!m) return null;
    const z = settings.zones[m.id];
    const c = zoneConditions(z);
    const label = labels?.[m.id] ?? m.id;
    return (
      <div className="card" style={{ marginTop: 8, border: '1px solid #facc15' }} data-testid="plan-pick-box">
        <div className="card-body">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <b>
              Box {label}
              {label !== m.id ? <span className="hint"> (SketchUp : {m.id})</span> : null}
            </b>
            {box}
          </div>
          {onRenumber && (
            <div className="row" style={{ marginTop: 6, gap: 6 }}>
              Numéro
              <input
                style={{ width: 90 }}
                placeholder={label}
                value={num}
                onChange={(e) => setNum(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && num.trim()) setNote(onRenumber(m.id, num));
                }}
                data-testid="plan-pick-number"
              />
              <button className="btn small" disabled={!num.trim()} onClick={() => setNote(onRenumber(m.id, num))} data-testid="plan-pick-renumber">
                Changer le numéro
              </button>
              <span className="hint">dans tous les plans (planches, vues) ; un numéro déjà pris = les deux box échangent</span>
            </div>
          )}
          {note && (
            <div className="hint" style={{ marginTop: 4 }} data-testid="plan-pick-note">
              {note}
            </div>
          )}
          <div className="row" style={{ marginTop: 6, gap: 10, flexWrap: 'wrap' }}>
            <label className="row" style={{ gap: 6 }}>
              Usage
              <select value={c.use} onChange={(e) => setZone(m.id, { use: e.target.value as UseKey, theta: undefined, rh: undefined })} data-testid="plan-pick-use">
                {ZONE_USES.map((u) => (
                  <option key={u.key} value={u.key}>
                    {u.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="row" style={{ gap: 6 }}>
              <input type="checkbox" checked={z?.heated !== false} onChange={(e) => setZone(m.id, { heated: e.target.checked })} data-testid="plan-pick-heated" /> chauffée
            </label>
            <label className="row" style={{ gap: 6 }}>
              θi <input type="number" style={{ width: 60 }} value={c.theta} onChange={(e) => setZone(m.id, { theta: Number(e.target.value) })} /> °C
            </label>
            <label className="row" style={{ gap: 6 }}>
              HR <input type="number" style={{ width: 60 }} value={Math.round(c.rh * 100)} onChange={(e) => setZone(m.id, { rh: Number(e.target.value) / 100 })} /> %
            </label>
          </div>
          <div className="hint" style={{ marginTop: 4 }}>Clique sur un mur extérieur du plan pour dire ce qu’il y a derrière.</div>
        </div>
      </div>
    );
  }
  const f = env.facades.find((x) => x.id === pick.id);
  if (!f) return null;
  const run = runs.find((r) => r.sides.includes(f.id));
  return (
    <div className="card" style={{ marginTop: 8, border: '1px solid #facc15' }} data-testid="plan-pick-side">
      <div className="card-body">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <b>
            Mur extérieur — {labels?.[f.moduleId] ?? f.moduleId}, {f.kind === 'long' ? 'grand' : 'petit'} côté {f.label}
            {run ? ` (façade ${run.letter})` : ''} · {fmtNumber(f.length / 1000, 2)} m
          </b>
          {box}
        </div>
        <div style={{ marginTop: 6 }}>
          <span className="hint">Ce côté : </span>
          <SideControls ids={[f.id]} settings={settings} set={set} lib={lib} testid="plan-pick-side" />
        </div>
        {run && run.sides.length > 1 && (
          <div style={{ marginTop: 6 }}>
            <span className="hint">Toute la façade {run.letter} ({run.sides.length} côtés) : </span>
            <SideControls ids={run.sides} settings={settings} set={set} lib={lib} testid="plan-pick-run" />
          </div>
        )}
        <div className="hint" style={{ marginTop: 4 }}>« Bâtiment chauffé et isolé » : plus de perte par ce mur ni ses ponts thermiques ; « local non chauffé / autre » : pertes × b (0,5 par défaut).</div>
      </div>
    </div>
  );
}
