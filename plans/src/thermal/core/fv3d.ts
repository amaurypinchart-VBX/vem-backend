// Conduction 3D stationnaire en volumes finis sur grille rectiligne non uniforme — EN ISO 10211 (ponts ponctuels χ).
// Même méthode que fv2d.ts, une dimension de plus : stencil 7 points, faces matériau / air avec la résistance
// superficielle de leur orientation, bords du domaine adiabatiques, gradient conjugué préconditionné IC(0), bilan
// d'énergie. Pur (Worker et tests).

export interface Fv3Problem {
  xs: number[];
  ys: number[];
  zs: number[];
  /** λ de chaque cellule (W/mK) ; 0 = air (intérieur / extérieur) */
  lambda: Float64Array;
  /** 0 = matériau, 1 = air intérieur, 2 = air extérieur */
  air: Uint8Array;
  /** résistance superficielle intérieure d'une face selon sa normale (de la cellule vers l'air) */
  rsiOf: (nx: number, ny: number, nz: number) => number;
  rse: number;
}

export interface Fv3Solution {
  /** température adimensionnelle (intérieur 1, extérieur 0) ; NaN dans l'air */
  T: Float64Array;
  /** W/K pour ΔT = 1 K */
  phiIn: number;
  phiOut: number;
  balance: number;
  iterations: number;
  residual: number;
  /** face intérieure la plus froide (température de surface adimensionnelle, position mm) */
  coldest: { f: number; x: number; y: number; z: number } | null;
}

