// Étape 5 « 🧪 Essayer une autre paroi partout » (A. Pinchart 01.12.2026 : « ok on essaye en remplaçant tous les murs par
// un mur bois de 140 mm avec de la laine de roche, pare-vapeur, un vide technique de 40 mm, puis un MDF ») : une paroi
// de la bibliothèque / de l'étude, ou composée couche par couche (avec l'IA si on veut), essayée sur toute l'étude —
// tout recalculé, ponts thermiques compris — sans l'appliquer ; puis « Appliquer partout ».
import { useMemo, useState } from 'react';
import type { Envelope } from '../../thermal/core/envelope';
import type { StudyResult, ThermalStudySettings } from '../../thermal/core/study';
import { studyLibrary } from '../../thermal/core/study';
import type { Construction } from '../../thermal/core/types';
import type { ThermalLibrary } from '../../thermal/library/merge';
import type { WallScope } from '../../thermal/core/levers';
import { applyWallScope } from '../../thermal/core/levers';
import { facadeRuns } from '../../thermal/report/facades';
import { studyAsync } from '../../thermal/worker/studyClient';
import { fmtNumber } from '../../thermal/core/units';
import { WallComposerDialog } from './WallComposer';
import type { ThermalLibraryState } from './useThermalLibrary';
import { useWallAi } from './wallAi';

interface Trial {
  key: string;
  name: string;
  busy: boolean;
  Umean?: number;
  H?: number;
  Uwall?: number;
  error?: string;
  construction?: Construction;
}

