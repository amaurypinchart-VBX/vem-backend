// « 🌡 Étude thermique — bâtiment saisi » (T15–T17), ouverte depuis la page Modèles comme le « Calage rapide » : un
// bâtiment quelconque sans modèle SketchUp (A. Pinchart 01.12.2026 : « utilisable pour du bois, du béton, du métal
// léger, du metal stud… par tout le monde » ; « métal acier puis bois dans les murs »). Étapes : 1 Bâtiment (niveaux,
// contours, locaux, climat, objectif et exigences) · 2 Parois & baies (parois types de la bibliothèque, plancher bas,
// poteaux, baies, ψ de catalogue) · 3 Résultats (U, ponts thermiques calculés en 2D avec leur coupe, raccords,
// humidité, couches à mettre en œuvre, exigences) · 4 Rapport (PDF FR / EN / DE, enregistré dans le projet).
// Enregistré dans `thermal_studies` (sans version de modèle, `settings.mode = 'generic'`).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Project, ThermalStudyRecord, VemUser } from '../../api/vem';
import { PROJECT_ID, vem } from '../../api/vem';
import { ContributionsTable } from './ContributionsTable';
import { FACE_SOURCE_COLOR, FaceRegisterTable } from './FaceRegisterTable';
import { PlanTrace } from './PlanTrace';
import type { GenericAdjacent } from '../../thermal/core/faceRegister';
import { genericContributions } from '../../thermal/core/contributions';
import { StatusPanel } from './StatusPanel';
import { JurisdictionCard } from './JurisdictionCard';
import { migrateGenericSettings } from '../../thermal/core/migrate';
import { THERMAL_ENGINE_VERSION, importStudyFile, studyFile } from '../../thermal/core/audit';
import { parseStudyFile } from '../../thermal/core/fileChecks';
import type { GenericStudyResult, GenericStudySettings } from '../../thermal/core/genericStudy';
import { defaultGenericSettings, genericJunctionDetail, genericStatusInput } from '../../thermal/core/genericStudy';
import type { GenericBuilding, GenericFloorKind, GenericOpening, P2 } from '../../thermal/core/genericBuilding';
import { edgesOf, genericEnvelope, rectOutline } from '../../thermal/core/genericBuilding';
import { GENERIC_JUNCTION_LABEL, type GenericJunctionKind } from '../../thermal/core/genericJunction';
import type { DetailSpec } from '../../thermal/core/detail';
import type { UseKey } from '../../thermal/core/zones';
import { ZONE_USES, zoneConditions } from '../../thermal/core/zones';
import { VERDICT_LABEL } from '../../thermal/core/records';
import { fmtNumber } from '../../thermal/core/units';
import { applyClimateSearch } from '../../thermal/core/climateSearch';
import { genericAsync } from '../../thermal/worker/genericClient';
import type { Lang } from '../../thermal/report/i18n';
import { titleBlockFromProject } from '../../sheets/titleBlock';
import { downloadBlob } from '../common';
import { freshImport } from '../newVersion';
import { useThermalLibrary } from './useThermalLibrary';
import { DetailEditor } from './DetailEditor';
import { WallComposerDialog } from './WallComposer';
import type { Construction } from '../../thermal/core/types';
import { SheetBlock } from './LayersCard';
import { RequirementFields } from './RequirementFields';
import { HallsCard } from './HallsCard';
import { compareFRsi, fRsiSentence, fmtFRsi, fmtFRsiGap } from '../../thermal/core/fRsiCompare';
import { MoistureExtras } from './MoistureExtras';

type Tab = 'building' | 'parts' | 'results' | 'report';
type Set = (f: (s: GenericStudySettings) => GenericStudySettings) => void;
const n2 = (v: number | undefined, d = 2) => (v === undefined || !Number.isFinite(v) ? '—' : fmtNumber(v, d));
const numIn = (v: number | undefined, on: (n: number | undefined) => void, testid: string, w = 64, step = 'any') => (
  <input type="number" step={step} style={{ width: w }} value={v ?? ''} onChange={(e) => on(e.target.value === '' ? undefined : Number(e.target.value))} data-testid={testid} />
);

/** Réglages enregistrés relus (tolérant) : ce qui manque reprend l'exemple. */
export function loadGeneric(x: unknown): GenericStudySettings {
  const d = defaultGenericSettings();
  const s = (x ?? {}) as Partial<GenericStudySettings>;
  // lot 5 : un projet fait seulement de halls n'a aucun niveau
  if (s.mode !== 'generic' || !(s.building?.levels?.length || s.building?.halls?.length)) return d;
  // lot 4 : λ du sol / b supposés par les anciennes versions écrits dans l'étude avec leur source (trace, résultat inchangé)
  return migrateGenericSettings({ ...d, ...s, building: { ...d.building, ...s.building }, zones: s.zones ?? {}, climate: { ...d.climate, ...(s.climate ?? {}) }, target: s.target ?? d.target }).settings;
}

const outlineText = (o: P2[]) => o.map((p) => `${fmtNumber(p[0] / 1000, 2)} ; ${fmtNumber(p[1] / 1000, 2)}`).join('\n');
function parseOutline(t: string): P2[] | null {
  const pts = t
    .split('\n')
    .map((l) => l.split(/[;\t]/).map((x) => Number(x.trim().replace(',', '.'))))
    .filter((v) => v.length >= 2 && Number.isFinite(v[0]) && Number.isFinite(v[1]))
    .map((v) => [v[0] * 1000, v[1] * 1000] as P2);
  return pts.length >= 3 ? pts : null;
}
const isRect = (o: P2[]) => o.length === 4 && o[0][0] === 0 && o[0][1] === 0 && o[1][1] === 0 && o[3][0] === 0;

function Plan({ b, sel, onEdge }: { b: GenericBuilding; sel?: string; onEdge?: (id: string) => void }) {
  // un niveau à la fois pour les côtés (deux niveaux de même contour se superposent)
  const [level, setLevel] = useState(0);
  const lv0 = Math.min(level, b.levels.length - 1);
  const pts = b.levels.flatMap((l) => l.outline);
  if (!pts.length) return null;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs) - 1500, Math.max(...xs) + 1500, Math.min(...ys) - 1500, Math.max(...ys) + 1500];
  const colors = ['#1d4ed8', '#b45309', '#15803d', '#7c3aed'];
  return (
    <div>
      {b.levels.length > 1 && (
        <div className="row" style={{ gap: 4, marginBottom: 4 }} data-testid="generic-plan-levels">
          {b.levels.map((l, i) => (
            <button key={l.id} className={`btn small ${i === lv0 ? '' : 'ghost'}`} onClick={() => setLevel(i)} data-testid={`generic-plan-level-${i}`}>
              {l.name}
            </button>
          ))}
        </div>
      )}
    <svg viewBox={`${x0} ${-y1} ${x1 - x0} ${y1 - y0}`} style={{ width: '100%', maxHeight: 320, background: '#f8fafc', borderRadius: 8 }} data-testid="generic-plan">
      {b.levels.map((lv, i) => (
        <polygon key={lv.id} points={lv.outline.map((p) => `${p[0]},${-p[1]}`).join(' ')} fill={colors[i % 4]} fillOpacity={0.07} stroke={colors[i % 4]} strokeWidth={i ? 30 : 50} strokeDasharray={i ? '200 120' : undefined} />
      ))}
      {[lv0].map((li) =>
        edgesOf(b, li).map((e) => {
          const mx = (e.a[0] + e.b[0]) / 2;
          const my = (e.a[1] + e.b[1]) / 2;
          const n = b.openings.filter((o) => o.edge === e.id).reduce((a, o) => a + o.count, 0);
          return (
            <g key={e.id} style={{ cursor: onEdge ? 'pointer' : undefined }} onClick={() => onEdge?.(e.id)} data-edge={e.id}>
              <line x1={e.a[0]} y1={-e.a[1]} x2={e.b[0]} y2={-e.b[1]} stroke={sel === e.id ? '#dc2626' : 'transparent'} strokeWidth={160} />
              {(() => {
                // lot 2 : couleur de la face — saisie (baies saisies ou « aucune » confirmé), à qualifier, mitoyen
                const adj = b.walls.adjacent?.[e.id];
                const toQualify = (!n && !(b.walls.noOpenings ?? []).includes(e.id)) || (adj?.kind === 'local-non-chauffe' && adj.b === undefined);
                const color = adj?.kind === 'batiment-chauffe' ? '#64748b' : toQualify ? FACE_SOURCE_COLOR['a-qualifier'] : FACE_SOURCE_COLOR.saisie;
                return <line x1={e.a[0]} y1={-e.a[1]} x2={e.b[0]} y2={-e.b[1]} stroke={color} strokeWidth={70} strokeOpacity={0.8} data-face-state={adj?.kind === 'batiment-chauffe' ? 'mitoyen' : toQualify ? 'a-qualifier' : 'saisie'} />;
              })()}
              <text x={mx + e.normal[0] * 700} y={-(my + e.normal[1] * 700)} fontSize={360} textAnchor="middle" fill="#475569">
                {e.id}
                {n ? ` · ${n} baie${n > 1 ? 's' : ''}` : ''}
              </text>
            </g>
          );
        }),
      )}
    </svg>
    </div>
  );
}

