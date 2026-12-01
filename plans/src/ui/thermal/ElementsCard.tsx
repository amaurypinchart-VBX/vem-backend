// Étape 2 « 📍 Pieds et traversées » : ponts ponctuels saisis (pieds sous la rive basse, gaines / tuyaux / fixations /
// réservations à travers un mur, la toiture ou le plancher) ; χ calculé en 3D avec la construction de l'étude
// (core/pointElements.ts), compté dans H_T. La géométrie est celle saisie ici — rien n'est inventé.
import type { StudyResult, ThermalStudySettings } from '../../thermal/core/study';
import type { PointElement } from '../../thermal/core/pointElements';
import { FEET_PER_BOX, FOOT_OFFSET, FOOT_RECEPTION } from '../../thermal/core/pointElements';
import type { ThermalLibrary } from '../../thermal/library/merge';
import { fmtNumber } from '../../thermal/core/units';

/** Matériaux proposés pour un élément (métaux, plastiques, bois, autres) — ceux de la bibliothèque. */
const FAMILIES = new Set(['steel', 'aluminium', 'stainless', 'polymer', 'timber', 'other', 'concrete']);

const n2 = (v: number | undefined, d: number) => (v === undefined || !Number.isFinite(v) ? '—' : fmtNumber(v, d));

