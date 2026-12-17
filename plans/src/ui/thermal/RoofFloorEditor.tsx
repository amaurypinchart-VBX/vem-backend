// Étape 2 « Parois » : toiture et plancher composés couche par couche (A. Pinchart 01.12.2026 : « au niveau des toits et
// plancher je devrais aussi être plus libre »). Chaque couche = un matériau / produit de la bibliothèque et une
// épaisseur ; gîtes / solives : forme (C, tube, section pleine), dimensions, matière, entraxe ; couches en plus sur le
// panneau / la plaque, plafond sous les gîtes, couches sous tout le plancher. Tout est redessiné dans les coupes
// calculées (rives, jonctions, périodes, ponts ponctuels 3D) et dans la condensation (Glaser).
import { useMemo } from 'react';
import type { BuildLayer, JoistKind, ViewboxBuild } from '../../thermal/core/presets';
import type { ThermalLibrary } from '../../thermal/library/merge';
import { materialLookup } from '../../thermal/library/merge';
import { materialOptions } from './useThermalLibrary';
import { fmtNumber } from '../../thermal/core/units';
import type { FieldCheck } from '../../thermal/core/study';
import { compareFRsi, fRsiSentence, fmtFRsi } from '../../thermal/core/fRsiCompare';

type SetB = (f: (b: ViewboxBuild) => ViewboxBuild) => void;

const JOIST_MATERIALS: Array<[string, string]> = [
  ['ACIER', 'acier'],
  ['ALU', 'aluminium'],
  ['INOX', 'inox'],
  ['BOIS-RESINEUX-500', 'bois résineux'],
  ['BOIS-FEUILLU-700', 'bois feuillu'],
];

/** Couche de la construction depuis un matériau / produit de la bibliothèque (λ et nom de la bibliothèque). */
export function layerFrom(lib: ThermalLibrary, key: string, t: number, keep?: Partial<BuildLayer>): BuildLayer | null {
  const m = materialLookup(lib)(key);
  if (!m || !(m.lambda && m.lambda > 0)) return null;
  const p = lib.products.get(key);
  const skins = p?.kind === 'sandwich';
  return {
    t,
    lambda: m.lambda,
    material: key,
    name: `${m.name} ${fmtNumber(t, t < 1 ? 1 : 0)} mm`,
    ...(skins ? { skins: true, skin: keep?.skin ?? (/ALU/i.test(key) ? 'ALU' : 'ACIER') } : {}),
  };
}

function MatSelect({ lib, value, onChange, testid, none }: { lib: ThermalLibrary; value: string | undefined; onChange: (key: string) => void; testid?: string; none?: string }) {
  const options = useMemo(() => materialOptions(lib), [lib]);
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} style={{ maxWidth: 230 }} data-testid={testid}>
      {none !== undefined && <option value="">{none}</option>}
      {value && !options.some((g) => g.items.some((o) => o.value.replace(/^[mp]:/, '') === value)) && <option value={value}>{value}</option>}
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
  );
}

const numIn = (v: number, onChange: (n: number) => void, testid?: string, w = 64, step = 5) => (
  <input type="number" min={0} step={step} style={{ width: w }} value={Math.round(v * 10) / 10} onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))} data-testid={testid} />
);

