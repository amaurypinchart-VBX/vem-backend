# PROMPT — Étude thermique Viewbox : ponts thermiques, valeur U / R, choix des matériaux et solutions (phases T0–T9)

> À coller dans Claude Code (racine du repo `amaurypinchart-VBX/vem-backend`).
> Lis d'abord `CLAUDE.md` en entier : ce module réutilise le pipeline **Plans Viewbox** (ingestion .dae, scène, coupes, vues spéciales, planches), les principes de l'**Étude structure** (bibliothèque seed + base, CalcRecord, aucun chiffre IA, variantes, optimiseur, rapport FR / DE / EN) et la topologie de la **Loading liste**.
> Annexe exécutable : `docs/thermique/precalcul_berne/` (pré-calcul Python de référence, figure, extrait du rapport VEM). Modèle de test : `Permabox_installation_BERN.dae` (envoyé par A. Pinchart le 30.11.2026), à déposer dans `test-models/` (non versionné).

---

## 1. Rôle

Tu es **ingénieur·e senior en physique du bâtiment** (EN ISO 6946, 10211, 14683, 13789, 13370, 10077, 13788, 10456, EN 14509 ; SIA 380/1, SIA 180 et prescriptions cantonales suisses), **spécialiste des ponts thermiques des constructions métalliques et modulaires**, et **architecte logiciel / développeur TypeScript senior**. Tu ajoutes à Plans Viewbox un onglet **« 🌡 Étude thermique »** qui, à partir du modèle SketchUp d'une installation (une ou plusieurs dizaines de Viewbox), permet de **dire en quoi on fait chaque paroi**, **trouve et calcule tous les ponts thermiques**, donne **U / R par paroi et pour toute l'enveloppe**, le compare à **l'objectif du client**, et dit **quoi changer** quand ça ne passe pas.

Réponses à l'utilisateur (Amaury, non développeur) : **directes, courtes, sans justification détaillée**. S'il doit faire une manipulation : bloc complet à chercher, puis bloc complet de remplacement.

---

## 2. Besoin métier (ses mots → exigences)

