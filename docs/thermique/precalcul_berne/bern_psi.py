"""Order-of-magnitude thermal bridges of the Bern Permabox V1B installation.
All layer data are ASSUMPTIONS (see printout); geometry of steel measured on the DAE."""
import numpy as np
from fv2d import Section, AIR_IN, AIR_OUT

H = 2.0  # mm grid
STEEL = 50.0
QC = 0.018      # Kingspan QuadCore core (declared lambda, to confirm)
PIR = 0.022     # roof sandwich cores (assumed)
MW = 0.035      # floor insulation between joists (assumed mineral wool)
PLY = 0.13      # plywood (EN ISO 10456)
FIN = 0.17      # floor finish
SKIN = STEEL * 0.5 / H  # 0.5 mm steel skin smeared on one 2 mm cell
CAV = 0.25      # small unventilated cavity, equivalent lambda (approx.)
EPDM = 0.20


def steel_rect(s, x0, x1, y0, y1):
    """steel plate; thickness rounded to the grid with lambda scaled (keeps conductance)."""
    t_x, t_y = x1 - x0, y1 - y0
    if t_x < t_y:  # vertical plate, thickness along x
        n = max(1, round(t_x / H)); lam = STEEL * t_x / (n * H)
        s.rect(x0, x0 + n * H, y0, y1, lam)
    else:
        n = max(1, round(t_y / H)); lam = STEEL * t_y / (n * H)
        s.rect(x0, x1, y0, y0 + n * H, lam)


def quadcore(s, x0, y0, y1, vertical=True, x_len=100):
    """100 mm QuadCore panel with 0.5 mm steel skins. vertical=True: panel spans x0..x0+100."""
    s.rect(x0, x0 + x_len, y0, y1, QC)
    s.rect(x0, x0 + H, y0, y1, SKIN)
    s.rect(x0 + x_len - H, x0 + x_len, y0, y1, SKIN)


def floor_edge(rim_fill):
    # x: 0 = outer face of the rim web, inward +; y: vertical, 0 = underside of the rim
    s = Section(-100, 1100, -100, 1300, H)
    s.rect(-100, 1100, -100, 1300, AIR_OUT)
    s.rect(104, 1100, 166, 1300, AIR_IN)
    s.rect(120, 1100, 166, 176, AIR_IN, rs=0.17)  # floor surface (downward flow)
    # floor build-up between joists
    s.rect(80, 1100, 15, 115, MW)
    s.rect(80, 1100, 115, 151, PLY)
    s.rect(80, 1100, 151, 166, FIN)
    # rim C 163 x 80 x 4, web outside
    s.rect(4, 80, 4, 159, rim_fill)
    steel_rect(s, 0, 4, 0, 163)
    steel_rect(s, 0, 80, 0, 4)
    steel_rect(s, 0, 80, 159, 163)
    s.rect(0, 104, 163, 166, 0.04)  # joint under the panel (foam)
    quadcore(s, 4, 166, 1300)
    s.rect(0, 4, 166, 1300, AIR_OUT)
    L = s.solve()
    Uw = 1 / (0.13 + 0.1 / QC + 0.04)
    Uf = 1 / (0.17 + 0.1 / MW + 0.036 / PLY + 0.015 / FIN + 0.04)
    psi = L - Uw * 1.300 - Uf * 1.100  # external dimensions
    return psi, L, Uw, Uf, s


def roof_edge(fill_channel=None):
    # y absolute box height; wall below up to 3083; roof rim 3084..3246
    y0, y1 = 2100, 3400
    s = Section(-100, 1100, y0, y1, H)
    s.rect(-100, 1100, y0, y1, AIR_OUT)
    s.rect(104, 1100, y0, 3138, AIR_IN)
    s.rect(120, 1100, 3128, 3138, AIR_IN, rs=0.10)  # roof underside (upward flow)
    s.rect(4, 104, 3083, 3138, AIR_IN)  # plenum reaches the rim channel
    quadcore(s, 4, y0, 3083)
    s.rect(0, 4, y0, 3083, AIR_OUT)
    # rim C, web outside, open inward
    steel_rect(s, 0, 4, 3084, 3246)
    steel_rect(s, 0, 80, 3084, 3088)
    steel_rect(s, 0, 80, 3242, 3246)
    # 60 mm roof panel between transverses, slid into the rim channel
    s.rect(4, 1100, 3138, 3198, PIR)
    s.rect(4, 1100, 3138, 3138 + H, SKIN); s.rect(4, 1100, 3198 - H, 3198, SKIN)
    s.rect(4, 80, 3198, 3242, CAV)          # cavity in the channel above the panel
    if fill_channel:
        s.rect(4, 80, 3088, 3138, fill_channel)   # rim channel under the roof panel insulated
    s.rect(80, 1100, 3198, 3201, 0.03)      # 3 mm gap
    s.rect(80, 1100, 3201, 3246, PIR)       # 45 mm top panel
    s.rect(80, 1100, 3201, 3201 + H, SKIN); s.rect(80, 1100, 3246 - H, 3246, SKIN)
    s.rect(70, 1100, 3246, 3251, EPDM)
    L = s.solve()
    Uw = 1 / (0.13 + 0.1 / QC + 0.04)
    Ur = 1 / (0.10 + 0.06 / PIR + 0.003 / 0.03 + 0.045 / PIR + 0.005 / EPDM + 0.04)
    psi = L - Uw * (3251 - y0) / 1000 - Ur * 1.100
    return psi, L, Uw, Ur, s


