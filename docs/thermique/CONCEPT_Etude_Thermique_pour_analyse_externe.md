# Concept — Étude thermique VEM (document à donner à une IA externe pour analyse)

> Usage : coller tout ce document dans ChatGPT, puis le « Prompt à donner » de la dernière section.
> Date : 16.12.2026. Auteur du besoin : Amaury Pinchart (Viewbox International / Spantech).

---

## 1. Contexte

**Viewbox / Spantech** conçoit et fabrique des bâtiments modulaires (« Viewbox », « Permabox ») : des boîtes en acier de 5,9 m × 2,5 m (parfois 8,4 m), assemblées côte à côte et empilées (jusqu'à plusieurs niveaux), démontables et réutilisables. Usages : bureaux, vestiaires, showrooms, espaces d'événement, installations temporaires ou semi-permanentes.

**VEM** (ViewBox Event Manager) est l'application interne de gestion de projet (Node/Express + frontend web). Elle contient déjà une sous-application « Plans Viewbox » qui lit un **modèle SketchUp** (export .dae + manifeste) et en tire : plans 2D, étude de structure, liste de chargement.

**L'étude thermique** est un module de plus sur ce même modèle 3D. Elle a été déclenchée par un projet concret : un ensemble de vestiaires à **Berne (Suisse)**, 22 boxes, avec un **objectif client U moyen ≤ 0,20 W/m²K** sur l'enveloppe.

## 2. Objectif du module

Répondre, à partir du modèle 3D (ou d'un bâtiment saisi à la main), à ces questions :

1. Quelle est la valeur **U** (W/m²K) de chaque paroi (murs, toiture, plancher, portes, vitrages) ?
2. Quels sont les **ponts thermiques** (linéiques ψ en W/mK, ponctuels χ en W/K) à chaque jonction (angles, jonction entre boxes, rives de toit, rives de plancher, jonction entre niveaux, pieds, traversées) ?
3. Quel est le **bilan global** : H_T (W/K), U moyen de l'enveloppe, comparé à l'objectif ?
4. Y a-t-il un **risque de moisissure** (surface froide, facteur de température fRsi) ou de **condensation dans les parois** (Glaser) ?
5. **Que changer pour atteindre l'objectif**, au meilleur rapport impact / prix ?
6. Produire un **rapport PDF** (FR/EN/DE), un Excel, des plans de capots à fabriquer, et renvoyer les capots dans SketchUp.

## 3. Principes directeurs (non négociables)

- **Aucun chiffre ne vient de l'IA.** Tout est calculé par du code déterministe et testé. L'IA ne sert qu'à *chercher* des données dans des fiches produits (avec citation vérifiée) ou à *décrire* une paroi en texte ; un humain valide.
- **Chaque valeur matériau a une source et un statut** : `known` (vérifié), `suggested` (« à vérifier », plafonne le verdict à « limite »), `missing` (verdict « incomplet »). Rien n'est inventé : donnée manquante ⇒ question posée, pas valeur supposée.
- **Métal traversant l'isolant ⇒ calcul numérique 2D/3D**, jamais la méthode combinée simplifiée de l'EN ISO 6946.
- Chaque résultat garde sa **formule littérale et sa version avec valeurs** (« CalcRecord »), pour qu'un ingénieur puisse refaire le calcul à la main.
- Verdict : η ≤ 0,95 ok, ≤ 1,00 limite, > 1 non conforme. L'outil est une **pré-étude interne**, pas un justificatif réglementaire.

## 4. Chaîne de calcul (de l'entrée au résultat)

### 4.1 Entrées
- **Mode Viewbox** : topologie issue du modèle 3D (boxes, niveaux, jonctions, angles, portes/vitrages repérés dans la façade, boxes non chauffées, côtés contre un bâtiment voisin).
- **Mode « bâtiment saisi »** (sans SketchUp) : niveaux (contours, hauteurs), parois, baies, colonnes, sol (dalle, vide sanitaire, extérieur) — pour bois, béton, acier léger.
- **Réglages** : type de mur (bibliothèque ou composé couche par couche), pose de la paroi (à fleur de la box, devant les poteaux…), capots par classe de jonction, portes, vitrage, locaux (usage, θ intérieure, HR, personnes, ventilation, chauffage gaz), climat (lieu, θe de calcul, mois par mois), objectif.

### 4.2 Moteurs physiques
- **1D** : U par couches (EN ISO 6946), résistances superficielles, lames d'air, ossature bois (méthode combinée) ou métal (2D obligatoire), correctifs de fixations.
- **2D volumes finis** (maison) : grille rectiligne non uniforme, conditions de Robin, solveur PCG. Sert aux ψ de chaque jonction, aux U équivalents avec ossature, au facteur de température fRsi et au point froid.
- **3D volumes finis** : ponts thermiques ponctuels χ (angles, jonctions entre boxes, jonction entre niveaux, pieds, traversées utilisateur) par différence avec les modèles 2D sur la même grille.
- **Sol** : EN ISO 13370 (dalle sur terre-plein, vide sanitaire, plancher extérieur).
- **Humidité** : point de rosée (Magnus), fRsi minimal par local, **Glaser** (EN ISO 13788) statique et mensuel, hygrovariation des membranes, réserve de séchage, plage de pare-vapeur (sd mini / maxi), humidité intérieure calculée depuis personnes, ventilation et combustion.
- **Climat** : recherche automatique mois par mois (géocodage Nominatim + climatologie NASA POWER), jamais complété à la main sans le dire.

### 4.3 Résultats produits
- U de chaque paroi, ψ/χ par jonction **et par endroit** (poteau de façade, angle, rive haute/basse par côté de box, jonction entre niveaux…), H_T, U moyen, verdict, répartition (Pareto) des pertes par poste.
- « Quelle porte faut-il ? » : U de porte nécessaire pour tenir l'objectif, classe recommandée.
- Moisissure : endroits à risque, avec le local le plus exigeant concerné.
- Questions ouvertes (hypothèses à confirmer, valeurs λ à vérifier sur la source, pare-vapeur sd manquant…), avec réponse directe dans l'écran.

### 4.4 Aide à la décision
- **Capots** (isolants PIR de 40/60 mm autour des poteaux, rives, angles) : l'étude les **place automatiquement endroit par endroit** là où il y a risque de moisissure, puis éventuellement jusqu'à l'objectif U. Par défaut **uniquement par l'intérieur** (la box reste à fleur de l'extérieur) ; par l'extérieur seulement si autorisé.
- **Leviers** classés par impact et par prix (capots, doublage, autre mur, PIR sous plancher, panneau de toiture plus épais, classe de porte, vitrage), recalcul complet à chaque étape, **plan pour atteindre l'objectif** (le plus efficace ou le moins cher).
- **Essayer une autre paroi partout** (ex. « mur bois 140 mm + laine de roche + pare-vapeur + vide technique + MDF »), sans rien modifier tant qu'on n'applique pas.
- **Conseils calculés** sur une paroi composée : « +50 mm d'isolant », « ajouter un pare-vapeur », « ouvrir côté extérieur »…

### 4.5 Sorties
- Rapport PDF FR/EN/DE (synthèse, bases, enveloppe, parois, ponts thermiques avec chaque coupe calculée, humidité/Glaser, couches à mettre en œuvre, capots, bilan, solutions, « non vérifié »), compact ou détaillé.
- Excel (synthèse, parois, ponts, endroits, capots, locaux, couches).
- Plan des capots A3 (par façade/niveau/toiture/plancher) avec codes C1, C2… et métrés.
- Fichier de capots **réimportable dans SketchUp** (extension 1.6.0).
- Tout peut être enregistré dans les fichiers du projet VEM.

## 5. Interface (étapes)

1. Enveloppe & locaux (plan, façades vues de l'extérieur, locaux, climat, côtés contre voisin chauffé / non chauffé)
2. Parois, portes & ponts (type de mur dessiné à l'échelle, composeur de paroi couche par couche, toiture/plancher, pose, couches et humidité, éléments ponctuels)
3. Capots (auto, par endroit, mes capots, formes dessinées)
4. Bilan (chiffres, questions à confirmer, hypothèses confirmées)
5. Solutions (leviers, plan, essai d'une autre paroi)
6. Rapport

Bibliothèque thermique dans Réglages : matériaux/produits (avec source, vérification), parois types, détails 2D éditables.

## 6. Ce qui est validé / ce qui ne l'est pas

**Fait et testé** : moteurs 1D/2D/3D (cas analytiques, rotation/symétrie, convergence de maillage < 1 %), Glaser, rapport multilingue sans restes de français, comparaison avec un précalcul externe sur le cas de Berne (accord sur sol, murs, portes ; écarts documentés sur jonction poteau et toiture).

**Limites connues / à faire** :
- Pas de validation formelle EN ISO 10211 annexe C (cas de référence).
- Pas de **vérification réglementaire du site** (SIA 380/1, OCEn Berne, etc.) : le rapport dit explicitement qu'elle n'est pas faite.
- Valeurs matériaux « génériques » (EN ISO 10456) marquées « à vérifier » ; produits Soudal/Würth sans valeurs (fiches inaccessibles).
- Menuiseries calculées en méthode simplifiée (pas EN ISO 10077-2 numérique).
- Pied de box réel (7-355-014) non encore modélisé exactement ; vide entre niveaux : hypothèse de 80 mm.
- Climat NASA POWER (grille ~50 km) ≠ station météo officielle.
- Pas de calcul hygrothermique dynamique (EN 15026) : seulement signalé quand il est conseillé.
- Question ouverte métier : sur le Viewbox standard, le panneau de toiture est-il posé *sur* ou *entre* les rives ? (ψ de jonction de toit 0,16 vs ≈ 1,1 W/mK selon le cas.)
- Cas Berne : notre U moyen ≈ 0,80 contre 0,51 dans le précalcul, car VEM compte aussi les jonctions de toit et de plancher que le précalcul ignorait.

## 7. Contraintes d'organisation

- Un seul développeur (non technique côté produit) : le résultat doit être compréhensible, chaque écran explique ses valeurs en français simple.
- Doit rester utilisable pour des **clients et bureaux d'étude** : traçabilité des sources et des hypothèses primordiale.
- Outil appelé à servir au-delà de Viewbox (bâtiments saisis à la main).

---

## Prompt à donner à ChatGPT (à coller après le concept ci-dessus)

```
Tu es un ingénieur thermicien du bâtiment senior (enveloppe, ponts thermiques EN ISO 10211 / 14683, EN ISO 6946, 13370, 13788, 10077, SIA 380/1 pour la Suisse) et un architecte logiciel / product manager d'un outil de calcul.

Je te donne le concept d'un module d'étude thermique pour bâtiments modulaires acier (document ci-dessus).

Ta mission :
1. ANALYSE CRITIQUE du concept : points forts, incohérences physiques ou méthodologiques, hypothèses dangereuses, simplifications qui peuvent fausser le résultat (jonctions, boîtes acier, ponts ponctuels, vide entre niveaux, pose à fleur, capots par l'intérieur, Glaser, hygrovariation, climat NASA POWER, etc.).
2. CE QUI MANQUE pour qu'une étude soit défendable devant un bureau d'études ou une autorité (validation EN ISO 10211, justificatif réglementaire suisse/belge/français, menuiseries, étanchéité à l'air, surchauffe estivale, inertie, etc.), classé par priorité (P0 bloquant, P1 important, P2 confort).
3. RISQUES de confiance : où l'utilisateur pourrait croire à tort que le résultat est certifié.
4. AMÉLIORATIONS de l'expérience (workflow, questions posées, lisibilité du rapport, aide à la décision).
5. Un PROMPT DE CHANGEMENTS prêt à donner à un assistant de développement (Claude Code), structuré en lots numérotés, chacun avec : objectif, règle de calcul ou source normative à appliquer, comportement attendu, critères d'acceptation vérifiables (cas de test chiffrés si possible), et risques. Respecte les principes : aucun chiffre ne vient de l'IA, toute valeur a une source et un statut, rien n'est inventé, donnée manquante = question.

Réponds en français. Distingue clairement : faits, interprétations, hypothèses, recommandations. Si une information te manque, pose la question au lieu de la deviner. Cite les normes par leur numéro et indique ce que tu n'as pas pu vérifier.
```
