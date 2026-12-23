// Panneau de droite de l'éditeur : propriétés de l'élément sélectionné, de la planche, et cartouche du jeu.
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { SceneIndex } from '../../core/types';
import type { ViewKind } from '../../core/views';
import { VIEW_LABELS } from '../../core/views';
import { subsetAll, subsetForLevel, subsetForModule, subsetForModules } from '../../core/subset';
import type { LoadedScene } from '../../scene/loadedScene';
import type { SavedCapture } from '../../api/vem';
import type { PickableImage } from '../../sheets/images';
import { imageDpi } from '../../sheets/images';
import { CaptureGrid } from './CapturePicker';
import { DETAILS, DETAIL_SCALES, detailRect, detailScale } from '../../sheets/details';
import type { PaintLegendItem } from '../../sheets/types';
import { PAINT_LEGEND_TITLE } from '../../sheets/paintSheet';
import type { DetailItem, DimensionItem, DrawingSet, DrawingSetUnit, Image3dItem, LabelItem, Person, Sheet, SheetItem, SymbolItem, SymbolLegendItem, TextItem, TitleBlockData, ViewportItem } from '../../sheets/types';
import { SYMBOLS, SYMBOL_BY_KEY, SYMBOL_FAMILIES, SYMBOL_LEGEND_TITLE, SYMBOL_SIZE, symbolColor } from '../../sheets/symbols';
import { SymbolIcon } from '../../sheets/SheetSvg';
import { templateScale } from '../../sheets/template';
import { dimGeometry, formatDim } from '../../sheets/dimensions';
import { dimensionInput } from '../../sheets/SheetSvg';
import { STANDARD_SCALES, fitScale } from '../../sheets/scales';
import type { ViewportData } from '../../sheets/SheetSvg';
import { actions, useEditor } from '../../sheets/store';
import { ViewportHide } from './HideControls';

/** Libellés fréquents des planches Viewbox (repères). */
export const FREQUENT_LABELS = ['Bleu extérieur', 'Blanc intérieur', 'Pas peindre', 'Pas peinture', 'Vitre', 'Blanc/Blanc', 'Bleu', 'Blanc'];

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="prop-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

type Scope = { kind: 'all' } | { kind: 'level'; level: number } | { kind: 'module'; moduleId: string } | { kind: 'unit'; n: number } | { kind: 'custom' };

function subsetForUnit(index: SceneIndex, u: DrawingSetUnit): string[] {
  return [...subsetForModules(index, u.moduleIds), ...u.commonIds];
}

function scopeOf(vp: ViewportItem, index: SceneIndex, units: DrawingSetUnit[]): Scope {
  const f = vp.request.view.kind !== 'custom' ? vp.request.view.frame : 'world';
  if (typeof f === 'object') return { kind: 'module', moduleId: f.moduleId };
  const inc = new Set(vp.request.subset.include);
  const same = (s: string[]) => s.length === inc.size && s.every((id) => inc.has(id));
  if (same(subsetAll(index))) return { kind: 'all' };
  for (const u of units) if (same(subsetForUnit(index, u))) return { kind: 'unit', n: u.n };
  for (const lv of index.levels) if (index.levels.length > 1 && same(subsetForLevel(index, lv.level))) return { kind: 'level', level: lv.level };
  return { kind: 'custom' };
}

