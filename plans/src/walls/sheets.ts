// Plans de fabrication des murs à ossature (pur, en anglais, gabarit Viewbox A1, série WA) : un plan de repérage
// (chaque mur avec son type W1, W2…) et le tableau des types, les quantités totales, puis UNE planche par type de
// mur identique : ossature cotée (montants en chaîne, niveaux des lisses / entretoises), coupe horizontale (couches
// cotées), parements de chaque côté (joints des panneaux), image 3D, liste de débit et données du type (quantité,
// murs en miroir, emplacements, couches). Les vues sont calculées ensuite par le moteur 2D, les cotes posées une fois
// les vues calculées (autoDim `wall`).
import type { Vec3 } from '../core/views';
import type { LineStyleSpec } from '../linework/types';
import type { Image3dItem, Paper, RectMm, Sheet, ShapeItem, TextItem, ViewportItem, WallViewSpec } from '../sheets/types';
import { DRAW_AREA, scaleRect, templateScale } from '../sheets/template';
import type { CaptureJob } from '../sheets/generate';
import { newId } from '../sheets/generate';
import { partViewSpec } from '../production/sheets';
import type { V3, Wall, WallPiece } from './analyze';
import { FRAMING, wallToWorld } from './analyze';
import type { WallType } from './group';
import { boardJoints, boardsOf, buildUp, cutBy, cutList, fmt, framingLevels, materialTotals, positionsOf, sectionHeight, shortBuildUp, studAxes, wallTop } from './group';

export interface WallSheetOptions {
  paper: Paper;
  modelKey: string;
  style: LineStyleSpec;
  /** nom affiché de chaque Viewbox (renumérotées dans l'application) */
  moduleLabels?: Record<string, string>;
  /** toutes les Viewbox du modèle : contours sur le plan de repérage */
  moduleIds?: string[];
}

export interface WallSheetResult {
  sheets: Sheet[];
  captures: CaptureJob[];
  /** fenêtres de vue à coter une fois calculées */
  dimensioned: string[];
}

const neg = (a: V3): V3 => [-a[0], -a[1], -a[2]];

/** Lignes estimées d'un texte dans une largeur (0,5 × hauteur par caractère, comme le rendu). */
function lines(text: string, width: number, size: number): number {
  const max = Math.max(4, Math.floor(width / (size * 0.5)));
  return text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / max)), 0);
}

/** Emplacement d'un mur : « VBX-03 · VB20 » (Viewbox renumérotée si besoin), sinon son groupe dans le modèle. */
export function wallPlace(w: Wall, labels: Record<string, string> = {}): string {
  const parts = w.path.split(' / ').filter(Boolean);
  const where = parts.length > 1 ? `${parts[parts.length - 2]} / ${w.name}` : w.name;
  return w.moduleId ? `${labels[w.moduleId] ?? w.moduleId} · ${where}` : where;
}

const NOTE_TYPES =
  'Walls with the same size and the same parts in the same places (± 3 mm) share one type and one sheet. « -M » = mirror image of the drawn wall: same cut list, studs set out from the other end. Façade walls are drawn seen from inside the building; partitions from face A.';
const NOTE_TYPE =
  'Generated from the 3D model: sizes and positions are measured on the drawing (mm). Fixings, glue, tapes and joint details are not in the model: add by hand.';

