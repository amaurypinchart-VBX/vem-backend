"""Tiny 2D steady-state heat conduction solver (finite volumes, square cells),
ISO 10211-style: interior / exterior air through surface resistances, adiabatic cut-offs.
Used only for order-of-magnitude psi values of the Bern Permabox details."""
import numpy as np
import scipy.sparse as sp
import scipy.sparse.linalg as spla

AIR_IN, AIR_OUT, VOID = -1.0, -2.0, -3.0  # cell codes (lambda <= 0)


class Section:
    def __init__(self, x0, x1, y0, y1, h):
        self.h = h
        self.x0, self.y0 = x0, y0
        self.nx = int(round((x1 - x0) / h))
        self.ny = int(round((y1 - y0) / h))
        self.lam = np.full((self.ny, self.nx), VOID)
        self.rs_in = np.full((self.ny, self.nx), 0.13)  # surface resistance of an inside-air cell
        self.rs_out = 0.04

    def rect(self, x0, x1, y0, y1, lam, rs=None):
        h = self.h
        i0 = int(round((x0 - self.x0) / h)); i1 = int(round((x1 - self.x0) / h))
        j0 = int(round((y0 - self.y0) / h)); j1 = int(round((y1 - self.y0) / h))
        i0, j0 = max(i0, 0), max(j0, 0)
        i1, j1 = min(i1, self.nx), min(j1, self.ny)
        if i1 > i0 and j1 > j0:
            self.lam[j0:j1, i0:i1] = lam
            if rs is not None:
                self.rs_in[j0:j1, i0:i1] = rs

    def solve(self, t_in=1.0, t_out=0.0):
        lam = self.lam
        ny, nx = lam.shape
        solid = lam > 0
        idx = -np.ones(lam.shape, int)
        idx[solid] = np.arange(solid.sum())
        n = solid.sum()
        hm = self.h / 1000.0
        rows, cols, vals = [], [], []
        diag = np.zeros(n)
        rhs = np.zeros(n)
        q_in_terms = []  # (cell index, conductance) to inside air
        for dj, di in ((0, 1), (1, 0)):
            a = lam[: ny - dj, : nx - di]
            b = lam[dj:, di:]
            ia = idx[: ny - dj, : nx - di]
            ib = idx[dj:, di:]
            # solid-solid
            m = (a > 0) & (b > 0)
            g = 1.0 / (1.0 / (2 * a[m]) + 1.0 / (2 * b[m]))
            p, q = ia[m], ib[m]
            rows += [p, q]; cols += [q, p]; vals += [-g, -g]
            np.add.at(diag, p, g); np.add.at(diag, q, g)
            # solid-air both orientations
            for s_lam, s_idx, o_lam, rs_arr in (
                (a, ia, b, self.rs_in[dj:, di:]),
                (b, ib, a, self.rs_in[: ny - dj, : nx - di]),
            ):
                for code, temp in ((AIR_IN, t_in), (AIR_OUT, t_out)):
                    mm = (s_lam > 0) & (o_lam == code)
                    if not mm.any():
                        continue
                    rs = rs_arr[mm] if code == AIR_IN else self.rs_out
                    g = 1.0 / (1.0 / (2 * s_lam[mm]) + rs / hm)
                    c = s_idx[mm]
                    np.add.at(diag, c, g)
                    np.add.at(rhs, c, g * temp)
                    if code == AIR_IN:
                        q_in_terms.append((c, g))
        A = sp.csr_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(n, n))
        A = A + sp.diags(diag)
        T = spla.spsolve(A.tocsc(), rhs)
        phi = sum((g * (t_in - T[c])).sum() for c, g in q_in_terms)
        field = np.full(lam.shape, np.nan)
        field[solid] = T
        self.T = field
        return phi  # W/m per K of difference (with t_in - t_out = 1)

    def min_inside_surface_temp(self):
        """lowest temperature factor of solid cells touching inside air (fRsi approx)."""
        lam = self.lam; T = self.T
        best = 1.0
        for dj, di in ((0, 1), (1, 0), (0, -1), (-1, 0)):
            sh = np.roll(np.roll(lam, dj, 0), di, 1)
            m = (lam > 0) & (sh == AIR_IN)
            if m.any():
                best = min(best, np.nanmin(T[m]))
        return best
