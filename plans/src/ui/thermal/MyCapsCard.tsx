// Étape 3 « Capots » : capots définis dans l'étude et formes dessinées (A. Pinchart 01.12.2026 : « cet outil devrait me
// permettre de dessiner des capots ou autre qui seraient appliqués à tout le projet aux mêmes endroits et qui
// reprendraient le calcul, donc pouvoir ajouter mais enlever, savoir l'épaisseur et le produit »).
//  - « Mes capots » : produit de la bibliothèque, épaisseur, côté, recouvrement — proposés partout avec les capots PIR
//    (type entier, endroit par endroit, pose automatique) ;
//  - « Formes dessinées » : rectangles dessinés dans le détail d'un type de jonction (📐), posés sur tous ses endroits.
import { useMemo } from 'react';
import type { Cap, JunctionClass } from '../../thermal/core/presets';
import { JUNCTION_PRESET } from '../../thermal/core/presets';
import type { DetailRegion } from '../../thermal/core/detail';
import type { StudyResult, ThermalStudySettings } from '../../thermal/core/study';
import { BRIDGE_LABEL } from '../../thermal/core/study';
import { capKeyOf, setClassCap } from '../../thermal/core/caps';
import type { ThermalLibrary } from '../../thermal/library/merge';
import { materialLookup } from '../../thermal/library/merge';
import { materialOptions } from './useThermalLibrary';

const SIDES: Array<[Cap['side'], string]> = [
  ['inside', 'intérieur'],
  ['outside', 'extérieur'],
  ['both', 'les deux'],
];