/** Planches des murs : repérage + quantités totales + une planche par type. */
export function wallSheets(types: WallType[], opts: WallSheetOptions): WallSheetResult {
  const k = templateScale(opts.paper);
  const area = DRAW_AREA;
  const sheets: Sheet[] = [];
  const captures: CaptureJob[] = [];
  const dimensioned: string[] = [];
  if (!types.length) return { sheets, captures, dimensioned };
  const labels = opts.moduleLabels ?? {};
  const newSheet = (title: string): Sheet => {
    const s: Sheet = { id: newId('s'), number: '', title, paper: opts.paper, orientation: 'landscape', kind: 'standard', role: 'walls', items: [] };
    sheets.push(s);
    return s;
  };
  const text = (rect: RectMm, t: string, size: number, extra: Partial<TextItem> = {}): TextItem => ({ id: newId('t'), type: 'text', rect: scaleRect(rect, k), text: t, size: size * k, font: 'sans', ...extra });
  const line = (x0: number, y0: number, x1: number, y1: number, w = 0.25): ShapeItem => ({ id: newId('h'), type: 'shape', shape: 'line', rect: scaleRect({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, k), strokeMm: w * k });
  const style = (hidden: boolean) => ({ ...opts.style, hiddenLines: hidden, colorByCategory: false, facadeMarks: false, fineThresholdPaperMm: 0.2, detailMinPaperMm: 0 });
  const titleSize = 5;
  const viewport = (sheet: Sheet, r: RectMm, include: string[], view: ViewportItem['request']['view'], label: string, wallView: WallViewSpec, hidden: boolean, extra: Partial<ViewportItem> = {}): ViewportItem => {
    const vp: ViewportItem = {
      id: newId('v'),
      type: 'viewport',
      rect: scaleRect({ x: r.x, y: r.y + titleSize + 3, w: r.w, h: r.h - titleSize - 3 }, k),
      request: { modelId: opts.modelKey, subset: { include }, view, style: style(hidden) },
      scale: 0,
      label,
      showLabel: true,
      labelPos: { x: r.x * k, y: (r.y + titleSize) * k },
      labelSize: titleSize * k,
      renderStyle: 'trait',
      wallView,
      ...extra,
    };
    sheet.items.push(vp);
    dimensioned.push(vp.id);
    return vp;
  };

  /** Tableau (colonnes en mm A1, la dernière prend le reste) ; suite sur une nouvelle planche si besoin. */
  const table = (first: Sheet, title: string, cols: string[], fixed: number[], rows: string[][], box: { x: number; y: number; w: number; bottom: number }, size: number, more: () => Sheet) => {
    let sheet = first;
    const pad = 1.3;
    const widths = [...fixed, box.w - fixed.reduce((a, b) => a + b, 0)];
    const xs = widths.reduce<number[]>((acc, w) => [...acc, acc[acc.length - 1] + w], [box.x]);
    const headerH = size * 1.2 + 2 * pad;
    let y = box.y;
    let rowTop = 0;
    let rowLines: number[] = [];
    const close = () => {
      for (const ly of rowLines) sheet.items.push(line(box.x, ly, box.x + box.w, ly, ly === rowLines[1] ? 0.35 : 0.18));
      for (const lx of xs) sheet.items.push(line(lx, rowTop, lx, y, 0.18));
    };
    const open = (cont: boolean) => {
      sheet.items.push(text({ x: box.x, y, w: box.w, h: 7 }, cont ? `${title} (continued)` : title, size * 1.45, { bold: true }));
      y += size * 1.45 + 3;
      rowTop = y;
      cols.forEach((c, i) => sheet.items.push(text({ x: xs[i] + pad, y: y + pad, w: widths[i] - 2 * pad, h: headerH }, c, size, { bold: true })));
      y += headerH;
      rowLines = [rowTop, y];
    };
    open(false);
    for (const cells of rows) {
      const n = Math.max(...cells.map((c, i) => lines(c, widths[i] - 2 * pad, size)));
      const h = n * size * 1.2 + 2 * pad;
      if (y + h > box.bottom) {
        close();
        sheet = more();
        y = area.y + 8;
        open(true);
      }
      cells.forEach((c, i) => sheet.items.push(text({ x: xs[i] + pad, y: y + pad, w: widths[i] - 2 * pad, h }, c, size, i === 0 ? { bold: true } : {})));
      y += h;
      rowLines.push(y);
    }
    close();
    return { sheet, y };
  };

  // numéros des planches de type : connus une fois la série complète (WA.n dans l'ordre, voir renumber)
  const sheetOfType = new Map<string, string>();

  // ─── repérage : plan (vue de dessus des murs, contours des Viewbox, repères W1…) + tableau des types ───
  const schedule = newSheet('Walls - Schedule');
  const allWalls = types.flatMap((t) => t.instances.map((i) => ({ t, i })));
  const corners = allWalls.flatMap(({ i }) => [wallToWorld(i.wall, [0, 0, 0]), wallToWorld(i.wall, [i.wall.L, 0, i.wall.T])]);
  const ex = Math.max(...corners.map((c) => c[0])) - Math.min(...corners.map((c) => c[0]));
  const ez = Math.max(...corners.map((c) => c[2])) - Math.min(...corners.map((c) => c[2]));
  const wide = ex >= ez * 1.2;
  const planRect: RectMm = wide ? { x: 22, y: 40, w: 678, h: 280 } : { x: 22, y: 40, w: 300, h: 538 };
  const marks = allWalls.map(({ t, i }) => ({ at: wallTop(i.wall) as Vec3, text: i.mirrored ? `${t.mark}-M` : t.mark, dir: i.wall.w as Vec3 }));
  viewport(
    schedule,
    planRect,
    allWalls.flatMap(({ i }) => i.wall.pieces.filter((p) => FRAMING.has(p.kind) || p.kind === 'board').map((p) => p.nodeId)),
    { kind: 'top', frame: 'world' },
    'KEY PLAN — WALL TYPES',
    { mark: '', kind: 'plan', marks },
    false,
    { overlays: { moduleOutlines: true, moduleNumbers: true, ...(opts.moduleIds?.length ? { outlineModules: opts.moduleIds } : {}) } },
  );
  const tableBox = wide ? { x: 22, y: 330, w: 678, bottom: area.y + area.h - 16 } : { x: 330, y: 40, w: 370, bottom: area.y + area.h - 16 };
  const scheduleRows = types.map((t) => {
    const r = t.rep;
    const m = t.instances.filter((i) => i.mirrored).length;
    return [
      t.mark,
      String(t.instances.length),
      m ? String(m) : '—',
      `${fmt(r.L)} × ${fmt(r.H)} × ${fmt(r.T)}`,
      shortBuildUp(r),
      `@${t.mark}`,
      t.instances.map((i) => wallPlace(i.wall, labels) + (i.mirrored ? ' (-M)' : '')).join(', '),
    ];
  });
  const sched = table(
    schedule,
    'WALL TYPES',
    ['Type', 'Qty', 'Mirror', 'L × H × T (mm)', 'Build-up (inside / face A → other side)', 'Sheet', 'Locations'],
    wide ? [16, 12, 16, 46, 150, 18] : [13, 10, 13, 40, 78, 16],
    scheduleRows,
    tableBox,
    wide ? 2.8 : 2.4,
    () => newSheet('Walls - Schedule (continued)'),
  );
  sched.sheet.items.push(text({ x: tableBox.x, y: Math.min(sched.y + 3, area.y + area.h - 14), w: tableBox.w, h: 12 }, NOTE_TYPES, 2.5));

  // ─── quantités totales ───
  const totals = materialTotals(types);
  const totalsSheet = newSheet('Walls - Material totals');
  totalsSheet.items.push(
    text({ x: 22, y: area.y + 4, w: 678, h: 6 }, `All framed walls of the model: ${allWalls.length} walls in ${types.length} types. Quantities = parts per wall × number of walls of each type, no waste included. Exact cut sizes: cut list on each wall type sheet.`, 3.2),
  );
  table(
    totalsSheet,
    'MATERIAL TOTALS (for ordering)',
    ['Part', 'Name in model', 'Section / thickness (mm)', 'Pieces', 'Total', 'Longest piece / largest size (mm)'],
    [26, 150, 52, 22, 30],
    totals.map((r) => [r.label, r.name, r.section, String(r.pieces), r.metres !== undefined ? `${r.metres.toFixed(1)} m` : r.area !== undefined ? `${r.area.toFixed(1)} m²` : '—', r.largest]),
    { x: 22, y: area.y + 14, w: 678, bottom: area.y + area.h - 8 },
    2.8,
    () => newSheet('Walls - Material totals (continued)'),
  );

  // ─── une planche par type ───
  for (const t of types) {
    const w = t.rep;
    const sheet = newSheet(`Walls - ${t.mark} - ${fmt(w.L)} × ${fmt(w.H)} × ${fmt(w.T)}`);
    sheetOfType.set(t.mark, sheet.id);
    const seen = w.facing === 'inside' ? 'SEEN FROM INSIDE' : 'FACE A';
    const framing = w.pieces.filter((p) => FRAMING.has(p.kind));
    const fu0 = Math.min(...framing.map((p) => p.u0));
    const fu1 = Math.max(...framing.map((p) => p.u1));
    const fv0 = Math.min(...framing.map((p) => p.v0));
    const fv1 = Math.max(...framing.map((p) => p.v1));
    const wMid = (w.frame.w0 + w.frame.w1) / 2;
    // bulles des positions de la liste de débit sur les vues (une fois par planche, là où la pièce se voit)
    const pos = positionsOf(w);
    const P = (u: number, v: number, ww = wMid) => wallToWorld(w, [u, v, ww]) as Vec3;
    // points d'attache le long de la pièce, sur sa face tournée vers l'observateur (`face` = côté w vu)
    const balloons = (pieces: WallPiece[], face: 'a' | 'b'): Partial<ViewportItem> => ({
      assembly: {
        parts: pieces
          .filter((p) => pos.has(p.nodeId))
          .map((p) => {
            const ww = face === 'a' ? p.w1 : p.w0;
            const alongU = p.u1 - p.u0 >= p.v1 - p.v0;
            const at = [0.15, 0.3, 0.5, 0.7, 0.85].map((f) =>
              alongU ? P(p.u0 + (p.u1 - p.u0) * f, (p.v0 + p.v1) / 2, ww) : P((p.u0 + p.u1) / 2, p.v0 + (p.v1 - p.v0) * f, ww),
            );
            const inside = p.kind === 'nogging' || p.kind === 'lintel';
            return { nodeId: p.nodeId, mark: String(pos.get(p.nodeId)), at, ...(inside ? { inside } : {}) };
          }),
      },
    });
    // ossature, vue du côté vu, montants cotés en chaîne (axes) et niveaux des pièces horizontales
    viewport(
      sheet,
      { x: 22, y: 40, w: 440, h: 250 },
      framing.map((p) => p.nodeId),
      partViewSpec(w.w, w.u),
      `FRAMING — ${seen}`,
      { mark: t.mark, kind: 'framing', dimX: studAxes(w).map((u) => P(u, fv1)), dimY: framingLevels(w).map((v) => P(fu1, v)), common: true },
      false,
      balloons(framing, 'a'),
    );
    // coupe horizontale : les pièces coupées vues de dessus (le côté vu en bas) ; épaisseur et longueur cotées (les couches
    // sont trop fines pour une chaîne lisible à cette échelle : leurs épaisseurs sont dans le bloc « Build-up »)
    const h = sectionHeight(w);
    viewport(
      sheet,
      { x: 22, y: 294, w: 440, h: 84 },
      cutBy(w, h).map((p) => p.nodeId),
      partViewSpec(w.v, w.u),
      `SECTION AT +${fmt(h)} (${seen === 'FACE A' ? 'face A' : 'inside'} at the bottom)`,
      { mark: t.mark, kind: 'section', common: true },
      false,
    );
    // parements de chaque côté : panneaux et lattes (cachées en tirets), joints des panneaux cotés
    const faceA = boardsOf(w, 'a');
    const faceB = boardsOf(w, 'b');
    const slots: RectMm[] = [
      { x: 470, y: 40, w: 230, h: 170 },
      { x: 470, y: 214, w: 230, h: 164 },
    ];
    let slot = 0;
    if (faceA.length) {
      const j = boardJoints(w, 'a');
      viewport(sheet, slots[slot++], faceA.map((p) => p.nodeId), partViewSpec(w.w, w.u), `LININGS — ${seen}`, { mark: t.mark, kind: 'boards', dimX: j.us.map((u) => P(u, fv1, w.T)), dimY: j.vs.map((v) => P(fu1, v, w.T)) }, true, balloons(faceA, 'a'));
    }
    if (faceB.length) {
      const j = boardJoints(w, 'b');
      viewport(
        sheet,
        slots[slot++],
        faceB.map((p) => p.nodeId),
        partViewSpec(neg(w.w), neg(w.u)),
        `LININGS — ${w.facing === 'inside' ? 'SEEN FROM OUTSIDE' : 'FACE B'}`,
        { mark: t.mark, kind: 'boards', dimX: j.us.map((u) => P(u, fv1, 0)), dimY: j.vs.map((v) => P(fu0, v, 0)) },
        true,
        balloons(faceB, 'b'),
      );
    }
    if (slot < 2) {
      const img: Image3dItem = { id: newId('c'), type: 'image3d', rect: scaleRect(slots[slot], k), url: '', width: 0, height: 0 };
      sheet.items.push(img);
      captures.push({ sheetId: sheet.id, itemId: img.id, include: w.pieces.map((p) => p.nodeId), hideCategories: [], view: 'iso-ne', projection: 'orthographic' });
    }

    // ─── liste de débit (gauche) et données du type (droite) ───
    const top = 388;
    const bottom = area.y + area.h - 4;
    sheet.items.push(line(22, top - 5, 700, top - 5, 0.35));
    const rows = cutList(w).map((r) => [String(r.pos), r.label, r.section, r.size, String(r.qty), String(r.qty * t.instances.length), r.name]);
    table(
      sheet,
      `CUT LIST — ${t.mark} (per wall)`,
      ['Pos', 'Part', 'Section / thk', 'Length / size', 'Qty', `× ${t.instances.length} walls`, 'Name in model'],
      [10, 22, 30, 36, 12, 22],
      rows,
      { x: 22, y: top, w: 440, bottom },
      2.5,
      () => newSheet(`Walls - ${t.mark} - cut list (continued)`),
    );
    const m = t.instances.filter((i) => i.mirrored).length;
    sheet.items.push(text({ x: 470, y: top, w: 230, h: 10 }, `${t.mark}  ·  QTY ${t.instances.length}${m ? `  (${t.instances.length - m} as drawn, ${m} mirror image)` : ''}`, 5.2, { bold: true }));
    const data: Array<[string, string]> = [
      ['Overall size', `${fmt(w.L)} × ${fmt(w.H)} × ${fmt(w.T)} mm (L × H × T)`],
      ['Frame', `${fmt(fu1 - fu0)} × ${fmt(fv1 - fv0)} × ${fmt(w.frame.w1 - w.frame.w0)} mm`],
      ['Build-up', buildUp(w).map((l) => (/— membrane$/.test(l.text) ? l.text : `${fmt(l.w1 - l.w0)} mm — ${l.text}`)).join('\n')],
      ['Locations', t.instances.map((i) => wallPlace(i.wall, labels) + (i.mirrored ? ' (mirror)' : '')).join(', ')],
      ['Views', w.facing === 'inside' ? 'Elevations seen from inside the building; the section shows the inside at the bottom.' : 'Elevations seen from face A; the section shows face A at the bottom.'],
    ];
    let y = top + 11;
    const size = 2.6;
    for (const [kk, vv] of data) {
      const hh = lines(vv, 176, size) * size * 1.25 + 1.4;
      if (y + hh > bottom - 10) break;
      sheet.items.push(text({ x: 470, y, w: 46, h: hh }, kk, size, { bold: true }));
      sheet.items.push(text({ x: 518, y, w: 182, h: hh }, vv, size));
      y += hh;
    }
    sheet.items.push(text({ x: 470, y: Math.min(y + 2, bottom - 10), w: 230, h: 10 }, NOTE_TYPE, 2.3));
  }

  // numéros des planches de type dans le tableau de repérage : colonne « Sheet » à droite
  const numberOf = (id: string) => `WA.${sheets.findIndex((s) => s.id === id) + 1}`;
  for (const s of sheets)
    for (const it of s.items)
      if (it.type === 'text' && it.text.startsWith('@')) it.text = sheetOfType.has(it.text.slice(1)) ? numberOf(sheetOfType.get(it.text.slice(1))!) : '—';
  return { sheets, captures, dimensioned };
}
