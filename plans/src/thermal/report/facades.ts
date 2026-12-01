// Façades de l'installation (A. Pinchart 30.11.2026 : « bien dessiner, qu'on voie les murs ou les fenêtres, ou les
// endroits ouverts, ou les endroits murs avec une fenêtre dedans, ou des fenêtres complètes ») : chaque façade = les
// côtés de box alignés sur une même ligne (tous niveaux), vue de l'extérieur, avec ses parties — mur du modèle,
// vitrage toute hauteur, mur avec fenêtre, porte, ouvert (fermé par la paroi type de l'étude), contre une box.
// Pur : élévations en SVG (mm du papier au rapport, unités de l'écran à l'écran) et bandes colorées du plan.
import type { Facade, FacadePart, FacadePartKind } from '../core/envelope';
import { FONT, esc, r2 } from '../../structure/report/doc';
import { textWidth } from '../../structure/report/metrics';

type P2 = [number, number];
export type FacadeLang = 'fr' | 'en' | 'de';

/** couleurs : élévation (fond clair) et bande du plan (fond sombre à l'écran) */
export const FACADE_COLORS: Record<FacadePartKind, { fill: string; stroke: string; plan: string }> = {
  mur: { fill: '#cbd5e1', stroke: '#475569', plan: '#94a3b8' },
  vitre: { fill: '#bae6fd', stroke: '#0369a1', plan: '#38bdf8' },
  fenetre: { fill: '#cbd5e1', stroke: '#6d28d9', plan: '#a78bfa' },
  porte: { fill: '#fed7aa', stroke: '#c2410c', plan: '#fb923c' },
  ouvert: { fill: '#fef3c7', stroke: '#d97706', plan: '#fbbf24' },
  box: { fill: '#e2e8f0', stroke: '#64748b', plan: '#334155' },
};
const GLASS = '#bae6fd';

export const FACADE_LABELS: Record<
  FacadeLang,
  {
    kinds: Record<FacadePartKind, string>;
    unheated: string;
    title: (letter: string, modules: string) => string;
    seen: string;
    open: string;
    note: string;
  }
> = {
  fr: {
    kinds: {
      mur: 'Mur (dans le modèle)',
      vitre: 'Vitrage toute hauteur',
      fenetre: 'Mur avec fenêtre',
      porte: 'Porte',
      ouvert: 'Ouvert — fermé par la paroi type',
      box: 'Contre une autre box',
    },
    unheated: 'non chauffée',
    title: (l, m) => `Façade ${l} — ${m}`,
    seen: 'vue de l’extérieur',
    open: 'ouvert',
    note: 'Façades vues de l’extérieur, toutes les box d’une même ligne ensemble (niveaux superposés). Les parties « ouvert » n’ont rien dans le modèle : l’étude les ferme avec la paroi type des murs.',
  },
  en: {
    kinds: {
      mur: 'Wall (in the model)',
      vitre: 'Full-height glazing',
      fenetre: 'Wall with window',
      porte: 'Door',
      ouvert: 'Open — closed by the wall type',
      box: 'Against another box',
    },
    unheated: 'unheated',
    title: (l, m) => `Elevation ${l} — ${m}`,
    seen: 'seen from outside',
    open: 'open',
    note: 'Elevations seen from outside, all boxes on the same line together (levels stacked). The “open” parts have nothing in the model: the study closes them with the wall type.',
  },
  de: {
    kinds: {
      mur: 'Wand (im Modell)',
      vitre: 'Raumhohe Verglasung',
      fenetre: 'Wand mit Fenster',
      porte: 'Tür',
      ouvert: 'Offen — mit der Wandart geschlossen',
      box: 'An einer anderen Box',
    },
    unheated: 'unbeheizt',
    title: (l, m) => `Ansicht ${l} — ${m}`,
    seen: 'von außen gesehen',
    open: 'offen',
    note: 'Ansichten von außen, alle Boxen einer Linie zusammen (Ebenen übereinander). Die „offenen“ Teile haben nichts im Modell: die Studie schließt sie mit der gewählten Wandart.',
  },
};