export function MyCapsCard({
  settings,
  set,
  lib,
  result,
  onDetail,
}: {
  settings: ThermalStudySettings;
  set: (f: (s: ThermalStudySettings) => ThermalStudySettings) => void;
  lib: ThermalLibrary;
  result: StudyResult | null;
  onDetail: (cls: JunctionClass, cap: Cap | null) => void;
}) {
  const lookup = useMemo(() => materialLookup(lib), [lib]);
  const options = useMemo(() => materialOptions(lib), [lib]);
  const shapeOptions = useMemo(() => materialOptions(lib, { void: true }), [lib]);
  const caps = settings.customCaps ?? [];
  const classes = (Object.keys(JUNCTION_PRESET) as JunctionClass[]).filter((c) => result?.locations.some((l) => l.cls === c));
  const nameOf = (key: string) => lookup(key)?.name ?? key;
  const lambdaOf = (key: string) => lookup(key)?.lambda;

  /** remplace un capot de l'étude partout où il est posé (type et endroits) */
  const replaceCap = (old: Cap, next: Cap | null) =>
    set((s) => {
      const k = capKeyOf(old);
      const swap = (c: Cap | null | undefined) => (c && (c.id ? c.id === old.id : capKeyOf(c) === k) ? next : c);
      const capsEntries = Object.entries(s.caps).map(([cls, c]) => [cls, swap(c) ?? null]);
      const capsAt = Object.fromEntries(Object.entries(s.capsAt ?? {}).map(([cls, m]) => [cls, Object.fromEntries(Object.entries(m ?? {}).map(([id, c]) => [id, swap(c) ?? null]))]));
      return {
        ...s,
        customCaps: next ? (s.customCaps ?? []).map((c) => (c.id === old.id ? next : c)) : (s.customCaps ?? []).filter((c) => c.id !== old.id),
        caps: Object.fromEntries(capsEntries),
        capsAt,
      };
    });
  const editCap = (c: Cap, patch: Partial<Cap>) => {
    const next = { ...c, ...patch };
    if (patch.material) {
      next.name = nameOf(patch.material);
      next.lambda = lambdaOf(patch.material) ?? c.lambda;
    }
    replaceCap(c, next);
  };
  const addCap = () => {
    const material = 'LAINE-ROCHE-035';
    const has = !!lookup(material);
    const key = has ? material : 'PIR-022';
    const cap: Cap = { id: `c${Date.now().toString(36)}`, t: 60, side: 'inside', overlap: 50, material: key, name: nameOf(key), lambda: lambdaOf(key) ?? 0.035 };
    set((s) => ({ ...s, customCaps: [...(s.customCaps ?? []), cap] }));
  };

  const shapes = settings.shapes ?? {};
  const setShapes = (cls: JunctionClass, list: DetailRegion[]) =>
    set((s) => {
      const next = { ...(s.shapes ?? {}) };
      if (list.length) next[cls] = list;
      else delete next[cls];
      return { ...s, shapes: next };
    });
  const editShape = (cls: JunctionClass, i: number, patch: Partial<DetailRegion>) => setShapes(cls, (shapes[cls] ?? []).map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const shapeClasses = (Object.keys(shapes) as JunctionClass[]).filter((c) => shapes[c]?.length);

  return (
    <div className="card" style={{ marginTop: 12 }} data-testid="my-caps-card">
      <div className="card-head">
        <h2>🧰 Mes capots et formes dessinées (tout le projet)</h2>
      </div>
      <div className="card-body">
        <b>Mes capots</b>
        <div className="hint">Un produit de la bibliothèque, une épaisseur, un côté : le capot est proposé partout (« Capot partout » d’un type, endroit par endroit, pose automatique) et tout est recalculé.</div>
        {caps.length > 0 && (
          <table className="list" style={{ marginTop: 6 }} data-testid="my-caps">
            <thead>
              <tr>
                <th>Produit</th>
                <th>Épaisseur (mm)</th>
                <th>Côté</th>
                <th>Recouvrement (mm)</th>
                <th>λ</th>
                <th>Posé</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {caps.map((c, i) => {
                const used = (result?.locations ?? []).filter((l) => l.cap && (l.cap.id ? l.cap.id === c.id : capKeyOf(l.cap) === capKeyOf(c))).length;
                return (
                  <tr key={c.id ?? i} data-testid={`my-cap-${i}`}>
                    <td>
                      <select value={c.material ?? 'PIR-022'} onChange={(e) => editCap(c, { material: e.target.value.replace(/^[mp]:/, '') })} style={{ maxWidth: 320 }} data-testid={`my-cap-${i}-material`}>
                        {options.map((g) => (
                          <optgroup key={g.label} label={g.label}>
                            {g.items.map((o) => (
                              <option key={o.value} value={o.value.replace(/^[mp]:/, '')}>
                                {o.label}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input type="number" min={0} step={10} style={{ width: 70 }} value={c.t} onChange={(e) => editCap(c, { t: Math.max(0, Number(e.target.value) || 0) })} data-testid={`my-cap-${i}-t`} />
                    </td>
                    <td>
                      <select value={c.side} onChange={(e) => editCap(c, { side: e.target.value as Cap['side'] })} data-testid={`my-cap-${i}-side`}>
                        {SIDES.map(([v, l]) => (
                          <option key={v} value={v}>
                            {l}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input type="number" min={0} step={10} style={{ width: 70 }} value={c.overlap} onChange={(e) => editCap(c, { overlap: Math.max(0, Number(e.target.value) || 0) })} />
                    </td>
                    <td>{String(c.lambda).replace('.', ',')}</td>
                    <td>{used ? `${used} endroit${used > 1 ? 's' : ''}` : '—'}</td>
                    <td>
                      <button
                        className="btn"
                        title="Enlever ce capot (et partout où il est posé)"
                        onClick={() => {
                          if (!used || window.confirm(`Enlever ce capot ? Il est posé à ${used} endroit${used > 1 ? 's' : ''} (ils repassent sans capot).`)) replaceCap(c, null);
                        }}
                        data-testid={`my-cap-${i}-del`}
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="row" style={{ gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
          <button className="btn" onClick={addCap} data-testid="my-cap-add">
            ＋ Ajouter un capot
          </button>
          {caps.length > 0 && classes.length > 0 && (
            <label className="row" style={{ gap: 6, flexWrap: 'nowrap', alignItems: 'center' }}>
              Poser
              <select id="my-cap-pose-cap" defaultValue={caps[caps.length - 1].id} style={{ width: 'auto' }} data-testid="my-cap-pose-cap">
                {caps.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.t} mm ({SIDES.find((x) => x[0] === c.side)?.[1]})
                  </option>
                ))}
              </select>
              <span style={{ whiteSpace: 'nowrap' }}>partout sur</span>
              <select
                style={{ width: 'auto' }}
                value=""
                onChange={(e) => {
                  const cls = e.target.value as JunctionClass;
                  const id = (document.getElementById('my-cap-pose-cap') as HTMLSelectElement | null)?.value;
                  const cap = caps.find((c) => c.id === id);
                  if (cls && cap) set((s) => setClassCap(s, cls, cap));
                }}
                data-testid="my-cap-pose-class"
              >
                <option value="">— choisir un type —</option>
                {classes.map((c) => (
                  <option key={c} value={c}>
                    {BRIDGE_LABEL[c]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <div style={{ marginTop: 14 }}>
          <b>Formes dessinées</b>
          <div className="hint">
            Ouvre le détail d’un type (📐), dessine avec « Rectangle » (capot sur mesure, cale, plaque ; matériau « Vide » pour enlever une pièce) puis « ➕ Garder ces formes » : elles sont posées sur tous les endroits de ce type.
          </div>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
            {classes.map((c) => (
              <button key={c} className="btn" onClick={() => onDetail(c, settings.caps[c] ?? null)} data-testid={`shapes-draw-${c}`}>
                📐 {BRIDGE_LABEL[c]}
              </button>
            ))}
          </div>
          {shapeClasses.length > 0 && (
            <table className="list" style={{ marginTop: 6 }} data-testid="shapes-list">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Forme</th>
                  <th>Produit</th>
                  <th>Largeur × hauteur (mm)</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {shapeClasses.flatMap((cls) =>
                  (shapes[cls] ?? []).map((r, i) => (
                    <tr key={`${cls}-${i}`} data-testid={`shape-${cls}-${i}`}>
                      <td>{BRIDGE_LABEL[cls]}</td>
                      <td>
                        <input style={{ width: 160 }} value={r.name ?? ''} onChange={(e) => editShape(cls, i, { name: e.target.value })} />
                      </td>
                      <td>
                        <select value={r.material} onChange={(e) => editShape(cls, i, { material: e.target.value.replace(/^[mp]:/, ''), lambda: undefined })} data-testid={`shape-${cls}-${i}-material`}>
                          {shapeOptions.map((g) => (
                            <optgroup key={g.label} label={g.label}>
                              {g.items.map((o) => (
                                <option key={o.value} value={o.value.replace(/^[mp]:/, '')}>
                                  {o.label}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                      </td>
                      <td>
                        {r.rect ? (
                          <span className="row" style={{ gap: 4 }}>
                            <input type="number" min={1} style={{ width: 70 }} value={Math.round(r.rect.w * 10) / 10} onChange={(e) => editShape(cls, i, { rect: { ...r.rect!, w: Math.max(1, Number(e.target.value) || 1) } })} data-testid={`shape-${cls}-${i}-w`} />×
                            <input type="number" min={1} style={{ width: 70 }} value={Math.round(r.rect.h * 10) / 10} onChange={(e) => editShape(cls, i, { rect: { ...r.rect!, h: Math.max(1, Number(e.target.value) || 1) } })} data-testid={`shape-${cls}-${i}-h`} />
                          </span>
                        ) : (
                          'polygone'
                        )}
                      </td>
                      <td>
                        <button className="btn" onClick={() => setShapes(cls, (shapes[cls] ?? []).filter((_, j) => j !== i))} data-testid={`shape-${cls}-${i}-del`}>
                          ✕
                        </button>
                      </td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
