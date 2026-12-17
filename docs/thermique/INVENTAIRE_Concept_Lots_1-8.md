# Étude thermique — inventaire du concept « Viewbox et halls Spantech » (lots 1 à 8)

État au 17.12.2026, branche `claude/tender-dijkstra-8asfhd` (pas encore sur `main`, donc pas déployé sur Railway).
Pour chaque lot : ce qui existe (fichiers), ce qui est testé (tests exécutés), où on le voit (écran), ce que disent
le PDF et l'Excel, les limites et les données qui manquent. Tous les tests cités ont été lancés et sont passés le
17.12.2026 : `cd plans && npx vitest run tests/thermal tests/structure/report.test.ts tests/loading` → 52 fichiers,
450 tests passés, 5 ignorés (modèles réels absents) ; `npx tsc --noEmit -p .` propre ; `npx vite build` OK ; e2e
`e2e/run-thermal.mjs` et `e2e/run-generic-thermal.mjs` passés sur le serveur de test.

Règles communes appliquées partout : aucune grandeur physique venue de l'IA ; une valeur garde sa source et son
statut (connue / à vérifier / manquante) ; aucun texte normatif tapé de mémoire (« à vérifier ») ; les chiffres
« essai » des tests sont synthétiques. Les affaires ne se rapprochent que par l'identifiant VEM ou le numéro
d'affaire exact : T8 « Bern Sports hall » (6083RBERNSGE, pré-étude Viewbox) et G+P B8592 (Gymnasium Neufeld) sont
deux affaires ; l'ancien 0,80 / 0,51 reste une comparaison historique, aucun moteur n'a été ajusté pour le
reproduire.

## Lot 1 (P0) — affaire, révision, preuves, quatre statuts — commit 087cc22

