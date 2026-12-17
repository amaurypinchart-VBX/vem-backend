// Étape « 3 Capots » de l'étude thermique : l'étude pose et dessine les capots endroit par endroit (A. Pinchart
// 30.11.2026 : « l'étude devrait aussi dessiner automatiquement les endroits où il faut capoter »). Plan cliquable par
// vue (façades, toiture, plancher), pose automatique là où il y a un risque de moisissure / condensation, puis jusqu'à
// l'objectif U, capot endroit par endroit, quantités à fabriquer, plan des capots en PDF A3 (FR / EN / DE).
import { useMemo, useState } from 'react';
import type { Envelope } from '../../thermal/core/envelope';
import type { LocationResult, StudyResult, ThermalStudySettings } from '../../thermal/core/study';
import { BRIDGE_LABEL } from '../../thermal/core/study';
import type { Cap, JunctionClass } from '../../thermal/core/presets';
import type { MouldRescue } from '../../thermal/core/levers';
import type { AutoCapsResult } from '../../thermal/core/caps';
import { capAllowed, capCodes, capExclusions, capKeyOf, capText, capVariants, clearCaps, fabricatedCap, fmtCapLength, sameCap, setCapsAt, UNRESOLVED_HINT } from '../../thermal/core/caps';
import type { CapLang, CapView, PlanModule } from '../../thermal/report/capPlan';
import { CAP_COLORS, CAP_LABELS, CAP_VIEWS, CapPlanDrawing, locState, viewLevels, viewOf } from '../../thermal/report/capPlan';
import { fmtNumber } from '../../thermal/core/units';
import { compareFRsi, fRsiSentence, fmtFRsi } from '../../thermal/core/fRsiCompare';

const n2 = (v: number | undefined, d = 2) => (v === undefined || !Number.isFinite(v) ? '—' : fmtNumber(v, d));
const capId = (c: Cap | null) => (c ? capKeyOf(c) : 'none');

