// Conduction 2D stationnaire en volumes finis sur grille rectiligne non uniforme (type HEAT2) — EN ISO 10211.
// Pur, sans DOM : utilisé dans le navigateur (Worker) et dans les tests.
//
// - Grille : une ligne à chaque coordonnée de sommet (arrondie à 0,1 mm), donc les couches minces (peaux 0,5 mm,
//   tôles, membranes) ont leurs propres cellules ; entre deux lignes, cellules graduées (progression ≤ `ratio`,
//   taille ≤ `near` contre une ligne, ≤ `max` loin), puis lissage : deux cellules voisines ne diffèrent jamais de plus
//   de `ratio`.
// - Une cellule prend le matériau de la dernière région qui contient son centre (ordre de dessin).
// - Bords du domaine : adiabatiques (coupures ≥ 1 m ou plans de symétrie, à dessiner ainsi).
// - Faces matériau / air : résistance superficielle vers la température de l'air (intérieur ou extérieur).
// - Système symétrique défini positif : gradient conjugué préconditionné par Cholesky incomplet IC(0) (stencil 5 points).
// - Bilan d'énergie vérifié : |Φin − Φout| / Φin.

export interface GridOptions {
  /** taille maximale d'une cellule contre une ligne de matériau (mm) */
  near: number;
  /** taille maximale loin des matériaux (mm) */
  max: number;
  /** progression maximale entre deux cellules voisines */
  ratio: number;
}

export const DEFAULT_GRID: GridOptions = { near: 2, max: 20, ratio: 1.3 };

const round01 = (v: number) => Math.round(v * 10) / 10;

/** Lignes de grille d'un axe (mm) : passent par toutes les ruptures, cellules graduées entre elles. */
export function axisLines(breaks: number[], opt: GridOptions): number[] {
  const p = [...new Set(breaks.map(round01))].sort((a, b) => a - b);
  if (p.length < 2) return p;
  const L = p.slice(1).map((v, i) => v - p[i]);
  // taille souhaitée contre chaque rupture : jamais plus grande que les intervalles voisins
  const s = p.map((_, k) => Math.min(opt.near, k > 0 ? L[k - 1] : Infinity, k < L.length ? L[k] : Infinity));
  const g = opt.ratio - 1;
  // champ de taille global : croît de (ratio − 1) par mm depuis chaque rupture, plafonné à `max`
  const h = (x: number) => {
    let v = opt.max;
    for (let k = 0; k < p.length; k++) {
      const c = s[k] + g * Math.abs(x - p[k]);
      if (c < v) v = c;
    }
    return v;
  };
  const out: number[] = [p[0]];
  for (let k = 0; k < L.length; k++) {
    const a = p[k];
    const len = L[k];
    // échantillons assez fins pour suivre les petites cellules aux extrémités
    const M = Math.min(20000, Math.max(48, Math.ceil(len / (0.25 * Math.min(s[k], s[k + 1])))));
    // nombre de cellules = ∫ dx / h(x) ; positions par inversion de l'intégrale cumulée
    const cum = new Float64Array(M + 1);
    for (let m = 0; m < M; m++) cum[m + 1] = cum[m] + len / M / h(a + ((m + 0.5) / M) * len);
    const n = Math.max(1, Math.ceil(cum[M] - 0.25));
    let m = 0;
    for (let c = 1; c < n; c++) {
      const target = (c / n) * cum[M];
      while (m < M && cum[m + 1] < target) m++;
      const f = (target - cum[m]) / Math.max(1e-12, cum[m + 1] - cum[m]);
      out.push(a + ((m + f) / M) * len);
    }
    out.push(p[k + 1]);
  }
  return out;
}

