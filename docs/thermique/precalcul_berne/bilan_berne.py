"""Bilan d'ordre de grandeur de l'enveloppe de Berne (22 Permabox V1B).
Quantités mesurées sur le DAE (layout.py / corners.py) ; psi / U calculés par bern_psi.py.
Toutes les hypothèses de matériaux sont à confirmer (voir le prompt, annexe A)."""
from bern_psi import floor_edge, roof_edge, column_pair, corner_column, roof_periodic, floor_periodic, CAV, MW, PIR, QC

PERIM = 97.6          # m, contour extérieur (mesuré)
H_EXT = 3.251         # m, dessous rive basse -> dessus EPDM
A_PLAN = 325.0        # m² emprise (22 x 5,908 x 2,503)
A_DOORS = 32.0        # m², 16 vantaux / 12 portes extérieures (mesuré ≈ 29,5 m² de vantaux + dormants)
N_JUNCTIONS = 18      # jonctions de 2 box sur les façades (mesuré)
N_CONVEX = 7          # angles sortants du contour (mesuré), 3 rentrants non calculés
U_DOOR = 2.0          # HYPOTHÈSE
PSI_DOOR = 0.15       # HYPOTHÈSE, pose des portes
L_DOOR_FRAMES = 12 * 6.2

Uw = 1 / (0.13 + 0.1 / QC + 0.04)
psi_floor = floor_edge(CAV)[0]
psi_roof = roof_edge()[0]
psi_roof_fixed = roof_edge(PIR)[0]
psi_j = column_pair(2)[0]
psi_j_fixed = column_pair(2, insulate_out=40)[0]
psi_c = corner_column()[0]
Ur_eq = roof_periodic()[0]
Uf_eq = floor_periodic()[0]
Ur0 = 1 / (0.10 + 0.06 / PIR + 0.003 / 0.03 + 0.045 / PIR + 0.005 / 0.2 + 0.04)
Uf0 = 1 / (0.17 + 0.1 / MW + 0.036 / 0.13 + 0.015 / 0.17 + 0.04)

A_fac = PERIM * H_EXT
rows = [
    ('Murs QuadCore 100 (partie courante)', (A_fac - A_DOORS) * Uw),
    ('Portes extérieures', A_DOORS * U_DOOR),
    ('Toiture (avec traverses C 60x90x3)', A_PLAN * Ur_eq),
    ('Plancher (avec solives acier)', A_PLAN * Uf_eq),
    ('Rive haute C 163x80 (canal ouvert sur le plénum)', PERIM * psi_roof),
    ('Rive basse C 163x80', PERIM * psi_floor),
    ('Jonctions de 2 box en façade (2 poteaux 100x100x5)', N_JUNCTIONS * H_EXT * psi_j),
    ('Angles sortants', N_CONVEX * H_EXT * psi_c),
    ('Pose des portes (encadrements)', L_DOOR_FRAMES * PSI_DOOR),
]
tot = sum(v for _, v in rows)
A_env = A_fac + 2 * A_PLAN
field = (A_fac - A_DOORS) * Uw + A_DOORS * U_DOOR + A_PLAN * Ur0 + A_PLAN * Uf0
print(f'Uw={Uw:.3f} Ur0={Ur0:.3f} Ur_eq={Ur_eq:.3f} Uf0={Uf0:.3f} Uf_eq={Uf_eq:.3f}')
print(f'psi rive haute={psi_roof:.3f} (isolée {psi_roof_fixed:.3f}) rive basse={psi_floor:.3f} jonction={psi_j:.3f} (40 PIR ext {psi_j_fixed:.3f}) angle={psi_c:.3f}')
for k, v in sorted(rows, key=lambda r: -r[1]):
    print(f'{v:7.1f} W/K  {100*v/tot:4.1f} %  {k}')
print(f'H_T = {tot:.1f} W/K ; A enveloppe = {A_env:.1f} m² ; U moyen = {tot/A_env:.3f} W/m²K ; 1/U = {A_env/tot:.2f} m²K/W')
print(f'Sans ponts thermiques : {field:.1f} W/K ; U = {field/A_env:.3f} ; part des ponts = {100*(tot-field)/tot:.0f} %')
fixed = tot - PERIM * (psi_roof - psi_roof_fixed) - N_JUNCTIONS * H_EXT * (psi_j - psi_j_fixed)
print(f'Avec rive haute isolée + 40 mm PIR sur les jonctions : H_T = {fixed:.1f} W/K ; U moyen = {fixed/A_env:.3f}')
