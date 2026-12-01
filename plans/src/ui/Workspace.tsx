// Espace de travail d'un modèle analysé : Contrôle (inspecteur) · Vue 3D (isolation, captures) · Vues 2D (plans) ·
// Planches · Étude structure · Loading liste · Étude thermique.
// Le modèle 3D (paquet GLB) n'est chargé qu'à l'ouverture d'un onglet qui en a besoin ; les Planches s'ouvrent sans lui
// (consultation, vues relues du serveur) et le demandent seulement pour générer, recalculer ou utiliser un outil 3D.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { ClassificationRules, SceneIndex } from '../core/types';
import { LEGEND } from '../core/types';
import { compileRules } from '../core/classification';
import type { FrontSide } from '../core/views';
import { defaultFront } from '../core/views';
import type { ModelSettings, ModelVersion, SettingsUpdate } from '../api/vem';
import { downloadPackage, getSharedLinework, hasSharedLinework, putSharedLinework, vem } from '../api/vem';
import { serverLineworkCache } from '../linework/remoteCache';
import { loadPackage } from '../ingest/package';
import type { LoadedScene } from '../scene/loadedScene';
import { computeFrames, makeLightScene, makeLoadedScene } from '../scene/loadedScene';
import { makeGlassTest } from '../linework/packets';
import { BrowserHlrProvider } from '../linework/provider';
import { createInlineRunner, createWorkerPool, defaultPoolSize } from '../linework/runner';
import { ProgressBar } from './common';
import { Viewer3DPage } from './Viewer3DPage';
import { Views2DPage } from './Views2DPage';
import { CustomViewsPage } from './customViews/CustomViewsPage';
import { SheetsPage } from './sheets/SheetsPage';
import { clearStep, markDetail, markStep } from './crashLog';
import { registerReleaser, startMemoryWatch } from '../linework/memory';
import { bigModel, lowPowerDevice } from './useDevice';
import { StructurePage } from './structure/StructurePage';
import { LoadingPage } from './loading/LoadingPage';
import { ThermalPage } from './thermal/ThermalPage';
import { cleanModuleNumbers, entriesFromLabels, formatModuleLabel, labelOf, parseModuleNumber, resolveModuleLabels, setModuleNumber } from '../core/moduleNumbers';

/** téléphone : une vue de plus de triangles n'est pas calculée ici sans le demander (iOS fermerait la page) */
const HEAVY_TRIANGLES_PHONE = 80_000;

type Tab = 'control' | '3d' | '2d' | 'sheets' | 'structure' | 'loading' | 'thermal';

interface Props {
  index: SceneIndex;
  model?: ModelVersion;
  /** paquet GLB déjà en mémoire (analyse qui vient d'être faite) */
  glb?: ArrayBuffer;
  rules: ClassificationRules;
  /** analyse en cours d'enregistrement : le modèle 3D arrive */
  busy?: boolean;
  /** réanalyse le fichier source pour recréer le modèle 3D manquant */
  onRebuild?: () => void;
  onBack: () => void;
  inspector: ReactNode;
}

