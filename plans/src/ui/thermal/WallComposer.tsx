// Paroi des murs dessinée (coupe en plan d'une période des montants) et « 🧱 Composer une paroi » : ossature bois KVH
// ou acier C, isolant entre montants, pare-vapeur, panneaux intérieur / extérieur, pare-pluie, lame d'air ventilée +
// bardage → paroi type utilisée par l'étude (dessinée dans tous les détails des ponts thermiques), mémorisable dans la
// bibliothèque. Aperçu et U (méthode combinée, calcul 2D) recalculés à chaque changement.
import { useMemo, useState } from 'react';
import type { DetailSpec, DetailRegion } from '../../thermal/core/detail';
import { FAMILY_COLOR, VOID, computeDetail } from '../../thermal/core/detail';
import type { Construction } from '../../thermal/core/types';
import type { ThermalLibrary } from '../../thermal/library/merge';
import { materialLookup } from '../../thermal/library/merge';
import type { ViewboxBuild } from '../../thermal/core/presets';
import { BUILD_VIEWBOX, wallBands, wallPeriod } from '../../thermal/core/presets';
import { buildWithWall } from '../../thermal/core/wallDraw';
import type { WallRecipe } from '../../thermal/core/wallRecipe';
import { DEFAULT_RECIPE, SPACINGS, STEEL_STUDS, TIMBER_STUDS, wallFromRecipe } from '../../thermal/core/wallRecipe';
import { computeConstruction } from '../../thermal/core/layers';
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
  if (d.vented) rows.push({ name: `Lame d’air fortement ventilée ${d.vented} mm (Rse = Rsi)`, color: '#cbd5e1' });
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
            <rect key={k} x={X(g.rect.x)} y={Y(g.rect.y + g.rect.h)} width={g.rect.w * s} height={Math.max(1, g.rect.h * s)} fill={colorOf(lib, g.material)} fillOpacity={0.6} stroke="#e5e7eb" strokeDasharray="4 3">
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