- **Code** : `core/audit.ts` (affaire, révision, version du moteur, fichier d'étude, import entre affaires),
  `core/migrate.ts` (migrations tracées, rien mis à zéro), `core/statuses.ts` (cible / entrées / humidité /
  procédure + conclusion globale), `report/statusI18n.ts`, `ui/thermal/StatusPanel.tsx`.
- **Tests** : `audit.test.ts` (deux affaires, même ville, même repère : chacune garde ses données ; import dans une
  autre affaire : exigence non appliquée, confirmations retirées et tracées), `report.test.ts`.
- **Écran** : étape 4 Bilan (`status-panel`, identification du calcul) ; bâtiment saisi › Résultats
  (`generic-status`).
- **PDF / Excel** : encadré des quatre statuts en tête de la synthèse, couverture, onglet Synthèse.
- **Retiré** : carte « contrat de Berne » et préréglage (lot C du 16.12), exigence LV K02001 des jeux proposés —
  c'était l'autre affaire.

## Lot 2 (P0) — registre des faces, baies, limites de l'enveloppe, plan calibré — commit c178718

- **Code** : `core/faceRegister.ts`, `core/planCalibration.ts`, `ui/thermal/FaceRegisterTable.tsx`,
  `ui/thermal/PlanTrace.tsx`.
- **Tests** : `faceRegister.test.ts` (essai mur 100 m² + baie 10 m² → 35 W/K, baies refusées, mitoyen),
  `planCalibration.test.ts`.
- **Écran / rapport** : registre des faces (Viewbox étape 1, bâtiment saisi), plan de fond PDF / image calé sur une
  cote ; rapport FR / EN / DE « registre des faces ».
- **Lot 8** a ajouté les contrôles du fichier de plan (type par le contenu, taille, page existante, image trop
  grande).

## Lot 3 (P0) — bilan traçable, qualification des moteurs — commit 8ae873e

- **Code** : `core/contributions.ts` (termes surfaciques / linéiques / ponctuels, b, signe gardé, double comptage
  exclu), `core/validation.ts` (qualification : rien « validé sur référence » sans rapport de test),
  `ui/thermal/ContributionsTable.tsx`, `report/contribTable.ts`.
- **Tests** : `contributions.test.ts` (essai 21,6 W/K = 0,216 W/m²K, Σ termes = H_T, convergence fRsi).
- **PDF / Excel** : § 8.3 bilan terme par terme, § 10 qualification ; onglet « Bilan détaillé ».
- **Pièce manquante** : EN ISO 10211:2017 annexe C (cas de référence 2D / 3D et tolérances) — sans ce texte, les
  moteurs fv2d / fv3d restent « non validés sur cas de référence ».

## Lot 4 (P0) — composeur commun, sandwich, cas de sol, portée — commit 2fd592b

- **Code** : `core/wallRecipe.ts`, `core/layers.ts`, `ui/thermal/WallComposer.tsx`, `core/genericStudy.ts`
  (cas de sol), `core/migrate.ts` (`MIGRATION_GENERIC_GROUND`), `ui/thermal/WallTrialCard.tsx` (portée).
- **Tests** : `composer.test.ts` (essai U = 1/2,64, lame ventilée, sandwich hors domaine, changement de cas de sol,
  anciennes études relues à l'identique).
- **Changement visible** : λ du sol et b d'un local non chauffé ne sont plus supposés — à saisir avec leur source
  (l'e2e « bâtiment saisi » saisit maintenant λ = 2, essai).
- **Pièce manquante** : texte d'EN ISO 13370 et ses exemples (formules relues sur sources secondaires, « à
  vérifier »).

## Lot 5 (P1) — halls / tentes Spantech — commit 7d62a29

- **Code** : `core/hall.ts` (géométrie un / deux pans, bandes translucides), `core/genericBuilding.ts` et
  `core/genericStudy.ts` (faces `H1:…`, plancher du hall, jonctions égout / rive / faîtage / bords de bandes),
  `ui/thermal/HallsCard.tsx`, `report/genericReport.ts`.
- **Tests** : `hall.test.ts` (16) — recette essai L 20 / portée 10 / flèche 3 / égout 4 : pans 40√34 ≈ 233,24 m²,
  longs pans 160, pignons 110, sol 200 ; bande translucide retirée du pan ; un pan changé laisse l'autre ;
  identités hall / box distinctes dans un projet mixte ; rapport FR / EN / DE.
- **Limites** : égouts et rives calculés avec la coupe « mur ↔ toiture plate » (à vérifier pour une pente) ;
  faîtage et bords de bandes = ψ de catalogue à saisir, sinon donnée manquante (pas de coupe 2D dans l'outil).
- **Données ouvertes** : U des bandes translucides (fiche produit), ψ de faîtage / bandes, constructions réelles
  des halls Spantech (membrane, panneaux) à mettre dans la bibliothèque.

## Lot 6 (P1) — humidité — commit 61ce16a

- **Code** : `core/fRsiCompare.ts`, `core/moisture.ts` (douches, conduit de fumée), `core/layerSheet.ts`
  (plage de sd = pré-étude, limites des méthodes), `ui/thermal/MoistureExtras.tsx`, `report/layersI18n.ts`.
- **Tests** : `moistureLot6.test.ts` (10) — « 0,786 vs seuil 0,794 → sous le seuil, écart −0,008 » ; douche sans eau
  par douche ⇒ humidité non déterminable, bilan énergétique intact ; chauffage à combustion directe ≠ raccordé.
- **Changement visible** : fRsi à trois décimales partout avec l'écart signé.
- **Données ouvertes** : eau dégagée par douche (g, avec source) ; sd des produits réels.

## Lot 7 (P1) — scénarios sur un état figé — commit b3e44b4

- **Code** : `core/scenarios.ts` (`freezeBaseline`, `compareToBaseline`), `core/levers.ts` (plan « moins cher »
  refusé si un prix manque), `core/caps.ts` (`fabricatedCap`, `isMembraneCap`, `fmtCapLength`),
  `core/capsExport.ts`, `report/capPlan.tsx`, `ui/thermal/ThermalPage.tsx` (`BaselineCard`), `ui/thermal/CapsCard.tsx`.
- **Tests** : `scenariosLot7.test.ts` (7) — état figé hors clé de calcul, deux leviers comparés à l'état figé ;
  plan par prix indisponible puis classé quand tous les prix sont saisis ; longueur 0 ⇒ aucune pièce, 0,003 m ⇒ une
  pièce affichée « < 0,01 » ; membrane ⇒ ni code, ni plan, ni bloc SketchUp ; mêmes H_T / U moyen FR / EN / DE et
  Excel. e2e : état figé, classement par prix indisponible, comparaison H_T après le plan.
- **Correction (lot 8)** : figer l'état initial n'efface plus les solutions déjà trouvées.

## Lot 8 (P2) — juridiction et justificatif local — commit d9f9705

- **Code** : `core/jurisdiction.ts` (juridiction, régimes = intitulés « à vérifier », dérogation, besoin annuel
  externe, cantons, `ANNUAL_INPUTS`), `core/externalDossier.ts` (contrôle d'un justificatif tiers),
  `core/fileChecks.ts` (fichier d'étude, plan de fond), `report/jurisdictionI18n.ts`, `ui/thermal/JurisdictionCard.tsx`
  (Viewbox étape 4 Bilan, bâtiment saisi › Résultats), `loading/xlsx/read.ts` (cellules d'erreur marquées).
- **Tests** : `jurisdictionLot8.test.ts` (21) — « besoin de chauffage non calculé » FR / EN / DE ; une demande de
  dérogation ne coche jamais « accordée » (accord = autorité + date + référence) ; canton contradictoire, surfaces
  de référence incompatibles, différences de versions, formules en erreur avec leur cellule, autre affaire ;
  besoin repris seulement d'un justificatif de cette affaire, avec fichier et cellule ; fichier d'étude malsain
  refusé ; plan de fond contrôlé ; rapports Viewbox / bâtiment saisi et Excel. e2e : statuts, dérogation
  demandée → incomplète → accordée, justificatif tiers avec Zürich et #DIV/0!.
- **PDF / Excel** : statut « Procédure réglementaire » détaillé ; § 10 « Procédure réglementaire et justificatif
  local » (lignes, données d'un calcul annuel, justificatifs contrôlés).
- **Hors périmètre (extension distincte)** : calcul annuel du besoin de chauffage, ventilation / infiltrations,
  apports, inertie, confort d'été, systèmes, ECS, horaires. Aucune signature réglementaire.
- **Pièces manquantes** : textes des régimes (SIA 380/1 et procédures cantonales, PEB / EPB des régions, RE2020,
  GEG) — non disponibles dans le dépôt, d'où des intitulés seulement ; format réel des justificatifs tiers
  (Lesosai, autres logiciels) — la lecture repose sur les intitulés usuels, à confirmer sur un vrai fichier.

## Problèmes de code vs présentation du PDF

- **Code** (corrigés dans ces lots) : figer l'état initial effaçait les solutions ; un capot de longueur nulle ou
  une membrane comptait comme pièce à fabriquer ; le plan « moins cher » classait sans tous les prix ; λ du sol et
  b supposés ; fRsi arrondi avant comparaison au seuil.
- **Présentation PDF** (connu, non bloquant) : dans le rapport « bâtiment saisi », les lignes « à vérifier » du
  chapitre 10 sont des textes du moteur restés en français dans les versions EN / DE ; un libellé long peut se
  couper dans une cellule de tableau (« Giebel A » sur deux lignes).