/** Problème discrétisé : cellules actives (matériau ou cavité), conductances et conditions aux limites. */
export interface FvProblem {
  /** lignes de grille (mm) */
  xs: number[];
  ys: number[];
  /** λ de chaque cellule (W/mK) ; 0 = cellule inactive (air intérieur / extérieur) */
  lambda: Float64Array;
  /** air autour : 0 = rien (matériau), 1 = intérieur, 2 = extérieur (cellules inactives) */
  air: Uint8Array;
  /** résistance superficielle d'une face vers l'air intérieur selon sa normale (de la cellule vers l'air) */
  rsiOf: (nx: number, ny: number) => number;
  rse: number;
}

export interface FvSolution {
  /** température adimensionnelle (intérieur 1, extérieur 0) par cellule ; NaN pour l'air */
  T: Float64Array;
  /** flux total entrant depuis l'intérieur et sortant vers l'extérieur (W/m pour ΔT = 1 K) */
  phiIn: number;
  phiOut: number;
  /** |Φin − Φout| / Φin */
  balance: number;
  iterations: number;
  residual: number;
  /** face intérieure la plus froide : température de surface adimensionnelle et position (mm) */
  coldest: { f: number; x: number; y: number } | null;
}

/** Faces matériau / air (cellule k, normale vers l'air, longueur de la face en m, demi-épaisseur en m). */
interface AirFace {
  k: number;
  side: 1 | 2;
  rs: number;
  len: number;
  half: number;
  x: number;
  y: number;
}

