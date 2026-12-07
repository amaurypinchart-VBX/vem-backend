// Réglages › Bibliothèque thermique › Détails 2D : éditeur de détail façon THERM / Flixo. On dessine (ou on part d'un
// détail Viewbox) des rectangles de matériaux, on place un point d'air intérieur et un point d'air extérieur, on dit
// quelles parois sont de part et d'autre (U, longueurs) ; le calcul numérique (EN ISO 10211, Worker) donne L2D, ψ (ou
// U équivalent d'une période), le facteur de température fRsi et le champ de températures, en direct.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as RPointerEvent, WheelEvent as RWheelEvent } from 'react';
import type { DetailFlank, DetailRegion, DetailResult, DetailSpec } from '../../thermal/core/detail';
import { FAMILY_COLOR, VOID } from '../../thermal/core/detail';
import type { ThermalLibrary } from '../../thermal/library/merge';
import { libKey, materialLookup } from '../../thermal/library/merge';
import { computeConstructionFull } from '../../thermal/core/period';
import { computeDetailAsync } from '../../thermal/worker/detailClient';
import { dewPoint, fmtNumber } from '../../thermal/core/units';
import { airSpots, fitLabel } from '../../thermal/core/airZones';
import { textWidth } from '../../structure/report/metrics';
import type { ThermalLibraryState } from './useThermalLibrary';
import { STATUS_BADGE, materialOptions } from './useThermalLibrary';
import { Records, slugKey } from './ConstructionsPanel';

type Tool = 'select' | 'rect' | 'in' | 'out';
type View = { cx: number; cy: number; s: number };

const W = 1000;
const H = 560;
/** air intérieur / extérieur sur fond sombre */
const AIR_SCREEN = { in: { fill: 'rgba(239, 68, 68, 0.16)', text: '#fca5a5' }, out: { fill: 'rgba(59, 130, 246, 0.18)', text: '#93c5fd' } } as const;

function regionBox(r: DetailRegion): [number, number, number, number] {
  if (r.rect) return [r.rect.x, r.rect.y, r.rect.x + r.rect.w, r.rect.y + r.rect.h];
  const xs = (r.poly ?? []).map((p) => p[0]);
  const ys = (r.poly ?? []).map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function fitView(d: DetailSpec, full = false): View {
  if (d.focus && !full) {
    const [a, b, c, e] = d.focus;
    const s = Math.min((W - 40) / Math.max(1, c - a), (H - 40) / Math.max(1, e - b));
    return { cx: (a + c) / 2, cy: (b + e) / 2, s };
  }
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of d.regions) {
    const b = regionBox(r);
    x0 = Math.min(x0, b[0]);
    y0 = Math.min(y0, b[1]);
    x1 = Math.max(x1, b[2]);
    y1 = Math.max(y1, b[3]);
  }
  for (const p of [d.seeds.in, d.seeds.out, ...(d.seeds.inMore ?? [])]) {
    x0 = Math.min(x0, p[0]);
    x1 = Math.max(x1, p[0]);
    y0 = Math.min(y0, p[1]);
    y1 = Math.max(y1, p[1]);
  }
  if (!Number.isFinite(x0)) return { cx: 0, cy: 0, s: 0.5 };
  const s = Math.min((W - 40) / Math.max(1, x1 - x0), (H - 40) / Math.max(1, y1 - y0));
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, s };
}

/** Couleur d'une température : bleu (θe) → cyan → vert → jaune → rouge (θi). */
function tempColor(f: number): [number, number, number] {
  const stops: Array<[number, number, number]> = [
    [37, 52, 148],
    [44, 127, 184],
    [65, 182, 196],
    [127, 205, 187],
    [254, 224, 139],
    [244, 109, 67],
    [165, 0, 38],
  ];
  const t = Math.min(1, Math.max(0, f)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(t));
  const u = t - i;
  return [0, 1, 2].map((k) => Math.round(stops[i][k] + (stops[i + 1][k] - stops[i][k]) * u)) as [number, number, number];
}

function regionColor(lib: ThermalLibrary, r: DetailRegion): string {
  if (r.material === VOID) return '#0c0e12';
  const m = lib.materials.get(r.material);
  if (m) return m.color ?? FAMILY_COLOR[m.family];
  const p = lib.products.get(r.material);
  return p?.color ?? FAMILY_COLOR[p?.family ?? 'other'];
}

const NEW_DETAIL = (): DetailSpec => ({
  key: '',
  name: 'Nouveau détail',
  kind: 'linear',
  section: 'plan',
  regions: [
    { id: 'n1', name: 'Isolant', rect: { x: -1000, y: -100, w: 2000, h: 100 }, material: 'LAINE-ROCHE-035' },
    { id: 'n2', name: 'Poteau acier', rect: { x: -50, y: -100, w: 100, h: 100 }, material: 'ACIER' },
    { id: 'n3', name: 'Intérieur du poteau', rect: { x: -45, y: -95, w: 90, h: 90 }, material: VOID },
  ],
  seeds: { in: [0, -300], out: [0, 100] },
  theta: { in: 20, out: -10, rh: 0.6 },
  flanks: [{ name: 'Paroi courante', lengthExt: 2000, lengthInt: 2000 }],
  convention: 'external',
});

