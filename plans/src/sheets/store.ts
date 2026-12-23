// État de l'éditeur de planches : Zustand + Immer. Chaque modification enregistre ses patches Immer
// (et leurs inverses) : annuler / rétablir illimités, sans copier tout le document.
import { create } from 'zustand';
import { applyPatches, enablePatches, produceWithPatches } from 'immer';
import type { Draft, Patch } from 'immer';
import type { DimensionItem, DrawingSet, PointMm, RectMm, Sheet, SheetItem } from './types';
import { hasRect } from './types';
import { newId, renumber } from './generate';
import { dimOffsetAfterDrag } from './dimensions';
import { insertCopies, moveGroupAfter, planDuplicates } from './duplicate';

enablePatches();

interface HistoryEntry {
  label: string;
  patches: Patch[];
  inverse: Patch[];
}

export interface EditorState {
  doc: DrawingSet | null;
  sheetId: string | null;
  selection: string[];
  past: HistoryEntry[];
  future: HistoryEntry[];
  /** incrémenté à chaque modification du document (enregistrement automatique) */
  version: number;
  clipboard: SheetItem[];
  /** planches sélectionnées dans la colonne des vignettes (actions groupées ; non enregistré) */
  sheetSelection: string[];
  load: (doc: DrawingSet) => void;
  close: () => void;
  apply: (label: string, recipe: (d: Draft<DrawingSet>) => void) => void;
  /** modification dérivée (ex. clé du calcul d'une vue) : enregistrée, mais pas dans l'historique */
  patchSilently: (recipe: (d: Draft<DrawingSet>) => void) => void;
  undo: () => void;
  redo: () => void;
  setSheet: (id: string) => void;
  select: (ids: string[]) => void;
  selectSheets: (ids: string[]) => void;
}

export const useEditor = create<EditorState>((set, get) => ({
  doc: null,
  sheetId: null,
  selection: [],
  past: [],
  future: [],
  version: 0,
  clipboard: [],
  sheetSelection: [],
  load: (doc) => set({ doc, sheetId: doc.sheets[0]?.id ?? null, selection: [], sheetSelection: [], past: [], future: [], version: 0 }),
  close: () => set({ doc: null, sheetId: null, selection: [], sheetSelection: [], past: [], future: [] }),
  apply: (label, recipe) => {
    const { doc, past } = get();
    if (!doc) return;
    const [next, patches, inverse] = produceWithPatches(doc, recipe);
    if (!patches.length) return;
    set({ doc: next, past: [...past.slice(-199), { label, patches, inverse }], future: [], version: get().version + 1 });
    // la sélection ne garde que des éléments qui existent encore
    const sheet = next.sheets.find((s) => s.id === get().sheetId) ?? next.sheets[0];
    const ids = new Set(sheet?.items.map((i) => i.id));
    const sheetIds = new Set(next.sheets.map((s) => s.id));
    set({ sheetId: sheet?.id ?? null, selection: get().selection.filter((id) => ids.has(id)), sheetSelection: get().sheetSelection.filter((id) => sheetIds.has(id)) });
  },
  patchSilently: (recipe) => {
    const { doc } = get();
    if (!doc) return;
    const [next, patches] = produceWithPatches(doc, recipe);
    if (!patches.length) return;
    set({ doc: next, version: get().version + 1 });
  },
  undo: () => {
    const { doc, past, future } = get();
    const e = past[past.length - 1];
    if (!doc || !e) return;
    const next = applyPatches(doc, e.inverse);
    set({ doc: next, past: past.slice(0, -1), future: [...future, e], version: get().version + 1 });
    if (!next.sheets.some((s) => s.id === get().sheetId)) set({ sheetId: next.sheets[0]?.id ?? null, selection: [] });
    set({ sheetSelection: get().sheetSelection.filter((id) => next.sheets.some((s) => s.id === id)) });
  },
  redo: () => {
    const { doc, past, future } = get();
    const e = future[future.length - 1];
    if (!doc || !e) return;
    const next = applyPatches(doc, e.patches);
    set({ doc: next, past: [...past, e], future: future.slice(0, -1), version: get().version + 1 });
    if (!next.sheets.some((s) => s.id === get().sheetId)) set({ sheetId: next.sheets[0]?.id ?? null, selection: [] });
    set({ sheetSelection: get().sheetSelection.filter((id) => next.sheets.some((s) => s.id === id)) });
  },
  setSheet: (id) => set({ sheetId: id, selection: [] }),
  select: (ids) => set({ selection: ids }),
  selectSheets: (ids) => set({ sheetSelection: ids }),
}));