function ViewportProps({
  vp,
  data,
  scene,
  units,
  onAutoDimension,
  onSetInclude,
  dimCount,
  onHideTool,
  onSetWide,
  onDimFrames,
  onLayerDims,
}: {
  vp: ViewportItem;
  data?: ViewportData;
  scene: LoadedScene;
  units: DrawingSetUnit[];
  onAutoDimension: () => void;
  onSetInclude: (include: string[], label: string) => Promise<void>;
  dimCount: number;
  onHideTool?: () => void;
  onSetWide?: () => void;
  onDimFrames?: (on: boolean) => void;
  onLayerDims?: (mode: 'roof' | 'floor' | null) => void;
}) {
  const { index } = scene;
  const scope = scopeOf(vp, index, units);
  const kind = vp.request.view.kind === 'custom' ? 'top' : vp.request.view.kind;
  const setReq = (patch: Partial<ViewportItem['request']>, label: string, extra: Partial<ViewportItem> = {}) => {
    // autre direction de vue ou autre sous-ensemble : les cotes de cette vue ne correspondent plus au dessin
    const viewChanged = !!patch.view && JSON.stringify(patch.view) !== JSON.stringify(vp.request.view);
    const subsetChanged = !!patch.subset && JSON.stringify(patch.subset.include) !== JSON.stringify(vp.request.subset.include);
    useEditor.getState().apply(label, (d) => {
      for (const s of d.sheets) {
        const it = s.items.find((i) => i.id === vp.id);
        if (!it) continue;
        Object.assign(it, { request: { ...vp.request, ...patch }, lineworkKey: undefined, center: undefined, ...extra });
        if (viewChanged || subsetChanged) s.items = s.items.filter((i) => !(i.type === 'dimension' && i.viewportId === vp.id && (viewChanged || i.auto)));
      }
    });
  };
  const setScope = (v: string) => {
    const unit = v.startsWith('u:') ? units.find((u) => u.n === Number(v.slice(2))) : undefined;
    const s: Scope =
      v === 'all' ? { kind: 'all' } : unit ? { kind: 'unit', n: unit.n } : v.startsWith('l:') ? { kind: 'level', level: Number(v.slice(2)) } : { kind: 'module', moduleId: v.slice(2) };
    const include =
      s.kind === 'module' ? subsetForModule(index, s.moduleId) : s.kind === 'level' ? subsetForLevel(index, s.level) : unit ? subsetForUnit(index, unit) : subsetAll(index);
    const frame = s.kind === 'module' ? { moduleId: s.moduleId } : ('world' as const);
    setReq({ subset: { ...vp.request.subset, include }, view: { kind, frame } }, 'Changer le sous-ensemble', { scale: 0 });
  };
  // unités affichées (vues du monde) : une unité est affichée si l'une de ses Viewbox est dans le sous-ensemble
  const worldView = vp.request.view.kind === 'custom' || typeof vp.request.view.frame !== 'object';
  const include = vp.request.subset.include;
  const nodeOf = useMemo(() => new Map(index.modules.map((m) => [m.id, m.nodeId])), [index]);
  const shown = units.filter((u) => u.moduleIds.some((id) => include.includes(nodeOf.get(id) ?? ''))).map((u) => u.n);
  // choix en cours (plusieurs unités) : la vue n'est recalculée qu'une fois, sur « Appliquer »
  const [pending, setPending] = useState<number[] | null>(null);
  const [applying, setApplying] = useState(false);
  useEffect(() => {
    setPending(null);
    setApplying(false);
  }, [vp.id, include]);
  const chosen = pending ?? shown;
  const changed = chosen.length !== shown.length || chosen.some((n) => !shown.includes(n));
  const applyUnits = () => {
    let next = include;
    for (const u of units) {
      const own = new Set(subsetForUnit(index, u));
      const on = shown.includes(u.n);
      if (chosen.includes(u.n) && !on) next = [...next.filter((id) => !own.has(id)), ...own];
      else if (!chosen.includes(u.n) && on) next = next.filter((id) => !own.has(id));
    }
    setApplying(true);
    void onSetInclude(next, `Unités affichées : ${units.filter((u) => chosen.includes(u.n)).map((u) => u.name).join(', ')}`).finally(() => setApplying(false));
  };
  const fitNow = () => {
    if (!data?.lw) return;
    const b = data.lw.boundsMm;
    actions.updateItem(vp.id, { scale: fitScale(b, vp.rect), center: [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2] } as Partial<SheetItem>, 'Ajuster au cadre');
  };
  return (
    <>
      <Field label="Titre">
        <div className="row">
          <input type="text" value={vp.label ?? ''} onChange={(e) => actions.updateItem(vp.id, { label: e.target.value } as Partial<SheetItem>, 'Titre de vue')} style={{ flex: 1, width: 'auto' }} />
          <input type="checkbox" checked={vp.showLabel} onChange={(e) => actions.updateItem(vp.id, { showLabel: e.target.checked } as Partial<SheetItem>, 'Titre de vue')} title="Afficher le titre" />
        </div>
      </Field>
      <Field label="Sous-ensemble">
        <select
          value={scope.kind === 'level' ? `l:${scope.level}` : scope.kind === 'module' ? `m:${scope.moduleId}` : scope.kind === 'unit' ? `u:${scope.n}` : scope.kind}
          onChange={(e) => setScope(e.target.value)}
        >
          {scope.kind === 'custom' && (
            <option value="custom" disabled>
              Sélection personnalisée
            </option>
          )}
          <option value="all">Tout le modèle</option>
          {units.map((u) => (
            <option key={u.n} value={`u:${u.n}`}>
              Unité {u.n} · {u.name}
            </option>
          ))}
          {index.levels.length > 1 &&
            index.levels.map((l) => (
              <option key={l.level} value={`l:${l.level}`}>
                {l.label}
              </option>
            ))}
          {[...index.modules]
            .sort((a, b) => a.id.localeCompare(b.id))
            .map((m) => (
              <option key={m.id} value={`m:${m.id}`}>
                {m.id} (vues relatives à la Viewbox)
              </option>
            ))}
        </select>
      </Field>
      {worldView && units.length > 1 && (
        <div className="prop-field unit-choice" title="Coche les unités à montrer dans cette vue (utile en vue de face quand les unités se superposent), puis « Appliquer »">
          <span>Unités affichées</span>
          <div className="unit-checks">
            {units.map((u) => (
              <label key={u.n} className="check">
                <input
                  type="checkbox"
                  checked={chosen.includes(u.n)}
                  disabled={applying}
                  onChange={(e) => setPending(e.target.checked ? [...chosen, u.n].sort((a, b) => a - b) : chosen.filter((n) => n !== u.n))}
                />
                {u.name}
              </label>
            ))}
          </div>
          {changed && (
            <div className="row">
              <button className="btn small primary" disabled={!chosen.length || applying} onClick={applyUnits}>
                {applying ? 'Calcul…' : 'Appliquer'}
              </button>
              <button className="btn small ghost" disabled={applying} onClick={() => setPending(null)}>
                Annuler
              </button>
              {!chosen.length && <span className="hint">au moins une unité</span>}
            </div>
          )}
        </div>
      )}
      <Field label="Vue">
        <select value={kind} onChange={(e) => setReq({ view: { kind: e.target.value as ViewKind, frame: vp.request.view.kind === 'custom' ? 'world' : vp.request.view.frame } }, 'Changer la vue', { scale: 0 })}>
          {(['top', 'front', 'back', 'left', 'right', 'bottom'] as ViewKind[]).map((k) => (
            <option key={k} value={k}>
              {VIEW_LABELS[k]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Échelle">
        <div className="row">
          <select value={vp.scale} onChange={(e) => actions.updateItem(vp.id, { scale: Number(e.target.value) } as Partial<SheetItem>, 'Échelle')} style={{ flex: 1, width: 'auto' }}>
            {!STANDARD_SCALES.includes(vp.scale) && <option value={vp.scale}>{vp.scale ? `1:${vp.scale}` : '—'}</option>}
            {STANDARD_SCALES.map((s) => (
              <option key={s} value={s}>
                1:{s}
              </option>
            ))}
          </select>
          <button className="btn small" disabled={!data?.lw} onClick={fitNow} title="Plus grande échelle normalisée qui tient dans le cadre, vue recentrée">
            Ajuster
          </button>
        </div>
      </Field>
      {vp.frameView && <div className="hint">Vue de détail du cadre textile {vp.frameView.ref} (cadre seul, vu de face) : « Coter automatiquement » pose sa largeur et sa hauteur hors tout.</div>}
      {vp.custom && onLayerDims && (
        <Field label="Coter les couches (détail coupé)">
          <select value={vp.layerDims ?? ''} data-testid="vp-layer-dims" onChange={(e) => onLayerDims((e.target.value || null) as 'roof' | 'floor' | null)}>
            <option value="">non</option>
            <option value="roof">toiture : panneau, acier, vide technique, plafond…</option>
            <option value="floor">plancher : revêtement, contreplaqué, structure…</option>
          </select>
        </Field>
      )}
      {!vp.custom && (
        <ViewportHide
          key={vp.id}
          vp={vp}
          scene={scene}
          onRequest={(req, label) =>
            useEditor.getState().apply(label, (d) => {
              for (const s of d.sheets) {
                const it = s.items.find((i) => i.id === vp.id) as ViewportItem | undefined;
                if (!it) continue;
                // même échelle, même cadrage : seul le calcul de la vue est refait (les cotes restent ancrées en 3D)
                it.request = req;
                delete it.lineworkKey;
              }
            })
          }
          onHideTool={onHideTool}
          onSetWide={onSetWide}
          onDimFrames={onDimFrames}
        />
      )}
      <Field label="Peinture">
        <select
          value={vp.paint ?? 'marks'}
          data-testid="vp-paint"
          onChange={(e) => actions.updateItem(vp.id, { paint: e.target.value === 'marks' ? undefined : e.target.value } as Partial<SheetItem>, 'Peinture sur la vue')}
        >
          <option value="marks">Repères (faces peintes visibles)</option>
          <option value="fill">Couleurs (hachures) + repères</option>
          <option value="off">Rien</option>
        </select>
      </Field>
      <div className="prop-checks">
        <label className="check">
          <input type="checkbox" checked={vp.request.style.glassTransparent} onChange={(e) => setReq({ style: { ...vp.request.style, glassTransparent: e.target.checked } }, 'Style')} />
          Vitres transparentes
        </label>
        <label className="check">
          <input type="checkbox" checked={vp.request.style.hiddenLines} onChange={(e) => setReq({ style: { ...vp.request.style, hiddenLines: e.target.checked } }, 'Style')} />
          Lignes cachées
        </label>
        <label className="check">
          <input type="checkbox" checked={vp.request.style.colorByCategory} onChange={(e) => setReq({ style: { ...vp.request.style, colorByCategory: e.target.checked } }, 'Style')} />
          Colorer par catégorie (dessus)
        </label>
        <label className="check" title="Vues de face : hachure « // » sur les vitres visibles, croix sur les murs visibles (comme sur les plans Viewbox), portes dans leur couleur de légende">
          <input type="checkbox" checked={!!vp.request.style.facadeMarks} onChange={(e) => setReq({ style: { ...vp.request.style, facadeMarks: e.target.checked } }, 'Repères façade')} />
          Repères façade (vitres //, murs ✕, portes)
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={!!vp.overlays?.moduleOutlines}
            onChange={(e) => actions.updateItem(vp.id, { overlays: { ...vp.overlays, moduleOutlines: e.target.checked } } as Partial<SheetItem>, 'Contours des Viewbox')}
          />
          Contour des Viewbox
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={!!vp.overlays?.moduleNumbers}
            onChange={(e) => actions.updateItem(vp.id, { overlays: { ...vp.overlays, moduleNumbers: e.target.checked } } as Partial<SheetItem>, 'Numéros des Viewbox')}
          />
          Numéros des Viewbox
        </label>
        {!!vp.overlays?.units?.length && (
          <label className="check">
            <input
              type="checkbox"
              checked={!vp.overlays.hideUnits}
              onChange={(e) => actions.updateItem(vp.id, { overlays: { ...vp.overlays, hideUnits: !e.target.checked } } as Partial<SheetItem>, 'Cadres des unités')}
            />
            Cadre et nom des unités
          </label>
        )}
      </div>
      <div className="row">
        <button className="btn small primary" disabled={!data?.lw} onClick={onAutoDimension} title="Cotes en chaîne et totales, placées à l’extérieur du dessin ; l’échelle est ajustée pour qu’elles tiennent dans le cadre">
          📏 Coter automatiquement
        </button>
        {dimCount > 0 && <span className="hint">{dimCount} cote(s)</span>}
      </div>
      {data?.stale && (
        <div className="stale-box">
          Le modèle a changé depuis la mise en page de cette vue.{' '}
          <button className="btn small primary" onClick={() => actions.updateItem(vp.id, { lineworkKey: undefined, center: undefined } as Partial<SheetItem>, 'Recalculer')}>
            Recalculer
          </button>
        </div>
      )}
      <div className="hint">Alt + glisser dans la vue : recadrer son contenu.</div>
    </>
  );
}

function DimensionProps({ dim, sheet, viewData }: { dim: DimensionItem; sheet: Sheet; viewData: (vp: ViewportItem) => ViewportData | undefined }) {
  const input = dimensionInput(dim, sheet, viewData);
  const values = input ? dimGeometry({ ...input, textOverride: undefined }).values : [];
  return (
    <>
      <div className="hint">
        {dim.kind === 'chain' ? 'Cote en chaîne' : 'Cote'} {dim.orient === 'h' ? 'horizontale' : dim.orient === 'v' ? 'verticale' : 'alignée'}
        {dim.auto ? ' · automatique' : ''} : {values.map((v) => formatDim(v)).join(' + ') || 'vue non calculée'}
      </div>
      {dim.kind === 'linear' && (
        <Field label="Texte imposé (sinon la mesure)">
          <input
            type="text"
            placeholder={values[0] !== undefined ? formatDim(values[0]) : ''}
            value={dim.textOverride ?? ''}
            onChange={(e) => actions.updateItem(dim.id, { textOverride: e.target.value || undefined } as Partial<SheetItem>, 'Texte de cote')}
          />
        </Field>
      )}
      <Field label="Extrémités">
        <select value={dim.ends ?? 'tick'} onChange={(e) => actions.updateItem(dim.id, { ends: e.target.value } as Partial<SheetItem>, 'Extrémités de cote')}>
          <option value="tick">Tick oblique (architecte)</option>
          <option value="arrow">Flèches pleines</option>
        </select>
      </Field>
      <Field label="Distance au dessin (mm)">
        <input
          type="number"
          step={1}
          value={Math.round(dim.offsetMm * 10) / 10}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (v) actions.updateItem(dim.id, { offsetMm: v } as Partial<SheetItem>, 'Position de cote');
          }}
        />
      </Field>
      <div className="hint">Glisser la cote pour l’éloigner ou la rapprocher. Elle suit la vue (échelle, cadrage, recalcul du modèle).</div>
    </>
  );
}

function LabelProps({ label, suggestions }: { label: LabelItem; suggestions: string[] }) {
  return (
    <>
      <Field label="Texte">
        <input type="text" value={label.text} autoFocus onChange={(e) => actions.updateItem(label.id, { text: e.target.value } as Partial<SheetItem>, 'Texte du repère')} />
      </Field>
      <Field label="Style">
        <select value={label.style} onChange={(e) => actions.updateItem(label.id, { style: e.target.value } as Partial<SheetItem>, 'Style du repère')}>
          <option value="bold">Gras</option>
          <option value="normal">Normal</option>
        </select>
      </Field>
      <div className="suggestions">
        {[...new Set([...suggestions, ...FREQUENT_LABELS])].map((s) => (
          <button key={s} className="btn small ghost" onClick={() => actions.updateItem(label.id, { text: s } as Partial<SheetItem>, 'Texte du repère')}>
            {s}
          </button>
        ))}
      </div>
      <div className="hint">{label.anchor3d ? 'Ancré sur un point du modèle : il suit la vue.' : 'Ancré sur la planche.'}</div>
    </>
  );
}

function SymbolProps({ it, sheet }: { it: SymbolItem; sheet: Sheet }) {
  const def = SYMBOL_BY_KEY.get(it.symbol);
  const k = templateScale(sheet.paper);
  const up = (patch: Partial<SymbolItem>, label: string) => actions.updateItem(it.id, patch as Partial<SheetItem>, label);
  const rot = it.rotation ?? 0;
  const turn = (d: number) => up({ rotation: (((rot + d) % 360) + 360) % 360 }, 'Tourner le symbole');
  const vp = it.viewportId ? (sheet.items.find((i) => i.id === it.viewportId) as ViewportItem | undefined) : undefined;
  return (
    <>
      <div className="row" style={{ gap: 8, alignItems: 'center', marginBottom: 6 }}>
        <SymbolIcon symbol={it.symbol} px={34} />
        <b>{def?.label.fr ?? it.symbol}</b>
      </div>
      <Field label="Symbole">
        <select value={it.symbol} onChange={(e) => up({ symbol: e.target.value }, 'Changer de symbole')}>
          {SYMBOL_FAMILIES.map((f) => (
            <optgroup key={f.key} label={f.label.fr}>
              {SYMBOLS.filter((x) => x.family === f.key).map((x) => (
                <option key={x.key} value={x.key}>
                  {x.label.fr}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </Field>
      <Field label="Repère / circuit (texte à côté)">
        <input type="text" value={it.note ?? ''} placeholder="ex. C3, 32 A, IP44" onChange={(e) => up({ note: e.target.value || undefined }, 'Texte du symbole')} />
      </Field>
      {!def?.linear && (
        <Field label="Hauteur de pose (cm au-dessus du sol fini)">
          <input
            type="number"
            min={0}
            max={1000}
            step={5}
            value={it.heightMm ? it.heightMm / 10 : ''}
            placeholder="ex. 110 → « h 1,10 m »"
            onChange={(e) => up({ heightMm: Number(e.target.value) > 0 ? Number(e.target.value) * 10 : undefined }, 'Hauteur de pose')}
          />
        </Field>
      )}
      {def?.linear && (
        <Field label="Longueur réelle (mm)">
          <input type="number" min={100} max={50000} step={100} value={it.length ?? def.length ?? 1000} onChange={(e) => up({ length: Math.max(100, Number(e.target.value) || 1000) }, 'Longueur du symbole')} />
        </Field>
      )}
      <div className="prop-field">
        <span>Orientation ({Math.round(rot)}°)</span>
        <div className="row" style={{ gap: 4 }}>
          <button className="btn small" onClick={() => turn(-90)} title="Tourner de 90° vers la gauche">
            ⟲ 90°
          </button>
          <button className="btn small" onClick={() => turn(90)} title="Tourner de 90° vers la droite">
            ⟳ 90°
          </button>
          <button className="btn small" onClick={() => turn(180)} title="Retourner (autre côté du mur)">
            ⇅ 180°
          </button>
          <input type="number" step={5} value={Math.round(rot * 10) / 10} style={{ width: 70 }} onChange={(e) => up({ rotation: (((Number(e.target.value) || 0) % 360) + 360) % 360 }, 'Tourner le symbole')} />
        </div>
      </div>
      <Field label="Taille sur le papier (mm)">
        <input type="number" min={2} max={20} step={0.5} value={Math.round((it.size ?? SYMBOL_SIZE * k) * 10) / 10} onChange={(e) => up({ size: Math.max(2, Number(e.target.value) || SYMBOL_SIZE * k) }, 'Taille du symbole')} />
      </Field>
      <Field label="Couleur">
        <div className="row" style={{ gap: 6 }}>
          <input type="color" value={it.color ?? (def ? symbolColor(def) : '#000000')} onChange={(e) => up({ color: e.target.value }, 'Couleur du symbole')} />
          <button className="btn small ghost" disabled={!it.color} onClick={() => up({ color: undefined }, 'Couleur du symbole')}>
            Couleur du corps d’état
          </button>
          <button className="btn small ghost" onClick={() => up({ color: '#000000' }, 'Couleur du symbole')}>
            Noir
          </button>
        </div>
      </Field>
      <div className="hint">
        {vp ? `Attaché à la vue « ${vp.label ?? 'sans titre'} » : il suit son échelle et son cadrage.` : 'Fixe sur la planche (posé hors d’une vue).'} Glisser pour le déplacer ; Ctrl+C / Ctrl+V pour le
        répéter.
      </div>
    </>
  );
}

function SymbolLegendProps({ it }: { it: SymbolLegendItem }) {
  const up = (patch: Partial<SymbolLegendItem>, label: string) => actions.updateItem(it.id, patch as Partial<SheetItem>, label);
  return (
    <>
      <Field label="Titre">
        <input type="text" value={it.title ?? ''} placeholder={SYMBOL_LEGEND_TITLE[it.lang]} onChange={(e) => up({ title: e.target.value || undefined }, 'Titre de la légende')} />
      </Field>
      <Field label="Langue">
        <select value={it.lang} onChange={(e) => up({ lang: e.target.value as SymbolLegendItem['lang'] }, 'Langue de la légende')}>
          <option value="fr">Français</option>
          <option value="en">English</option>
          <option value="de">Deutsch</option>
        </select>
      </Field>
      <label className="check">
        <input type="checkbox" checked={it.counts} onChange={(e) => up({ counts: e.target.checked }, 'Quantités de la légende')} /> Nombre posé à côté de chaque symbole
      </label>
      <div className="hint">La légende liste automatiquement les symboles posés sur cette planche. Poignées : agrandir le cadre.</div>
    </>
  );
}

function PaintLegendProps({ it }: { it: PaintLegendItem }) {
  const up = (patch: Partial<PaintLegendItem>, label: string) => actions.updateItem(it.id, patch as Partial<SheetItem>, label);
  return (
    <>
      <Field label="Titre">
        <input type="text" value={it.title ?? ''} placeholder={PAINT_LEGEND_TITLE[it.lang]} onChange={(e) => up({ title: e.target.value || undefined }, 'Titre de la légende')} />
      </Field>
      <Field label="Langue">
        <select value={it.lang} onChange={(e) => up({ lang: e.target.value as PaintLegendItem['lang'] }, 'Langue de la légende')}>
          <option value="fr">Français</option>
          <option value="en">English</option>
          <option value="de">Deutsch</option>
        </select>
      </Field>
      <Field label="Couleurs listées">
        <select value={it.scope} onChange={(e) => up({ scope: e.target.value as PaintLegendItem['scope'] }, 'Couleurs de la légende')}>
          <option value="sheet">Visibles sur cette planche</option>
          <option value="set">Tout le jeu</option>
        </select>
      </Field>
      <label className="check">
        <input type="checkbox" checked={it.areas} onChange={(e) => up({ areas: e.target.checked }, 'Surfaces de la légende')} /> Surface peinte (m²) à côté de chaque couleur
      </label>
      <div className="hint">Repère, code RAL, nom et finition de chaque couleur ; surfaces de tout le modèle.</div>
    </>
  );
}

function TextProps({ t }: { t: TextItem }) {
  return (
    <>
      <Field label="Texte">
        <textarea rows={4} value={t.text} onChange={(e) => actions.updateItem(t.id, { text: e.target.value } as Partial<SheetItem>, 'Texte')} />
      </Field>
      <Field label="Hauteur (mm)">
        <input type="number" min={1} max={60} step={0.5} value={t.size} onChange={(e) => actions.updateItem(t.id, { size: Number(e.target.value) || 3 } as Partial<SheetItem>, 'Taille du texte')} />
      </Field>
      <div className="prop-checks">
        <label className="check">
          <input type="checkbox" checked={!!t.bold} onChange={(e) => actions.updateItem(t.id, { bold: e.target.checked } as Partial<SheetItem>, 'Gras')} />
          Gras
        </label>
        <label className="check">
          <input type="checkbox" checked={t.font === 'sans'} onChange={(e) => actions.updateItem(t.id, { font: e.target.checked ? 'sans' : 'serif' } as Partial<SheetItem>, 'Police')} />
          Police Arial
        </label>
        <select value={t.align ?? 'left'} onChange={(e) => actions.updateItem(t.id, { align: e.target.value } as Partial<SheetItem>, 'Alignement')} style={{ width: 110 }}>
          <option value="left">À gauche</option>
          <option value="center">Centré</option>
          <option value="right">À droite</option>
        </select>
      </div>
    </>
  );
}

function ImageProps({
  it,
  captures,
  otherImages,
  onPick,
  onOpenPicker,
  onRecapture,
}: {
  it: Image3dItem;
  captures: SavedCapture[];
  otherImages: PickableImage[];
  onPick: (img: PickableImage) => void;
  onOpenPicker: () => void;
  onRecapture: (view: string) => void;
}) {
  const [view, setView] = useState('iso-sw|perspective');
  if (it.imported) {
    const dpi = imageDpi(it);
    return (
      <>
        <button className="btn small" onClick={onOpenPicker} data-testid="replace-image">
          🖼 Remplacer l’image…
        </button>
        <Field label="Titre">
          <div className="row">
            <input type="text" value={it.label ?? ''} onChange={(e) => actions.updateItem(it.id, { label: e.target.value } as Partial<SheetItem>, 'Titre')} style={{ flex: 1, width: 'auto' }} />
            <input type="checkbox" title="Afficher le titre sur la planche" checked={!!it.showLabel} onChange={(e) => actions.updateItem(it.id, { showLabel: e.target.checked } as Partial<SheetItem>, 'Titre')} />
          </div>
        </Field>
        <div className="hint">
          Image {it.width} × {it.height} px, soit {dpi} dpi à cette taille.
          {dpi < 100 && ' ⚠ Elle sera floue à l’impression : réduis-la ou prends une image plus grande.'} Un coin garde les proportions.
        </div>
      </>
    );
  }
  return (
    <>
      {it.retake && (
        <div className="stale-box">
          Image de la planche d’origine (autre Viewbox).{' '}
          <button className="btn small" onClick={() => onRecapture(view)}>
            📷 Recapturer
          </button>
        </div>
      )}
      <div className="prop-field">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span>Choisir parmi les captures ({captures.length})</span>
          <button className="btn small ghost" onClick={onOpenPicker} title="Grande liste (aussi : double-clic sur l’image)">
            ⤢ Agrandir
          </button>
        </div>
        <CaptureGrid captures={captures} others={otherImages} current={it.url} onPick={onPick} />
      </div>
      <Field label="Titre">
        <div className="row">
          <input type="text" value={it.label ?? ''} onChange={(e) => actions.updateItem(it.id, { label: e.target.value } as Partial<SheetItem>, 'Titre')} style={{ flex: 1, width: 'auto' }} />
          <input type="checkbox" checked={!!it.showLabel} onChange={(e) => actions.updateItem(it.id, { showLabel: e.target.checked } as Partial<SheetItem>, 'Titre')} />
        </div>
      </Field>
      <Field label="Ou capture automatique (tout le modèle)">
        <div className="row">
          <select value={view} onChange={(e) => setView(e.target.value)} style={{ flex: 1, width: 'auto' }}>
            {['iso-sw', 'iso-se', 'iso-nw', 'iso-ne'].map((k) => (
              <optgroup key={k} label={k.replace('iso-', 'Iso ').toUpperCase().replace('W', 'O')}>
                <option value={`${k}|perspective`}>{k.replace('iso-', 'Iso ').toUpperCase().replace('W', 'O')} — perspective</option>
                <option value={`${k}|orthographic`}>{k.replace('iso-', 'Iso ').toUpperCase().replace('W', 'O')} — axonométrie</option>
              </optgroup>
            ))}
          </select>
          <button className="btn small" onClick={() => onRecapture(view)}>
            Capturer
          </button>
        </div>
      </Field>
      <div className="hint">Image {it.width} × {it.height} px (seul élément non vectoriel de la planche).</div>
    </>
  );
}

function DetailProps({ it }: { it: DetailItem }) {
  const dt = DETAILS[it.detail];
  if (!dt) return <div className="hint">Détail inconnu : {it.detail}</div>;
  const scale = detailScale(dt, it.rect);
  return (
    <>
      <Field label="Titre">
        <div className="row">
          <input type="text" value={it.label ?? ''} onChange={(e) => actions.updateItem(it.id, { label: e.target.value } as Partial<SheetItem>, 'Titre')} style={{ flex: 1, width: 'auto' }} />
          <input type="checkbox" checked={!!it.showLabel} onChange={(e) => actions.updateItem(it.id, { showLabel: e.target.checked } as Partial<SheetItem>, 'Titre')} />
        </div>
      </Field>
      <Field label="Échelle">
        <select
          value={DETAIL_SCALES.includes(scale) ? scale : ''}
          onChange={(e) => {
            const s = Number(e.target.value);
            // le coin haut-gauche du dessin reste en place
            const r = detailRect(dt, s, it.rect.x, it.rect.y);
            actions.setRect(it.id, r);
          }}
        >
          {!DETAIL_SCALES.includes(scale) && <option value="">1:{scale}</option>}
          {DETAIL_SCALES.map((s) => (
            <option key={s} value={s}>
              1:{s}
            </option>
          ))}
        </select>
      </Field>
      <div className="hint">
        {dt.title} — dessin fixe et vectoriel repris du plan Spantech (cotes en mm réels). Poignées : agrandir / réduire (les proportions sont gardées).
      </div>
    </>
  );
}

function TitleBlockForm({ doc, onSyncProject, syncMessage }: { doc: DrawingSet; onSyncProject: () => void; syncMessage: string }) {
  const tb = doc.titleBlock;
  const set = (patch: Partial<TitleBlockData>) =>
    useEditor.getState().apply('Cartouche', (d) => {
      Object.assign(d.titleBlock, patch);
    });
  const text = (key: keyof TitleBlockData, label: string) => (
    <Field label={label}>
      <input type="text" value={tb[key] as string} onChange={(e) => set({ [key]: e.target.value } as Partial<TitleBlockData>)} />
    </Field>
  );
  const person = (key: 'salesEngineer' | 'technicalManager' | 'projectManager', label: string) => (
    <Field label={label}>
      <div className="row">
        <input type="text" placeholder="Nom" value={tb[key].name} onChange={(e) => set({ [key]: { ...tb[key], name: e.target.value } as Person })} style={{ flex: 1, width: 'auto' }} />
        <input type="text" placeholder="e-mail" value={tb[key].email} onChange={(e) => set({ [key]: { ...tb[key], email: e.target.value } as Person })} style={{ flex: 1.3, width: 'auto' }} />
      </div>
    </Field>
  );
  return (
    <>
      <div className="prop-field">
        <button className="btn small" onClick={onSyncProject} title="Client, adresse, nom, n° et date du projet, Sales engineer, Technical manager, Project manager">
          ↻ Reprendre les données du projet VEM
        </button>
        {syncMessage ? <span className="hint">{syncMessage}</span> : <span className="hint">Remplace les champs du projet par ceux de VEM (annulable avec Ctrl+Z).</span>}
      </div>
      {text('client', 'Client')}
      {text('address', 'Adresse d’installation')}
      {text('projectName', 'Nom du projet')}
      {text('projectNumber', 'N° de projet')}
      {text('projectDate', 'Date du projet')}
      {text('issue', 'Issue')}
      {person('salesEngineer', 'Sales engineer')}
      {person('technicalManager', 'Technical manager')}
      {person('projectManager', 'Project manager')}
      {text('drawnBy', 'Dessiné par')}
      {text('createdDate', 'Date de création')}
      {text('drawingVersion', 'Version')}
      {text('deadline', 'Validation avant le')}
      {text('description', 'Description (couverture)')}
      <Field label="General notes">
        <textarea
          rows={8}
          value={doc.notes}
          onChange={(e) => useEditor.getState().apply('Notes générales', (d) => void (d.notes = e.target.value))}
          style={{ fontFamily: 'inherit' }}
        />
      </Field>
    </>
  );
}

export function PropertiesPanel({
  doc,
  sheet,
  scene,
  viewData,
  suggestionsFor,
  onRecapture,
  captures,
  otherImages,
  onPickImage,
  onOpenPicker,
  onAutoDimension,
  onSetInclude,
  onSyncProject,
  syncMessage,
  onDuplicateForModules,
  onHideTool,
  onSetWide,
  onDimFrames,
  onLayerDims,
}: {
  doc: DrawingSet;
  sheet: Sheet;
  scene: LoadedScene;
  viewData: (vp: ViewportItem) => ViewportData | undefined;
  suggestionsFor: (label: LabelItem) => string[];
  onRecapture: (item: Image3dItem, view: string) => void;
  captures: SavedCapture[];
  otherImages: PickableImage[];
  onPickImage: (item: Image3dItem, img: PickableImage) => void;
  onOpenPicker: (item: Image3dItem) => void;
  onAutoDimension: (vp: ViewportItem) => void;
  onSetInclude: (vp: ViewportItem, include: string[], label: string) => Promise<void>;
  onSyncProject: () => void;
  syncMessage: string;
  /** planche « une par Viewbox » : « Dupliquer pour d'autres Viewbox » */
  onDuplicateForModules?: () => void;
  /** outil « Masquer en cliquant » */
  onHideTool?: () => void;
  /** dialogue « Masquer sur tout le jeu » */
  onSetWide?: () => void;
  /** « Coter les cadres textile » d'une vue (option + cotes automatiques refaites) */
  onDimFrames?: (vp: ViewportItem, on: boolean) => void;
  /** vue spéciale : « Coter les couches » (détail toiture / plancher), cotes automatiques refaites */
  onLayerDims?: (vp: ViewportItem, mode: 'roof' | 'floor' | null) => void;
}) {
  const selection = useEditor((s) => s.selection);
  const [tab, setTab] = useState<'item' | 'titleblock'>('item');
  const items = sheet.items.filter((i) => selection.includes(i.id));
  const one = items.length === 1 ? items[0] : null;
  return (
    <aside className="sheet-props">
      <div className="tabs">
        <button className={`tab ${tab === 'item' ? 'active' : ''}`} onClick={() => setTab('item')}>
          {one ? 'Élément' : 'Planche'}
        </button>
        <button className={`tab ${tab === 'titleblock' ? 'active' : ''}`} onClick={() => setTab('titleblock')}>
          Cartouche
        </button>
      </div>
      <div className="sheet-props-body">
        {tab === 'titleblock' ? (
          <TitleBlockForm doc={doc} onSyncProject={onSyncProject} syncMessage={syncMessage} />
        ) : one ? (
          <>
            <div className="prop-title">
              {one.type === 'viewport'
                ? 'Fenêtre de vue'
                : one.type === 'image3d'
                  ? one.imported
                    ? 'Image'
                    : 'Image 3D'
                  : one.type === 'label'
                    ? 'Repère'
                    : one.type === 'dimension'
                      ? 'Cote'
                      : one.type === 'text'
                        ? 'Texte'
                        : one.type === 'detail'
                          ? 'Détail'
                          : one.type === 'symbol'
                          ? 'Symbole'
                          : one.type === 'symbolLegend'
                          ? 'Légende des symboles'
                          : one.type === 'paintLegend'
                          ? 'Légende de la peinture'
                          : one.type === 'logo'
                          ? 'Logo'
                          : 'Forme'}
              {one.locked && <span className="badge">verrouillé</span>}
            </div>
            {one.type === 'viewport' && (
              <ViewportProps
                vp={one}
                data={viewData(one)}
                scene={scene}
                units={doc.units ?? []}
                onAutoDimension={() => onAutoDimension(one)}
                onSetInclude={(include, label) => onSetInclude(one, include, label)}
                dimCount={sheet.items.filter((i) => i.type === 'dimension' && i.viewportId === one.id).length}
                onHideTool={onHideTool}
                onSetWide={onSetWide}
                onDimFrames={onDimFrames ? (on) => onDimFrames(one, on) : undefined}
                onLayerDims={onLayerDims ? (mode) => onLayerDims(one, mode) : undefined}
              />
            )}
            {one.type === 'dimension' && <DimensionProps dim={one} sheet={sheet} viewData={viewData} />}
            {one.type === 'label' && <LabelProps label={one} suggestions={suggestionsFor(one)} />}
            {one.type === 'text' && <TextProps t={one} />}
            {one.type === 'symbol' && <SymbolProps it={one} sheet={sheet} />}
            {one.type === 'symbolLegend' && <SymbolLegendProps it={one} />}
            {one.type === 'paintLegend' && <PaintLegendProps it={one} />}
            {one.type === 'detail' && <DetailProps it={one} />}
            {one.type === 'image3d' && (
              <ImageProps
                it={one}
                captures={captures}
                otherImages={otherImages}
                onPick={(img) => onPickImage(one, img)}
                onOpenPicker={() => onOpenPicker(one)}
                onRecapture={(v) => onRecapture(one, v)}
              />
            )}
          </>
        ) : items.length > 1 ? (
          <div className="hint">{items.length} éléments sélectionnés : aligner / répartir depuis la barre d’outils.</div>
        ) : (
          <>
            <Field label="Numéro">
              <input type="text" value={sheet.number} onChange={(e) => actions.updateSheet(sheet.id, { number: e.target.value })} />
            </Field>
            <Field label="Titre (encadré)">
              <input type="text" value={sheet.title} onChange={(e) => actions.updateSheet(sheet.id, { title: e.target.value })} />
            </Field>
            {!!doc.units?.length && (
              <Field label="Partie du jeu">
                <select value={sheet.unit ?? 0} onChange={(e) => actions.updateSheet(sheet.id, { unit: Number(e.target.value) || undefined })}>
                  <option value={0}>Vue d’ensemble (A0.x)</option>
                  {doc.units.map((u) => (
                    <option key={u.n} value={u.n}>
                      Unité {u.n} · {u.name} (A{u.n}.x)
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <div className="prop-field">
              <span>Organiser le jeu</span>
              {(() => {
                const i = doc.sheets.findIndex((x) => x.id === sheet.id);
                return (
                  <div className="sheet-organize">
                    <button className="btn small" disabled={i <= 0} onClick={() => actions.moveSheet(sheet.id, -1)}>
                      ↑ Monter
                    </button>
                    <button className="btn small" disabled={i >= doc.sheets.length - 1} onClick={() => actions.moveSheet(sheet.id, 1)}>
                      ↓ Descendre
                    </button>
                    <select
                      value=""
                      title="Placer cette planche juste après une autre"
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === '__first') actions.moveSheetTo(sheet.id, doc.sheets.find((x) => x.id !== sheet.id)!.id, false);
                        else if (v) actions.moveSheetTo(sheet.id, v, true);
                      }}
                    >
                      <option value="">Déplacer après…</option>
                      <option value="__first">— en tête du jeu</option>
                      {doc.sheets
                        .filter((x) => x.id !== sheet.id)
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.number} · {x.title}
                          </option>
                        ))}
                    </select>
                    <button className="btn small" onClick={() => actions.duplicateSheet(sheet.id)}>
                      ⧉ Dupliquer
                    </button>
                    {onDuplicateForModules && (
                      <button className="btn small" data-testid="duplicate-for-modules" onClick={onDuplicateForModules} title="Une copie de cette planche pour chaque Viewbox choisie">
                        ⧉ Pour d’autres Viewbox…
                      </button>
                    )}
                    <button
                      className="btn small danger"
                      disabled={doc.sheets.length === 1}
                      onClick={() => window.confirm(`Supprimer la planche ${sheet.number} (${sheet.title}) ?\n\nCtrl+Z pour annuler.`) && actions.deleteSheet(sheet.id)}
                    >
                      🗑 Supprimer la planche
                    </button>
                  </div>
                );
              })()}
            </div>
            <div className="hint">Ou glisser les vignettes de la colonne de gauche pour réordonner (une planche posée dans une autre unité en prend la numérotation).</div>
            <div className="hint" style={{ marginTop: 8 }}>
              Format {sheet.paper} paysage. Clique un élément pour le modifier ; Maj + clic pour en sélectionner plusieurs. Molette : zoom · molette enfoncée ou
              Espace + glisser : se déplacer · Suppr : supprimer · Ctrl+Z / Ctrl+Y : annuler / rétablir · Ctrl+C / Ctrl+V : copier / coller (aussi d’une
              planche à l’autre) ; Ctrl+V colle aussi une capture d’écran · flèches : décaler de 1 mm (Maj : 5 mm).
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