let regionSeq = 0;

export function DetailsPanel({ state }: { state: ThermalLibraryState }) {
  const { lib, canEdit } = state;
  const list = [...lib.details.values()].sort((a, b) => a.name.localeCompare(b.name));
  const [draft, setDraft] = useState<DetailSpec | null>(null);
  const [msg, setMsg] = useState('');
  const open = (d: DetailSpec | null) => {
    setDraft(structuredClone(d ?? NEW_DETAIL()));
    setMsg('');
  };
  const save = async (asNew: boolean) => {
    if (!draft) return;
    const key = !asNew && draft.key ? draft.key : slugKey('DETAIL', draft.name, (k) => lib.details.has(k));
    try {
      await state.save('detail', { ...draft, key });
      setDraft({ ...draft, key });
      setMsg('✅ Enregistré dans la bibliothèque');
    } catch (e) {
      setMsg(`❌ ${(e as Error).message}`);
    }
  };
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 280px) 1fr', gap: 12 }} className="thermal-split">
      <div className="card">
        <div className="card-head">
          <h2>Détails 2D</h2>
          <div style={{ flex: 1 }} />
          <button className="btn small" onClick={() => open(null)} data-testid="detail-new">
            ＋ Nouveau
          </button>
        </div>
        <div className="card-body" style={{ padding: 6 }}>
          {list.map((d) => (
            <button
              key={d.key}
              className="btn ghost"
              style={{ width: '100%', justifyContent: 'flex-start', whiteSpace: 'normal', textAlign: 'left', marginBottom: 2, background: draft?.key === d.key ? 'var(--bg-4)' : undefined }}
              onClick={() => open(d)}
              data-testid={`detail-${d.key}`}
            >
              <span className="badge">{d.kind === 'period' ? 'période' : 'ψ'}</span> {d.name}
            </button>
          ))}
          <div className="hint" style={{ padding: 6 }}>
            Détails Viewbox : géométrie mesurée dans le modèle de Berne, matériaux supposés (annexe A de la spec) — à ajuster au vrai chantier.
          </div>
        </div>
      </div>
      {draft ? (
        <DetailEditor
          key={draft.key || 'new'}
          lib={lib}
          draft={draft}
          setDraft={(f) => setDraft((d) => (d ? f(d) : d))}
          footer={
            <div className="row" style={{ marginTop: 10 }}>
              {canEdit ? (
                <>
                  <button className="btn primary" onClick={() => void save(false)} data-testid="detail-save">
                    💾 Enregistrer
                  </button>
                  {draft.key && <button className="btn" onClick={() => void save(true)}>Enregistrer comme nouveau</button>}
                  {draft.key && lib.origin.get(libKey('detail', draft.key)) !== 'seed' && lib.ids.has(libKey('detail', draft.key)) && (
                    <button
                      className="btn danger"
                      onClick={async () => {
                        if (!confirm('Supprimer ce détail de la bibliothèque (un détail Viewbox revient à sa version du module) ?')) return;
                        await state.remove('detail', draft.key);
                        setDraft(null);
                      }}
                    >
                      🗑 Supprimer / version du module
                    </button>
                  )}
                </>
              ) : (
                <span className="hint">Calcul libre ; l’enregistrement est réservé aux admins, responsables techniques et ingénieurs.</span>
              )}
              {msg && <span className="hint">{msg}</span>}
            </div>
          }
        />
      ) : (
        <div className="card">
          <div className="card-body hint">
            Choisis un détail à gauche (les détails Viewbox sont prêts à calculer) ou « ＋ Nouveau ». Le calcul numérique 2D (EN ISO 10211)
            donne ψ, le facteur de température fRsi et le champ de températures ; il se relance tout seul à chaque modification.
          </div>
        </div>
      )}
    </div>
  );
}

interface EditorProps {
  lib: ThermalLibrary;
  draft: DetailSpec;
  setDraft: (f: (d: DetailSpec) => DetailSpec) => void;
  footer?: React.ReactNode;
}