export function WallComposerDialog({
  lib,
  initial,
  canEdit,
  onClose,
  onUse,
  onMemorize,
}: {
  lib: ThermalLibrary;
  initial?: WallRecipe;
  canEdit: boolean;
  onClose: () => void;
  onUse: (c: Construction) => void;
  onMemorize: (c: Construction) => Promise<void>;
}) {
  const [r, setR] = useState<WallRecipe>(initial ?? DEFAULT_RECIPE);
  const [busy, setBusy] = useState('');
  const set = (patch: Partial<WallRecipe>) => setR((x) => ({ ...x, ...patch }));
  const insulations = [...lib.materials.values()].filter((m) => m.family === 'insulation' && m.lambda);
  const insName = (k: string) => lib.materials.get(k)?.name.fr.replace(/ \(générique.*\)$/, '') ?? k;
  const c = useMemo(() => wallFromRecipe(r, insName), [r, lib]); // eslint-disable-line react-hooks/exhaustive-deps
  const preview = useMemo(() => {
    const libC: ThermalLibrary = { ...lib, constructions: new Map(lib.constructions).set(c.key, c) };
    const b = buildWithWall(BUILD_VIEWBOX, c, libC);
    const spec = wallPeriod(b);
    let d: ReturnType<typeof computeDetail> | null = null;
    try {
      d = computeDetail(spec, materialLookup(libC), { skipCondensation: true });
    } catch {
      d = null;
    }
    return { b, spec, d, one: computeConstruction(c, libC), legend: wallLegend(b, libC) };
  }, [c, lib]);
  const T = preview.b.wall.draw ? wallBands(preview.b.wall.draw).T : 0;
  const studs = r.system === 'steel' ? STEEL_STUDS.map(([w, h, t]) => ({ w, h, t })) : TIMBER_STUDS.map(([w, h]) => ({ w, h, t: undefined as number | undefined }));
  const row = { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' as const, marginTop: 6 };
  const numIn = (v: number, on: (n: number) => void, testid: string, w = 64) => <input type="number" value={v} style={{ width: w }} onChange={(e) => on(Number(e.target.value))} data-testid={testid} />;
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 60, overflow: 'auto', padding: 20 }}>
      <div className="card" style={{ maxWidth: 1050, margin: '0 auto' }} data-testid="wall-composer">
        <div className="card-head">
          <h2>🧱 Composer une paroi</h2>
          <div style={{ flex: 1 }} />
          <button className="btn small" onClick={onClose} data-testid="wall-compose-close">
            ✕
          </button>
        </div>
        <div className="card-body" style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 1fr) minmax(320px, 1.2fr)', gap: 16 }}>
          <div>
            <div style={row}>
              <b>Ossature</b>
              <select value={r.system} onChange={(e) => set({ system: e.target.value as WallRecipe['system'], stud: e.target.value === 'steel' ? { width: 50, depth: 100, wall: 1 } : { width: 60, depth: 140 } })} data-testid="wc-system">
                <option value="timber">Bois (KVH / C24)</option>
                <option value="steel">Acier (montants C)</option>
                <option value="none">Sans ossature (isolant continu)</option>
              </select>
            </div>
            {r.system !== 'none' ? (
              <>
                <div style={row}>
                  Montants
                  <select
                    value={`${r.stud.width}x${r.stud.depth}`}
                    onChange={(e) => {
                      const st = studs.find((x) => `${x.w}x${x.h}` === e.target.value);
                      if (st) set({ stud: { width: st.w, depth: st.h, wall: st.t ?? r.stud.wall } });
                    }}
                    data-testid="wc-stud"
                  >
                    {studs.map((x) => (
                      <option key={`${x.w}x${x.h}`} value={`${x.w}x${x.h}`}>
                        {r.system === 'steel' ? `C ${x.w} × ${x.h} × ${x.t}` : `${x.w} × ${x.h}`}
                      </option>
                    ))}
                    {!studs.some((x) => x.w === r.stud.width && x.h === r.stud.depth) && <option value={`${r.stud.width}x${r.stud.depth}`}>{`${r.stud.width} × ${r.stud.depth} (saisi)`}</option>}
                  </select>
                  ou {numIn(r.stud.width, (w) => set({ stud: { ...r.stud, width: w } }), 'wc-stud-w', 56)} × {numIn(r.stud.depth, (h) => set({ stud: { ...r.stud, depth: h } }), 'wc-stud-d', 56)} mm
                  {r.system === 'steel' && <>tôle {numIn(r.stud.wall ?? 1, (t) => set({ stud: { ...r.stud, wall: t } }), 'wc-stud-t', 50)} mm</>}
                </div>
                <div style={row}>
                  Entraxe
                  <select value={SPACINGS.includes(r.spacing) ? r.spacing : ''} onChange={(e) => set({ spacing: Number(e.target.value) })} data-testid="wc-spacing">
                    {SPACINGS.map((e) => (
                      <option key={e} value={e}>
                        {e} mm
                      </option>
                    ))}
                    {!SPACINGS.includes(r.spacing) && <option value="">{r.spacing} mm (saisi)</option>}
                  </select>
                  ou {numIn(r.spacing, (v) => set({ spacing: v }), 'wc-spacing-mm', 70)} mm
                </div>
              </>
            ) : (
              <div style={row}>Épaisseur d’isolant {numIn(r.insT ?? 100, (t) => set({ insT: t }), 'wc-ins-t')} mm</div>
            )}
            <div style={row}>
              Isolant {r.system !== 'none' ? 'entre les montants' : ''}
              <select value={r.insulation} onChange={(e) => set({ insulation: e.target.value })} data-testid="wc-insulation">
                {insulations.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.name.fr} {m.status === 'known' ? '' : '(à vérifier)'}
                  </option>
                ))}
              </select>
            </div>
            <div style={{ ...row, marginTop: 12 }}>
              <b>Côté intérieur</b>
            </div>
            <div style={row}>
              Panneau
              <select value={r.inner} onChange={(e) => set({ inner: e.target.value as WallRecipe['inner'] })} data-testid="wc-inner">
                <option value="none">aucun</option>
                <option value="osb">OSB 15</option>
                <option value="platre">plaque de plâtre 12,5</option>
                <option value="osb-platre">OSB 15 + plaque de plâtre 12,5</option>
                <option value="contreplaque">contreplaqué 18</option>
              </select>
              <label>
                <input type="checkbox" checked={r.vapour} onChange={(e) => set({ vapour: e.target.checked })} data-testid="wc-vapour" /> pare-vapeur
              </label>
            </div>
            <div style={{ ...row, marginTop: 12 }}>
              <b>Côté extérieur</b>
            </div>
            <div style={row}>
              Panneau
              <select value={r.outer} onChange={(e) => set({ outer: e.target.value as WallRecipe['outer'] })} data-testid="wc-outer">
                <option value="none">aucun</option>
                <option value="fibre-bois">fibre de bois (isolant)</option>
                <option value="osb">OSB 12</option>
                <option value="contreplaque">contreplaqué 15</option>
              </select>
              {r.outer === 'fibre-bois' && <>{numIn(r.outerT ?? 60, (t) => set({ outerT: t }), 'wc-outer-t', 56)} mm</>}
              <label>
                <input type="checkbox" checked={r.breather} onChange={(e) => set({ breather: e.target.checked })} data-testid="wc-breather" /> pare-pluie
              </label>
            </div>
            <div style={row}>
              Lame d’air ventilée {numIn(r.vented, (v) => set({ vented: Math.max(0, v) }), 'wc-vented', 56)} mm
              {r.vented > 0 && (
                <select value={r.cladding} onChange={(e) => set({ cladding: e.target.value as WallRecipe['cladding'] })} data-testid="wc-cladding">
                  <option value="bois">bardage bois 20</option>
                  <option value="tole">bardage tôle</option>
                  <option value="fibre-ciment">bardage fibre-ciment 8</option>
                </select>
              )}
            </div>
            <div style={{ ...row, marginTop: 12 }}>
              Nom
              <input value={r.name ?? c.name} onChange={(e) => set({ name: e.target.value })} style={{ flex: 1, minWidth: 220 }} data-testid="wc-name" />
            </div>
            <div className="hint" style={{ marginTop: 8 }}>
              La paroi est posée dans le plan de l’ossature Viewbox, au nu extérieur des poteaux ; plus épaisse que les poteaux, elle passe derrière eux. Lame d’air ventilée et bardage sont dessinés mais pas calculés (Rse = Rsi,
              EN ISO 6946 § 6.9.4).
            </div>
          </div>
          <div>
            <WallSection spec={preview.spec} lib={lib} legend={preview.legend} height={190} testid="wc-preview" />
            <div style={{ marginTop: 8, fontSize: 13 }} data-testid="wc-result">
              <div>
                Épaisseur calculée <b>{fmtNumber(T, 0)} mm</b> (sans lame d’air ni bardage)
              </div>
              <div>
                U avec les montants (calcul 2D) : <b data-testid="wc-u2d">{preview.d?.Ueq !== undefined ? fmtNumber(preview.d.Ueq, 3) : '—'}</b> W/m²K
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
            <div className="row" style={{ marginTop: 12, gap: 8, flexWrap: 'wrap' }}>
              <button className="btn primary" onClick={() => onUse(c)} data-testid="wc-use">
                Utiliser pour les murs de l’étude
              </button>
              {canEdit && (
                <button
                  className="btn"
                  disabled={!!busy}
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
