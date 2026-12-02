// Étape 2 « 🧱 Couches et humidité — ce qu'il faut mettre » (T14, A. Pinchart 01.12.2026 : « que dedans on ait toutes
// les informations de ce qui doit être mis comme couche ; quel pare-vapeur, pour qu'il ne soit ni trop ni pas assez
// fermé ; le pare-pluie ; le plancher où je ne mets rien ; la toiture en PIR »). Pour chaque paroi : le rôle de chaque
// couche, la couche étanche à l'air, le pare-vapeur conseillé (plage de sd calculée), la réserve de séchage, les
// produits de la bibliothèque (Soudal, Würth…), les points à contrôler au montage ; dessous du plancher ; métrés des
// joints à fermer avec le produit choisi. Tout vient de `core/layerSheet.ts` (calculé ou « règle de l'art »).
import { useState } from 'react';
import type { StudyResult, ThermalStudySettings } from '../../thermal/core/study';
import type { LayerSheet, MontageRow, UnderfloorSetting } from '../../thermal/core/layerSheet';
import type { ThermalLibrary } from '../../thermal/library/merge';
import { KIND_NAMES, MONTAGE_ROW_LABELS, sheetText } from '../../thermal/report/layersI18n';
import { fmtNumber } from '../../thermal/core/units';

type Set = (f: (s: ThermalStudySettings) => ThermalStudySettings) => void;

const ELEMENT: Record<string, string> = { wall: '🧱 Murs', roof: '🏠 Toiture', floor: '⬛ Plancher' };
const LEVEL_ICON = { ok: '✔', tip: '💡', warn: '⚠' } as const;
const LEVEL_COLOR = { ok: '#15803d', tip: '#1d4ed8', warn: '#b45309' } as const;
const sdTxt = (v: number | undefined) => (v === undefined || !Number.isFinite(v) ? '—' : v >= 1000 ? 'étanche' : fmtNumber(v, v < 1 ? 2 : 1));

