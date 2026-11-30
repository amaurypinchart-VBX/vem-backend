// Réglages › Bibliothèque thermique › Parois types : constructeur de paroi (couches de l'intérieur vers l'extérieur,
// ossature, fixations) avec R, R_T et U en direct, méthode utilisée (homogène, combinée, calcul 2D d'une période),
// objectif et verdict, formules. Enregistrement dans la bibliothèque partagée (éditeurs).
import { Fragment, useDeferredValue, useMemo, useState } from 'react';
import type { Construction, ConstructionLayer, ElementKind, LayerRole } from '../../thermal/core/types';
import { METAL_FAMILIES } from '../../thermal/core/types';
import type { ThermalLibrary } from '../../thermal/library/merge';
import { libKey } from '../../thermal/library/merge';
import { THERMAL_SEED } from '../../thermal/library/seed';
import { computeConstructionFull } from '../../thermal/core/period';
import { constructionEta } from '../../thermal/core/layers';
import type { ConstructionResult } from '../../thermal/core/layers';
import { VERDICT_LABEL, thermalVerdict } from '../../thermal/core/records';
import { FAMILY_COLOR } from '../../thermal/core/detail';
import { fmtNumber } from '../../thermal/core/units';
import type { ThermalLibraryState } from './useThermalLibrary';
import { STATUS_BADGE, materialOptions } from './useThermalLibrary';

const ELEMENT_LABEL: Record<ElementKind, string> = { wall: 'Mur', roof: 'Toiture', floor: 'Plancher', partition: 'Cloison' };
const ROLE_LABEL: Record<LayerRole, string> = {
  insulation: 'isolant',
  structure: 'structure',
  'vapour-barrier': 'pare-vapeur',
  membrane: 'membrane / étanchéité',
  cladding: 'bardage',
  finish: 'finition',
  air: 'lame d’air',
  board: 'panneau',
};
const PLACEMENT_LABEL: Record<Construction['placement'], string> = {
  'between-framing': 'entre l’ossature dessinée',
  'over-outside': 'par-dessus, côté extérieur',
  'over-inside': 'par-dessus, côté intérieur',
  'replace-drawn': 'à la place du dessin',
  drawn: 'déjà dessinée',
};

export function slugKey(prefix: string, name: string, taken: (k: string) => boolean): string {
  const base = `${prefix}-${name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)}`;
  let k = base;
  for (let i = 2; taken(k); i++) k = `${base}-${i}`;
  return k;
}

const refValue = (l: ConstructionLayer) => (l.role === 'air' ? 'air' : l.ref.product ? `p:${l.ref.product}` : l.ref.material ? `m:${l.ref.material}` : '');

function layerColor(lib: ThermalLibrary, l: ConstructionLayer): string {
  if (l.role === 'air') return FAMILY_COLOR.air;
  if (l.ref.product) {
    const p = lib.products.get(l.ref.product);
    return p?.color ?? FAMILY_COLOR[p?.family ?? 'insulation'];
  }
  const m = l.ref.material ? lib.materials.get(l.ref.material) : undefined;
  return m?.color ?? (m ? FAMILY_COLOR[m.family] : '#888');
}