export function ElementsCard({ settings, set, result, lib }: { settings: ThermalStudySettings; set: (f: (s: ThermalStudySettings) => ThermalStudySettings) => void; result: StudyResult | null; lib: ThermalLibrary }) {
  const list = settings.pointElements ?? [];
  const mats = [...lib.materials.values()].filter((m) => FAMILIES.has(m.family) && m.lambda && m.key !== 'AIR');
  const upd = (id: string, patch: Partial<PointElement>) => set((s) => ({ ...s, pointElements: (s.pointElements ?? []).map((e) => (e.id === id ? { ...e, ...patch } : e)) }));
  const add = (kind: PointElement['kind']) =>
    set((s) => {
      const id = `${kind}-${Date.now().toString(36)}`;
      const el: PointElement =
        kind === 'foot'
          ? { id, name: 'Pieds', kind, material: 'ACIER', shape: 'rect', out: 0 }
          : { id, name: 'Traversée', kind, element: 'wall', material: 'ACIER', shape: 'round', out: 50, in: 0, count: 1 };
      return { ...s, pointElements: [...(s.pointElements ?? []), el] };
    });
  const del = (id: string) =>
    set((s) => {
      const next = (s.pointElements ?? []).filter((e) => e.id !== id);
      return { ...s, pointElements: next.length ? next : undefined };
    });
  const res = new Map((result?.elements ?? []).map((e) => [e.id, e]));
  const num = (v: number | undefined, on: (n: number | undefined) => void, testid: string, w = 62, placeholder = '') => (
    <input type="number" min={0} style={{ width: w }} value={v ?? ''} placeholder={placeholder} onChange={(e) => on(e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)))} data-testid={testid} />
  );
  return (
    <div className="card" data-testid="elements-card">
      <div className="card-head">
        <h2>📍 Pieds et traversées</h2>
        <div style={{ flex: 1 }} />
        <button className="btn small" onClick={() => add('foot')} data-testid="element-add-foot">
          ＋ Pieds
        </button>
        <button className="btn small" onClick={() => add('through')} data-testid="element-add-through">
          ＋ Traversée (gaine, tuyau, fixation…)
        </button>
      </div>
      <div className="card-body">
        {!list.length && (
          <div className="hint">
            Ponts ponctuels qu’on ajoute à la main : les pieds sous la rive basse, et ce qui traverse un mur, la toiture ou le plancher (gaine, tuyau d’airco, fixation, réservation…). Chacun est calculé en 3D avec la construction de l’étude (χ, EN ISO 10211) et compté dans
            le bilan.
          </div>
        )}
        {list.length > 0 && (
          <table className="list" data-testid="elements-table">
            <thead>
              <tr>
                <th>Nom</th>
                <th>Où</th>
                <th>Matériau</th>
                <th>Section (mm)</th>
                <th>Tube : paroi (mm)</th>
                <th>Dépasse (mm)</th>
                <th style={{ textAlign: 'right' }}>Nombre</th>
                <th style={{ textAlign: 'right' }}>χ (W/K)</th>
                <th style={{ textAlign: 'right' }}>H (W/K)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((e) => {
                const r = res.get(e.id);
                return (
                  <tr key={e.id} data-testid={`element-${e.id}`}>
                    <td>
                      <input value={e.name} style={{ width: 130 }} onChange={(ev) => upd(e.id, { name: ev.target.value })} data-testid={`element-${e.id}-name`} />
                    </td>
                    <td>
                      {e.kind === 'foot' ? (
                        <span className="hint">sous la rive basse, à {num(e.offset, (v) => upd(e.id, { offset: v }), `element-${e.id}-offset`, 52, String(FOOT_OFFSET))} mm de la façade</span>
                      ) : (
                        <select value={e.element ?? 'wall'} onChange={(ev) => upd(e.id, { element: ev.target.value as PointElement['element'] })} data-testid={`element-${e.id}-element`}>
                          <option value="wall">à travers un mur</option>
                          <option value="roof">à travers la toiture</option>
                          <option value="floor">à travers le plancher</option>
                        </select>
                      )}
                    </td>
                    <td>
                      <select value={e.material} onChange={(ev) => upd(e.id, { material: ev.target.value })} data-testid={`element-${e.id}-material`}>
                        {mats.map((m) => (
                          <option key={m.key} value={m.key}>
                            {m.name.fr} (λ {fmtNumber(m.lambda as number, m.lambda && m.lambda < 1 ? 2 : 0)})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select value={e.shape} onChange={(ev) => upd(e.id, { shape: ev.target.value as PointElement['shape'] })} data-testid={`element-${e.id}-shape`}>
                        <option value="round">rond Ø</option>
                        <option value="rect">rectangle</option>
                      </select>{' '}
                      {e.shape === 'round' ? (
                        num(e.d, (v) => upd(e.id, { d: v }), `element-${e.id}-d`, 58, 'Ø')
                      ) : (
                        <>
                          {num(e.w, (v) => upd(e.id, { w: v }), `element-${e.id}-w`, 52)} × {num(e.h, (v) => upd(e.id, { h: v }), `element-${e.id}-h`, 52)}
                        </>
                      )}
                    </td>
                    <td>{num(e.t, (v) => upd(e.id, { t: v || undefined }), `element-${e.id}-t`, 52, 'plein')}</td>
                    <td>
                      {e.kind === 'foot' ? (
                        <span className="hint">hauteur {num(e.out || undefined, (v) => upd(e.id, { out: v ?? 0 }), `element-${e.id}-out`, 56)}</span>
                      ) : (
                        <span className="hint">
                          dehors {num(e.out, (v) => upd(e.id, { out: v ?? 0 }), `element-${e.id}-out`, 52)} dedans {num(e.in, (v) => upd(e.id, { in: v ?? 0 }), `element-${e.id}-in`, 52)}
                        </span>
                      )}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {num(e.count, (v) => upd(e.id, { count: v }), `element-${e.id}-count`, 52, e.kind === 'foot' ? 'auto' : '')}
                      {e.kind === 'foot' && e.count === undefined && r && <div className="hint">{r.count} (6 / box au sol)</div>}
                    </td>
                    <td style={{ textAlign: 'right' }} data-testid={`element-${e.id}-chi`}>
                      {r?.missing.length ? <span className="hint" style={{ color: '#b45309' }}>à saisir : {r.missing.join(', ')}</span> : n2(r?.chi, 4)}
                    </td>
                    <td style={{ textAlign: 'right' }}>{n2(r?.H, 2)}</td>
                    <td>
                      <button className="btn small" onClick={() => del(e.id)} title="Retirer" data-testid={`element-${e.id}-del`}>
                        ✕
                      </button>
                    </td>
                  </tr>
                );
              })}
              {result?.Helements !== undefined && (
                <tr>
                  <td colSpan={8}>
                    <b>Total pieds et traversées</b> <span className="hint">(compté dans H_T)</span>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <b>{n2(result.Helements, 2)}</b>
                  </td>
                  <td />
                </tr>
              )}
            </tbody>
          </table>
        )}
        {list.length > 0 && result && !result.elements && <div className="hint">Calcul 3D en cours…</div>}
        <div className="hint" style={{ marginTop: 6 }}>
          Traversée : la partie courante de la paroi (entre deux montants / solives) sur 1 m, l’élément au milieu à travers toute l’épaisseur. Pied : la rive basse sur 1 m, la réception de pied ({FOOT_RECEPTION.b} × {FOOT_RECEPTION.t} mm, bibliothèque
          structure) de la façade au pied, et le pied dessous ; nombre par défaut {FEET_PER_BOX} par box posée au sol (4 angles + milieu des grands côtés). Un rond est pris comme un carré de même section ; un tube a son vide intérieur fermé.
          χ = flux avec l’élément − flux sans, même modèle 3D.
        </div>
      </div>
    </div>
  );
}