export function SheetBlock({ sheet }: { sheet: LayerSheet }) {
  const [open, setOpen] = useState(true);
  return (
    <div style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: 8 }} data-testid={`sheet-${sheet.element}`}>
      <div className="row" style={{ justifyContent: 'space-between', cursor: 'pointer' }} onClick={() => setOpen((o) => !o)}>
        <b>
          {ELEMENT[sheet.element] ?? sheet.element} — {sheet.name}
        </b>
        <span className="hint">{open ? '▴' : '▾'}</span>
      </div>
      {open && (
        <>
          <table className="list" style={{ marginTop: 6 }}>
            <thead>
              <tr>
                <th>Couche (intérieur → extérieur)</th>
                <th>Rôle</th>
                <th style={{ textAlign: 'right' }}>mm</th>
                <th style={{ textAlign: 'right' }}>sd (m)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {sheet.layers.map((l, i) => (
                <tr key={i} data-testid={`sheet-${sheet.element}-layer-${i}`}>
                  <td>{l.name}</td>
                  <td className="hint">{KIND_NAMES.fr[l.kind]}</td>
                  <td style={{ textAlign: 'right' }}>{l.t >= 1 ? fmtNumber(l.t, 0) : '—'}</td>
                  <td style={{ textAlign: 'right' }}>
                    {sdTxt(l.sd)}
                    {l.hygro ? ' (hygrovariable)' : ''}
                  </td>
                  <td>
                    {l.airtight && <span className="badge ok" title="couche étanche à l’air">air</span>}{' '}
                    {l.vapour && <span className="badge" title="couche qui contrôle la vapeur">vapeur</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul style={{ margin: '6px 0 0 0', paddingLeft: 18 }} data-testid={`sheet-${sheet.element}-items`}>
            {sheet.items.map((it, i) => (
              <li key={i} style={{ color: LEVEL_COLOR[it.level] }} data-id={it.id}>
                {LEVEL_ICON[it.level]} {sheetText(it, 'fr')} <span className="hint">({it.computed ? 'calculé' : 'règle de l’art, à confirmer'})</span>
              </li>
            ))}
          </ul>
          {(sheet.products.vapour.length > 0 || sheet.products.breather.length > 0 || sheet.products.tapes.length > 0) && (
            <details style={{ marginTop: 6 }}>
              <summary>Produits de la bibliothèque (Soudal, Würth…)</summary>
              <ProductList title="Pare-vapeur / frein-vapeur" list={sheet.products.vapour} />
              {sheet.products.breather.length > 0 && <ProductList title="Pare-pluie" list={sheet.products.breather} />}
              <ProductList title="Rubans, mousses, mastics" list={sheet.products.tapes} />
              <div className="hint">Valeurs à saisir depuis la fiche du produit (Réglages › 🌡 Bibliothèque thermique), ou « 🔎 Chercher une fiche (IA) ».</div>
            </details>
          )}
          {sheet.montage.length > 0 && (
            <div style={{ marginTop: 6 }}>
              <b style={{ fontSize: 12 }}>Au montage :</b>
              <ul style={{ margin: '2px 0 0 0', paddingLeft: 18 }} data-testid={`sheet-${sheet.element}-montage`}>
                {sheet.montage.map((it, i) => (
                  <li key={i} data-id={it.id}>
                    {it.level === 'ok' ? '✔' : '☐'} {sheetText(it, 'fr')}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ProductList({ title, list }: { title: string; list: LayerSheet['products']['vapour'] }) {
  if (!list.length) return null;
  return (
    <div style={{ marginTop: 4 }}>
      <div className="hint">{title}</div>
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        {list.map((p) => (
          <li key={p.key}>
            {p.brand} — {p.name}{' '}
            {p.sdWinter !== undefined ? (
              <span className="hint">
                (sd {sdTxt(p.sdWinter)} → {sdTxt(p.sdSummer)} m)
              </span>
            ) : p.sd !== undefined ? (
              <span className="hint">(sd {sdTxt(p.sd)} m)</span>
            ) : null}{' '}
            {p.fits === true ? <span className="badge ok">convient</span> : p.fits === false ? <span className="badge ko">ne convient pas</span> : <span className="badge orange">fiche à compléter</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

const UNIT = { roll: 'rouleau(x)', cartridge: 'cartouche(s)' };

function MontageTable({ rows, settings, set, lib }: { rows: MontageRow[]; settings: ThermalStudySettings; set: Set; lib: ThermalLibrary }) {
  const accessories = [...lib.products.values()].filter((p) => p.accessory);
  const setProduct = (id: MontageRow['id'], key: string) =>
    set((s) => ({ ...s, montage: { ...(s.montage ?? {}), products: { ...(s.montage?.products ?? {}), [id]: key || undefined } } }));
  return (
    <table className="list" style={{ marginTop: 6 }} data-testid="montage-rows">
      <thead>
        <tr>
          <th>Joint à fermer</th>
          <th style={{ textAlign: 'right' }}>m</th>
          <th>Produit</th>
          <th style={{ textAlign: 'right' }}>Quantité</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} data-testid={`montage-${r.id}`}>
            <td>
              {MONTAGE_ROW_LABELS.fr[r.id]}
              <div className="hint">{r.detail}</div>
            </td>
            <td style={{ textAlign: 'right' }}>{fmtNumber(r.m, 1)}</td>
            <td>
              <select value={settings.montage?.products?.[r.id] ?? ''} onChange={(e) => setProduct(r.id, e.target.value)} style={{ maxWidth: 260 }} data-testid={`montage-${r.id}-product`}>
                <option value="">— choisir —</option>
                {accessories.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.brand} — {p.name}
                  </option>
                ))}
              </select>
            </td>
            <td style={{ textAlign: 'right' }}>{r.units !== undefined ? `${r.units} ${UNIT[r.unit ?? 'roll']}` : r.product ? <span className="hint">conditionnement à saisir</span> : '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function LayersCard({ settings, set, result, lib }: { settings: ThermalStudySettings; set: Set; result: StudyResult | null; lib: ThermalLibrary }) {
  const uf: UnderfloorSetting = settings.underfloor ?? { mode: 'open' };
  const setUf = (patch: Partial<UnderfloorSetting>) => set((s) => ({ ...s, underfloor: { ...(s.underfloor ?? { mode: 'open' }), ...patch } }));
  const m = settings.montage ?? {};
  return (
    <div className="card" data-testid="layers-card">
      <div className="card-head">
        <h2>🧱 Couches et humidité — ce qu’il faut mettre</h2>
      </div>
      <div className="card-body" style={{ display: 'grid', gap: 8 }}>
        <div className="hint">
          Pour chaque paroi : la couche étanche à l’air, le pare-vapeur qu’il faut (assez fermé pour ne pas condenser, pas plus fermé que ce que le séchage supporte), le pare-pluie, et ce qu’il faut contrôler au montage. « Calculé » = Glaser
          (EN ISO 13788) et réserve de séchage avec le local le plus humide et le climat de l’étude ; « règle de l’art » = pratique courante, à confirmer.
        </div>
        <div className="row" style={{ flexWrap: 'wrap', gap: 12 }} data-testid="underfloor">
          <span>Dessous du plancher :</span>
          <select value={uf.mode} onChange={(e) => setUf({ mode: e.target.value as UnderfloorSetting['mode'] })} data-testid="underfloor-mode">
            <option value="open">à l’air libre (plinthe ouverte)</option>
            <option value="skirt">plinthe fermée avec des ouvertures</option>
            <option value="closed">plinthe fermée sans ouvertures (vide non ventilé)</option>
          </select>
          {uf.mode !== 'open' && (
            <>
              <label>
                hauteur du dessus du plancher au-dessus du sol (mm){' '}
                <input type="number" style={{ width: 70 }} value={uf.h ?? ''} onChange={(e) => setUf({ h: e.target.value === '' ? undefined : Number(e.target.value) })} data-testid="underfloor-h" />
              </label>
              {uf.mode === 'skirt' && (
                <label>
                  ouvertures (m² par m de plinthe){' '}
                  <input type="number" step="0.001" style={{ width: 70 }} value={uf.eps ?? ''} onChange={(e) => setUf({ eps: e.target.value === '' ? undefined : Number(e.target.value) })} data-testid="underfloor-eps" />
                </label>
              )}
              <label title="Plinthe en tôle ou panneau mince sans isolant : U = 1 / (Rsi + Rse) ≈ 5,9 si rien n’est saisi">
                U de la plinthe (W/m²K){' '}
                <input type="number" step="0.01" style={{ width: 60 }} value={uf.skirtU ?? ''} placeholder="5,9" onChange={(e) => setUf({ skirtU: e.target.value === '' ? undefined : Number(e.target.value) })} data-testid="underfloor-skirt-u" />
              </label>
              <span className="hint">U du plancher calculé en vide sous plancher (EN ISO 13370) — étape 2 « Plancher ».</span>
            </>
          )}
          <label>
            <input type="checkbox" checked={!!uf.wetGround} onChange={(e) => setUf({ wetGround: e.target.checked || undefined })} data-testid="underfloor-wet" /> box près d’un sol humide (herbe, terre)
          </label>
        </div>
        <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}>
          <label>
            <input type="checkbox" checked={settings.roofJointsTaped !== false} onChange={(e) => set((s) => ({ ...s, roofJointsTaped: e.target.checked ? undefined : false }))} data-testid="roof-joints-taped" /> joints du PIR alu de la toiture scotchés
          </label>
          <label>
            longueur des plaques de PIR de toiture (mm){' '}
            <input type="number" style={{ width: 70 }} value={m.roofBoard ?? 2400} onChange={(e) => set((s) => ({ ...s, montage: { ...(s.montage ?? {}), roofBoard: Number(e.target.value) || undefined } }))} data-testid="montage-roof-board" />
          </label>
        </div>
        {!result?.sheets && <div className="hint">Calcul en cours…</div>}
        {result?.sheets?.map((sh) => <SheetBlock key={sh.element} sheet={sh} />)}
        {result?.montage && result.montage.length > 0 && (
          <div>
            <b>Joints à fermer (étanchéité à l’air) — métré</b>
            <MontageTable rows={result.montage} settings={settings} set={set} lib={lib} />
            <div className="hint">+ 10 % de chutes pour les rouleaux ; mastic : cordon de 10 × 10 mm. Le conditionnement (rouleau, cartouche) vient de la fiche du produit.</div>
          </div>
        )}
      </div>
    </div>
  );
}