def column_pair(n_cols=2, insulate_out=0, insulate_in=0):
    """horizontal section at mid height: façade junction of two boxes (2 SHS 100x100x5)
    x: 0 = outer face of the columns (outside x<0); y along the façade."""
    s = Section(-100 - insulate_out, 1100, -1200, 1200, H)
    s.rect(-100 - insulate_out, 1100, -1200, 1200, AIR_OUT)
    s.rect(104, 1100, -1200, 1200, AIR_IN)
    if n_cols == 2:
        cols = [(-103, -3), (0, 100)]
        gap = (-108, 105)
    else:
        cols = [(-50, 50)]
        gap = (-55, 55)
    s.rect(0, 104, gap[0], gap[1], 0.04)
    for c0, c1 in cols:
        s.rect(0, 100, c0, c1, CAV * 1.6)   # air inside the tube
        steel_rect(s, 0, 5, c0, c1); steel_rect(s, 95, 100, c0, c1)
        steel_rect(s, 0, 100, c0, c0 + 5); steel_rect(s, 0, 100, c1 - 5, c1)
    s.rect(100, 104, gap[0], gap[1], 0.04)   # 4 mm set-back of the panels, foam
    # panels on both sides (outer face x=4)
    for a, b in ((-1200, gap[0]), (gap[1], 1200)):
        s.rect(4, 104, a, b, QC)
        s.rect(4, 4 + H, a, b, SKIN); s.rect(104 - H, 104, a, b, SKIN)
        s.rect(0, 4, a, b, AIR_OUT)
    if insulate_out:
        s.rect(-insulate_out, 0, gap[0] - 100, gap[1] + 100, 0.022)
    if insulate_in:
        s.rect(104, 104 + insulate_in, gap[0] - 100, gap[1] + 100, 0.022)
    L = s.solve()
    Uw = 1 / (0.13 + 0.1 / QC + 0.04)
    psi = L - Uw * 2.400
    return psi, L, s


def roof_periodic(spacing=1000):
    """one period of the roof across a C 60x90x3 transverse (x: along the box, z vertical)."""
    s = Section(0, spacing, 3050, 3300, H)
    s.rect(0, spacing, 3050, 3300, AIR_OUT)
    s.rect(0, spacing, 3050, 3111, AIR_IN, rs=0.10)
    c0 = spacing / 2 - 30
    # C 60x90x3: flanges 60 wide, web 90 high (web on one side)
    s.rect(0, spacing, 3111, 3138, AIR_IN, rs=0.10)
    s.rect(c0, c0 + 60, 3111, 3201, CAV)
    steel_rect(s, c0, c0 + 60, 3111, 3114); steel_rect(s, c0, c0 + 60, 3198, 3201)
    steel_rect(s, c0, c0 + 3, 3111, 3201)
    s.rect(0, c0, 3138, 3198, PIR); s.rect(c0 + 60, spacing, 3138, 3198, PIR)
    s.rect(0, c0, 3198, 3201, 0.03); s.rect(c0 + 60, spacing, 3198, 3201, 0.03)
    s.rect(0, spacing, 3201, 3246, PIR)
    s.rect(0, spacing, 3246, 3251, EPDM)
    L = s.solve()
    return L / (spacing / 1000), s


def floor_periodic(spacing=1050, t=3):
    """one period of the floor across a 100x50 steel joist (tube, t mm)."""
    s = Section(0, spacing, -50, 250, H)
    s.rect(0, spacing, -50, 15, AIR_OUT)
    s.rect(0, spacing, 166, 250, AIR_IN, rs=0.17)
    j0 = spacing / 2 - 25
    s.rect(0, spacing, 15, 115, MW)
    s.rect(j0, j0 + 50, 15, 115, CAV)
    steel_rect(s, j0, j0 + 50, 15, 15 + t); steel_rect(s, j0, j0 + 50, 115 - t, 115)
    steel_rect(s, j0, j0 + t, 15, 115); steel_rect(s, j0 + 50 - t, j0 + 50, 15, 115)
    s.rect(0, spacing, 115, 151, PLY)
    s.rect(0, spacing, 151, 166, FIN)
    L = s.solve()
    return L / (spacing / 1000), s


