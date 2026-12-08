// Étape 1 « 🧱 Murs façade par façade » (A. Pinchart 01.12.2026 : « pouvoir te dire tel type de mur se trouve où » ;
// « un côté du bâtiment se trouve contre un autre bâtiment isolé ») : pour chaque façade (lettre du plan), le type de
// mur et ce qu'il y a derrière (dehors, bâtiment chauffé et isolé ⇒ aucune perte, local non chauffé ⇒ facteur b).
// Enregistré côté par côté (`settings.sides`) ; les ponts thermiques de ces côtés suivent.
import { useMemo, useState } from 'react';
import type { Envelope } from '../../thermal/core/envelope';
import type { HeatedNeighbour, SideSetting, ThermalStudySettings } from '../../thermal/core/study';
import { B_UNHEATED_SIDE, sideB, studyLibrary } from '../../thermal/core/study';
import { fmtNumber } from '../../thermal/core/units';
import { zoneConditions } from '../../thermal/core/zones';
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
        <option value="heated">bâtiment chauffé (mitoyen)</option>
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

/** Côtés réglés « bâtiment chauffé ». */
const heatedSides = (s: ThermalStudySettings) => Object.entries(s.sides ?? {}).filter(([, x]) => x.exposure === 'heated').map(([id]) => id);
const fmt = (v: number, d = 2) => fmtNumber(v, d);
/** Nombre saisi (virgule ou point) ; vide ou illisible = rien. */
const numIn = (t: string) => {
  const v = Number(t.trim().replace(',', '.'));
  return t.trim() && Number.isFinite(v) ? v : undefined;
};

/**
 * Bâtiment chauffé voisin tel qu'il est sur place (A. Pinchart 08.12.2026 : « 5 ou 10 cm d'air entre le bâtiment et les
 * box ; un hall sportif chauffé à une température légère ») : lame d'air et température ⇒ b recalculé sur tous les côtés
 * « bâtiment chauffé ». Utilisé à l'étape 1 et dans les questions du Bilan.
 */
