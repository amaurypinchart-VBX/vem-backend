// Paroi des murs dessinée (coupe en plan d'une période des montants) et « 🧱 Composer une paroi » : couche par couche de
// l'intérieur vers l'extérieur (épaisseurs au choix, matériaux et produits de la bibliothèque, sd des membranes),
// ossature bois / acier dans l'isolant « entre montants », vide technique, lame ventilée + bardage → paroi type utilisée
// par l'étude (dessinée dans tous les détails), mémorisable. Aperçu et U recalculés à chaque changement ; conseils
// calculés (Worker : épaisseur pour l'objectif, pare-vapeur, panneau extérieur…), essai sur toute l'étude, IA qui range
// une description en couches.
import { useEffect, useMemo, useState } from 'react';
import type { DetailSpec, DetailRegion } from '../../thermal/core/detail';
import { FAMILY_COLOR, VOID, computeDetail } from '../../thermal/core/detail';
import type { Construction } from '../../thermal/core/types';
import type { ThermalLibrary } from '../../thermal/library/merge';
import { materialLookup } from '../../thermal/library/merge';
import type { ViewboxBuild } from '../../thermal/core/presets';
import { BUILD_VIEWBOX, wallBands, wallPeriod } from '../../thermal/core/presets';
import { buildWithWall } from '../../thermal/core/wallDraw';
import type { LayerKind, RecipeLayer, WallRecipe } from '../../thermal/core/wallRecipe';
import { BATTEN_KINDS, DEFAULT_BATTENS, DEFAULT_RECIPE, LAYER_DEFAULT_MATERIAL, LAYER_DEFAULT_T, SPACINGS, STEEL_STUDS, TIMBER_STUDS, checkLayers, framedIndex, outsideFrom, toLayered, wallFromRecipe } from '../../thermal/core/wallRecipe';
import type { WallAdvice } from '../../thermal/core/wallAdvice';
import { computeConstruction } from '../../thermal/core/layers';
import { constructionPeriod } from '../../thermal/core/period';
import { fmtNumber } from '../../thermal/core/units';

function colorOf(lib: ThermalLibrary, key: string | undefined): string {
  if (!key) return '#d6c3a5';
  if (key === VOID) return '#0c0e12';
  const m = lib.materials.get(key);
  if (m) return m.color ?? FAMILY_COLOR[m.family];
  const p = lib.products.get(key);
  return p?.color ?? FAMILY_COLOR[p?.family ?? 'other'];
}