/** Coupe de la paroi : couches à l'échelle (intérieur à gauche), ossature en hachures. */
function CrossSection({ c, r, lib }: { c: Construction; r: ConstructionResult; lib: ThermalLibrary }) {
  const W = 560;
  const H = 120;
  const total = Math.max(1, c.layers.reduce((s, l) => s + Math.max(l.thickness, 0), 0));
  const scale = Math.min(3, (W - 80) / total);
  let x = 40;
  const fr = c.framing;
  return (
    <svg viewBox={`0 0 ${W} ${H + 36}`} style={{ width: '100%', maxWidth: W, background: '#0c0e12', borderRadius: 6 }} data-testid="construction-section">
      <text x={6} y={H / 2} fill="#9fb3c8" fontSize={11}>
        int.
      </text>
      {c.layers.map((l, i) => {
        const w = Math.max(l.thickness * scale, l.thickness > 0 ? 2 : 0);
        const lr = r.layers[i];
        const el = (
          <g key={i} opacity={lr?.excluded ? 0.35 : 1}>
            <rect x={x} y={10} width={w} height={H - 20} fill={layerColor(lib, l)} stroke="#000" strokeWidth={0.5} />
            {fr && fr.layer === i && (
              <rect x={x} y={H / 2 - 12} width={w} height={24} fill={FAMILY_COLOR[lib.materials.get(fr.material)?.family ?? 'timber']} stroke="#000" strokeWidth={0.5} />
            )}
            {w > 22 && lr?.R !== undefined && (
              <text x={x + w / 2} y={H + 8} fill="#cbd5e1" fontSize={10} textAnchor="middle">
                {fmtNumber(lr.R, 2)}
              </text>
            )}
          </g>
        );
        x += w;
        return el;
      })}
      <text x={x + 6} y={H / 2} fill="#9fb3c8" fontSize={11}>
        ext.
      </text>
      <text x={40} y={H + 26} fill="#8b94a7" fontSize={10}>
        R par couche (m²K/W) · épaisseur totale {fmtNumber(total, 0)} mm{fr ? ` · ossature tous les ${fr.spacing} mm` : ''}
      </text>
    </svg>
  );
}

export function ResultTiles({ r, target }: { r: ConstructionResult; target: { kind: 'U' | 'R' | 'RT'; value: number } | null }) {
  const eta = target ? constructionEta(r, target) : undefined;
  const verdict = target ? thermalVerdict(eta, r.quality) : null;
  const methodLabel = {
    homogeneous: 'paroi homogène (EN ISO 6946)',
    combined: 'méthode combinée (EN ISO 6946 § 6.7.2)',
    numerical: 'U équivalent par calcul 2D d’une période (EN ISO 10211)',
    'numerical-required': 'calcul 2D requis (métal dans l’isolant)',
  }[r.method];
  return (
    <div className="stats" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
      <div className={`stat ${r.Uc === undefined ? 'bad' : ''}`} data-testid="construction-u">
        <div className="v" style={{ fontSize: 22 }}>{r.Uc !== undefined ? fmtNumber(r.Uc, 3) : '—'}</div>
        <div className="l">U (W/m²K){r.deltaU.gaps + r.deltaU.fasteners > 0 ? ', corrections comprises' : ''}</div>
      </div>
      <div className="stat">
        <div className="v">{r.R !== undefined ? fmtNumber(r.R, 2) : '—'}</div>
        <div className="l">R sans Rsi / Rse (m²K/W)</div>
      </div>
      <div className="stat">
        <div className="v">{r.RT !== undefined ? fmtNumber(r.RT, 2) : '—'}</div>
        <div className="l">
          R_T avec Rsi {fmtNumber(r.rsi, 2)} + Rse {fmtNumber(r.rse, 2)}
        </div>
      </div>
      {r.Ufield !== undefined && r.Uc !== undefined && Math.abs(r.Ufield - r.Uc) > 1e-4 && (
        <div className="stat">
          <div className="v">{fmtNumber(r.Ufield, 3)}</div>
          <div className="l">U sans l’ossature (+{fmtNumber(((r.Uc - r.Ufield) / r.Ufield) * 100, 0)} % avec)</div>
        </div>
      )}
      {verdict && (
        <div className={`stat ${verdict === 'fail' || verdict === 'incomplete' ? 'bad' : ''}`} data-testid="construction-verdict">
          <div className="v" style={{ fontSize: 15 }}>{VERDICT_LABEL[verdict]}</div>
          <div className="l">η = {eta !== undefined ? fmtNumber(eta, 2) : '—'}</div>
        </div>
      )}
      <div style={{ gridColumn: '1 / -1' }} className="hint">
        Méthode : {methodLabel}
        {r.combined && r.method !== 'combined' && ` · méthode combinée : U = ${fmtNumber(r.combined.U, 3)} (écart ${fmtNumber(Math.abs((r.Uc ?? 0) - r.combined.U) / r.combined.U * 100, 1)} %)`}
        {r.combined && r.method === 'combined' && ` · erreur max ${fmtNumber(r.combined.error * 100, 1)} %, R'_T / R''_T = ${fmtNumber(r.combined.ratio, 2)}`}
      </div>
    </div>
  );
}