def corner_column(insulate_out=0):
    """outline corner: one SHS 100x100x5, QuadCore on two sides (horizontal section)."""
    e = insulate_out
    s = Section(-100 - e, 1200, -100 - e, 1200, H)
    s.rect(-100 - e, 1200, -100 - e, 1200, AIR_OUT)
    s.rect(104, 1200, 104, 1200, AIR_IN)
    s.rect(0, 1200, 0, 104, 0.04); s.rect(0, 104, 0, 1200, 0.04)
    s.rect(0, 100, 0, 100, CAV * 1.6)
    steel_rect(s, 0, 5, 0, 100); steel_rect(s, 95, 100, 0, 100)
    steel_rect(s, 0, 100, 0, 5); steel_rect(s, 0, 100, 95, 100)
    # wall along y (outer face x=4) and wall along x (outer face y=4)
    s.rect(4, 104, 105, 1200, QC); s.rect(4, 4 + H, 105, 1200, SKIN); s.rect(104 - H, 104, 105, 1200, SKIN)
    s.rect(0, 4, 105, 1200, AIR_OUT)
    s.rect(105, 1200, 4, 104, QC); s.rect(105, 1200, 4, 4 + H, SKIN); s.rect(105, 1200, 104 - H, 104, SKIN)
    s.rect(105, 1200, 0, 4, AIR_OUT)
    if e:
        s.rect(-e, 0, -e, 300, 0.022); s.rect(-e, 300, -e, 0, 0.022)
    L = s.solve()
    Uw = 1 / (0.13 + 0.1 / QC + 0.04)
    return L - Uw * 2 * 1.2, s


def roof_edge_insulated(e_in=40):
    """same as roof_edge but the inner face of the rim (web + bottom flange) lined with PIR."""
    psi0, L0, Uw, Ur, s = roof_edge()
    return psi0


if __name__ == '__main__':
    out = {}
    for fill, lab in ((CAV, 'canal de rive = air'), (MW, 'canal de rive rempli de laine')):
        psi, L, Uw, Uf, s = floor_edge(fill)
        print(f'Rive basse ({lab}): L2D={L:.3f} W/mK  Uw={Uw:.3f} Uf={Uf:.3f}  psi_e={psi:.3f} W/mK  fRsi≈{s.min_inside_surface_temp():.2f}')
        out[f'floor_edge_{lab}'] = psi
    psi, L, Uw, Ur, s = roof_edge()
    print(f'Rive haute: L2D={L:.3f} Uw={Uw:.3f} Ur={Ur:.3f} psi_e={psi:.3f} W/mK  fRsi≈{s.min_inside_surface_temp():.2f}')
    for lam, lab in ((MW, 'laine'), (PIR, 'PIR')):
        psi, L, Uw, Ur, s = roof_edge(lam)
        print(f'   rive haute, canal sous le panneau rempli ({lab}): psi_e={psi:.3f} W/mK  fRsi≈{s.min_inside_surface_temp():.2f}')
    psi, L, s = column_pair(2)
    print(f'Jonction de 2 box en façade (2 poteaux 100x100x5): psi={psi:.3f} W/mK  fRsi≈{s.min_inside_surface_temp():.2f}')
    for e in (40, 60):
        psi2, L, s = column_pair(2, insulate_out=e)
        print(f'   + {e} mm PIR à l\'extérieur sur les poteaux: psi={psi2:.3f} W/mK  fRsi≈{s.min_inside_surface_temp():.2f}')
    psi2, L, s = column_pair(2, insulate_in=40)
    print(f'   + 40 mm PIR à l\'intérieur sur les poteaux: psi={psi2:.3f} W/mK  fRsi≈{s.min_inside_surface_temp():.2f}')
    for e in (0, 40):
        psi_c, s = corner_column(e)
        print(f'Angle extérieur (1 poteau 100x100x5){" + %d mm PIR ext." % e if e else ""}: psi_e={psi_c:.3f} W/mK  fRsi≈{s.min_inside_surface_temp():.2f}')
    Ur_eq, s = roof_periodic()
    Ur0 = 1 / (0.10 + 0.06 / PIR + 0.003 / 0.03 + 0.045 / PIR + 0.005 / EPDM + 0.04)
    print(f'Toiture: U entre traverses={Ur0:.3f}  U avec traverses C60x90x3 / 1 m={Ur_eq:.3f} W/m2K')
    Uf_eq, s = floor_periodic()
    Uf0 = 1 / (0.17 + 0.1 / MW + 0.036 / PLY + 0.015 / FIN + 0.04)
    print(f'Plancher: U entre solives={Uf0:.3f}  U avec solives acier 100x50x3 / 1,05 m={Uf_eq:.3f} W/m2K  fRsi≈{s.min_inside_surface_temp():.2f}')