export function DetailEditor({ lib, draft, setDraft, footer }: EditorProps) {
  const [view, setView] = useState<View>(() => fitView(draft));
  const [tool, setTool] = useState<Tool>('select');
  const [mode, setMode] = useState<'materials' | 'temps'>('temps');
  const [sel, setSel] = useState<string | null>(null);
  const [result, setResult] = useState<DetailResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [hover, setHover] = useState<{ x: number; y: number; t?: number; name?: string } | null>(null);
  const [newMat, setNewMat] = useState('m:PIR-022');
  const [elapsed, setElapsed] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ kind: 'pan' | 'move' | 'rect'; x0: number; y0: number; sx: number; sy: number; id?: string; orig?: DetailRegion['rect'] } | null>(null);
  const [draftRect, setDraftRect] = useState<[number, number, number, number] | null>(null);
  const lookup = useMemo(() => materialLookup(lib), [lib]);
  const options = useMemo(() => materialOptions(lib, { void: true }), [lib]);

  // U des parois de part et d'autre données par une paroi type : calculées ici (1D / période 2D)
  const flankU = (f: DetailFlank) => {
    if (f.U !== undefined) return f.U;
    if (!f.construction) return undefined;
    const c = lib.constructions.get(f.construction);
    return c ? computeConstructionFull(c, lib).Uc : undefined;
  };

  // calcul automatique 0,4 s après la dernière modification
  useEffect(() => {
    let alive = true;
    setBusy(true);
    const t = setTimeout(() => {
      const spec: DetailSpec = { ...draft, flanks: draft.flanks.map((f) => ({ ...f, U: flankU(f) })) };
      const t0 = performance.now();
      computeDetailAsync(spec, lookup)
        .then((r) => {
          if (!alive) return;
          setResult(r);
          setError('');
          setBusy(false);
          setElapsed(performance.now() - t0);
        })
        .catch((e: Error) => {
          if (!alive || e.message === 'remplacé') return;
          setError(e.message);
          setBusy(false);
        });
    }, 400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, lookup]);

  const toScreen = (x: number, y: number): [number, number] => [(x - view.cx) * view.s + W / 2, H / 2 - (y - view.cy) * view.s];
  const toWorld = (sx: number, sy: number): [number, number] => [(sx - W / 2) / view.s + view.cx, view.cy - (sy - H / 2) / view.s];
  const theta = draft.theta ?? { in: 20, out: -10, rh: 0.6 };

  // champ de températures / matériaux du dernier calcul
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    if (!result || mode !== 'temps') return;
    const { xs, ys } = result.grid;
    const nx = xs.length - 1;
    const dT = theta.in - theta.out;
    for (let j = 0; j < ys.length - 1; j++) {
      const [, sy1] = toScreen(0, ys[j]);
      const [, sy0] = toScreen(0, ys[j + 1]);
      if (sy1 < 0 || sy0 > H) continue;
      for (let i = 0; i < nx; i++) {
        const t = result.temps[j * nx + i];
        // air intérieur (−1) / extérieur (−2) teintés, autre vide laissé noir
        const m = result.cellMat?.[j * nx + i];
        if (Number.isNaN(t) && m !== -1 && m !== -2) continue;
        const [sx0] = toScreen(xs[i], 0);
        const [sx1] = toScreen(xs[i + 1], 0);
        if (sx1 < 0 || sx0 > W) continue;
        if (Number.isNaN(t)) ctx.fillStyle = m === -1 ? AIR_SCREEN.in.fill : AIR_SCREEN.out.fill;
        else {
          const [r, g, b] = tempColor((t - theta.out) / dT);
          ctx.fillStyle = `rgb(${r},${g},${b})`;
        }
        ctx.fillRect(sx0, sy0, Math.max(1, sx1 - sx0 + 0.5), Math.max(1, sy1 - sy0 + 0.5));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, mode, view, theta.in, theta.out]);

  // « INTÉRIEUR » / « EXTÉRIEUR » dans l'air visible (calcul affiché)
  const airLabels = useMemo(() => {
    if (!result?.cellMat) return [];
    const [x0, y1] = toWorld(0, 0);
    const [x1, y0] = toWorld(W, H);
    const blocked = (draft.display ?? []).filter((g) => g.rect).map((g) => [g.rect!.x, g.rect!.y, g.rect!.x + g.rect!.w, g.rect!.y + g.rect!.h] as [number, number, number, number]);
    return airSpots(result, [x0, y0, x1, y1], blocked).flatMap((sp) => {
      const label = sp.kind === 'in' ? 'INTÉRIEUR' : 'EXTÉRIEUR';
      const [a, b] = toScreen(sp.rect[0], sp.rect[3]);
      const [c, d] = toScreen(sp.rect[2], sp.rect[1]);
      const fit = fitLabel(c - a, d - b, textWidth(label, 1, true), 22, 10);
      return fit ? [{ kind: sp.kind, label, x: (a + c) / 2, y: (b + d) / 2, ...fit }] : [];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, view, draft.display]);

  const local = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = svg.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
  };
  const snap = (v: number) => Math.round(v * 2) / 2;
  const hit = (x: number, y: number) => {
    for (let k = draft.regions.length - 1; k >= 0; k--) {
      const b = regionBox(draft.regions[k]);
      if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) return draft.regions[k];
    }
    return null;
  };
  const tempAt = (x: number, y: number) => {
    if (!result) return undefined;
    const { xs, ys } = result.grid;
    const i = xs.findIndex((v, k) => k < xs.length - 1 && x >= v && x <= xs[k + 1]);
    const j = ys.findIndex((v, k) => k < ys.length - 1 && y >= v && y <= ys[k + 1]);
    if (i < 0 || j < 0) return undefined;
    const t = result.temps[j * (xs.length - 1) + i];
    return Number.isNaN(t) ? undefined : t;
  };

  const onDown = (e: RPointerEvent<SVGSVGElement>) => {
    const [sx, sy] = local(e);
    const [x, y] = toWorld(sx, sy);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (tool === 'in' || tool === 'out') {
      setDraft((d) => ({ ...d, seeds: { ...d.seeds, [tool]: [snap(x), snap(y)] } }));
      setTool('select');
      return;
    }
    if (tool === 'rect') {
      drag.current = { kind: 'rect', x0: snap(x), y0: snap(y), sx, sy };
      setDraftRect([snap(x), snap(y), snap(x), snap(y)]);
      return;
    }
    const r = hit(x, y);
    if (r?.rect && e.altKey === false && sel === r.id) {
      drag.current = { kind: 'move', x0: x, y0: y, sx, sy, id: r.id, orig: { ...r.rect } };
      return;
    }
    setSel(r?.id ?? null);
    drag.current = { kind: 'pan', x0: view.cx, y0: view.cy, sx, sy };
  };
  const onMove = (e: RPointerEvent<SVGSVGElement>) => {
    const [sx, sy] = local(e);
    const [x, y] = toWorld(sx, sy);
    const r = hit(x, y);
    setHover({ x, y, t: tempAt(x, y), name: r ? (r.name ?? r.material) : undefined });
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'pan') setView((v) => ({ ...v, cx: d.x0 - (sx - d.sx) / v.s, cy: d.y0 + (sy - d.sy) / v.s }));
    else if (d.kind === 'rect') setDraftRect([d.x0, d.y0, snap(x), snap(y)]);
    else if (d.kind === 'move' && d.orig) {
      const dx = snap((sx - d.sx) / view.s);
      const dy = snap(-(sy - d.sy) / view.s);
      const orig = d.orig;
      setDraft((dd) => ({ ...dd, regions: dd.regions.map((g) => (g.id === d.id ? { ...g, rect: { ...orig, x: orig.x + dx, y: orig.y + dy } } : g)) }));
    }
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === 'rect' && draftRect) {
      const [a, b, c, e] = draftRect;
      setDraftRect(null);
      if (Math.abs(c - a) >= 0.5 && Math.abs(e - b) >= 0.5) {
        const id = `u${Date.now().toString(36)}${++regionSeq}`;
        const mat = newMat.slice(2);
        setDraft((dd) => ({
          ...dd,
          regions: [...dd.regions, { id, name: lookup(mat)?.name ?? (mat === VOID ? 'Vide' : mat), rect: { x: Math.min(a, c), y: Math.min(b, e), w: Math.abs(c - a), h: Math.abs(e - b) }, material: mat, from: 'edit' }],
        }));
        setSel(id);
      }
      setTool('select');
    }
  };
  const onWheel = (e: RWheelEvent<SVGSVGElement>) => {
    const [sx, sy] = local(e);
    const [x, y] = toWorld(sx, sy);
    const f = e.deltaY < 0 ? 1.25 : 0.8;
    setView((v) => {
      const s = Math.min(200, Math.max(0.02, v.s * f));
      return { s, cx: x - (sx - W / 2) / s, cy: y + (sy - H / 2) / s };
    });
  };
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const stop = (e: WheelEvent) => e.preventDefault();
    el.addEventListener('wheel', stop, { passive: false });
    return () => el.removeEventListener('wheel', stop);
  }, []);

  const selected = draft.regions.find((r) => r.id === sel) ?? null;
  const setRegion = (id: string, patch: Partial<DetailRegion>) => setDraft((d) => ({ ...d, regions: d.regions.map((g) => (g.id === id ? { ...g, ...patch } : g)) }));
  const removeRegion = (id: string) => {
    setDraft((d) => ({ ...d, regions: d.regions.filter((g) => g.id !== id) }));
    setSel(null);
  };
  const reorder = (id: string, dir: -1 | 1) =>
    setDraft((d) => {
      const rs = [...d.regions];
      const i = rs.findIndex((g) => g.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= rs.length) return d;
      [rs[i], rs[j]] = [rs[j], rs[i]];
      return { ...d, regions: rs };
    });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLSelectElement)) removeRegion(sel);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const dew = theta.rh ? dewPoint(theta.in, theta.rh) : undefined;
  const cold = result?.coldPoint;
  const condensation = result?.thetaSiMin !== undefined && dew !== undefined && result.thetaSiMin < dew;

  return (
    <div className="card" data-testid="detail-editor">
      <div className="card-head" style={{ flexWrap: 'wrap' }}>
        <input type="text" value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} style={{ maxWidth: 420, fontWeight: 600 }} />
        <select value={draft.kind} onChange={(e) => setDraft((d) => ({ ...d, kind: e.target.value as DetailSpec['kind'] }))} style={{ width: 'auto' }}>
          <option value="linear">pont linéaire (ψ)</option>
          <option value="period">période d’une paroi (U équivalent)</option>
        </select>
        <select value={draft.section} onChange={(e) => setDraft((d) => ({ ...d, section: e.target.value as DetailSpec['section'] }))} style={{ width: 'auto' }}>
          <option value="plan">coupe en plan (flux horizontal)</option>
          <option value="vertical">coupe verticale (y vers le haut)</option>
        </select>
        {draft.source && <span className="hint">{draft.source.ref}</span>}
      </div>
      <div className="card-body">
        {draft.note && (
          <div className="hint" style={{ marginBottom: 6 }} data-testid="detail-note">
            {draft.note}
          </div>
        )}
        <div className="row" style={{ marginBottom: 6 }}>
          {(
            [
              ['select', '↖ Choisir / déplacer'],
              ['rect', '▭ Rectangle'],
              ['in', '🏠 Point intérieur'],
              ['out', '🌨 Point extérieur'],
            ] as Array<[Tool, string]>
          ).map(([t, l]) => (
            <button key={t} className={`btn small ${tool === t ? 'primary' : ''}`} onClick={() => setTool(t)} data-testid={`tool-${t}`}>
              {l}
            </button>
          ))}
          {tool === 'rect' && (
            <select value={newMat} onChange={(e) => setNewMat(e.target.value)} style={{ width: 'auto', maxWidth: 260 }} data-testid="rect-material">
              {options.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.items.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          )}
          <div style={{ flex: 1 }} />
          <button className={`btn small ${mode === 'materials' ? 'primary' : ''}`} onClick={() => setMode('materials')}>
            Matériaux
          </button>
          <button className={`btn small ${mode === 'temps' ? 'primary' : ''}`} onClick={() => setMode('temps')} data-testid="view-temps">
            Températures
          </button>
          <button className="btn small" onClick={() => setView(fitView(draft, true))} title="Toute la coupe">
            ⤢ Tout
          </button>
          {draft.focus && (
            <button className="btn small" onClick={() => setView(fitView(draft))} title="Élément central">
              🔍 Détail
            </button>
          )}
        </div>
        <div style={{ position: 'relative', width: '100%', maxWidth: W, aspectRatio: `${W} / ${H}`, background: '#0c0e12', borderRadius: 6, overflow: 'hidden' }}>
          <canvas ref={canvas} width={W} height={H} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
          <svg
            ref={svg}
            viewBox={`0 0 ${W} ${H}`}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', cursor: tool === 'select' ? 'default' : 'crosshair', touchAction: 'none' }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerLeave={() => setHover(null)}
            onWheel={onWheel}
            data-testid="detail-canvas"
          >
            {draft.regions.map((r) => {
              const b = regionBox(r);
              const [x0, y1] = toScreen(b[0], b[1]);
              const [x1, y0] = toScreen(b[2], b[3]);
              const showFill = mode === 'materials' || !result;
              return (
                <rect
                  key={r.id}
                  x={x0}
                  y={y0}
                  width={Math.max(0.5, x1 - x0)}
                  height={Math.max(0.5, y1 - y0)}
                  fill={showFill ? regionColor(lib, r) : 'none'}
                  stroke={r.id === sel ? '#fff' : showFill ? '#000' : 'rgba(0,0,0,0.55)'}
                  strokeWidth={r.id === sel ? 2 : 0.6}
                  strokeDasharray={r.material === VOID ? '3 2' : undefined}
                />
              );
            })}
            {(draft.display ?? []).map((g, k) => {
              if (g.line) {
                const pts = g.line.map(([x, y]) => toScreen(x, y).join(',')).join(' ');
                return <polyline key={`dsp${k}`} points={pts} fill="none" stroke={g.style === 'vapour' ? '#60a5fa' : '#2dd4bf'} strokeWidth={2} strokeDasharray={g.style === 'vapour' ? '7 4' : '2 3'} data-testid="detail-display-line"><title>{g.name}</title></polyline>;
              }
              if (!g.rect) return null;
              const [x0, y1] = toScreen(g.rect.x, g.rect.y);
              const [x1, y0] = toScreen(g.rect.x + g.rect.w, g.rect.y + g.rect.h);
              return (
                <rect key={`dsp${k}`} x={x0} y={y0} width={Math.max(0.5, x1 - x0)} height={Math.max(0.5, y1 - y0)} fill={g.material ? regionColor(lib, { id: '', material: g.material }) : '#d6c3a5'} fillOpacity={g.style === 'batten' ? 0.9 : 0.55} stroke={g.style === 'batten' ? '#78350f' : '#e5e7eb'} strokeWidth={0.8} strokeDasharray={g.style === 'batten' ? undefined : '4 3'} data-testid="detail-display-rect">
                  <title>{`${g.name} — dessiné, hors calcul`}</title>
                </rect>
              );
            })}
            {draftRect && (() => {
              const [a, b, c, d] = draftRect;
              const [x0, y1] = toScreen(Math.min(a, c), Math.min(b, d));
              const [x1, y0] = toScreen(Math.max(a, c), Math.max(b, d));
              return <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill="rgba(255,255,255,0.15)" stroke="#fff" strokeDasharray="4 3" />;
            })()}
            {airLabels.map((l, k) => (
              <text
                key={`air${k}`}
                x={l.x}
                y={l.y + l.size * 0.36}
                fontSize={l.size}
                fontWeight={700}
                fill={AIR_SCREEN[l.kind].text}
                textAnchor="middle"
                letterSpacing={1}
                transform={l.rotate ? `rotate(-90 ${l.x} ${l.y})` : undefined}
                style={{ pointerEvents: 'none' }}
                data-testid={`detail-air-${l.kind}`}
              >
                {l.label}
              </text>
            ))}
            {(['in', 'out'] as const).map((k) => {
              const [x, y] = toScreen(draft.seeds[k][0], draft.seeds[k][1]);
              return (
                <g key={k}>
                  <circle cx={x} cy={y} r={9} fill={k === 'in' ? '#ef4444' : '#3b82f6'} stroke="#fff" />
                  <text x={x} y={y + 4} fontSize={10} fill="#fff" textAnchor="middle">
                    {k === 'in' ? 'int' : 'ext'}
                  </text>
                </g>
              );
            })}
            {(draft.seeds.inMore ?? []).map((p, k) => {
              const [x, y] = toScreen(p[0], p[1]);
              return (
                <g key={`in${k}`}>
                  <circle cx={x} cy={y} r={9} fill="#ef4444" stroke="#fff" />
                  <text x={x} y={y + 4} fontSize={10} fill="#fff" textAnchor="middle">
                    int
                  </text>
                </g>
              );
            })}
            {cold && (() => {
              const [x, y] = toScreen(cold[0], cold[1]);
              return (
                <g data-testid="cold-point">
                  <circle cx={x} cy={y} r={7} fill="none" stroke={condensation ? '#ff2d55' : '#fff'} strokeWidth={2.5} />
                  <text x={x + 10} y={y - 8} fontSize={12} fill={condensation ? '#ff2d55' : '#fff'} fontWeight={700}>
                    ❄ {fmtNumber(result?.thetaSiMin ?? NaN, 1)} °C
                  </text>
                </g>
              );
            })()}
          </svg>
          {hover && (
            <div style={{ position: 'absolute', left: 8, bottom: 6, fontSize: 11, color: '#cbd5e1', background: 'rgba(0,0,0,0.55)', padding: '2px 6px', borderRadius: 4, pointerEvents: 'none' }}>
              x {fmtNumber(hover.x, 1)} · y {fmtNumber(hover.y, 1)} mm{hover.name ? ` · ${hover.name}` : ''}
              {hover.t !== undefined ? ` · ${fmtNumber(hover.t, 1)} °C` : ''}
            </div>
          )}
          {busy && <div style={{ position: 'absolute', right: 8, top: 6, fontSize: 11, color: '#cbd5e1' }}>calcul…</div>}
        </div>
        {mode === 'temps' && (
          <div className="row" style={{ marginTop: 4, fontSize: 11, color: 'var(--text-dim)' }}>
            {fmtNumber(theta.out, 0)} °C
            <div style={{ width: 200, height: 8, borderRadius: 4, background: `linear-gradient(90deg, ${[0, 0.2, 0.4, 0.6, 0.8, 1].map((f) => `rgb(${tempColor(f).join(',')})`).join(',')})` }} />
            {fmtNumber(theta.in, 0)} °C · molette = zoom, glisser = déplacer la vue, cliquer deux fois sur une région = la déplacer
          </div>
        )}
        {error && <div className="error-box" style={{ marginTop: 8 }}>{error}</div>}
        {result && <DetailResults r={result} draft={draft} dew={dew} condensation={condensation} elapsed={elapsed} />}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12, marginTop: 12 }}>
          <div>
            <h3 className="hint" style={{ marginBottom: 4 }}>Région choisie</h3>
            {selected ? (
              <div data-testid="region-panel">
                <input type="text" value={selected.name ?? ''} onChange={(e) => setRegion(selected.id, { name: e.target.value })} placeholder="nom" />
                <select
                  value={`m:${selected.material}`}
                  onChange={(e) => setRegion(selected.id, { material: e.target.value.slice(2), lambda: undefined })}
                  style={{ marginTop: 4 }}
                  data-testid="region-material"
                >
                  {!options.some((g) => g.items.some((o) => o.value === `m:${selected.material}`) || g.items.some((o) => o.value === `p:${selected.material}`)) && (
                    <option value={`m:${selected.material}`}>{selected.material}</option>
                  )}
                  {options.map((g) => (
                    <optgroup key={g.label} label={g.label}>
                      {g.items.map((o) => (
                        <option key={o.value} value={`m:${o.value.slice(2)}`}>
                          {o.label}
                          {o.status !== 'known' ? ` (${STATUS_BADGE[o.status]?.label})` : ''}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                {selected.rect && (
                  <div className="row" style={{ marginTop: 4 }}>
                    {(['x', 'y', 'w', 'h'] as const).map((k) => (
                      <label key={k} style={{ width: 70 }}>
                        {k} (mm)
                        <input type="number" step={0.5} value={selected.rect![k]} onChange={(e) => setRegion(selected.id, { rect: { ...selected.rect!, [k]: Number(e.target.value) } })} />
                      </label>
                    ))}
                  </div>
                )}
                <label className="row" style={{ marginTop: 4 }}>
                  λ imposé (W/mK)
                  <input
                    type="number"
                    step={0.001}
                    style={{ width: 90 }}
                    value={selected.lambda ?? ''}
                    placeholder={String(lookup(selected.material)?.lambda ?? '')}
                    onChange={(e) => setRegion(selected.id, { lambda: e.target.value === '' ? undefined : Number(e.target.value) })}
                    data-testid="region-lambda"
                  />
                </label>
                <div className="row" style={{ marginTop: 6 }}>
                  <button className="btn small" onClick={() => reorder(selected.id, 1)} title="Dessus (dessinée après)">
                    ⬆ dessus
                  </button>
                  <button className="btn small" onClick={() => reorder(selected.id, -1)}>
                    ⬇ dessous
                  </button>
                  <button
                    className="btn small"
                    onClick={() => {
                      const id = `u${Date.now().toString(36)}${++regionSeq}`;
                      setDraft((d) => ({ ...d, regions: [...d.regions, { ...structuredClone(selected), id, rect: selected.rect ? { ...selected.rect, x: selected.rect.x + 10 } : undefined }] }));
                      setSel(id);
                    }}
                  >
                    ⧉ Dupliquer
                  </button>
                  <button className="btn small danger" onClick={() => removeRegion(selected.id)} data-testid="region-delete">
                    🗑
                  </button>
                </div>
              </div>
            ) : (
              <div className="hint">Clique sur une région du dessin (ou « ▭ Rectangle » pour en ajouter une). Les régions dessinées après recouvrent les précédentes.</div>
            )}
            <h3 className="hint" style={{ margin: '10px 0 4px' }}>Conditions</h3>
            <div className="row">
              <label style={{ width: 80 }}>
                θi (°C)
                <input type="number" value={theta.in} onChange={(e) => setDraft((d) => ({ ...d, theta: { ...theta, in: Number(e.target.value) } }))} />
              </label>
              <label style={{ width: 80 }}>
                θe (°C)
                <input type="number" value={theta.out} onChange={(e) => setDraft((d) => ({ ...d, theta: { ...theta, out: Number(e.target.value) } }))} />
              </label>
              <label style={{ width: 90 }}>
                HR int. (%)
                <input type="number" value={Math.round((theta.rh ?? 0.6) * 100)} onChange={(e) => setDraft((d) => ({ ...d, theta: { ...theta, rh: Number(e.target.value) / 100 } }))} />
              </label>
            </div>
            <div className="hint" style={{ marginTop: 4 }}>
              Le calcul se fait pour 1 K ; ces températures servent à l’affichage et au contrôle de condensation. Point intérieur ({draft.seeds.in.join(' ; ')}) et extérieur ({draft.seeds.out.join(' ; ')}) mm.
            </div>
          </div>
          <div>
            <h3 className="hint" style={{ marginBottom: 4 }}>{draft.kind === 'period' ? 'Période' : 'Parois de part et d’autre (ψ = L2D − Σ U·l)'}</h3>
            {draft.kind === 'period' ? (
              <label>
                Entraxe (mm)
                <input type="number" value={draft.periodWidth ?? ''} placeholder="largeur du dessin" onChange={(e) => setDraft((d) => ({ ...d, periodWidth: e.target.value === '' ? undefined : Number(e.target.value) }))} />
              </label>
            ) : (
              <>
                {draft.flanks.map((f, i) => {
                  const setF = (patch: Partial<DetailFlank>) => setDraft((d) => ({ ...d, flanks: d.flanks.map((g, j) => (j === i ? { ...g, ...patch } : g)) }));
                  return (
                    <div key={i} style={{ border: '1px solid var(--border)', borderRadius: 6, padding: 6, marginBottom: 6 }} data-testid={`flank-${i}`}>
                      <div className="row">
                        <input type="text" value={f.name} onChange={(e) => setF({ name: e.target.value })} style={{ flex: 1 }} />
                        <button className="btn small ghost" onClick={() => setDraft((d) => ({ ...d, flanks: d.flanks.filter((_, j) => j !== i) }))}>
                          ✕
                        </button>
                      </div>
                      <div className="row" style={{ marginTop: 4 }}>
                        <label style={{ width: 90 }}>
                          U (W/m²K)
                          <input type="number" step={0.001} value={f.U ?? ''} placeholder={f.construction ? fmtNumber(flankU(f) ?? NaN, 3) : ''} onChange={(e) => setF({ U: e.target.value === '' ? undefined : Number(e.target.value) })} />
                        </label>
                        <label style={{ flex: 1, minWidth: 150 }}>
                          ou paroi type
                          <select value={f.construction ?? ''} onChange={(e) => setF({ construction: e.target.value || undefined, U: undefined })}>
                            <option value="">—</option>
                            {[...lib.constructions.values()].map((c) => (
                              <option key={c.key} value={c.key}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className="row" style={{ marginTop: 4 }}>
                        <label style={{ width: 120 }}>
                          longueur ext. (mm)
                          <input type="number" value={f.lengthExt} onChange={(e) => setF({ lengthExt: Number(e.target.value) })} />
                        </label>
                        <label style={{ width: 120 }}>
                          longueur int. (mm)
                          <input type="number" value={f.lengthInt ?? ''} onChange={(e) => setF({ lengthInt: e.target.value === '' ? undefined : Number(e.target.value) })} />
                        </label>
                      </div>
                    </div>
                  );
                })}
                <button className="btn small" onClick={() => setDraft((d) => ({ ...d, flanks: [...d.flanks, { name: 'Paroi', lengthExt: 1000 }] }))}>
                  ＋ Paroi
                </button>
                <div className="hint" style={{ marginTop: 4 }}>
                  Longueurs mesurées jusqu’aux coupures du dessin : extérieures (convention retenue) depuis l’arête extérieure, intérieures depuis la face intérieure.
                </div>
              </>
            )}
          </div>
        </div>
        {footer}
      </div>
    </div>
  );
}

function DetailResults({ r, draft, dew, condensation, elapsed }: { r: DetailResult; draft: DetailSpec; dew?: number; condensation: boolean; elapsed: number }) {
  const theta = draft.theta ?? { in: 20, out: -10, rh: 0.6 };
  return (
    <div style={{ marginTop: 10 }} data-testid="detail-results">
      {r.missing.length > 0 && <div className="warning blocking">⛔ {r.missing.join(' ; ')}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8, marginTop: 6 }}>
        {draft.kind === 'period' ? (
          <div className="stat" data-testid="detail-ueq">
            <div className="v" style={{ fontSize: 22 }}>{r.Ueq !== undefined ? fmtNumber(r.Ueq, 3) : '—'}</div>
            <div className="l">U équivalent (W/m²K), entraxe {fmtNumber(r.periodWidth ?? 0, 0)} mm</div>
          </div>
        ) : (
          <>
            <div className="stat" data-testid="detail-psi">
              <div className="v" style={{ fontSize: 22 }}>{r.psiE !== undefined ? fmtNumber(r.psiE, 3) : '—'}</div>
              <div className="l">ψ dimensions extérieures (W/mK)</div>
            </div>
            <div className="stat">
              <div className="v">{r.psiI !== undefined ? fmtNumber(r.psiI, 3) : '—'}</div>
              <div className="l">ψ dimensions intérieures (W/mK)</div>
            </div>
          </>
        )}
        <div className="stat">
          <div className="v">{Number.isFinite(r.L2D) ? fmtNumber(r.L2D, 3) : '—'}</div>
          <div className="l">L2D (W/mK)</div>
        </div>
        <div className={`stat ${condensation ? 'bad' : ''}`} data-testid="detail-frsi">
          <div className="v">{r.fRsi !== undefined ? fmtNumber(r.fRsi, 2) : '—'}</div>
          <div className="l">
            fRsi (Rsi 0,25) · θsi min {r.thetaSiMin !== undefined ? fmtNumber(r.thetaSiMin, 1) : '—'} °C
            {dew !== undefined && ` · rosée ${fmtNumber(dew, 1)} °C à ${Math.round((theta.rh ?? 0) * 100)} %`}
          </div>
        </div>
      </div>
      {condensation && (
        <div className="warning blocking" style={{ marginTop: 6 }}>
          ❄ Surface intérieure sous le point de rosée à {fmtNumber(theta.out, 0)} °C dehors : risque de condensation et de gouttes à cet endroit.
        </div>
      )}
      {r.warnings.map((w) => (
        <div key={w} className="warning" style={{ marginTop: 4 }}>
          ⚠ {w}
        </div>
      ))}
      <div className="hint" style={{ marginTop: 4 }}>
        {r.cells.toLocaleString('fr-FR')} cellules · {r.iterations} itérations · bilan {fmtNumber(r.balance * 100, 6)} % · {fmtNumber(elapsed / 1000, 1)} s
        {r.cavities.length > 0 && ` · ${r.cavities.length} cavité(s) fermée(s) : λ éq. ${r.cavities.map((c) => fmtNumber(c.lambda, 3)).join(', ')} (EN ISO 6946 annexe D)`}
        {r.fRsiCalc !== undefined && ` · fRsi au Rsi du calcul ${fmtNumber(r.fRsiCalc, 2)}`}
      </div>
      <Records records={r.records} />
    </div>
  );
}