function boxOf(r: DetailRegion): [number, number, number, number] {
  if (r.rect) return [Math.min(r.rect.x, r.rect.x + r.rect.w), Math.min(r.rect.y, r.rect.y + r.rect.h), Math.max(r.rect.x, r.rect.x + r.rect.w), Math.max(r.rect.y, r.rect.y + r.rect.h)];
  const xs = (r.poly ?? []).map((p) => p[0]);
  const ys = (r.poly ?? []).map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** Couches d'une construction dessinée, de l'intérieur vers l'extérieur (légende de la coupe). */
export function wallLegend(b: ViewboxBuild, lib: ThermalLibrary): Array<{ name: string; color: string; dashed?: 'vapour' | 'membrane' | 'outside' }> {
  const d = b.wall.draw;
  if (!d) {
    const out = [{ name: `${b.wall.name} (${b.wall.t} mm, âme λ ${fmtNumber(b.wall.core, 3)})`, color: colorOf(lib, b.wall.material) }];
    if (b.wall.lining) out.unshift({ name: `Doublage PIR ${b.wall.lining.t} mm`, color: colorOf(lib, 'PIR-022') });
    return out;
  }
  const rows: Array<{ name: string; color: string; dashed?: 'vapour' | 'membrane' | 'outside' }> = d.layers.map((l, i) => ({
    name: `${l.name}${d.framing?.layer === i ? ` + montants ${d.framing.name} tous les ${d.framing.spacing} mm` : ''}`,
    color: colorOf(lib, l.material),
    dashed: l.membrane ? (l.vapour ? 'vapour' : 'membrane') : undefined,
  }));
  if (d.vented) rows.push({ name: `Lame d’air fortement ventilée ${d.vented} mm (Rse = Rsi)${d.ventedBattens ? ` + lattage ${d.ventedBattens.width} mm tous les ${d.ventedBattens.spacing} mm (hors calcul)` : ''}`, color: '#cbd5e1' });
  for (const l of d.outer) rows.push({ name: `${l.name} — dessiné, hors calcul`, color: colorOf(lib, l.material), dashed: 'outside' });
  return rows;
}

/** Coupe en plan du mur courant (période d'un montant), intérieur en bas, extérieur en haut. */
export function WallSection({ spec, lib, legend, height = 170, testid = 'wall-section' }: { spec: DetailSpec; lib: ThermalLibrary; legend: ReturnType<typeof wallLegend>; height?: number; testid?: string }) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of spec.regions) {
    const b = boxOf(r);
    x0 = Math.min(x0, b[0]);
    y0 = Math.min(y0, b[1]);
    x1 = Math.max(x1, b[2]);
    y1 = Math.max(y1, b[3]);
  }
  for (const g of spec.display ?? []) {
    if (g.rect) {
      y0 = Math.min(y0, g.rect.y);
      y1 = Math.max(y1, g.rect.y + g.rect.h);
    }
  }
  const pad = 24;
  const W = 520;
  const s = Math.min((W - 2 * pad) / Math.max(1, x1 - x0), (height - 2 * pad) / Math.max(1, y1 - y0));
  const X = (x: number) => pad + (x - x0) * s;
  const Y = (y: number) => height - pad - (y - y0) * s;
  return (
    <div data-testid={testid}>
      <svg viewBox={`0 0 ${W} ${height}`} style={{ width: '100%', maxWidth: W, background: '#0f172a', borderRadius: 6 }}>
        <text x={8} y={14} fontSize={11} fill="#93c5fd">
          extérieur ↑
        </text>
        <text x={8} y={height - 6} fontSize={11} fill="#fca5a5">
          intérieur ↓
        </text>
        {spec.regions.map((r) => {
          const b = boxOf(r);
          return (
            <rect key={r.id} x={X(b[0])} y={Y(b[3])} width={Math.max(0.5, (b[2] - b[0]) * s)} height={Math.max(0.5, (b[3] - b[1]) * s)} fill={r.material === VOID ? '#0c0e12' : r.material === 'AIR' ? '#cbd5e1' : colorOf(lib, r.material)} stroke="#000" strokeWidth={0.5}>
              <title>{r.name}</title>
            </rect>
          );
        })}
        {(spec.display ?? []).map((g, k) =>
          g.rect ? (
            <rect
              key={k}
              x={X(g.rect.x)}
              y={Y(g.rect.y + g.rect.h)}
              width={g.rect.w * s}
              height={Math.max(1, g.rect.h * s)}
              fill={colorOf(lib, g.material)}
              fillOpacity={g.style === 'batten' ? 0.95 : 0.6}
              stroke={g.style === 'batten' ? '#78350f' : '#e5e7eb'}
              strokeDasharray={g.style === 'batten' ? undefined : '4 3'}
              data-testid={g.style === 'batten' ? `${testid}-batten` : undefined}
            >
              <title>{g.name}</title>
            </rect>
          ) : g.line ? (
            <polyline key={k} points={g.line.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ')} fill="none" stroke={g.style === 'vapour' ? '#60a5fa' : '#2dd4bf'} strokeWidth={2} strokeDasharray={g.style === 'vapour' ? '7 4' : '2 3'}>
              <title>{g.name}</title>
            </polyline>
          ) : null,
        )}
      </svg>
      <ol style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12 }} data-testid={`${testid}-legend`}>
        {legend.map((l, i) => (
          <li key={i}>
            <span
              style={{
                display: 'inline-block',
                width: 18,
                height: l.dashed === 'vapour' || l.dashed === 'membrane' ? 0 : 10,
                borderTop: l.dashed === 'vapour' ? '2px dashed #60a5fa' : l.dashed === 'membrane' ? '2px dotted #2dd4bf' : undefined,
                background: l.dashed === 'vapour' || l.dashed === 'membrane' ? undefined : l.color,
                border: l.dashed === 'outside' ? '1px dashed #9ca3af' : undefined,
                marginRight: 6,
                verticalAlign: 'middle',
              }}
            />
            {l.name}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Recette d'une paroi composée (pour la rouvrir). */
export const recipeOf = (c: Construction | undefined): WallRecipe | undefined => (c as (Construction & { recipe?: WallRecipe }) | undefined)?.recipe;

/** Matériaux / produits proposés pour un genre de couche (bibliothèque). */
function optionsFor(lib: ThermalLibrary, kind: LayerKind): Array<{ key: string; name: string; product?: boolean; status: string }> {
  const fam: Record<LayerKind, string[]> = {
    board: ['board', 'timber', 'polymer', 'concrete', 'other'],
    insulation: ['insulation'],
    vapour: ['membrane'],
    breather: ['membrane'],
    air: [],
    vented: [],
    cladding: ['timber', 'steel', 'aluminium', 'board', 'other', 'polymer'],
  };
  const mats = [...lib.materials.values()].filter((m) => fam[kind].includes(m.family) && (m.lambda || kind === 'vapour' || kind === 'breather') && m.key !== 'AIR').map((m) => ({ key: m.key, name: m.name.fr, status: m.status }));
  const prods =
    kind === 'insulation' || kind === 'board'
      ? [...lib.products.values()].filter((p) => (kind === 'insulation' ? p.family === 'insulation' || p.kind === 'insulation' || p.kind === 'sandwich' : p.kind === 'board') && (p.lambdaD || p.lambdaDesign || p.declaredU?.length)).map((p) => ({ key: p.key, name: `${p.brand ? `${p.brand} ` : ''}${p.name}`, product: true, status: p.status }))
      : [];
  return [...mats, ...prods];
}

/** Matériau / produit sans μ ni sd dans la bibliothèque (ni étanche) : le sd vient de la fiche du produit. */
function needsSd(lib: ThermalLibrary, key: string | undefined): boolean {
  if (!key) return false;
  const m = lib.materials.get(key);
  if (m) return m.mu === undefined && !m.vapourTight && m.family !== 'air' && m.family !== 'membrane';
  const p = lib.products.get(key);
  return !!p && p.mu === undefined && p.sd === undefined && !p.sdCurve?.length && p.kind !== 'sandwich';
}

const KIND_LABEL: Record<LayerKind, string> = { board: 'Panneau / plaque', insulation: 'Isolant', vapour: 'Pare-vapeur', breather: 'Pare-pluie', air: 'Vide (lame d’air non ventilée)', vented: 'Lame d’air ventilée', cladding: 'Bardage (dehors)' };
const KIND_ICON: Record<LayerKind, string> = { board: '▭', insulation: '▒', vapour: '┄', breather: '┈', air: '◌', vented: '≋', cladding: '▤' };

export function WallComposerDialog({
  lib,
  initial,
  canEdit,
  onClose,
  onUse,
  onMemorize,
  advise,
  trial,
  aiDescribe,
  useLabel,
  element = 'wall',
}: {
  lib: ThermalLibrary;
  initial?: WallRecipe;
  canEdit: boolean;
  onClose: () => void;
  onUse: (c: Construction) => void;
  onMemorize: (c: Construction) => Promise<void>;
  /** conseils calculés (Worker de l'étude) */
  advise?: (r: WallRecipe) => Promise<WallAdvice[]>;
  /** essai sur toute l'étude : U moyen avec cette paroi partout */
  trial?: (c: Construction) => Promise<{ Umean?: number; H?: number; before?: number }>;
  /** IA : description en texte → couches (épaisseurs vérifiées dans le texte) */
  aiDescribe?: (text: string) => Promise<{ recipe: WallRecipe; questions: string[]; notes?: string }>;
  /** texte du bouton principal (défaut : « Utiliser pour les murs de l'étude ») */
  useLabel?: string;
  /** lot 4 : même composeur pour une toiture ou un plancher (Rsi selon le sens du flux, période verticale) */
  element?: 'wall' | 'roof' | 'floor';
}) {
  const [r, setR] = useState<WallRecipe>(() => ({ ...toLayered(initial ?? DEFAULT_RECIPE), ...(element !== 'wall' ? { element } : {}) }));
  const [busy, setBusy] = useState('');
  const [advice, setAdvice] = useState<{ list: WallAdvice[]; busy: boolean; error?: string }>({ list: [], busy: false });
  const [trialRes, setTrialRes] = useState<{ busy: boolean; text?: string }>({ busy: false });
  const [aiText, setAiText] = useState('');
  const [aiRes, setAiRes] = useState<{ busy: boolean; questions?: string[]; notes?: string; error?: string }>({ busy: false });
  const set = (patch: Partial<WallRecipe>) => setR((x) => ({ ...x, ...patch, name: patch.name ?? (patch.layers || patch.stud || patch.system || patch.spacing ? undefined : x.name) }));
  const L = r.layers ?? [];
  const setLayer = (i: number, patch: Partial<RecipeLayer>) => set({ layers: L.map((l, k) => (k === i ? { ...l, ...patch } : patch.framed ? { ...l, framed: false } : l)) });
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= L.length) return;
    const next = [...L];
    [next[i], next[j]] = [next[j], next[i]];
    set({ layers: next });
  };
  const add = (kind: LayerKind) => {
    const l: RecipeLayer = { kind, t: LAYER_DEFAULT_T[kind], ...(LAYER_DEFAULT_MATERIAL[kind] ? { material: LAYER_DEFAULT_MATERIAL[kind] } : {}) };
    // une lame ventilée et le bardage vont dehors ; le reste avant la lame ventilée
    const vi = L.findIndex((x) => x.kind === 'vented');
    const next = kind === 'vented' || kind === 'cladding' || vi < 0 ? [...L, l] : [...L.slice(0, vi), l, ...L.slice(vi)];
    set({ layers: next });
  };
  const insName = (k: string) => (lib.materials.get(k)?.name.fr ?? lib.products.get(k)?.name ?? k).replace(/ \(générique.*\)$/, '');
  const c = useMemo(() => wallFromRecipe(r, insName), [r, lib]); // eslint-disable-line react-hooks/exhaustive-deps
  const problems = useMemo(() => checkLayers(r), [r]);
  const preview = useMemo(() => {
    const libC: ThermalLibrary = { ...lib, constructions: new Map(lib.constructions).set(c.key, c) };
    // toiture / plancher : mêmes couches dessinées (légende), période verticale avec le Rsi de son sens de flux
    const asWall = c.element === 'wall' ? c : { ...c, element: 'wall' as const };
    const b = buildWithWall(BUILD_VIEWBOX, asWall, libC);
    const vertical = c.element !== 'wall' ? constructionPeriod(c, libC) : null;
    const spec = vertical ?? wallPeriod(b);
    let d: ReturnType<typeof computeDetail> | null = null;
    if (!problems.length && (c.element === 'wall' || vertical))
      try {
        d = computeDetail(spec, materialLookup(libC), { skipCondensation: true });
      } catch {
        d = null;
      }
    return { b, spec, d, one: computeConstruction(c, libC), legend: wallLegend(b, libC) };
  }, [c, lib, problems.length]);
  // conseils recalculés 0,8 s après un changement
  useEffect(() => {
    if (!advise || problems.length) return;
    let alive = true;
    setAdvice((a) => ({ ...a, busy: true }));
    const t = setTimeout(() => {
      advise(r)
        .then((list) => alive && setAdvice({ list, busy: false }))
        .catch((e: Error) => alive && e.message !== 'remplacé' && setAdvice({ list: [], busy: false, error: e.message }));
    }, 800);
    setTrialRes({ busy: false });
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [r, advise, problems.length]);
  const T = preview.b.wall.draw ? wallBands(preview.b.wall.draw).T : 0;
  const fi = r.system === 'none' ? -1 : framedIndex(L);
  // couches posées par l'extérieur, tout autour (devant les poteaux et les rives)
  const outK = outsideFrom(L);
  const studs = r.system === 'steel' ? STEEL_STUDS.map(([w, h, t]) => ({ w, h, t })) : TIMBER_STUDS.map(([w, h]) => ({ w, h, t: undefined as number | undefined }));
  const depth = fi >= 0 ? L[fi].t : r.stud.depth;
  const row = { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' as const, marginTop: 6 };
  const numIn = (v: number | undefined, on: (n: number) => void, testid: string, w = 64, step = 1) => <input type="number" value={v ?? ''} step={step} min={0} style={{ width: w }} onChange={(e) => on(Number(e.target.value))} data-testid={testid} />;
  const setDepth = (d: number) => (fi >= 0 ? set({ layers: L.map((l, k) => (k === fi ? { ...l, t: d } : l)), stud: { ...r.stud, depth: d } }) : set({ stud: { ...r.stud, depth: d } }));
  const runAi = async () => {
    if (!aiDescribe || !aiText.trim()) return;
    setAiRes({ busy: true });
    try {
      const a = await aiDescribe(aiText.trim());
      setR(toLayered(a.recipe));
      setAiRes({ busy: false, questions: a.questions, notes: a.notes });
    } catch (e) {
      setAiRes({ busy: false, error: (e as Error).message });
    }
  };
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 60, overflow: 'auto', padding: 20 }}>
      <div className="card" style={{ maxWidth: 1180, margin: '0 auto' }} data-testid="wall-composer">
        <div className="card-head">
          <h2>🧱 Composer {element === 'roof' ? 'une toiture' : element === 'floor' ? 'un plancher' : 'une paroi'}</h2>
          <div style={{ flex: 1 }} />
          <button className="btn small" onClick={onClose} data-testid="wall-compose-close">
            ✕
          </button>
        </div>
        <div className="card-body" style={{ display: 'grid', gridTemplateColumns: 'minmax(420px, 1.3fr) minmax(320px, 1fr)', gap: 16 }}>
          <div>
            {aiDescribe && (
              <div style={{ marginBottom: 10, padding: 8, border: '1px dashed var(--line, #475569)', borderRadius: 6 }} data-testid="wc-ai">
                <b>🤖 Décrire la paroi</b> <span className="hint">— l’IA range ta description en couches (matériaux de la bibliothèque) ; les épaisseurs viennent de ton texte, rien d’autre</span>
                <textarea
                  value={aiText}
                  onChange={(e) => setAiText(e.target.value)}
                  rows={2}
                  style={{ width: '100%', marginTop: 4 }}
                  placeholder="ex. ossature bois 140 mm avec laine de roche, pare-vapeur, vide technique de 40 mm, MDF 12 mm à l’intérieur"
                  data-testid="wc-ai-text"
                />
                <button className="btn small" disabled={aiRes.busy || !aiText.trim()} onClick={runAi} data-testid="wc-ai-run">
                  {aiRes.busy ? '🤖 …' : '🤖 Composer avec l’IA'}
                </button>
                {aiRes.error && <div className="error-box" style={{ marginTop: 4 }}>{aiRes.error}</div>}
                {!!aiRes.questions?.length && (
                  <ul className="hint" style={{ margin: '4px 0 0 16px', color: '#b45309' }} data-testid="wc-ai-questions">
                    {aiRes.questions.map((q) => (
                      <li key={q}>{q}</li>
                    ))}
                  </ul>
                )}
                {aiRes.notes && <div className="hint">{aiRes.notes}</div>}
              </div>
            )}
            <div style={row}>
              <b>Ossature</b>
              <select
                value={r.system}
                onChange={(e) => {
                  const system = e.target.value as WallRecipe['system'];
                  const stud = system === 'steel' ? { width: 50, depth, wall: 1 } : { width: 60, depth };
                  const hasFramed = L.some((l) => l.framed);
                  const first = L.findIndex((l) => l.kind === 'insulation');
                  set({ system, stud, layers: system !== 'none' && !hasFramed && first >= 0 ? L.map((l, k) => (k === first ? { ...l, framed: true } : l)) : L });
                }}
                data-testid="wc-system"
              >
                <option value="timber">Bois (KVH / C24)</option>
                <option value="steel">Acier (montants C)</option>
                <option value="none">Sans ossature</option>
              </select>
              {r.system !== 'none' && (
                <>
                  <select
                    value={`${r.stud.width}x${depth}`}
                    onChange={(e) => {
                      const st = studs.find((x) => `${x.w}x${x.h}` === e.target.value);
                      if (st) set({ stud: { width: st.w, depth: st.h, wall: st.t ?? r.stud.wall }, layers: fi >= 0 ? L.map((l, k) => (k === fi ? { ...l, t: st.h } : l)) : L });
                    }}
                    data-testid="wc-stud"
                  >
                    {studs.map((x) => (
                      <option key={`${x.w}x${x.h}`} value={`${x.w}x${x.h}`}>
                        {r.system === 'steel' ? `C ${x.w} × ${x.h} × ${x.t}` : `${x.w} × ${x.h}`}
                      </option>
                    ))}
                    {!studs.some((x) => x.w === r.stud.width && x.h === depth) && <option value={`${r.stud.width}x${depth}`}>{`${r.stud.width} × ${depth} (saisi)`}</option>}
                  </select>
                  ou {numIn(r.stud.width, (w) => set({ stud: { ...r.stud, width: w } }), 'wc-stud-w', 52)} × {numIn(depth, setDepth, 'wc-stud-d', 56)} mm
                  {r.system === 'steel' && <>tôle {numIn(r.stud.wall ?? 1, (t) => set({ stud: { ...r.stud, wall: t } }), 'wc-stud-t', 46, 0.1)} mm</>}
                  entraxe
                  <select value={SPACINGS.includes(r.spacing) ? r.spacing : ''} onChange={(e) => set({ spacing: Number(e.target.value) })} data-testid="wc-spacing">
                    {SPACINGS.map((e) => (
                      <option key={e} value={e}>
                        {e}
                      </option>
                    ))}
                    {!SPACINGS.includes(r.spacing) && <option value="">{r.spacing}</option>}
                  </select>
                  {numIn(r.spacing, (v) => set({ spacing: v }), 'wc-spacing-mm', 62)} mm
                </>
              )}
            </div>
            <div className="hint" style={{ marginTop: 8, fontWeight: 600, color: '#b91c1c' }}>
              INTÉRIEUR ↓
            </div>
            <table className="list" style={{ marginTop: 2 }} data-testid="wc-layers">
              <tbody>
                {L.map((l, i) => {
                  const opts = optionsFor(lib, l.kind);
                  const isAir = l.kind === 'air' || l.kind === 'vented';
                  const mem = l.kind === 'vapour' || l.kind === 'breather';
                  return (
                    <tr key={i} data-testid={`wc-layer-${i}`}>
                      <td style={{ width: 22 }} title={KIND_LABEL[l.kind]}>
                        {KIND_ICON[l.kind]}
                      </td>
                      <td>
                        <select
                          value={l.kind}
                          onChange={(e) => {
                            const kind = e.target.value as LayerKind;
                            setLayer(i, { kind, material: kind === 'air' || kind === 'vented' ? undefined : (LAYER_DEFAULT_MATERIAL[kind] ?? l.material), t: kind === l.kind ? l.t : LAYER_DEFAULT_T[kind], product: false, framed: kind === 'insulation' ? l.framed : false, sd: undefined });
                          }}
                          data-testid={`wc-layer-${i}-kind`}
                        >
                          {(Object.keys(KIND_LABEL) as LayerKind[]).map((k) => (
                            <option key={k} value={k}>
                              {KIND_LABEL[k]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        {!isAir && (
                          <select
                            value={l.material ?? ''}
                            onChange={(e) => {
                              const o = opts.find((x) => x.key === e.target.value);
                              // épaisseur courante du matériau (MDF hydro 16 mm…), pas pour l'isolant entre montants
                              const dt = o?.product ? undefined : lib.materials.get(e.target.value)?.defaultT;
                              setLayer(i, { material: e.target.value, product: !!o?.product, ...(dt && i !== fi ? { t: dt } : {}) });
                            }}
                            style={{ maxWidth: 240 }}
                            data-testid={i === fi ? 'wc-insulation' : `wc-layer-${i}-material`}
                          >
                            {!l.material && <option value="">— choisir —</option>}
                            {opts.map((o) => (
                              <option key={o.key} value={o.key}>
                                {o.name}
                                {o.status === 'known' ? '' : ' (à vérifier)'}
                              </option>
                            ))}
                            {l.material && !opts.some((o) => o.key === l.material) && <option value={l.material}>{insName(l.material)}</option>}
                          </select>
                        )}
                        {l.kind === 'air' && <span className="hint">vide technique (peut être isolé)</span>}
                        {l.kind === 'vented' && <span className="hint">ce qui est dehors n’isole pas</span>}
                        {BATTEN_KINDS.has(l.kind) && i !== fi && (
                          <div style={{ marginTop: 2 }} data-testid={`wc-layer-${i}-battens-row`}>
                            <label className="hint" title={l.kind === 'vented' ? 'Lattes qui portent le bardage : dessinées, hors calcul comme la lame ventilée (EN ISO 6946 § 6.9.4)' : 'Lattes dans la couche : comptées dans son λ (méthode des couches, prudent)'}>
                              <input
                                type="checkbox"
                                checked={!!l.battens}
                                onChange={(e) => setLayer(i, { battens: e.target.checked ? { ...DEFAULT_BATTENS } : undefined })}
                                data-testid={`wc-layer-${i}-battens`}
                              />{' '}
                              lattage
                            </label>
                            {l.battens && (
                              <span className="hint">
                                {' '}
                                lattes {numIn(l.battens.width, (v) => setLayer(i, { battens: { ...(l.battens ?? DEFAULT_BATTENS), width: v } }), `wc-layer-${i}-batten-w`, 50)} mm tous les{' '}
                                {numIn(l.battens.spacing, (v) => setLayer(i, { battens: { ...(l.battens ?? DEFAULT_BATTENS), spacing: v } }), `wc-layer-${i}-batten-s`, 58)} mm{' '}
                                <select value={l.battens.material} onChange={(e) => setLayer(i, { battens: { ...(l.battens ?? DEFAULT_BATTENS), material: e.target.value } })} style={{ maxWidth: 150 }} data-testid={`wc-layer-${i}-batten-m`}>
                                  {[...lib.materials.values()]
                                    .filter((m) => (m.family === 'timber' || m.family === 'board' || m.family === 'steel' || m.family === 'aluminium') && m.lambda)
                                    .map((m) => (
                                      <option key={m.key} value={m.key}>
                                        {m.name.fr}
                                      </option>
                                    ))}
                                </select>
                                {l.kind === 'vented' ? ' — hors calcul' : ' — compté'}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {mem ? (
                          <span className="hint">
                            sd {numIn(l.sd, (v) => setLayer(i, { sd: Number.isFinite(v) ? v : undefined }), `wc-layer-${i}-sd`, 56, 0.01)} m
                          </span>
                        ) : (
                          <>
                            {numIn(l.t, (v) => (i === fi ? setDepth(v) : setLayer(i, { t: v })), `wc-layer-${i}-t`, 62)} mm
                            {(l.kind === 'board' || (l.material && needsSd(lib, l.material))) && (
                              <span className="hint" title="Résistance à la vapeur de la fiche du produit (sert au calcul de condensation) ; vide = μ de la bibliothèque">
                                {' '}
                                sd{' '}
                                <input
                                  type="number"
                                  step={0.01}
                                  min={0}
                                  style={{ width: 54 }}
                                  value={l.sd ?? ''}
                                  placeholder={needsSd(lib, l.material) ? 'fiche' : 'μ'}
                                  onChange={(e) => setLayer(i, { sd: e.target.value === '' ? undefined : Number(e.target.value) })}
                                  data-testid={`wc-layer-${i}-sd`}
                                />{' '}
                                m
                              </span>
                            )}
                          </>
                        )}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {l.kind === 'insulation' && r.system !== 'none' && (
                          <label className="hint" title="Isolant posé entre les montants : son épaisseur = la profondeur des montants">
                            <input type="radio" name="wc-framed" checked={i === fi} onChange={() => set({ layers: L.map((x, k) => ({ ...x, framed: k === i })), stud: { ...r.stud, depth: l.t } })} data-testid={`wc-layer-${i}-framed`} /> entre montants
                          </label>
                        )}
                        {i !== fi && (
                          <label className="hint" style={{ display: 'block' }} title="Posée par l’extérieur, tout autour de la box : passe devant les poteaux et les rives (lattage, bardage…). Coche la première : toutes celles vers l’extérieur suivent.">
                            <input
                              type="checkbox"
                              checked={i >= outK}
                              onChange={(e) => {
                                const from = e.target.checked ? i : i + 1;
                                set({ layers: L.map((x, k) => ({ ...x, outside: k >= from && from < L.length ? true : undefined })) });
                              }}
                              data-testid={`wc-layer-${i}-outside`}
                            />{' '}
                            par l’extérieur
                          </label>
                        )}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button className="btn small" onClick={() => move(i, -1)} disabled={i === 0} title="Vers l’intérieur" data-testid={`wc-layer-${i}-up`}>
                          ↑
                        </button>
                        <button className="btn small" onClick={() => move(i, 1)} disabled={i === L.length - 1} title="Vers l’extérieur" data-testid={`wc-layer-${i}-down`}>
                          ↓
                        </button>
                        <button className="btn small" onClick={() => set({ layers: L.filter((_, k) => k !== i) })} title="Retirer" data-testid={`wc-layer-${i}-del`}>
                          ✕
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {outK < L.length && (
              <div className="hint" data-testid="wc-outside-note">
                Les couches {outK + 1} à {L.length} sont posées par l’extérieur, tout autour de la box : elles passent devant les poteaux et les rives (la paroi dépasse de la box de leur épaisseur).
              </div>
            )}
            <div className="hint" style={{ fontWeight: 600, color: '#1d4ed8' }}>
              EXTÉRIEUR ↑
            </div>
            <div style={row}>
              ＋
              {(Object.keys(KIND_LABEL) as LayerKind[]).map((k) => (
                <button key={k} className="btn small" onClick={() => add(k)} data-testid={`wc-add-${k}`}>
                  {KIND_ICON[k]} {KIND_LABEL[k].split(' (')[0]}
                </button>
              ))}
            </div>
            {problems.map((m) => (
              <div key={m} className="error-box" style={{ marginTop: 4 }} data-testid="wc-problem">
                {m}
              </div>
            ))}
            <div style={{ ...row, marginTop: 12 }}>
              Nom
              <input value={r.name ?? c.name} onChange={(e) => set({ name: e.target.value })} style={{ flex: 1, minWidth: 260 }} data-testid="wc-name" />
            </div>
            <div className="hint" style={{ marginTop: 8 }}>
              Couches de l’intérieur vers l’extérieur ; chaque épaisseur au choix. La paroi est posée dans le plan de l’ossature Viewbox, au nu extérieur des poteaux ; plus épaisse que les poteaux, elle passe derrière eux. Le sd des
              membranes et des panneaux à parement (MDF blanc…) vient de la fiche du produit (sert au calcul de condensation). Lame d’air ventilée et bardage sont dessinés mais pas calculés (Rse = Rsi, EN ISO 6946 § 6.9.4).
              Lattage : dans un vide technique ou un isolant, il est compté dans le λ de la couche (méthode des couches, prudent) ; dans la lame ventilée, il est dessiné seulement.
            </div>
          </div>
          <div>
            <WallSection spec={preview.spec} lib={lib} legend={preview.legend} height={190} testid="wc-preview" />
            <div style={{ marginTop: 8, fontSize: 13 }} data-testid="wc-result">
              <div>
                Épaisseur calculée <b>{fmtNumber(T, 0)} mm</b> (sans lame d’air ventilée ni bardage)
              </div>
              <div>
                U {fi >= 0 ? 'avec les montants (calcul 2D)' : preview.d ? '(calcul 2D)' : '(EN ISO 6946)'} : <b data-testid="wc-u2d">{preview.d?.Ueq !== undefined ? fmtNumber(preview.d.Ueq, 3) : preview.one.U !== undefined ? fmtNumber(preview.one.U, 3) : '—'}</b> W/m²K
                {element !== 'wall' ? <span className="hint"> — Rsi {fmtNumber(preview.one.rsi, 2)} ({element === 'roof' ? 'flux vers le haut' : 'flux vers le bas'})</span> : null}
              </div>
              {preview.one.combined && (
                <div className="hint">
                  Méthode combinée EN ISO 6946 : {fmtNumber(preview.one.combined.U, 3)} W/m²K · au droit de l’isolant : {fmtNumber(preview.one.Ufield ?? NaN, 3)} W/m²K
                </div>
              )}
              {preview.one.method === 'numerical-required' && <div className="hint">Montants acier : seul le calcul 2D est valable (méthode combinée interdite).</div>}
              {[...(preview.d?.missing ?? []), ...preview.one.missing.filter((m) => !m.includes('calculer en 2D'))].map((m) => (
                <div key={m} className="error-box" style={{ marginTop: 4 }}>
                  {m}
                </div>
              ))}
              {preview.one.toVerify.length > 0 && <div className="hint">À vérifier : {[...new Set(preview.one.toVerify)].join(', ')}</div>}
            </div>
            {advise && (
              <div style={{ marginTop: 10 }} data-testid="wc-advice">
                <b>💡 Conseils {advice.busy ? <span className="hint">(calcul…)</span> : null}</b>
                {advice.error && <div className="error-box">{advice.error}</div>}
                {advice.list.map((a) => (
                  <div key={a.id} className={a.level === 'warn' ? 'warning' : 'hint'} style={{ marginTop: 4, color: a.level === 'ok' ? '#15803d' : undefined }} data-testid={`wc-advice-${a.id}`}>
                    {a.level === 'ok' ? '✔' : a.level === 'tip' ? '💡' : '⚠'} {a.title}
                    {!a.computed && <span className="hint"> (règle de l’art)</span>}
                    {a.detail && <div className="hint">{a.detail}</div>}
                    {a.recipe && (
                      <button className="btn small" style={{ marginLeft: 6 }} onClick={() => setR(toLayered(a.recipe as WallRecipe))} data-testid={`wc-advice-${a.id}-apply`}>
                        Appliquer
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {trial && (
              <div style={{ marginTop: 10 }}>
                <button
                  className="btn small"
                  disabled={trialRes.busy || !!problems.length}
                  onClick={async () => {
                    setTrialRes({ busy: true });
                    try {
                      const t = await trial(c);
                      setTrialRes({ busy: false, text: `Avec cette paroi partout, tout recalculé (ponts thermiques compris) : U moyen ${fmtNumber(t.Umean ?? NaN, 3)} W/m²K${t.before !== undefined ? ` (actuel ${fmtNumber(t.before, 3)})` : ''}` });
                    } catch (e) {
                      setTrialRes({ busy: false, text: `Essai impossible : ${(e as Error).message}` });
                    }
                  }}
                  data-testid="wc-trial"
                >
                  {trialRes.busy ? '🧪 Calcul…' : '🧪 Essayer sur l’étude (sans l’appliquer)'}
                </button>
                {trialRes.text && (
                  <div className="hint" style={{ marginTop: 4 }} data-testid="wc-trial-result">
                    {trialRes.text}
                  </div>
                )}
              </div>
            )}
            <div className="row" style={{ marginTop: 12, gap: 8, flexWrap: 'wrap' }}>
              <button className="btn primary" disabled={!!problems.length} onClick={() => onUse(c)} data-testid="wc-use">
                {useLabel ?? 'Utiliser pour les murs de l’étude'}
              </button>
              {canEdit && (
                <button
                  className="btn"
                  disabled={!!busy || !!problems.length}
                  onClick={async () => {
                    setBusy('…');
                    try {
                      await onMemorize(c);
                    } catch (e) {
                      setBusy(`Non enregistré : ${(e as Error).message}`);
                      return;
                    }
                    setBusy('');
                  }}
                  data-testid="wc-memorize"
                >
                  💾 Utiliser et mémoriser dans la bibliothèque
                </button>
              )}
              {busy && <span className="hint">{busy}</span>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