/** Ce qu'il y a derrière un côté (un seul choix par côté) et « aucune baie » confirmé (lot 2). */
function EdgeLimits({ b, edge, setB }: { b: GenericBuilding; edge: string; setB: (f: (b: GenericBuilding) => GenericBuilding) => void }) {
  const adj = b.walls.adjacent?.[edge];
  const kind = adj?.kind ?? 'exterieur';
  const setAdj = (a: GenericAdjacent | undefined) =>
    setB((bb) => {
      const next = { ...(bb.walls.adjacent ?? {}) };
      if (!a || a.kind === 'exterieur') delete next[edge];
      else next[edge] = a;
      return { ...bb, walls: { ...bb.walls, adjacent: next } };
    });
  const hasOpenings = b.openings.some((o) => o.edge === edge);
  const zero = (b.walls.noOpenings ?? []).includes(edge);
  return (
    <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 6 }} data-testid="generic-edge-limits">
      <label>
        derrière ce côté{' '}
        <select
          value={kind}
          onChange={(e) => {
            const k = e.target.value as GenericAdjacent['kind'];
            setAdj(k === 'exterieur' ? undefined : k === 'local-non-chauffe' ? { kind: k } : { kind: k });
          }}
          data-testid="generic-edge-adjacent"
        >
          <option value="exterieur">air extérieur</option>
          <option value="local-non-chauffe">local non chauffé (b à saisir)</option>
          <option value="batiment-chauffe">bâtiment chauffé</option>
        </select>
      </label>
      {adj?.kind === 'local-non-chauffe' && (
        <>
          <label>b {numIn(adj.b, (v) => setAdj({ ...adj, b: v }), 'generic-edge-b', 56, '0.05')}</label>
          <input placeholder="source de b (EN ISO 13789, saisie…)" value={adj.source ?? ''} onChange={(e) => setAdj({ ...adj, source: e.target.value || undefined })} style={{ width: 220 }} data-testid="generic-edge-b-source" />
        </>
      )}
      {adj?.kind === 'batiment-chauffe' && (
        <label>
          température du voisin (°C) {numIn(adj.theta, (v) => setAdj({ ...adj, theta: v }), 'generic-edge-theta', 56, '0.5')}{' '}
          <span className="hint">même consigne ⇒ aucune perte, hors surface de référence</span>
        </label>
      )}
      {!hasOpenings && (
        <label>
          <input
            type="checkbox"
            checked={zero}
            onChange={(e) =>
              setB((bb) => {
                const set = new Set(bb.walls.noOpenings ?? []);
                if (e.target.checked) set.add(edge);
                else set.delete(edge);
                return { ...bb, walls: { ...bb.walls, noOpenings: [...set] } };
              })
            }
            data-testid="generic-edge-no-openings"
          />{' '}
          aucune baie sur ce côté (confirmé)
        </label>
      )}
    </div>
  );
}