export function Workspace({ index, model, glb, rules, busy, onRebuild, onBack, inspector }: Props) {
  const [tab, setTab] = useState<Tab>('control');
  const [sub2d, setSub2d] = useState<'standard' | 'special'>('standard');
  const [special2dSeen, setSpecial2dSeen] = useState(false);
  const [visited, setVisited] = useState<Set<Tab>>(() => new Set(['control']));
  const [scene, setScene] = useState<LoadedScene | null>(null);
  const [framesVersion, setFramesVersion] = useState(0);
  const [loading, setLoading] = useState<{ label: string; fraction: number } | null>(null);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState(false);
  const [settings, setSettings] = useState<ModelSettings>(() => model?.settings ?? {});
  // téléphone / tablette : la 3D d'un onglet caché est libérée (chaque vue 3D garde un contexte WebGL et sa mémoire)
  const lightDevice = useMemo(() => lowPowerDevice(), []);
  const settingsRef = useRef(settings);
  const loadStarted = useRef(false);
  // Planches : modèle 3D demandé (génération, outil, vue à recalculer)
  const [sceneWanted, setSceneWanted] = useState(false);
  const lightScene = useMemo(() => makeLightScene(index), [index]);
  // analyse fraîche : la version enregistrée arrive après coup, avec les réglages repris de la précédente
  useEffect(() => {
    if (model?.settings) setSettings((settingsRef.current = model.settings));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model?.id]);

  const glassTest = useMemo(() => makeGlassTest(compileRules(rules).glassMaterial), [rules]);
  // numéros des Viewbox changés dans la Vue 3D (« 🔢 Numéros ») : repris par les planches
  const moduleLabels = useMemo(() => resolveModuleLabels(index.modules, cleanModuleNumbers(settings.moduleNumbers)), [index, settings.moduleNumbers]);
  /**
   * Nouveau numéro d'une Viewbox depuis une autre page que la Vue 3D (étude thermique, A. Pinchart 01.12.2026 : « cliquer
   * sur l'unité pour changer de numéro, ça changerait pour tous les plans ») : même règle que la bulle de la Vue 3D
   * (numéro déjà pris = échange), enregistré dans les réglages du modèle ; les planches proposent de se mettre à jour.
   */
  const renumberModule = (moduleId: string, input: string): string => {
    const n = parseModuleNumber(input);
    if (n === null) return 'Numéro invalide : tape un nombre (ex. 5 ou VBX-05).';
    const r = setModuleNumber(index.modules, moduleLabels, moduleId, n);
    const name = formatModuleLabel(n);
    if (!r.changed) return `${name} : inchangé.`;
    void saveSettings((cur) => {
      const now = resolveModuleLabels(index.modules, cleanModuleNumbers(cur.moduleNumbers));
      return { moduleNumbers: entriesFromLabels(index.modules, setModuleNumber(index.modules, now, moduleId, n).labels) };
    });
    return r.swappedWith ? `${labelOf(moduleLabels, moduleId)} → ${name} ; ${name} était pris : l’autre box devient ${labelOf(moduleLabels, moduleId)}. Les planches proposeront de se mettre à jour.` : `${labelOf(moduleLabels, moduleId)} → ${name}. Les planches proposeront de se mettre à jour.`;
  };
  const categoryColors = useMemo(() => {
    const colors: Record<string, string> = {};
    for (const [k, v] of Object.entries(LEGEND)) colors[k] = v.color;
    for (const c of rules.categories) if (c.color) colors[c.key] = c.color;
    return colors;
  }, [rules]);

  const provider = useMemo(() => {
    if (!scene) return null;
    // téléphone / tablette : peu de vues préparées à la fois (chaque calcul en attente garde une copie du modèle) ;
    // très gros modèle sur ordinateur : 2 Workers au plus et une seule préparation gardée (mémoire de l'onglet)
    const light = lowPowerDevice();
    const big = !light && bigModel(scene.index);
    const runner = typeof Worker !== 'undefined' ? createWorkerPool(big ? Math.min(2, defaultPoolSize()) : undefined) : createInlineRunner();
    // vues partagées par le serveur : un téléphone lit celles déjà calculées sur un ordinateur
    const remote = serverLineworkCache(scene.modelKey, { get: getSharedLinework, has: hasSharedLinework, put: putSharedLinework });
    return new BrowserHlrProvider(scene, {
      runner,
      glassTest,
      categoryColors: () => categoryColors,
      remote,
      note: markDetail,
      ...(light ? { maxConcurrent: 1, maxPackets: 1, heavyTriangles: HEAVY_TRIANGLES_PHONE } : big ? { maxConcurrent: 2, maxPackets: 1 } : {}),
    });
  }, [scene, glassTest, categoryColors]);
  useEffect(() => () => provider?.dispose(), [provider]);
  // budget mémoire (voir linework/memory.ts) : paquets 3D libérés quand le tas approche de sa limite, surveillance
  useEffect(() => (provider ? registerReleaser('hlr-packets', () => provider.releasePackets()) : undefined), [provider]);
  useEffect(() => startMemoryWatch(), []);

  const open = (t: Tab) => {
    setTab(t);
    setVisited((v) => new Set(v).add(t));
  };

  useEffect(() => {
    if (tab === 'control' || (tab === 'sheets' && !sceneWanted) || loadStarted.current) return;
    loadStarted.current = true;
    (async () => {
      try {
        let data = glb;
        // modèle téléchargé ici : pas besoin d'en garder une copie (mémoire du téléphone)
        const own = !data;
        markStep('Téléchargement du modèle 3D');
        if (!data) {
          if (!model?.glbUrl) {
            // analyse en cours : le modèle 3D arrive (l'effet repart quand il est là) ; sinon il n'a jamais été enregistré
            loadStarted.current = false;
            if (!busy) setMissing(true);
            return;
          }
          setLoading({ label: 'Téléchargement du modèle 3D', fraction: 0 });
          data = await downloadPackage(model, (f) => setLoading({ label: 'Téléchargement du modèle 3D', fraction: f * 0.8 }));
        }
        setLoading({ label: 'Lecture du modèle 3D', fraction: 0.85 });
        markStep('Lecture du modèle 3D');
        await new Promise((r) => setTimeout(r, 0));
        const pkg = await loadPackage(own ? data : data.slice(0));
        clearStep();
        setScene(makeLoadedScene(pkg.root, pkg.objectsById, index, index.source.sha256, settings.fronts ?? {}));
        setLoading(null);
        setMissing(false);
        setError('');
      } catch (e) {
        clearStep();
        setLoading(null);
        setError((e as Error).message);
        loadStarted.current = false;
      }
    })();
  }, [tab, glb, model, index, settings.fronts, busy, sceneWanted]);

  // les envois de captures finissent dans le désordre : chaque modification part des réglages à jour
  const saveSettings = async (update: SettingsUpdate) => {
    const patch = typeof update === 'function' ? update(settingsRef.current) : update;
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    setSettings(next);
    if (patch.fronts && scene) {
      scene.frames = computeFrames(index, scene.objectsById, scene.look, next.fronts ?? {});
      setFramesVersion((v) => v + 1);
    }
    if (!model) return;
    try {
      await vem.saveSettings(model.id, patch);
    } catch (e) {
      setError(`Réglage non enregistré : ${(e as Error).message}`);
    }
  };

  const setFront = (moduleId: string, front: FrontSide | null) => {
    const fronts = { ...(settingsRef.current.fronts ?? {}) };
    const frame = scene?.frames.get(moduleId);
    // revenir au côté par défaut = supprimer le réglage manuel
    if (front && frame && front === defaultFront(frame.longAxis)) front = null;
    if (front) fronts[moduleId] = front;
    else delete fronts[moduleId];
    void saveSettings({ fronts });
  };

  return (
    <div className="workspace">
      <div className="workspace-head">
        <button className="btn" onClick={onBack}>
          ← Modèles
        </button>
        <h1 style={{ fontSize: 15 }}>{index.source.fileName}</h1>
        <nav className="tabs">
          <button className={`tab ${tab === 'control' ? 'active' : ''}`} onClick={() => open('control')}>
            Contrôle
          </button>
          <button className={`tab ${tab === '3d' ? 'active' : ''}`} onClick={() => open('3d')}>
            Vue 3D
          </button>
          <button className={`tab ${tab === '2d' ? 'active' : ''}`} onClick={() => open('2d')}>
            Vues 2D
          </button>
          <button className={`tab ${tab === 'sheets' ? 'active' : ''}`} onClick={() => open('sheets')}>
            Planches A1
          </button>
          <button className={`tab ${tab === 'structure' ? 'active' : ''}`} onClick={() => open('structure')}>
            Étude structure
          </button>
          <button className={`tab ${tab === 'loading' ? 'active' : ''}`} onClick={() => open('loading')}>
            Loading liste
          </button>
          <button className={`tab ${tab === 'thermal' ? 'active' : ''}`} onClick={() => open('thermal')} data-testid="tab-thermal">
            🌡 Étude thermique
          </button>
        </nav>
      </div>
      {error && (
        <div className="error-box" style={{ margin: '0 0 12px' }}>
          {error}{' '}
          <button className="btn small" onClick={() => setError('')}>
            OK
          </button>
        </div>
      )}
      <div style={{ display: tab === 'control' ? 'block' : 'none' }}>{inspector}</div>
      {tab !== 'control' && loading && <ProgressBar label={loading.label} fraction={loading.fraction} />}
      {tab !== 'control' && (tab !== 'sheets' || sceneWanted) && !scene && !loading && busy && !glb && <ProgressBar label="Préparation du modèle 3D…" fraction={0.5} />}
      {tab !== 'control' && (tab !== 'sheets' || sceneWanted) && !scene && missing && (
        <div className="card">
          <div className="card-body">
            <p style={{ marginBottom: 10 }}>
              Le modèle 3D de cette analyse n’a pas été enregistré (analyse faite avant la correction de la limite de 10 Mo, ou envoi
              interrompu). Il faut réanalyser le fichier une fois : ensuite la vue 3D et les vues 2D s’ouvrent directement.
            </p>
            {onRebuild ? (
              <button className="btn primary" onClick={onRebuild}>
                Réanalyser le fichier et créer le modèle 3D
              </button>
            ) : (
              <div className="hint">Le fichier d’origine n’est plus dans le projet : glisse-le à nouveau dans la page Modèles.</div>
            )}
          </div>
        </div>
      )}
      {scene && visited.has('3d') && (tab === '3d' || !lightDevice) && (
        <div style={{ display: tab === '3d' ? 'block' : 'none' }}>
          <Viewer3DPage
            scene={scene}
            glassTest={glassTest}
            active={tab === '3d'}
            framesVersion={framesVersion}
            settings={settings}
            moduleLabels={moduleLabels}
            onSetFront={setFront}
            onSaveSettings={saveSettings}
          />
        </div>
      )}
      {visited.has('sheets') && (
        <div style={{ display: tab === 'sheets' ? 'block' : 'none' }}>
          <SheetsPage
            scene={scene && provider ? scene : lightScene}
            provider={scene ? provider : null}
            onNeedScene={() => setSceneWanted(true)}
            sceneLoading={sceneWanted && !scene}
            fronts={settings.fronts}
            moduleLabels={moduleLabels}
            glassTest={glassTest}
            model={model}
            rules={rules}
            framesVersion={framesVersion}
            captures={settings.captures ?? []}
            customViews={settings.customViews}
            categoryColors={categoryColors}
            paint={settings.paint}
            holeSpecs={settings.holeSpecs}
            onSaveHoleSpecs={(holeSpecs) => saveSettings({ holeSpecs })}
            onPaintSaved={(paint) => {
              // la peinture est enregistrée par ses propres opérations : on garde seulement la copie locale à jour
              settingsRef.current = { ...settingsRef.current, paint };
              setSettings(settingsRef.current);
            }}
          />
        </div>
      )}
      {scene && visited.has('structure') && (
        <div style={{ display: tab === 'structure' ? 'block' : 'none' }}>
          <StructurePage scene={scene} model={model} glassTest={glassTest} rules={rules} framesVersion={framesVersion} active={tab === 'structure'} provider={provider} />
        </div>
      )}
      {scene && visited.has('loading') && (
        <div style={{ display: tab === 'loading' ? 'block' : 'none' }}>
          <LoadingPage scene={scene} model={model} glassTest={glassTest} active={tab === 'loading'} framesVersion={framesVersion} />
        </div>
      )}
      {scene && visited.has('thermal') && (
        <div style={{ display: tab === 'thermal' ? 'block' : 'none' }}>
          <ThermalPage scene={scene} model={model} active={tab === 'thermal'} framesVersion={framesVersion} moduleLabels={moduleLabels} onRenumber={renumberModule} />
        </div>
      )}
      {scene && provider && visited.has('2d') && (
        <div style={{ display: tab === '2d' ? 'block' : 'none' }}>
          <nav className="tabs subtabs">
            <button className={`tab ${sub2d === 'standard' ? 'active' : ''}`} onClick={() => setSub2d('standard')}>
              Vues standard
            </button>
            <button
              className={`tab ${sub2d === 'special' ? 'active' : ''}`}
              onClick={() => {
                setSub2d('special');
                setSpecial2dSeen(true);
              }}
              data-testid="tab-special-views"
            >
              ✂️ Vues spéciales
            </button>
          </nav>
          <div style={{ display: sub2d === 'standard' ? 'block' : 'none' }}>
            <Views2DPage scene={scene} provider={provider} framesVersion={framesVersion} categoryColors={categoryColors} moduleLabels={moduleLabels} />
          </div>
          {special2dSeen && (tab === '2d' || !lightDevice) && (
            <div style={{ display: sub2d === 'special' ? 'block' : 'none' }}>
              <CustomViewsPage
                scene={scene}
                provider={provider}
                glassTest={glassTest}
                active={tab === '2d' && sub2d === 'special'}
                settings={settings}
                onSaveSettings={saveSettings}
                categoryColors={categoryColors}
                model={model}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