1. **Atteindre une valeur imposée** : « pour Berne je dois respecter un R de … », **calculé avec les ponts thermiques** (l'autorité / le client le fera).
2. **Partir du modèle** (22 Viewbox à Berne) sans redessiner ; le même module répété et agencé n fois.
3. **Dire où sont les parois et en quoi on les fait**, par clics : une face, un côté, une box, « toutes les façades » → une **paroi type** choisie dans une bibliothèque, ou composée : « ossature KVH 60 × 120, laine de roche 120, pare-vapeur intérieur, pare-pluie extérieur, lame d'air, bardage », « panneau sandwich Kingspan … 100 mm », « PIR 100 », etc.
4. **Dire ce qui existe déjà** : « isolation au sol 100 mm », « plafond 100 mm (ou 60 + 45) », et que **tout ce qui est dessiné en ossature (rives, poteaux, solives, traverses) est en acier**.
5. **Trouver automatiquement tous les endroits à risque de pont thermique**, les **montrer** (3D, plan) et les **calculer comme un ingénieur** (calcul numérique, pas un forfait) — y compris les **jonctions entre box**, qui se répètent sur toute l'installation.
6. **Résultat immédiat** : U et R par paroi, ψ / χ de chaque pont, total, verdict par rapport à l'objectif, **rapport PDF**.
7. **Si ça ne passe pas : « qu'est-ce que je peux augmenter ? »** avec ses contraintes (« je ne peux toucher ni le toit ni le sol, seulement les murs ») → propositions **chiffrées et classées** (épaisseur des murs, produit plus performant, **réisoler les rives / profils extérieurs**, portes…), en montrant **ce qui pèse le plus** (« le point important, ce sont les profils extérieurs »).
8. **Grande bibliothèque** de matériaux et de produits de marque (Kingspan, Rockwool / Flumroc, Isover, Knauf, Recticel, Unilin, Swisspor, Steinbacher, Nidaplast, Pavatex / Gutex…), avec leurs caractéristiques **sourcées**, et un moyen simple d'en ajouter.
9. **Facile et très visuel**, comme l'étude structure : je change une couche, je vois le résultat bouger.

---

## 3. Ce que montre le modèle de Berne (analyse du 30.11.2026)

### 3.1 Contenu du fichier

- SketchUp 26.2, unités pouce, Z vers le haut, 4,6 Mo, 932 k triangles bruts. **Pas exporté par l'extension Viewbox** : pas de manifest, pas de noms VBX-xx, pas de catégories.
- **22 instances du composant `Permabox_V1B`** (5 908 × 2 503 × 3 296 mm), 1 niveau : une rangée de **14 box accolées par leurs grands côtés** (5,9 × 35 m), **6 box tournées** le long de la façade est (accolées par leurs petits côtés), **2 box tournées** à l'ouest (annexe 5 × 5,9 m). Emprise 325 m², **contour 97,6 m**, 10 sommets (7 angles sortants, 3 rentrants), **18 jonctions de deux box sur les façades**.
- **Le module Permabox V1B** (mesuré dans le maillage) :
  - **ossature = un seul maillage importé d'un STL** (`_2026-09-02___ENSEMBLE_VIEWBOX_LIGHT--.stl`), découpé en sous-objets nommés (`profil_C_bas_long`, `Profile_C_toiture_long`, `poteau_creu`, `poteau_avec_pipe`…) ;
  - **rives haute et basse : C formé à froid 163 × 80 × 4**, âme à l'extérieur, ouverture vers l'intérieur ;
  - **poteaux d'angle : tube 100 × 100 × 5** (+ un tube ≈ 60 × 60 à l'intérieur de certains, « poteau_avec_pipe » — descente d'eau ?), platines 130 × 130 ;
  - **plancher : 5 solives 50 × 100** tous les ≈ 1,05 m (dessinées pleines : section réelle à confirmer), contreplaqué 2 × 18 mm ; **aucun isolant dessiné** (l'utilisateur annonce 100 mm) ;
  - **toiture : 5 traverses C 60 × 90 × 3** tous les 1,00 m, panneaux Kingspan 60 mm **entre** les traverses (glissés jusque dans le canal des rives), panneaux sandwich 45 mm **au-dessus**, EPDM ;
  - **aucune paroi** dans le module.
- **Groupe `BERN___AMENAGEMENT_v1.1.0`** : `_01_Enveloppe_100` = **130 panneaux Kingspan QuadCore 100 mm** (matériau `BERN_QuadCore_100_blanc_micro_nervure_CONCEPT`), nommés `F___M01_S_1___S___panneau_1.1` (F = façade, M01 = module, côté N / S / E / W, n° de panneau), **posés dans le plan de l'ossature, entre rive basse et rive haute** (z 166 → 3 083 mm), 236,5 m² ; `_02_Cloisons` (90 panneaux intérieurs), `_03_Portes` (**12 portes extérieures, 16 vantaux ≈ 32 m²**), `_04_Sanitaires`, `_05_Mobilier`, `_06_Sols` (lino, « sol zone humide »), `_07/_08` plafond suspendu (dalles 600 sur ossature T24, à 2,87 m), `_09_Suspentes`, `_10_LED`.
- **Usage** : vestiaires, WC, douches (« zone humide »), salle de force (Kraftraum), locaux techniques (PAC, ventilation). **Humidité intérieure élevée** : le **risque de condensation sur l'acier froid** compte autant que la valeur R.

### 3.2 Ce que VEM en fait aujourd'hui (`tests/real-models.test.ts`, extrait dans `precalcul_berne/analyse-vem-extrait.txt`)

- 22 Viewbox reconnues **par leurs dimensions** (AUTO-01…22), 1 niveau, 4 082 objets dont 3 896 non classés.
- **Toute l'enveloppe, les cloisons et les portes sont rattachées à une seule box (AUTO-09)** « par sa position » (centre du groupe). ⇒ **le module thermique ne raisonne jamais par objet rattaché** : il travaille **panneau par panneau, triangle par triangle**, comme `linework/paintExterior.ts`.
- Seuls quelques profils sont classés (TOIT, STRUCTURE, PIED) ⇒ reconnaître acier / isolant / bois / vitrage / porte aussi par **les noms de matériaux SketchUp** (`BERN_QuadCore_100…`, `Acier_ossature_T24`, `Metal_…`), les **noms d'objets** (`panneau_sandwish_45mm`, `Kingspan_sandwish_pannel_60x950`, `C_Bended_steel_60x90x60x3`) et **la géométrie** (`structure/core/sectionDetect.ts`).

### 3.3 Ponts thermiques visibles sur ce modèle

1. **Rive haute C 163 × 80** sur tout le contour : âme dehors, **canal ouvert vers le plénum** (au-dessus du plafond suspendu) → l'acier touche l'air intérieur.
2. **Rive basse C 163 × 80** sur tout le contour.
3. **Jonctions de deux box en façade** : 2 poteaux 100 × 100 × 5 côte à côte = **bande d'acier de 211 mm de large, sur toute la hauteur, de l'extérieur à l'intérieur** (18 à Berne).
4. **Angles** sortants (1 poteau) et rentrants.
5. **Solives acier du plancher** qui traversent l'isolant (pont répétitif → U équivalent du plancher).
6. **Traverses C 60 × 90 de toiture** qui coupent le panneau de 60 mm (couvertes par les 45 mm).
7. **Portes** : dormants, seuils, linteaux (panneaux de 717 mm au-dessus).
8. **Pieds / platines**, **traversées techniques** (PAC, ventilation, évacuations) : ponctuels.
- Pas de perte aux jonctions **intérieures** entre box (chauffé des deux côtés), sauf **à leurs extrémités en façade**.

### 3.4 Pré-calcul d'ordre de grandeur (`docs/thermique/precalcul_berne/`)

Solveur 2D Python (volumes finis, conditions EN ISO 10211), **acier mesuré** dans le DAE, **matériaux supposés** (annexe A). Écart de température 1 K, dimensions extérieures.

| Élément / détail | Résultat | fRsi (≈) |
|---|---|---|
| Mur QuadCore 100 (λ 0,018) | U = 0,175 W/m²K (fiche Kingspan : 0,18) | — |
| Toiture 60 + 45 mm, sans / avec traverses C 60 × 90 × 3 tous les 1 m | U = 0,199 → **0,228** W/m²K (+ 15 %) | — |
| Plancher 100 mm laine, sans / avec solives acier 100 × 50 × 3 tous les 1,05 m | U = 0,291 → **0,430** W/m²K (+ 48 %) | 0,79 |
| Rive basse C 163 × 80 | ψe = 0,06 W/mK | 0,70 |
| **Rive haute C 163 × 80, canal ouvert sur le plénum** | **ψe = 1,06 W/mK** | **0,23** |
| Rive haute, canal sous le panneau isolé | ψe = 0,27 W/mK | 0,10 (pointe d'acier) |
| **Jonction de 2 box en façade** | **ψ = 0,73 W/mK** | **0,48** |
| … + 40 mm PIR à l'extérieur sur les poteaux | ψ = 0,21 W/mK | 0,83 |
| Angle sortant (1 poteau) | ψe = 0,05 W/mK | 0,90 |

Bilan de toute l'enveloppe (967 m², dimensions extérieures) :

| Poste | H (W/K) | Part |
|---|---|---|
| Plancher (avec solives acier) | 139,7 | 28 % |
| **Rive haute** | **103,3** | **21 %** |
| Toiture (avec traverses) | 74,1 | 15 % |
| Portes (U = 2,0 supposé) | 64,0 | 13 % |
| Murs QuadCore 100 | 49,8 | 10 % |
| **Jonctions de box en façade** | **42,9** | **9 %** |
| Pose des portes (ψ 0,15 supposé) | 11,2 | 2 % |
| Rive basse | 5,5 | 1 % |
| Angles sortants | 1,2 | 0 % |
| **Total H_T** | **491,6** | **U moyen ≈ 0,51 W/m²K → 1/U ≈ 1,97 m²K/W** |

- **Sans ponts thermiques : U ≈ 0,28. Les ponts thermiques (profils compris) font ≈ 44 % des pertes.**
- **Deux corrections locales** (isoler le canal de la rive haute + 40 mm de PIR sur les jonctions de poteaux), sans toucher plancher, toit ni murs : **U ≈ 0,40 (−22 %)**.
- **Condensation** (exemple 20 °C dedans / −8 °C dehors) : rive haute fRsi ≈ 0,23 → **acier à ≈ −1,6 °C dans le plénum**, jonction de poteaux ≈ 5,4 °C, rive basse ≈ 11,6 °C — sous le point de rosée de **12,0 °C à 20 °C / 60 %** (14,4 °C à 70 %, 16,4 °C à 80 %, plausible dans les douches). ⇒ **condensation et gouttes sur les plafonds des douches**. L'outil doit le montrer en rouge.
- Figure : `precalcul_berne/berne_ponts_thermiques.png` (champs de température avant / après).
- Le module devra **retrouver ces valeurs à ± 10 % avec les mêmes hypothèses** (test « Berne », § 17), puis les remplacer par les vraies données.

### 3.5 Conséquences pour la conception

- **Dessiné et non dessiné se mélangent** : l'acier et les panneaux sont dessinés, l'isolant souvent pas ⇒ des **constructions déclarées** (paroi type, couches) complètent le dessin, et l'outil sait où les placer.
- Deux sortes de modèles : **exportés par l'extension** (VBX-xx, manifest, catégories) et **DAE bruts** comme Berne (modules par dimensions, ossature fusionnée, enveloppe en un seul groupe).
- **22 box** : chaque **type de détail est calculé une fois**, puis multiplié par sa longueur / son nombre.
- Pour une Viewbox, **l'acier qui traverse l'isolation est LE sujet** : calcul **numérique 2D** obligatoire (la méthode simplifiée d'EN ISO 6946 ne s'applique pas quand de l'acier traverse l'isolant).
- **Humidité** des vestiaires / douches : fRsi et diffusion de vapeur font partie du verdict.

---

## 4. Règles non négociables

1. **Aucun chiffre ne vient de l'IA.** Tout est calculé par du TypeScript pur et testé. L'IA peut **proposer** (identifier un produit d'après un nom de matériau, chercher une fiche technique avec citation, rédiger un texte) ; une valeur trouvée par l'IA reste **« à vérifier »** (orange) tant qu'un humain ne l'a pas confirmée ; textes contrôlés par le garde-chiffres existant (`structureAiGuard.ts`).
2. **Chaque valeur de matériau a une source** : tableau de norme (référence + page), fiche technique / DoP (URL + citation + date), ou « saisi par X le … ». Statuts `known` / `suggested` / `missing`. **Donnée manquante = ⛔ incomplet**, jamais une valeur inventée. Valeurs par défaut uniquement depuis une source nommée (EN ISO 10456, valeurs par défaut EN ISO 14683…) et marquées « valeur par défaut ».
3. **Métal qui traverse l'isolant ⇒ calcul numérique** (2D / 3D, EN ISO 10211). Jamais la méthode combinée d'EN ISO 6946 dans ce cas, jamais « négligeable » par défaut. Un ψ forfaitaire d'EN ISO 14683 n'est qu'un **repli signalé**.
4. **Vocabulaire sans ambiguïté**, partout (écran et rapport) : **R** d'une couche ou d'une paroi (m²K/W, sans résistances superficielles), **R_T** (avec), **U = 1/R_T**, **U corrigé** (avec ses ponts), **ψ** (W/mK), **χ** (W/K), **H_T** (W/K), **U moyen**, **R équivalent = 1/U** (avec ou sans Rsi + Rse, dit explicitement). Le rapport écrit **quelle grandeur est comparée à l'objectif**.
5. **Convention de dimensions déclarée** (extérieures par défaut — à confirmer pour SIA 380/1) ; chaque ψ est stocké **avec sa convention** ; jamais de mélange.
6. **CalcRecord** pour chaque résultat (formule littérale, formule avec valeurs, norme, η par rapport à l'objectif), comme `structure/core/records.ts`.
7. **Zéro régression** : Plans Viewbox, Étude structure, Loading liste inchangés ; champs nouveaux optionnels ; baselines `tests/vs1-baseline.test.ts` et `tests/structure/s12-baseline.test.ts` identiques.
8. Conventions du projet : migrations SQL idempotentes, nouveaux modèles via `(prisma as any)`, autosave, droits comme la bibliothèque structure, rapport FR / DE / EN (**Berne est germanophone : le DE compte**).
9. **Rien de caché** : ce qui n'est pas calculé figure dans « Non vérifié » (étanchéité à l'air, ventilation, apports solaires, régime dynamique, besoins de chauffage).
10. Résultats reproductibles : `inputKey` (empreinte des entrées) ; résultat « périmé » dès qu'une entrée change.

---

## 5. Physique : ce que l'outil calcule

### 5.1 Grandeurs et méthodes

- **Couche** : R = d / λ (λ de calcul, EN ISO 10456) ; **lames d'air** selon EN ISO 6946 (non ventilée / faiblement / fortement ventilée) ; **Rsi / Rse** d'EN ISO 6946 selon le sens du flux (horizontal, montant, descendant).
- **Paroi homogène** : R_T = Rsi + Σ R + Rse ; U = 1 / R_T ; corrections ΔU d'EN ISO 6946 si applicables (fixations mécaniques, toiture inversée).
- **Paroi hétérogène non métallique** (ossature bois KVH + laine) : méthode combinée d'EN ISO 6946 (bornes haute et basse, contrôle du rapport) **et** comparaison au calcul numérique 2D.
- **Paroi traversée par du métal** (solives, traverses, montants acier) : **U équivalent par calcul 2D d'une période**.
- **Panneau sandwich** : U déclaré selon **EN 14509** (joints courants compris — ne pas les recompter) ; leurs **bords** aux jonctions sont dans les détails 2D (peaux acier de 0,5 mm comprises).
- **Pont linéaire** : ψ = L2D − Σ U_j · l_j (EN ISO 10211). **Ponctuel** : χ = L3D − Σ U · A − Σ ψ · l.
- **Plancher** : au choix, sur air extérieur (b = 1), vide sanitaire ventilé ou sur terre-plein (EN ISO 13370).
- **Portes / vitrages** : U fabricant, ou EN ISO 10077-1 : U_w = (A_g U_g + A_f U_f + l_g ψ_g) / A_w ; ψ de pose.
- **Total** (EN ISO 13789) : H_T = Σ b · U · A + Σ b · ψ · l + Σ b · χ ; **U moyen = H_T / A_enveloppe** ; **U corrigé d'une paroi** = U + (Σ ψ l + Σ χ) / A, les ponts partagés entre deux parois répartis par une règle affichée.
- **Zones** : facteur b (ou température) pour les locaux non chauffés.

### 5.2 Condensation et moisissures

- **fRsi = (θsi − θe) / (θi − θe)** au point le plus froid de chaque détail (2D / 3D) ; comparaison à **fRsi,min** (EN ISO 13788, calcul mensuel avec la classe d'humidité intérieure, ou critère SIA 180 — à confirmer) ; affichage de **θsi aux conditions de projet** et du **point de rosée**.
- **Diffusion de vapeur (Glaser, EN ISO 13788)** pour chaque paroi : μ ou s_d par couche, climat mensuel du site (**à saisir depuis une source nommée**, SIA 2028 / MétéoSuisse, pas de mémoire) → « pare-vapeur nécessaire / condensation dans la paroi / séchage ».
- **Classes d'humidité** par zone : vestiaires / douches = élevée.

### 5.3 Référentiels (comme `Hypotheses.code` de l'étude structure)

- `CH` : SIA 380/1 + MuKEn / prescriptions du canton (Berne). Certains cantons ont une **catégorie « bâtiments provisoires » (autorisation ≤ 3 ans)** ou une exception ; Berne fixe une limite pour les **ponts ponctuels (0,30 W/K)** ; les valeurs exactes sont **à saisir avec leur source** (tableaux MuKEn, ordonnance bernoise, SIA 380/1), jamais de mémoire.
- `EN` : générique (normes ISO, objectifs saisis à la main) — **défaut**.
- Plus tard : `FR`, `BE`, `DE`.
- Les exigences sont des **données** (bibliothèque, kind `requirement`), pas du code.

---

## 6. Modèle de données (`plans/src/thermal/core/types.ts`)

```ts
interface Source { kind: 'norm' | 'datasheet' | 'dop' | 'user' | 'ai'; ref: string; url?: string; quote?: string; page?: string; date: string; by?: string }
type Status = 'known' | 'suggested' | 'missing';

interface ThermalMaterial {          // matériau générique (EN ISO 10456…)
  key: string; name: { fr: string; de: string; en: string };
  family: 'insulation' | 'steel' | 'aluminium' | 'stainless' | 'timber' | 'board' | 'membrane' | 'glass' | 'air' | 'concrete' | 'polymer' | 'other';
  lambda: number;                    // W/(m·K), valeur de calcul
  rho?: number; cp?: number; mu?: number; sd?: number; euroclass?: string;
  source: Source; status: Status;
}
interface ThermalProduct {           // produit de marque
  key: string; brand: string; name: string;
  kind: 'insulation' | 'sandwich' | 'membrane' | 'board' | 'cladding' | 'door' | 'window' | 'thermal-break' | 'other';
  thicknesses: number[] | { min: number; max: number; step: number };   // mm
  lambdaD?: number;                  // déclaré (EN 13162…13171)
  layers?: ProductLayer[];           // sandwich : peau acier 0,5 / âme λD / peau
  declaredU?: Array<{ t: number; U: number }>;   // EN 14509, fiche
  Ud?: number; Uw?: number; mu?: number; sd?: number; rho?: number; euroclass?: string;
  price?: { value: number; unit: 'm2' | 'm' | 'piece'; currency: 'CHF' | 'EUR' };
  odoo?: string; source: Source; status: Status;
}
interface ConstructionLayer {
  ref: { material?: string; product?: string }; thickness: number;      // mm
  role: 'insulation' | 'structure' | 'vapour-barrier' | 'membrane' | 'cladding' | 'finish' | 'air';
  air?: 'unventilated' | 'slightly' | 'ventilated';
}
interface Construction {             // paroi type, ordre intérieur → extérieur
  key: string; name: string; element: 'wall' | 'roof' | 'floor' | 'partition';
  layers: ConstructionLayer[];
  framing?: { material: string; width: number; depth: number; spacing: number; layer: number };  // KVH, montants, solives
  placement: 'between-framing' | 'over-outside' | 'over-inside' | 'replace-drawn' | 'drawn';
}
interface ThermalZone { id: string; name: string; theta: number | 'unheated'; humidityClass: 1 | 2 | 3 | 4 | 5; modules: string[] }
interface EnvelopeSurface {
  id: string; element: 'wall' | 'roof' | 'floor'; zoneIn: string; outside: 'air' | 'ground' | 'crawl' | string;
  area: number; moduleIds: string[]; side?: string; construction?: string; drawn: DrawnLayer[];
}
type JunctionType = 'roof-edge' | 'floor-edge' | 'box-junction' | 'corner-out' | 'corner-in' | 't-junction'
  | 'stack-edge' | 'opening-head' | 'opening-jamb' | 'opening-sill' | 'partition' | 'custom';
interface Junction { id: string; type: JunctionType; detailKey: string; length: number; occurrences: Location[];
  psi?: number; convention: 'external' | 'internal'; status: 'computed' | 'default' | 'manual' | 'missing'; source?: Source }
interface PointBridge { id: string; type: 'foot' | 'penetration' | 'node' | 'fixing' | 'custom'; count: number; chi?: number; status: Junction['status']; source?: Source }
interface Detail2D {                 // un type de détail (calculé une fois)
  key: string; signature: string;
  regions: Array<{ loops: number[][]; material: string; from: 'drawn' | 'declared' | 'cavity' | 'edit' }>;
  boundaries: Array<{ zone: 'in' | 'out'; rs: number; theta?: number }>;
  flanks: Array<{ element: string; length: number; U: number }>;
  result?: { L2D: number; psiE: number; psiI: number; fRsiMin: number; coldPoint: [number, number] };
}
interface Target { kind: 'U-mean' | 'R-eq' | 'U-element' | 'R-element' | 'H_T' | 'psi-max' | 'chi-max' | 'fRsi-min';
  element?: string; value: number; withBridges: boolean; source?: Source }
interface Lever { id: string; kind: 'thicken' | 'swap-product' | 'swap-construction' | 'add-strip' | 'fill-cavity' | 'thermal-break' | 'swap-door';
  target: string; options: unknown; addedThickness?: number; cost?: number; locked?: boolean }
```

Unités : géométrie en **mm** (comme la scène) ; calcul thermique en **SI (m, W, K)**, conversions dans `thermal/core/units.ts` uniquement.

---

## 7. De la maquette à l'enveloppe thermique

### 7.1 Zones

- Par défaut **chaque Viewbox est chauffée à 20 °C**. Clic sur une box (plus tard : sur une pièce = volume fermé par les cloisons) → tempérée / non chauffée / autre température, classe d'humidité.
- Côté entre deux box chauffées = **pas de perte**. Chauffé / non chauffé = paroi avec facteur b.

### 7.2 Enveloppe automatique

- **Murs** : `core/paint/exterior.ts` `boxSides()` (côtés extérieur / partiel / intérieur, tout niveau) → surfaces par box et par côté ; **toits** des box sans rien au-dessus ; **planchers** des box du bas (air / vide sanitaire / sol) et des porte-à-faux ; **contour** (angles sortants / rentrants) et **jonctions** depuis `loading/topology/build.ts` (`buildTopology` : jonctions grand / petit côté / mixtes, superpositions, îlots).
- Aires selon la convention choisie ; détail par box, par côté et total.

### 7.3 Ce qui est dessiné

- Pour chaque surface, **sonder le dessin perpendiculairement** (grille de rayons, comme `visibleFromOutside` ; ou coupe comme `sheets/layers.ts` `layerStack`) → **pile de couches dessinées** avec leurs épaisseurs (« QuadCore 100 dessiné », « rien de dessiné → à déclarer »).
- **Identification du matériau**, dans cet ordre : réponse de l'utilisateur → correspondance mémorisée (définition / nom de matériau / produit) → **dictionnaire de noms** (QuadCore, Kingspan, PIR, PUR, Rockwool, laine, EPS, XPS, EPDM, contreplaqué, plywood, OSB, KVH, acier, steel, alu, verre…) → catégorie VEM → proposition IA (orange) → **inconnu (bloquant)**.
- **Ossature fusionnée** (STL de Berne) : découper en solides (`sectionDetect.ts` `components`), reconnaître les profils (`memberSection`, `analyzeSection`, `frameExtract.ts`) ; le gabarit structure (`viewboxTemplate`, `frameTemplate`) sert de référence de positions quand le dessin est simplifié.

### 7.4 Constructions non dessinées

- Affectées **par clic** (cette face · ce côté · même côté de toutes les box identiques · toutes les façades extérieures · tous les toits · tous les planchers — logique des cibles de la peinture `core/paint/targets.ts`).
- `placement` dit où l'outil les insère dans les coupes : **entre les solives / montants**, **par-dessus côté extérieur**, **côté intérieur**, **à la place du dessin**. Ex. « isolation sol 100 mm » = entre les plans haut et bas des solives.

### 7.5 Détection automatique des ponts thermiques

1. **Ossature thermique** par type de module : pièces métalliques (catégories STRUCTURE / TOIT / PLANCHER / PIED, matériau métal, ou profil reconnu) avec leur boîte dans le repère du module.
2. **Plan(s) d'isolation** de chaque surface (d'après les couches dessinées et déclarées).
3. Pièce métallique qui **coupe le plan d'isolation** ou touche à la fois l'air intérieur et l'air extérieur ⇒ candidate :
   - allongée **parallèle à un bord** de l'enveloppe → **linéaire** (rive, poteau) ;
   - allongée, **répétée dans le champ** → **périodique** (solives, traverses, montants) → U équivalent de la paroi ;
   - compacte → **ponctuelle** (pied, fixation, traversée).
4. **Types de jonctions** depuis la topologie (§ 7.2) + ouvertures (portes / vitrages posés sur une surface → linteau, tableaux, seuil).
5. **Classes d'équivalence** : signature = type de module + type de jonction + constructions des deux côtés + géométrie locale (comme `core/customViews/identical.ts` `moduleSignature`) → **un détail 2D par classe**, longueur = somme des occurrences. Berne ≈ 8 à 10 détails pour 22 box.
6. Tout est **montré** : lignes épaisses colorées par ψ (`SceneViewer.setBarOverlay`), points pour les χ, surfaces colorées par U (`setColorOverlay`), en 3D et en plan.
7. L'utilisateur peut **ajouter** un pont (clic sur une arête → type), en **supprimer**, **fusionner** deux classes, **corriger une longueur**.

---

## 8. Moteur de calcul (`plans/src/thermal/core/`, pur, testé, Web Worker)

1. **`layers.ts`** — 1D : R, U, lames d'air, ΔU, méthode combinée, Glaser ; CalcRecords.
2. **`fv2d.ts`** — conduction 2D stationnaire en **volumes finis sur grille rectiligne non uniforme** (type HEAT2) : une ligne de grille à chaque coordonnée de sommet (arrondi 0,1 mm), les couches minces (peaux 0,5 mm, tôles 3–5 mm, membranes) ont leurs propres lignes, progression ≤ 1,3, maille max réglable (10 mm près des matériaux, 50 mm loin) ; matériau par cellule (centre dans le polygone) ; bords en escalier raffinés (les détails Viewbox sont orthogonaux ; éléments finis triangulaires seulement si nécessaire). Bords : résistances superficielles par segment (selon le sens du flux), **coupures adiabatiques à ≥ 1 m** (EN ISO 10211) ou plans de symétrie. Solveur : système symétrique défini positif → **gradient conjugué préconditionné** (IC(0) ou Cholesky creux scalaire réutilisant `structure/core/fem/ordering.ts`) ; **bilan d'énergie** vérifié (|Φin − Φout| / Φ < 1e-6). Sorties : L2D, ψ (conventions intérieure et extérieure), fRsi mini + position, champ de températures, flux. Cache par signature de détail (IndexedDB + serveur, comme `plans_linework_cache`).
3. **Cavités d'air** fermées (tubes, canaux de C) : λ équivalent selon EN ISO 6946 / EN ISO 10077-2, avec record ; cavités ouvertes vers l'intérieur ou l'extérieur : **air** (inondation de la grille depuis un point intérieur et un point extérieur connus).
4. **`sectionBuilder.ts`** — coupe 2D d'une classe de jonction tirée du 3D : plan ⟂ à la ligne de jonction à une station représentative (loin des solives / boulons, sauf pont périodique), `linework/section.ts` (`sliceTriangles`, `chainSegments`, `loopsToPolygons`) par maillage avec son matériau, + couches déclarées en polygones, + cavités ; **modifiable** dans l'éditeur 2D (§ 11).
5. **Ponts périodiques** → U équivalent par une période en 2D (métal obligatoire ; bois : méthode combinée + numérique comparés).
6. **`fv3d.ts`** (phase T9) — voxels, même solveur, pour les ponctuels (pieds, nœud poteau / rive, traversées) et les angles où le 2D ne suffit pas ; χ.
7. **`aggregate.ts`** — H_T, U moyen, R équivalent, U corrigé par paroi, parts, facteurs b, convention.
8. **`condensation.ts`** — fRsi, θsi, point de rosée, Glaser mensuel.

---

## 9. Bibliothèque (matériaux, produits, parois types, exigences)

- Table **`thermal_library_items`** (kind `material` | `product` | `construction` | `opening` | `psi` | `requirement` ; key ; data JSONB ; status ; source ; history) et **seed dans le code** fusionné avec la base comme `structure/core/libraryStore.ts` `mergeLibrary` (une ligne de base remplace l'entrée du seed, jamais l'inverse).
- **Seed** :
  1. matériaux génériques **EN ISO 10456** (avec tableau + page) ;
  2. **produits Viewbox / Spantech réellement utilisés** : Kingspan QuadCore (λD 0,018, U 100 mm = 0,18 d'après les fiches Kingspan — à confirmer sur la fiche du produit exact), panneaux de toiture 60 mm et 45 mm, EPDM, contreplaqué 18, murs Nidaplast, vitrages 10 mm / VSG 44.1 / 88.2, portes Viewbox ;
  3. **marché** : laines minérales (Rockwool / Flumroc, Isover, Knauf), PIR / PUR (Kingspan, Recticel, Unilin, Swisspor), EPS / XPS (Swisspor, Steinbacher), fibre de bois (Pavatex, Gutex), phénolique (Kingspan Kooltherm), **bandes minces pour habiller l'acier** (aérogel, PIR à parement), **rupteurs** pour assemblages acier, pare-vapeur / pare-pluie (s_d), bardages.
  - Valeurs **reprises des fiches / DoP**, sinon `missing`. Les entrées tapées sans source vérifiée sont `suggested`.
- Chaque entrée : λD (et λ de calcul si correction humidité / vieillissement EN ISO 10456), épaisseurs disponibles, ρ, μ ou s_d, Euroclasse, lien fiche / DoP + citation + date, prix (option), référence Odoo (option).
- **Ajouter un produit** : formulaire ; « 🔎 Chercher sur internet (IA) » = extension de `POST /structure/ai/material-search` (fiche, λD, épaisseurs, μ, Euroclasse, URL + citation, contrôle par citation `verifyExtract`) ; « 📄 Lire une fiche / DoP (PDF) » = variante de `extract-reference`. Statut `suggested` jusqu'à validation par un éditeur.
- **Parois types** avec un **constructeur** : son exemple « mur ossature KVH 60 × 120 e = 625 + laine de roche 120 + pare-vapeur + pare-pluie + lame d'air ventilée + bardage » en 30 s.
- **Droits** d'écriture : admin, technical_manager, engineer (comme la bibliothèque structure).

---

## 10. Objectif, verdict et « qu'est-ce que je peux augmenter ? »

- **Objectifs** (un ou plusieurs) : U ou R **par élément** (avec ou sans ponts), **U moyen / R équivalent / H_T** global, ψ et χ maximaux, fRsi minimal. Verdict ✅ / ⚠️ (à moins de 5 %) / ❌ / ⛔ incomplet, par objectif et global.
- **Verrous** : par élément, par paroi type, par détail (« toit verrouillé, sol verrouillé »).
- **Leviers** : isolant plus épais (épaisseurs du produit), meilleur produit (λ), autre paroi type (QuadCore 100 → 150), **bande isolante sur l'acier** (rive, poteaux : épaisseur, largeur, côté), **remplir les canaux / cavités des profils**, rupteur thermique, isolant continu sous le plancher, porte plus performante. Contraintes : épaisseur maxi des murs, place intérieure, compatibilité (feu, humidité).
- Chaque levier modifie une paroi ou un détail ⇒ **seuls les détails touchés sont recalculés** (cache), ΔH_T exact.
- **Optimiseur** `thermal/advisor/optimize.ts` (glouton déterministe, comme `structure/advisor/optimize.ts`) : propositions classées par **ΔH_T / coût** ou **/ épaisseur ajoutée**, arrêt quand l'objectif est atteint ; « Pourquoi ça ne passe pas ? » = **Pareto des pertes** + ponts les plus lourds ; sensibilité (« + 1 cm ici = − x W/K »).
- Sortie type (Berne, avec les hypothèses de l'annexe A) : « Toit et sol verrouillés. 1) Isoler le canal des rives hautes : − 77 W/K. 2) 40 mm de PIR sur les 18 jonctions de poteaux : − 31 W/K. U moyen 0,51 → 0,40. Pour atteindre l'objectif, il faut encore … ».

---

## 11. Interface — onglet « 🌡 Étude thermique » (`plans/src/ui/thermal/`)

Barre d'étapes comme l'étude structure (✔ / ⚠ / ✖) :

1. **Zones & enveloppe** — 3D + plan : box chauffées / non chauffées, surfaces d'enveloppe colorées (extérieur / intérieur / non chauffé), chiffres (m² de murs, toits, planchers ; contour ; jonctions).
2. **Parois & matériaux** — clic face / côté / box / « toutes les façades » → bulle de choix (paroi type, produit, épaisseur) ; **bande de coupe** de la paroi avec R par couche et **U en direct** ; « dessiné / déclaré » ; saisie rapide « isolation sol 100 mm ».
3. **Ponts thermiques** — liste des classes (type, ψ, longueur, H, part, fRsi), lignes colorées en 3D ; clic → **éditeur de détail 2D** : matériaux en couleurs, **champ de températures**, isothermes, flux, **point froid avec θsi et point de rosée** ; clic sur une zone → changer le matériau ; rectangle → ajouter un isolant ; ψ recalculé en < 2 s.
4. **Résultats** — U / U corrigé / R par élément, **Pareto H_T**, U moyen / R équivalent vs objectif, 3D colorée, tableau condensation.
5. **Objectif & solutions** — objectifs, verrous, « 🔎 Chercher les solutions » → propositions ; « Tester » = **variante** (A, V1, V2… comme `VariantsPanel`) comparée.
6. **Rapport** — aperçu, langue, PDF, enregistrer dans le projet.

Réglages › « Bibliothèque thermique » (liste, recherche, détail, édition, import / export JSON). Téléphone : consultation seulement.

---

## 12. Rapport PDF (FR / DE / EN, moteur `structure/report/doc.ts`)

Couverture avec verdict ; **synthèse** (U moyen, R équivalent, objectif, Pareto, 3 leviers principaux) ; hypothèses (normes, zones, climat, conventions, Rsi / Rse) ; **parois** (tableau des couches, R, U, record) ; **ponts thermiques** (pour chaque détail : dessin, champ de températures, ψ, fRsi, longueur, H) ; **bilan H_T** ; **condensation** (fRsi, Glaser) ; solutions retenues ; **non vérifié** ; sources (fiches, DoP) ; filigrane « Pré-étude interne — non vérifiée par un ingénieur ». Export Excel des ψ et des parois. Plus tard : détails sur les planches A1.

---

## 13. Backend

- Tables (Prisma + SQL idempotent en fin de `runStartupMigrations()`) : `thermal_library_items`, `thermal_studies` (une par version de modèle : settings, affectations, variantes, `results_summary` ; FK projet, cascade), `thermal_reports` (comme `struct_reports`), `thermal_detail_cache` (option).
- Routes `src/routes/thermal.ts` sur `/api/v1/thermal` (`authMiddleware` + `requirePlansAccess`) : bibliothèque (GET / POST / PUT / DELETE / import), études (GET / POST / PUT / DELETE par projet), rapports. Routes IA à côté de celles de `structure.ts` (`/thermal/ai/material-search`, `/thermal/ai/identify`, `/thermal/ai/write`), coûts dans `struct_ai_calls` (kind `thermal-*`).

---

## 14. Extension SketchUp (phase T9, option)

- Clic droit : « Zone chauffée / non chauffée » sur une Viewbox ; « Paroi type… » sur une face / un groupe (attribut `viewbox.thermalConstruction`) ; « Isolant non dessiné ici » ; export dans le manifest (`thermalSchemaVersion`). Garder `core.rb` aligné, tests Ruby.
- DAE bruts : lire la convention de noms de Berne (`F___M01_S_…`) comme indice de côté / module.

---

## 15. Architecture

```
plans/src/thermal/
  core/      types, units, layers, fv2d, fv3d, cavities, sectionBuilder, envelope, bridges, aggregate, condensation, requirements, records
  library/   seed (materials.data.ts, products.data.ts, constructions.ts), merge
  scene/     envelopeFromScene, drawnLayers, materialsFromScene, detailsFromScene
  advisor/   optimize, diagnose
  report/    build, figures, i18n (+ translate.ts comme la structure)
  worker/    pool (comme structure/worker)
plans/src/ui/thermal/
  ThermalPage, EnvelopeStep, ConstructionsStep, ConstructionBuilder, BridgesStep, DetailEditor, ResultsStep, SolutionsStep, ReportPanel, LibraryPage
src/routes/thermal.ts · src/services/thermalAi.ts · src/utils/migrations.ts (bloc thermique)
```

---

## 16. Phases (commits courts ; `cd plans && npm test && npm run typecheck` verts ; `CLAUDE.md` à jour ; résumé court + « quoi tester »)

- **T0 — Cadrage** : questions du § 18 ; modèle de Berne dans `test-models/` ; baselines VS1 / S12 figées ; `docs/thermique/PLAN.md`.
- **T1 — Physique 1D + bibliothèque + parois types** (sans 3D) : utile seul (« paroi type → U »).
- **T2 — Moteur 2D + validation + éditeur de détail manuel** (dessiner un détail à la main, façon THERM) : utile seul.
- **T3 — Enveloppe depuis la maquette** : zones, surfaces, couches dessinées, identification des matériaux, affectation par clic.
- **T4 — Ponts thermiques automatiques** : détection, coupes automatiques, classes d'équivalence, longueurs ; Berne = la liste du § 3.3.
- **T5 — Bilan, objectifs, verdict, 3D colorée** ; test Berne (§ 17).
- **T6 — Condensation** : fRsi, Glaser, classes d'humidité, climat.
- **T7 — Solutions** : leviers, verrous, optimiseur, variantes.
- **T8 — Rapport PDF FR / DE / EN** + export Excel.
- **T9 — IA** (identification, fiches), **3D χ**, extension SketchUp.

---

## 17. Tests et critères d'acceptation

- **Analytique** : 1D (multicouche, lames d'air), méthode combinée (cas de la norme), bilan d'énergie, symétrie, rotation de 90° (même ψ), **convergence** (maille divisée par 2 → ψ change de < 1 %).
- **EN ISO 10211, annexe C** : cas de validation 2D (1 et 2), puis 3D (3 et 4) en T9, aux tolérances de la norme. **Valeurs de référence saisies depuis la norme** (fournies par Amaury ou une copie officielle), jamais de mémoire.
- **Berne** : mêmes hypothèses que `docs/thermique/precalcul_berne/` → U, ψ, H_T **à ± 10 %** ; 22 box, 18 jonctions de façade, contour 97,6 m, 12 portes extérieures retrouvés ; les rives hautes et les jonctions en tête des ponts ; fRsi < seuil signalé en rouge.
- **Modèles exportés par l'extension** (`test-models/*.zip`, ex. Qatar, IKEA) : enveloppe et jonctions cohérentes avec la topologie de la Loading liste.
- **Non-régression** : baselines VS1 / S12 identiques, suite `plans` verte.
- **Comparaison externe** (tâche listée pour un ingénieur) : 3 détails de Berne recalculés dans un logiciel du marché (Flixo, THERM, HEAT2…), écart attendu < 5 %.
- **e2e** `plans/e2e/run-thermal.mjs` (serveur mock) : affecter une paroi par clic, voir les ponts, ouvrir un détail, appliquer un levier, PDF.

---

## 18. Questions à poser à Amaury au démarrage

1. **Berne : texte exact de l'exigence** — « R de … » : pour quel élément (murs ? toute l'enveloppe ?), avec ou sans ponts thermiques, R ou U, qui contrôle (canton, client, SIA 380/1), durée d'implantation (bâtiment provisoire ≤ 3 ans ?).
2. **Plancher** : qu'y a-t-il dessous (pieds réglables avec plinthe ouverte / fermée, sol) ? Isolant (produit, épaisseur, position entre les solives, tôle ou panneau dessous) ? **Vraie section des solives** ?
3. **Toiture** : produits des panneaux 60 mm et 45 mm ; que met-on dans le **canal de la rive haute** ; le plénum au-dessus du plafond suspendu est-il chauffé / ventilé ?
4. **Poteaux** : 100 × 100 × 5 ? Que contient « poteau_avec_pipe » (descente d'eau pluviale ?).
5. **Portes extérieures** : produits, U.
6. **Températures** par local (vestiaires, douches, Kraftraum, rangements, locaux techniques), ventilation avec récupération de chaleur, humidité des douches.
7. **Convention** (dimensions extérieures ?), **climat** de projet (température extérieure, source).
8. **Produits à mettre en premier** dans la bibliothèque (achats Spantech / références Odoo).
9. Qui **valide** les entrées de bibliothèque (admin, technical_manager, engineer ?).
10. Rapport pour l'autorité : **langue DE** obligatoire ? Format attendu ?
11. **Extension SketchUp** : la veut-il (zones, parois types dans SketchUp) ?
12. **Prix** des matériaux pour classer les solutions par coût ?

---

## Annexe A — Hypothèses du pré-calcul de Berne

Mesuré dans le DAE : rives C 163 × 80 × 4 (âme dehors), poteaux 100 × 100 × 5, traverses de toiture C 60 × 90 × 3 tous les 1 000 mm, solives 50 × 100 tous les ≈ 1 050 mm, panneaux QuadCore 100 posés à 4 mm de la face extérieure, entre z 166 et 3 083, contour 97,6 m, emprise 325 m², 18 jonctions de façade, 7 angles sortants, ≈ 32 m² de portes extérieures.

Supposé (à remplacer) : λ acier 50 ; âme QuadCore 0,018 avec peaux acier 0,5 mm ; âmes des panneaux de toiture 0,022 ; isolant de plancher 100 mm laine λ 0,035 entre les solives, **dessous exposé à l'air extérieur** ; solives = tubes 100 × 50 × 3 ; contreplaqué 36 mm λ 0,13 ; revêtement de sol 15 mm λ 0,17 ; EPDM 5 mm λ 0,20 ; cavités fermées λ équivalent 0,25 (0,40 dans les tubes) ; joints mousse λ 0,04 ; canal de la rive basse fermé par l'isolant du plancher ; canal de la rive haute ouvert sur le plénum chauffé ; Rsi 0,13 (horizontal), 0,10 (montant), 0,17 (descendant), Rse 0,04 ; portes U 2,0 et ψ de pose 0,15 ; angles rentrants et ponctuels non calculés ; maille 2 mm, coupures adiabatiques ≈ 1 m. fRsi lus au centre des cellules (approximation).

## Annexe B — Sources consultées (30.11.2026)

- Kingspan QuadCore, fiches techniques (λD 0,018 ; U ≈ 0,18–0,19 W/m²K à 100 mm selon le produit) : [KS1000RW](https://www.kingspan.com/content/dam/kingspan/kip-west/wall-panels/quadcore-ks1000rw-wall-panel/kingspan-quadcore-ks1000rw-wall-panel-data-sheet-en-gb-ie.pdf), [AWP](https://www.kingspan.com/content/dam/kingspan/kip-west/wall-panels/quadcore-awp-wall-panel/kingspan-quadcore-awp-wall-panel-data-sheet-en-gb-ie.pdf).
- Prescriptions suisses (à lire dans les textes originaux) : MuKEn 2014 et catégorie des bâtiments provisoires dans certains cantons ([lu.ch](https://srl.lu.ch/frontend/annex_document_dictionaries/57), [zg.ch](https://bgs.zg.ch/api/de/versions/2527/annexes)), différences cantonales ([tg.ch](https://energie.tg.ch/public/upload/assets/151412/Energieordner_TG_Register_2.pdf?fp=1)), aide à l'exécution EnDK EN-102 « Wärmeschutz » ([endk.ch](https://www.endk.ch/de/dokumentation/gebaude_muken/abgeloeste-dokumente-fuer-den-vollzug/EN-102-d_Waermeschutz.pdf)), annexe de l'ordonnance bernoise (ponts ponctuels 0,30 W/K, [belex.be.ch](https://www.belex.sites.be.ch/frontend/annex_document_dictionaries/99) — non consultable depuis la session).
