// Figures du rapport thermique (SVG en mm, dans un cadre x, y, w, h de la page) : coupe d'un détail 2D avec son champ
// de températures (bandes de couleur fusionnées par ligne de cellules, contours des matériaux, point le plus froid,
// échelle), plan de l'installation (box par usage, murs extérieurs), barres des postes de H_T. Pur.
import type { DetailDisplay, DetailRegion, DetailResult, DetailSpec } from '../core/detail';
import type { Envelope, FacadePartKind } from '../core/envelope';
import { FACADE_COLORS, facadeRuns, facadeStrips } from './facades';
import type { ZoneSetting } from '../core/zones';
import { zoneConditions } from '../core/zones';
import type { Poste } from '../core/study';
import { FONT, esc, r2 } from '../../structure/report/doc';
import { textWidth } from '../../structure/report/metrics';
import { airSpots, fitLabel } from '../core/airZones';

/** Air intérieur / extérieur des coupes : teinte de fond et couleur des étiquettes. */
export const AIR_STYLE = { in: { fill: '#fdeaea', text: '#9f1239' }, out: { fill: '#e2edfb', text: '#1e40af' } } as const;

type P2 = [number, number];
const txt = (x: number, y: number, s: string, size: number, o: { bold?: boolean; color?: string; anchor?: 'start' | 'middle' | 'end' } = {}) =>
  `<text x="${r2(x)}" y="${r2(y)}" font-family="${FONT}" font-size="${r2(size)}"${o.bold ? ' font-weight="700"' : ''} fill="${o.color ?? '#111827'}"${o.anchor && o.anchor !== 'start' ? ` text-anchor="${o.anchor}"` : ''}>${esc(s)}</text>`;