export interface FacadeRun {
  /** A, B, C… dans l'ordre du tour de l'installation */
  letter: string;
  normal: P2;
  /** à droite pour qui regarde la façade depuis dehors (repère du plan tel qu'il est dessiné) */
  right: P2;
  /** mm */
  length: number;
  yMin: number;
  yMax: number;
  modules: string[];
  /** parties placées le long de la façade (x depuis le bord gauche vu de dehors, y du modèle) */
  pieces: Array<{ part: FacadePart; moduleId: string; x0: number; x1: number; y0: number; y1: number }>;
  /** contour de chaque box (séparations) */
  boxes: Array<{ moduleId: string; x0: number; x1: number; y0: number; y1: number }>;
  /** milieu de la façade en plan (lettre du plan) */
  mid: P2;
  /** côtés de box de cette façade (ids, « VBX-01:+x ») */
  sides: string[];
}

const dot = (a: P2, b: P2) => a[0] * b[0] + a[1] * b[1];

/** Façades (lignes de côtés alignés) dans l'ordre du tour : A en bas du plan, puis dans le sens des aiguilles d'une montre. */
export function facadeRuns(facades: Facade[]): FacadeRun[] {
  const groups: Array<{ n: P2; off: number; fs: Facade[] }> = [];
  for (const f of facades) {
    const off = dot(f.normal, f.a);
    const g = groups.find((x) => dot(x.n, f.normal) > 0.999 && Math.abs(x.off - off) < 40);
    if (g) g.fs.push(f);
    else groups.push({ n: f.normal, off, fs: [f] });
  }
  const angle = (n: P2) => {
    const a = Math.atan2(n[1], n[0]) - Math.PI / 2;
    return ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  };
  groups.sort((g, h) => angle(g.n) - angle(h.n) || h.off - g.off);
  return groups.map((g, i) => {
    const right: P2 = [g.n[1], -g.n[0]];
    const pos = (f: Facade, t: number) => {
      const u: P2 = [(f.b[0] - f.a[0]) / (f.length || 1), (f.b[1] - f.a[1]) / (f.length || 1)];
      return dot([f.a[0] + u[0] * t, f.a[1] + u[1] * t], right);
    };
    const all = g.fs.flatMap((f) => [pos(f, 0), pos(f, f.length)]);
    const o = Math.min(...all);
    const pieces: FacadeRun['pieces'] = [];
    const boxes: FacadeRun['boxes'] = [];
    for (const f of g.fs) {
      const p0 = pos(f, 0) - o;
      const p1 = pos(f, f.length) - o;
      boxes.push({ moduleId: f.moduleId, x0: Math.min(p0, p1), x1: Math.max(p0, p1), y0: f.y[0], y1: f.y[1] });
      for (const part of f.parts) {
        const a = pos(f, part.start) - o;
        const b = pos(f, part.end) - o;
        pieces.push({ part, moduleId: f.moduleId, x0: Math.min(a, b), x1: Math.max(a, b), y0: f.y[0], y1: f.y[1] });
      }
    }
    const mids = g.fs.map((f) => [(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2] as P2);
    const ys = g.fs.flatMap((f) => f.y);
    const modules = [...new Set([...boxes].sort((p, q) => p.x0 - q.x0 || p.y0 - q.y0).map((b) => b.moduleId))];
    return {
      sides: g.fs.map((f) => f.id),
      letter: i < 26 ? String.fromCharCode(65 + i) : `Z${i - 25}`,
      normal: g.n,
      right,
      length: Math.max(...all) - o,
      yMin: Math.min(...ys),
      yMax: Math.max(...ys),
      modules,
      pieces,
      boxes,
      mid: [mids.reduce((s, p) => s + p[0], 0) / mids.length, mids.reduce((s, p) => s + p[1], 0) / mids.length],
    };
  });
}

/** Bandes du plan : chaque partie de façade, décalée de `offset` mm vers l'extérieur (repère du plan). */
export function facadeStrips(facades: Facade[], offset: number): Array<{ kind: FacadePartKind; unheated?: boolean; p0: P2; p1: P2; color: string; key: string }> {
  const out: ReturnType<typeof facadeStrips> = [];
  for (const f of facades) {
    const u: P2 = [(f.b[0] - f.a[0]) / (f.length || 1), (f.b[1] - f.a[1]) / (f.length || 1)];
    const at = (t: number): P2 => [f.a[0] + u[0] * t + f.normal[0] * offset, f.a[1] + u[1] * t + f.normal[1] * offset];
    for (const p of f.parts) {
      if (p.kind === 'box') continue;
      out.push({ kind: p.kind, p0: at(p.start), p1: at(p.end), color: FACADE_COLORS[p.kind].plan, key: `${f.id}:${p.start}` });
    }
  }
  return out;
}

/** Modules d'une façade en texte court : « VBX-01 → VBX-04 » quand il y en a beaucoup. */
export function runModulesText(r: FacadeRun): string {
  return r.modules.length > 4 ? `${r.modules[0]} … ${r.modules[r.modules.length - 1]} (${r.modules.length})` : r.modules.join(', ');
}

export interface FacadesLayout {
  /** échelle (unités du dessin par mm du modèle) */
  s: number;
  cells: Array<{ run: FacadeRun; x: number; y: number; w: number; h: number }>;
  height: number;
}

/**
 * Disposition des façades en rangées à une même échelle : la plus longue tient dans la largeur, sans dépasser
 * `maxScale` ; `text` = taille du texte (titre au-dessus, numéros de box dessous).
 */
export function facadesLayout(runs: FacadeRun[], width: number, o: { maxScale: number; text: number; gap?: number; lang?: FacadeLang }): FacadesLayout {
  const L = FACADE_LABELS[o.lang ?? 'fr'];
  const gap = o.gap ?? o.text * 3;
  const maxLen = Math.max(1, ...runs.map((r) => r.length));
  const s = Math.min(o.maxScale, width / maxLen);
  const cells: FacadesLayout['cells'] = [];
  let x = 0;
  let y = 0;
  let rowH = 0;
  for (const run of runs) {
    const head = textWidth(L.title(run.letter, runModulesText(run)), o.text * 1.1, true) + textWidth(L.seen, o.text * 0.85) + o.text;
    const w = Math.min(width, Math.max(run.length * s, head));
    const h = o.text * 1.9 + (run.yMax - run.yMin) * s + o.text * 1.7;
    if (x > 0 && x + w > width + 1e-6) {
      x = 0;
      y += rowH + gap;
      rowH = 0;
    }
    cells.push({ run, x, y, w, h });
    x += w + gap;
    rowH = Math.max(rowH, h);
  }
  return { s, cells, height: cells.length ? y + rowH : 0 };
}

const txt = (x: number, y: number, s: string, size: number, o: { bold?: boolean; color?: string; anchor?: 'start' | 'middle' | 'end' } = {}) =>
  `<text x="${r2(x)}" y="${r2(y)}" font-family="${FONT}" font-size="${r2(size)}"${o.bold ? ' font-weight="700"' : ''} fill="${o.color ?? '#111827'}"${o.anchor && o.anchor !== 'start' ? ` text-anchor="${o.anchor}"` : ''}>${esc(s)}</text>`;

const rectS = (x: number, y: number, w: number, h: number, fill: string, stroke: string, sw: number, dash?: string) =>
  `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(Math.max(0, w))}" height="${r2(Math.max(0, h))}" fill="${fill}" stroke="${stroke}" stroke-width="${r2(sw)}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
const lineS = (x1: number, y1: number, x2: number, y2: number, stroke: string, sw: number, dash?: string) =>
  `<line x1="${r2(x1)}" y1="${r2(y1)}" x2="${r2(x2)}" y2="${r2(y2)}" stroke="${stroke}" stroke-width="${r2(sw)}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;

/** Reflets d'un vitrage (deux traits obliques). */
function glassMarks(x: number, y: number, w: number, h: number, sw: number): string {
  const k = Math.min(w, h) * 0.25;
  if (k < sw * 4) return '';
  const cx = x + w * 0.35;
  const cy = y + h * 0.35;
  return lineS(cx - k / 2, cy + k / 2, cx + k / 2, cy - k / 2, '#0369a1', sw * 0.6) + lineS(cx - k / 4 + k * 0.4, cy + k / 2 + k * 0.1, cx + k / 2 + k * 0.4 - k / 4, cy - k / 4 + k * 0.1, '#0369a1', sw * 0.6);
}

/** Élévations des façades (SVG, unités du cadre) + légende des parties présentes ; renvoie aussi la hauteur utilisée. */
export function facadesSvg(runs: FacadeRun[], box: { x: number; y: number; w: number }, lang: FacadeLang, o: { maxScale: number; text: number; legend?: boolean }): { svg: string; height: number } {
  const L = FACADE_LABELS[lang];
  const lay = facadesLayout(runs, box.w, { maxScale: o.maxScale, text: o.text, lang });
  const s = lay.s;
  const t = o.text;
  const sw = t * 0.06;
  const out: string[] = [];
  const used = new Set<FacadePartKind>();
  let unheatedUsed = false;
  for (const c of lay.cells) {
    const r = c.run;
    const X = (x: number) => box.x + c.x + x * s;
    const top = box.y + c.y + t * 1.9;
    const Y = (y: number) => top + (r.yMax - y) * s;
    out.push(txt(box.x + c.x, box.y + c.y + t * 1.1, L.title(r.letter, runModulesText(r)), t * 1.1, { bold: true, color: '#111827' }));
    out.push(txt(box.x + c.x + c.w, box.y + c.y + t * 1.1, L.seen, t * 0.85, { anchor: 'end', color: '#6b7280' }));
    // parties
    for (const p of r.pieces) {
      const k = p.part.kind;
      used.add(k);
      const col = FACADE_COLORS[k];
      const x0 = X(p.x0);
      const w = (p.x1 - p.x0) * s;
      const yb = Y(p.y0);
      const yt = Y(p.y1);
      if (k === 'box') {
        if (p.part.unheated) unheatedUsed = true;
        out.push(rectS(x0, yt, w, yb - yt, p.part.unheated ? '#f8fafc' : col.fill, col.stroke, sw, p.part.unheated ? `${r2(sw * 6)} ${r2(sw * 4)}` : undefined));
        const label = `${p.part.other ?? ''}${p.part.unheated ? ` (${L.unheated})` : ''}`;
        if (label && textWidth(label, t * 0.8) < w - t * 0.4) out.push(txt(x0 + w / 2, (yt + yb) / 2 + t * 0.3, label, t * 0.8, { anchor: 'middle', color: '#475569' }));
        continue;
      }
      if (k === 'ouvert') {
        out.push(rectS(x0, yt, w, yb - yt, col.fill, col.stroke, sw, `${r2(sw * 5)} ${r2(sw * 4)}`));
        if (textWidth(L.open, t * 0.8) < w - t * 0.4) out.push(txt(x0 + w / 2, (yt + yb) / 2 + t * 0.3, L.open, t * 0.8, { anchor: 'middle', color: '#b45309' }));
        continue;
      }
      if (k === 'mur') {
        out.push(rectS(x0, yt, w, yb - yt, col.fill, col.stroke, sw));
        continue;
      }
      if (k === 'vitre') {
        out.push(rectS(x0, yt, w, yb - yt, col.fill, col.stroke, sw));
        out.push(glassMarks(x0, yt, w, yb - yt, sw));
        continue;
      }
      // fenêtre dans un mur / porte : le mur autour, puis l'ouverture
      out.push(rectS(x0, yt, w, yb - yt, FACADE_COLORS.mur.fill, FACADE_COLORS.mur.stroke, sw));
      const oy0 = Y(p.y0 + p.part.z1);
      const oy1 = Y(p.y0 + p.part.z0);
      const inset = k === 'fenetre' ? Math.min(w * 0.08, 60 * s) : 0;
      if (k === 'fenetre') {
        out.push(rectS(x0 + inset, oy0, w - 2 * inset, oy1 - oy0, GLASS, col.stroke, sw * 1.4));
        out.push(glassMarks(x0 + inset, oy0, w - 2 * inset, oy1 - oy0, sw));
      } else {
        out.push(rectS(x0, oy0, w, oy1 - oy0, col.fill, col.stroke, sw * 1.4));
        // sens d'ouverture inconnu : traits d'une porte vus de dehors
        out.push(lineS(x0, oy0, x0 + w / 2, oy1, col.stroke, sw * 0.7, `${r2(sw * 4)} ${r2(sw * 3)}`));
        out.push(lineS(x0 + w, oy0, x0 + w / 2, oy1, col.stroke, sw * 0.7, `${r2(sw * 4)} ${r2(sw * 3)}`));
      }
    }
    // contour des box, sol, numéros
    for (const b of r.boxes) out.push(rectS(X(b.x0), Y(b.y1), (b.x1 - b.x0) * s, (b.y1 - b.y0) * s, 'none', '#1f2937', sw * 2));
    out.push(lineS(X(0) - t * 0.5, Y(r.yMin), X(r.length) + t * 0.5, Y(r.yMin), '#111827', sw * 3));
    for (const b of r.boxes.filter((x) => x.y0 <= r.yMin + 1)) {
      const w = (b.x1 - b.x0) * s;
      if (textWidth(b.moduleId, t * 0.8) < w) out.push(txt(X(b.x0) + w / 2, Y(r.yMin) + t * 1.2, b.moduleId, t * 0.8, { anchor: 'middle', color: '#374151' }));
    }
    for (const b of r.boxes.filter((x) => x.y0 > r.yMin + 1)) {
      const w = (b.x1 - b.x0) * s;
      if (textWidth(b.moduleId, t * 0.75) < w) out.push(txt(X(b.x0) + w / 2, Y(b.y1) + t * 1.0, b.moduleId, t * 0.75, { anchor: 'middle', color: '#374151' }));
    }
  }
  let height = lay.height;
  if (o.legend !== false && runs.length) {
    let lx = box.x;
    let ly = box.y + height + t * 2;
    const item = (sw0: string, label: string) => {
      const wTxt = textWidth(label, t * 0.9);
      if (lx > box.x && lx + t * 2.6 + wTxt > box.x + box.w) {
        lx = box.x;
        ly += t * 1.6;
      }
      out.push(sw0.replace('{x}', r2(lx)).replace('{y}', r2(ly - t * 0.75)));
      out.push(txt(lx + t * 2.2, ly, label, t * 0.9, { color: '#374151' }));
      lx += t * 3.4 + wTxt;
    };
    const order: FacadePartKind[] = ['mur', 'vitre', 'fenetre', 'porte', 'ouvert', 'box'];
    for (const k of order) {
      if (!used.has(k)) continue;
      const c = FACADE_COLORS[k];
      const fill = k === 'fenetre' ? GLASS : c.fill;
      item(`<rect x="{x}" y="{y}" width="${r2(t * 1.6)}" height="${r2(t * 0.9)}" fill="${fill}" stroke="${c.stroke}" stroke-width="${r2(sw * 1.4)}"${k === 'ouvert' ? ` stroke-dasharray="${r2(sw * 4)} ${r2(sw * 3)}"` : ''}/>`, L.kinds[k]);
    }
    if (unheatedUsed) item(`<rect x="{x}" y="{y}" width="${r2(t * 1.6)}" height="${r2(t * 0.9)}" fill="#f8fafc" stroke="#64748b" stroke-width="${r2(sw * 1.4)}" stroke-dasharray="${r2(sw * 4)} ${r2(sw * 3)}"/>`, `${L.kinds.box} (${L.unheated})`);
    height = ly - box.y + t * 0.6;
  }
  return { svg: out.join(''), height };
}