const row: React.CSSProperties = { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', padding: '3px 0', borderBottom: '1px solid var(--line, #e5e7eb)' };
const side: React.CSSProperties = { fontWeight: 600, fontSize: 12 };

/** Une couche : matériau + épaisseur (+ ✕ pour une couche en plus). */
function LayerRow({ lib, label, l, onChange, onDelete, testid, tTestid, extra }: { lib: ThermalLibrary; label: string; l: BuildLayer; onChange: (l: BuildLayer) => void; onDelete?: () => void; testid: string; tTestid?: string; extra?: React.ReactNode }) {
  return (
    <div style={row} data-testid={testid}>
      <span style={{ width: 150 }}>{label}</span>
      <MatSelect
        lib={lib}
        value={l.material}
        onChange={(k) => {
          const n = layerFrom(lib, k, l.t, l);
          if (n) onChange(n);
        }}
        testid={`${testid}-material`}
      />
      {numIn(l.t, (t) => onChange({ ...l, t, name: l.name.replace(/[\d.,]+(?= mm)/, fmtNumber(t, t < 1 ? 1 : 0)) }), tTestid ?? `${testid}-t`)} mm
      <span className="hint">λ {fmtNumber(l.lambda, 3)}</span>
      {extra}
      {onDelete && (
        <button className="btn small" onClick={onDelete} title="Retirer cette couche" data-testid={`${testid}-del`}>
          ✕
        </button>
      )}
    </div>
  );
}

function JoistRow({ label, j, def, onChange, testid, hTestid }: { label: string; j: { b: number; h: number; t: number; spacing: number } & JoistKind; def: 'c' | 'tube'; onChange: (j: { b: number; h: number; t: number; spacing: number } & JoistKind) => void; testid: string; hTestid?: string }) {
  const shape = j.shape ?? def;
  return (
    <div style={row} data-testid={testid}>
      <span style={{ width: 150 }}>{label}</span>
      <select
        value={shape}
        onChange={(e) => {
          const s = e.target.value as 'c' | 'tube' | 'solid';
          onChange({ ...j, shape: s === def ? undefined : s, material: s === 'solid' ? (j.material && j.material.startsWith('BOIS') ? j.material : 'BOIS-RESINEUX-500') : j.material && !j.material.startsWith('BOIS') ? j.material : undefined });
        }}
        data-testid={`${testid}-shape`}
      >
        <option value="c">profil C</option>
        <option value="tube">tube</option>
        <option value="solid">section pleine (bois…)</option>
      </select>
      {numIn(j.b, (b) => onChange({ ...j, b }), `${testid}-b`, 56)} × {numIn(j.h, (h) => onChange({ ...j, h }), hTestid ?? `${testid}-h`, 56)}
      {shape !== 'solid' && <>× {numIn(j.t, (t) => onChange({ ...j, t: Math.max(0.5, t) }), `${testid}-t`, 48, 0.5)}</>} mm
      <select value={j.material ?? (shape === 'solid' ? 'BOIS-RESINEUX-500' : 'ACIER')} onChange={(e) => onChange({ ...j, material: e.target.value === 'ACIER' && shape !== 'solid' ? undefined : e.target.value })} data-testid={`${testid}-material`}>
        {JOIST_MATERIALS.filter(([k]) => (shape === 'solid' ? true : !k.startsWith('BOIS'))).map(([k, n]) => (
          <option key={k} value={k}>
            {n}
          </option>
        ))}
      </select>
      tous les {numIn(j.spacing, (spacing) => onChange({ ...j, spacing: Math.max(200, spacing) }), `${testid}-spacing`, 70, 50)} mm
    </div>
  );
}

/** Liste de couches en plus (ajouter / retirer / matériau / épaisseur). */
function ExtraLayers({ lib, title, list, setList, testid, addLabel, defaultKey }: { lib: ThermalLibrary; title: string; list: BuildLayer[]; setList: (l: BuildLayer[]) => void; testid: string; addLabel: string; defaultKey: string }) {
  return (
    <>
      {list.map((l, i) => (
        <LayerRow key={`${testid}-${i}`} lib={lib} label={`${title} ${list.length > 1 ? i + 1 : ''}`.trim()} l={l} testid={`${testid}-${i}`} onChange={(n) => setList(list.map((x, k) => (k === i ? n : x)))} onDelete={() => setList(list.filter((_, k) => k !== i))} />
      ))}
      <div style={{ padding: '2px 0' }}>
        <button
          className="btn small"
          onClick={() => {
            const n = layerFrom(lib, defaultKey, 18) ?? layerFrom(lib, 'OSB-650', 18);
            if (n) setList([...list, n]);
          }}
          data-testid={`${testid}-add`}
        >
          ＋ {addLabel}
        </button>
      </div>
    </>
  );
}

/**
 * Surface intérieure en partie courante au droit des gîtes / solives (point le plus froid de la période calculée en 2D)
 * contre le local le plus exigeant : une ligne froide au sol / au plafond sur toute la longueur de chaque profil.
 */
function FieldLine({ field, where, fix, testid }: { field?: FieldCheck; where: string; fix: string; testid: string }) {
  if (!field?.mould || field.fRsi === undefined) return null;
  const need = Math.max(field.mould.fMin, field.mould.fDew);
  const ok = field.mould.ok;
  return (
    <div className={ok ? 'hint' : undefined} style={ok ? { marginTop: 2 } : { marginTop: 4, padding: '4px 8px', borderRadius: 6, background: '#fef2f2', color: '#991b1b' }} data-testid={testid} data-ok={ok ? '1' : '0'}>
      {ok ? '✔' : '⚠'} Surface {where} ({field.name}) : {fmtNumber(field.thetaSi ?? NaN, 1)} °C aux conditions de calcul — fRsi {(() => { const c = compareFRsi(field.fRsi, need); return c ? fRsiSentence(c) : fmtFRsi(field.fRsi); })()} ({field.mould.zone})
      {!ok && (
        <>
          {' '}
          — {field.mould.dew ? 'condensation' : 'moisissure'} possible sur toute la longueur de chaque profil. Remède : {fix}.
        </>
      )}
    </div>
  );
}

export function RoofEditor({ b, setB, lib, U, field }: { b: ViewboxBuild; setB: SetB; lib: ThermalLibrary; U?: number; field?: FieldCheck }) {
  const r = b.roof;
  const set = (f: (x: ViewboxBuild['roof']) => ViewboxBuild['roof']) => setB((x) => ({ ...x, roof: f(x.roof) }));
  const above = r.above ?? [];
  return (
    <div data-testid="roof-editor">
      <b>Toiture</b> — U = {U === undefined ? '—' : fmtNumber(U, 3)} W/m²K <span className="hint">(gîtes comprises, calcul 2D)</span>
      <FieldLine field={field} where="sous les gîtes" fix="plafond isolé sous les gîtes (« Sous les gîtes » ci-dessous) ou gîtes moins conductrices" testid="roof-field" />
      <div style={{ ...side, color: '#1d4ed8', marginTop: 4 }}>EXTÉRIEUR ↑</div>
      <div style={row} data-testid="roof-membrane">
        <span style={{ width: 150 }}>Étanchéité</span>
        <MatSelect
          lib={lib}
          value={r.membrane?.material}
          none="— aucune —"
          onChange={(k) => set((x) => ({ ...x, membrane: k ? (layerFrom(lib, k, x.membrane?.t ?? 5) ?? x.membrane) : undefined }))}
          testid="roof-membrane-material"
        />
        {r.membrane && <>{numIn(r.membrane.t, (t) => set((x) => ({ ...x, membrane: x.membrane ? { ...x.membrane, t } : x.membrane })), 'roof-membrane-t', 56, 1)} mm</>}
      </div>
      {/* couches en plus sur le panneau : affichées du haut vers le bas */}
      <ExtraLayers
        lib={lib}
        title="Sur le panneau"
        list={[...above].reverse()}
        setList={(l) => set((x) => ({ ...x, above: l.length ? [...l].reverse() : undefined }))}
        testid="roof-above"
        addLabel="couche sur le panneau (isolant par-dessus, OSB…)"
        defaultKey="PIR-022"
      />
      <LayerRow lib={lib} label="Panneau" l={r.panel} testid="roof-panel-row" tTestid="roof-panel" onChange={(n) => set((x) => ({ ...x, panel: n }))} />
      <LayerRow
        lib={lib}
        label="Isolant entre gîtes"
        l={r.ins}
        testid="roof-ins-row"
        tTestid="roof-ins"
        onChange={(n) => set((x) => ({ ...x, ins: n }))}
        extra={
          <label className="hint">
            <input type="checkbox" checked={r.flush} onChange={(e) => set((x) => ({ ...x, flush: e.target.checked }))} data-testid="roof-flush" /> affleurant le dessus des gîtes
          </label>
        }
      />
      <JoistRow label="Gîtes" j={r.joist} def="c" onChange={(j) => set((x) => ({ ...x, joist: j }))} testid="roof-joist" />
      <ExtraLayers
        lib={lib}
        title="Sous les gîtes"
        list={r.below ?? []}
        setList={(l) => set((x) => ({ ...x, below: l.length ? l : undefined }))}
        testid="roof-below"
        addLabel="plafond sous les gîtes (plaque, isolant…)"
        defaultKey="PLATRE-900"
      />
      <div style={{ ...side, color: '#b91c1c' }}>INTÉRIEUR ↓</div>
      {(r.below ?? []).length > 0 && <div className="hint">Le plafond ferme le plénum au-dessus (compté comme une lame d’air fermée).</div>}
    </div>
  );
}

export function FloorEditor({ b, setB, lib, U, field }: { b: ViewboxBuild; setB: SetB; lib: ThermalLibrary; U?: number; field?: FieldCheck }) {
  const f = b.floor;
  const set = (g: (x: ViewboxBuild['floor']) => ViewboxBuild['floor']) => setB((x) => ({ ...x, floor: g(x.floor) }));
  const above = f.above ?? [];
  return (
    <div data-testid="floor-editor">
      <b>Plancher</b> — U = {U === undefined ? '—' : fmtNumber(U, 3)} W/m²K <span className="hint">(solives comprises, calcul 2D, dessous à l’air extérieur)</span>
      <FieldLine field={field} where="au-dessus des solives" fix="isolant continu sous les solives (≥ 20 mm de PIR : « Isolant continu dessous ») ou rupteur entre solive et plaque" testid="floor-field" />
      <div style={{ ...side, color: '#b91c1c', marginTop: 4 }}>INTÉRIEUR ↑</div>
      <div style={row} data-testid="floor-finish">
        <span style={{ width: 150 }}>Revêtement</span>
        <MatSelect lib={lib} value={f.finish?.material} none="— aucun —" onChange={(k) => set((x) => ({ ...x, finish: k ? (layerFrom(lib, k, x.finish?.t ?? 5) ?? x.finish) : undefined }))} testid="floor-finish-material" />
        {f.finish && <>{numIn(f.finish.t, (t) => set((x) => ({ ...x, finish: x.finish ? { ...x.finish, t } : x.finish })), 'floor-finish-t', 56, 1)} mm</>}
      </div>
      <ExtraLayers
        lib={lib}
        title="Sur la plaque"
        list={[...above].reverse()}
        setList={(l) => set((x) => ({ ...x, above: l.length ? [...l].reverse() : undefined }))}
        testid="floor-above"
        addLabel="couche sur la plaque (isolant, chape…)"
        defaultKey="PIR-022"
      />
      <LayerRow lib={lib} label="Plaque" l={f.board} testid="floor-board" onChange={(n) => set((x) => ({ ...x, board: n }))} />
      <LayerRow lib={lib} label="Isolant entre solives" l={f.ins} testid="floor-ins-row" tTestid="floor-ins" onChange={(n) => set((x) => ({ ...x, ins: n }))} />
      <JoistRow label="Solives" j={f.joist} def="tube" onChange={(j) => set((x) => ({ ...x, joist: j }))} testid="floor-joist" hTestid="floor-joist-h" />
      <div style={row} data-testid="floor-under-row">
        <span style={{ width: 150 }}>Isolant continu dessous</span>
        <MatSelect lib={lib} value={f.under?.material ?? 'PIR-022'} onChange={(k) => set((x) => ({ ...x, under: x.under ? (layerFrom(lib, k, x.under.t) ?? x.under) : x.under }))} testid="floor-under-material" />
        {numIn(f.under?.t ?? 0, (t) => set((x) => ({ ...x, under: t > 0 ? (layerFrom(lib, x.under?.material ?? 'PIR-022', t) ?? { t, lambda: 0.022, material: 'PIR-022', name: `PIR ${t} mm sous le plancher` }) : undefined })), 'floor-under', 56)} mm
        <span className="hint">0 = aucun</span>
      </div>
      <ExtraLayers
        lib={lib}
        title="Sous tout le plancher"
        list={f.below ?? []}
        setList={(l) => set((x) => ({ ...x, below: l.length ? l : undefined }))}
        testid="floor-below"
        addLabel="couche sous tout le plancher (plaque de protection…)"
        defaultKey="FIBRE-CIMENT-1400"
      />
      <div style={{ ...side, color: '#1d4ed8' }}>EXTÉRIEUR ↓</div>
    </div>
  );
}
