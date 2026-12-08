// Réglages › Bibliothèque thermique › Matériaux et produits : liste (recherche, filtres), fiche (λ, ρ, μ, Euroclasse,
// source), confirmation « vérifié sur la source » (statut known), ajout / modification, export / import JSON.
// Écriture : admin, responsable technique, ingénieur. Jamais de valeur sans source : le formulaire la demande.
import { shortNote, verifiedNote } from '../../thermal/library/sourceNote';
import { Fragment, useEffect, useMemo, useState } from 'react';
import type { MaterialFamily, ProductKind, Source, Status, ThermalMaterial, ThermalProduct } from '../../thermal/core/types';
import { libKey } from '../../thermal/library/merge';
import { FAMILY_COLOR } from '../../thermal/core/detail';
import { fmtNumber } from '../../thermal/core/units';
import { parseSdCurve, sdCurveText } from '../../thermal/core/hygro';
import { downloadText } from '../common';
import { vem } from '../../api/vem';
import type { ThermalLibraryState } from './useThermalLibrary';
import { STATUS_BADGE } from './useThermalLibrary';
import { slugKey } from './ConstructionsPanel';
import type { AiProductAnswer } from '../../thermal/library/aiProduct';
import { aiRows, declaredUText, defaultKept, parseDeclaredU, productFromAnswer } from '../../thermal/library/aiProduct';

const FAMILY_LABEL: Record<MaterialFamily, string> = {
  insulation: 'Isolant',
  steel: 'Acier',
  aluminium: 'Aluminium',
  stainless: 'Inox',
  timber: 'Bois',
  board: 'Panneau / revêtement',
  membrane: 'Membrane',
  glass: 'Verre',
  air: 'Air',
  concrete: 'Béton',
  polymer: 'Polymère',
  other: 'Autre',
};
/** Saisie de la courbe sd(humidité) d'un frein-vapeur hygrovariable : texte libre, relu à la sortie du champ. */
function SdCurveInput({ value, onChange }: { value?: Array<{ rh: number; sd: number }>; onChange: (c: Array<{ rh: number; sd: number }> | undefined) => void }) {
  const [t, setT] = useState(sdCurveText(value));
  return <input type="text" value={t} onChange={(e) => setT(e.target.value)} onBlur={() => onChange(parseSdCurve(t))} placeholder="40 % = 10 ; 80 % = 0,3" data-testid="edit-sd-curve" />;
}

const KIND_LABEL: Record<ProductKind, string> = {
  insulation: 'Isolant',
  sandwich: 'Panneau sandwich',
  membrane: 'Membrane',
  board: 'Panneau',
  cladding: 'Bardage',
  door: 'Porte',
  window: 'Fenêtre / vitrage',
  'thermal-break': 'Rupteur',
  tape: 'Ruban adhésif',
  foam: 'Mousse',
  sealant: 'Mastic / membrane liquide',
  other: 'Autre',
};

type Item = { kind: 'material'; m: ThermalMaterial } | { kind: 'product'; p: ThermalProduct };
const itemKey = (i: Item) => (i.kind === 'material' ? libKey('material', i.m.key) : libKey('product', i.p.key));
const itemName = (i: Item) => (i.kind === 'material' ? i.m.name.fr : `${i.p.brand ? i.p.brand + ' ' : ''}${i.p.name}`);
const itemStatus = (i: Item): Status => (i.kind === 'material' ? i.m.status : i.p.status);
const itemSource = (i: Item): Source => (i.kind === 'material' ? i.m.source : i.p.source);
const itemLambda = (i: Item) => (i.kind === 'material' ? i.m.lambda : (i.p.lambdaDesign ?? i.p.lambdaD));

const today = () => new Date().toISOString().slice(0, 10);

