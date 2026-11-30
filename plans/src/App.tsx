import { useEffect, useState } from 'react';
import type { ClassificationRules } from './core/types';
import { DEFAULT_RULES, mergeRules } from './core/classification';
import type { Project } from './api/vem';
import { PROJECT_ID, TOKEN, vem } from './api/vem';
import { ModelsPage } from './ui/ModelsPage';
import { SettingsPage } from './ui/SettingsPage';
import { LibraryPage } from './ui/structure/LibraryPage';
import { RuleLibrary } from './ui/loading/RuleLibrary';
import { ViewSettings } from './ui/customViews/ViewSettings';
import { ThermalLibraryPage } from './ui/thermal/ThermalLibraryPage';
import { setDisplayRules } from './ui/common';
import { installCrashLog, takeLastCrash } from './ui/crashLog';

export function App() {
  const [tab, setTab] = useState<'models' | 'settings'>('models');
  const [settingsTab, setSettingsTab] = useState<'rules' | 'library' | 'loading' | 'views' | 'thermal'>('rules');
  const [project, setProject] = useState<Project | null>(null);
  const [rules, setRules] = useState<ClassificationRules>(DEFAULT_RULES);
  const [rulesKey, setRulesKey] = useState(0);
  const [fatal, setFatal] = useState('');
  const [allowed, setAllowed] = useState(false);
  // iOS recharge la page sur « Modèles » après l'avoir fermée (mémoire) : le bandeau doit s'afficher ici
  const [crashed, setCrashed] = useState(() => (installCrashLog(), takeLastCrash()));

  useEffect(() => {
    if (!PROJECT_ID) {
      setFatal('Aucun projet indiqué. Ouvre Plans Viewbox depuis la fiche d’un projet VEM (section Modèles 3D).');
      return;
    }
    if (!TOKEN) {
      setFatal('Session VEM introuvable. Connecte-toi à VEM puis rouvre cet outil depuis la fiche projet.');
      return;
    }
    vem
      .me()
      .then((me) => {
        if (me.plansAccess) setAllowed(true);
        else setFatal('Accès aux Plans 2D non activé pour ton compte. Demande à un responsable de l’activer (VEM › Équipe › fiche du membre).');
      })
      .catch((e: Error) => setFatal(e.message));
    vem
      .project(PROJECT_ID)
      .then(setProject)
      .catch((e: Error) => setFatal(e.message));
    vem
      .getRules()
      .then((saved) => {
        const merged = mergeRules(saved);
        setDisplayRules(merged);
        setRules(merged);
        setRulesKey((k) => k + 1);
      })
      .catch(() => {
        /* règles par défaut */
      });
  }, []);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          📐 Plans Viewbox
          <small>{project ? `${project.internalNumber ? project.internalNumber + ' · ' : ''}${project.name}` : ''}</small>
        </div>
        <nav className="tabs">
          <button className={`tab ${tab === 'models' ? 'active' : ''}`} onClick={() => setTab('models')}>
            Modèles
          </button>
          <button className={`tab ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')}>
            Réglages
          </button>
        </nav>
        <div className="spacer" />
        <a className="btn small" href="tools/viewbox_prep.rbz" download title="Extension SketchUp : prépare et exporte le modèle pour VEM">
          🧩 Extension SketchUp
        </a>
      </header>
      <main className="main">
        {crashed && (
          <div className="error-box" style={{ margin: '0 0 12px' }} data-testid="crash-banner">
            ⚠ La page s’est fermée toute seule la dernière fois, pendant : « {crashed.label} » (mémoire du téléphone saturée, le plus souvent).{' '}
            <button className="btn small" onClick={() => setCrashed(null)}>
              OK
            </button>
          </div>
        )}
        {fatal ? (
          <div className="center-msg">{fatal}</div>
        ) : !allowed ? (
          <div className="center-msg">Chargement…</div>
        ) : (
          <>
            <div style={{ display: tab === 'models' ? 'block' : 'none' }}>
              <ModelsPage rules={rules} />
            </div>
            <div style={{ display: tab === 'settings' ? 'block' : 'none' }}>
              <nav className="tabs" style={{ maxWidth: 1400, margin: '0 auto 12px' }}>
                <button className={`tab ${settingsTab === 'rules' ? 'active' : ''}`} onClick={() => setSettingsTab('rules')}>
                  Classement des pièces
                </button>
                <button className={`tab ${settingsTab === 'library' ? 'active' : ''}`} onClick={() => setSettingsTab('library')}>
                  Bibliothèque structure
                </button>
                <button className={`tab ${settingsTab === 'loading' ? 'active' : ''}`} onClick={() => setSettingsTab('loading')}>
                  Règles de loading
                </button>
                <button className={`tab ${settingsTab === 'views' ? 'active' : ''}`} onClick={() => setSettingsTab('views')} data-testid="settings-views">
                  Vues spéciales
                </button>
                <button className={`tab ${settingsTab === 'thermal' ? 'active' : ''}`} onClick={() => setSettingsTab('thermal')} data-testid="settings-thermal">
                  🌡 Bibliothèque thermique
                </button>
              </nav>
              {settingsTab === 'views' && tab === 'settings' && <ViewSettings />}
              {settingsTab === 'library' && <LibraryPage />}
              {settingsTab === 'thermal' && <ThermalLibraryPage />}
              {/* rechargée à chaque ouverture : une règle validée depuis une loading liste doit y apparaître */}
              {settingsTab === 'loading' && tab === 'settings' && <RuleLibrary />}
              <div style={{ display: settingsTab === 'rules' ? 'block' : 'none' }}>
                <SettingsPage
                  key={rulesKey}
                  rules={rules}
                  onSaved={(r) => {
                    setDisplayRules(r);
                    setRules(r);
                  }}
                />
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
