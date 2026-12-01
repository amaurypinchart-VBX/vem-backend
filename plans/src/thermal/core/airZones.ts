// Où écrire « INTÉRIEUR » / « EXTÉRIEUR » sur une coupe calculée (rapport, éditeur de détail) : l'air de chaque côté
// est connu cellule par cellule (`DetailResult.cellMat` : −1 air intérieur, −2 air extérieur). Dans la fenêtre montrée,
// chaque zone d'air assez grande (composante connexe, hors éléments dessinés par-dessus comme un bardage) reçoit son
// étiquette dans le plus grand rectangle d'air libre — deux étages chauffés = deux « INTÉRIEUR ». Pur.
import type { DetailResult } from './detail';

export type AirKind = 'in' | 'out';

export interface AirSpot {
  kind: AirKind;
  /** rectangle libre (mm du dessin) [x0, y0, x1, y1] */
  rect: [number, number, number, number];
  /** surface de la zone d'air visible (mm²) */
  area: number;
}

/** Plus grand rectangle de cellules marquées (colonnes et lignes de tailles différentes). */
function largestRect(mask: Uint8Array, nx: number, ny: number, w: number[], h: number[]): { i0: number; i1: number; j0: number; j1: number; area: number } | null {
  const height = new Float64Array(nx); // hauteur cumulée (mm) en remontant depuis la ligne j
  let best: { i0: number; i1: number; j0: number; j1: number; area: number } | null = null;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (mask[j * nx + i]) height[i] += h[j];
      else height[i] = 0;
    }
    // plus grand rectangle sous l'histogramme (largeurs pondérées), pile croissante
    const stack: number[] = [];
    const startX: number[] = []; // abscisse cumulée du début de chaque élément de la pile
    let x = 0;
    const xAt: number[] = new Array(nx + 1);
    for (let i = 0; i <= nx; i++) {
      xAt[i] = x;
      if (i < nx) x += w[i];
    }
    for (let i = 0; i <= nx; i++) {
      const hi = i < nx ? height[i] : 0;
      let start = i;
      while (stack.length && height[stack[stack.length - 1]] >= hi) {
        const k = stack.pop()!;
        const s = startX.pop()!;
        const hk = height[k];
        if (hk > 0) {
          const area = hk * (xAt[i] - xAt[s]);
          if (!best || area > best.area) {
            // rangées : de la ligne j vers le haut sur hk mm
            let jj = j;
            let acc = h[j];
            while (acc < hk - 1e-9 && jj > 0) acc += h[--jj];
            best = { i0: s, i1: i - 1, j0: jj, j1: j, area };
          }
        }
        start = s;
      }
      stack.push(i);
      startX.push(start);
    }
  }
  return best;
}

/**
 * Emplacements des étiquettes d'air dans la fenêtre [x0, y0, x1, y1] (mm). `blocked` = rectangles dessinés par-dessus
 * l'air (bardage…) où l'on n'écrit pas. Zones gardées : ≥ 25 % de la plus grande du même côté, 3 au plus par côté.
 */
export function airSpots(res: Pick<DetailResult, 'grid' | 'cellMat'>, win: [number, number, number, number], blocked: Array<[number, number, number, number]> = []): AirSpot[] {
  const { xs, ys } = res.grid;
  const NX = xs.length - 1;
  if (!res.cellMat || NX < 1 || ys.length < 2) return [];
  const [wx0, wy0, wx1, wy1] = win;
  // colonnes / lignes visibles
  const cols: number[] = [];
  const rows: number[] = [];
  for (let i = 0; i < NX; i++) if (xs[i + 1] > wx0 && xs[i] < wx1) cols.push(i);
  for (let j = 0; j < ys.length - 1; j++) if (ys[j + 1] > wy0 && ys[j] < wy1) rows.push(j);
  const nx = cols.length;
  const ny = rows.length;
  if (!nx || !ny) return [];
  const w = cols.map((i) => Math.min(wx1, xs[i + 1]) - Math.max(wx0, xs[i]));
  // lignes de haut en bas (y décroissant) pour l'histogramme
  rows.reverse();
  const h = rows.map((j) => Math.min(wy1, ys[j + 1]) - Math.max(wy0, ys[j]));
  const kindOf = new Int8Array(nx * ny); // 1 = in, 2 = out, 0 = autre
  for (let b = 0; b < ny; b++)
    for (let a = 0; a < nx; a++) {
      const i = cols[a];
      const j = rows[b];
      const m = res.cellMat[j * NX + i];
      if (m !== -1 && m !== -2) continue;
      const cx = (xs[i] + xs[i + 1]) / 2;
      const cy = (ys[j] + ys[j + 1]) / 2;
      if (blocked.some((r) => cx >= r[0] && cx <= r[2] && cy >= r[1] && cy <= r[3])) continue;
      kindOf[b * nx + a] = m === -1 ? 1 : 2;
    }
  // composantes connexes (4 voisins) de chaque côté
  const comp = new Int32Array(nx * ny).fill(-1);
  const comps: Array<{ kind: AirKind; area: number; cells: number[] }> = [];
  for (let s = 0; s < nx * ny; s++) {
    if (!kindOf[s] || comp[s] >= 0) continue;
    const k = kindOf[s];
    const id = comps.length;
    const cells: number[] = [];
    let area = 0;
    const queue = [s];
    comp[s] = id;
    while (queue.length) {
      const c = queue.pop()!;
      cells.push(c);
      const a = c % nx;
      const b = (c - a) / nx;
      area += w[a] * h[b];
      for (const [da, db] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const na = a + da;
        const nb = b + db;
        if (na < 0 || nb < 0 || na >= nx || nb >= ny) continue;
        const n = nb * nx + na;
        if (kindOf[n] === k && comp[n] < 0) {
          comp[n] = id;
          queue.push(n);
        }
      }
    }
    comps.push({ kind: k === 1 ? 'in' : 'out', area, cells });
  }
  const out: AirSpot[] = [];
  for (const kind of ['out', 'in'] as const) {
    const mine = comps.filter((c) => c.kind === kind).sort((p, q) => q.area - p.area);
    if (!mine.length) continue;
    for (const c of mine.slice(0, 3)) {
      if (c.area < 0.25 * mine[0].area) break;
      const mask = new Uint8Array(nx * ny);
      for (const cell of c.cells) mask[cell] = 1;
      const r = largestRect(mask, nx, ny, w, h);
      if (!r) continue;
      const x0 = Math.max(wx0, xs[cols[r.i0]]);
      const x1 = Math.min(wx1, xs[cols[r.i1] + 1]);
      // r.j0 = ligne du haut (dans l'ordre décroissant), r.j1 = ligne du bas
      const y1 = Math.min(wy1, ys[rows[r.j0] + 1]);
      const y0 = Math.max(wy0, ys[rows[r.j1]]);
      out.push({ kind, rect: [x0, y0, x1, y1], area: c.area });
    }
  }
  return out;
}

/** Texte posé dans un rectangle : sens (horizontal ou tourné d'un quart de tour) et taille qui tient. */
export function fitLabel(rectW: number, rectH: number, textW1: number, maxSize: number, minSize: number): { size: number; rotate: boolean } | null {
  // textW1 = largeur du texte pour une taille 1
  const fitH = Math.min(maxSize, (rectW * 0.9) / Math.max(1e-9, textW1), rectH * 0.7);
  const fitV = Math.min(maxSize, (rectH * 0.9) / Math.max(1e-9, textW1), rectW * 0.7);
  const rotate = fitV > fitH * 1.15;
  const size = rotate ? fitV : fitH;
  return size >= minSize ? { size, rotate } : null;
}
