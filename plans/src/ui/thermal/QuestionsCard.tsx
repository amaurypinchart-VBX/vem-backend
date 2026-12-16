// Questions du Bilan (A. Pinchart 07.12.2026 : « il est marqué limite, tu dois encore remplir cette chose dans le bilan,
// mais je vois nulle part où répondre aux questions… s'il y a une limite parce que je n'ai pas rempli des informations,
// que je puisse les remplir ») : chaque valeur « à vérifier » devient une question avec de quoi y répondre sur place —
// confirmer la valeur d'un matériau sur sa source ou saisir celle de la fiche, saisir un sd, l'U réel des portes,
// confirmer une hypothèse (Uw, ψ de pose, vide entre niveaux), ou aller à l'étape où ça se règle.
import { shortNote, verifiedNote } from '../../thermal/library/sourceNote';
import { useState } from 'react';
import type { ConfirmId, StudyQuestion, StudyResult, ThermalStudySettings } from '../../thermal/core/study';
import { GEOMETRIC_CONFIRMATIONS } from '../../thermal/core/study';
import { neighbourText } from '../../thermal/core/study';
import { NeighbourForm } from './SidesCard';
import type { Source } from '../../thermal/core/types';
import { fmtNumber } from '../../thermal/core/units';
import { STACK_GAP } from '../../thermal/core/presets';
import type { ThermalLibraryState } from './useThermalLibrary';

type GoStep = 'envelope' | 'parts' | 'caps';
const STEP_LABEL: Record<GoStep, string> = { envelope: 'Étape 1 Enveloppe & locaux', parts: 'Étape 2 Parois, portes & ponts', caps: 'Étape 3 Capots' };
const CONFIRM_LABEL: Record<ConfirmId, string> = {
  glazing: 'Uw des vitrages',
  'door-class': 'U des portes (classe du fournisseur)',
  'door-pose': 'ψ de pose des portes',
  stack: 'Vide entre niveaux',
  underfloor: 'Plancher sur vide (EN ISO 13370)',
  adiabatic: 'Façade contre un bâtiment chauffé (mitoyen)',
  'open-facade': 'Façades sans élément dans le modèle, fermées par le mur',
};
const today = () => new Date().toISOString().slice(0, 10);
/** Nombre saisi (virgule ou point) ; vide ou illisible = rien. */
const num = (s: string) => {
  const t = s.trim().replace(',', '.');
  if (!t) return undefined;
  const v = Number(t);
  return Number.isFinite(v) ? v : undefined;
};
/** λ lisible : 160 / 1,30 / 0,035. */
const lambdaText = (l: number) => fmtNumber(l, l >= 10 ? 0 : l >= 1 ? 2 : 3);
const CONFIRM_UNIT: Record<ConfirmId, string> = { glazing: ' W/m²K', 'door-class': ' W/m²K', 'door-pose': ' W/mK', stack: ' mm', underfloor: '', adiabatic: ' m²', 'open-facade': ' m²' };

type Setter = (f: (s: ThermalStudySettings) => ThermalStudySettings) => void;

/** révision du modèle au moment d'une confirmation (lot 1) */
const revisionOf = (s: ThermalStudySettings) => (s.revision ? { revision: s.revision.id, ...(s.revision.label ? { revisionLabel: s.revision.label } : {}) } : {});