export function CapsCard({
  env,
  modules,
  settings,
  set,
  result,
  busy,
  auto,
  onAuto,
  onUndo,
  onDetail,
  onPdf,
  pdfBusy,
  onSketchup,
}: {
  env: Envelope;
  modules: PlanModule[];
  settings: ThermalStudySettings;
  set: (f: (s: ThermalStudySettings) => ThermalStudySettings) => void;
  result: StudyResult | null;
  busy: string;
  auto: (AutoCapsResult & { rescue?: MouldRescue }) | null;
  onAuto: (toTarget: boolean) => void;
  /** revenir aux réglages d'avant la dernière pose automatique */
  onUndo?: () => void;
  onDetail: (cls: JunctionClass, cap: Cap | null) => void;
  onPdf: (lang: CapLang) => void;
  pdfBusy: boolean;
  /** fichier des capots pour l'extension SketchUp */
  onSketchup?: () => void;
}) {
  const locs = useMemo(() => result?.locations ?? [], [result]);
  const [view, setView] = useState<CapView>(() => {
    const risky = locs.find((l) => l.mould && !l.mould.ok);
    return risky ? viewOf(risky.cls) : 'facade';
  });
  const [sel, setSel] = useState<string | null>(null);
  const [level, setLevel] = useState<number | undefined>(undefined);
  const levels = viewLevels(view, modules);
  const shownLevel = levels[0] === undefined ? undefined : levels.includes(level) ? level : levels[0];
  const [lang, setLang] = useState<CapLang>('fr');
  const codes = useMemo(() => capCodes(locs), [locs]);
  const selected = locs.find((l) => l.id === sel) ?? null;
  const counts = (v: CapView) => {
    const cls = CAP_VIEWS.find((x) => x.key === v)!.classes;
    const here = locs.filter((l) => cls.includes(l.cls));
    return { capped: here.filter((l) => fabricatedCap(l)).length, risk: here.filter((l) => l.mould && !l.mould.ok).length, all: here.length };
  };
  const risk = locs.filter((l) => l.mould && !l.mould.ok).length;
  const pts = modules.flatMap((m) => m.outline);
  const W = pts.length ? Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0])) + 3000 : 1000;
  const H = pts.length ? Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1])) + 3000 : 1000;
  const text = Math.max(W, H) / 55;
  const L = CAP_LABELS.fr;

  return (
    <div className="card" data-testid="caps-card">
      <div className="card-head">
        <h2>Capots : où les poser</h2>
        <div style={{ flex: 1 }} />
        <span className={`badge ${risk ? 'ko' : 'ok'}`} data-testid="caps-risk">
          {risk ? `${risk} endroit${risk > 1 ? 's' : ''} à risque (moisissure / condensation)` : 'aucun endroit à risque'}
        </span>
      </div>
      <div className="card-body">
        <label className="row" style={{ gap: 6, marginBottom: 6 }} title="Par défaut on ne pose rien par l’extérieur : les poteaux et les rives sont réisolés par l’intérieur">
          <input type="checkbox" checked={!!settings.capsOutside} onChange={(e) => set((s) => ({ ...s, capsOutside: e.target.checked || undefined }))} data-testid="caps-outside" />
          Autoriser les capots par l’extérieur (autour des poteaux, sur et sous les rives)
          {!settings.capsOutside && <span className="hint">— sinon seulement par l’intérieur</span>}
        </label>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button className="btn primary" disabled={!!busy || !result || settings.locks.bridges} onClick={() => onAuto(false)} data-testid="caps-auto" title="Pose le plus petit capot qui suffit à chaque endroit où il y a un risque, et seulement là">
            🪄 Capoter là où il y a un risque
          </button>
          <button className="btn" disabled={!!busy || !result || settings.locks.bridges} onClick={() => onAuto(true)} data-testid="caps-auto-target" title="Puis ajoute des capots endroit par endroit (le plus de gain par mètre posé, ou par prix quand ils sont saisis) jusqu'à l'objectif U">
            🎯 … et jusqu’à l’objectif U {fmtNumber(settings.target.value, 2)}
          </button>
          <button className="btn" disabled={!!busy || !locs.some((l) => l.cap)} onClick={() => set(clearCaps)} data-testid="caps-clear">
            ✕ Retirer tous les capots
          </button>
          <div style={{ flex: 1 }} />
          <select value={lang} onChange={(e) => setLang(e.target.value as CapLang)} style={{ width: 'auto' }} data-testid="caps-pdf-lang">
            <option value="fr">FR</option>
            <option value="en">EN</option>
            <option value="de">DE</option>
          </select>
          <button className="btn" disabled={pdfBusy || !result} onClick={() => onPdf(lang)} data-testid="caps-pdf">
            {pdfBusy ? 'PDF…' : '⬇ Plan des capots (PDF A3)'}
          </button>
          {onSketchup && (
            <button
              className="btn"
              disabled={!result || !codes.length}
              onClick={onSketchup}
              data-testid="caps-skp"
              title="Fichier à ouvrir dans SketchUp : Extensions › Viewbox › « Importer les capots de l’étude thermique… » (extension 1.6.0) — les capots C1, C2… sont dessinés à leur place, une balise par code"
            >
              ⬇ Capots pour SketchUp
            </button>
          )}
        </div>
        {busy && <div className="hint" style={{ marginTop: 6 }}>{busy}</div>}
        {settings.locks.bridges && <div className="hint" style={{ marginTop: 6 }}>Les ponts thermiques sont verrouillés (Solutions) : la pose automatique est désactivée.</div>}
        {auto && <AutoSummary a={auto} onUndo={onUndo} />}

        <div className="row" style={{ marginTop: 10, gap: 4 }}>
          <nav className="tabs">
            {CAP_VIEWS.map((v) => {
              const c = counts(v.key);
              if (v.key === 'stack' && !c.all) return null;
              return (
                <button key={v.key} className={`tab ${view === v.key ? 'active' : ''}`} onClick={() => setView(v.key)} data-testid={`caps-view-${v.key}`}>
                  {v.key === 'facade' ? 'Façades (poteaux, angles)' : v.key === 'roof' ? 'Toiture (rives hautes)' : v.key === 'floor' ? 'Plancher (rives basses)' : 'Entre niveaux'}{' '}
                  <span style={{ opacity: 0.75 }}>
                    {c.capped}/{c.all}
                    {c.risk ? ` · ⚠ ${c.risk}` : ''}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 3fr) minmax(280px, 2fr)', gap: 12, marginTop: 6 }} className="thermal-split">
          <div>
            {levels.length > 1 && (
              <div className="row" style={{ gap: 4, marginBottom: 4 }}>
                <span className="hint">Niveau :</span>
                {levels.map((lv) => (
                  <button key={lv} className={`btn small ${shownLevel === lv ? 'primary' : ''}`} onClick={() => setLevel(lv)} data-testid={`caps-level-${lv}`}>
                    {lv === 0 ? 'rez-de-chaussée' : `niveau ${lv}`}
                  </button>
                ))}
              </div>
            )}
            {modules.length ? (
              <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', maxHeight: 480, background: '#0c0e12', borderRadius: 6 }} data-testid="caps-plan">
                <CapPlanDrawing modules={modules} locations={locs} codes={codes} view={view} level={shownLevel} frame={{ x: 0, y: 0, w: W, h: H }} text={text} dark selected={sel} onPick={setSel} />
              </svg>
            ) : (
              <div className="hint">Aucune Viewbox dans le modèle.</div>
            )}
            <div className="row hint" style={{ gap: 12, marginTop: 4 }}>
              {(['capped', 'risk', 'none'] as const).map((k) => (
                <span key={k}>
                  <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 5, background: CAP_COLORS[k], marginRight: 4 }} />
                  {k === 'capped' ? L.capped : k === 'risk' ? L.risk : L.none}
                </span>
              ))}
              <span>Clic sur un endroit = son capot.</span>
            </div>
          </div>
          <div>
            {selected ? (
              <LocationPanel l={selected} settings={settings} set={set} onDetail={onDetail} onClose={() => setSel(null)} />
            ) : (
              <div className="hint">Cliquer sur un poteau, un angle ou une rive du plan pour voir son calcul et choisir son capot.</div>
            )}
            <h3 style={{ marginTop: 12 }}>Capots à fabriquer</h3>
            <table className="list" data-testid="caps-codes">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Où / capot</th>
                  <th style={{ textAlign: 'right' }}>Nb</th>
                  <th style={{ textAlign: 'right' }}>m</th>
                </tr>
              </thead>
              <tbody>
                {codes.map((c) => (
                  <tr key={c.code} data-testid={`caps-code-${c.code}`}>
                    <td>
                      <b style={{ color: CAP_COLORS.capped }}>{c.code}</b>
                    </td>
                    <td>{c.text}</td>
                    <td style={{ textAlign: 'right' }}>{c.count}</td>
                    <td style={{ textAlign: 'right' }}>{fmtCapLength(c.length, fmtNumber, 1)}</td>
                  </tr>
                ))}
                {!codes.length && (
                  <tr>
                    <td colSpan={4} className="hint">
                      Aucun capot posé.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {(() => {
              // lot 7 : endroits capotés sans pièce à fabriquer (longueur nulle, membrane)
              const ex = capExclusions(locs);
              return ex.zero.length || ex.membrane.length ? (
                <div className="hint" style={{ marginTop: 6 }} data-testid="caps-excluded">
                  {ex.zero.length ? `${ex.zero.length} endroit${ex.zero.length > 1 ? 's' : ''} de longueur nulle : aucune pièce à fabriquer. ` : ''}
                  {ex.membrane.length ? `${ex.membrane.length} endroit${ex.membrane.length > 1 ? 's' : ''} en membrane : pas un capot (pas de plan de capot, pas de bloc SketchUp).` : ''}
                </div>
              ) : null;
            })()}
            <div className="hint" style={{ marginTop: 6 }}>
              {env.counts.facadeJunctions} jonctions de box en façade · {env.counts.outerCorners + env.counts.innerCorners} angles · rives côté par côté. Capots PIR λ 0,022, débord 50 mm.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function AutoSummary({ a, onUndo }: { a: AutoCapsResult & { rescue?: MouldRescue }; onUndo?: () => void }) {
  const dU = (a.before.Umean ?? NaN) - (a.after.Umean ?? NaN);
  return (
    <div className="card" style={{ marginTop: 8, background: 'rgba(22,163,74,0.08)' }} data-testid="caps-auto-summary">
      <div className="card-body">
        <div>
          {a.mould.length ? `✔ ${a.mould.length} endroit${a.mould.length > 1 ? 's' : ''} capoté${a.mould.length > 1 ? 's' : ''} contre la moisissure / condensation` : 'Aucun endroit à capoter pour la moisissure.'}
          {a.target.length ? ` · ${a.target.length} de plus pour l’objectif U` : ''}
          {Number.isFinite(dU) ? ` · U moyen ${n2(a.before.Umean, 3)} → ${n2(a.after.Umean, 3)} W/m²K` : ''}
          {a.target.length || a.mould.length ? (a.reached ? ' · objectif atteint' : ' · objectif pas atteint avec les capots seuls (voir Solutions)') : ''}
        </div>
        {a.rescue && a.rescue.steps.length > 0 && (
          <div style={{ marginTop: 6 }} data-testid="caps-rescue">
            🛟 Aucun capot ne suffisait à certains endroits : solution{a.rescue.steps.length > 1 ? 's' : ''} appliquée{a.rescue.steps.length > 1 ? 's' : ''} en plus —{' '}
            {a.rescue.steps.map((st) => `${st.label} (règle ${st.fixed} endroit${st.fixed > 1 ? 's' : ''})`).join(' ; ')}.
          </div>
        )}
        {onUndo && (
          <div style={{ marginTop: 6 }}>
            <button className="btn" onClick={onUndo} data-testid="caps-undo">
              ↩ Annuler (revenir à avant)
            </button>
          </div>
        )}
        {a.unresolved.length > 0 && (
          <div className="warning" style={{ marginTop: 6 }} data-testid="caps-unresolved">
            ⚠ {a.unresolved.length} endroit{a.unresolved.length > 1 ? 's' : ''} où même le plus fort capot ne suffit pas (capot le plus fort posé) :{' '}
            {[...new Set(a.unresolved.map((u) => u.cls))].map((cls) => `${BRIDGE_LABEL[cls]} (${a.unresolved.filter((u) => u.cls === cls).length}) → ${UNRESOLVED_HINT[cls]}`).join(' ; ')}.
          </div>
        )}
      </div>
    </div>
  );
}

function LocationPanel({
  l,
  settings,
  set,
  onDetail,
  onClose,
}: {
  l: LocationResult;
  settings: ThermalStudySettings;
  set: (f: (s: ThermalStudySettings) => ThermalStudySettings) => void;
  onDetail: (cls: JunctionClass, cap: Cap | null) => void;
  onClose: () => void;
}) {
  const typeCap = settings.caps[l.cls] ?? null;
  const own = l.capFrom === 'location';
  const st = locState(l);
  // capots permis (+ celui déjà posé ici s'il ne l'est plus, pour le voir)
  const options: Array<Cap | null> = [null, ...capVariants(l.cls, settings), ...(l.cap && !capAllowed(settings, l.cap) ? [l.cap] : [])];
  const value = own ? capId(l.cap) : 'type';
  return (
    <div className="card" style={{ background: 'rgba(148,163,184,0.08)' }} data-testid="caps-location">
      <div className="card-body">
        <div className="row">
          <b style={{ flex: 1 }}>{l.label}</b>
          <button className="btn small" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="hint">
          {fmtCapLength(l.length, fmtNumber, 2)} m · ψ {n2(l.psi, 3)} W/mK · H {n2(l.H, 2)} W/K
        </div>
        {l.mould && (
          <div style={{ marginTop: 4 }}>
            <span className={`badge ${st === 'risk' ? 'ko' : 'ok'}`} data-testid="caps-location-mould">
              {l.mould.ok ? '✔ pas de risque' : l.mould.dew ? '💧 condensation' : '⚠ moisissure'} · fRsi {(() => { const c = compareFRsi(l.fRsi, Math.max(l.mould.fMin, l.mould.fDew)); return c ? fRsiSentence(c) : fmtFRsi(l.fRsi); })()} · θsi {n2(l.thetaSi, 1)} °C
            </span>
            <div className="hint">Local le plus exigeant : {l.mould.zone}</div>
          </div>
        )}
        <div className="row" style={{ marginTop: 8 }}>
          <span>Capot ici :</span>
          <select
            value={value}
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'type') set((s) => setCapsAt(s, [{ cls: l.cls, id: l.id, cap: undefined }]));
              else set((s) => setCapsAt(s, [{ cls: l.cls, id: l.id, cap: options.find((c) => capId(c) === v) ?? null }]));
            }}
            data-testid="caps-location-select"
          >
            <option value="type">comme le type ({capText(l.cls, typeCap)})</option>
            {options.map((c) => (
              <option key={capId(c)} value={capId(c)}>
                {capText(l.cls, c)}
              </option>
            ))}
          </select>
          <button className="btn small" onClick={() => onDetail(l.cls, l.cap)} data-testid="caps-location-detail">
            📐 Détail
          </button>
        </div>
        {own && !sameCap(l.cap, typeCap) && <div className="hint">Réglé à cet endroit (le type est « {capText(l.cls, typeCap)} »).</div>}
      </div>
    </div>
  );
}
