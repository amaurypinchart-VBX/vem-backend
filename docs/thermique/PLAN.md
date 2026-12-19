# Étude thermique Viewbox — plan, état et questions

Spec : `docs/thermique/PROMPT_Etude_Thermique.md` (A. Pinchart, 30.11.2026). Code : `plans/src/thermal/` (calcul pur),
`plans/src/ui/thermal/` (interface), `src/routes/thermal.ts` (bibliothèque partagée).

## État des phases

| Phase | Contenu | État |
|---|---|---|
| T0 | Cadrage : spec dans le repo, plan, questions, baselines VS1 / S12 vérifiées vertes | ✅ 30.11.2026 |
| T1 | Physique 1D (EN ISO 6946), bibliothèque (matériaux, produits, parois types), table `thermal_library_items`, Réglages › 🌡 Bibliothèque thermique | ✅ 30.11.2026 |
| T2 | Moteur 2D volumes finis (EN ISO 10211), cavités (EN ISO 6946 annexe D), ψ / U équivalent / fRsi, Worker, éditeur de détail, détails Viewbox (Berne) | ✅ 30.11.2026 (validation EN ISO 10211 annexe C en attente des valeurs de la norme) |
| T3 | Enveloppe depuis le modèle (topologie de la Loading liste : murs, toitures, planchers, portes, vitrages, contour), locaux (usage, chauffé, θi, HR), climat, onglet « 🌡 Étude thermique », table `thermal_studies` | ✅ 30.11.2026 (sans affectation par clic ni couches dessinées sondées : construction Viewbox paramétrée) |
| T4 | Ponts thermiques depuis la topologie : jonctions de box en façade, angles sortants / rentrants, rives haute / basse, jonctions de toiture / plancher entre box, entre niveaux, pose des portes ; ψ par détail 2D paramétré | ✅ 30.11.2026 (détection par types de jonction ; pas encore « ossature × plan d'isolation » triangle par triangle) |
| T5 | Bilan H_T, U moyen, R équivalent, objectif, verdict, ce qui pèse le plus | ✅ 30.11.2026 (plan 2D coloré ; 3D colorée à faire) |
| T6 | Moisissure / condensation par local (fRsi vs fRsi,min, mois froid / θe de calcul) ; condensation dans les parois (Glaser) → T11 | ✅ |
| T7 | Solutions (capots PIR, doublage, isolant sous plancher, panneau de toiture, portes, vitrages, autres parois), verrous, prix, classement importance / prix, plan pour atteindre l'objectif, « Appliquer » | ✅ 30.11.2026 |
| T7b | **Capots endroit par endroit, décidés et dessinés par l'étude** : chaque poteau, angle, côté de rive, jonction de toit / plancher a son capot ; « 🪄 Capoter là où il y a un risque » (le plus petit capot qui suffit, seulement là) ; « 🎯 … et jusqu'à l'objectif U » ; plan cliquable (étape 3 « Capots ») ; quantités à fabriquer (C1, C2…) ; plan des capots PDF A3 FR / EN / DE | ✅ 30.11.2026 |
| T8 | Rapport PDF FR / EN / DE (couverture + verdict + sommaire, synthèse, bases, enveloppe, parois, une coupe calculée par pont thermique avec son champ de températures, humidité, capots, bilan, solutions, non vérifié ; annexe détaillée ; plan des capots A3), tableau Excel, enregistrement dans les fichiers du projet (table `thermal_reports`) | ✅ 30.11.2026 |
| T9 | Paroi choisie dessinée dans tous les détails + « 🧱 Composer une paroi » ; recherche IA des fiches produits ; capots renvoyés dans SketchUp (extension 1.6.0) ; ponts ponctuels χ en 3D | ✅ 30.11.2026 |
| T10 | **Jonction entre niveaux** (box posée sur une box) : coupe calculée, vide fermé (défaut) ou ouvert, capots, plan des capots « Entre niveaux », export SketchUp ; une installation à étages n'est plus « incomplète » | ✅ 01.12.2026 |
| T11 | **Condensation dans les parois** (Glaser, EN ISO 13788 § 7) : murs, toiture, plancher, aux conditions de calcul et mois par mois quand le climat mensuel du lieu est saisi | ✅ 01.12.2026 |
| T9b | Pose de la paroi **à fleur de la box** par défaut (débord au choix, devant les poteaux / les rives au choix) ; capots **seulement par l'intérieur** par défaut ; **façades dessinées** (murs, vitrages toute hauteur, murs avec fenêtre, portes, parties ouvertes, contre une box) à l'écran et dans le rapport | ✅ 30.11.2026 |
| T12 | Ponts ponctuels 3D **entre niveaux** (angles × jonction entre niveaux) ; **pieds et traversées** saisis (gaines, tuyaux, pieds sous plancher) avec χ calculé en 3D | ✅ 01.12.2026 |
| T13 | Parois **couche par couche** (épaisseur au choix, ossature), **conseils calculés** (« isoler le vide technique », « pare-vapeur », « + 50 mm »…), description à l'**IA** ; **mur façade par façade** ; côté **contre un bâtiment chauffé / non chauffé** ; « 🧪 Essayer une autre paroi partout » dans Solutions | ✅ 01.12.2026 |
| T13b | **Analyse couches / humidité / généralisation** (`docs/thermique/ANALYSE_Couches_Humidite_et_Generalisation.md`) ; **moisissure en partie courante** (au droit des solives / gîtes / montants) contrôlée — le plancher Viewbox par défaut (multiplex 18 sur solives acier) sortait sans alerte avec fRsi 0,47 | ✅ 01.12.2026 |
| T14 | **Couches et humidité** : fiche des couches par paroi (rôle de chaque couche, couche étanche à l'air, pare-vapeur conseillé = plage de sd calculée, frein-vapeur hygrovariable, réserve de séchage, règle ⅔ – ⅓, rapport sd, cas où Glaser ne suffit pas), produits Soudal / Würth (valeurs à compléter depuis les fiches), points de montage, métrés des joints à fermer, humidité intérieure calculée (personnes, air neuf, chauffage gaz), dessous du plancher fermé (EN ISO 13370) | ✅ 02.12.2026 |
| T15 | **Bâtiment saisi** (sans SketchUp) : niveaux et contours, 13 systèmes constructifs types, plancher sur terre-plein / vide sanitaire / air extérieur / local non chauffé (EN ISO 13370), écran Modèles › « 🌡 Thermique — bâtiment saisi », rapport PDF FR / EN / DE | ✅ 02.12.2026 |
| T16 | **Jonctions génériques** : coupe 2D de n'importe quelles deux parois (angles, mur ↔ toiture, mur ↔ planchers, plancher intermédiaire traversant ou non, appui / linteau / tableau de baie, poteau dans le mur), continuité de l'isolant, raccords d'étanchéité à l'air / au vent ; ψ de catalogue saisissables | ✅ 02.12.2026 |
| T17 | **Baies** (Uw EN ISO 10077-1 depuis Ug / Uf / ψg / cadre), **exigences** saisies avec leur source (U max par paroi, U moyen, ψ max, fRsi min) dans les deux études | ✅ 02.12.2026 |

## Réponses d'A. Pinchart (30.11.2026) et ce qui en a été fait

1. **Objectif** : « U ≤ 0,20 W/m²K pour l'enveloppe » ⇒ objectif par défaut = U moyen de l'enveloppe, ponts compris, ≤ 0,20 (modifiable dans l'étude).
2. **Plancher** (toutes les Viewbox, pas seulement Berne) : multiplex bakélisé posé sur les rives et sur des solives acier 60 × 80 ou 60 × 100 ; PIR 100 entre les solives ; rives extérieures = UPN 160 ⇒ `BUILD_VIEWBOX` : multiplex 18 (λ 0,17), PIR 100 (λ 0,022), solives tube 60 × 100 × 3 (paroi supposée) tous les 1 050 mm, dessous à l'air extérieur.
3. **Toiture** : panneau de 45 mm dessus ; PIR 60 entre les gîtes acier ⇒ PIR 60 affleurant le dessus des gîtes C 60 × 90 × 3, panneau sandwich 45 + EPDM.
4. **Poteaux** : vides (air ou tuyau), posés l'un contre l'autre avec du silicone ; idée : capots PIR 40 / 60 autour des poteaux, et choisir quels poteaux / UPN sont capotés ⇒ capots par type de jonction (poteaux de jonction, angles, rives, jonctions de toit / plancher), intérieur / extérieur / les deux, ψ recalculé en 2D, gain affiché.
5. **Portes** : U inconnu ⇒ l'outil calcule l'U de porte nécessaire et conseille une classe (2,0 / 1,6 / 1,3 / 1,0 / 0,8 W/m²K, à demander au fournisseur) ; « Ma porte : U = … » remplace et tout est recalculé.
6. **Locaux** : valeurs de base logiques, modifiables ⇒ usages (bureau, réunion, vestiaire, douches, sport, stockage, technique) avec θi / HR par défaut (SIA 380/1, EN ISO 13788 — à confirmer).
7. **Dimensions extérieures**, Berne (CH), lieu et climat modifiables ⇒ lieu, θe de calcul, moyenne du mois le plus froid.
8. **Produits** : pas dans Odoo, produits des grands fournisseurs trouvés sur le net ⇒ bibliothèque + ajout de produit (fiche) ; recherche IA (T9) quand le réseau le permet (kingspan.com bloqué dans la session).
9. **Validation de la bibliothèque** : admin, responsable technique, ingénieur (comme la structure).
10. **Rapport** : français d'abord, anglais aussi, allemand bienvenu ⇒ T8.
11. **Extension SketchUp** : oui si bien faite et utile ⇒ T9 (proposition ci-dessous).
12. **Solutions classées par prix et par importance** ⇒ deux classements + deux plans (par importance, le moins cher) ; prix unitaires saisis dans l'étude (pas d'Odoo).

Exemple (rangée de 14 box + 6 box tournées, comme le cœur de Berne, sans portes ni vitrages dessinés, 32 m² de portes saisis) : U moyen ≈ 0,63 W/m²K ; jonctions de poteaux 22 %, plancher (solives acier) 21 %, rive haute 15 %, toiture 14 %. Plan par importance : doublage PIR 80 (poteaux compris) → isolant continu 80 sous le plancher → capot PIR sur la rive haute → panneau de toiture 100 ⇒ 0,19. Toit et plancher verrouillés : 0,38 au mieux avec les seuls murs et capots.

## Réponses du 30.11.2026 (2e série) et ce qui en a été fait

1. **Plénum** au-dessus du plafond : « pas chauffé, ça sera la même chaleur que le bâtiment en dessous » ⇒ air intérieur à la température du local (c'était déjà le modèle de la rive haute).
2. **Paroi des solives** : 3 mm (déjà dans `BUILD_VIEWBOX`).
3. **Sous le plancher** : « isolant 100 mm, plinthe ouverte » ⇒ lu comme le PIR 100 entre les solives, dessous à l'air extérieur (plinthe ouverte). Si c'est un isolant **en plus**, continu sous les solives : régler « PIR continu sous le plancher » = 100 (étape 2) — la jonction de plancher entre box passe alors sans risque (fRsi 0,93).
4. **« L'étude devrait dessiner automatiquement les endroits où il faut capoter »** (plutôt que l'extension SketchUp) ⇒ fait dans l'étude (T7b) :
   - l'enveloppe donne chaque endroit (`core/envelope.ts` : poteaux de jonction aux deux bouts, angles avec leurs box, rives haute / basse **côté par côté**, jonctions de toit / plancher) ; `settings.capsAt[type][endroit]` = capot de cet endroit (absent = capot du type, `null` = sans capot) ; ψ, H et contrôle de moisissure **par endroit**, contre le local le plus exigeant des box de cet endroit (`StudyResult.locations`) ;
   - `core/caps.ts` `autoCaps` : 1) chaque endroit à risque reçoit la première variante de `CAP_VARIANTS` qui suffit (sinon la plus forte, et ce qu'il reste à faire : doublage, isolant continu sous le plancher…), les autres endroits ne bougent pas ; 2) sur demande, capots endroit par endroit (gain par mètre, ou par prix quand ils sont saisis ; un capot qui gagne moins de 0,02 W/mK n'est jamais posé) jusqu'à l'objectif ;
   - rive haute : nouveau capot intérieur en L (canal rempli + PIR contre le bout des ailes jusqu'à l'isolant de toiture, retour de 50 mm sur le mur) — fRsi 0,05–0,40 → 0,87, ψ 0,84 → −0,01 ; jonction de plancher : canaux remplis + capot sous les rives (fRsi 0,40 → 0,61 : ne suffit pas pour un bureau à 0 °C de mois froid ⇒ isolant continu sous le plancher) ;
   - plan des capots : étape 3 « Capots » (vues façades par niveau / toiture / plancher, vert = capot, rouge = risque, clic = calcul + capot de l'endroit), PDF A3 (`thermal/report/capPlan.tsx`) FR / EN / DE.
   - L'extension SketchUp n'est plus nécessaire pour ça ; elle resterait utile pour **remettre les capots dans le modèle** (calques par code C1, C2…) et pour les DAE sans catégories.

## Question du 30.11.2026 (3e série) : « l'outil dessinera-t-il ce qu'il conseille ? »

« Si on dit qu'on fait une paroi en bois KVH 60 × 140, il les dessine et met l'isolant laine de roche et pare-vapeur, par exemple ; il me faut tout cela. » ⇒ fait (T9, première partie) :

- Avant, les détails des ponts thermiques dessinaient **toujours** le panneau QuadCore 100, quelle que soit la paroi choisie (seul le U du mur suivait). Maintenant la paroi type des murs est dessinée **dans chaque détail** (`core/wallDraw.ts` → `ViewboxBuild.wall.draw`, `core/presets.ts`) : chaque couche avec son épaisseur et son λ ; les montants à l'entraxe en coupe en plan (un contre chaque poteau, coupure à mi-entraxe), la lisse haute sous la rive et la lisse basse sur la rive en coupe verticale ; pare-vapeur / pare-pluie en trait (résistance négligée, comme en 1D) ; lame d'air fortement ventilée remplacée dans le calcul par une couche de résistance Rsi − Rse (EN ISO 6946 § 6.9.4) et bardage **dessiné, hors calcul** (`DetailSpec.display`). Hypothèse de pose : paroi dans le plan de l'ossature Viewbox, au nu extérieur des poteaux ; plus épaisse que les poteaux (KVH 140 > poteau 100), elle passe derrière eux ; le bardage couvre aussi les rives. Un panneau sandwich seul reste dessiné comme le panneau Viewbox (mêmes détails qu'avant pour QuadCore 100).
- Le U du mur pour le bilan et pour les flancs des coupes en plan = U équivalent **2D** de la coupe du mur courant (une période des montants, `wallPeriod`) — le même mur que dans les détails ; coupes verticales : U au droit de l'isolant. Montants acier C : calculés seulement en 2D (méthode combinée interdite).
- « 🧱 Composer une paroi… » (étape 2) : ossature bois KVH (sections courantes 45 × 95 … 80 × 200, ou saisie) / acier C / sans, entraxe, isolant entre montants, panneau intérieur (OSB 15, plâtre 12,5, OSB + plâtre, contreplaqué 18), pare-vapeur, panneau extérieur (fibre de bois isolante, OSB 12, contreplaqué 15), pare-pluie, lame d'air ventilée + bardage (bois 20, tôle, fibre-ciment 8) ; aperçu dessiné + couches numérotées, U 2D et méthode combinée ; « Utiliser pour les murs de l'étude » (gardée dans l'étude, `settings.customWalls`) ou « 💾 … et mémoriser dans la bibliothèque » (éditeurs). Les parois composées sont aussi proposées par les solutions (« Murs en … ») quand elles sont meilleures.
- Rapport § 4.1 : coupe du mur en matériaux avec les couches numérotées (intérieur → extérieur, montants, membranes, bardage « dessiné, hors calcul »), U équivalent 2D ; chaque coupe du § 5 montre pare-vapeur / pare-pluie / bardage (légende). Nom des parois composées traduit en EN / DE.
- Exemple : KVH 60 × 140 e = 625, laine de roche 140, OSB 15, pare-vapeur, pare-pluie, lame ventilée 30, bardage bois 20 : U 2D 0,276 W/m²K (méthode combinée 0,277), jonction de 2 box ψ ≈ 0,18, angle sortant ψ ≈ −0,02 (poteau acier noyé dans l'isolant).

## T9 (2e partie, 30.11.2026)

- **Recherche IA des fiches produits** (sa réponse 8 : « produits des grands fournisseurs trouvés sur le net ») : Réglages › 🌡 Bibliothèque thermique › Matériaux et produits › « 🔎 Chercher une fiche (IA) » (éditeurs, si la clé API est configurée). L'IA cherche la fiche du fabricant / la DoP et **recopie** λD, épaisseurs, U déclarés par épaisseur (EN 14509), μ, masse volumique, Euroclasse, Ud / Uw, chaque valeur avec sa page et un extrait. Le serveur contrôle chaque valeur : « ✔ trouvé dans la page » (dans un extrait exact de la recherche qui parle de la même chose), « ≈ dans l'extrait recopié », « ✖ pas retrouvé ». Seules les valeurs ✔ sont cochées d'office ; le produit est prérempli, reste « à vérifier » (plafonne le verdict à « limite ») jusqu'à « ✔ Vérifié sur la source ». Aucun calcul par l'IA.
- **Capots renvoyés dans SketchUp** : étape 3 « Capots » › « ⬇ Capots pour SketchUp » = fichier .json (chaque capot = des blocs à sa place réelle, mêmes formes que les détails 2D, coordonnées SketchUp en mm). Extension **1.6.0** : Extensions › Viewbox › « Importer les capots de l'étude thermique… » dessine un groupe « Capots thermiques (VEM) » avec un groupe par endroit (« C1 — Angle sortant (VBX-01) »), une balise par code C1, C2… (montrer / cacher), une matière colorée par code ; une seule opération (Ctrl+Z) ; réimporter remplace (ou garde) les anciens ; ces groupes sont ignorés à l'export vers VEM.
- **Ponts ponctuels χ en 3D** (option « Ponts ponctuels en 3D » à l'étape 2, plus longue : quelques secondes par type) : là où un poteau (angle sortant, angle rentrant, jonction de deux box) rencontre la rive haute ou la rive basse. Modèle 3D composé des deux coupes 2D de l'étude (coupe en plan du poteau sous la rive, coupe de la rive en onglet dans l'angle) ; moteur volumes finis 3D ; χ = L3D − Σ L2D·l + Σ U·A avec des modèles 2D tirés du même modèle 3D (même grille : les erreurs de maillage s'annulent). Contrôle : un modèle extrudé donne χ = 0. Viewbox (QuadCore, sans capot) : angle sortant × rive haute χ ≈ −0,02 W/K, × rive basse ≈ −0,01, angle rentrant ≈ −0,10, jonction de poteaux ≈ −0,2 (χ négatif = les ponts linéaires comptaient déjà un peu trop au même endroit). χ × nombre de points est ajouté à H_T (poste « Ponts ponctuels »), avec ses formules, dans le rapport (§ 5) ; les solutions et la pose automatique des capots gardent les χ de l'étude sans les recalculer.
- Restent non calculés : pieds / platines / traversées techniques (ponts ponctuels), Glaser.

## Pose à fleur de la box, capots par l'intérieur, façades (30.11.2026, 4e série)

« Quand tu viens refermer les murs avec un isolant, on ne vient pas par l'extérieur mettre de l'isolant sur les poteaux : on reste à fleur de la box. S'il faut que ce soit aussi en dehors de la box et sur les poteaux, on doit pouvoir le décider. L'isolation des murs peut dépasser un peu, mais elle ne remonte pas sur le plafond ni ne descend sur le sol : c'est par l'intérieur qu'on réisole. Toujours pouvoir donner le choix. Et bien dessiner : qu'on voie les murs, les fenêtres, les endroits ouverts, les murs avec une fenêtre dedans, les fenêtres complètes. » ⇒ fait :

- **Pose de la paroi** (`settings.wallPose`, `WallPose` dans `core/presets.ts`, `withPose` dans `core/study.ts`) : par défaut **à fleur de la box** — toute la paroi (bardage compris) est dans l'épaisseur de la box, le bardage s'arrête contre les poteaux, rien ne passe devant les poteaux ni les rives (ils se réisolent par l'intérieur : capots intérieurs). Au choix (étape 2 › Murs › « Pose de la paroi », pour une paroi dessinée) : « Dépasse vers l'extérieur de … mm » ; ce qui dépasse reste **entre les poteaux**, sauf « passe aussi devant les poteaux » ; ne monte / descend **pas** devant les rives, sauf « remonte / descend devant les rives ». Chaque détail (jonction de box, angles, rives) est dessiné et calculé avec cette pose ; sa note le dit (fenêtre « 📐 Détail ») ; rapport § 4.1 : une phrase « Pose : … » (FR / EN / DE). Un panneau sandwich seul reste comme avant (au nu des poteaux).
- **Capots seulement par l'intérieur** par défaut (`settings.capsOutside`, `capVariants` / `capAllowed` dans `core/caps.ts`) : la pose automatique, les solutions et les listes de capots ne proposent que des capots intérieurs (et le remplissage des canaux de rive) ; case « Autoriser les capots par l'extérieur (autour des poteaux, sur et sous les rives) » à l'étape 3. Un endroit qu'aucun capot intérieur ne règle le dit (« … ou autoriser les capots par l'extérieur »).
- **Façades** (`Envelope.facades`, `facadeParts` dans `core/envelope.ts` ; dessin `report/facades.ts`) : chaque côté de box qui donne dehors est découpé en **mur** (panneau de mur du modèle), **vitrage toute hauteur**, **mur avec fenêtre** (vitrage plus bas que 85 % de la box, ou posé sur un mur), **porte**, **ouvert** (rien dans le modèle : l'étude le ferme avec la paroi type) et **contre une box** (non chauffée signalée). Étape 1 : bandes colorées sur le plan + lettres A, B, C… et « Façades — vues de l'extérieur » (une élévation par ligne de côtés alignés, niveaux superposés, même échelle). Rapport § 3.2 « Façades » (FR / EN / DE), plan § 3.1 avec les bandes et les lettres.

## Jonction entre niveaux et condensation dans les parois (01.12.2026, « Ok on continue »)

- **T10 — Jonction entre niveaux** (`stackEdge` dans `core/presets.ts`) : avant, une installation à étages sortait « incomplet » (pas de coupe). Coupe verticale : mur + rive de toiture + toiture de la box du bas, **vide** entre les deux box (80 mm par défaut = gabarit Viewbox, rives à 290 mm d'entraxe, moins rive 160, panneau 45 et EPDM — **hypothèse à confirmer**), fermé en façade par une bande (tôle), rive de plancher + plancher + mur de la box du haut ; **deux étages chauffés** (le moteur 2D accepte plusieurs points intérieurs, `seeds.inMore`). ψ = L2D − U mur × hauteur des deux murs (toiture du bas et plancher du haut intérieurs). Viewbox sans capot : ψ ≈ 1,19 W/mK et fRsi 0,12 (rive du bas côté plénum, comme la rive haute) ; canaux + pourtour du vide remplis de PIR : ψ ≈ 0,28 ; + capot intérieur 40 mm : ψ ≈ 0,14, fRsi 0,88. Étape 1 « Entre deux niveaux » : vide **fermé** (défaut, hauteur réglable) ou **ouvert à l'air** (toiture du bas et plancher du haut comptés dehors, rive haute en bas et rive basse en haut, pas de jonction entre niveaux). Capots (intérieur par défaut), pose automatique, solutions, plan des capots (vue « Entre niveaux »), export SketchUp. Pas encore : ponts ponctuels 3D aux angles × jonction entre niveaux.
- **T11 — Condensation dans les parois** (`core/glaser.ts`, `core/vapour.ts`) : Glaser EN ISO 13788 § 7. Couches de l'intérieur vers l'extérieur avec R et sd = μ·d (μ des matériaux de la bibliothèque, sd des produits / membranes, **peau acier = étanche**) ; murs au droit de l'isolant (entre montants, rien au-delà d'une lame ventilée), toiture et plancher de la construction Viewbox ; local le plus humide (pression de vapeur la plus haute) ; extérieur θe de calcul et HR (80 % par défaut, modifiable). Aux conditions de calcul : plans de condensation et g/m² par jour ; **mois par mois** quand les 12 mois du climat du lieu (θ, HR) sont saisis (accumulation, séchage, ce qui reste après un an). Étape 2 carte « 💧 Condensation dans les parois » (diagramme, sd manquants à saisir, climat mensuel + source), rapport § 6.2 FR / EN / DE, points « à vérifier ».
- **Résultats Viewbox** (bureau 20 °C / 50 %, −8 °C / 80 %) : mur QuadCore étanche ; plancher sec ; **toiture : condensation entre le PIR 60 et le panneau de 45** (≈ 1,8 g/m² par jour) — le PIR générique (μ 60) laisse passer la vapeur du plénum chauffé jusqu'à la peau acier froide du panneau. **Question** : le PIR 60 de la toiture est-il à parement aluminium (étanche à la vapeur, plus de condensation) ? Y a-t-il un pare-vapeur sous le plafond ? Mur KVH composé : sd du pare-vapeur et du pare-pluie à saisir (fiche du produit).
- **Questions** : hauteur et fermeture réelles du vide entre deux box superposées ; PIR de toiture (parement) ; climat mensuel du lieu (source).

## Ses réponses du 01.12.2026 (toiture, vide entre niveaux, climat mensuel)

- **Toiture** : « le panneau du dessus, juste avant l'EPDM, est un panneau sandwich avec une tôle d'aluminium ; le PIR 60 en dessous, entre les gîtes (entre panneau sandwich et plafond), est avec un film aluminium ». ⇒ nouveau matériau `PIR-ALU-022` (PIR à parements aluminium, λ 0,022 générique, **étanche à la vapeur** — à condition de fermer les joints entre plaques et le long des gîtes au ruban aluminium, signalé « à vérifier » et dans le rapport) ; panneau de toiture 45 à **tôles aluminium** (`BuildLayer.skin` = `ALU`, λ 160, dessiné dans les coupes). Les études enregistrées avant passent à cette toiture à l'ouverture (`upgradeBuild`, `ViewboxBuild.rev` 2 ; un choix fait à la main reste). Résultat : **plus de condensation dans la toiture** (couche étanche côté intérieur) ; un débit au travers d'une couche étanche (< 1e-11 kg/m²s, 0,3 g/m² par an) ne compte plus comme plan de condensation (`MIN_RATE`). Épaisseur du panneau du dessus : **45 mm** (confirmé le 01.12.2026).
- **Vide entre deux box superposées** : « pas fermé réellement : un parement, pas isolé la plupart du temps ; s'il faut, on réisole par l'extérieur, et là on isole la totalité ». ⇒ étape 1 « Entre deux niveaux » : **parement non isolé (défaut)** = le vide est froid, toiture du bas et plancher du haut comptés comme l'air extérieur (prudent : le parement abrite du vent mais n'isole pas), signalé « à vérifier » ; ou **réisolé par l'extérieur sur toute la hauteur** = PIR (60 mm par défaut, réglable) devant la rive du bas, le vide et la rive du haut, débord de 100 mm sur les murs ⇒ vide chaud, jonction entre niveaux calculée (ψ ≈ 1,19 → 0,61 W/mK sans autre capot ; les capots extérieurs se posent devant cet isolant). L'ancien « vide fermé par une tôle » n'est plus proposé (relu comme parement).
- **Climat mensuel** : « n'invente pas, mais va faire une recherche à chaque fois qu'on change de lieu sur des sites de moyennes ». ⇒ le serveur VEM cherche le lieu sur OpenStreetMap (Nominatim) et les moyennes mensuelles de température et d'humidité à 2 m sur **NASA POWER** (climatologie MERRA-2 2001–2020, maille d'environ 50 km, données libres) — aucune valeur de l'IA. Recherche automatique 1,5 s après un changement de lieu (et à l'ouverture d'une étude sans mois), bouton « 🔎 Chercher le climat de … » ; des mois **saisis à la main ne sont jamais remplacés** ; source affichée et dans le rapport (FR / EN / DE) avec le point, l'altitude de la maille et « à vérifier » (moyenne de maille, pas une station : une ville en vallée ou en montagne peut différer de plusieurs degrés) ; bouton « ↳ Moisissure : prendre le mois le plus froid ». Le réseau de la session de développement bloque ces deux sites : testé avec des réponses simulées (`npm run test:thermal-climate`) — **à essayer sur Railway** (premier essai : Berne, comparer à MétéoSuisse).

## Ce qui est fait (T1–T2)

- **1D** (`core/layers.ts`, `core/surface.ts`) : R = d/λ, Rsi / Rse selon le sens du flux (EN ISO 6946 tableau 7), lames d'air par la formule de l'annexe D (non ventilée, faiblement ventilée par interpolation, fortement ventilée = couches extérieures ignorées et Rse = Rsi), petites cavités (annexe D, D.4), panneau sandwich par son U déclaré EN 14509 (joints compris) ou par ses couches, ossature non métallique par la méthode combinée (bornes, erreur, contrôle du rapport ≤ 1,5) **et** calcul 2D comparé, ossature métallique **toujours en 2D** (période dessinée automatiquement, `core/period.ts`), corrections ΔU (vides, fixations), objectif U max / R min / R_T min, verdict (η ≤ 0,95 atteint, ≤ 1 limite ; une valeur « à vérifier » plafonne à limite ; une donnée manquante = incomplet).
- **2D** (`core/fv2d.ts`, `core/detail.ts`) : grille rectiligne non uniforme (une ligne à chaque sommet, peaux de 0,5 mm comprises, cellules graduées 2 mm → 20 mm, progression 1,3), matériau par cellule (dernière région dessinée), air intérieur / extérieur par remplissage depuis deux points, cavités fermées = λ équivalent (annexe D, sens du flux recalculé d'après le gradient), Rsi par orientation de la face (plafond 0,10, mur 0,13, sol 0,17), Rse 0,04, bords adiabatiques, gradient conjugué préconditionné IC(0), bilan d'énergie ≈ 1e-12. Sorties : L2D, ψ (dimensions extérieures et intérieures), U équivalent d'une période, fRsi avec Rsi 0,25 (EN ISO 13788) et au Rsi du calcul, θsi mini, point le plus froid, champ de températures, formules (CalcRecord). ≈ 0,1–0,2 s par détail dans un Worker.
- **Tests** : `plans/tests/thermal/layers.test.ts`, `fv2d.test.ts` (1D exact à 1e-9, Rsi selon l'orientation, rotation d'un quart de tour et miroir identiques à 1e-6, maillage deux fois plus fin ⇒ ψ change de < 1 %, bilan < 1e-6, cavités, erreurs de dessin, comparaison Berne) ; e2e `plans/e2e/run-thermal.mjs` (19 contrôles).
- **Bibliothèque** : seed dans le code (matériaux EN ISO 10456, isolants génériques, produits vus à Berne, 4 parois types, 8 détails Viewbox) + table `thermal_library_items` (genres material, product, construction, detail, opening, psi, requirement ; statut known / suggested / missing ; historique). Écriture : admin, technical_manager, engineer. « ✔ Vérifié sur la source » passe une valeur en `known`.

## Décisions prises par défaut (à confirmer)

1. **Valeurs EN ISO 10456 saisies sans relecture du texte** (pas d'accès à la norme dans la session) ⇒ statut « à vérifier » : le verdict reste « limite » tant qu'un éditeur ne les a pas confirmées.
2. Isolants génériques (laine 0,035, PIR 0,022…) = valeurs typiques, à remplacer par le λD du produit acheté.
3. QuadCore 100 : U déclaré 0,18 (résumé des fiches Kingspan de l'annexe B ; le site kingspan.com est bloqué par le réseau de la session) ⇒ « à vérifier ».
4. Panneaux de toiture 60 / 45 mm : λ 0,022 de l'annexe A, produits à identifier.
5. fRsi pour la condensation avec **Rsi = 0,25** (EN ISO 13788 / SIA 180 — à confirmer sur le texte) ; le fRsi au Rsi du calcul est affiché à côté (c'est celui du pré-calcul de Berne).
6. Membranes minces (pare-vapeur, pare-pluie) : résistance négligée (prudent).
7. Seuil « limite » : moins de 5 % de marge sur l'objectif.

## Berne — modèle réel et comparaison au pré-calcul (02.12.2026)

Le DAE `Permabox_installation_BERN.dae` est arrivé (dans `test-models/`, non versionné ; test `plans/tests/thermal/real-berne.test.ts`, ignoré sans le fichier, `BERNE_LOG=1` pour le détail). Les scripts du pré-calcul (`docs/thermique/precalcul_berne/`) ne sont toujours pas dans le repo.

**Enveloppe lue dans le DAE** (identique à l'analyse de la spec § 3.1) : 22 box, emprise 324,9 m², contour 97,64 m, 7 angles sortants, 3 rentrants, 18 jonctions de box en façade (le bout d'une jonction qui tombe dans un angle rentrant n'est plus compté en plus de l'angle), murs 289,8 m², 11 portes extérieures / 16 vantaux / 32,3 m² (spec : « ≈ 32 m² » ; elle disait 12 portes), 77,8 m de pose de portes (pré-calcul 74,7).

Ce qu'il a fallu corriger pour y arriver :
- **Portes dessinées en pièces** (« PE - Entrée principale - dormant G / dormant D / traverse / vantail 1 », écrit `PE___Entree_principale___vantail_1` dans le .dae) : la topologie (`loading/topology/build.ts` `doorAssemblies`) regroupe les objets frères de même nom avant le dernier « ___ » en **une seule porte** dès que l'un d'eux est une porte (catégorie PORTE*, ou DOOR / PORTE / VANTAIL / DEUR / TÜR dans le nom ou la définition), pas si le nom parle d'une fenêtre ; deux vantaux numérotés = porte double ; `FacadeElement.nodeIds` = toutes les pièces, hauteur = l'ensemble.
- **Tout le groupe d'aménagement est rattaché à une seule box** (AUTO-09) : un élément rattaché par sa position qui ne tombe sur aucun côté de sa box est placé sur le côté le plus proche des autres box du même niveau.
- **Portes intérieures** (vestiaires, WC, douches, bureau) : une porte ou un vitrage dont plus de la moitié est contre une autre box n'est pas compté ni dessiné dans les façades.

**Géométrie mesurée dans le DAE** (coupes à travers le modèle) et appliquée à la construction « Permabox (Berne) » (`BUILD_BERNE_A`, bouton dans l'étape Parois) :
- jonction de box : deux poteaux 100 × 100 × 5 **en contact** (pas de mousse), panneaux QuadCore à 2 et 12 mm des poteaux — l'hypothèse de joint ne change ψ que de 2 % (1,10 – 1,12) ;
- **toiture** : panneau de 45 **entre les rives, à fleur du haut des rives** (seul l'EPDM couvre l'acier des rives), traverses C 60 × 90 et panneau de 60 descendus d'autant, le panneau de 60 entre dans le canal de la rive ⇒ option `roof.inRim` ;
- **plancher** : plaque 2 × 18 **entre les rives de plancher**, revêtement au niveau du haut des rives, laine dans le canal ⇒ option `floor.inRim`.

| Détail (matériaux de l'annexe A) | VEM | Pré-calcul | Écart |
|---|---|---|---|
| Mur QuadCore 100 | U 0,176 | 0,175 | ✅ |
| Plancher avec solives | U 0,428 ; fRsi 0,79 | 0,430 ; 0,79 | ✅ |
| Rive haute, canal ouvert sur le plénum | ψ 0,999 ; fRsi 0,23 | 1,06 ; 0,23 | ✅ −6 % |
| Rive haute, canal rempli | ψ 0,27 ; fRsi 0,10 | 0,27 ; 0,10 | ✅ |
| Rive basse (plaque entre les rives) | ψ 0,044 ; fRsi 0,61 | 0,06 ; 0,70 | ✅ (1 W/K sur l'ouvrage) |
| Jonction de 2 box (poteaux en contact) | ψ 1,12 ; fRsi 0,28 | 0,73 ; 0,48 | ✗ +54 % |
| Toiture avec traverses C 60 × 90 / 1 000 | U 0,323 | 0,228 | ✗ +42 % |
| Jonction de toiture entre box (2 rives sous l'EPDM seul) | ψ 1,10 | non compté | — |
| Jonction de plancher entre box | ψ 0,60 | non compté | — |

Bilan sur le modèle réel avec les hypothèses du pré-calcul (portes U 2,0, ψ de pose 0,15) : sur le périmètre que le pré-calcul a calculé, plancher 139,4 / 139,7, murs 52,2 / 49,8, portes 64,7 / 64,0, pose 11,7 / 11,2, rive haute 97,6 / 103,3, rive basse 4,3 / 5,5 W/K = ± 10 % ; restent la toiture (105 / 74) et les jonctions de poteaux (67 / 43). En plus, VEM compte ce que le pré-calcul laissait de côté : **jonctions de toiture 149 W/K**, jonctions de plancher 82 W/K, angles rentrants 7 W/K. Total H 780 W/K, U moyen ≈ 0,80 W/m²K (pré-calcul 491,6 W/K, 0,51).

Pourquoi VEM reste plus haut sur les poteaux et la toiture (vérification à la main) : deux tubes acier 100 × 100 qui traversent tout le mur ne sont limités que par les résistances de surface (Rsi 0,13 et Rse 0,04 sur 200 mm) et l'étalement dans les peaux des panneaux ⇒ ≈ 1,0 – 1,1 W/mK ; une traverse C 90 tous les mètres, dont l'aile haute touche la peau acier du panneau de 45 (seul isolant continu), ajoute ≈ 0,1 – 0,2 W/m²K. Les valeurs du pré-calcul (0,73 et + 0,03) demandent une résistance qui n'est pas dans le dessin (contact, lame d'air…) : à revoir avec ses scripts.

**Bug corrigé au passage** : dans la jonction de toiture, l'isolant entre gîtes dépassait le panneau de 5,5 mm (la moitié du joint) au bord de la coupe ; la lame d'air sous le panneau s'ouvrait sur l'air extérieur et court-circuitait le panneau (ψ 1,41 au lieu de 0,13 pour un panneau posé sur les rives — impossible, le panneau seul laisse passer au plus 0,64). Même correction pour la jonction de plancher. Test « aucune fuite d'air extérieur au bord de la coupe » dans `fv2d.test.ts`.

## Coupes : où est l'intérieur, où est l'extérieur (01.12.2026)

« Sur les rapports, quand les schémas sont faits, on ne voit pas trop où est l'extérieur et où est l'intérieur. » ⇒ dans chaque coupe calculée (rapport § 5, périodes de toiture / plancher, éditeur de détail à l'écran) l'air est teinté — **bleu clair dehors, rose clair dedans** — et « EXTÉRIEUR » / « INTÉRIEUR » est écrit dans le plus grand espace d'air libre de chaque zone (deux étages chauffés = deux fois « INTÉRIEUR » ; jamais sur un bardage dessiné ; tourné d'un quart de tour dans une bande étroite) ; l'échelle des couleurs dit « extérieur −8 °C … 20 °C intérieur ». EN / DE : OUTSIDE / INSIDE, AUSSEN / INNEN. Coupe de la paroi (§ 4.1) : « EXTÉRIEUR » / « INTÉRIEUR » en gras. Code : `thermal/core/airZones.ts` (`airSpots`, `fitLabel`), `report/figures.ts` `detailSvg` (`AIR_STYLE`), `ui/thermal/DetailEditor.tsx`.

## Ponts ponctuels, parois couche par couche, murs par façade (01.12.2026, 5e série)

« Go les ponts ponctuels » ; « pour les murs entre poteaux, je dois pouvoir décider quelle épaisseur, indiquer les couches de manière user friendly, et que le logiciel me dise "là ce serait mieux 50 mm de plus" ou "il faut un pare-vapeur" » ; « essayer en remplaçant tous les murs par un mur bois 140 mm, laine de roche, pare-vapeur, vide technique 40 mm (isolable), MDF ; faire appel à l'IA ; dire quel type de mur se trouve où ; un côté du bâtiment est contre un autre bâtiment isolé ».

1. **Ponts ponctuels entre niveaux** : chaque angle sortant / rentrant et chaque jonction de poteaux croisé avec la jonction entre niveaux est calculé en 3D (la coupe « entre niveaux » au-dessus, le plan en dessous, deux locaux chauffés). Sur une installation à étages avec la bande PIR 60 : angle sortant χ ≈ −0,01, angle rentrant ≈ −0,29, jonction de poteaux ≈ −0,48 W/K (négatif = les coupes 2D comptent déjà un peu trop).
2. **Pieds et traversées** (étape 2, carte « Pieds et traversées ») : on saisit l'élément (pied sous le plancher, gaine / tuyau à travers un mur, la toiture ou le plancher), sa matière (acier, inox, alu, cuivre, PVC, bois…), rond ou rectangulaire, dimensions, combien ; χ = flux 3D avec l'élément − sans, sur la même grille. Exemples : tuyau acier Ø 48 × 3 à travers le mur QuadCore χ 0,081 W/K (PVC 0,002), à travers la toiture 0,083. Pied 80 × 80 × 4 sous la rive : χ ≈ 0, parce que la rive UPN est déjà dehors — **à revoir avec les vraies dimensions du pied 7-355-014 et de sa platine** (par défaut : platine 130 × 15 mm, 155 mm du bord, 6 pieds par box).
3. **Composer une paroi** : couches libres de l'intérieur vers l'extérieur (panneau, isolant, pare-vapeur, pare-pluie, vide, lame d'air ventilée, bardage), chaque épaisseur au choix, une couche « entre montants » qui fixe la profondeur de l'ossature (bois KVH / acier C), ↑ ↓ pour réordonner, sd des films ; dessin à l'échelle ; U calculé en 2D avec les montants. **Conseils calculés** (jamais d'IA) : effet sur l'U moyen de l'enveloppe, objectif impossible avec les seuls murs, isoler le vide technique, « + n mm d'isolant », montants acier → bois, pare-vapeur à ajouter / sd à saisir / condensation (Glaser), extérieur trop fermé ; « Appliquer » sur chaque conseil ; « Essayer sur l'étude » = tout recalculé sans appliquer.
4. **Décrire la paroi à l'IA** : « ossature bois 140 mm avec laine de roche, pare-vapeur, vide technique de 40 mm, MDF 12 mm » → l'IA range en couches avec les **matériaux de la bibliothèque** ; les épaisseurs viennent **du texte seulement** (sinon question / valeur par défaut affichée) ; rien n'est créé avant « Utiliser ».
5. **Murs façade par façade** (étape 1, carte « Façades ») : pour chaque façade A, B… le type de mur (sinon celui de l'étude) et ce qu'il y a de l'autre côté : extérieur, **bâtiment chauffé** (b = 0 : plus de pertes par ce côté, ses ponts thermiques non plus) ou **local non chauffé** (b au choix, 0,5 par défaut). Les ψ de chaque endroit sont recalculés avec le mur de sa façade ; le rapport liste les autres murs et les façades contre un bâtiment.
6. **« 🧪 Essayer une autre paroi partout »** (étape 5 Solutions) : choisir un mur de la bibliothèque / de l'étude ou en composer un (avec l'IA si on veut), « Essayer » = toute l'étude recalculée (ponts thermiques compris) et comparée, sans rien changer ; « Appliquer partout » remplace le mur de toutes les façades. Les leviers « Murs en … » s'appliquent aussi partout.

Testé avec des réponses IA simulées (le proxy du conteneur bloque l'API) ; à essayer en vrai sur Railway.

## « Incomplet », endroits humides, capots à soi, toiture / plancher libres, plan cliquable (01.12.2026, 6e série)

1. **« Je ne sais pas changer le fait que ce soit incomplet »** : la vraie cause n'était pas l'humidité des rives mais le **calcul 3D des angles sortants avec un mur à montants dessiné** (KVH) : la coupe en plan (montants répétés) allait plus loin que la coupe de toiture, l'air de la pièce passait au-dessus de la toiture → « l'air intérieur et l'air extérieur communiquent ». Le modèle 3D s'arrête maintenant à la profondeur dessinée des deux coupes. Le message dit aussi quel point et pourquoi, et le verdict en tête de l'étude s'ouvre d'un clic (« pourquoi ? » : ce qui manque, objectif, endroits à risque, à vérifier, avec un bouton vers l'étape).
2. **« Je veux qu'on trouve une solution » aux endroits humides** : quand aucun capot ne suffit, « 🪄 Capoter là où il y a un risque » essaie toutes les autres solutions (doublage, plafond isolé sous les gîtes, isolant par-dessus la toiture, isolant sous le plancher, capots plus épais à ces endroits seulement…), chacune recalculée en entier, et applique la meilleure (au besoin plusieurs, ex. plafond PIR 60 + doublage 80) ; « ↩ Annuler » revient à avant. Sur une box seule avec les capots bloqués : 4 rives hautes humides → réglées par plafond isolé + doublage.
3. **Mes capots et formes dessinées** (étape 3) : un capot = un produit de la bibliothèque + épaisseur + côté + recouvrement, proposé partout (type entier, endroit par endroit, pose automatique, solutions, rapport, SketchUp) ; ✕ l'enlève partout. **Formes dessinées** : dans le détail d'un type (📐), dessiner des rectangles (capot sur mesure, cale, plaque ; « Vide » pour enlever une pièce) puis « ➕ Garder ces formes » → posées sur tous les endroits de ce type (2D et 3D), modifiables (produit, largeur × hauteur, ✕).
4. **Mur : « par l'extérieur, tout autour »** : dans la composition, cocher la première couche extérieure (lattage, bardage…) — elle et les suivantes passent devant les poteaux et les rives ; le reste reste entre les poteaux. La pose de l'étape 2 le dit (« donnée par la paroi »).
5. **Toiture et plancher couche par couche** : chaque couche = un matériau / produit + épaisseur ; gîtes / solives : C, tube ou section pleine (bois), dimensions, matière, entraxe ; couches en plus sur le panneau / la plaque, plafond sous les gîtes (il ferme le plénum), couches sous tout le plancher. Tout est redessiné dans les coupes (rives, jonctions, entre niveaux, périodes, 3D) et compté dans la condensation. Deux nouvelles solutions : plafond isolé sous les gîtes, isolant par-dessus la toiture.
6. **Usage « couloir / circulation »** (20 °C, 50 % : température de la catégorie du bâtiment, SIA 380/1 — à confirmer).
7. **Plan cliquable (étape 1)** : clic sur une box → numéro (changé dans **tous** les plans, comme la Vue 3D), usage, chauffée, θi / HR ; clic sur un mur extérieur → son mur et ce qu'il y a derrière (dehors / bâtiment chauffé / local non chauffé ou autre avec b), pour ce côté ou toute la façade.
8. **Climat de « Berne (CH) »** : la recherche avait trouvé une église du Minnesota (44,16 / −92,78) ; le pays écrit dans le lieu (« (CH) », « Suisse », « Belgique »…) filtre maintenant la recherche et les communes passent d'abord ; un climat trouvé par l'ancienne recherche est recherché à nouveau à l'ouverture.

## Analyse du 01.12.2026 (7e série) : quelles couches, humidité, outil pour tous

« Réfléchis comme un ingénieur : quel pare-vapeur (ni trop, ni pas assez fermé), pare-pluie, le plancher où je ne mets
rien sous le PIR, la toiture en PIR ; et rendre l'outil utilisable pour du bois, du béton, du métal léger. » ⇒ analyse
complète, chiffres calculés avec le moteur, propositions T14–T18 et questions : `ANALYSE_Couches_Humidite_et_Generalisation.md`.
Trouvé en chemin et corrigé : la moisissure n'était contrôlée qu'aux jonctions ; la **partie courante** (au droit des
solives acier du plancher, des gîtes, des montants) l'est maintenant (`StudyResult.fields`, étape 2, rapport § 6.1).

## Réponses du 02.12.2026 et T14 – T17

Ses réponses : plancher **1 ou 2 multiplex** selon les cas, **posés directement sur l'acier** ; joints du PIR alu de la toiture **scotchés** (oui) ; joints entre panneaux / poteaux / box : **« ça dépend »** (choisis dans l'étude, produit par joint) ; généralisation : **« métal acier puis bois dans les murs »** (structure acier + murs à ossature bois en premier) ; produits : **Soudal et Würth** ; « lance la suite T14 à T17 ».

- **T14** (`core/hygro.ts`, `core/moisture.ts`, `core/layerSheet.ts`, `report/layersI18n.ts`, `ui/thermal/LayersCard.tsx`) : voir CLAUDE.md. Viewbox par défaut : murs QuadCore « étanches des deux côtés, l'étanchéité se joue aux joints » + extrémités des poteaux ; toiture « extérieur étanche ⇒ intérieur étanche » (PIR alu scotché ✔) ; plancher « pas de pare-vapeur à ajouter, fermeture du dessous ouverte à la vapeur sd ≤ 0,5 m ». Les joints scotchés ne sortent plus en « à vérifier » (case décochable).
- **Soudal / Würth** (`library/accessories.data.ts`) : 17 produits par fonction (pare-vapeur, frein-vapeur hygrovariable, pare-pluie, pare-pluie UV, rubans intérieurs / extérieurs / aluminium, mousse PU, mastic, membrane liquide, bande pré-comprimée), **sans valeur** : les sites des fabricants n'étaient pas joignables depuis la session. À compléter depuis la fiche (sd, courbe hygrovariable « 40 % = 10 ; 80 % = 0,3 », rouleau, cartouche) ou par « 🔎 Chercher une fiche (IA) » sur Railway.
- **T15 – T17** (`core/genericBuilding.ts`, `genericJunction.ts`, `iso13370.ts`, `windows.ts`, `requirements.ts`, `genericStudy.ts`, `library/systems.data.ts`, `report/genericReport.ts`, `ui/thermal/GenericThermalPage.tsx`) : voir CLAUDE.md. Exemple : maison ossature bois 10 × 6 m sur terre-plein ≈ 0,23 W/m²K ; structure acier + remplissage bois avec poteaux HEA aux angles : le poteau dans le mur ψ ≈ 0,33 W/mK, premier pont thermique ; béton + ETICS avec dalle traversante : isolant continu, ψ ≈ 0.
- Limites : formules EN ISO 13370 / 10077-1 et conditions de la réserve de séchage saisies sans relecture des textes (à confirmer) ; modèle de sol plus petit que ce que demande EN ISO 10211 ; dormants de fenêtre simplifiés (pas EN ISO 10077-2) ; toiture d'un retrait = même construction que la toiture principale ; un contour par niveau.

## Ce qu'il manque pour la suite

- Les fichiers `docs/thermique/precalcul_berne/` (le modèle de Berne est arrivé le 02.12.2026, dans `test-models/`, non versionné).
- Les valeurs de référence d'EN ISO 10211 annexe C (cas 1 et 2 en 2D, 3 et 4 en 3D), saisies depuis la norme (jamais de mémoire).
- Les fiches techniques / DoP des produits réellement achetés (QuadCore exact, panneaux de toiture, portes, Nidaplast).
- Le texte de l'exigence de Berne et les tableaux MuKEn / ordonnance bernoise / SIA 380/1 avec leur source.

## Dossier G+P du permis de Berne (16.12.2026)

`ANALYSE_Energienachweis_GP_Neufeld.md` : l'Energienachweis de Grolimund + Partner (24.08.2024), le rapport de l'office de
l'énergie AUE (19.12.2024), le permis (25.07.2025) et le LV du contrat (K02001) relus et comparés au module. Réponse à la
question 1 du 30.11.2026 par les documents : le LV dit « Für die gesamte Gebäudehülle gilt in allen Bereichen ein min. U-Wert
von 0.2 W/m2K » (U de chaque paroi au sens de G+P, ponts à part dans le bilan SIA 380/1 — lecture à confirmer par écrit avec
le client). La halle est autorisée 5 ans, donc avec les exigences d'un bâtiment neuf, contrôlées par une preuve par système
(QH ≤ QH,li). Lots A–F proposés. Correction d'A. Pinchart le même jour : le U moyen 0,80 de notre étude du 02.12.2026 et
le dossier G+P sont deux projets différents — l'écart 0,80 / 0,20 n'est pas à expliquer ; les comparaisons chiffrées de
l'analyse avec la marge du permis sont à refaire sur le bon modèle si besoin (note en tête de l'analyse).

**Lots A, B, C faits (16.12.2026, « goo lot A B C »)** :
- **A — trois verdicts** : jeu d'exigences de départ `BERNE_LV_REQUIREMENT` (« Berne (Gymnasium Neufeld) — contrat LV
  K02001 : U ≤ 0,20 murs / toiture / plancher », texte allemand cité, lecture retenue en note, statut « à vérifier » ⇒
  « limite » au mieux jusqu'à la réponse de l'AGG — Q1) ; choix « jeu connu » dans les exigences (Bilan) ; une exigence
  réglée fait le verdict principal (`StudyResult.verdictBasis` 'requirement', `targetVerdict` = objectif interne du U
  moyen, indicateur) ; bilan en trois parties `core/bilanParts.ts` (parois opaques / ponts thermiques / portes et
  vitrages + mitoyen + ensemble, lignes de l'exigence rangées par partie) à l'écran, dans le rapport § 8.1 et dans
  l'Excel, FR / EN / DE (`report/bilanI18n.ts`).
- **C — données du contrat** : `core/projectPresets.ts` `applyBernContract` (exigence, vestiaires / douches 22 °C,
  8 vol/h seulement là où une production d'eau est saisie, halle voisine 16 °C, θe −7 °C du dossier du permis, portes
  classe U 1,0), chaque donnée avec sa source ; carte « Données d'un contrat connu : Gymnasium Neufeld » à l'étape 1,
  liste avant / après, « Annuler ». Seulement pour une étude de ce projet.
- **B — dossier SIA 380/1** (allemand) : `report/sia380.ts` (éléments A1 / B… / C1 / D1 / E1 avec couches, surfaces
  par orientation et b, fenêtres et portes, ponts linéaires typés L1–L5 — correspondance proposée —, ponctuels, Ath,
  AE approchée, contrôle Σ = H_T) → Excel + PDF depuis l'étape Rapport, enregistrables dans le projet ; nord réglable à
  l'étape 1 (`settings.north`, flèche sur le plan).

## Concept « Viewbox et halls Spantech » — lots 1 à 8 (16–17.12.2026)

Inventaire détaillé (fichiers, tests exécutés, écrans, rapport, limites, pièces manquantes) :
`docs/thermique/INVENTAIRE_Concept_Lots_1-8.md`.

- **Séparation des affaires** : la carte « Données d'un contrat connu : Gymnasium Neufeld » (lot C ci-dessus) et
  l'exigence LV K02001 ont été **retirées** au lot 1 — c'était l'affaire G+P B8592, pas l'étude Viewbox 6083RBERNSGE.
  Les anciennes études gardent leurs valeurs, marquées « reprises d'une autre affaire, à remplacer ».
- Lots faits : 1 affaire / révision / quatre statuts · 2 registre des faces, baies, plan calibré · 3 bilan terme par
  terme, qualification des moteurs · 4 composeur commun, sandwich, cas de sol · 5 halls / tentes · 6 humidité (fRsi
  sans arrondi, douches, combustion) · 7 scénarios sur un état figé, prix, capots nuls / membranes · 8 juridiction,
  « besoin de chauffage non calculé », dérogation demandée ≠ accordée, justificatifs et fichiers tiers contrôlés.
- Pièces qui manquent toujours : EN ISO 10211 annexe C (validation), texte d'EN ISO 13370, textes des régimes locaux
  (SIA 380/1 et procédures cantonales, PEB / EPB, RE2020, GEG), un vrai justificatif tiers (Lesosai…) pour confirmer
  la lecture, U des bandes translucides et ψ de faîtage des halls, eau dégagée par douche, sd des produits réels.

## Capots des poteaux derrière le MDF (18.12.2026)

Retour : « quand on capote les poteaux, sur le dessin on capote au-dessus du MDF ; l'idée est de capoter sur le
poteau : entre deux murs avec les poteaux au milieu, il y a 40 mm avant la lame d'air, il faut utiliser cet espace pour
combler ; si ce n'est pas assez, un capot qui fait une surépaisseur au MDF, mais toujours avant le MDF ».

- Paroi dessinée plus épaisse que les poteaux (ex. KVH 140 + laine, poteaux 100) : le capot intérieur remplit d'abord
  le **logement** derrière les poteaux (140 − 100 = 40 mm), entre les montants posés contre les poteaux ; ce qui dépasse
  devient une **surépaisseur** devant les montants : pare-vapeur, vide technique et MDF avancent d'autant sur la largeur
  du capot (poteaux + 50 mm de chaque côté), avec un retour du MDF aux bouts. Jamais de capot côté pièce.
- Angle sortant : le logement derrière le poteau est occupé par les montants d'angle ⇒ tout le capot est en surépaisseur
  (cornière sous le MDF). Angle rentrant : logement en L autour du poteau, puis surépaisseur.
- Mur de Berne (MDF 16, vide technique 40, pare-vapeur, KVH 60 × 140 + laine, pare-pluie, lame ventilée, bardage) :
  jonction de 2 box ψ 0,136 sans capot → 0,107 (PIR 40) → 0,052 (PIR 60) ; fRsi 0,855 → 0,866 → 0,891 (l'ancien
  capot posé sur le MDF baissait le fRsi à 0,77 aux bords du capot).
- Export SketchUp des capots : mêmes rectangles que le détail 2D (`postCapRects`).
- **Logement vide sans capot** (réponse du 19.12.2026 : « oui il est vide ») : l'isolant est posé entre les montants,
  jamais derrière les poteaux ; sans capot (ou avec un capot plus mince que le logement) le logement est de l'**air**
  (lame fermée par le poteau, les montants et le pare-vapeur : λ équivalent calculé par le moteur). Paroi à montants
  seulement ; en angle sortant les montants d'angle l'occupent. Mur de Berne, jonction de 2 box sans capot :
  ψ 0,136 → **0,284**, fRsi 0,855 → 0,744 ; PIR 20 : 0,139 ; PIR 40 / 60 inchangés (logement rempli). Angle rentrant
  sans capot : ψ 0,090 → 0,152. Les études avec un mur à montants sans capot de poteau voient donc leur H_T monter.
- Rives (haute / basse) inchangées : le capot de rive haute garde son retour de 50 mm sur la face du mur.

## Questions encore ouvertes

- Section et épaisseur des solives de plancher (60 × 80 ou 60 × 100, paroi ?), ce qu'il y a sous le plancher (plinthe ouverte / fermée), section exacte des gîtes de toiture.
- Le plénum au-dessus du plafond suspendu est-il chauffé ? (la rive haute en dépend).
- Géométrie de l'angle rentrant (quelle box porte le poteau).
- Le pré-calcul Python de Berne, pour trancher les deux écarts restants (jonction de poteaux, toiture avec traverses).
- **Viewbox standard : le panneau de toiture de 45 passe-t-il par-dessus les rives, ou entre les rives comme sur la Permabox de Berne ?** Même question pour la plaque de plancher. Ça change tout pour la jonction de toiture entre box : ψ ≈ 0,16 W/mK par-dessus, ≈ 1,1 entre les rives (seul l'EPDM couvre l'acier), soit ≈ 140 W/K sur une rangée comme Berne. La construction « Viewbox standard » suppose aujourd'hui « par-dessus ».
- Valeurs de la norme EN ISO 10211 annexe C (validation).

## Questions posées le 30.11.2026 (spec § 18)

1. Berne : texte exact de l'exigence — R ou U, pour quel élément (murs ? toute l'enveloppe ?), avec ou sans ponts thermiques, qui contrôle, durée d'implantation (bâtiment provisoire ≤ 3 ans ?).
2. Plancher : qu'y a-t-il dessous (pieds, plinthe ouverte / fermée, sol) ? isolant (produit, épaisseur, entre les solives ?), tôle ou panneau dessous ? vraie section des solives ?
3. Toiture : produits des panneaux 60 et 45 mm ; que met-on dans le canal de la rive haute ; le plénum est-il chauffé / ventilé ? les peaux des panneaux touchent-elles les traverses ?
4. Poteaux : 100 × 100 × 5 ? que contient « poteau_avec_pipe » ? qu'y a-t-il entre les deux poteaux d'une jonction (joint, vide, mousse) ?
5. Portes extérieures : produits, U.
6. Températures par local, ventilation avec récupération de chaleur, humidité des douches.
7. Convention de dimensions (extérieures ?), climat de projet (température extérieure, source).
8. Produits à mettre en premier dans la bibliothèque (achats Spantech, références Odoo).
9. Qui valide la bibliothèque (admin, responsable technique, ingénieur ?).
10. Rapport pour l'autorité : allemand obligatoire ? format attendu ?
11. Extension SketchUp (zones, parois types dans SketchUp) : oui / non ?
12. Prix des matériaux pour classer les solutions par coût ?