export function QuestionsCard({ result, settings, set, state, onGo }: { result: StudyResult; settings: ThermalStudySettings; set: Setter; state: ThermalLibraryState; onGo: (s: GoStep) => void }) {
  const questions = result.questions ?? [];
  const confirmedIds = Object.keys(settings.confirmed ?? {}) as ConfirmId[];
  if (!questions.length && !confirmedIds.length) return null;
  const who = `${state.me?.firstName ?? ''} ${state.me?.lastName ?? ''}`.trim() || 'utilisateur';
  const open = questions.filter((q) => q.action.kind !== 'note');
  return (
    <div className="card" data-testid="questions-card">
      <div className="card-head">
        <h2>{open.length ? `Questions à régler (${open.length})` : 'Hypothèses confirmées'}</h2>
      </div>
      <div className="card-body">
        {open.length > 0 && <div className="hint" style={{ marginBottom: 6 }}>Tant qu’une question reste ouverte, le verdict est « limite » au mieux. Réponds ici : l’étude se recalcule à chaque réponse.</div>}
        {questions.map((q) => (
          <Question key={q.id} q={q} settings={settings} set={set} state={state} who={who} onGo={onGo} />
        ))}
        {confirmedIds.length > 0 && (
          <div style={{ marginTop: 10 }} data-testid="questions-confirmed">
            <b>Confirmé dans cette étude</b>
            <ul style={{ margin: '4px 0 0 18px' }}>
              {confirmedIds.map((id) => {
                const c = settings.confirmed?.[id];
                return (
                  <li key={id} data-testid={`confirmed-${id}`}>
                    {CONFIRM_LABEL[id]}
                    {c?.value !== undefined ? ` : ${fmtNumber(c.value, id === 'stack' ? 0 : 2)}${CONFIRM_UNIT[id]}` : ''}
                    {id === 'adiabatic' && settings.heatedNeighbour ? ` (${neighbourText(settings.heatedNeighbour)})` : ''} — {c?.by ?? '?'}, {c?.at ? c.at.slice(0, 10).split('-').reverse().join('.') : ''}
                    {c?.revisionLabel || c?.revision ? `, révision ${c.revisionLabel ?? c.revision}` : ', révision non notée (confirmation antérieure au 16.12.2026)'}
                    {c?.revision && settings.revision && c.revision !== settings.revision.id && GEOMETRIC_CONFIRMATIONS.has(id) ? <b> — à revoir : faite sur une autre révision du modèle</b> : null}{' '}
                    <button
                      className="btn small"
                      onClick={() =>
                        set((s) => {
                          const conf = { ...(s.confirmed ?? {}) };
                          delete conf[id];
                          return { ...s, confirmed: Object.keys(conf).length ? conf : undefined };
                        })
                      }
                      data-testid={`confirmed-${id}-undo`}
                    >
                      ↺ Retirer
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

function Question({ q, settings, set, state, who, onGo }: { q: StudyQuestion; settings: ThermalStudySettings; set: Setter; state: ThermalLibraryState; who: string; onGo: (s: GoStep) => void }) {
  const a = q.action;
  return (
    <div data-testid={`question-${q.id}`} style={{ borderTop: '1px solid var(--line, #e5e7eb)', padding: '6px 0' }}>
      <div>
        {a.kind === 'note' ? '• ' : '🟠 '}
        {q.text}
        {q.where?.length ? <span className="hint"> — compte dans : {q.where.join(', ')}</span> : null}
      </div>
      {q.answers.length > 0 && !(q.answers.length === 1 && q.answers[0] === q.text) && (
        <div className="hint" style={{ marginLeft: 18 }}>
          {q.answers.filter((x) => x !== q.text).join(' ; ')}
        </div>
      )}
      <div style={{ marginLeft: 18, marginTop: 4 }}>
        {a.kind === 'material' && <MaterialAnswer a={a} state={state} who={who} id={q.id} />}
        {a.kind === 'sd' && <SdAnswer k={a.key} settings={settings} set={set} id={q.id} />}
        {a.kind === 'door' && <DoorAnswer recommended={a.recommended} set={set} id={q.id} />}
        {a.kind === 'confirm' && <ConfirmAnswer a={a} settings={settings} set={set} who={who} id={q.id} />}
        {a.kind === 'confirm' && a.id === 'adiabatic' && <NeighbourAnswer area={a.value} settings={settings} set={set} who={who} id={q.id} />}
        {a.kind === 'taped' && (
          <button className="btn small" onClick={() => set((s) => ({ ...s, roofJointsTaped: true }))} data-testid={`question-${q.id}-yes`}>
            ✔ Oui, les joints seront fermés au ruban aluminium
          </button>
        )}
        {a.kind === 'goto' && (
          <button className="btn small" onClick={() => onGo(a.step)} data-testid={`question-${q.id}-go`}>
            → {STEP_LABEL[a.step]}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Façade contre un bâtiment chauffé (A. Pinchart 08.12.2026 : « pouvoir expliquer ce que c'est… et qu'après ça
 * recalcule ») : décrire le voisin réel (lame d'air, température tenue) ; enregistré, b recalculé et la situation confirmée.
 */
function NeighbourAnswer({ area, settings, set, who, id }: { area?: number; settings: ThermalStudySettings; set: Setter; who: string; id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ marginTop: 4 }}>
      <button className="btn small" onClick={() => setOpen((o) => !o)} data-testid={`question-${id}-describe`}>
        ✎ {settings.heatedNeighbour ? 'Modifier la situation réelle' : 'Décrire la situation réelle (lame d’air, température du bâtiment voisin)'}
      </button>
      {open && (
        <div style={{ marginTop: 4 }}>
          <NeighbourForm
            settings={settings}
            saveLabel="✔ Enregistrer et confirmer"
            testid={`question-${id}-neighbour`}
            onSave={(n) => {
              set((s) => ({
                ...s,
                heatedNeighbour: n,
                // lame d'air ouverte : la façade compte comme dehors, plus rien à confirmer
                ...(n.gap !== 'open' ? { confirmed: { ...(s.confirmed ?? {}), adiabatic: { at: new Date().toISOString(), by: who, ...(area !== undefined ? { value: area } : {}), ...revisionOf(s), what: `${CONFIRM_LABEL.adiabatic} (${neighbourText(n)})` } } } : {}),
              }));
              setOpen(false);
            }}
          />
        </div>
      )}
    </div>
  );
}

function MaterialAnswer({ a, state, who, id }: { a: Extract<StudyQuestion['action'], { kind: 'material' }>; state: ThermalLibraryState; who: string; id: string }) {
  const [edit, setEdit] = useState(false);
  const [lambda, setLambda] = useState(a.lambda !== undefined ? String(a.lambda).replace('.', ',') : '');
  const [ref, setRef] = useState('');
  const [msg, setMsg] = useState('');
  const m = a.product ? undefined : state.lib.materials.get(a.key);
  const p = a.product ? state.lib.products.get(a.key) : undefined;
  const save = async (value?: number, srcRef?: string) => {
    const old = (m?.source ?? p?.source) as Source | undefined;
    const source: Source = srcRef
      ? { kind: 'datasheet', ref: srcRef, date: today(), by: who, note: `saisi par ${who} le ${today()}${old?.ref ? ` (avant : ${old.ref})` : ''}` }
      : { ...(old ?? { kind: 'user', ref: '' }), by: who, date: today(), note: verifiedNote(old?.note, who, today()) };
    try {
      if (m) await state.save('material', { ...m, ...(value !== undefined ? { lambda: value } : {}), source, status: 'known' });
      else if (p) await state.save('product', { ...p, ...(value !== undefined ? (p.lambdaDesign !== undefined ? { lambdaDesign: value } : { lambdaD: value }) : {}), source, status: 'known' });
      setMsg('✅ Enregistré dans la bibliothèque thermique');
      setEdit(false);
    } catch (e) {
      setMsg(`❌ ${(e as Error).message}`);
    }
  };
  return (
    <div>
      {a.source && (
        <div className="hint">
          Source actuelle : {a.source}
          {a.note ? ` — ${shortNote(a.note)}` : ''}
        </div>
      )}
      {state.canEdit ? (
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
          {a.lambda !== undefined && (
            <button className="btn small" onClick={() => void save()} data-testid={`question-${id}-confirm`} title="La valeur est celle de la fiche / de la norme : elle passe « connue » pour toutes les études">
              ✔ λ {lambdaText(a.lambda)} vérifié sur la source
            </button>
          )}
          <button className="btn small" onClick={() => setEdit((e) => !e)} data-testid={`question-${id}-edit`}>
            ✎ Saisir la valeur de la fiche
          </button>
        </div>
      ) : (
        <div className="hint">Seul un admin, un responsable technique ou un ingénieur peut confirmer une valeur de la bibliothèque (Réglages › Bibliothèque thermique).</div>
      )}
      {edit && (
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 4, alignItems: 'center' }}>
          <label>
            λ{' '}
            <input value={lambda} onChange={(e) => setLambda(e.target.value)} style={{ width: 70 }} data-testid={`question-${id}-lambda`} /> W/mK
          </label>
          <label>
            Source{' '}
            <input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="fiche technique, DoP, norme…" style={{ width: 240 }} data-testid={`question-${id}-ref`} />
          </label>
          <button
            className="btn small primary"
            disabled={!((num(lambda) ?? 0) > 0) || !ref.trim()}
            onClick={() => void save(num(lambda), ref.trim())}
            data-testid={`question-${id}-save`}
          >
            Enregistrer
          </button>
        </div>
      )}
      {msg && <div className="hint">{msg}</div>}
    </div>
  );
}

function SdAnswer({ k, settings, set, id }: { k: string; settings: ThermalStudySettings; set: Setter; id: string }) {
  const [v, setV] = useState(settings.vapourSd?.[k] !== undefined ? String(settings.vapourSd[k]).replace('.', ',') : '');
  const value = num(v);
  return (
    <div className="row" style={{ gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      <label>
        sd{' '}
        <input value={v} onChange={(e) => setV(e.target.value)} style={{ width: 70 }} placeholder="m" data-testid={`question-${id}-sd`} /> m
      </label>
      <button className="btn small primary" disabled={value === undefined || value < 0} onClick={() => set((s) => ({ ...s, vapourSd: { ...(s.vapourSd ?? {}), [k]: value as number } }))} data-testid={`question-${id}-save`}>
        Enregistrer
      </button>
      <span className="hint">valeur de la fiche du produit (sd = μ × épaisseur) ; un film pare-vapeur courant : 2 à 100 m, un pare-pluie HPV : ≤ 0,1 m</span>
    </div>
  );
}

function DoorAnswer({ recommended, set, id }: { recommended?: number; set: Setter; id: string }) {
  const [v, setV] = useState('');
  const value = num(v);
  return (
    <div className="row" style={{ gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      <label>
        U de la porte réelle{' '}
        <input value={v} onChange={(e) => setV(e.target.value)} style={{ width: 70 }} data-testid={`question-${id}-u`} /> W/m²K
      </label>
      <button className="btn small primary" disabled={!((value ?? 0) > 0)} onClick={() => set((s) => ({ ...s, door: { ...s.door, mode: 'custom', U: value } }))} data-testid={`question-${id}-save`}>
        Enregistrer
      </button>
      {recommended !== undefined && (
        <button className="btn small" onClick={() => set((s) => ({ ...s, door: { ...s.door, mode: 'class', U: recommended } }))} data-testid={`question-${id}-class`}>
          Garder la classe U ≤ {fmtNumber(recommended, 1)} (à demander au fournisseur)
        </button>
      )}
    </div>
  );
}

function ConfirmAnswer({ a, settings, set, who, id }: { a: Extract<StudyQuestion['action'], { kind: 'confirm' }>; settings: ThermalStudySettings; set: Setter; who: string; id: string }) {
  const [v, setV] = useState(a.value !== undefined ? String(a.value).replace('.', ',') : '');
  const value = a.fixed ? a.value : a.value !== undefined || a.id === 'glazing' ? num(v) : undefined;
  const needsValue = !a.fixed && (a.value !== undefined || a.id === 'glazing');
  const confirm = () =>
    set((s) => {
      let next: ThermalStudySettings = { ...s };
      // la valeur saisie remplace celle de l'étude avant d'être confirmée
      if (value !== undefined && !a.fixed) {
        if (a.id === 'glazing') next = { ...next, glazingU: value };
        else if (a.id === 'door-class') next = { ...next, door: { ...next.door, mode: 'class', U: value } };
        else if (a.id === 'door-pose') next = { ...next, door: { ...next.door, psi: value } };
        else if (a.id === 'stack') next = { ...next, build: { ...next.build, stack: value === STACK_GAP ? undefined : { ...(next.build.stack ?? {}), gap: value } } };
      }
      // lot 1 : qui, quand, pour quelle révision du modèle, et ce qui a été confirmé en clair
      const what = `${CONFIRM_LABEL[a.id]}${value !== undefined ? ` : ${fmtNumber(value, a.id === 'stack' ? 0 : 2)}${CONFIRM_UNIT[a.id]}` : ''}`;
      return { ...next, confirmed: { ...(next.confirmed ?? {}), [a.id]: { at: new Date().toISOString(), by: who, ...(value !== undefined ? { value } : {}), ...revisionOf(s), what } } };
    });
  return (
    <div className="row" style={{ gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      {a.fixed && a.value !== undefined && (
        <span className="hint" data-testid={`question-${id}-fixed`}>
          {fmtNumber(a.value, 1)} {a.unit ?? ''} (modèle)
        </span>
      )}
      {needsValue && (
        <label>
          {a.label ?? 'Valeur'}{' '}
          <input value={v} onChange={(e) => setV(e.target.value)} style={{ width: 70 }} data-testid={`question-${id}-value`} /> {a.unit ?? ''}
        </label>
      )}
      <button className="btn small primary" disabled={needsValue && !((value ?? 0) > 0)} onClick={confirm} data-testid={`question-${id}-confirm`}>
        ✔ {needsValue ? 'Valeur confirmée' : (a.label ?? 'Confirmé')}
      </button>
      {settings.confirmed?.[a.id] && <span className="hint">(confirmé avant pour une autre valeur)</span>}
    </div>
  );
}