export function solveFv3(pb: Fv3Problem, opts: { tol?: number; maxIter?: number } = {}): Fv3Solution {
  const { xs, ys, zs, lambda, air } = pb;
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  const nz = zs.length - 1;
  const nxy = nx * ny;
  const n = nxy * nz;
  const dx = new Float64Array(nx);
  const dy = new Float64Array(ny);
  const dz = new Float64Array(nz);
  for (let i = 0; i < nx; i++) dx[i] = (xs[i + 1] - xs[i]) / 1000;
  for (let j = 0; j < ny; j++) dy[j] = (ys[j + 1] - ys[j]) / 1000;
  for (let k = 0; k < nz; k++) dz[k] = (zs[k + 1] - zs[k]) / 1000;
  const diag = new Float64Array(n);
  const gX = new Float64Array(n); // conductance entre c−1 et c
  const gY = new Float64Array(n); // entre c−nx et c
  const gZ = new Float64Array(n); // entre c−nxy et c
  const b = new Float64Array(n);
  // faces vers l'air : cellule, côté, conductance, résistance superficielle, position
  const fc: number[] = [];
  const fs: number[] = [];
  const fg: number[] = [];
  const fr: number[] = [];
  const fpos: number[] = [];
  const active = (c: number) => lambda[c] > 0;
  const addAir = (c: number, a: number, area: number, half: number, nxv: number, nyv: number, nzv: number, x: number, y: number, z: number) => {
    const rs = a === 1 ? pb.rsiOf(nxv, nyv, nzv) : pb.rse;
    const G = area / (half / lambda[c] + rs);
    diag[c] += G;
    if (a === 1) b[c] += G;
    fc.push(c);
    fs.push(a);
    fg.push(G);
    fr.push(rs / (rs + half / lambda[c]));
    fpos.push(x, y, z);
  };
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const c = k * nxy + j * nx + i;
        if (!active(c)) {
          diag[c] = 1;
          continue;
        }
        const cx = (xs[i] + xs[i + 1]) / 2;
        const cy = (ys[j] + ys[j + 1]) / 2;
        const cz = (zs[k] + zs[k + 1]) / 2;
        const ax = dy[j] * dz[k];
        const ay = dx[i] * dz[k];
        const az = dx[i] * dy[j];
        if (i > 0) {
          const w = c - 1;
          if (active(w)) {
            const G = ax / (dx[i] / (2 * lambda[c]) + dx[i - 1] / (2 * lambda[w]));
            gX[c] = G;
            diag[c] += G;
            diag[w] += G;
          } else if (air[w]) addAir(c, air[w], ax, dx[i] / 2, -1, 0, 0, xs[i], cy, cz);
        }
        if (i < nx - 1 && !active(c + 1) && air[c + 1]) addAir(c, air[c + 1], ax, dx[i] / 2, 1, 0, 0, xs[i + 1], cy, cz);
        if (j > 0) {
          const s = c - nx;
          if (active(s)) {
            const G = ay / (dy[j] / (2 * lambda[c]) + dy[j - 1] / (2 * lambda[s]));
            gY[c] = G;
            diag[c] += G;
            diag[s] += G;
          } else if (air[s]) addAir(c, air[s], ay, dy[j] / 2, 0, -1, 0, cx, ys[j], cz);
        }
        if (j < ny - 1 && !active(c + nx) && air[c + nx]) addAir(c, air[c + nx], ay, dy[j] / 2, 0, 1, 0, cx, ys[j + 1], cz);
        if (k > 0) {
          const d = c - nxy;
          if (active(d)) {
            const G = az / (dz[k] / (2 * lambda[c]) + dz[k - 1] / (2 * lambda[d]));
            gZ[c] = G;
            diag[c] += G;
            diag[d] += G;
          } else if (air[d]) addAir(c, air[d], az, dz[k] / 2, 0, 0, -1, cx, cy, zs[k]);
        }
        if (k < nz - 1 && !active(c + nxy) && air[c + nxy]) addAir(c, air[c + nxy], az, dz[k] / 2, 0, 0, 1, cx, cy, zs[k + 1]);
      }
  // IC(0) sur le stencil 7 points
  const d = new Float64Array(n);
  for (let c = 0; c < n; c++) {
    let v = diag[c];
    if (gX[c]) v -= (gX[c] * gX[c]) / d[c - 1];
    if (gY[c]) v -= (gY[c] * gY[c]) / d[c - nx];
    if (gZ[c]) v -= (gZ[c] * gZ[c]) / d[c - nxy];
    d[c] = v > 1e-300 ? v : diag[c];
  }
  const precond = (r: Float64Array, z: Float64Array) => {
    for (let c = 0; c < n; c++) {
      let v = r[c];
      if (gX[c]) v += gX[c] * z[c - 1];
      if (gY[c]) v += gY[c] * z[c - nx];
      if (gZ[c]) v += gZ[c] * z[c - nxy];
      z[c] = v / d[c];
    }
    for (let c = n - 1; c >= 0; c--) {
      let v = z[c] * d[c];
      if (c + 1 < n && gX[c + 1]) v += gX[c + 1] * z[c + 1];
      if (c + nx < n && gY[c + nx]) v += gY[c + nx] * z[c + nx];
      if (c + nxy < n && gZ[c + nxy]) v += gZ[c + nxy] * z[c + nxy];
      z[c] = v / d[c];
    }
  };
  const matvec = (x: Float64Array, y: Float64Array) => {
    for (let c = 0; c < n; c++) {
      let v = diag[c] * x[c];
      if (gX[c]) v -= gX[c] * x[c - 1];
      if (c + 1 < n && gX[c + 1]) v -= gX[c + 1] * x[c + 1];
      if (gY[c]) v -= gY[c] * x[c - nx];
      if (c + nx < n && gY[c + nx]) v -= gY[c + nx] * x[c + nx];
      if (gZ[c]) v -= gZ[c] * x[c - nxy];
      if (c + nxy < n && gZ[c + nxy]) v -= gZ[c + nxy] * x[c + nxy];
      y[c] = v;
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
  for (let c = 0; c < n; c++) rz += r[c] * z[c];
  let bn = 0;
  for (let c = 0; c < n; c++) bn += b[c] * b[c];
  bn = Math.sqrt(bn) || 1;
  const tol = opts.tol ?? 1e-10;
  const maxIter = opts.maxIter ?? 20000;
  let it = 0;
  let res = 1;
  for (; it < maxIter; it++) {
    matvec(p, q);
    let pq = 0;
    for (let c = 0; c < n; c++) pq += p[c] * q[c];
    if (!(pq > 0)) break;
    const alpha = rz / pq;
    let rn = 0;
    for (let c = 0; c < n; c++) {
      T[c] += alpha * p[c];
      r[c] -= alpha * q[c];
      rn += r[c] * r[c];
    }
    res = Math.sqrt(rn) / bn;
    if (res < tol) {
      it++;
      break;
    }
    precond(r, z);
    let rz2 = 0;
    for (let c = 0; c < n; c++) rz2 += r[c] * z[c];
    const beta = rz2 / rz;
    rz = rz2;
    for (let c = 0; c < n; c++) p[c] = z[c] + beta * p[c];
  }
  let phiIn = 0;
  let phiOut = 0;
  let coldest: Fv3Solution['coldest'] = null;
  for (let f = 0; f < fc.length; f++) {
    const Tc = T[fc[f]];
    if (fs[f] === 1) {
      phiIn += fg[f] * (1 - Tc);
      const ts = 1 - (1 - Tc) * fr[f];
      if (!coldest || ts < coldest.f) coldest = { f: ts, x: fpos[3 * f], y: fpos[3 * f + 1], z: fpos[3 * f + 2] };
    } else phiOut += fg[f] * Tc;
  }
  for (let c = 0; c < n; c++) if (!active(c)) T[c] = NaN;
  return { T, phiIn, phiOut, balance: phiIn > 0 ? Math.abs(phiIn - phiOut) / phiIn : 0, iterations: it, residual: res, coldest };
}