/** Couleur d'une fraction 0 (extérieur) → 1 (intérieur), même échelle que l'éditeur de détail. */
export function tempColor(f: number): string {
  const stops: Array<[number, number, number]> = [
    [37, 52, 148],
    [44, 127, 184],
    [65, 182, 196],
    [127, 205, 187],
    [254, 224, 139],
    [244, 109, 67],
    [165, 0, 38],
  ];
  const t = Math.min(1, Math.max(0, f)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(t));
  const u = t - i;
  const c = [0, 1, 2].map((k) => Math.round(stops[i][k] + (stops[i + 1][k] - stops[i][k]) * u));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function regionBox(r: DetailRegion): [number, number, number, number] {
  if (r.rect) return [Math.min(r.rect.x, r.rect.x + r.rect.w), Math.min(r.rect.y, r.rect.y + r.rect.h), Math.max(r.rect.x, r.rect.x + r.rect.w), Math.max(r.rect.y, r.rect.y + r.rect.h)];
  const xs = (r.poly ?? []).map((p) => p[0]);
  const ys = (r.poly ?? []).map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** Fenêtre à montrer d'un détail : sa zone « focus », sinon tout le dessin. */
export function detailWindow(spec: DetailSpec): [number, number, number, number] {
  if (spec.focus) return spec.focus;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of spec.regions) {
    const b = regionBox(r);
    x0 = Math.min(x0, b[0]);
    y0 = Math.min(y0, b[1]);
    x1 = Math.max(x1, b[2]);
    y1 = Math.max(y1, b[3]);
  }
  return [x0, y0, x1, y1];
}

let clipSeq = 0;

/** Bandes de température : 12 classes de fraction. */
const BANDS = 12;

/**
 * Coupe calculée : champ de températures en bandes (à la fraction (θ − θe) / (θi − θe)), contours des régions,
 * point le plus froid. `legend` = texte de l'échelle ; les températures affichées sont θe + f (θi − θe).
 */
/** Textes de la légende des éléments dessinés mais pas calculés. */
export interface DisplayLegend {
  vapour: string;
  membrane: string;
  outside: string;
  /** lattes d'un lattage (absent : pas de légende pour elles) */
  batten?: string;
}

const DISPLAY_STYLE = {
  vapour: { stroke: '#1d4ed8', dash: '1.4 0.7', width: 0.4 },
  membrane: { stroke: '#0f766e', dash: '0.5 0.45', width: 0.35 },
};

/** Éléments dessinés sans être calculés : membranes (traits), bardage / couches hors calcul (zones tiretées). */
function displaySvg(spec: DetailSpec, X: (x: number) => number, Y: (y: number) => number, s: number): string {
  const out: string[] = [];
  for (const g of spec.display ?? []) {
    if (g.rect) {
      const { x, y, w, h } = g.rect;
      if (g.style === 'batten') out.push(`<rect x="${r2(X(x))}" y="${r2(Y(y + h))}" width="${r2(w * s)}" height="${r2(h * s)}" fill="${BATTEN_FILL}" stroke="#78350f" stroke-width="0.15"/>`);
      else out.push(`<rect x="${r2(X(x))}" y="${r2(Y(y + h))}" width="${r2(w * s)}" height="${r2(h * s)}" fill="#e9dcc4" fill-opacity="0.9" stroke="#6b7280" stroke-width="0.15" stroke-dasharray="0.8 0.5"/>`);
    } else if (g.line?.length) {
      const st = DISPLAY_STYLE[g.style === 'vapour' ? 'vapour' : 'membrane'];
      out.push(`<polyline points="${g.line.map((p) => `${r2(X(p[0]))},${r2(Y(p[1]))}`).join(' ')}" fill="none" stroke="${st.stroke}" stroke-width="${st.width}" stroke-dasharray="${st.dash}"/>`);
    }
  }
  return out.join('');
}

/** Couleur des lattes dessinées (bois). */
const BATTEN_FILL = '#c8a165';

/** Légende des éléments dessinés (une ligne), seulement les styles présents. */
function displayLegendSvg(spec: DetailSpec, x: number, y: number, w: number, L: DisplayLegend): string {
  const styles = new Set((spec.display ?? []).map((g) => (g.rect ? (g.style === 'batten' ? 'batten' : 'outside') : g.style)));
  const items = (['vapour', 'membrane', 'outside', 'batten'] as const).filter((k) => styles.has(k) && (k !== 'batten' || L.batten));
  if (!items.length) return '';
  const out: string[] = [];
  const step = w / items.length;
  items.forEach((k, i) => {
    const x0 = x + i * step;
    if (k === 'outside') out.push(`<rect x="${r2(x0)}" y="${r2(y - 1.6)}" width="5" height="2" fill="#e9dcc4" stroke="#6b7280" stroke-width="0.15" stroke-dasharray="0.8 0.5"/>`);
    else if (k === 'batten') out.push(`<rect x="${r2(x0)}" y="${r2(y - 1.6)}" width="5" height="2" fill="${BATTEN_FILL}" stroke="#78350f" stroke-width="0.15"/>`);
    else {
      const st = DISPLAY_STYLE[k];
      out.push(`<line x1="${r2(x0)}" y1="${r2(y - 0.6)}" x2="${r2(x0 + 5)}" y2="${r2(y - 0.6)}" stroke="${st.stroke}" stroke-width="${st.width}" stroke-dasharray="${st.dash}"/>`);
    }
    out.push(txt(x0 + 6.2, y, L[k] ?? '', 2.0, { color: '#374151' }));
  });
  return out.join('');
}

export function detailSvg(
  spec: DetailSpec,
  res: DetailResult,
  box: { x: number; y: number; w: number; h: number },
  o: { legend: string; cold: string; thetaE: number; thetaI: number; fmt: (v: number) => string; display?: DisplayLegend; air?: { inside: string; outside: string }; sides?: { inside: string; outside: string } },
): string {
  const [wx0, wy0, wx1, wy1] = detailWindow(spec);
  const hasDisplay = !!(spec.display?.length && o.display);
  const legendH = hasDisplay ? 10.5 : 7;
  const s = Math.min(box.w / Math.max(1, wx1 - wx0), (box.h - legendH) / Math.max(1, wy1 - wy0));
  const dw = (wx1 - wx0) * s;
  const dh = (wy1 - wy0) * s;
  const ox = box.x + (box.w - dw) / 2;
  const oy = box.y;
  const X = (x: number) => ox + (x - wx0) * s;
  const Y = (y: number) => oy + dh - (y - wy0) * s;
  const id = `thclip${++clipSeq}`;
  const out: string[] = [`<defs><clipPath id="${id}"><rect x="${r2(ox)}" y="${r2(oy)}" width="${r2(dw)}" height="${r2(dh)}"/></clipPath></defs>`, `<g clip-path="url(#${id})">`];
  out.push(`<rect x="${r2(ox)}" y="${r2(oy)}" width="${r2(dw)}" height="${r2(dh)}" fill="#f8fafc"/>`);
  const theta = spec.theta ?? { in: 20, out: -10 };
  const dT = theta.in - theta.out || 1;
  const { xs, ys } = res.grid;
  const nx = xs.length - 1;
  for (let j = 0; j < ys.length - 1; j++) {
    if (ys[j + 1] < wy0 || ys[j] > wy1) continue;
    let run: { i0: number; i1: number; band: number } | null = null;
    const flush = () => {
      if (!run) return;
      const x0 = Math.max(wx0, xs[run.i0]);
      const x1 = Math.min(wx1, xs[run.i1 + 1]);
      const y0 = Math.max(wy0, ys[j]);
      const y1 = Math.min(wy1, ys[j + 1]);
      if (x1 > x0 && y1 > y0)
        out.push(`<rect x="${r2(X(x0))}" y="${r2(Y(y1))}" width="${r2((x1 - x0) * s + 0.05)}" height="${r2((y1 - y0) * s + 0.05)}" fill="${run.band === -1 ? AIR_STYLE.in.fill : run.band === -2 ? AIR_STYLE.out.fill : tempColor((run.band + 0.5) / BANDS)}"/>`);
      run = null;
    };
    for (let i = 0; i < nx; i++) {
      if (xs[i + 1] < wx0 || xs[i] > wx1) {
        flush();
        continue;
      }
      const t = res.temps[j * nx + i];
      // air : intérieur (−1) / extérieur (−2) teintés, sinon rien
      const m = res.cellMat?.[j * nx + i];
      const band = Number.isNaN(t) ? (m === -1 ? -1 : m === -2 ? -2 : null) : Math.min(BANDS - 1, Math.max(0, Math.floor(((t - theta.out) / dT) * BANDS)));
      if (band === null) {
        flush();
        continue;
      }
      if (run && run.band === band && run.i1 === i - 1) run.i1 = i;
      else {
        flush();
        run = { i0: i, i1: i, band };
      }
    }
    flush();
  }
  // contours des régions (sans les vides)
  for (const r of spec.regions) {
    if (r.material === 'VOID') continue;
    if (r.rect) {
      const b = regionBox(r);
      if (b[2] < wx0 || b[0] > wx1 || b[3] < wy0 || b[1] > wy1) continue;
      out.push(`<rect x="${r2(X(b[0]))}" y="${r2(Y(b[3]))}" width="${r2((b[2] - b[0]) * s)}" height="${r2((b[3] - b[1]) * s)}" fill="none" stroke="#1f2937" stroke-width="0.12"/>`);
    } else if (r.poly?.length)
      out.push(`<polygon points="${r.poly.map((p) => `${r2(X(p[0]))},${r2(Y(p[1]))}`).join(' ')}" fill="none" stroke="#1f2937" stroke-width="0.12"/>`);
  }
  out.push(displaySvg(spec, X, Y, s));
  // « INTÉRIEUR » / « EXTÉRIEUR » dans le plus grand rectangle d'air libre de chaque zone (deux étages = deux fois)
  if (o.air) {
    const blocked = (spec.display ?? []).filter((g) => g.rect).map((g) => [g.rect!.x, g.rect!.y, g.rect!.x + g.rect!.w, g.rect!.y + g.rect!.h] as [number, number, number, number]);
    for (const sp of airSpots(res, [wx0, wy0, wx1, wy1], blocked)) {
      const label = sp.kind === 'in' ? o.air.inside : o.air.outside;
      const [x0, y0, x1, y1] = sp.rect;
      const fit = fitLabel((x1 - x0) * s, (y1 - y0) * s, textWidth(label, 1, true), 3.2, 1.6);
      if (!fit) continue;
      const cx = X((x0 + x1) / 2);
      const cy = Y((y0 + y1) / 2);
      const t = `<text x="${r2(cx)}" y="${r2(cy + fit.size * 0.36)}" font-family="${FONT}" font-size="${r2(fit.size)}" font-weight="700" fill="${AIR_STYLE[sp.kind].text}" text-anchor="middle" letter-spacing="0.2"${fit.rotate ? ` transform="rotate(-90 ${r2(cx)} ${r2(cy)})"` : ''}>${esc(label)}</text>`;
      out.push(t);
    }
  }
  out.push('</g>');
  out.push(`<rect x="${r2(ox)}" y="${r2(oy)}" width="${r2(dw)}" height="${r2(dh)}" fill="none" stroke="#9ca3af" stroke-width="0.2"/>`);
  // point le plus froid
  if (res.coldPoint) {
    const [cx, cy] = res.coldPoint;
    if (cx >= wx0 && cx <= wx1 && cy >= wy0 && cy <= wy1) {
      out.push(`<circle cx="${r2(X(cx))}" cy="${r2(Y(cy))}" r="1.2" fill="none" stroke="#111827" stroke-width="0.35"/><circle cx="${r2(X(cx))}" cy="${r2(Y(cy))}" r="0.35" fill="#111827"/>`);
      const right = X(cx) < ox + dw * 0.6;
      out.push(txt(X(cx) + (right ? 2 : -2), Y(cy) - 1.6, o.cold, 2.2, { anchor: right ? 'start' : 'end', bold: true }));
    }
  }
  // échelle
  const ly = oy + dh + 2.2;
  const lw = Math.min(90, box.w);
  const lx = box.x + (box.w - lw) / 2;
  for (let k = 0; k < BANDS; k++) out.push(`<rect x="${r2(lx + (k * lw) / BANDS)}" y="${r2(ly)}" width="${r2(lw / BANDS + 0.05)}" height="2" fill="${tempColor((k + 0.5) / BANDS)}"/>`);
  out.push(txt(lx - 1, ly + 1.7, o.sides ? `${o.sides.outside} ${o.fmt(o.thetaE)} °C` : `${o.fmt(o.thetaE)} °C`, 2.1, { anchor: 'end', color: o.sides ? AIR_STYLE.out.text : undefined }));
  out.push(txt(lx + lw + 1, ly + 1.7, o.sides ? `${o.fmt(o.thetaI)} °C ${o.sides.inside}` : `${o.fmt(o.thetaI)} °C`, 2.1, { color: o.sides ? AIR_STYLE.in.text : undefined }));
  out.push(txt(box.x + box.w / 2, ly + 4.6, o.legend, 2.1, { anchor: 'middle', color: '#6b7280' }));
  if (hasDisplay && o.display) out.push(displayLegendSvg(spec, box.x + 4, ly + 8.2, box.w - 8, o.display));
  return out.join('');
}

/**
 * Coupe d'une paroi en matériaux (couleurs par matériau, montants, membranes en trait, bardage tireté) avec ses couches
 * numérotées : le dessin à gauche, les textes à droite reliés par des traits de rappel. `callouts` : y du milieu de la
 * couche (mm du dessin) et texte, de l'intérieur vers l'extérieur.
 */
export function layeredSectionSvg(spec: DetailSpec, box: { x: number; y: number; w: number; h: number }, colorOf: (key: string) => string, callouts: Array<{ y: number; text: string }>, labels: { inside: string; outside: string }): string {
  let wx0 = Infinity;
  let wy0 = Infinity;
  let wx1 = -Infinity;
  let wy1 = -Infinity;
  const grow = (b: [number, number, number, number]) => {
    wx0 = Math.min(wx0, b[0]);
    wy0 = Math.min(wy0, b[1]);
    wx1 = Math.max(wx1, b[2]);
    wy1 = Math.max(wy1, b[3]);
  };
  for (const r of spec.regions) grow(regionBox(r));
  for (const g of spec.display ?? []) if (g.rect) grow([g.rect.x, g.rect.y, g.rect.x + g.rect.w, g.rect.y + g.rect.h]);
  const dW = box.w * 0.42;
  const s = Math.min(dW / Math.max(1, wx1 - wx0), (box.h - 10) / Math.max(1, wy1 - wy0));
  const dw = (wx1 - wx0) * s;
  const dh = (wy1 - wy0) * s;
  const ox = box.x;
  const oy = box.y + 5 + (box.h - 10 - dh) / 2;
  const X = (x: number) => ox + (x - wx0) * s;
  const Y = (y: number) => oy + dh - (y - wy0) * s;
  const out: string[] = [];
  for (const r of spec.regions) {
    const b = regionBox(r);
    const fill = r.material === 'VOID' ? '#ffffff' : r.material === 'AIR' ? '#dbeafe' : colorOf(r.material);
    out.push(`<rect x="${r2(X(b[0]))}" y="${r2(Y(b[3]))}" width="${r2((b[2] - b[0]) * s)}" height="${r2((b[3] - b[1]) * s)}" fill="${fill}" stroke="#1f2937" stroke-width="0.12"/>`);
  }
  out.push(displaySvg(spec, X, Y, s));
  out.push(txt(ox, oy - 1.5, labels.outside.toLocaleUpperCase(), 2.4, { color: AIR_STYLE.out.text, bold: true }));
  out.push(txt(ox, oy + dh + 3.4, labels.inside.toLocaleUpperCase(), 2.4, { color: AIR_STYLE.in.text, bold: true }));
  // textes à droite, du haut (extérieur) vers le bas (intérieur), écartés d'au moins 3,4 mm
  const rows = callouts.map((c, i) => ({ ...c, n: i + 1, yy: Y(c.y) })).sort((a, b) => a.yy - b.yy);
  const gap = 3.4;
  const tx = ox + dw + 14;
  let prev = -Infinity;
  const placed = rows.map((r) => {
    const y = Math.max(r.yy, prev + gap);
    prev = y;
    return { ...r, ty: y };
  });
  const over = placed.length ? placed[placed.length - 1].ty - (box.y + box.h - 2) : 0;
  if (over > 0) for (const p of placed) p.ty -= over;
  for (const p of placed) {
    out.push(`<polyline points="${r2(ox + dw)},${r2(p.yy)} ${r2(ox + dw + 6)},${r2(p.yy)} ${r2(tx - 4.5)},${r2(p.ty)}" fill="none" stroke="#6b7280" stroke-width="0.15"/>`);
    out.push(`<circle cx="${r2(tx - 2.4)}" cy="${r2(p.ty)}" r="1.5" fill="#ffffff" stroke="#374151" stroke-width="0.18"/>`);
    out.push(txt(tx - 2.4, p.ty + 0.7, String(p.n), 1.8, { anchor: 'middle', bold: true }));
    const maxW = box.x + box.w - tx;
    const size = Math.max(1.5, Math.min(2.1, (2.1 * maxW) / Math.max(1, textWidth(p.text, 2.1))));
    out.push(txt(tx, p.ty + 0.75, p.text, size));
  }
  return out.join('');
}

/** Région visible tout en haut (la dernière dessinée l'emporte) au point (x, y) du dessin. */
function topRegionAt(spec: DetailSpec, x: number, y: number): DetailRegion | undefined {
  for (let k = spec.regions.length - 1; k >= 0; k--) {
    const r = spec.regions[k];
    if (r.rect) {
      const b = regionBox(r);
      if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) return r;
    } else if (r.poly?.length) {
      let inside = false;
      const P = r.poly;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        const [xi, yi] = P[i];
        const [xj, yj] = P[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-12) + xi) inside = !inside;
      }
      if (inside) return r;
    }
  }
  return undefined;
}

