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

## Berne — comparaison au pré-calcul (mêmes matériaux que l'annexe A)

Le dossier `docs/thermique/precalcul_berne/` (scripts Python, figure) et le modèle `Permabox_installation_BERN.dae` **ne sont pas encore dans le repo** : les détails Viewbox ont été redessinés d'après les mesures et hypothèses de la spec. Valeurs VEM (maillage par défaut) :

| Détail | VEM | Pré-calcul | Écart |
|---|---|---|---|
| Mur QuadCore 100 par couches | U 0,176 | 0,175 | ✅ < 1 % |
| Plancher sans solives | U 0,291 | 0,291 | ✅ |
| Plancher avec solives tube 100 × 50 × 3 / 1 050 | U 0,428 ; fRsi 0,79 | 0,430 ; 0,79 | ✅ |
| Rive haute, canal rempli d'isolant | ψe 0,275 ; fRsi 0,105 | 0,27 ; 0,10 | ✅ |
| Rive haute, canal ouvert sur le plénum | ψe 1,196 ; fRsi 0,26 | 1,06 ; 0,23 | +13 % |
| Jonction de 2 box (2 poteaux 100 × 100 × 5) | ψ 1,124 ; fRsi 0,28 | 0,73 ; 0,48 | +54 % |
| … + 40 mm PIR extérieur sur les poteaux | ψ 0,743 | 0,21 | ✗ |
| Rive basse C 163 × 80 | ψe −0,029 ; fRsi 0,91 | 0,06 ; 0,70 | ✗ |
| Angle sortant | ψe 0,019 | 0,05 | petit en valeur absolue |
| Toiture 60 + 45 + EPDM sans / avec traverses | U 0,207 / 0,323 | 0,199 / 0,228 | +4 % / +42 % |

Causes probables (géométrie fine non décrite dans la spec) : contact des peaux acier des panneaux avec les profils (toiture : la peau du panneau de 60 et celle du panneau de 45 touchent l'aile haute des traverses et étalent le flux), panneaux de façade qui touchent ou non les poteaux, ce qu'il y a entre deux poteaux (mousse 11 mm ici), largeur et position de la bande isolante, canal de la rive basse fermé ou non. Une estimation à la main de la jonction (âmes des tubes + Rsi / Rse sur 211 mm) donne ≈ 1,1 W/mK, cohérente avec VEM. **À trancher avec les scripts du pré-calcul** : dès qu'ils sont dans `docs/thermique/precalcul_berne/`, aligner la géométrie des détails (`plans/src/thermal/core/presets.ts`) et durcir le test « Berne » à ± 10 %.

## Coupes : où est l'intérieur, où est l'extérieur (01.12.2026)

« Sur les rapports, quand les schémas sont faits, on ne voit pas trop où est l'extérieur et où est l'intérieur. » ⇒ dans chaque coupe calculée (rapport § 5, périodes de toiture / plancher, éditeur de détail à l'écran) l'air est teinté — **bleu clair dehors, rose clair dedans** — et « EXTÉRIEUR » / « INTÉRIEUR » est écrit dans le plus grand espace d'air libre de chaque zone (deux étages chauffés = deux fois « INTÉRIEUR » ; jamais sur un bardage dessiné ; tourné d'un quart de tour dans une bande étroite) ; l'échelle des couleurs dit « extérieur −8 °C … 20 °C intérieur ». EN / DE : OUTSIDE / INSIDE, AUSSEN / INNEN. Coupe de la paroi (§ 4.1) : « EXTÉRIEUR » / « INTÉRIEUR » en gras. Code : `thermal/core/airZones.ts` (`airSpots`, `fitLabel`), `report/figures.ts` `detailSvg` (`AIR_STYLE`), `ui/thermal/DetailEditor.tsx`.

## Ce qu'il manque pour la suite

- Les fichiers `docs/thermique/precalcul_berne/` et le modèle de Berne (`test-models/Permabox_installation_BERN.dae`).
- Les valeurs de référence d'EN ISO 10211 annexe C (cas 1 et 2 en 2D, 3 et 4 en 3D), saisies depuis la norme (jamais de mémoire).
- Les fiches techniques / DoP des produits réellement achetés (QuadCore exact, panneaux de toiture, portes, Nidaplast).
- Le texte de l'exigence de Berne et les tableaux MuKEn / ordonnance bernoise / SIA 380/1 avec leur source.

## Questions encore ouvertes

- Section et épaisseur des solives de plancher (60 × 80 ou 60 × 100, paroi ?), ce qu'il y a sous le plancher (plinthe ouverte / fermée), section exacte des gîtes de toiture.
- Le plénum au-dessus du plafond suspendu est-il chauffé ? (la rive haute en dépend).
- Géométrie de l'angle rentrant (quelle box porte le poteau).
- Le pré-calcul Python de Berne et le DAE, pour caler les détails.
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