export function NeighbourForm({ settings, onSave, onClear, saveLabel, testid }: { settings: ThermalStudySettings; onSave: (n: HeatedNeighbour) => void; onClear?: () => void; saveLabel: string; testid: string }) {
  const cur = settings.heatedNeighbour;
  const [label, setLabel] = useState(cur?.label ?? '');
  const [gap, setGap] = useState<HeatedNeighbour['gap']>(cur?.gap ?? 'closed');
  const [mm, setMm] = useState(cur?.gapMm !== undefined ? String(cur.gapMm) : '');
  const [theta, setTheta] = useState(cur?.theta !== undefined ? String(cur.theta).replace('.', ',') : '');
  const draft: HeatedNeighbour = { ...(label.trim() ? { label: label.trim() } : {}), gap, ...(gap !== 'contact' && numIn(mm) !== undefined ? { gapMm: numIn(mm) } : {}), ...(numIn(theta) !== undefined ? { theta: numIn(theta) } : {}) };
  const ids = heatedSides(settings);
  const bs = ids.map((id) => sideB({ ...settings, heatedNeighbour: draft }, id));
  const tis = [...new Set(ids.map((id) => zoneConditions(settings.zones[id.slice(0, id.lastIndexOf(':'))], settings.climate).theta))];
  const bMin = bs.length ? Math.min(...bs) : 0;
  const bMax = bs.length ? Math.max(...bs) : 0;
  const bText = bMax - bMin < 0.005 ? fmt(bMax) : `${fmt(bMin)} à ${fmt(bMax)}`;
  const tiText = tis.length ? tis.map((t) => `${fmt(t, 0)} °C`).join(' / ') : '—';
  return (
    <div data-testid={testid}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <label>
          Bâtiment voisin <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="hall de sport" style={{ width: 150 }} data-testid={`${testid}-label`} />
        </label>
        <label>
          Entre la box et le bâtiment{' '}
          <select value={gap} onChange={(e) => setGap(e.target.value as HeatedNeighbour['gap'])} data-testid={`${testid}-gap`}>
            <option value="contact">contact (collé)</option>
            <option value="closed">lame d’air fermée (joint en tête, en pied et aux extrémités)</option>
            <option value="open">lame d’air ouverte (l’air circule)</option>
          </select>
        </label>
        {gap !== 'contact' && (
          <label>
            Largeur <input value={mm} onChange={(e) => setMm(e.target.value)} placeholder="75" style={{ width: 60 }} data-testid={`${testid}-mm`} /> mm
          </label>
        )}
        <label title="Température la plus basse tenue pendant toute la saison de chauffe, réduit de nuit et week-end compris">
          Température tenue dans le bâtiment <input value={theta} onChange={(e) => setTheta(e.target.value)} placeholder="18" style={{ width: 50 }} data-testid={`${testid}-theta`} /> °C
        </label>
        <button
          className="btn small"
          onClick={() => {
            setTheta('18');
            if (!label.trim()) setLabel('hall de sport');
          }}
          data-testid={`${testid}-sport`}
        >
          Salle de sport 18 °C
        </button>
      </div>
      <div className="hint" style={{ marginTop: 4 }} data-testid={`${testid}-preview`}>
        {gap === 'open'
          ? '→ b = 1 : la façade compte comme dehors (lame d’air ventilée, EN ISO 6946). Fermer la lame en tête, en pied et aux extrémités (compriband, bavette) pour la compter comme fermée.'
          : draft.theta === undefined
            ? '→ b = 0 : voisin chauffé comme la box, aucune perte. Saisir la température la plus basse tenue si le bâtiment est moins chauffé.'
            : `→ b = (θi − θvoisin) / (θi − θe) = ${bText} (box ${tiText}, voisin ${fmt(draft.theta, 0)} °C, dehors ${fmt(settings.climate.thetaE, 0)} °C) : perte comptée, façade hors de la surface de référence (mitoyen)${gap === 'closed' ? ' ; la résistance de la lame d’air est négligée (côté sécurité)' : ''}.`}
        {ids.length === 0 && ' Aucun côté n’est encore réglé « bâtiment chauffé » (étape 1, Murs façade par façade).'}
      </div>
      <div className="row" style={{ gap: 6, marginTop: 4 }}>
        <button className="btn small primary" onClick={() => onSave(draft)} data-testid={`${testid}-save`}>
          {saveLabel}
        </button>
        {onClear && cur && (
          <button className="btn small" onClick={onClear} data-testid={`${testid}-clear`}>
            ↺ Retirer (contact, b = 0)
          </button>
        )}
      </div>
    </div>
  );
}

export function SidesCard({ env, settings, set, lib }: { env: Envelope; settings: ThermalStudySettings; set: SetS; lib: ThermalLibrary }) {
  const runs = useMemo(() => facadeRuns(env.facades), [env]);
  if (!runs.length) return null;
  const anyHeated = heatedSides(settings).length > 0;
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
      {anyHeated && (
        <div style={{ marginTop: 8, padding: 6, background: 'var(--bg-soft, #f8fafc)', borderRadius: 4 }}>
          <b>Bâtiment chauffé voisin</b>{' '}
          <span className="hint">— {settings.heatedNeighbour ? 'décrit' : 'non décrit : contact, chauffé comme la box (b = 0)'}</span>
          <NeighbourForm
            key={JSON.stringify(settings.heatedNeighbour ?? null)}
            settings={settings}
            onSave={(n) => set((s) => ({ ...s, heatedNeighbour: n }))}
            onClear={() =>
              set((s) => {
                const next = { ...s };
                delete next.heatedNeighbour;
                return next;
              })
            }
            saveLabel="Enregistrer"
            testid="neighbour"
          />
        </div>
      )}
      <div className="hint" style={{ marginTop: 4 }}>
        « Bâtiment chauffé (mitoyen) » : la façade sort de la surface de référence ; sans description du voisin, son mur (portes et vitrages compris) et ses ponts thermiques ne comptent plus (b = 0) ; avec sa température, b = (θi − θvoisin) / (θi − θe) ;
        lame d’air ouverte : comptée comme dehors. Un angle entre ce côté et un côté dehors reste compté. « Local non chauffé » : pertes × b (EN ISO 13789 ; 0,5 par défaut, à ajuster). Les détails des ponts thermiques de chaque côté sont calculés avec son mur.
      </div>
    </div>
  );
}