/**
 * Points où montrer un groupe de régions dans la fenêtre : dans chacune, une grille de points visibles (la région du
 * dessus est bien l'une d'elles) et des points tout près des bords (parois minces), avec leur éloignement des bords ;
 * les meilleurs d'abord. Vide si le groupe est entièrement caché ou hors de la fenêtre.
 */
function anchorCandidates(spec: DetailSpec, regs: Set<DetailRegion>, win: [number, number, number, number]): Array<{ p: [number, number]; score: number }> {
  const out: Array<{ p: [number, number]; score: number }> = [];
  const W = Math.max(1, win[2] - win[0]);
  const cap = 0.04 * Math.max(W, win[3] - win[1]);
  for (const r of regs) {
    const b = regionBox(r);
    const x0 = Math.max(b[0], win[0]);
    const y0 = Math.max(b[1], win[1]);
    const x1 = Math.min(b[2], win[2]);
    const y1 = Math.min(b[3], win[3]);
    if (x1 <= x0 || y1 <= y0) continue;
    const N = 9;
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) pts.push([x0 + ((i + 0.5) * (x1 - x0)) / N, y0 + ((j + 0.5) * (y1 - y0)) / N]);
    // parois minces (tube, tôle) : points tout près des bords de la région aussi
    const dx = Math.min(0.5, (x1 - x0) / 4);
    const dy = Math.min(0.5, (y1 - y0) / 4);
    for (let i = 0; i < N; i++) {
      const fx = x0 + ((i + 0.5) * (x1 - x0)) / N;
      const fy = y0 + ((i + 0.5) * (y1 - y0)) / N;
      pts.push([fx, y0 + dy], [fx, y1 - dy], [x0 + dx, fy], [x1 - dx, fy]);
    }
    for (const [x, y] of pts) {
      const top = topRegionAt(spec, x, y);
      if (!top || !regs.has(top)) continue;
      // éloignement des bords visibles (épaisseur utile, plafonné), puis le côté droit : trait de rappel plus court
      const score = Math.min(x - x0, x1 - x, y - y0, y1 - y, cap) + (0.3 * cap * (x - win[0])) / W;
      out.push({ p: [x, y], score });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Groupe légendé d'une coupe en matériaux : un matériau, ou une de ses couches (épaisseur `t`) dans une période. */
interface LegendGroup {
  key: string;
  lambda?: number;
  regs: Set<DetailRegion>;
  t?: number;
}

/**
 * Groupes à légender : un par matériau ; dans une période de toiture / plancher (coupe verticale), un par couche quand
 * un même matériau forme plusieurs couches (A. Pinchart 08.12.2026 : « la couche de PIR de 45 mm n'est pas dessinée »
 * — elle l'était, mais confondue avec le PIR de 100 mm sous une seule étiquette « PIR »). Une couche = régions du même
 * matériau sur la même hauteur couvrant au moins la moitié de la largeur montrée.
 */
export function materialLegendGroups(spec: DetailSpec, win: [number, number, number, number] = detailWindow(spec)): LegendGroup[] {
  const byMat = new Map<string, DetailRegion[]>();
  for (const r of spec.regions) {
    if (r.material === 'VOID') continue;
    const l = byMat.get(r.material);
    if (l) l.push(r);
    else byMat.set(r.material, [r]);
  }
  const W = Math.max(1, win[2] - win[0]);
  const split = spec.kind === 'period' && spec.section === 'vertical';
  const groups: LegendGroup[] = [];
  for (const [key, regs] of byMat) {
    const lambda = regs[0].lambda;
    if (split) {
      const bands = new Map<string, { y0: number; y1: number; regs: DetailRegion[]; cover: number }>();
      for (const r of regs) {
        const b = regionBox(r);
        const k = `${Math.round(b[1] * 2)}|${Math.round(b[3] * 2)}`;
        const g = bands.get(k) ?? { y0: b[1], y1: b[3], regs: [], cover: 0 };
        g.regs.push(r);
        g.cover += Math.max(0, Math.min(b[2], win[2]) - Math.max(b[0], win[0]));
        bands.set(k, g);
      }
      const layers = [...bands.values()].filter((g) => g.cover >= 0.5 * W && g.y1 > win[1] && g.y0 < win[3]).sort((a, b) => b.y1 - a.y1);
      if (layers.length >= 2) {
        const rest = regs.filter((r) => !layers.some((g) => g.regs.includes(r)));
        layers.forEach((g, i) => groups.push({ key, lambda, regs: new Set([...g.regs, ...(i === 0 ? rest : [])]), t: g.y1 - g.y0 }));
        continue;
      }
    }
    groups.push({ key, lambda, regs: new Set(regs) });
  }
  return groups;
}

/** Texte d'un matériau dans la légende d'une coupe (nom, λ…), ou rien pour ne pas le légender. */
export type MaterialLabel = (key: string, lambda?: number) => string | null;

/**
 * Coupe d'une jonction ou d'une période (toiture, plancher) en matériaux (A. Pinchart 07.12.2026 : « plus de plans de
 * coupe des différents planchers, sols… qu'on puisse voir quel matériau a quoi, comme pour l'ossature des murs ») :
 * chaque région dans la couleur de son matériau, l'air intérieur / extérieur teinté, membranes / bardage / lattes ; un
 * repère numéroté par matériau relié à sa légende à droite (du haut vers le bas), INTÉRIEUR / EXTÉRIEUR dans l'air.
 */
export function materialSectionSvg(
  spec: DetailSpec,
  res: DetailResult | undefined,
  box: { x: number; y: number; w: number; h: number },
  o: { colorOf: (key: string) => string; label: MaterialLabel; air?: { inside: string; outside: string }; display?: DisplayLegend; displayNames?: (d: DetailDisplay) => string | null; window?: [number, number, number, number]; mm?: (t: number) => string },
): string {
  const [wx0, wy0, wx1, wy1] = o.window ?? detailWindow(spec);
  const hasDisplay = !!(spec.display?.length && o.display);
  const legendH = hasDisplay ? 5 : 0;
  const dW = box.w * 0.52;
  // 4 mm au-dessus et en dessous pour INTÉRIEUR / EXTÉRIEUR écrits hors du dessin
  const s = Math.min(dW / Math.max(1, wx1 - wx0), (box.h - legendH - 9) / Math.max(1, wy1 - wy0));
  const dw = (wx1 - wx0) * s;
  const dh = (wy1 - wy0) * s;
  const ox = box.x;
  const oy = box.y + 4 + Math.max(0, (box.h - legendH - 9 - dh) / 2);
  const X = (x: number) => ox + (x - wx0) * s;
  const Y = (y: number) => oy + dh - (y - wy0) * s;
  const id = `thmclip${++clipSeq}`;
  const out: string[] = [`<defs><clipPath id="${id}"><rect x="${r2(ox)}" y="${r2(oy)}" width="${r2(dw)}" height="${r2(dh)}"/></clipPath></defs>`, `<g clip-path="url(#${id})">`];
  out.push(`<rect x="${r2(ox)}" y="${r2(oy)}" width="${r2(dw)}" height="${r2(dh)}" fill="#ffffff"/>`);
  for (const r of spec.regions) {
    const fill = r.material === 'VOID' ? '#ffffff' : r.material === 'AIR' ? '#dbeafe' : o.colorOf(r.material);
    const stroke = r.material === 'VOID' ? 'none' : '#1f2937';
    if (r.rect) {
      const b = regionBox(r);
      if (b[2] < wx0 || b[0] > wx1 || b[3] < wy0 || b[1] > wy1) continue;
      out.push(`<rect x="${r2(X(b[0]))}" y="${r2(Y(b[3]))}" width="${r2((b[2] - b[0]) * s)}" height="${r2((b[3] - b[1]) * s)}" fill="${fill}" stroke="${stroke}" stroke-width="0.12"/>`);
    } else if (r.poly?.length) out.push(`<polygon points="${r.poly.map((p) => `${r2(X(p[0]))},${r2(Y(p[1]))}`).join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="0.12"/>`);
  }
  // air intérieur / extérieur teinté (cellules d'air du calcul reliées aux points intérieur / extérieur)
  if (res?.cellMat) {
    const { xs, ys } = res.grid;
    const nx = xs.length - 1;
    for (let j = 0; j < ys.length - 1; j++) {
      if (ys[j + 1] < wy0 || ys[j] > wy1) continue;
      let i = 0;
      while (i < nx) {
        const m = res.cellMat[j * nx + i];
        if (m !== -1 && m !== -2) {
          i++;
          continue;
        }
        let k = i;
        while (k + 1 < nx && res.cellMat[j * nx + k + 1] === m) k++;
        const x0 = Math.max(wx0, xs[i]);
        const x1 = Math.min(wx1, xs[k + 1]);
        const y0 = Math.max(wy0, ys[j]);
        const y1 = Math.min(wy1, ys[j + 1]);
        if (x1 > x0 && y1 > y0) out.push(`<rect x="${r2(X(x0))}" y="${r2(Y(y1))}" width="${r2((x1 - x0) * s + 0.05)}" height="${r2((y1 - y0) * s + 0.05)}" fill="${m === -1 ? AIR_STYLE.in.fill : AIR_STYLE.out.fill}"/>`);
        i = k + 1;
      }
    }
  }
  out.push(displaySvg(spec, X, Y, s));
  const placedAir = new Set<'in' | 'out'>();
  if (o.air && res?.cellMat) {
    const blocked = (spec.display ?? []).filter((g) => g.rect).map((g) => [g.rect!.x, g.rect!.y, g.rect!.x + g.rect!.w, g.rect!.y + g.rect!.h] as [number, number, number, number]);
    // un seul INTÉRIEUR (deux s'il y a deux locaux chauffés : jonction entre niveaux), un seul EXTÉRIEUR
    const maxIn = spec.seeds.inMore?.length ? 2 : 1;
    const count = { in: 0, out: 0 };
    for (const sp of airSpots(res, [wx0, wy0, wx1, wy1], blocked)) {
      if (count[sp.kind] >= (sp.kind === 'in' ? maxIn : 1)) continue;
      const label = sp.kind === 'in' ? o.air.inside : o.air.outside;
      const [x0, y0, x1, y1] = sp.rect;
      const fit = fitLabel((x1 - x0) * s, (y1 - y0) * s, textWidth(label, 1, true), 3.2, 1.6);
      if (!fit) continue;
      count[sp.kind]++;
      placedAir.add(sp.kind);
      const cx = X((x0 + x1) / 2);
      const cy = Y((y0 + y1) / 2);
      out.push(`<text x="${r2(cx)}" y="${r2(cy + fit.size * 0.36)}" font-family="${FONT}" font-size="${r2(fit.size)}" font-weight="700" fill="${AIR_STYLE[sp.kind].text}" text-anchor="middle" letter-spacing="0.2"${fit.rotate ? ` transform="rotate(-90 ${r2(cx)} ${r2(cy)})"` : ''}>${esc(label)}</text>`);
    }
  }
  out.push('</g>');
  out.push(`<rect x="${r2(ox)}" y="${r2(oy)}" width="${r2(dw)}" height="${r2(dh)}" fill="none" stroke="#9ca3af" stroke-width="0.2"/>`);
  // air trop mince pour y écrire (toiture, plancher) : INTÉRIEUR / EXTÉRIEUR au-dessus ou en dessous du dessin
  if (o.air) {
    const cy = (wy0 + wy1) / 2;
    for (const kind of ['out', 'in'] as const) {
      if (placedAir.has(kind)) continue;
      const seed = kind === 'in' ? spec.seeds.in : spec.seeds.out;
      if (!seed || Math.abs(seed[1] - cy) < (wy1 - wy0) * 0.25) continue;
      const above = seed[1] > cy;
      const label = (kind === 'in' ? o.air.inside : o.air.outside).toLocaleUpperCase();
      out.push(txt(ox, above ? oy - 1.2 : oy + dh + 3.2, label, 2.4, { color: AIR_STYLE[kind].text, bold: true }));
    }
  }
  // repères : un par matériau visible (une par couche dans une période), légende à droite triée de haut en bas. Deux
  // repères ne sont jamais à la même hauteur : leurs traits de rappel partent à l'horizontale vers la droite, puis en
  // biais vers leur numéro — à la même hauteur, ils se superposaient et se croisaient (retour du 08.12.2026).
  const GAP = 1.8;
  const rows: Array<{ ax: number; ay: number; text: string }> = [];
  const taken = (ay: number) => rows.some((r) => Math.abs(r.ay - ay) < GAP);
  // éléments dessinés hors calcul (membranes, bardage, lattes) : position imposée par leur dessin, placés d'abord
  for (const g of spec.display ?? []) {
    const text = o.displayNames?.(g);
    if (!text || rows.some((r) => r.text === text)) continue;
    // vers la droite de ce qui est montré (trait de rappel court), jamais à la hauteur d'un autre repère si possible
    const xr = wx0 + 0.85 * (wx1 - wx0);
    const pts: Array<[number, number]> = [];
    if (g.rect) {
      const x0 = Math.max(g.rect.x, wx0);
      const x1 = Math.min(g.rect.x + g.rect.w, wx1);
      const y0 = Math.max(g.rect.y, wy0);
      const y1 = Math.min(g.rect.y + g.rect.h, wy1);
      if (x1 > x0 && y1 > y0) for (const f of [0.5, 0.3, 0.7]) pts.push([Math.min(Math.max(xr, x0), x1), y0 + f * (y1 - y0)]);
    } else if (g.line?.length)
      for (let i = 0; i + 1 < g.line.length; i++) {
        const [a, b] = [g.line[i], g.line[i + 1]];
        for (const f of [0.5, 0.25, 0.75, 0.1, 0.9]) pts.push([a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])]);
      }
    const inWin = pts.filter((q) => q[0] >= wx0 && q[0] <= wx1 && q[1] >= wy0 && q[1] <= wy1).sort((a, b) => Math.abs(a[0] - xr) - Math.abs(b[0] - xr));
    const p = inWin.find((q) => !taken(Y(q[1]))) ?? inWin[0];
    if (!p) continue;
    rows.push({ ax: X(p[0]), ay: Y(p[1]), text });
  }
  // matériaux : le plus contraint d'abord (le moins de hauteurs possibles), au meilleur point libre en hauteur
  const mm = o.mm ?? ((t: number) => `${Math.round(t)} mm`);
  const wanted = materialLegendGroups(spec, [wx0, wy0, wx1, wy1])
    .map((g) => {
      const base = o.label(g.key, g.lambda);
      const cands = base ? anchorCandidates(spec, g.regs, [wx0, wy0, wx1, wy1]).map((c) => ({ ax: X(c.p[0]), ay: Y(c.p[1]) })) : [];
      return { text: base ? (g.t !== undefined ? `${base} — ${mm(g.t)}` : base) : '', cands, levels: new Set(cands.map((c) => Math.round(c.ay / GAP))).size };
    })
    .filter((g) => g.text && g.cands.length && !rows.some((r) => r.text === g.text))
    .sort((a, b) => a.levels - b.levels);
  for (const g of wanted) {
    const c = g.cands.find((x) => !taken(x.ay)) ?? g.cands[0];
    rows.push({ ax: c.ax, ay: c.ay, text: g.text });
  }
  rows.sort((a, b) => a.ay - b.ay || a.ax - b.ax);
  const gap = 3.4;
  const tx = ox + dw + 14;
  const top = box.y + 1.5;
  let prev = top - gap;
  const placed = rows.map((r) => {
    const ty = Math.max(r.ay, prev + gap);
    prev = ty;
    return { ...r, ty };
  });
  const bottom = box.y + box.h - legendH - 1;
  const over = placed.length ? placed[placed.length - 1].ty - bottom : 0;
  if (over > 0) {
    for (const p of placed) p.ty -= over;
    for (let i = 0; i < placed.length; i++) placed[i].ty = Math.max(placed[i].ty, top + i * gap);
  }
  placed.forEach((p, i) => {
    out.push(`<polyline points="${r2(p.ax)},${r2(p.ay)} ${r2(ox + dw + 6)},${r2(p.ay)} ${r2(tx - 4.5)},${r2(p.ty)}" fill="none" stroke="#6b7280" stroke-width="0.15"/>`);
    out.push(`<circle cx="${r2(p.ax)}" cy="${r2(p.ay)}" r="0.45" fill="#111827"/>`);
    out.push(`<circle cx="${r2(tx - 2.4)}" cy="${r2(p.ty)}" r="1.5" fill="#ffffff" stroke="#374151" stroke-width="0.18"/>`);
    out.push(txt(tx - 2.4, p.ty + 0.7, String(i + 1), 1.8, { anchor: 'middle', bold: true }));
    const maxW = box.x + box.w - tx;
    const size = Math.max(1.4, Math.min(2.1, (2.1 * maxW) / Math.max(1, textWidth(p.text, 2.1))));
    out.push(txt(tx, p.ty + 0.75, p.text, size));
  });
  if (hasDisplay && o.display) out.push(displayLegendSvg(spec, box.x + 2, box.y + box.h - 1.2, Math.min(box.w - 4, 150), o.display));
  return out.join('');
}

