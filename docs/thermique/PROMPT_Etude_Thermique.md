# PROMPT — Étude thermique Viewbox : ponts thermiques, valeur U / R, choix des matériaux et solutions (phases T0–T9)

> Spécification d'A. Pinchart (30.11.2026), copiée telle qu'elle a été donnée à Claude Code.
> Annexe exécutable annoncée : `docs/thermique/precalcul_berne/` (pré-calcul Python de référence, figure, extrait du rapport VEM) — **pas encore dans le repo**. Modèle de test : `Permabox_installation_BERN.dae`, à déposer dans `test-models/` (non versionné) — **pas encore reçu dans la session**.
> Plan de réalisation, décisions et questions ouvertes : `docs/thermique/PLAN.md`.

---

## 1. Rôle

Ingénieur·e senior en physique du bâtiment (EN ISO 6946, 10211, 14683, 13789, 13370, 10077, 13788, 10456, EN 14509 ; SIA 380/1, SIA 180 et prescriptions cantonales suisses), spécialiste des ponts thermiques des constructions métalliques et modulaires, et architecte logiciel / développeur TypeScript senior. Ajouter à Plans Viewbox un onglet **« 🌡 Étude thermique »** qui, à partir du modèle SketchUp d'une installation, permet de **dire en quoi on fait chaque paroi**, **trouve et calcule tous les ponts thermiques**, donne **U / R par paroi et pour toute l'enveloppe**, le compare à **l'objectif du client**, et dit **quoi changer** quand ça ne passe pas.

Réponses à l'utilisateur (Amaury, non développeur) : directes, courtes, sans justification détaillée. S'il doit faire une manipulation : bloc complet à chercher, puis bloc complet de remplacement.

## 2. Besoin métier