function BuildingTab({ s, set, lib, result }: { s: GenericStudySettings; set: Set; lib: ReturnType<typeof useThermalLibrary>['lib']; result: GenericStudyResult | null }) {
  const b = s.building;
  const setB = (f: (b: GenericBuilding) => GenericBuilding) => set((x) => ({ ...x, building: f(x.building) }));
  const setLevel = (i: number, patch: Partial<GenericBuilding['levels'][number]>) => setB((bb) => ({ ...bb, levels: bb.levels.map((l, k) => (k === i ? { ...l, ...patch } : l)) }));
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [climateMsg, setClimateMsg] = useState('');
  const searchClimate = async () => {
    setClimateMsg('Recherche du climat…');
    try {
      const a = await vem.thermalClimate({ place: s.climate.place });
      set((x) => ({ ...x, climate: applyClimateSearch(x.climate, a, new Date().toISOString()) }));
      setClimateMsg(`✓ ${a.found ?? s.climate.place}`);
    } catch (e) {
      setClimateMsg(`Climat non trouvé : ${(e as Error).message}`);
    }
  };
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div className="card">
        <div className="card-head">
          <h2>Niveaux et contours</h2>
        </div>
        <div className="card-body" style={{ display: 'grid', gap: 8 }}>
          <div className="hint">Dimensions extérieures (faces extérieures des murs), en mètres. Rectangle : longueur × largeur ; autre forme : un point « x ; y » par ligne, dans l’ordre du tour.</div>
          {b.levels.map((lv, i) => {
            const rect = isRect(lv.outline);
            return (
              <div key={lv.id} style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: 8 }} data-testid={`level-${i}`}>
                <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
                  <input value={lv.name} onChange={(e) => setLevel(i, { name: e.target.value })} style={{ width: 150 }} data-testid={`level-${i}-name`} />
                  <label>
                    hauteur (m) {numIn(lv.height / 1000, (v) => v && setLevel(i, { height: v * 1000 }), `level-${i}-height`, 56, '0.05')}
                  </label>
                  <select value={lv.use ?? 'bureau'} onChange={(e) => setLevel(i, { use: e.target.value as UseKey })} data-testid={`level-${i}-use`}>
                    {ZONE_USES.map((u) => (
                      <option key={u.key} value={u.key}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                  {rect && (
                    <>
                      <label>
                        longueur {numIn(lv.outline[1][0] / 1000, (v) => v && setLevel(i, { outline: rectOutline(v * 1000, lv.outline[2][1]) }), `level-${i}-L`, 56, '0.05')}
                      </label>
                      <label>
                        largeur {numIn(lv.outline[2][1] / 1000, (v) => v && setLevel(i, { outline: rectOutline(lv.outline[1][0], v * 1000) }), `level-${i}-W`, 56, '0.05')}
                      </label>
                    </>
                  )}
                  {(b.levels.length > 1 || (b.halls?.length ?? 0) > 0) && (
                    <button className="btn small ghost" onClick={() => setB((bb) => ({ ...bb, levels: bb.levels.filter((_, k) => k !== i) }))} data-testid={`level-${i}-del`}>
                      ✕
                    </button>
                  )}
                </div>
                <details open={!rect}>
                  <summary className="hint">Contour point par point</summary>
                  <textarea
                    rows={Math.min(10, lv.outline.length + 1)}
                    style={{ width: 220, fontFamily: 'monospace' }}
                    value={texts[lv.id] ?? outlineText(lv.outline)}
                    onChange={(e) => setTexts((t) => ({ ...t, [lv.id]: e.target.value }))}
                    onBlur={() => {
                      const o = parseOutline(texts[lv.id] ?? '');
                      if (o) setLevel(i, { outline: o });
                      setTexts((t) => {
                        const n = { ...t };
                        delete n[lv.id];
                        return n;
                      });
                    }}
                    data-testid={`level-${i}-outline`}
                  />
                </details>
                <ZoneRow s={s} set={set} levelId={lv.id} use={lv.use ?? 'bureau'} />
              </div>
            );
          })}
          <div className="row">
            <button
              className="btn small"
              onClick={() =>
                setB((bb) => ({
                  ...bb,
                  levels: bb.levels.length
                    ? [...bb.levels, { ...bb.levels[bb.levels.length - 1], id: `N${bb.levels.length}`, name: `Niveau ${bb.levels.length}` }]
                    : [{ ...defaultGenericSettings().building.levels[0] }],
                }))
              }
              data-testid="level-add"
            >
              {b.levels.length ? '＋ Niveau au-dessus' : '＋ Niveau'}
            </button>
          </div>
          <Plan b={b} />
          <PlanTrace
            levels={b.levels.map((l) => ({ id: l.id, name: l.name }))}
            onOutline={(i, outline, src) => setLevel(i, { outline, source: { kind: 'plan', ...src, at: new Date().toISOString() } })}
          />
          {b.levels.some((l) => l.source?.kind === 'plan') && (
            <div className="hint" data-testid="level-sources">
              {b.levels
                .filter((l) => l.source?.kind === 'plan')
                .map((l) => `${l.name} : tracé sur « ${l.source?.file} »${l.source?.page ? ` p. ${l.source.page}` : ''} (${l.source?.ref})`)
                .join(' · ')}
            </div>
          )}
        </div>
      </div>
      <HallsCard s={s} set={set} lib={lib} result={result} zoneRow={(id, use) => <ZoneRow s={s} set={set} levelId={id} use={use} />} />
      <div className="card">
        <div className="card-head">
          <h2>Climat, objectif, exigences</h2>
        </div>
        <div className="card-body" style={{ display: 'grid', gap: 8 }}>
          <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
            <label>
              Lieu <input value={s.climate.place} onChange={(e) => set((x) => ({ ...x, climate: { ...x.climate, place: e.target.value } }))} data-testid="generic-place" />
            </label>
            <button className="btn small" onClick={() => void searchClimate()} data-testid="generic-climate-search">
              🔎 Climat mensuel du lieu
            </button>
            <span className="hint">{climateMsg}</span>
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
            <label>θe de calcul (°C) {numIn(s.climate.thetaE, (v) => v !== undefined && set((x) => ({ ...x, climate: { ...x.climate, thetaE: v } })), 'generic-thetaE', 56)}</label>
            <label>mois le plus froid (°C) {numIn(s.climate.thetaEMould, (v) => set((x) => ({ ...x, climate: { ...x.climate, thetaEMould: v } })), 'generic-thetaM', 56)}</label>
            <label>HR extérieure (%) {numIn(Math.round(s.climate.rhE * 100), (v) => v !== undefined && set((x) => ({ ...x, climate: { ...x.climate, rhE: v / 100 } })), 'generic-rhE', 56)}</label>
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
            <label>Objectif U moyen ≤ {numIn(s.target.value, (v) => v && set((x) => ({ ...x, target: { ...x.target, value: v } })), 'generic-target', 60, '0.01')} W/m²K</label>
            <label>
              source <input value={s.target.source ?? ''} onChange={(e) => set((x) => ({ ...x, target: { ...x.target, source: e.target.value } }))} style={{ width: 260 }} />
            </label>
          </div>
          <RequirementFields req={s.requirement} onChange={(requirement) => set((x) => ({ ...x, requirement }))} testid="generic-requirement" />
        </div>
      </div>
    </div>
  );
}

function ZoneRow({ s, set, levelId, use }: { s: GenericStudySettings; set: Set; levelId: string; use: UseKey }) {
  const z = s.zones[levelId] ?? { use, heated: true };
  const c = zoneConditions(z, s.climate);
  const setZ = (patch: Partial<typeof z>) => set((x) => ({ ...x, zones: { ...x.zones, [levelId]: { ...(x.zones[levelId] ?? { use, heated: true }), ...patch } } }));
  const mo = z.moisture ?? {};
  const setM = (k: 'persons' | 'perPerson' | 'gasKW', v: number | undefined) => {
    const m = { ...mo, [k]: v };
    setZ({ moisture: Object.values(m).every((x) => x === undefined) ? undefined : m, rh: undefined });
  };
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
      <span className="hint">Local :</span>
      <label>θi {numIn(c.theta, (v) => setZ({ theta: v }), `zone-${levelId}-theta`, 50)} °C</label>
      <label>
        HR {numIn(Math.round(c.rh * 100), (v) => setZ({ rh: v === undefined ? undefined : v / 100 }), `zone-${levelId}-rh`, 50)} %{c.moisture ? ' 💧 calculée' : ''}
      </label>
      <label>personnes {numIn(mo.persons, (v) => setM('persons', v), `zone-${levelId}-persons`, 50)}</label>
      <label>air neuf (m³/h/pers.) {numIn(mo.perPerson, (v) => setM('perPerson', v), `zone-${levelId}-air`, 50)}</label>
      <label>chauffage gaz (kW) {numIn(mo.gasKW, (v) => setM('gasKW', v), `zone-${levelId}-gas`, 50)}</label>
      <MoistureExtras mo={z.moisture} onChange={(m) => setZ({ moisture: m, rh: undefined })} testid={`zone-${levelId}`} />
    </div>
  );
}

const FLOOR_KINDS: Array<[GenericFloorKind, string]> = [
  ['ground', 'sur terre-plein'],
  ['crawl', 'sur vide sanitaire ventilé'],
  ['outside', 'sur air extérieur (pilotis)'],
  ['unheated', 'sur local non chauffé'],
];