/** Hauteur d'une coupe en matériaux pour une largeur donnée (dessin sur 52 % de la largeur, légende à droite). */
export function materialFigureHeight(spec: DetailSpec, w: number, materials: number, win?: [number, number, number, number]): number {
  const [x0, y0, x1, y1] = win ?? detailWindow(spec);
  const h = (w * 0.52 * (y1 - y0)) / Math.max(1, x1 - x0);
  return Math.min(90, Math.max(30, h + 11, materials * 3.4 + 6)) + (spec.display?.length ? 5 : 0);
}

/**
 * Fenêtre d'une période (toiture, plancher : 1 m de large pour 10 cm d'épaisseur) recadrée autour de la solive, pour
 * que les couches se lisent : largeur ≈ 3 fois l'épaisseur (300 mm au moins), centrée sur la pièce étroite et haute
 * la plus proche du milieu.
 */
export function periodWindow(spec: DetailSpec): [number, number, number, number] {
  const w = detailWindow(spec);
  const W = w[2] - w[0];
  const H = w[3] - w[1];
  const want = Math.max(300, H * 3);
  if (W <= want * 1.15) return w;
  const mid = (w[0] + w[2]) / 2;
  const joists = spec.regions
    .filter((r) => r.material !== 'VOID')
    .map(regionBox)
    .filter((b) => b[2] - b[0] < 0.4 * W && b[3] - b[1] > 0.3 * H)
    .sort((a, b) => Math.abs((a[0] + a[2]) / 2 - mid) - Math.abs((b[0] + b[2]) / 2 - mid));
  const cx = joists.length ? (joists[0][0] + joists[0][2]) / 2 : mid;
  const x0 = Math.min(Math.max(cx - want / 2, w[0]), w[2] - want);
  return [x0, w[1], x0 + want, w[3]];
}

