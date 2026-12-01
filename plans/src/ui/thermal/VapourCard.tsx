// Étape 2 « 💧 Condensation dans les parois » (T11, EN ISO 13788 § 7, Glaser) : murs, toiture, plancher ; diagramme
// température / pression de saturation / pression de vapeur dans l'épaisseur, plans de condensation, sd manquants à
// saisir (fiche du produit), climat mensuel du lieu pour le calcul mois par mois — cherché automatiquement quand le lieu
// change (NASA POWER, lieu par OpenStreetMap ; pas d'IA) ou saisi à la main.
import { useState } from 'react';
import type { StudyResult, ThermalStudySettings } from '../../thermal/core/study';
import type { VapourCheck } from '../../thermal/core/vapour';
import type { Climate } from '../../thermal/core/zones';
import { coldestMonth, monthsComplete, monthsTyped } from '../../thermal/core/climateSearch';
import { fmtNumber } from '../../thermal/core/units';

/** Recherche du climat mensuel du lieu (écran). */
export interface ClimateSearchState {
  status: 'idle' | 'busy' | 'done' | 'error';
  place?: string;
  found?: string;
  message?: string;
}

/** Ligne d'état de la recherche du climat mensuel (étape 1 et carte « Condensation »). */
export function ClimateSearchLine({ climate, search }: { climate: Climate; search: ClimateSearchState }) {
  const a = climate.monthsAuto;
  let text = '';
  let color = '#64748b';
  if (search.status === 'busy') text = `🔎 Climat mensuel : recherche pour « ${search.place} »…`;
  else if (search.status === 'error') {
    text = `⚠ Climat mensuel non trouvé pour « ${search.place} » : ${search.message ?? 'erreur'} — saisir les mois à la main, ou préciser le lieu (ville, pays)`;
    color = '#b45309';
  } else if (a && monthsComplete(climate))
    text = `✔ Climat mensuel trouvé pour « ${a.place} »${a.found ? ` (${a.found.split(',').slice(0, 2).join(',')})` : ''} : NASA POWER${a.period ? ` ${a.period}` : ''}, point ${a.lat.toFixed(2)} / ${a.lon.toFixed(2)}${a.elevation !== undefined ? `, maille à ≈ ${a.elevation} m` : ''} — moyennes de maille, à vérifier`;
  else if (monthsTyped(climate)) text = 'Climat mensuel saisi à la main (pas remplacé quand le lieu change)';
  if (!text) return null;
  return (
    <div className="hint" style={{ marginTop: 4, color }} data-testid="climate-search-status">
      {text}
    </div>
  );
}

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const ELEMENT = { wall: 'Murs', roof: 'Toiture', floor: 'Plancher' } as const;

