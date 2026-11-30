# Pré-calcul thermique de Berne (référence du prompt `PROMPT_Etude_Thermique_Viewbox.md`)

Calcul d'**ordre de grandeur** fait le 30.11.2026 sur `Permabox_installation_BERN.dae` (22 Permabox V1B), pour cadrer le module « Étude thermique ». Ce n'est **pas** le futur moteur (qui sera en TypeScript dans `plans/src/thermal/`) : c'est la **valeur de comparaison** du test « Berne » (§ 17 du prompt) et la preuve que la méthode tient.

- La géométrie de l'acier est **mesurée** dans le DAE (rives C 163 × 80 × 4, poteaux 100 × 100 × 5, traverses C 60 × 90 × 3, solives 50 × 100).
- Les matériaux non dessinés et les valeurs λ sont des **hypothèses** (en tête de `bern_psi.py` et en annexe A du prompt) : à remplacer par les vraies données.

| Fichier | Rôle |
|---|---|
| `analyze_dae.py` | lecture COLLADA (hiérarchie, matrices, triangles monde en mm, matériaux) |
| `layout.py`, `corners.py`, `slice.py` | emprise, contour, portes extérieures, jonctions en façade, sections des profils |
| `fv2d.py` | petit solveur 2D en volumes finis (ISO 10211 : résistances superficielles, coupures adiabatiques) |
| `bern_psi.py` → `bern_psi.out` | ψ des détails principaux + U des toiture / plancher avec leurs profils |
| `bilan_berne.py` → `bilan_berne.out` | bilan H_T de toute l'enveloppe, part des ponts thermiques, effet de 2 corrections |
| `figs.py` → `berne_ponts_thermiques.png` | champs de température (rive haute, jonction de 2 box), avant / après correction |
| `analyse-vem-extrait.txt` | extrait du rapport d'analyse VEM actuel (`tests/real-models.test.ts`) |

Relancer (Python 3 + numpy, scipy, shapely, matplotlib ; le DAE n'est pas versionné, le copier en `dae/bern.dae` à côté des scripts) :

```bash
cd docs/thermique/precalcul_berne && python3 bern_psi.py && python3 bilan_berne.py && python3 figs.py
```