/** Hauteur de figure d'une coupe pour une largeur donnée (proportions de sa fenêtre, bornées). */
export function detailFigureHeight(spec: DetailSpec, w: number): number {
  const [x0, y0, x1, y1] = detailWindow(spec);
  const h = (w * (y1 - y0)) / Math.max(1, x1 - x0);
  return Math.min(95, Math.max(45, h + 8)) + (spec.display?.length ? 3.5 : 0);
}

export const USE_HEX: Record<string, string> = {
  bureau: '#3b82f6',
  reunion: '#6366f1',
  vestiaire: '#14b8a6',
  douche: '#06b6d4',
  sport: '#f59e0b',
  stockage: '#64748b',
  technique: '#94a3b8',
  autre: '#a855f7',
};

/** Plan de l'installation : box colorées par usage (les non chauffées grisées), murs extérieurs en bleu, légende. */
export function envelopePlanSvg(
  modules: Array<{ id: string; outline: P2[]; level: number }>,
  env: Envelope,
  sides: Map<string, { a: P2; b: P2 }>,
  zones: Record<string, ZoneSetting>,
  box: { x: number; y: number; w: number; h: number },
  legend: { uses: Record<string, string>; kinds: Record<FacadePartKind, string>; unheated: string },
): string {
  const pts = modules.flatMap((m) => m.outline);
  if (!pts.length) return '';
  const legendH = 11;
  const minX = Math.min(...pts.map((p) => p[0]));
  const maxX = Math.max(...pts.map((p) => p[0]));
  const minY = Math.min(...pts.map((p) => p[1]));
  const maxY = Math.max(...pts.map((p) => p[1]));
  const s = Math.min((box.w - 14) / Math.max(1, maxX - minX), (box.h - legendH - 12) / Math.max(1, maxY - minY));
  const ox = box.x + (box.w - (maxX - minX) * s) / 2;
  const oy = box.y + 6;
  const X = (x: number) => ox + (x - minX) * s;
  const Y = (y: number) => oy + (y - minY) * s;
  const out: string[] = [];
  const used = new Set<string>();
  const levels = [...new Set(modules.map((m) => m.level))].sort((a, b) => a - b);
  for (const m of [...modules].sort((a, b) => a.level - b.level)) {
    const z = zoneConditions(zones[m.id]);
    const heated = zones[m.id]?.heated !== false;
    if (heated) used.add(z.use);
    const upper = m.level !== levels[0];
    out.push(
      `<polygon points="${m.outline.map((p) => `${r2(X(p[0]))},${r2(Y(p[1]))}`).join(' ')}" fill="${heated ? USE_HEX[z.use] : '#cbd5e1'}" fill-opacity="${heated ? 0.28 : 0.5}" stroke="#475569" stroke-width="0.2"${upper ? ' stroke-dasharray="1 0.7"' : ''}/>`,
    );
    const c = m.outline.reduce<P2>((a, p) => [a[0] + p[0] / m.outline.length, a[1] + p[1] / m.outline.length], [0, 0]);
    out.push(txt(X(c[0]), Y(c[1]) + 0.8 + (upper ? 2.6 : 0), m.id, 2.2, { anchor: 'middle', color: '#374151' }));
  }
  // façades : une bande par partie (mur, vitrage, fenêtre, porte, ouvert), un peu dehors ; lettre de chaque façade
  void sides;
  const off = 1.1 / s;
  const kinds = new Set<FacadePartKind>();
  for (const st of facadeStrips(env.facades, off)) {
    kinds.add(st.kind);
    const col = FACADE_COLORS[st.kind].stroke;
    out.push(`<line x1="${r2(X(st.p0[0]))}" y1="${r2(Y(st.p0[1]))}" x2="${r2(X(st.p1[0]))}" y2="${r2(Y(st.p1[1]))}" stroke="${col}" stroke-width="0.8"${st.kind === 'ouvert' ? ' stroke-dasharray="1 0.6"' : ''}/>`);
  }
  for (const r of facadeRuns(env.facades)) out.push(txt(X(r.mid[0]) + r.normal[0] * 3.8, Y(r.mid[1]) + r.normal[1] * 3.8 + 1, r.letter, 2.8, { anchor: 'middle', bold: true, color: '#111827' }));
  // légende
  let lx = box.x;
  let ly = box.y + box.h - 6.5;
  const item = (swatch: string, label: string) => {
    if (lx > box.x && lx + 7 + textWidth(label, 2.2) > box.x + box.w) {
      lx = box.x;
      ly += 3.4;
    }
    out.push(swatch.replace('{x}', r2(lx)).replace('{y}', r2(ly - 2)));
    out.push(txt(lx + 4.5, ly, label, 2.2, { color: '#374151' }));
    lx += 7 + textWidth(label, 2.2);
  };
  for (const u of used) item(`<rect x="{x}" y="{y}" width="3.5" height="2.4" fill="${USE_HEX[u]}" fill-opacity="0.5" stroke="#475569" stroke-width="0.15"/>`, legend.uses[u] ?? u);
  if (modules.some((m) => zones[m.id]?.heated === false)) item(`<rect x="{x}" y="{y}" width="3.5" height="2.4" fill="#cbd5e1" stroke="#475569" stroke-width="0.15"/>`, legend.unheated);
  for (const k of ['mur', 'vitre', 'fenetre', 'porte', 'ouvert'] as FacadePartKind[]) if (kinds.has(k)) item(`<rect x="{x}" y="{y}" width="3.5" height="0.8" fill="${FACADE_COLORS[k].stroke}"/>`, legend.kinds[k]);
  return out.join('');
}