function PartsTab({ s, set, lib: lib0, result, canEdit, save }: { s: GenericStudySettings; set: Set; lib: ReturnType<typeof useThermalLibrary>['lib']; result: GenericStudyResult | null; canEdit: boolean; save: (c: Construction) => Promise<void> }) {
  const b = s.building;
  const setB = (f: (b: GenericBuilding) => GenericBuilding) => set((x) => ({ ...x, building: f(x.building) }));
  // lot 4 : compositions de l'étude (composeur commun) ajoutées à la bibliothèque
  const lib = useMemo(() => (s.customConstructions?.length ? { ...lib0, constructions: new Map([...lib0.constructions, ...s.customConstructions.map((c) => [c.key, c] as const)]) } : lib0), [lib0, s.customConstructions]);
  const [compose, setCompose] = useState<null | 'wall' | 'roof' | 'floor'>(null);
  const useComposed = (c: Construction) => {
    set((x) => {
      const custom = [...(x.customConstructions ?? []).filter((k) => k.key !== c.key), c];
      const bb = x.building;
      const building =
        c.element === 'roof' ? { ...bb, roof: { ...bb.roof, construction: c.key } } : c.element === 'floor' ? { ...bb, floor: { ...bb.floor, construction: c.key } } : { ...bb, walls: { ...bb.walls, construction: c.key } };
      return { ...x, customConstructions: custom, building };
    });
    setCompose(null);
  };
  const composeBtn = (el: 'wall' | 'roof' | 'floor') => (
    <button className="btn small ghost" onClick={() => setCompose(el)} data-testid={`generic-compose-${el}`}>
      🧱 Composer
    </button>
  );
  const consOf = (el: 'wall' | 'roof' | 'floor') => [...lib.constructions.values()].filter((c) => c.element === el).sort((a, c) => a.name.localeCompare(c.name));
  const sel = (el: 'wall' | 'roof' | 'floor', value: string | undefined, on: (k: string) => void, testid: string, empty?: string) => (
    <select value={value ?? ''} onChange={(e) => on(e.target.value)} style={{ maxWidth: 420 }} data-testid={testid}>
      {empty !== undefined && <option value="">{empty}</option>}
      {consOf(el).map((c) => (
        <option key={c.key} value={c.key}>
          {c.name}
          {result?.U[c.key] !== undefined ? ` — U ${n2(result.U[c.key], 3)}` : ''}
        </option>
      ))}
    </select>
  );
  const edges = b.levels.flatMap((_, i) => edgesOf(b, i));
  const [edgeSel, setEdgeSel] = useState<string | undefined>();
  const setOpening = (id: string, patch: Partial<GenericOpening>) => setB((bb) => ({ ...bb, openings: bb.openings.map((o) => (o.id === id ? { ...o, ...patch } : o)) }));
  const oRes = new Map((result?.openings ?? []).map((o) => [o.id, o]));
  // lot 2 : baies refusées (hors du mur, chevauchement, surface dépassée) — contrôlées sans attendre le calcul
  const refusedBy = useMemo(() => new Map(genericEnvelope(b).refused.map((x) => [x.id, x.text])), [b]);
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div className="card">
        <div className="card-head">
          <h2>Parois types</h2>
        </div>
        <div className="card-body" style={{ display: 'grid', gap: 8 }}>
          <div className="hint">Parois de la bibliothèque (systèmes types : ossature bois, métal léger, béton + ETICS, maçonnerie, CLT, acier + remplissage bois…). Pour une autre composition : Réglages › 🌡 Bibliothèque thermique.</div>
          <label>Murs {sel('wall', b.walls.construction, (k) => setB((bb) => ({ ...bb, walls: { ...bb.walls, construction: k } })), 'generic-wall')}</label> {composeBtn('wall')}
          <label>Toiture {sel('roof', b.roof.construction, (k) => setB((bb) => ({ ...bb, roof: { ...bb.roof, construction: k } })), 'generic-roof')}</label> {composeBtn('roof')}
          {compose && (
            <WallComposerDialog
              lib={lib}
              element={compose}
              canEdit={canEdit}
              onClose={() => setCompose(null)}
              onUse={useComposed}
              onMemorize={async (c) => {
                await save(c);
                useComposed(c);
              }}
              useLabel={compose === 'roof' ? 'Utiliser pour la toiture de l’étude' : compose === 'floor' ? 'Utiliser pour le plancher bas de l’étude' : 'Utiliser pour les murs de l’étude'}
            />
          )}
          <label>
            pente de la toiture (°) {numIn(b.roof.pitch, (v) => setB((bb) => ({ ...bb, roof: { ...bb.roof, pitch: v } })), 'generic-pitch', 50)}
          </label>
          <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
            <label>
              Plancher bas{' '}
              <select
                value={b.floor.kind}
                // lot 4 : changer de cas (air extérieur, terre-plein, vide sanitaire, local non chauffé) change la méthode et redemande ses données
                onChange={(e) => setB((bb) => ({ ...bb, floor: { kind: e.target.value as GenericFloorKind, construction: bb.floor.construction } }))}
                data-testid="generic-floor-kind"
              >
                {FLOOR_KINDS.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            {sel('floor', b.floor.construction, (k) => setB((bb) => ({ ...bb, floor: { ...bb.floor, construction: k } })), 'generic-floor')} {composeBtn('floor')}
            <span className="hint" data-testid="generic-floor-method">
              méthode : {b.floor.kind === 'ground' || b.floor.kind === 'crawl' ? 'EN ISO 13370 (sol)' : b.floor.kind === 'unheated' ? 'EN ISO 6946 × facteur b (EN ISO 13789)' : 'EN ISO 6946 (air extérieur)'}
            </span>
            {b.floor.kind === 'crawl' && (
              <>
                <label>hauteur du plancher au-dessus du sol (mm) {numIn(b.floor.h, (v) => setB((bb) => ({ ...bb, floor: { ...bb.floor, h: v } })), 'generic-floor-h')}</label>
                <label>ouvertures (m²/m) {numIn(b.floor.eps, (v) => setB((bb) => ({ ...bb, floor: { ...bb.floor, eps: v } })), 'generic-floor-eps', 60, '0.001')}</label>
                <label>U du soubassement {numIn(b.floor.skirtUw, (v) => setB((bb) => ({ ...bb, floor: { ...bb.floor, skirtUw: v } })), 'generic-floor-skirt', 56, '0.01')}</label>
              </>
            )}
            {(b.floor.kind === 'ground' || b.floor.kind === 'crawl') && (
              <>
                <label>λ du sol (W/mK) {numIn(b.floor.lambdaGround, (v) => setB((bb) => ({ ...bb, floor: { ...bb.floor, lambdaGround: v } })), 'generic-floor-lambda', 50, '0.1')}</label>
                <input placeholder="source (étude de sol, nature du terrain…)" value={b.floor.lambdaGroundSource ?? ''} onChange={(e) => setB((bb) => ({ ...bb, floor: { ...bb.floor, lambdaGroundSource: e.target.value || undefined } }))} style={{ width: 240 }} data-testid="generic-floor-lambda-source" />
              </>
            )}
            {b.floor.kind === 'unheated' && (
              <>
                <label>b {numIn(b.floor.b, (v) => setB((bb) => ({ ...bb, floor: { ...bb.floor, b: v } })), 'generic-floor-b', 50, '0.05')}</label>
                <input placeholder="source de b" value={b.floor.bSource ?? ''} onChange={(e) => setB((bb) => ({ ...bb, floor: { ...bb.floor, bSource: e.target.value || undefined } }))} style={{ width: 200 }} data-testid="generic-floor-b-source" />
              </>
            )}
          </div>
          {b.levels.length > 1 && (
            <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
              <label>
                Plancher intermédiaire {sel('floor', b.intermediate?.construction, (k) => setB((bb) => ({ ...bb, intermediate: { ...bb.intermediate, construction: k || undefined } })), 'generic-intermediate', '— comme le plancher bas —')}
              </label>
              <select value={b.intermediate?.slab ?? 'inside'} onChange={(e) => setB((bb) => ({ ...bb, intermediate: { ...bb.intermediate, slab: e.target.value as 'through' | 'inside' } }))} data-testid="generic-slab">
                <option value="inside">s’arrête derrière l’isolant du mur</option>
                <option value="through">traverse jusqu’à la face extérieure de la structure</option>
              </select>
            </div>
          )}
          <div>
            <b>Mur d’un autre type sur un côté</b> <span className="hint">(clic sur un côté du plan)</span>
            <Plan b={b} sel={edgeSel} onEdge={setEdgeSel} />
            {edgeSel && (
              <div className="row" style={{ gap: 8 }} data-testid="generic-edge">
                <span>{edgeSel} :</span>
                {sel('wall', b.walls.byEdge?.[edgeSel], (k) => setB((bb) => ({ ...bb, walls: { ...bb.walls, byEdge: { ...(bb.walls.byEdge ?? {}), [edgeSel]: k || undefined } as Record<string, string> } })), 'generic-edge-wall', '— comme les autres murs —')}
                <button
                  className="btn small"
                  onClick={() => setB((bb) => ({ ...bb, openings: [...bb.openings, { id: `B${bb.openings.length + 1}`, edge: edgeSel, kind: 'window', w: 1200, h: 1400, count: 1, frame: 100, position: 'middle' }] }))}
                  data-testid="generic-add-opening"
                >
                  ＋ Baie sur ce côté
                </button>
              </div>
            )}
            {edgeSel && <EdgeLimits b={b} edge={edgeSel} setB={setB} />}
          </div>
        </div>
      </div>
      <div className="card">
        <div className="card-head">
          <h2>Baies (EN ISO 10077-1)</h2>
        </div>
        <div className="card-body">
          {!b.openings.length && <div className="hint">Aucune baie : clic sur un côté du plan, « ＋ Baie sur ce côté ».</div>}
          {b.openings.length > 0 && (
            <table className="list" data-testid="generic-openings">
              <thead>
                <tr>
                  <th>Baie</th>
                  <th>Côté</th>
                  <th>Type</th>
                  <th>l × h (mm)</th>
                  <th>Nombre</th>
                  <th title="position le long du côté depuis son début, et allège — facultatif">x / allège (mm)</th>
                  <th>Uw saisi</th>
                  <th>ou Ug / Uf / ψg / cadre (mm)</th>
                  <th>Pose</th>
                  <th>U</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {b.openings.map((o) => (
                  <tr key={o.id} data-testid={`opening-${o.id}`}>
                    <td>{o.id}</td>
                    <td>
                      <select value={o.edge} onChange={(e) => setOpening(o.id, { edge: e.target.value })}>
                        {edges.map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.id}
                          </option>
                        ))}
                        {(b.halls ?? []).flatMap((h) =>
                          ['long-A', 'long-B', 'pignon-A', 'pignon-B'].map((f) => (
                            <option key={`${h.id}:${f}`} value={`${h.id}:${f}`}>
                              {h.name || h.id} — {f}
                            </option>
                          )),
                        )}
                      </select>
                    </td>
                    <td>
                      <select value={o.kind} onChange={(e) => setOpening(o.id, { kind: e.target.value as 'window' | 'door' })}>
                        <option value="window">fenêtre</option>
                        <option value="door">porte</option>
                      </select>
                    </td>
                    <td>
                      {numIn(o.w, (v) => v && setOpening(o.id, { w: v }), `opening-${o.id}-w`, 60)} × {numIn(o.h, (v) => v && setOpening(o.id, { h: v }), `opening-${o.id}-h`, 60)}
                    </td>
                    <td>{numIn(o.count, (v) => v && setOpening(o.id, { count: Math.max(1, Math.round(v)) }), `opening-${o.id}-n`, 44)}</td>
                    <td>
                      {numIn(o.x, (v) => setOpening(o.id, { x: v }), `opening-${o.id}-x`, 60)} / {numIn(o.y, (v) => setOpening(o.id, { y: v }), `opening-${o.id}-y`, 50)}
                      {refusedBy.get(o.id) && (
                        <div style={{ color: '#dc2626' }} data-testid={`opening-${o.id}-refused`}>
                          refusée : {refusedBy.get(o.id)}
                        </div>
                      )}
                    </td>
                    <td>{numIn(o.Uw, (v) => setOpening(o.id, { Uw: v }), `opening-${o.id}-uw`, 54, '0.01')}</td>
                    <td>
                      {numIn(o.Ug, (v) => setOpening(o.id, { Ug: v }), `opening-${o.id}-ug`, 50, '0.01')} {numIn(o.Uf, (v) => setOpening(o.id, { Uf: v }), `opening-${o.id}-uf`, 50, '0.01')}{' '}
                      {numIn(o.psiG, (v) => setOpening(o.id, { psiG: v }), `opening-${o.id}-psig`, 50, '0.01')} {numIn(o.frame, (v) => setOpening(o.id, { frame: v }), `opening-${o.id}-frame`, 50)}
                    </td>
                    <td>
                      <select value={o.position ?? 'middle'} onChange={(e) => setOpening(o.id, { position: e.target.value as GenericOpening['position'] })}>
                        <option value="outer">côté extérieur</option>
                        <option value="middle">au milieu</option>
                        <option value="inner">côté intérieur</option>
                      </select>
                    </td>
                    <td>
                      {n2(oRes.get(o.id)?.U, 2)} <span className="hint">{oRes.get(o.id)?.from}</span>
                    </td>
                    <td>
                      <button className="btn small ghost" onClick={() => setB((bb) => ({ ...bb, openings: bb.openings.filter((x) => x.id !== o.id) }))}>
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="hint">Valeurs du fabricant (Ug, Uf, ψg de l’intercalaire, largeur vue du cadre), ou Uw de la fiche. Rien n’est inventé : une baie sans valeur rend l’étude incomplète.</div>
        </div>
      </div>
      <div className="card">
        <div className="card-head">
          <h2>Poteaux dans les murs (structure acier ou bois)</h2>
        </div>
        <div className="card-body">
          {(b.columns ?? []).map((c, i) => (
            <div key={i} className="row" style={{ gap: 8, flexWrap: 'wrap' }} data-testid={`column-${i}`}>
              <select value={c.edge} onChange={(e) => setB((bb) => ({ ...bb, columns: (bb.columns ?? []).map((x, k) => (k === i ? { ...x, edge: e.target.value } : x)) }))}>
                <option value="corners">à chaque angle</option>
                {edges.map((e) => (
                  <option key={e.id} value={e.id}>
                    côté {e.id}
                  </option>
                ))}
              </select>
              <label>nombre {numIn(c.count, (v) => v && setB((bb) => ({ ...bb, columns: (bb.columns ?? []).map((x, k) => (k === i ? { ...x, count: v } : x)) })), `column-${i}-n`, 44)}</label>
              <select value={c.material} onChange={(e) => setB((bb) => ({ ...bb, columns: (bb.columns ?? []).map((x, k) => (k === i ? { ...x, material: e.target.value } : x)) }))}>
                <option value="ACIER">acier</option>
                <option value="BOIS-RESINEUX-500">bois</option>
                <option value="BETON-ARME-1">béton armé</option>
              </select>
              <select value={c.shape ?? 'solid'} onChange={(e) => setB((bb) => ({ ...bb, columns: (bb.columns ?? []).map((x, k) => (k === i ? { ...x, shape: e.target.value as 'solid' | 'tube' | 'H' } : x)) }))}>
                <option value="solid">plein</option>
                <option value="tube">tube</option>
                <option value="H">H / I</option>
              </select>
              <label>
                section (mm) {numIn(c.b, (v) => v && setB((bb) => ({ ...bb, columns: (bb.columns ?? []).map((x, k) => (k === i ? { ...x, b: v } : x)) })), `column-${i}-b`, 50)} ×{' '}
                {numIn(c.h, (v) => v && setB((bb) => ({ ...bb, columns: (bb.columns ?? []).map((x, k) => (k === i ? { ...x, h: v } : x)) })), `column-${i}-h`, 50)}
              </label>
              <button className="btn small ghost" onClick={() => setB((bb) => ({ ...bb, columns: (bb.columns ?? []).filter((_, k) => k !== i) }))}>
                ✕
              </button>
            </div>
          ))}
          <button className="btn small" onClick={() => setB((bb) => ({ ...bb, columns: [...(bb.columns ?? []), { edge: 'corners', count: 1, material: 'ACIER', b: 160, h: 160, shape: 'H' }] }))} data-testid="column-add">
            ＋ Poteaux
          </button>
          <div className="hint">Chaque poteau qui traverse les couches du mur est un pont thermique calculé en 2D (coupe en plan).</div>
        </div>
      </div>
      <PsiOverrides s={s} set={set} />
    </div>
  );
}

function PsiOverrides({ s, set }: { s: GenericStudySettings; set: Set }) {
  const kinds = Object.keys(GENERIC_JUNCTION_LABEL) as GenericJunctionKind[];
  const ov = s.psiOverrides ?? {};
  return (
    <details className="card" data-testid="psi-overrides">
      <summary className="card-head">ψ de catalogue (remplace le calcul 2D d’un type de jonction)</summary>
      <div className="card-body">
        {kinds.map((k) => (
          <div key={k} className="row" style={{ gap: 8 }}>
            <span style={{ width: 240 }}>{GENERIC_JUNCTION_LABEL[k]}</span>
            {numIn(ov[k]?.psi, (v) => set((x) => ({ ...x, psiOverrides: { ...(x.psiOverrides ?? {}), [k]: v === undefined ? undefined : { psi: v, source: x.psiOverrides?.[k]?.source ?? '' } } })), `psi-${k}`, 60, '0.001')}
            <input placeholder="source (catalogue, page)" value={ov[k]?.source ?? ''} onChange={(e) => set((x) => ({ ...x, psiOverrides: { ...(x.psiOverrides ?? {}), [k]: { psi: x.psiOverrides?.[k]?.psi ?? 0, source: e.target.value } } }))} style={{ width: 260 }} />
          </div>
        ))}
      </div>
    </details>
  );
}

/** AE approchée (m²) : aire des contours des niveaux + sols des halls (contour extérieur, à vérifier selon le régime). */
function genericAE(s: GenericStudySettings): number {
  const shoelace = (o: Array<[number, number]>) => Math.abs(o.reduce((a, p, i) => a + p[0] * o[(i + 1) % o.length][1] - o[(i + 1) % o.length][0] * p[1], 0)) / 2;
  const levels = s.building.levels.reduce((a, l) => a + shoelace(l.outline as Array<[number, number]>), 0) / 1e6;
  const halls = (s.building.halls ?? []).reduce((a, h) => a + (h.length * h.span) / 1e6, 0);
  return levels + halls;
}

function ResultsTab({ s, r, lib }: { s: GenericStudySettings; r: GenericStudyResult; lib: ReturnType<typeof useThermalLibrary>['lib'] }) {
  const [detail, setDetail] = useState<{ key: string; spec: DetailSpec; title: string } | null>(null);
  const cname = (k?: string) => (k ? (lib.constructions.get(k)?.name ?? k) : '—');
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <StatusPanel r={{ ...genericStatusInput(r), engine: r.engine, jurisdiction: s.jurisdiction, project: s.project }} identity={{ project: s.project, revision: s.revision, origin: s.origin }} migrations={s.migrations} testid="generic-status" />
      <FaceRegisterTable faces={r.faces} testid="generic-faces" />
      <ContributionsTable cs={genericContributions(r)} testid="generic-terms" />
      <div className="card">
        <div className="card-head">
          <h2>Bilan</h2>
        </div>
        <div className="card-body">
          <div className="row" style={{ gap: 16, flexWrap: 'wrap' }} data-testid="generic-figures">
            <b>U moyen {n2(r.Umean, 3)} W/m²K</b>
            <span>objectif ≤ {n2(s.target.value, 2)}</span>
            <span>H_T {n2(r.H, 1)} W/K</span>
            <span>A {n2(r.area, 1)} m²</span>
            <span>ponts thermiques {r.H ? n2(((r.Hbridges ?? 0) / r.H) * 100, 0) : '—'} %</span>
            <span>{VERDICT_LABEL[r.verdict]}</span>
          </div>
          {r.missing.length > 0 && (
            <div className="error-box" style={{ marginTop: 6 }} data-testid="generic-missing">
              <b>Il manque :</b>
              <ul style={{ margin: '4px 0 0 18px' }}>
                {r.missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}
          {r.toVerify.length > 0 && (
            <details style={{ marginTop: 6 }}>
              <summary>{r.toVerify.length} valeur(s) à vérifier</summary>
              <ul>
                {r.toVerify.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </details>
          )}
          <table className="list" style={{ marginTop: 8 }} data-testid="generic-surfaces">
            <thead>
              <tr>
                <th>Élément</th>
                <th>Paroi</th>
                <th style={{ textAlign: 'right' }}>A (m²)</th>
                <th style={{ textAlign: 'right' }}>U</th>
                <th style={{ textAlign: 'right' }}>H (W/K)</th>
              </tr>
            </thead>
            <tbody>
              {r.surfaces.map((x) => (
                <tr key={x.key}>
                  <td>{x.element}</td>
                  <td>{x.construction ? cname(x.construction) : x.label}</td>
                  <td style={{ textAlign: 'right' }}>{n2(x.area, 1)}</td>
                  <td style={{ textAlign: 'right' }}>{n2(x.U, 3)}</td>
                  <td style={{ textAlign: 'right' }}>{n2(x.H, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card">
        <div className="card-head">
          <h2>Ponts thermiques (calcul 2D, T16)</h2>
        </div>
        <div className="card-body">
          <table className="list" data-testid="generic-junctions">
            <thead>
              <tr>
                <th>Jonction</th>
                <th style={{ textAlign: 'right' }}>L (m)</th>
                <th style={{ textAlign: 'right' }}>ψ (W/mK)</th>
                <th style={{ textAlign: 'right' }}>H (W/K)</th>
                <th style={{ textAlign: 'right' }}>fRsi / min</th>
                <th>Isolant</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {r.junctions.map((j) => (
                <tr key={j.key} data-testid={`junction-${j.kind}`}>
                  <td>
                    {j.label}
                    {j.detail.opening ? ` (${j.detail.opening})` : ''}
                    <div className="hint">
                      {cname(j.wall)}
                      {j.other && j.other !== j.wall ? ` / ${cname(j.other)}` : ''}
                    </div>
                    {j.missing.length > 0 && <div style={{ color: '#b91c1c' }}>{j.missing.join(' ; ')}</div>}
                  </td>
                  <td style={{ textAlign: 'right' }}>{n2(j.length, 1)}</td>
                  <td style={{ textAlign: 'right' }}>
                    {n2(j.psi, 3)}
                    {j.override ? ' (catalogue)' : ''}
                  </td>
                  <td style={{ textAlign: 'right' }}>{n2(j.H, 2)}</td>
                  <td style={{ textAlign: 'right', color: j.mould && !j.mould.ok ? '#b91c1c' : undefined }}>
                    {(() => {
                      const c = compareFRsi(j.fRsi, j.mould?.fMin);
                      return c ? <span title={fRsiSentence(c)}>{fmtFRsi(j.fRsi)} / {fmtFRsi(j.mould?.fMin)}{c.ok ? '' : ` (${fmtFRsiGap(c.diff)})`}</span> : fmtFRsi(j.fRsi);
                    })()}
                  </td>
                  <td>{j.continuity ? (j.continuity.insulation === 'continuous' ? '✔ continu' : '⚠ interrompu') : '—'}</td>
                  <td>
                    <button
                      className="btn small"
                      onClick={() => {
                        const d = genericJunctionDetail(s, lib, r, j.key);
                        if (d) setDetail({ key: j.key, spec: d.spec, title: j.label });
                      }}
                      data-testid={`junction-${j.kind}-detail`}
                    >
                      📐 Détail
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {r.raccords.length > 0 && (
            <>
              <b>Raccords à faire</b>
              <table className="list" data-testid="generic-raccords">
                <tbody>
                  {r.raccords.map((x, i) => (
                    <tr key={i}>
                      <td>{x.kind === 'airtight' ? 'étanchéité à l’air' : x.kind === 'wind' ? 'pare-vent / pare-pluie' : 'isolant interrompu'}</td>
                      <td>{x.where}</td>
                      <td style={{ textAlign: 'right' }}>{n2(x.m, 1)} m</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      </div>
      {r.requirements && (
        <div className="card" data-testid="generic-requirements">
          <div className="card-head">
            <h2>Exigences — {r.requirements.set.name || 'sans nom'}</h2>
          </div>
          <div className="card-body">
            <table className="list">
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
          </div>
        </div>
      )}
      <div className="card">
        <div className="card-head">
          <h2>Humidité et couches à mettre en œuvre (T14)</h2>
        </div>
        <div className="card-body" style={{ display: 'grid', gap: 8 }}>
          {r.fields.map((f) => (
            <div key={f.construction} style={{ color: f.ok === false ? '#b91c1c' : undefined }}>
              {f.ok === false ? '⚠' : '✔'} {f.name} : fRsi au droit de l’ossature {(() => { const c = compareFRsi(f.fRsi, f.fMin); return c ? fRsiSentence(c) : fmtFRsi(f.fRsi); })()}
            </div>
          ))}
          {r.vapour.map((v) => (
            <div key={v.name} className="hint">
              Glaser — {v.name} : {v.result.missing.length ? `données manquantes (${v.result.missing.join(', ')})` : v.result.sealed ? 'étanche des deux côtés' : v.result.planes.length ? `condensation ${n2(v.result.perDay, 1)} g/m² par jour (${v.result.planes[0].name})` : 'pas de condensation'}
            </div>
          ))}
          {r.sheets.map((sh, i) => (
            <SheetBlock key={i} sheet={sh} />
          ))}
        </div>
      </div>
      {detail && (
        <div className="modal-backdrop" style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.45)', zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div className="card" style={{ width: 'min(1200px, 96vw)', maxHeight: '92vh', overflow: 'auto' }}>
            <div className="card-head">
              <h2>📐 {detail.title}</h2>
              <div className="spacer" />
              <button className="btn small" onClick={() => setDetail(null)} data-testid="generic-detail-close">
                ✕ Fermer
              </button>
            </div>
            <DetailEditor key={detail.key} lib={lib} draft={detail.spec} setDraft={(f) => setDetail((d) => (d ? { ...d, spec: f(d.spec) } : d))} />
          </div>
        </div>
      )}
    </div>
  );
}

const PDF_TITLE: Record<Lang, string> = { fr: 'Étude thermique', en: 'Thermal study', de: 'Wärmeschutzstudie' };

function ReportTab({ s, r, lib, studyId, studyName }: { s: GenericStudySettings; r: GenericStudyResult; lib: ReturnType<typeof useThermalLibrary>['lib']; studyId: string | null; studyName: string }) {
  const [lang, setLang] = useState<Lang>('fr');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [pages, setPages] = useState<string[] | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [me, setMe] = useState<VemUser | null>(null);
  useEffect(() => {
    if (PROJECT_ID) vem.project(PROJECT_ID).then(setProject).catch(() => {});
    vem.me().then(setMe).catch(() => {});
  }, []);
  const tb = useMemo(() => titleBlockFromProject(project, me), [project, me]);
  const build = async () => {
    setBusy('Calcul des coupes…');
    setMsg('');
    try {
      const { details, result } = await genericAsync(s, lib, { details: true });
      const { buildGenericReport } = await freshImport(() => import('../../thermal/report/genericReport'));
      setBusy('');
      return buildGenericReport({ lang, project: { name: tb.projectName || studyName, number: tb.projectNumber, client: tb.client, address: tb.address }, author: tb.drawnBy, date: new Date(), version: 'T15', studyName, settings: s, result, lib, details: details ?? [] });
    } catch (e) {
      setBusy('');
      setMsg(`Rapport impossible : ${(e as Error).message}`);
      return null;
    }
  };
  const pdfOf = async (out: { pages: Array<{ svg: string; size: { w: number; h: number } }> }) => {
    setBusy('PDF…');
    const [{ buildPdf, fontsUsed }, { loadFonts }] = await Promise.all([freshImport(() => import('../../sheets/pdf/pdf')), freshImport(() => import('../../sheets/pdf/assets'))]);
    const fonts = await loadFonts(fontsUsed(out.pages.map((p) => p.svg)));
    const pdf = await buildPdf(
      out.pages.map((p) => ({ svg: p.svg, paper: 'A3' as const, size: p.size })),
      fonts,
      { title: `${PDF_TITLE[lang]} — ${studyName}`, subject: 'VEM · Étude thermique' },
      (n, total) => setBusy(`PDF : page ${n} / ${total}…`),
    );
    setBusy('');
    return pdf.output('blob');
  };
  const name = `${PDF_TITLE[lang]} ${(tb.projectNumber ? `${tb.projectNumber} ` : '') + studyName}`.replace(/[\\/:*?"<>|]+/g, '-');
  return (
    <div className="card" data-testid="generic-report">
      <div className="card-head">
        <h2>Rapport</h2>
      </div>
      <div className="card-body" style={{ display: 'grid', gap: 8 }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <select value={lang} onChange={(e) => setLang(e.target.value as Lang)} data-testid="generic-report-lang">
            <option value="fr">Français</option>
            <option value="en">English</option>
            <option value="de">Deutsch</option>
          </select>
          <button className="btn small" disabled={!!busy} onClick={async () => setPages((await build())?.pages.map((p) => p.svg) ?? null)} data-testid="generic-report-preview">
            👁 Aperçu
          </button>
          <button
            className="btn small"
            disabled={!!busy}
            onClick={async () => {
              const out = await build();
              if (out) downloadBlob(`${name}.pdf`, await pdfOf(out));
            }}
            data-testid="generic-report-pdf"
          >
            ⬇ PDF
          </button>
          <button
            className="btn small"
            disabled={!!busy || !studyId}
            onClick={async () => {
              const out = await build();
              if (!out || !studyId) return;
              const blob = await pdfOf(out);
              try {
                await vem.uploadThermalReport(studyId, blob, { fileName: `${name}.pdf`, lang, variant: 'compact', verdict: out.verdict, pages: out.pages.length });
                setMsg('✓ Enregistré dans les fichiers du projet');
              } catch (e) {
                setMsg(`Non enregistré : ${(e as Error).message}`);
              }
            }}
            data-testid="generic-report-save"
          >
            💾 Enregistrer dans le projet
          </button>
          <span className="hint">{busy || msg}</span>
        </div>
        {r.verdict === 'incomplete' && <div className="hint">L’étude est incomplète : le rapport le dit sur la couverture.</div>}
        {pages && (
          <div style={{ display: 'grid', gap: 8 }} data-testid="generic-report-pages">
            {pages.map((svg, i) => (
              <div key={i} className="report-page" style={{ background: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,.15)', maxWidth: 800 }} dangerouslySetInnerHTML={{ __html: svg }} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function GenericThermalPage({ onBack }: { onBack: () => void }) {
  const state = useThermalLibrary();
  const lib = state.lib;
  const [studies, setStudies] = useState<ThermalStudyRecord[]>([]);
  const [studyId, setStudyId] = useState<string | null>(null);
  const [name, setName] = useState('Étude thermique — bâtiment');
  const [s, setS] = useState<GenericStudySettings>(defaultGenericSettings);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<Tab>('building');
  const [result, setResult] = useState<GenericStudyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const firstSave = useRef(true);
  const set: Set = (f) => setS((x) => f(x));

  const open = (st: ThermalStudyRecord) => {
    firstSave.current = true;
    setStudyId(st.id);
    setName(st.name);
    // lot 1 : l'étude porte l'identifiant de son affaire (jamais rapprochée d'une autre par ville ou intitulé)
    const g = loadGeneric(st.settings);
    setS({ ...g, project: { ...(g.project ?? {}), id: PROJECT_ID } });
  };
  useEffect(() => {
    (async () => {
      try {
        const all = (await vem.thermalStudies(PROJECT_ID)).filter((x) => (x.settings as { mode?: string })?.mode === 'generic');
        setStudies(all);
        if (all[0]) open(all[0]);
      } catch (e) {
        setError(`Études non chargées : ${(e as Error).message}`);
      } finally {
        setLoaded(true);
      }
    })();
  }, []);
  const create = async () => {
    try {
      const st = await vem.createThermalStudy(PROJECT_ID, { modelVersionId: null, name: `Étude thermique — bâtiment ${studies.length + 1}`, settings: defaultGenericSettings() as unknown as Record<string, unknown> });
      setStudies((x) => [st, ...x]);
      open(st);
    } catch (e) {
      setError(`Étude non créée : ${(e as Error).message}`);
    }
  };
  // calcul (Worker), 0,6 s après la dernière modification
  useEffect(() => {
    if (!state.loaded) return;
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        setResult((await genericAsync(s, lib)).result);
        setError('');
      } catch (e) {
        if ((e as Error).message !== 'remplacé') setError(`Calcul impossible : ${(e as Error).message}`);
      } finally {
        setBusy(false);
      }
    }, 600);
    return () => clearTimeout(t);
  }, [s, lib, state.loaded]);
  // enregistrement automatique
  useEffect(() => {
    if (!studyId || !loaded) return;
    if (firstSave.current) {
      firstSave.current = false;
      return;
    }
    const t = setTimeout(async () => {
      try {
        const summary = result ? { Umean: result.Umean, H: result.H, area: result.area, verdict: result.verdict, target: s.target.value, at: new Date().toISOString() } : {};
        await vem.saveThermalStudy(studyId, { name, settings: s as unknown as Record<string, unknown>, resultsSummary: summary });
        setSaved('✓ Enregistré');
      } catch (e) {
        setSaved(`Non enregistré : ${(e as Error).message}`);
      }
    }, 2000);
    return () => clearTimeout(t);
  }, [s, name, result, studyId, loaded]);

  const TABS: Array<[Tab, string]> = [
    ['building', '1 Bâtiment'],
    ['parts', '2 Parois & baies'],
    ['results', '3 Résultats'],
    ['report', '4 Rapport'],
  ];
  return (
    <div className="page" data-testid="generic-thermal">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <button className="btn small ghost" onClick={onBack}>
          ← Modèles
        </button>
        <h2 style={{ margin: 0 }}>🌡 Étude thermique — bâtiment saisi</h2>
        <select value={studyId ?? ''} onChange={(e) => studies.find((x) => x.id === e.target.value) && open(studies.find((x) => x.id === e.target.value)!)} data-testid="generic-study-select">
          {!studyId && <option value="">— aucune étude —</option>}
          {studies.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <button className="btn small" onClick={() => void create()} data-testid="generic-study-new">
          ＋ Nouvelle étude
        </button>
        {studyId && (
          <button
            className="btn small ghost"
            title="Fichier de l’étude avec son affaire, sa révision et la version du moteur"
            onClick={() => {
              const f = studyFile(s, { project: { ...(s.project ?? {}), id: PROJECT_ID }, studyId, variant: name, ...(s.revision ? { revision: s.revision } : {}), engine: THERMAL_ENGINE_VERSION, date: new Date().toISOString() });
              const url = URL.createObjectURL(new Blob([JSON.stringify(f, null, 1)], { type: 'application/json' }));
              const a = document.createElement('a');
              a.href = url;
              a.download = `${name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'etude'}.vem-thermique.json`;
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 2000);
            }}
            data-testid="generic-study-export"
          >
            ⬇ Exporter
          </button>
        )}
        <label className="btn small ghost" title="Crée une nouvelle étude dans cette affaire ; une étude d’une autre affaire garde son origine, ses exigences ne s’appliquent pas, ses confirmations sont retirées">
          ⬆ Importer
          <input
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            data-testid="generic-study-import"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              try {
                const imp = importStudyFile<GenericStudySettings>(parseStudyFile(await file.text(), file.size), { id: PROJECT_ID });
                const st = await vem.createThermalStudy(PROJECT_ID, { modelVersionId: null, name: `${file.name.replace(/\.vem-thermique\.json$|\.json$/i, '')}${imp.sameProject ? '' : ' (importée)'}`, settings: { ...loadGeneric(imp.settings), project: imp.settings.project, ...(imp.settings.origin ? { origin: imp.settings.origin } : {}), ...(imp.settings.migrations ? { migrations: imp.settings.migrations } : {}) } as unknown as Record<string, unknown> });
                setStudies((x) => [st, ...x]);
                open(st);
                if (imp.warnings.length) setError(imp.warnings.join(' ; '));
              } catch (err) {
                setError(`Import impossible : ${(err as Error).message}`);
              }
            }}
          />
        </label>
        {studyId && <input value={name} onChange={(e) => setName(e.target.value)} style={{ width: 260 }} data-testid="generic-study-name" />}
        {result && (
          <span className={`badge ${result.verdict === 'ok' ? 'ok' : result.verdict === 'limit' ? 'orange' : 'ko'}`} data-testid="generic-headline">
            U moyen {n2(result.Umean, 3)} / {n2(s.target.value, 2)} · {VERDICT_LABEL[result.verdict]}
            {busy ? ' · calcul…' : ''}
          </span>
        )}
        <span className="hint">{saved}</span>
      </div>
      {error && <div className="error-box">{error}</div>}
      {loaded && !studyId && (
        <div className="card">
          <div className="card-body">
            Aucune étude de bâtiment saisi dans ce projet.{' '}
            <button className="btn" onClick={() => void create()}>
              ＋ Créer une étude
            </button>{' '}
            <span className="hint">(un exemple ossature bois 10 × 6 m sur terre-plein, à modifier)</span>
          </div>
        </div>
      )}
      {studyId && (
        <>
          <div className="row" style={{ gap: 4, marginBottom: 8 }}>
            {TABS.map(([k, l]) => (
              <button key={k} className={`btn small ${tab === k ? '' : 'ghost'}`} onClick={() => setTab(k)} data-testid={`generic-tab-${k}`}>
                {l}
              </button>
            ))}
          </div>
          {tab === 'building' && <BuildingTab s={s} set={set} lib={lib} result={result} />}
          {tab === 'parts' && <PartsTab s={s} set={set} lib={lib} result={result} canEdit={state.canEdit} save={(c) => state.save('construction', c)} />}
          {tab === 'results' && (result ? <ResultsTab s={s} r={result} lib={lib} /> : <div className="hint">Calcul en cours…</div>)}
          {tab === 'results' && result && (
            <JurisdictionCard
              j={s.jurisdiction}
              onChange={(f) => set((x) => ({ ...x, jurisdiction: f(x.jurisdiction ?? {}) }))}
              project={s.project}
              who={`${state.me?.firstName ?? ''} ${state.me?.lastName ?? ''}`.trim() || 'utilisateur'}
              AE={genericAE(s)}
              Ath={result.area}
              testid="generic-jurisdiction"
            />
          )}
          {tab === 'report' && result && <ReportTab s={s} r={result} lib={lib} studyId={studyId} studyName={name} />}
        </>
      )}
    </div>
  );
}