1. Atteindre une valeur imposée (« pour Berne je dois respecter un R de … »), calculée avec les ponts thermiques.
2. Partir du modèle (22 Viewbox à Berne) sans redessiner ; le même module répété n fois.
3. Dire où sont les parois et en quoi on les fait, par clics (face, côté, box, « toutes les façades ») → paroi type de la bibliothèque ou composée (« ossature KVH 60 × 120, laine de roche 120, pare-vapeur, pare-pluie, lame d'air, bardage », « sandwich Kingspan 100 mm », « PIR 100 »…).
4. Dire ce qui existe déjà (« isolation au sol 100 mm », « plafond 100 mm (ou 60 + 45) ») ; tout ce qui est dessiné en ossature est en acier.
5. Trouver automatiquement tous les ponts thermiques, les montrer (3D, plan) et les calculer comme un ingénieur (calcul numérique, pas un forfait), y compris les jonctions entre box.
6. Résultat immédiat : U et R par paroi, ψ / χ de chaque pont, total, verdict par rapport à l'objectif, rapport PDF.
7. Si ça ne passe pas : « qu'est-ce que je peux augmenter ? » avec ses contraintes (« ni le toit ni le sol, seulement les murs ») → propositions chiffrées et classées ; montrer ce qui pèse le plus.
8. Grande bibliothèque de matériaux et de produits de marque (Kingspan, Rockwool / Flumroc, Isover, Knauf, Recticel, Unilin, Swisspor, Steinbacher, Nidaplast, Pavatex / Gutex…), caractéristiques sourcées, ajout simple.
9. Facile et très visuel, comme l'étude structure.

## 3. Le modèle de Berne (analyse du 30.11.2026)

### 3.1 Contenu
- SketchUp 26.2, unités pouce, Z haut, 4,6 Mo, 932 k triangles bruts ; pas exporté par l'extension Viewbox (pas de manifest, pas de VBX-xx, pas de catégories).
- 22 instances de `Permabox_V1B` (5 908 × 2 503 × 3 296 mm), 1 niveau : 14 box accolées par leurs grands côtés (5,9 × 35 m), 6 tournées le long de la façade est (accolées par leurs petits côtés), 2 tournées à l'ouest (annexe 5 × 5,9 m). Emprise 325 m², contour 97,6 m, 10 sommets (7 angles sortants, 3 rentrants), 18 jonctions de deux box sur les façades.
- Module Permabox V1B : ossature = un maillage STL (`_2026-09-02___ENSEMBLE_VIEWBOX_LIGHT--.stl`) découpé en sous-objets (`profil_C_bas_long`, `Profile_C_toiture_long`, `poteau_creu`, `poteau_avec_pipe`…) ; rives haute et basse C formé à froid 163 × 80 × 4, âme à l'extérieur, ouverture vers l'intérieur ; poteaux d'angle tube 100 × 100 × 5 (+ tube ≈ 60 × 60 dans certains), platines 130 × 130 ; plancher 5 solives 50 × 100 tous les ≈ 1,05 m, contreplaqué 2 × 18, aucun isolant dessiné (100 mm annoncés) ; toiture 5 traverses C 60 × 90 × 3 tous les 1,00 m, panneaux Kingspan 60 mm entre les traverses (glissés jusque dans le canal des rives), sandwich 45 mm au-dessus, EPDM ; aucune paroi dans le module.
- Groupe `BERN___AMENAGEMENT_v1.1.0` : `_01_Enveloppe_100` = 130 panneaux Kingspan QuadCore 100 mm (`BERN_QuadCore_100_blanc_micro_nervure_CONCEPT`), nommés `F___M01_S_1___S___panneau_1.1` (F = façade, M01 = module, côté N / S / E / W, n° de panneau), dans le plan de l'ossature, entre rive basse et rive haute (z 166 → 3 083 mm), 236,5 m² ; `_02_Cloisons` (90 panneaux), `_03_Portes` (12 portes extérieures, 16 vantaux ≈ 32 m²), `_04_Sanitaires`, `_05_Mobilier`, `_06_Sols`, `_07/_08` plafond suspendu (dalles 600, T24, à 2,87 m), `_09_Suspentes`, `_10_LED`.
- Usage : vestiaires, WC, douches, salle de force, locaux techniques. Humidité intérieure élevée : le risque de condensation sur l'acier froid compte autant que la valeur R.

### 3.2 Ce que VEM en fait aujourd'hui
- 22 Viewbox reconnues par leurs dimensions (AUTO-01…22), 1 niveau, 4 082 objets dont 3 896 non classés.
- Toute l'enveloppe, les cloisons et les portes sont rattachées à une seule box (AUTO-09) par sa position ⇒ le module thermique ne raisonne jamais par objet rattaché : panneau par panneau, triangle par triangle, comme `linework/paintExterior.ts`.
- Reconnaître acier / isolant / bois / vitrage / porte aussi par les noms de matériaux SketchUp, les noms d'objets et la géométrie (`structure/core/sectionDetect.ts`).

### 3.3 Ponts thermiques visibles
1. Rive haute C 163 × 80 sur tout le contour : âme dehors, canal ouvert vers le plénum.
2. Rive basse C 163 × 80 sur tout le contour.
3. Jonctions de deux box en façade : 2 poteaux 100 × 100 × 5 côte à côte = bande d'acier de 211 mm, toute la hauteur (18 à Berne).
4. Angles sortants (1 poteau) et rentrants.
5. Solives acier du plancher (pont répétitif → U équivalent).
6. Traverses C 60 × 90 de toiture qui coupent le panneau de 60 mm.
7. Portes : dormants, seuils, linteaux.
8. Pieds / platines, traversées techniques : ponctuels.
- Pas de perte aux jonctions intérieures entre box, sauf à leurs extrémités en façade.

### 3.4 Pré-calcul d'ordre de grandeur (`docs/thermique/precalcul_berne/`)
Solveur 2D Python (volumes finis, EN ISO 10211), acier mesuré dans le DAE, matériaux supposés (annexe A), 1 K, dimensions extérieures.

| Élément / détail | Résultat | fRsi (≈) |
|---|---|---|
| Mur QuadCore 100 (λ 0,018) | U = 0,175 W/m²K (fiche Kingspan : 0,18) | — |
| Toiture 60 + 45 mm, sans / avec traverses C 60 × 90 × 3 tous les 1 m | U = 0,199 → 0,228 W/m²K | — |
| Plancher 100 mm laine, sans / avec solives 100 × 50 × 3 tous les 1,05 m | U = 0,291 → 0,430 W/m²K | 0,79 |
| Rive basse C 163 × 80 | ψe = 0,06 W/mK | 0,70 |
| Rive haute C 163 × 80, canal ouvert sur le plénum | ψe = 1,06 W/mK | 0,23 |
| Rive haute, canal sous le panneau isolé | ψe = 0,27 W/mK | 0,10 |
| Jonction de 2 box en façade | ψ = 0,73 W/mK | 0,48 |
| … + 40 mm PIR à l'extérieur sur les poteaux | ψ = 0,21 W/mK | 0,83 |
| Angle sortant (1 poteau) | ψe = 0,05 W/mK | 0,90 |

Bilan (967 m², dimensions extérieures) : plancher 139,7 W/K (28 %), rive haute 103,3 (21 %), toiture 74,1 (15 %), portes 64,0 (13 %), murs 49,8 (10 %), jonctions de box 42,9 (9 %), pose des portes 11,2 (2 %), rive basse 5,5 (1 %), angles 1,2 ; total H_T 491,6 W/K, U moyen ≈ 0,51 W/m²K → 1/U ≈ 1,97 m²K/W. Sans ponts : U ≈ 0,28 ; les ponts font ≈ 44 % des pertes. Deux corrections locales (canal de la rive haute isolé + 40 mm de PIR sur les jonctions) : U ≈ 0,40 (−22 %). Condensation (20 °C / −8 °C) : rive haute fRsi ≈ 0,23 → acier à ≈ −1,6 °C, jonction ≈ 5,4 °C, rive basse ≈ 11,6 °C, sous le point de rosée (12,0 °C à 60 %, 14,4 °C à 70 %, 16,4 °C à 80 %). Le module devra retrouver ces valeurs à ± 10 % avec les mêmes hypothèses.

### 3.5 Conséquences
- Dessiné et non dessiné se mélangent ⇒ constructions déclarées qui complètent le dessin.
- Deux sortes de modèles : exportés par l'extension, et DAE bruts comme Berne.
- Chaque type de détail calculé une fois, multiplié par sa longueur / son nombre.
- Acier qui traverse l'isolation ⇒ calcul numérique 2D obligatoire.
- Humidité des vestiaires / douches : fRsi et diffusion de vapeur dans le verdict.

## 4. Règles non négociables
1. Aucun chiffre ne vient de l'IA (propositions seulement, « à vérifier » en orange, garde-chiffres `structureAiGuard.ts`).
2. Chaque valeur de matériau a une source (norme + page, fiche / DoP + URL + citation + date, ou « saisi par X le … ») ; statuts `known` / `suggested` / `missing` ; donnée manquante = ⛔ incomplet ; valeurs par défaut uniquement depuis une source nommée, marquées « valeur par défaut ».
3. Métal qui traverse l'isolant ⇒ calcul numérique (EN ISO 10211) ; jamais la méthode combinée d'EN ISO 6946, jamais « négligeable » ; un ψ forfaitaire d'EN ISO 14683 n'est qu'un repli signalé.
4. Vocabulaire : R d'une couche / paroi (sans Rsi, Rse), R_T (avec), U = 1/R_T, U corrigé, ψ, χ, H_T, U moyen, R équivalent = 1/U (dire s'il contient Rsi + Rse) ; le rapport dit quelle grandeur est comparée.
5. Convention de dimensions déclarée (extérieures par défaut), chaque ψ stocké avec sa convention.
6. CalcRecord pour chaque résultat (comme `structure/core/records.ts`).
7. Zéro régression (baselines VS1 / S12 identiques).
8. Conventions du projet (SQL idempotent, `(prisma as any)`, autosave, droits comme la bibliothèque structure, rapport FR / DE / EN — DE important pour Berne).
9. Rien de caché : « Non vérifié » (étanchéité à l'air, ventilation, apports solaires, dynamique, besoins de chauffage).
10. Résultats reproductibles (`inputKey`, résultat « périmé »).

## 5. Physique
- Couche R = d / λ ; lames d'air selon EN ISO 6946 ; Rsi / Rse selon le sens du flux.
- Paroi homogène R_T = Rsi + Σ R + Rse ; U = 1 / R_T ; ΔU d'EN ISO 6946.
- Paroi hétérogène non métallique : méthode combinée (bornes, contrôle du rapport) et comparaison au calcul 2D.
- Paroi traversée par du métal : U équivalent par calcul 2D d'une période.
- Panneau sandwich : U déclaré EN 14509 (joints courants compris) ; bords dans les détails 2D.
- ψ = L2D − Σ U_j l_j ; χ = L3D − Σ U A − Σ ψ l.
- Plancher sur air extérieur, vide sanitaire ou terre-plein (EN ISO 13370) ; portes / vitrages (fabricant ou EN ISO 10077-1) ; total EN ISO 13789 (H_T, U moyen, U corrigé, facteurs b).
- Condensation : fRsi vs fRsi,min (EN ISO 13788 / SIA 180), θsi, point de rosée ; Glaser mensuel ; classes d'humidité.
- Référentiels : `CH` (SIA 380/1, MuKEn, canton ; valeurs saisies avec leur source), `EN` (défaut), plus tard `FR`, `BE`, `DE`. Exigences = données (bibliothèque, kind `requirement`).

## 6–15. Modèle de données, enveloppe depuis la maquette, moteur, bibliothèque, objectifs / leviers, interface, rapport, backend, extension SketchUp, architecture
Voir la spécification complète donnée le 30.11.2026 (types `ThermalMaterial`, `ThermalProduct`, `ConstructionLayer`, `Construction`, `ThermalZone`, `EnvelopeSurface`, `Junction`, `PointBridge`, `Detail2D`, `Target`, `Lever` ; enveloppe par `boxSides()` / `buildTopology` ; couches dessinées par sondage ; identification des matériaux ; détection des ponts (ossature thermique × plan d'isolation, linéaire / périodique / ponctuel, classes d'équivalence) ; moteur `layers.ts`, `fv2d.ts` (volumes finis sur grille rectiligne non uniforme, couches minces sur leurs lignes, progression ≤ 1,3, coupures adiabatiques ≥ 1 m, PCG, bilan < 1e-6), cavités, `sectionBuilder.ts`, ponts périodiques, `fv3d.ts`, `aggregate.ts`, `condensation.ts` ; bibliothèque `thermal_library_items` (material | product | construction | opening | psi | requirement) fusionnée avec le seed ; objectifs, verrous, leviers, optimiseur glouton ; onglet en 6 étapes ; rapport PDF FR / DE / EN ; tables `thermal_studies`, `thermal_reports` ; routes `/api/v1/thermal` ; extension SketchUp (zones, parois types) ; arborescence `plans/src/thermal/` et `plans/src/ui/thermal/`). Le résumé opérationnel de chaque point est repris dans `docs/thermique/PLAN.md`.

## 16. Phases
T0 cadrage · T1 physique 1D + bibliothèque + parois types · T2 moteur 2D + validation + éditeur de détail manuel · T3 enveloppe depuis la maquette · T4 ponts thermiques automatiques · T5 bilan, objectifs, verdict, 3D colorée · T6 condensation · T7 solutions · T8 rapport PDF FR / DE / EN + Excel · T9 IA, 3D χ, extension SketchUp.

## 17. Tests
Analytique (1D, méthode combinée, bilan, symétrie, rotation, convergence < 1 %) ; EN ISO 10211 annexe C (valeurs saisies depuis la norme, jamais de mémoire) ; Berne ± 10 % ; modèles exportés ; non-régression ; comparaison externe (Flixo, THERM, HEAT2) ; e2e `plans/e2e/run-thermal.mjs`.

## 18. Questions à poser au démarrage
1. Texte exact de l'exigence de Berne (élément, avec / sans ponts, R ou U, contrôleur, durée — bâtiment provisoire ≤ 3 ans ?).
2. Plancher : dessous, isolant, vraie section des solives.
3. Toiture : produits 60 / 45 mm, canal de la rive haute, plénum chauffé / ventilé ?
4. Poteaux 100 × 100 × 5 ? « poteau_avec_pipe » ?
5. Portes extérieures : produits, U.
6. Températures par local, ventilation avec récupération, humidité des douches.
7. Convention de dimensions, climat de projet.
8. Produits à mettre en premier dans la bibliothèque.
9. Qui valide la bibliothèque.
10. Rapport pour l'autorité : DE obligatoire ? Format ?
11. Extension SketchUp : oui / non ?
12. Prix des matériaux ?

## Annexe A — Hypothèses du pré-calcul de Berne
Mesuré : rives C 163 × 80 × 4 (âme dehors), poteaux 100 × 100 × 5, traverses C 60 × 90 × 3 tous les 1 000 mm, solives 50 × 100 tous les ≈ 1 050 mm, QuadCore 100 posés à 4 mm de la face extérieure, entre z 166 et 3 083, contour 97,6 m, emprise 325 m², 18 jonctions de façade, 7 angles sortants, ≈ 32 m² de portes.
Supposé : λ acier 50 ; âme QuadCore 0,018 avec peaux acier 0,5 mm ; âmes des panneaux de toiture 0,022 ; plancher 100 mm laine λ 0,035 entre les solives, dessous à l'air extérieur ; solives = tubes 100 × 50 × 3 ; contreplaqué 36 mm λ 0,13 ; revêtement 15 mm λ 0,17 ; EPDM 5 mm λ 0,20 ; cavités fermées λ éq. 0,25 (0,40 dans les tubes) ; joints mousse λ 0,04 ; canal de la rive basse fermé par l'isolant du plancher ; canal de la rive haute ouvert sur le plénum chauffé ; Rsi 0,13 / 0,10 / 0,17, Rse 0,04 ; portes U 2,0 et ψ de pose 0,15 ; angles rentrants et ponctuels non calculés ; maille 2 mm, coupures ≈ 1 m ; fRsi au centre des cellules.

## Annexe B — Sources consultées (30.11.2026)
- Kingspan QuadCore (λD 0,018 ; U ≈ 0,18–0,19 W/m²K à 100 mm) : https://www.kingspan.com/content/dam/kingspan/kip-west/wall-panels/quadcore-ks1000rw-wall-panel/kingspan-quadcore-ks1000rw-wall-panel-data-sheet-en-gb-ie.pdf , https://www.kingspan.com/content/dam/kingspan/kip-west/wall-panels/quadcore-awp-wall-panel/kingspan-quadcore-awp-wall-panel-data-sheet-en-gb-ie.pdf
- Prescriptions suisses (à lire dans les textes) : MuKEn 2014, bâtiments provisoires (srl.lu.ch, bgs.zg.ch), différences cantonales (energie.tg.ch), EnDK EN-102 « Wärmeschutz » (endk.ch), ordonnance bernoise (ponts ponctuels 0,30 W/K, belex.be.ch).