/** Barres horizontales des postes de H_T (les plus lourds d'abord). */
export function postesBarsSvg(postes: Array<Poste & { label: string }>, box: { x: number; y: number; w: number; h: number }, fmt: (v: number, d: number) => string): string {
  const rows = postes.filter((p) => p.H !== undefined && p.H > 0).slice(0, 10);
  if (!rows.length) return '';
  const max = Math.max(...rows.map((p) => p.H as number));
  const rowH = Math.min(5.2, box.h / rows.length);
  const labelW = box.w * 0.45;
  const out: string[] = [];
  rows.forEach((p, k) => {
    const y = box.y + k * rowH;
    const w = ((box.w - labelW - 22) * (p.H as number)) / max;
    const label = p.label.length > 58 ? `${p.label.slice(0, 56)}…` : p.label;
    out.push(txt(box.x + labelW - 1.5, y + rowH * 0.62, label, 2.3, { anchor: 'end' }));
    out.push(`<rect x="${r2(box.x + labelW)}" y="${r2(y + rowH * 0.18)}" width="${r2(Math.max(0.3, w))}" height="${r2(rowH * 0.62)}" fill="${p.kind === 'bridge' ? '#f97316' : '#3b82f6'}"/>`);
    out.push(txt(box.x + labelW + w + 1.5, y + rowH * 0.62, `${fmt(p.H as number, 1)} W/K${p.share !== undefined ? ` · ${fmt(p.share * 100, 0)} %` : ''}`, 2.2, { color: '#374151' }));
  });
  return out.join('');
}