/** Diagramme de Glaser dans l'épaisseur (x = mm depuis l'intérieur) : psat (rouge), pression de vapeur (bleu), θ (gris). */
export function GlaserDiagram({ v, width = 300, height = 150 }: { v: VapourCheck; width?: number; height?: number }) {
  const pts = v.result.points;
  if (pts.length < 2 || pts.some((p) => !Number.isFinite(p.p))) return null;
  const X0 = 34;
  const W = width - X0 - 8;
  const H = height - 26;
  const xMax = pts[pts.length - 1].x || 1;
  const pMax = Math.max(...pts.map((p) => Math.max(p.psat, p.p)), v.result.pi) * 1.05;
  const X = (x: number) => X0 + (x / xMax) * W;
  const Y = (p: number) => 8 + H - (p / pMax) * H;
  // traits des couches
  let x = 0;
  const edges = v.layers.map((l) => (x += l.d));
  const line = (f: (p: (typeof pts)[number]) => number) => pts.map((p) => `${X(p.x).toFixed(1)},${Y(f(p)).toFixed(1)}`).join(' ');
  return (
    <svg width={width} height={height} style={{ background: '#fff', borderRadius: 4 }} data-testid={`glaser-${v.element}`}>
      {[0, ...edges].map((e, i) => (
        <line key={i} x1={X(e)} y1={8} x2={X(e)} y2={8 + H} stroke="#cbd5e1" strokeWidth={1} />
      ))}
      <polyline points={line((p) => p.psat)} fill="none" stroke="#dc2626" strokeWidth={1.6} />
      <polyline points={line((p) => p.p)} fill="none" stroke="#2563eb" strokeWidth={1.6} />
      {v.result.planes.map((pl) => (
        <circle key={pl.index} cx={X(pts[pl.index].x)} cy={Y(pts[pl.index].psat)} r={4} fill="#2563eb" stroke="#fff" />
      ))}
      <text x={2} y={14} fontSize={9} fill="#64748b">
        {fmtNumber(pMax, 0)} Pa
      </text>
      <text x={X0} y={height - 4} fontSize={9} fill="#b91c1c">
        intérieur
      </text>
      <text x={X0 + W} y={height - 4} fontSize={9} fill="#1d4ed8" textAnchor="end">
        extérieur
      </text>
      <text x={X0 + W / 2} y={height - 4} fontSize={9} fill="#64748b" textAnchor="middle">
        — psat · — pression de vapeur
      </text>
    </svg>
  );
}

function status(v: VapourCheck): { text: string; cls: 'ok' | 'ko' | 'warn' } {
  if (v.result.missing.length) return { text: 'donnée manquante', cls: 'warn' };
  if (v.result.sealed) return { text: 'étanche : pas de diffusion', cls: 'ok' };
  if (v.monthly && !v.monthly.none) return v.monthly.dries ? { text: `condense en hiver, sèche (max ${fmtNumber(v.monthly.max, 0)} g/m²)`, cls: 'warn' } : { text: `ne sèche pas (${fmtNumber(v.monthly.left, 0)} g/m² restent)`, cls: 'ko' };
  if (v.monthly?.none) return { text: 'pas de condensation (mois par mois)', cls: 'ok' };
  if (v.result.planes.length) return { text: `condensation ${fmtNumber(v.result.perDay, 1)} g/m² par jour`, cls: 'ko' };
  return { text: v.result.barrier ? 'pas de condensation (couche étanche côté intérieur)' : 'pas de condensation', cls: 'ok' };
}

