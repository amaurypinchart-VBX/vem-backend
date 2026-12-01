// Étape 1 « 🧱 Murs façade par façade » (A. Pinchart 01.12.2026 : « pouvoir te dire tel type de mur se trouve où » ;
// « un côté du bâtiment se trouve contre un autre bâtiment isolé ») : pour chaque façade (lettre du plan), le type de
// mur et ce qu'il y a derrière (dehors, bâtiment chauffé et isolé ⇒ aucune perte, local non chauffé ⇒ facteur b).
// Enregistré côté par côté (`settings.sides`) ; les ponts thermiques de ces côtés suivent.
import { useMemo } from 'react';
import type { Envelope } from '../../thermal/core/envelope';
import type { SideSetting, ThermalStudySettings } from '../../thermal/core/study';
import { B_UNHEATED_SIDE, studyLibrary } from '../../thermal/core/study';
import type { ThermalLibrary } from '../../thermal/library/merge';
import { facadeRuns } from '../../thermal/report/facades';

type Exposure = 'outside' | NonNullable<SideSetting['exposure']>;

type SetS = (f: (s: ThermalStudySettings) => ThermalStudySettings) => void;

/** Valeur commune d'un réglage sur plusieurs côtés (« mixed » quand ils diffèrent). */
function commonOf<K extends keyof SideSetting>(settings: ThermalStudySettings, ids: string[], k: K): SideSetting[K] | 'mixed' | undefined {
  const vals = [...new Set(ids.map((id) => JSON.stringify(settings.sides?.[id]?.[k] ?? null)))];
  if (vals.length > 1) return 'mixed';
  return JSON.parse(vals[0]) ?? undefined;
}

/** Applique un réglage à des côtés (un réglage vide retire le côté de `settings.sides`). */
export function applySides(set: SetS, ids: string[], patch: Partial<SideSetting>) {
  set((s) => {
    const sides = { ...(s.sides ?? {}) };
    for (const id of ids) {
      const next: SideSetting = { ...(sides[id] ?? {}), ...patch };
      for (const k of Object.keys(next) as Array<keyof SideSetting>) if (next[k] === undefined) delete next[k];
      if (Object.keys(next).length) sides[id] = next;
      else delete sides[id];
    }
    return { ...s, sides: Object.keys(sides).length ? sides : undefined };
  });
}

/** Choix du mur et de ce qu'il y a derrière, pour un ou plusieurs côtés (tableau des façades, clic sur le plan). */
export function SideControls({ ids, settings, set, lib, testid }: { ids: string[]; settings: ThermalStudySettings; set: SetS; lib: ThermalLibrary; testid: string }) {
  const walls = useMemo(() => [...studyLibrary(settings, lib).constructions.values()].filter((c) => c.element === 'wall'), [settings, lib]);
  const w = commonOf(settings, ids, 'wall');
  const ex = commonOf(settings, ids, 'exposure');
  const b = commonOf(settings, ids, 'b');
  const exposure: Exposure | 'mixed' = ex === 'mixed' ? 'mixed' : (ex ?? 'outside');
  return (
    <>
      <select value={w === 'mixed' ? '#mixed' : (w ?? '')} onChange={(e) => e.target.value !== '#mixed' && applySides(set, ids, { wall: e.target.value || undefined })} style={{ maxWidth: 320 }} data-testid={`${testid}-wall`}>
        {w === 'mixed' && <option value="#mixed">(plusieurs)</option>}
        <option value="">comme l’étude ({walls.find((c) => c.key === settings.wall)?.name ?? settings.wall})</option>
        {walls
          .filter((c) => c.key !== settings.wall)
          .map((c) => (
            <option key={c.key} value={c.key}>
              {c.name}
            </option>
          ))}
      </select>{' '}
      <select
        value={exposure}
        onChange={(e) => {
          const v = e.target.value as Exposure | 'mixed';
          if (v === 'mixed') return;
          applySides(set, ids, { exposure: v === 'outside' ? undefined : v, b: v === 'unheated' ? (typeof b === 'number' ? b : B_UNHEATED_SIDE) : undefined });
        }}
        data-testid={`${testid}-exposure`}
      >
        {exposure === 'mixed' && <option value="mixed">(plusieurs)</option>}
        <option value="outside">dehors</option>
        <option value="heated">bâtiment chauffé et isolé (pas de perte)</option>
        <option value="unheated">local non chauffé / autre (facteur b)</option>
      </select>
      {exposure === 'unheated' && (
        <label className="hint" style={{ marginLeft: 6 }}>
          b{' '}
          <input
            type="number"
            min={0}
            max={1}
            step={0.05}
            style={{ width: 60 }}
            value={typeof b === 'number' ? b : B_UNHEATED_SIDE}
            onChange={(e) => applySides(set, ids, { b: Math.min(1, Math.max(0, Number(e.target.value))) })}
            data-testid={`${testid}-b`}
          />
        </label>
      )}
    </>
  );
}

export function SidesCard({ env, settings, set, lib }: { env: Envelope; settings: ThermalStudySettings; set: SetS; lib: ThermalLibrary }) {
  const runs = useMemo(() => facadeRuns(env.facades), [env]);
  if (!runs.length) return null;
  return (
    <div style={{ marginTop: 10, padding: 8, border: '1px solid var(--line, #e5e7eb)', borderRadius: 6 }} data-testid="sides-card">
      <b>Murs façade par façade</b> <span className="hint">— le type de mur de chaque façade (lettres du plan) et ce qu’il y a derrière</span>
      <table className="list" style={{ marginTop: 4 }}>
        <thead>
          <tr>
            <th>Façade</th>
            <th>Box</th>
            <th style={{ textAlign: 'right' }}>Longueur</th>
            <th>Mur</th>
            <th>Derrière</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.letter} data-testid={`side-${r.letter}`}>
              <td>
                <b>{r.letter}</b>
              </td>
              <td className="hint">{r.modules.join(', ')}</td>
              <td style={{ textAlign: 'right' }}>{(r.length / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} m</td>
              <td colSpan={2}>
                <SideControls ids={r.sides} settings={settings} set={set} lib={lib} testid={`side-${r.letter}`} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="hint" style={{ marginTop: 4 }}>
        « Bâtiment chauffé et isolé » : le mur (portes et vitrages compris) et les ponts thermiques de ce côté ne comptent plus (b = 0) ; un angle entre ce côté et un côté dehors reste compté. « Local non chauffé » : pertes × b (EN ISO 13789 ; 0,5
        par défaut, à ajuster). Les détails des ponts thermiques de chaque côté sont calculés avec son mur.
      </div>
    </div>
  );
}