export function MaterialsPanel({ state }: { state: ThermalLibraryState }) {
  const { lib, canEdit } = state;
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'material' | 'product' | 'suggested' | 'missing'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [edit, setEdit] = useState<Item | null>(null);
  const [msg, setMsg] = useState('');
  const [aiOn, setAiOn] = useState(false);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    vem
      .thermalAiStatus()
      .then((s) => setAiOn(s.enabled))
      .catch(() => setAiOn(false));
  }, []);
  const items = useMemo<Item[]>(
    () => [...[...lib.materials.values()].map((m) => ({ kind: 'material' as const, m })), ...[...lib.products.values()].map((p) => ({ kind: 'product' as const, p }))],
    [lib],
  );
  const shown = items
    .filter((i) => (filter === 'material' || filter === 'product' ? i.kind === filter : filter === 'suggested' || filter === 'missing' ? itemStatus(i) === filter : true))
    .filter((i) => !q || itemName(i).toLowerCase().includes(q.toLowerCase()) || itemKey(i).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => itemName(a).localeCompare(itemName(b)));

  const confirmItem = async (i: Item) => {
    const who = `${state.me?.firstName ?? ''} ${state.me?.lastName ?? ''}`.trim() || 'utilisateur';
    const src = itemSource(i);
    const source: Source = { ...src, by: who, date: today(), note: verifiedNote(src.note, who, today()) };
    try {
      if (i.kind === 'material') await state.save('material', { ...i.m, source, status: 'known' });
      else await state.save('product', { ...i.p, source, status: 'known' });
      setMsg('✅ Confirmé');
    } catch (e) {
      setMsg(`❌ ${(e as Error).message}`);
    }
  };
  const saveEdit = async () => {
    if (!edit) return;
    try {
      if (edit.kind === 'material') {
        const m = edit.m.key ? edit.m : { ...edit.m, key: slugKey('MAT', edit.m.name.fr, (k) => lib.materials.has(k)) };
        if (!m.source?.ref) throw new Error('Indique la source de la valeur (norme, fiche, DoP…)');
        await state.save('material', { ...m, status: m.lambda === undefined ? 'missing' : m.status });
        setOpen(libKey('material', m.key));
      } else {
        const p = edit.p.key ? edit.p : { ...edit.p, key: slugKey('PROD', `${edit.p.brand} ${edit.p.name}`, (k) => lib.products.has(k)) };
        if (!p.source?.ref) throw new Error('Indique la source de la valeur (fiche, DoP…)');
        await state.save('product', p);
        setOpen(libKey('product', p.key));
      }
      setEdit(null);
      setMsg('✅ Enregistré');
    } catch (e) {
      setMsg(`❌ ${(e as Error).message}`);
    }
  };
  const exportJson = () => {
    const entries = [
      ...state.rows.map((r) => ({ kind: r.kind, key: r.key, name: r.name, status: r.status, data: r.data, disabled: r.disabled })),
    ];
    downloadText(`bibliotheque-thermique-${today()}.json`, JSON.stringify({ entries }, null, 2), 'application/json');
  };
  const importJson = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      const entries = Array.isArray(parsed?.entries) ? parsed.entries : [];
      const res = await vem.importThermal(entries);
      await state.refresh();
      setMsg(`✅ ${res.imported} entrée(s) importée(s)`);
    } catch (e) {
      setMsg(`❌ ${(e as Error).message}`);
    }
  };

  return (
    <div className="card">
      <div className="card-head" style={{ flexWrap: 'wrap' }}>
        <h2>Matériaux et produits</h2>
        <input type="text" placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 220 }} data-testid="thermal-search" />
        <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} style={{ width: 'auto' }}>
          <option value="all">tout</option>
          <option value="material">matériaux génériques</option>
          <option value="product">produits de marque</option>
          <option value="suggested">à vérifier</option>
          <option value="missing">manquants</option>
        </select>
        <div style={{ flex: 1 }} />
        {canEdit && (
          <>
            <button
              className="btn small"
              onClick={() => setEdit({ kind: 'material', m: { key: '', name: { fr: '', de: '', en: '' }, family: 'insulation', lambda: undefined, source: { kind: 'datasheet', ref: '', date: today() }, status: 'known' } })}
              data-testid="material-new"
            >
              ＋ Matériau
            </button>
            <button
              className="btn small"
              onClick={() => setEdit({ kind: 'product', p: { key: '', brand: '', name: '', kind: 'insulation', thicknesses: [], source: { kind: 'datasheet', ref: '', date: today() }, status: 'known' } })}
              data-testid="product-new"
            >
              ＋ Produit
            </button>
            {aiOn && (
              <button className="btn small" onClick={() => setSearching(true)} data-testid="product-ai" title="Chercher la fiche technique d’un produit sur internet (IA) : valeurs recopiées avec leur source, produit « à vérifier »">
                🔎 Chercher une fiche (IA)
              </button>
            )}
          </>
        )}
        <button className="btn small" onClick={exportJson} title="Entrées ajoutées ou modifiées">
          ⬇ JSON
        </button>
        {canEdit && (
          <label className="btn small">
            ⬆ Importer
            <input type="file" accept="application/json" style={{ display: 'none' }} onChange={(e) => e.target.files?.[0] && void importJson(e.target.files[0])} />
          </label>
        )}
      </div>
      <div className="card-body">
        {state.error && <div className="warning">{state.error}</div>}
        {msg && <div className="hint" style={{ marginBottom: 6 }}>{msg}</div>}
        {searching && (
          <ProductSearch
            onClose={() => setSearching(false)}
            onUse={(a, kept) => {
              const who = `${state.me?.firstName ?? ''} ${state.me?.lastName ?? ''}`.trim() || 'utilisateur';
              const p = productFromAnswer(a, kept, { key: '', date: today(), by: who });
              setEdit({ kind: 'product', p });
              setSearching(false);
              setMsg('Fiche trouvée par l’IA : vérifie les valeurs puis « 💾 Enregistrer » (le produit reste « à vérifier » tant qu’il n’est pas confirmé sur la source).');
            }}
          />
        )}
        {edit && <EditForm item={edit} setItem={setEdit} onSave={() => void saveEdit()} onCancel={() => setEdit(null)} />}
        <table className="list">
          <thead>
            <tr>
              <th />
              <th>Nom</th>
              <th>Genre</th>
              <th>λ (W/mK)</th>
              <th>Statut</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((i) => {
              const k = itemKey(i);
              const st = itemStatus(i);
              const lam = itemLambda(i);
              const color = i.kind === 'material' ? (i.m.color ?? FAMILY_COLOR[i.m.family]) : (i.p.color ?? FAMILY_COLOR[i.p.family ?? 'insulation']);
              return (
                <Fragment key={k}>
                  <tr onClick={() => setOpen(open === k ? null : k)} style={{ cursor: 'pointer' }} data-testid={`thermal-item-${k}`}>
                    <td>
                      <span style={{ display: 'inline-block', width: 12, height: 12, borderRadius: 3, background: color }} />
                    </td>
                    <td>
                      {itemName(i)} {lib.origin.get(k) !== 'seed' && <span className="badge">{lib.origin.get(k) === 'override' ? 'modifié' : 'ajouté'}</span>}
                    </td>
                    <td className="hint">{i.kind === 'material' ? FAMILY_LABEL[i.m.family] : KIND_LABEL[i.p.kind]}</td>
                    <td>{lam !== undefined ? fmtNumber(lam, lam < 0.1 ? 3 : 2) : i.kind === 'product' && i.p.declaredU?.length ? `U ${i.p.declaredU.map((d) => `${fmtNumber(d.U, 2)} (${d.t} mm)`).join(', ')}` : '—'}</td>
                    <td>
                      <span className={`badge ${STATUS_BADGE[st].cls}`}>{STATUS_BADGE[st].label}</span>
                    </td>
                    <td className="hint" style={{ maxWidth: 320 }}>
                      {itemSource(i).ref}
                    </td>
                  </tr>
                  {open === k && (
                    <tr>
                      <td />
                      <td colSpan={5}>
                        <ItemDetail item={i} />
                        {canEdit && (
                          <div className="row" style={{ marginTop: 6 }}>
                            {st !== 'known' && itemLambda(i) !== undefined && (
                              <button className="btn small primary" onClick={() => void confirmItem(i)} data-testid="thermal-confirm">
                                ✔ Vérifié sur la source
                              </button>
                            )}
                            <button className="btn small" onClick={() => setEdit(structuredClone(i))}>
                              ✎ Modifier
                            </button>
                            {lib.ids.has(k) && (
                              <button
                                className="btn small danger"
                                onClick={async () => {
                                  if (!confirm(lib.origin.get(k) === 'override' ? 'Revenir à la valeur du module ?' : 'Supprimer cette entrée ?')) return;
                                  await state.remove(i.kind, i.kind === 'material' ? i.m.key : i.p.key);
                                }}
                              >
                                {lib.origin.get(k) === 'override' ? '↺ Valeur du module' : '🗑 Supprimer'}
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        <div className="hint" style={{ marginTop: 8 }}>
          {shown.length} entrée(s). Les valeurs « à vérifier » plafonnent le verdict à « limite » : un éditeur les confirme après lecture de la fiche, de la DoP ou de la norme.
        </div>
      </div>
    </div>
  );
}

function ItemDetail({ item }: { item: Item }) {
  const s = itemSource(item);
  const rows: Array<[string, string]> = [];
  if (item.kind === 'material') {
    const m = item.m;
    rows.push(['Nom DE / EN', `${m.name.de} / ${m.name.en}`]);
    if (m.rho !== undefined) rows.push(['ρ', `${fmtNumber(m.rho, 0)} kg/m³`]);
    if (m.cp !== undefined) rows.push(['cp', `${fmtNumber(m.cp, 0)} J/kgK`]);
    rows.push(['μ', m.vapourTight ? 'étanche à la vapeur' : m.mu !== undefined ? fmtNumber(m.mu, 0) : '—']);
    if (m.euroclass) rows.push(['Euroclasse', m.euroclass]);
  } else {
    const p = item.p;
    rows.push(['Épaisseurs', Array.isArray(p.thicknesses) ? p.thicknesses.join(', ') + ' mm' : `${p.thicknesses.min}–${p.thicknesses.max} mm (pas ${p.thicknesses.step})`]);
    if (p.lambdaD !== undefined) rows.push(['λD', fmtNumber(p.lambdaD, 3)]);
    if (p.declaredU?.length) rows.push(['U déclaré', p.declaredU.map((d) => `${d.t} mm : ${fmtNumber(d.U, 3)} W/m²K`).join(' ; ')]);
    if (p.layers?.length) rows.push(['Couches', p.layers.map((l) => `${l.name ?? l.role} ${l.thickness ? l.thickness + ' mm' : '(reste)'}`).join(' + ')]);
    if (p.Ud !== undefined) rows.push(['Ud', fmtNumber(p.Ud, 2)]);
    if (p.sd !== undefined) rows.push(['sd', `${fmtNumber(p.sd, 2)} m`]);
    if (p.sdCurve?.length) rows.push(['sd selon l’humidité', sdCurveText(p.sdCurve)]);
    if (p.accessory?.roll !== undefined) rows.push(['Rouleau', `${fmtNumber(p.accessory.roll, 0)} m${p.accessory.width ? ` × ${p.accessory.width} mm` : ''}`]);
    if (p.accessory?.volume !== undefined) rows.push(['Contenance', `${fmtNumber(p.accessory.volume, 0)} ml`]);
    if (p.euroclass) rows.push(['Euroclasse', p.euroclass]);
    if (p.odoo) rows.push(['Odoo', p.odoo]);
  }
  rows.push(['Source', [s.ref, s.page && `p. ${s.page}`, s.date, s.by].filter(Boolean).join(' · ')]);
  if (s.quote) rows.push(['Citation', `« ${s.quote} »`]);
  if (s.note) rows.push(['Note', shortNote(s.note) ?? s.note]);
  return (
    <div style={{ fontSize: 12 }}>
      {rows.map(([k, v]) => (
        <div key={k}>
          <span className="hint">{k} : </span>
          {v}
        </div>
      ))}
      {s.url && (
        <a href={s.url} target="_blank" rel="noreferrer">
          fiche / document
        </a>
      )}
    </div>
  );
}

function num(v: string): number | undefined {
  if (v.trim() === '') return undefined;
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
}

function EditForm({ item, setItem, onSave, onCancel }: { item: Item; setItem: (i: Item) => void; onSave: () => void; onCancel: () => void }) {
  const src = itemSource(item);
  const setSrc = (patch: Partial<Source>) =>
    item.kind === 'material' ? setItem({ ...item, m: { ...item.m, source: { ...src, ...patch } } }) : setItem({ ...item, p: { ...item.p, source: { ...src, ...patch } } });
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 6, padding: 10, marginBottom: 10 }} data-testid="thermal-edit">
      {item.kind === 'material' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
          <label>
            Nom (FR)
            <input type="text" value={item.m.name.fr} onChange={(e) => setItem({ ...item, m: { ...item.m, name: { ...item.m.name, fr: e.target.value } } })} data-testid="edit-name" />
          </label>
          <label>
            Nom (DE)
            <input type="text" value={item.m.name.de} onChange={(e) => setItem({ ...item, m: { ...item.m, name: { ...item.m.name, de: e.target.value } } })} />
          </label>
          <label>
            Nom (EN)
            <input type="text" value={item.m.name.en} onChange={(e) => setItem({ ...item, m: { ...item.m, name: { ...item.m.name, en: e.target.value } } })} />
          </label>
          <label>
            Famille
            <select value={item.m.family} onChange={(e) => setItem({ ...item, m: { ...item.m, family: e.target.value as MaterialFamily } })}>
              {Object.entries(FAMILY_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            λ de calcul (W/mK)
            <input type="text" value={item.m.lambda ?? ''} onChange={(e) => setItem({ ...item, m: { ...item.m, lambda: num(e.target.value) } })} data-testid="edit-lambda" />
          </label>
          <label>
            ρ (kg/m³)
            <input type="text" value={item.m.rho ?? ''} onChange={(e) => setItem({ ...item, m: { ...item.m, rho: num(e.target.value) } })} />
          </label>
          <label>
            μ (−)
            <input type="text" value={item.m.mu ?? ''} onChange={(e) => setItem({ ...item, m: { ...item.m, mu: num(e.target.value) } })} />
          </label>
          <label>
            Euroclasse
            <input type="text" value={item.m.euroclass ?? ''} onChange={(e) => setItem({ ...item, m: { ...item.m, euroclass: e.target.value || undefined } })} />
          </label>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
          <label>
            Marque
            <input type="text" value={item.p.brand} onChange={(e) => setItem({ ...item, p: { ...item.p, brand: e.target.value } })} data-testid="edit-brand" />
          </label>
          <label>
            Produit
            <input type="text" value={item.p.name} onChange={(e) => setItem({ ...item, p: { ...item.p, name: e.target.value } })} data-testid="edit-name" />
          </label>
          <label>
            Genre
            <select value={item.p.kind} onChange={(e) => setItem({ ...item, p: { ...item.p, kind: e.target.value as ProductKind } })}>
              {Object.entries(KIND_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            λD déclaré (W/mK)
            <input type="text" value={item.p.lambdaD ?? ''} onChange={(e) => setItem({ ...item, p: { ...item.p, lambdaD: num(e.target.value) } })} data-testid="edit-lambda" />
          </label>
          <label>
            Épaisseurs (mm, séparées par des virgules)
            <input
              type="text"
              value={Array.isArray(item.p.thicknesses) ? item.p.thicknesses.join(', ') : ''}
              onChange={(e) => setItem({ ...item, p: { ...item.p, thicknesses: e.target.value.split(/[;,\s]+/).map((x) => Number(x)).filter((x) => x > 0) } })}
              data-testid="edit-thicknesses"
            />
          </label>
          <label>
            U déclaré EN 14509 (épaisseur = U)
            <DeclaredUInput value={item.p.declaredU} onChange={(declaredU) => setItem({ ...item, p: { ...item.p, declaredU } })} />
          </label>
          <label>
            μ (−)
            <input type="text" value={item.p.mu ?? ''} onChange={(e) => setItem({ ...item, p: { ...item.p, mu: num(e.target.value) } })} />
          </label>
          <label>
            ρ (kg/m³)
            <input type="text" value={item.p.rho ?? ''} onChange={(e) => setItem({ ...item, p: { ...item.p, rho: num(e.target.value) } })} />
          </label>
          <label>
            sd (m) — membranes, rubans
            <input type="text" value={item.p.sd ?? ''} onChange={(e) => setItem({ ...item, p: { ...item.p, sd: num(e.target.value) } })} data-testid="edit-sd" />
          </label>
          <label>
            sd selon l’humidité (hygrovariable) — « 40 % = 10 ; 80 % = 0,3 »
            <SdCurveInput value={item.p.sdCurve} onChange={(sdCurve) => setItem({ ...item, p: { ...item.p, sdCurve } })} />
          </label>
          {item.p.accessory && (
            <>
              <label>
                Rouleau (m) / largeur (mm)
                <span className="row">
                  <input type="text" style={{ width: 70 }} value={item.p.accessory.roll ?? ''} onChange={(e) => setItem({ ...item, p: { ...item.p, accessory: { ...item.p.accessory!, roll: num(e.target.value) } } })} data-testid="edit-roll" />
                  <input type="text" style={{ width: 70 }} value={item.p.accessory.width ?? ''} onChange={(e) => setItem({ ...item, p: { ...item.p, accessory: { ...item.p.accessory!, width: num(e.target.value) } } })} />
                </span>
              </label>
              <label>
                Cartouche / aérosol (ml) — rendement (m par unité)
                <span className="row">
                  <input type="text" style={{ width: 70 }} value={item.p.accessory.volume ?? ''} onChange={(e) => setItem({ ...item, p: { ...item.p, accessory: { ...item.p.accessory!, volume: num(e.target.value) } } })} />
                  <input type="text" style={{ width: 70 }} value={item.p.accessory.yieldM ?? ''} onChange={(e) => setItem({ ...item, p: { ...item.p, accessory: { ...item.p.accessory!, yieldM: num(e.target.value) } } })} />
                </span>
              </label>
            </>
          )}
          <label>
            Ud / Uw (portes, fenêtres, W/m²K)
            <input
              type="text"
              value={(item.p.kind === 'window' ? item.p.Uw : item.p.Ud) ?? ''}
              onChange={(e) => setItem({ ...item, p: item.p.kind === 'window' ? { ...item.p, Uw: num(e.target.value) } : { ...item.p, Ud: num(e.target.value) } })}
            />
          </label>
          <label>
            Euroclasse
            <input type="text" value={item.p.euroclass ?? ''} onChange={(e) => setItem({ ...item, p: { ...item.p, euroclass: e.target.value || undefined } })} />
          </label>
          <label>
            Référence Odoo
            <input type="text" value={item.p.odoo ?? ''} onChange={(e) => setItem({ ...item, p: { ...item.p, odoo: e.target.value || undefined } })} />
          </label>
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8, marginTop: 8 }}>
        <label>
          Source (fiche, DoP, norme…)
          <input type="text" value={src.ref} onChange={(e) => setSrc({ ref: e.target.value })} placeholder="ex. Fiche technique Rockwool … 2026" data-testid="edit-source" />
        </label>
        <label>
          Lien
          <input type="text" value={src.url ?? ''} onChange={(e) => setSrc({ url: e.target.value || undefined })} />
        </label>
        <label>
          Page / citation
          <input type="text" value={src.quote ?? ''} onChange={(e) => setSrc({ quote: e.target.value || undefined })} />
        </label>
        <label>
          Statut
          <select
            value={itemStatus(item)}
            onChange={(e) =>
              item.kind === 'material' ? setItem({ ...item, m: { ...item.m, status: e.target.value as Status } }) : setItem({ ...item, p: { ...item.p, status: e.target.value as Status } })
            }
          >
            <option value="known">vérifié sur la source</option>
            <option value="suggested">à vérifier</option>
            <option value="missing">manquant</option>
          </select>
        </label>
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <button className="btn primary small" onClick={onSave} data-testid="edit-save">
          💾 Enregistrer
        </button>
        <button className="btn small" onClick={onCancel}>
          Annuler
        </button>
      </div>
    </div>
  );
}


const VERIFIED_LABEL: Record<string, { text: string; color: string; title: string }> = {
  citation: { text: '✔ trouvé dans la page', color: 'var(--ok, #16a34a)', title: 'La valeur figure dans un extrait exact de la page renvoyé par la recherche' },
  quote: { text: '≈ dans l’extrait recopié', color: 'var(--warn, #d97706)', title: 'La valeur figure seulement dans l’extrait recopié par l’IA : à vérifier sur la page' },
  no: { text: '✖ pas retrouvé', color: 'var(--danger, #dc2626)', title: 'La valeur n’a été retrouvée dans aucun extrait : ne pas la garder sans la vérifier' },
};

/** « 🔎 Chercher une fiche (IA) » : la recherche, puis chaque valeur avec sa source, gardée ou non. */
function ProductSearch({ onClose, onUse }: { onClose: () => void; onUse: (a: AiProductAnswer, kept: Set<string>) => void }) {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<ProductKind | ''>('');
  const [thickness, setThickness] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [answer, setAnswer] = useState<AiProductAnswer | null>(null);
  const [kept, setKept] = useState<Set<string>>(new Set());
  const rows = answer ? aiRows(answer) : [];
  const run = async () => {
    setBusy(true);
    setErr('');
    setAnswer(null);
    try {
      const t = num(thickness);
      const a = await vem.searchThermalProduct({ query: query.trim(), ...(kind ? { kind } : {}), ...(t ? { thickness: t } : {}) });
      setAnswer(a);
      setKept(defaultKept(aiRows(a)));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 6, padding: 10, marginBottom: 10 }} data-testid="product-ai-dialog">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <b>🔎 Chercher la fiche d’un produit</b>
        <div style={{ flex: 1 }} />
        <button className="btn small" onClick={onClose}>
          ✕
        </button>
      </div>
      <div className="hint" style={{ margin: '4px 0 8px' }}>
        L’IA cherche la fiche du fabricant ou la déclaration des performances et recopie les valeurs avec leur page et un extrait. Elle ne calcule rien. Le produit créé reste « à vérifier » jusqu’à la confirmation sur la source. ≈ 1 à 2 minutes,
        quelques centimes.
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ex. Kingspan QuadCore AWP 120 mm, Rockwool Rockfit 433…" style={{ flex: 2, minWidth: 240 }} data-testid="product-ai-query" />
        <select value={kind} onChange={(e) => setKind(e.target.value as ProductKind | '')} style={{ width: 'auto' }} data-testid="product-ai-kind">
          <option value="">genre : ?</option>
          {Object.entries(KIND_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <input type="text" value={thickness} onChange={(e) => setThickness(e.target.value)} placeholder="épaisseur mm" style={{ width: 110 }} data-testid="product-ai-thickness" />
        <button className="btn primary small" disabled={busy || query.trim().length < 2} onClick={() => void run()} data-testid="product-ai-run">
          {busy ? 'Recherche…' : 'Chercher'}
        </button>
      </div>
      {err && <div className="error-box" style={{ marginTop: 8 }}>{err}</div>}
      {answer && (
        <div style={{ marginTop: 10 }} data-testid="product-ai-result">
          <div>
            <b>
              {answer.brand} {answer.name}
            </b>{' '}
            <span className="hint">({KIND_LABEL[answer.kind] ?? answer.kind})</span>
          </div>
          {rows.length ? (
            <table className="list" style={{ marginTop: 6 }}>
              <thead>
                <tr>
                  <th>Garder</th>
                  <th>Valeur</th>
                  <th />
                  <th>Contrôle</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} data-testid={`product-ai-row-${r.id}`}>
                    <td>
                      <input
                        type="checkbox"
                        checked={kept.has(r.id)}
                        onChange={(e) =>
                          setKept((k) => {
                            const n = new Set(k);
                            if (e.target.checked) n.add(r.id);
                            else n.delete(r.id);
                            return n;
                          })
                        }
                        data-testid={`product-ai-keep-${r.id}`}
                      />
                    </td>
                    <td>{r.label}</td>
                    <td>
                      <b>{r.text}</b>
                    </td>
                    <td style={{ color: VERIFIED_LABEL[r.verified].color }} title={VERIFIED_LABEL[r.verified].title}>
                      {VERIFIED_LABEL[r.verified].text}
                    </td>
                    <td style={{ maxWidth: 380 }}>
                      {r.url ? (
                        <a href={r.url} target="_blank" rel="noreferrer">
                          {r.title || r.url}
                        </a>
                      ) : (
                        '—'
                      )}
                      {r.quote && <div className="hint">« {r.quote.slice(0, 220)} »</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="warning" style={{ marginTop: 6 }}>Aucune valeur thermique trouvée.</div>
          )}
          {answer.questions.length > 0 && (
            <ul className="hint">
              {answer.questions.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ul>
          )}
          {answer.notes && <div className="hint">{answer.notes}</div>}
          {answer.usage?.costUsd != null && <div className="hint">Coût de la recherche ≈ {fmtNumber(answer.usage.costUsd, 2)} $</div>}
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn primary small" disabled={!kept.size} onClick={() => onUse(answer, kept)} data-testid="product-ai-use">
              Préremplir le produit avec ces valeurs
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** U déclarés saisis « 100 = 0,18 ; 120 = 0,15 » : texte libre pendant la frappe, relu à chaque changement. */
function DeclaredUInput({ value, onChange }: { value: ThermalProduct['declaredU']; onChange: (v: ThermalProduct['declaredU']) => void }) {
  const [text, setText] = useState(() => declaredUText(value));
  useEffect(() => {
    // valeur changée de l'extérieur (fiche IA, autre produit) : on la reprend
    if (declaredUText(parseDeclaredU(text)) !== declaredUText(value)) setText(declaredUText(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      type="text"
      value={text}
      placeholder="100 = 0,18 ; 120 = 0,15"
      onChange={(e) => {
        setText(e.target.value);
        onChange(parseDeclaredU(e.target.value));
      }}
      data-testid="edit-declared-u"
    />
  );
}