export function VapourCard({
  settings,
  set,
  result,
  search = { status: 'idle' },
  onSearch,
}: {
  settings: ThermalStudySettings;
  set: (f: (s: ThermalStudySettings) => ThermalStudySettings) => void;
  result: StudyResult | null;
  search?: ClimateSearchState;
  onSearch?: (force: boolean) => void;
}) {
  const [monthsOpen, setMonthsOpen] = useState(!!settings.climate.months);
  const checks = result?.vapour ?? [];
  const c = settings.climate;
  const months = c.months ?? MONTHS.map(() => ({ theta: NaN, rh: NaN }));
  const setMonth = (i: number, patch: Partial<{ theta: number; rh: number }>) =>
    set((s) => {
      const cur = s.climate.months ?? MONTHS.map(() => ({ theta: NaN, rh: NaN }));
      const next = cur.map((m, k) => (k === i ? { ...m, ...patch } : m));
      const full = next.every((m) => Number.isFinite(m.theta) && Number.isFinite(m.rh));
      // une valeur changée à la main : les mois ne viennent plus de la recherche (et ne seront plus remplacés)
      const { monthsAuto: _auto, ...rest } = s.climate;
      void _auto;
      return { ...s, climate: { ...rest, months: full || next.some((m) => Number.isFinite(m.theta) || Number.isFinite(m.rh)) ? next : undefined, ...(s.climate.monthsAuto ? { monthsSource: `${s.climate.monthsSource ?? ''} — modifié à la main` } : {}) } };
    });
  const full = monthsComplete(c);
  const room = checks[0]?.room;
  const cold = coldestMonth(c);
  const search1 = () => {
    if (monthsTyped(c) && !window.confirm(`Remplacer les mois saisis par le climat trouvé pour « ${c.place} » ?`)) return;
    onSearch?.(true);
  };
  return (
    <div className="card" data-testid="vapour-card">
      <div className="card-head">
        <h2>💧 Condensation dans les parois</h2>
        <div style={{ flex: 1 }} />
        <span className="hint">Glaser, EN ISO 13788 § 7</span>
      </div>
      <div className="card-body">
        <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
          <span className="hint">
            Local le plus humide : {room ? `${room.label}, ${fmtNumber(room.theta, 0)} °C / ${fmtNumber(room.rh * 100, 0)} %` : '—'} · extérieur {fmtNumber(c.thetaE, 0)} °C /
          </span>
          <label className="row" style={{ gap: 4 }}>
            <input type="number" min={0} max={100} step={1} style={{ width: 60 }} value={Math.round(c.rhE * 100)} onChange={(e) => set((s) => ({ ...s, climate: { ...s.climate, rhE: Math.min(1, Math.max(0, Number(e.target.value) / 100)) } }))} data-testid="vapour-rhe" />%
          </label>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12, marginTop: 8 }}>
          {checks.map((v) => {
            const st = status(v);
            return (
              <div key={v.element} data-testid={`vapour-${v.element}`}>
                <b>{ELEMENT[v.element]}</b> <span className={`badge ${st.cls}`}>{st.text}</span>
                <div className="hint" style={{ marginTop: 2 }}>
                  {v.layers.map((l) => l.name).join(' · ')}
                </div>
                {!v.result.missing.length && !v.result.sealed && <GlaserDiagram v={v} />}
                {v.result.planes.map((pl) => (
                  <div key={pl.index} className="hint">
                    Condensation {pl.name} : {fmtNumber(pl.rate * 86400 * 1000, 1)} g/m² par jour à {fmtNumber(v.thetaE, 0)} °C (θ {fmtNumber(v.result.points[pl.index].theta, 1)} °C à cet endroit)
                  </div>
                ))}
                {v.monthly && !v.monthly.none && (
                  <div className="hint">
                    Mois par mois : jusqu’à {fmtNumber(v.monthly.max, 0)} g/m² ({MONTHS[v.monthly.maxMonth]}, {v.monthly.maxPlane}) — {v.monthly.dries ? 'tout sèche dans l’année' : `${fmtNumber(v.monthly.left, 0)} g/m² restent après un an`}
                  </div>
                )}
                {v.layers
                  .filter((l) => !l.tight && l.sd === undefined && l.key)
                  .map((l) => (
                    <label key={l.key} className="row" style={{ gap: 6, marginTop: 4 }}>
                      sd de « {l.name} » (fiche du produit)
                      <input
                        type="number"
                        min={0}
                        step={0.01}
                        style={{ width: 80 }}
                        value={settings.vapourSd?.[l.key as string] ?? ''}
                        placeholder="m"
                        onChange={(e) => {
                          const v = e.target.value === '' ? undefined : Math.max(0, Number(e.target.value));
                          set((s) => {
                            const sd = { ...(s.vapourSd ?? {}) };
                            if (v === undefined) delete sd[l.key as string];
                            else sd[l.key as string] = v;
                            return { ...s, vapourSd: Object.keys(sd).length ? sd : undefined };
                          });
                        }}
                        data-testid={`vapour-sd-${l.key}`}
                      />
                      m
                    </label>
                  ))}
              </div>
            );
          })}
        </div>
        <div style={{ marginTop: 10 }}>
          <button className="btn small" onClick={() => setMonthsOpen(!monthsOpen)} data-testid="vapour-months-toggle">
            {monthsOpen ? '▾' : '▸'} Climat mensuel du lieu (calcul mois par mois){full ? ' ✔' : ''}
          </button>
          {onSearch && (
            <button className="btn small" style={{ marginLeft: 8 }} disabled={search.status === 'busy' || !c.place.trim()} onClick={search1} data-testid="climate-search">
              {search.status === 'busy' ? '🔎 Recherche…' : `🔎 Chercher le climat de « ${c.place.trim() || '—'} »`}
            </button>
          )}
          <ClimateSearchLine climate={c} search={search} />
          {monthsOpen && (
            <div style={{ marginTop: 6 }} data-testid="vapour-months">
              <div className="hint">
                Températures moyennes et humidités relatives de chaque mois : cherchées automatiquement quand le lieu change (NASA POWER, moyennes 2001–2020 d’une maille d’environ 50 km, lieu trouvé par OpenStreetMap — pas d’IA), ou saisies depuis une source (MétéoSuisse, SIA 2028, station la plus proche…) ; une valeur changée à la main n’est plus remplacée. Le calcul mois par mois se fait quand les 12 mois sont remplis.
              </div>
              <table className="list" style={{ marginTop: 4 }}>
                <thead>
                  <tr>
                    <th>Mois</th>
                    <th>θe moyenne (°C)</th>
                    <th>HR extérieure (%)</th>
                  </tr>
                </thead>
                <tbody>
                  {MONTHS.map((m, i) => (
                    <tr key={m}>
                      <td>{m}</td>
                      <td>
                        <input type="number" step={0.1} style={{ width: 80 }} value={Number.isFinite(months[i]?.theta) ? months[i].theta : ''} onChange={(e) => setMonth(i, { theta: e.target.value === '' ? NaN : Number(e.target.value) })} data-testid={`month-${i}-t`} />
                      </td>
                      <td>
                        <input type="number" step={1} min={0} max={100} style={{ width: 80 }} value={Number.isFinite(months[i]?.rh) ? Math.round(months[i].rh * 100) : ''} onChange={(e) => setMonth(i, { rh: e.target.value === '' ? NaN : Math.min(1, Math.max(0, Number(e.target.value) / 100)) })} data-testid={`month-${i}-rh`} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <label className="row" style={{ gap: 6, marginTop: 4 }}>
                Source
                <input type="text" style={{ flex: 1 }} value={c.monthsSource ?? ''} onChange={(e) => set((s) => ({ ...s, climate: { ...s.climate, monthsSource: e.target.value || undefined } }))} placeholder="ex. MétéoSuisse, normes 1991–2020, Berne-Zollikofen" data-testid="vapour-months-source" />
              </label>
              {cold && Math.abs((c.thetaEMould ?? c.thetaE) - cold.theta) >= 0.05 && (
                <button
                  className="btn small"
                  style={{ marginTop: 4 }}
                  onClick={() => set((s) => ({ ...s, climate: { ...s.climate, thetaEMould: cold.theta, source: `${s.climate.source} ; mois le plus froid ${fmtNumber(cold.theta, 1)} °C (${MONTHS[cold.month]}) repris du climat mensuel` } }))}
                  data-testid="months-mould"
                >
                  ↳ Moisissure : prendre le mois le plus froid ({MONTHS[cold.month]}, {fmtNumber(cold.theta, 1)} °C) au lieu de {fmtNumber(c.thetaEMould ?? c.thetaE, 1)} °C
                </button>
              )}
            </div>
          )}
        </div>
        <div className="hint" style={{ marginTop: 8 }}>
          Murs au droit de l’isolant (entre les montants) ; ce qui est au-delà d’une lame d’air ventilée n’est pas compté. Une peau métallique (panneau sandwich, tôle) arrête la vapeur, un PIR à parement aluminium aussi (joints fermés au ruban aluminium) : le PIR générique (μ 60) laisse passer la vapeur — préciser le produit réel change le résultat. μ des matériaux génériques à vérifier ; sd des membranes : fiche du produit.
        </div>
      </div>
    </div>
  );
}