/**
 * Diagramme de Glaser d'une paroi (x = épaisseur depuis l'intérieur) : couches, pression de saturation (rouge),
 * pression de vapeur (bleu), plans de condensation (points), légende.
 */
export function glaserSvg(
  v: { result: { points: Array<{ x: number; psat: number; p: number }>; planes: Array<{ index: number }>; pi: number }; layers: Array<{ d: number }> },
  box: { x: number; y: number; w: number; h: number },
  o: { title: string; legend: { psat: string; p: string; inside: string; outside: string }; fmt: (v: number, d: number) => string },
): string {
  const pts = v.result.points;
  if (pts.length < 2 || pts.some((p) => !Number.isFinite(p.p))) return '';
  const X0 = box.x + 14;
  const W = box.w * 0.62 - 14;
  const top = box.y + 6;
  const H = box.h - 14;
  const xMax = pts[pts.length - 1].x || 1;
  const pMax = Math.max(...pts.map((p) => Math.max(p.psat, p.p)), v.result.pi) * 1.05;
  const X = (x: number) => X0 + (x / xMax) * W;
  const Y = (p: number) => top + H - (p / pMax) * H;
  const out: string[] = [txt(box.x, box.y + 3, o.title, 2.6, { bold: true })];
  out.push(`<rect x="${r2(X0)}" y="${r2(top)}" width="${r2(W)}" height="${r2(H)}" fill="#ffffff" stroke="#9ca3af" stroke-width="0.15"/>`);
  let x = 0;
  for (const l of v.layers.slice(0, -1)) {
    x += l.d;
    out.push(`<line x1="${r2(X(x))}" y1="${r2(top)}" x2="${r2(X(x))}" y2="${r2(top + H)}" stroke="#d1d5db" stroke-width="0.15"/>`);
  }
  const poly = (f: (p: (typeof pts)[number]) => number, color: string) =>
    `<polyline points="${pts.map((p) => `${r2(X(p.x))},${r2(Y(f(p)))}`).join(' ')}" fill="none" stroke="${color}" stroke-width="0.45"/>`;
  out.push(poly((p) => p.psat, '#dc2626'), poly((p) => p.p, '#2563eb'));
  for (const pl of v.result.planes) out.push(`<circle cx="${r2(X(pts[pl.index].x))}" cy="${r2(Y(pts[pl.index].psat))}" r="0.9" fill="#2563eb" stroke="#ffffff" stroke-width="0.2"/>`);
  out.push(txt(X0 - 1, top + 2, `${o.fmt(pMax, 0)} Pa`, 1.9, { anchor: 'end', color: '#6b7280' }));
  out.push(txt(X0, top + H + 3.2, o.legend.inside, 1.9, { color: '#b91c1c' }));
  out.push(txt(X0 + W, top + H + 3.2, o.legend.outside, 1.9, { anchor: 'end', color: '#1d4ed8' }));
  const lx = X0 + W + 5;
  out.push(`<line x1="${r2(lx)}" y1="${r2(top + 4)}" x2="${r2(lx + 6)}" y2="${r2(top + 4)}" stroke="#dc2626" stroke-width="0.6"/>`, txt(lx + 8, top + 4.8, o.legend.psat, 2.2, { color: '#374151' }));
  out.push(`<line x1="${r2(lx)}" y1="${r2(top + 9)}" x2="${r2(lx + 6)}" y2="${r2(top + 9)}" stroke="#2563eb" stroke-width="0.6"/>`, txt(lx + 8, top + 9.8, o.legend.p, 2.2, { color: '#374151' }));
  return out.join('');
}