export function Records({ records }: { records: ConstructionResult['records'] }) {
  if (!records.length) return null;
  return (
    <details style={{ marginTop: 10 }}>
      <summary className="hint" style={{ cursor: 'pointer' }}>
        Formules du calcul ({records.length})
      </summary>
      <table className="list" style={{ marginTop: 6 }}>
        <tbody>
          {records.map((x) => (
            <tr key={x.key}>
              <td style={{ width: '30%' }}>
                <b>{x.title}</b>
                <div className="hint">{x.clause}</div>
              </td>
              <td>
                <div className="hint">{x.formula}</div>
                <div style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }}>{x.withValues}</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function Messages({ r }: { r: ConstructionResult }) {
  return (
    <>
      {r.missing.length > 0 && (
        <div className="warning blocking" style={{ marginTop: 8 }}>
          ⛔ Il manque : {r.missing.join(' ; ')}
        </div>
      )}
      {r.toVerify.length > 0 && (
        <div className="warning" style={{ marginTop: 8 }}>
          🟠 Valeurs à vérifier sur la fiche (verdict au mieux « limite ») : {[...new Set(r.toVerify)].join(', ')}
        </div>
      )}
      {r.warnings.map((w) => (
        <div key={w} className="warning" style={{ marginTop: 6 }}>
          ⚠ {w}
        </div>
      ))}
    </>
  );
}

const blank = (): Construction => ({
  key: '',
  name: 'Nouvelle paroi',
  element: 'wall',
  placement: 'over-outside',
  layers: [{ ref: { material: 'LAINE-ROCHE-035' }, thickness: 100, role: 'insulation' }],
});

export function ConstructionsPanel({ state }: { state: ThermalLibraryState }) {
  const { lib, canEdit } = state;
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<Construction | null>(null);
  const [target, setTarget] = useState<{ kind: 'U' | 'R' | 'RT'; value: number } | null>(null);
  const [msg, setMsg] = useState('');
  const options = useMemo(() => materialOptions(lib), [lib]);
  const list = [...lib.constructions.values()].sort((a, b) => a.name.localeCompare(b.name));
  const open = (c: Construction | null) => {
    setSelected(c?.key ?? null);
    setDraft(c ? structuredClone(c) : blank());
    setMsg('');
  };
  const deferred = useDeferredValue(draft);
  const result = useMemo(() => (deferred ? computeConstructionFull(deferred, lib) : null), [deferred, lib]);
  const set = (patch: Partial<Construction>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const setLayer = (i: number, patch: Partial<ConstructionLayer>) =>
    setDraft((d) => (d ? { ...d, layers: d.layers.map((l, j) => (j === i ? { ...l, ...patch } : l)) } : d));
  const move = (i: number, dir: -1 | 1) =>
    setDraft((d) => {
      if (!d) return d;
      const layers = [...d.layers];
      const j = i + dir;
      if (j < 0 || j >= layers.length) return d;
      [layers[i], layers[j]] = [layers[j], layers[i]];
      let framing = d.framing;
      if (framing && (framing.layer === i || framing.layer === j)) framing = { ...framing, layer: framing.layer === i ? j : i };
      return { ...d, layers, framing };
    });
  const removeLayer = (i: number) =>
    setDraft((d) => {
      if (!d) return d;
      const layers = d.layers.filter((_, j) => j !== i);
      let framing = d.framing;
      if (framing) framing = framing.layer === i ? undefined : { ...framing, layer: framing.layer > i ? framing.layer - 1 : framing.layer };
      return { ...d, layers, framing };
    });
  const save = async (asNew: boolean) => {
    if (!draft) return;
    const key = !asNew && draft.key ? draft.key : slugKey('PAROI', draft.name, (k) => lib.constructions.has(k));
    try {
      await state.save('construction', { ...draft, key });
      setDraft({ ...draft, key });
      setSelected(key);
      setMsg('✅ Enregistrée dans la bibliothèque');
    } catch (e) {
      setMsg(`❌ ${(e as Error).message}`);
    }
  };
  const origin = draft?.key ? lib.origin.get(libKey('construction', draft.key)) : undefined;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 300px) 1fr', gap: 12 }} className="thermal-split">
      <div className="card">
        <div className="card-head">
          <h2>Parois types</h2>
          <div style={{ flex: 1 }} />
          <button className="btn small" onClick={() => open(null)} data-testid="construction-new">
            ＋ Nouvelle
          </button>
        </div>
        <div className="card-body" style={{ padding: 6 }}>
          {list.map((c) => (
            <button
              key={c.key}
              className={`btn ghost ${selected === c.key ? 'active' : ''}`}
              style={{ width: '100%', justifyContent: 'flex-start', whiteSpace: 'normal', textAlign: 'left', marginBottom: 2, background: selected === c.key ? 'var(--bg-4)' : undefined }}
              onClick={() => open(c)}
            >
              <span className="badge">{ELEMENT_LABEL[c.element]}</span> {c.name}
            </button>
          ))}
        </div>
      </div>
      {!draft || !result ? (
        <div className="card">
          <div className="card-body hint">
            Choisis une paroi type à gauche, ou « ＋ Nouvelle » : couches de l’intérieur vers l’extérieur, U calculé en direct.
            Une ossature métallique qui traverse l’isolant est toujours calculée en 2D (EN ISO 10211), jamais par la méthode combinée.
          </div>
        </div>
      ) : (
        <div className="card" data-testid="construction-builder">
          <div className="card-head" style={{ flexWrap: 'wrap' }}>
            <input type="text" value={draft.name} onChange={(e) => set({ name: e.target.value })} style={{ maxWidth: 420, fontWeight: 600 }} data-testid="construction-name" />
            <select value={draft.element} onChange={(e) => set({ element: e.target.value as ElementKind })} style={{ width: 'auto' }} data-testid="construction-element">
              {Object.entries(ELEMENT_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            {origin && <span className="badge">{origin === 'seed' ? 'base du module' : origin === 'override' ? 'base modifiée' : 'ajoutée'}</span>}
          </div>
          <div className="card-body">
            <CrossSection c={draft} r={result} lib={lib} />
            <table className="list" style={{ marginTop: 10 }}>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Matériau / produit (intérieur → extérieur)</th>
                  <th style={{ width: 90 }}>Épaisseur (mm)</th>
                  <th style={{ width: 130 }}>Rôle</th>
                  <th style={{ width: 90 }}>R (m²K/W)</th>
                  <th style={{ width: 96 }} />
                </tr>
              </thead>
              <tbody>
                {draft.layers.map((l, i) => {
                  const lr = result.layers[i];
                  return (
                    <Fragment key={i}>
                      <tr data-testid={`layer-${i}`} style={{ opacity: lr?.excluded ? 0.5 : 1 }}>
                        <td>{i + 1}</td>
                        <td>
                          <select
                            value={refValue(l)}
                            onChange={(e) => {
                              const v = e.target.value;
                              if (v === 'air') setLayer(i, { role: 'air', air: l.air ?? 'unventilated', ref: {} });
                              else if (v.startsWith('p:')) setLayer(i, { ref: { product: v.slice(2) }, role: l.role === 'air' ? 'insulation' : l.role, air: undefined });
                              else setLayer(i, { ref: { material: v.slice(2) }, role: l.role === 'air' ? 'insulation' : l.role, air: undefined });
                            }}
                            data-testid={`layer-${i}-material`}
                          >
                            <option value="air">Lame d’air</option>
                            {options.map((g) => (
                              <optgroup key={g.label} label={g.label}>
                                {g.items.map((o) => (
                                  <option key={o.value} value={o.value}>
                                    {o.label}
                                    {o.status !== 'known' ? ` (${STATUS_BADGE[o.status]?.label})` : ''}
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                          {l.role === 'air' && (
                            <select value={l.air ?? 'unventilated'} onChange={(e) => setLayer(i, { air: e.target.value as ConstructionLayer['air'] })} style={{ marginTop: 4 }}>
                              <option value="unventilated">non ventilée</option>
                              <option value="slightly">faiblement ventilée</option>
                              <option value="ventilated">fortement ventilée (bardage ventilé)</option>
                            </select>
                          )}
                          {lr?.note && <div className="hint">{lr.note}</div>}
                        </td>
                        <td>
                          <input type="number" min={0} step={1} value={l.thickness} onChange={(e) => setLayer(i, { thickness: Math.max(0, Number(e.target.value)) })} data-testid={`layer-${i}-thickness`} />
                        </td>
                        <td>
                          <select value={l.role} onChange={(e) => setLayer(i, { role: e.target.value as LayerRole })} disabled={l.role === 'air'}>
                            {Object.entries(ROLE_LABEL).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          {lr?.excluded ? (
                            <span className="hint">ignorée</span>
                          ) : lr?.R !== undefined ? (
                            <>
                              {fmtNumber(lr.R, 3)} {lr.status !== 'known' && <span className={`badge ${STATUS_BADGE[lr.status].cls}`}>{STATUS_BADGE[lr.status].label}</span>}
                            </>
                          ) : (
                            <span className="badge ko">manquant</span>
                          )}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <button className="btn small ghost" onClick={() => move(i, -1)} title="Vers l’intérieur">
                            ↑
                          </button>
                          <button className="btn small ghost" onClick={() => move(i, 1)} title="Vers l’extérieur">
                            ↓
                          </button>
                          <button className="btn small ghost" onClick={() => removeLayer(i)} title="Supprimer">
                            ✕
                          </button>
                        </td>
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            <div className="row" style={{ marginTop: 8 }}>
              <button className="btn small" onClick={() => set({ layers: [...draft.layers, { ref: { material: 'LAINE-ROCHE-035' }, thickness: 50, role: 'insulation' }] })} data-testid="layer-add">
                ＋ Couche
              </button>
              <label className="row" style={{ gap: 4 }}>
                <input
                  type="checkbox"
                  checked={!!draft.framing}
                  onChange={(e) =>
                    set({ framing: e.target.checked ? { material: 'BOIS-RESINEUX-500', width: 60, spacing: 625, layer: Math.max(0, draft.layers.findIndex((l) => l.role === 'insulation')) } : undefined })
                  }
                  data-testid="framing-toggle"
                />
                Ossature dans une couche (montants, solives…)
              </label>
              <label className="row" style={{ gap: 4 }}>
                Pose :
                <select value={draft.placement} onChange={(e) => set({ placement: e.target.value as Construction['placement'] })} style={{ width: 'auto' }}>
                  {Object.entries(PLACEMENT_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {draft.framing && (
              <div className="row" style={{ marginTop: 8, padding: 8, border: '1px solid var(--border)', borderRadius: 6 }} data-testid="framing">
                <label>
                  Matériau{' '}
                  <select
                    value={draft.framing.material}
                    onChange={(e) => set({ framing: { ...draft.framing!, material: e.target.value } })}
                    style={{ width: 'auto' }}
                    data-testid="framing-material"
                  >
                    {[...lib.materials.values()]
                      .filter((m) => m.family === 'timber' || METAL_FAMILIES.has(m.family) || m.family === 'board')
                      .map((m) => (
                        <option key={m.key} value={m.key}>
                          {m.name.fr}
                        </option>
                      ))}
                  </select>
                </label>
                {(['width', 'depth', 'spacing'] as const).map((k) => (
                  <label key={k}>
                    {k === 'width' ? 'Largeur' : k === 'depth' ? 'Hauteur' : 'Entraxe'} (mm){' '}
                    <input
                      type="number"
                      style={{ width: 80 }}
                      value={draft.framing![k] ?? ''}
                      placeholder={k === 'depth' ? 'couche' : ''}
                      onChange={(e) => set({ framing: { ...draft.framing!, [k]: e.target.value === '' ? undefined : Number(e.target.value) } })}
                      data-testid={`framing-${k}`}
                    />
                  </label>
                ))}
                <label>
                  dans la couche{' '}
                  <select value={draft.framing.layer} onChange={(e) => set({ framing: { ...draft.framing!, layer: Number(e.target.value) } })} style={{ width: 'auto' }}>
                    {draft.layers.map((_, i) => (
                      <option key={i} value={i}>
                        {i + 1}
                      </option>
                    ))}
                  </select>
                </label>
                {METAL_FAMILIES.has(lib.materials.get(draft.framing.material)?.family ?? 'timber') && (
                  <>
                    <label>
                      Profil{' '}
                      <select value={draft.framing.shape ?? 'tube'} onChange={(e) => set({ framing: { ...draft.framing!, shape: e.target.value as 'tube' } })} style={{ width: 'auto' }}>
                        <option value="tube">tube</option>
                        <option value="c">C</option>
                        <option value="solid">plein</option>
                      </select>
                    </label>
                    <label>
                      Paroi (mm){' '}
                      <input type="number" style={{ width: 60 }} value={draft.framing.wall ?? ''} onChange={(e) => set({ framing: { ...draft.framing!, wall: e.target.value === '' ? undefined : Number(e.target.value) } })} />
                    </label>
                  </>
                )}
              </div>
            )}
            <div className="row" style={{ marginTop: 12, alignItems: 'center' }}>
              <span className="hint">Objectif :</span>
              <select
                value={target?.kind ?? ''}
                onChange={(e) => setTarget(e.target.value ? { kind: e.target.value as 'U', value: target?.value ?? (e.target.value === 'U' ? 0.2 : 5) } : null)}
                style={{ width: 'auto' }}
                data-testid="target-kind"
              >
                <option value="">aucun</option>
                <option value="U">U maximal (W/m²K)</option>
                <option value="R">R minimal, sans Rsi / Rse (m²K/W)</option>
                <option value="RT">R_T minimal, avec Rsi + Rse (m²K/W)</option>
              </select>
              {target && (
                <input type="number" step={0.01} value={target.value} onChange={(e) => setTarget({ ...target, value: Number(e.target.value) })} style={{ width: 90 }} data-testid="target-value" />
              )}
            </div>
            <div style={{ marginTop: 12 }}>
              <ResultTiles r={result} target={target} />
              <Messages r={result} />
              <Records records={result.records} />
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              {canEdit ? (
                <>
                  <button className="btn primary" onClick={() => void save(false)} data-testid="construction-save">
                    💾 Enregistrer
                  </button>
                  {draft.key && <button className="btn" onClick={() => void save(true)}>Enregistrer comme nouvelle</button>}
                  {draft.key && (origin === 'user' || origin === 'override') && (
                    <button
                      className="btn danger"
                      onClick={async () => {
                        if (!confirm(origin === 'override' ? 'Revenir à la version du module ?' : 'Supprimer cette paroi type ?')) return;
                        await state.remove('construction', draft.key);
                        open(origin === 'override' ? (THERMAL_SEED.constructions.find((c) => c.key === draft.key) ?? null) : null);
                      }}
                    >
                      {origin === 'override' ? '↺ Version du module' : '🗑 Supprimer'}
                    </button>
                  )}
                </>
              ) : (
                <span className="hint">Calcul libre ; l’enregistrement est réservé aux admins, responsables techniques et ingénieurs.</span>
              )}
              {msg && <span className="hint">{msg}</span>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
