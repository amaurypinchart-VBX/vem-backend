import numpy as np, matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.colors import ListedColormap
from bern_psi import roof_edge, column_pair, PIR

def show(ax, s, title, xlim, ylim, flip=False):
    T = s.T * 28 - 8   # 20 °C dedans / -8 °C dehors (exemple)
    ext = [s.x0, s.x0 + s.nx * s.h, s.y0, s.y0 + s.ny * s.h]
    im = ax.imshow(T, origin='lower', extent=ext, cmap='turbo', vmin=-8, vmax=20)
    steel = np.where(s.lam > 10, 1.0, np.nan)
    ax.imshow(steel, origin='lower', extent=ext, cmap=ListedColormap(['#222222']), alpha=0.55)
    X = np.linspace(ext[0], ext[1], s.nx); Y = np.linspace(ext[2], ext[3], s.ny)
    cs = ax.contour(X, Y, np.nan_to_num(T, nan=np.nan), levels=[0, 5, 10, 12, 15], colors='white', linewidths=0.7)
    ax.clabel(cs, fmt='%g °C', fontsize=6)
    ax.set_xlim(*xlim); ax.set_ylim(*ylim); ax.set_aspect('equal')
    ax.set_title(title, fontsize=8); ax.tick_params(labelsize=6)
    return im

fig, axs = plt.subplots(2, 2, figsize=(10, 9))
p, L, _, _, s = roof_edge(); im = show(axs[0, 0], s, f'Rive haute telle que dessinée  ψ ≈ {p:.2f} W/mK', (-60, 400), (2900, 3300))
p, L, _, _, s = roof_edge(PIR); show(axs[0, 1], s, f'Rive haute, canal sous le panneau isolé  ψ ≈ {p:.2f} W/mK', (-60, 400), (2900, 3300))
p, L, s = column_pair(2); show(axs[1, 0], s, f'Jonction de 2 box en façade (coupe horizontale)  ψ ≈ {p:.2f} W/mK', (-100, 300), (-300, 300))
p, L, s = column_pair(2, insulate_out=40); show(axs[1, 1], s, f'+ 40 mm PIR extérieur sur les poteaux  ψ ≈ {p:.2f} W/mK', (-140, 300), (-300, 300))
fig.colorbar(im, ax=axs, shrink=0.6, label='°C (20 °C dedans / -8 °C dehors, exemple) — 12 °C = point de rosée à 20 °C / 60 % HR')
fig.suptitle('Berne — Permabox V1B : champs de température (pré-calcul 2D, hypothèses à confirmer)', fontsize=10)
fig.savefig('berne_ponts_thermiques.png', dpi=130)
print('ok')