export function solveFv(pb: FvProblem, opts: { tol?: number; maxIter?: number } = {}): FvSolution {
  const { xs, ys, lambda, air } = pb;
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  const n = nx * ny;
  const dx = new Float64Array(nx);
  const dy = new Float64Array(ny);
  for (let i = 0; i < nx; i++) dx[i] = (xs[i + 1] - xs[i]) / 1000;
  for (let j = 0; j < ny; j++) dy[j] = (ys[j + 1] - ys[j]) / 1000;
  const diag = new Float64Array(n);
  const gW = new Float64Array(n); // conductance entre k−1 et k
  const gS = new Float64Array(n); // conductance entre k−nx et k
  const b = new Float64Array(n);
  const faces: AirFace[] = [];
  const active = (k: number) => lambda[k] > 0;
  const addAirFace = (k: number, a: number, len: number, half: number, nxv: number, nyv: number, x: number, y: number) => {
    const rs = a === 1 ? pb.rsiOf(nxv, nyv) : pb.rse;
    const G = len / (half / lambda[k] + rs);
    diag[k] += G;
    if (a === 1) b[k] += G;
    faces.push({ k, side: a as 1 | 2, rs, len, half, x, y });
  };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (!active(k)) {
        diag[k] = 1;
        continue;
      }
      const cx = (xs[i] + xs[i + 1]) / 2;
      const cy = (ys[j] + ys[j + 1]) / 2;
      // ouest
      if (i > 0) {
        const kw = k - 1;
        if (active(kw)) {
          const G = dy[j] / (dx[i] / (2 * lambda[k]) + dx[i - 1] / (2 * lambda[kw]));
          gW[k] = G;
          diag[k] += G;
          diag[kw] += G;
        } else if (air[kw]) addAirFace(k, air[kw], dy[j], dx[i] / 2, -1, 0, xs[i], cy);
      }
      if (i < nx - 1 && !active(k + 1) && air[k + 1]) addAirFace(k, air[k + 1], dy[j], dx[i] / 2, 1, 0, xs[i + 1], cy);
      // sud
      if (j > 0) {
        const ks = k - nx;
        if (active(ks)) {
          const G = dx[i] / (dy[j] / (2 * lambda[k]) + dy[j - 1] / (2 * lambda[ks]));
          gS[k] = G;
          diag[k] += G;
          diag[ks] += G;
        } else if (air[ks]) addAirFace(k, air[ks], dx[i], dy[j] / 2, 0, -1, cx, ys[j]);
      }
      if (j < ny - 1 && !active(k + nx) && air[k + nx]) addAirFace(k, air[k + nx], dx[i], dy[j] / 2, 0, 1, cx, ys[j + 1]);
    }
  }
  // cellules actives sans aucun lien vers l'air (îlot isolé) : système singulier si elles ne touchent rien ⇒ ancrées
  // par la diagonale (diag > 0 grâce aux voisins) ; un îlot sans contact avec l'air garde une solution définie par ses voisins.

  // IC(0) / DILU sur le stencil 5 points
  const d = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    let v = diag[k];
    if (gW[k]) v -= (gW[k] * gW[k]) / d[k - 1];
    if (gS[k]) v -= (gS[k] * gS[k]) / d[k - nx];
    d[k] = v > 1e-300 ? v : diag[k];
  }
  const precond = (r: Float64Array, z: Float64Array) => {
    for (let k = 0; k < n; k++) {
      let v = r[k];
      if (gW[k]) v += gW[k] * z[k - 1];
      if (gS[k]) v += gS[k] * z[k - nx];
      z[k] = v / d[k];
    }
    for (let k = n - 1; k >= 0; k--) {
      let v = z[k] * d[k];
      if (k + 1 < n && gW[k + 1]) v += gW[k + 1] * z[k + 1];
      if (k + nx < n && gS[k + nx]) v += gS[k + nx] * z[k + nx];
      z[k] = v / d[k];
    }
  };
  const matvec = (x: Float64Array, y: Float64Array) => {
    for (let k = 0; k < n; k++) {
      let v = diag[k] * x[k];
      if (gW[k]) v -= gW[k] * x[k - 1];
      if (k + 1 < n && gW[k + 1]) v -= gW[k + 1] * x[k + 1];
      if (gS[k]) v -= gS[k] * x[k - nx];
      if (k + nx < n && gS[k + nx]) v -= gS[k + nx] * x[k + nx];
      y[k] = v;
    }
  };
  const T = new Float64Array(n);
  const r = new Float64Array(b);
  const z = new Float64Array(n);
  const p = new Float64Array(n);
  const q = new Float64Array(n);
  precond(r, z);
  p.set(z);
  let rz = 0;
  for (let k = 0; k < n; k++) rz += r[k] * z[k];
  let bn = 0;
  for (let k = 0; k < n; k++) bn += b[k] * b[k];
  bn = Math.sqrt(bn) || 1;
  const tol = opts.tol ?? 1e-12;
  const maxIter = opts.maxIter ?? 50000;
  let it = 0;
  let res = 1;
  for (; it < maxIter; it++) {
    matvec(p, q);
    let pq = 0;
    for (let k = 0; k < n; k++) pq += p[k] * q[k];
    if (!(pq > 0)) break;
    const alpha = rz / pq;
    let rn = 0;
    for (let k = 0; k < n; k++) {
      T[k] += alpha * p[k];
      r[k] -= alpha * q[k];
      rn += r[k] * r[k];
    }
    res = Math.sqrt(rn) / bn;
    if (res < tol) {
      it++;
      break;
    }
    precond(r, z);
    let rz2 = 0;
    for (let k = 0; k < n; k++) rz2 += r[k] * z[k];
    const beta = rz2 / rz;
    rz = rz2;
    for (let k = 0; k < n; k++) p[k] = z[k] + beta * p[k];
  }
  let phiIn = 0;
  let phiOut = 0;
  let coldest: FvSolution['coldest'] = null;
  for (const f of faces) {
    const Tk = T[f.k];
    const G = f.len / (f.half / lambda[f.k] + f.rs);
    if (f.side === 1) {
      phiIn += G * (1 - Tk);
      // température de surface : entre l'air (1) et le centre de la cellule
      const ts = 1 - (1 - Tk) * (f.rs / (f.rs + f.half / lambda[f.k]));
      if (!coldest || ts < coldest.f) coldest = { f: ts, x: f.x, y: f.y };
    } else phiOut += G * Tk;
  }
  for (let k = 0; k < n; k++) if (!active(k)) T[k] = NaN;
  const balance = phiIn > 0 ? Math.abs(phiIn - phiOut) / phiIn : 0;
  return { T, phiIn, phiOut, balance, iterations: it, residual: res, coldest };
}