// ─── actions sur le document (chacune = une entrée d'historique) ───
const findSheet = (d: Draft<DrawingSet>, id: string | null) => d.sheets.find((s) => s.id === id);

export const actions = {
  /** modification libre du document en une entrée d'historique (vues spéciales : planches + repères de coupe) */
  editDoc(label: string, recipe: (d: Draft<DrawingSet>) => void) {
    useEditor.getState().apply(label, recipe);
  },
  /** `toSheet` : planche visée si elle n'est plus forcément affichée (image envoyée entre-temps) */
  addItems(items: SheetItem[], label = 'Ajouter', toSheet?: string) {
    const sheetId = toSheet ?? useEditor.getState().sheetId;
    useEditor.getState().apply(label, (d) => {
      findSheet(d, sheetId)?.items.push(...(items as Draft<SheetItem>[]));
    });
    if (sheetId === useEditor.getState().sheetId) useEditor.getState().select(items.map((i) => i.id));
  },
  updateItem(id: string, patch: Partial<SheetItem>, label = 'Modifier') {
    const { sheetId } = useEditor.getState();
    useEditor.getState().apply(label, (d) => {
      const it = findSheet(d, sheetId)?.items.find((i) => i.id === id);
      if (it) Object.assign(it, patch);
    });
  },
  /** déplace les éléments (et les repères ancrés sur la planche) de (dx, dy) mm */
  moveItems(ids: string[], dx: number, dy: number) {
    if (!dx && !dy) return;
    const { sheetId } = useEditor.getState();
    useEditor.getState().apply('Déplacer', (d) => {
      for (const it of findSheet(d, sheetId)?.items ?? []) {
        if (!ids.includes(it.id) || it.locked) continue;
        if (hasRect(it as SheetItem)) {
          const r = (it as { rect: RectMm }).rect;
          r.x += dx;
          r.y += dy;
          const lp = (it as { labelPos?: PointMm }).labelPos;
          if (lp) {
            lp.x += dx;
            lp.y += dy;
          }
        } else if (it.type === 'dimension') {
          it.offsetMm = dimOffsetAfterDrag(it as DimensionItem, dx, dy);
        } else if (it.type === 'symbol') {
          // symbole posé sur une vue : son point du dessin bouge (mm modèle) ; sa position papier aussi
          const vp = it.viewportId ? findSheet(d, sheetId)?.items.find((i) => i.id === it.viewportId && i.type === 'viewport') : undefined;
          if (vp && it.model && (vp as { scale: number }).scale) {
            const sc = (vp as { scale: number }).scale;
            it.model = [it.model[0] + dx * sc, it.model[1] - dy * sc];
          }
          it.at = { x: it.at.x + dx, y: it.at.y + dy };
        } else if (it.type === 'label') {
          it.textPos.x += dx;
          it.textPos.y += dy;
          if (it.anchorPaper) {
            it.anchorPaper.x += dx;
            it.anchorPaper.y += dy;
          }
        }
      }
    });
  },
  setRect(id: string, rect: RectMm) {
    actions.updateItem(id, { rect } as Partial<SheetItem>, 'Redimensionner');
  },
  deleteItems(ids: string[]) {
    const { sheetId } = useEditor.getState();
    useEditor.getState().apply('Supprimer', (d) => {
      const s = findSheet(d, sheetId);
      if (!s) return;
      // repères et cotes attachés à une vue supprimée disparaissent avec elle
      s.items = s.items.filter((i) => !ids.includes(i.id) && !((i.type === 'label' || i.type === 'dimension' || i.type === 'symbol') && i.viewportId && ids.includes(i.viewportId)));
    });
    useEditor.getState().select([]);
  },
  copy(ids: string[]) {
    const { doc, sheetId } = useEditor.getState();
    const s = doc?.sheets.find((x) => x.id === sheetId);
    if (!s) return;
    useEditor.setState({ clipboard: structuredClone(s.items.filter((i) => ids.includes(i.id))) });
  },
  /** colle (sur la planche active, même position si autre planche, décalée de 5 mm sinon) */
  paste() {
    const { clipboard, doc, sheetId } = useEditor.getState();
    if (!clipboard.length || !doc) return;
    const sheet = doc.sheets.find((s) => s.id === sheetId);
    const sameSheet = sheet?.items.some((i) => clipboard.some((c) => c.id === i.id));
    const off = sameSheet ? 5 : 0;
    const map = new Map<string, string>();
    const items = structuredClone(clipboard).map((it) => {
      const id = newId(it.type[0]);
      map.set(it.id, id);
      return { ...it, id };
    });
    for (const it of items) {
      if (hasRect(it)) {
        it.rect.x += off;
        it.rect.y += off;
        if ('labelPos' in it && it.labelPos) it.labelPos = { x: it.labelPos.x + off, y: it.labelPos.y + off };
      } else if (it.type === 'dimension') {
        // une cote n'existe que dans sa vue : collée avec sa vue, ou sur la même planche
        const vid = map.get(it.viewportId) ?? (sheet?.items.some((i) => i.id === it.viewportId) ? it.viewportId : undefined);
        if (vid) it.viewportId = vid;
        else it.viewportId = '';
      } else if (it.type === 'symbol') {
        // collé avec sa vue, ou sur la même planche : reste sur la vue ; sinon fixe sur la planche
        const vid = it.viewportId ? (map.get(it.viewportId) ?? (sheet?.items.some((i) => i.id === it.viewportId) ? it.viewportId : undefined)) : undefined;
        const sc = (sheet?.items.find((i) => i.id === vid) as { scale?: number } | undefined)?.scale ?? 0;
        if (vid && it.model) {
          it.viewportId = vid;
          if (off && sc) it.model = [it.model[0] + off * sc, it.model[1] - off * sc];
          else if (off && map.has(it.viewportId) === false) it.model = undefined;
        } else {
          delete it.viewportId;
          delete it.model;
        }
        if (it.viewportId && !it.model) delete it.viewportId;
        it.at = { x: it.at.x + off, y: it.at.y + off };
      } else {
        it.textPos = { x: it.textPos.x + off, y: it.textPos.y + off };
        if (it.viewportId) it.viewportId = map.get(it.viewportId) ?? (sheet?.items.some((i) => i.id === it.viewportId) ? it.viewportId : undefined);
        if (!it.viewportId && it.anchor3d) it.anchorPaper = it.anchorPaper ?? { x: it.textPos.x - 10, y: it.textPos.y + 10 };
      }
    }
    actions.addItems(
      items.filter((it) => it.type !== 'dimension' || it.viewportId),
      'Coller',
    );
  },
  toggleLock(ids: string[]) {
    const { doc, sheetId } = useEditor.getState();
    const s = doc?.sheets.find((x) => x.id === sheetId);
    const lock = !s?.items.filter((i) => ids.includes(i.id)).every((i) => i.locked);
    useEditor.getState().apply(lock ? 'Verrouiller' : 'Déverrouiller', (d) => {
      for (const it of findSheet(d, sheetId)?.items ?? []) if (ids.includes(it.id)) it.locked = lock;
    });
  },
  /** alignement des éléments sélectionnés (bords ou centres) */
  align(ids: string[], mode: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom') {
    const { doc, sheetId } = useEditor.getState();
    const items = (doc?.sheets.find((s) => s.id === sheetId)?.items ?? []).filter((i) => ids.includes(i.id) && hasRect(i) && !i.locked);
    if (items.length < 2) return;
    const rects = items.map((i) => (i as { rect: RectMm }).rect);
    const minX = Math.min(...rects.map((r) => r.x));
    const maxX = Math.max(...rects.map((r) => r.x + r.w));
    const minY = Math.min(...rects.map((r) => r.y));
    const maxY = Math.max(...rects.map((r) => r.y + r.h));
    useEditor.getState().apply('Aligner', (d) => {
      for (const it of findSheet(d, sheetId)?.items ?? []) {
        if (!items.some((x) => x.id === it.id)) continue;
        const r = (it as { rect: RectMm }).rect;
        const lp = (it as { labelPos?: PointMm }).labelPos;
        const ox = r.x;
        const oy = r.y;
        if (mode === 'left') r.x = minX;
        if (mode === 'right') r.x = maxX - r.w;
        if (mode === 'hcenter') r.x = (minX + maxX) / 2 - r.w / 2;
        if (mode === 'top') r.y = minY;
        if (mode === 'bottom') r.y = maxY - r.h;
        if (mode === 'vcenter') r.y = (minY + maxY) / 2 - r.h / 2;
        if (lp) {
          lp.x += r.x - ox;
          lp.y += r.y - oy;
        }
      }
    });
  },
  /** répartition régulière (espaces égaux) horizontale ou verticale */
  distribute(ids: string[], axis: 'h' | 'v') {
    const { doc, sheetId } = useEditor.getState();
    const items = (doc?.sheets.find((s) => s.id === sheetId)?.items ?? []).filter((i) => ids.includes(i.id) && hasRect(i) && !i.locked) as Array<SheetItem & { rect: RectMm }>;
    if (items.length < 3) return;
    const key = axis === 'h' ? 'x' : 'y';
    const size = axis === 'h' ? 'w' : 'h';
    const sorted = [...items].sort((a, b) => a.rect[key] - b.rect[key]);
    const start = sorted[0].rect[key];
    const end = sorted[sorted.length - 1].rect[key] + sorted[sorted.length - 1].rect[size];
    const total = sorted.reduce((a, i) => a + i.rect[size], 0);
    const gap = (end - start - total) / (sorted.length - 1);
    const pos = new Map<string, number>();
    let p = start;
    for (const i of sorted) {
      pos.set(i.id, p);
      p += i.rect[size] + gap;
    }
    useEditor.getState().apply('Répartir', (d) => {
      for (const it of findSheet(d, sheetId)?.items ?? []) {
        const v = pos.get(it.id);
        if (v === undefined) continue;
        const r = (it as { rect: RectMm }).rect;
        const lp = (it as { labelPos?: PointMm }).labelPos;
        const delta = v - r[key];
        r[key] = v;
        if (lp) lp[key] += delta;
      }
    });
  },
  // ─── planches ───
  addSheet(sheet: Sheet) {
    useEditor.getState().apply('Nouvelle planche', (d) => {
      // planche d'une unité : à la fin de la série de cette unité
      let at = -1;
      if (sheet.unit) for (let i = 0; i < d.sheets.length; i++) if (d.sheets[i].unit === sheet.unit) at = i;
      d.sheets.splice(at >= 0 ? at + 1 : d.sheets.length, 0, sheet as Draft<Sheet>);
      renumber(d.sheets as Sheet[]);
    });
    useEditor.getState().setSheet(sheet.id);
  },
  duplicateSheet(id: string) {
    actions.duplicateSheets([id]);
  },
  /**
   * Duplique les planches (une seule entrée d'historique) : copies à la suite de la dernière planche choisie (même
   * série) ou chacune après son original (plusieurs unités) ; les copies deviennent la sélection, la première est
   * affichée. Les vues gardent leur clé de calcul : rien n'est recalculé.
   */
  duplicateSheets(ids: string[]): string[] {
    const { doc } = useEditor.getState();
    if (!doc) return [];
    const copies = planDuplicates(doc.sheets, ids, newId);
    if (!copies.length) return [];
    useEditor.getState().apply(copies.length === 1 ? 'Dupliquer la planche' : `Dupliquer ${copies.length} planches`, (d) => {
      insertCopies(d.sheets as Sheet[], copies);
      renumber(d.sheets as Sheet[]);
    });
    const newIds = copies.map((c) => c.copy.id);
    useEditor.getState().setSheet(newIds[0]);
    if (copies.length > 1) useEditor.getState().selectSheets(newIds);
    return newIds;
  },
  /** Ajoute des planches déjà construites après `afterId` (« Dupliquer pour d'autres Viewbox »), une entrée d'historique. */
  insertSheets(sheets: Sheet[], afterId: string, label: string) {
    if (!sheets.length) return;
    useEditor.getState().apply(label, (d) => {
      let after = afterId;
      for (const s of sheets) {
        const at = d.sheets.findIndex((x) => x.id === after);
        d.sheets.splice(at < 0 ? d.sheets.length : at + 1, 0, s as Draft<Sheet>);
        after = s.id;
      }
      renumber(d.sheets as Sheet[]);
    });
    useEditor.getState().setSheet(sheets[0].id);
    useEditor.getState().selectSheets(sheets.length > 1 ? sheets.map((s) => s.id) : []);
  },
  /** Supprime plusieurs planches (il en reste toujours une). */
  deleteSheets(ids: string[]) {
    const { doc } = useEditor.getState();
    if (!doc) return;
    const keep = doc.sheets.filter((s) => !ids.includes(s.id));
    if (!keep.length) return;
    useEditor.getState().apply(ids.length === 1 ? 'Supprimer la planche' : `Supprimer ${ids.length} planches`, (d) => {
      d.sheets = d.sheets.filter((s) => !ids.includes(s.id));
      renumber(d.sheets as Sheet[]);
    });
    useEditor.getState().selectSheets([]);
  },
  /** Déplace un groupe de planches après une autre (null = en tête), dans l'ordre du jeu ; prend l'unité de la cible. */
  moveSheetsAfter(ids: string[], targetId: string | null) {
    useEditor.getState().apply(ids.length === 1 ? 'Déplacer la planche' : `Déplacer ${ids.length} planches`, (d) => {
      moveGroupAfter(d.sheets as Sheet[], ids, targetId, !!d.units?.length);
      renumber(d.sheets as Sheet[]);
    });
  },
  deleteSheet(id: string) {
    useEditor.getState().apply('Supprimer la planche', (d) => {
      d.sheets = d.sheets.filter((s) => s.id !== id);
      renumber(d.sheets as Sheet[]);
    });
  },
  /**
   * Monter / descendre d'un rang. Jeu séparé en unités : au bord de sa série, la planche passe d'abord dans la série
   * voisine (elle en prend l'unité et la numérotation) sans changer de place, puis s'y déplace.
   */
  moveSheet(id: string, delta: -1 | 1) {
    useEditor.getState().apply('Déplacer la planche', (d) => {
      const i = d.sheets.findIndex((s) => s.id === id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= d.sheets.length) return;
      const s = d.sheets[i];
      const other = d.sheets[j];
      if (d.units?.length && (other.unit ?? 0) !== (s.unit ?? 0)) {
        if (other.unit) s.unit = other.unit;
        else delete s.unit;
      } else {
        d.sheets.splice(i, 1);
        d.sheets.splice(j, 0, s);
      }
      renumber(d.sheets as Sheet[]);
    });
  },
  /**
   * Glisser-déposer : la planche est posée avant ou après la planche `targetId` ; dans un jeu séparé en unités, elle
   * rejoint la série (unité) de cette planche.
   */
  moveSheetTo(id: string, targetId: string, after: boolean) {
    if (id === targetId) return;
    useEditor.getState().apply('Déplacer la planche', (d) => {
      const i = d.sheets.findIndex((s) => s.id === id);
      if (i < 0) return;
      const [s] = d.sheets.splice(i, 1);
      const t = d.sheets.findIndex((x) => x.id === targetId);
      if (t < 0) {
        d.sheets.splice(i, 0, s);
        return;
      }
      d.sheets.splice(after ? t + 1 : t, 0, s);
      if (d.units?.length) {
        const unit = d.sheets[after ? t : t + 1].unit;
        if (unit) s.unit = unit;
        else delete s.unit;
      }
      renumber(d.sheets as Sheet[]);
    });
  },
  updateSheet(id: string, patch: Partial<Pick<Sheet, 'title' | 'number' | 'paper' | 'unit'>>) {
    useEditor.getState().apply('Modifier la planche', (d) => {
      const s = d.sheets.find((x) => x.id === id);
      if (!s) return;
      Object.assign(s, patch);
      if ('unit' in patch) {
        if (!patch.unit) delete s.unit;
        renumber(d.sheets as Sheet[]);
      }
    });
  },
};