export function WallTrialCard({ env, settings, set, lib, result, state }: { env: Envelope; settings: ThermalStudySettings; set: (f: (s: ThermalStudySettings) => ThermalStudySettings) => void; lib: ThermalLibrary; result: StudyResult; state: ThermalLibraryState }) {
  const wlib = useMemo(() => studyLibrary(settings, lib), [settings, lib]);
  const walls = [...wlib.constructions.values()].filter((c) => c.element === 'wall' && c.key !== settings.wall);
  const [pick, setPick] = useState('');
  const [trials, setTrials] = useState<Trial[]>([]);
  const [compose, setCompose] = useState(false);
  const ai = useWallAi();
  // paroi de la bibliothèque : rien à ajouter ; paroi composée : gardée dans l'étude
  // lot 4 : portée de la variante — tout le projet, des box, une façade (ses côtés)
  const runs = useMemo(() => facadeRuns(env.facades), [env.facades]);
  const modules = useMemo(() => [...new Set(env.facades.map((f) => f.moduleId))].sort(), [env.facades]);
  const [scopeKind, setScopeKind] = useState<'project' | 'modules' | 'facade'>('project');
  const [scopeIds, setScopeIds] = useState<string[]>([]);
  const scope: WallScope =
    scopeKind === 'modules' && scopeIds.length ? { kind: 'modules', ids: scopeIds } : scopeKind === 'facade' && scopeIds.length ? { kind: 'sides', ids: runs.filter((r) => scopeIds.includes(r.letter)).flatMap((r) => r.sides) } : { kind: 'project' };
  const withWall = (s: ThermalStudySettings, c: Construction) => applyWallScope({ ...s, customWalls: lib.constructions.has(c.key) ? s.customWalls : [...(s.customWalls ?? []).filter((x) => x.key !== c.key), c] }, c.key, scope, env.facades);
  const run = async (c: Construction) => {
    setTrials((t) => [{ key: c.key, name: c.name, busy: true, construction: c }, ...t.filter((x) => x.key !== c.key)]);
    try {
      const a = await studyAsync('trial', env, withWall(settings, c), lib);
      setTrials((t) => t.map((x) => (x.key === c.key ? { ...x, busy: false, Umean: a.result.Umean, H: a.result.H, Uwall: a.result.U.wall } : x)));
    } catch (e) {
      setTrials((t) => t.map((x) => (x.key === c.key ? { ...x, busy: false, error: (e as Error).message } : x)));
    }
  };
  const target = settings.target.value;
  return (
    <div className="card" data-testid="wall-trial">
      <div className="card-head">
        <h2>🧪 Essayer une autre paroi partout</h2>
      </div>
      <div className="card-body">
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <select value={pick} onChange={(e) => setPick(e.target.value)} style={{ maxWidth: 420 }} data-testid="wall-trial-pick">
            <option value="">— une paroi de la bibliothèque / de l’étude —</option>
            {walls.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name}
              </option>
            ))}
          </select>
          <button className="btn small" disabled={!pick} onClick={() => wlib.constructions.get(pick) && run(wlib.constructions.get(pick) as Construction)} data-testid="wall-trial-run">
            Essayer
          </button>
          <button className="btn small" onClick={() => setCompose(true)} data-testid="wall-trial-compose">
            🧱 Composer une paroi à essayer{ai.enabled ? ' (ou la décrire à l’IA)' : ''}…
          </button>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 6 }} data-testid="wall-trial-scope">
          <span>Appliquer à :</span>
          <select
            value={scopeKind}
            onChange={(e) => {
              setScopeKind(e.target.value as 'project' | 'modules' | 'facade');
              setScopeIds([]);
              setTrials([]);
            }}
            data-testid="wall-trial-scope-kind"
          >
            <option value="project">tout le projet</option>
            <option value="modules">des box</option>
            <option value="facade">des façades</option>
          </select>
          {scopeKind !== 'project' &&
            (scopeKind === 'modules' ? modules : runs.map((r) => r.letter)).map((id) => (
              <label key={id}>
                <input
                  type="checkbox"
                  checked={scopeIds.includes(id)}
                  onChange={(e) => {
                    setScopeIds((x) => (e.target.checked ? [...x, id] : x.filter((y) => y !== id)));
                    setTrials([]);
                  }}
                  data-testid={`wall-trial-scope-${id}`}
                />{' '}
                {scopeKind === 'facade' ? `façade ${id}` : id}
              </label>
            ))}
        </div>
        <div className="hint" style={{ marginTop: 4 }}>
          {scope.kind === 'project' ? 'Tous les murs remplacés (y compris ceux choisis façade par façade)' : `Seuls les côtés choisis (${scope.kind === 'modules' ? scope.ids.join(', ') : `${scope.ids.length} côtés`}) changent`}, tout recalculé — ponts thermiques des jonctions compris — sans rien changer à l’étude. Actuel : U moyen {fmtNumber(result.Umean ?? NaN, 3)} W/m²K, objectif {fmtNumber(target, 2)}.
        </div>
        {trials.length > 0 && (
          <table className="list" style={{ marginTop: 6 }} data-testid="wall-trial-table">
            <thead>
              <tr>
                <th>Paroi essayée</th>
                <th style={{ textAlign: 'right' }}>U mur</th>
                <th style={{ textAlign: 'right' }}>U moyen</th>
                <th style={{ textAlign: 'right' }}>Gain (W/K)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {trials.map((t) => (
                <tr key={t.key} data-testid="wall-trial-row">
                  <td>{t.name}</td>
                  <td style={{ textAlign: 'right' }}>{t.busy ? '…' : fmtNumber(t.Uwall ?? NaN, 3)}</td>
                  <td style={{ textAlign: 'right', color: t.Umean !== undefined && t.Umean <= target ? '#15803d' : undefined }}>{t.busy ? 'calcul…' : t.error ? t.error : fmtNumber(t.Umean ?? NaN, 3)}</td>
                  <td style={{ textAlign: 'right' }}>{t.busy || t.H === undefined || result.H === undefined ? '' : fmtNumber(result.H - t.H, 1)}</td>
                  <td>
                    {!t.busy && !t.error && t.construction && (
                      <button className="btn small" onClick={() => set((s) => withWall(s, t.construction as Construction))} data-testid="wall-trial-apply">
                        {scope.kind === 'project' ? 'Appliquer partout' : 'Appliquer à la portée choisie'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {compose && (
          <WallComposerDialog
            lib={wlib}
            canEdit={state.canEdit}
            onClose={() => setCompose(false)}
            onUse={(c) => {
              setCompose(false);
              void run(c);
            }}
            onMemorize={async (c) => {
              await state.save('construction', c);
              setCompose(false);
              void run(c);
            }}
            advise={async (r) => (await studyAsync('advice', env, settings, lib, { recipe: r })).advice ?? []}
            aiDescribe={ai.enabled ? (text) => ai.run(text, wlib) : undefined}
            useLabel="🧪 Essayer cette paroi sur l’étude"
          />
        )}
      </div>
    </div>
  );
}
