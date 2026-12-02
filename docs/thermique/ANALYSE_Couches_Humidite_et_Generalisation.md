# Étude thermique — quelles couches mettre, l'humidité, et un outil pour tous les bâtiments

Analyse du 01.12.2026, demandée par A. Pinchart après un échange avec un ami menuisier et thermicien :
« réfléchis comme un ingénieur à tous les points importants et à toutes les analyses à faire pour choisir les
matériaux ; que l'étude dise quelles couches mettre (pare-vapeur, mais lequel, pour qu'il ne soit ni trop ni pas assez
fermé ; pare-pluie ; le plancher où je ne mets rien sous le PIR ; la toiture en PIR) ; et comment rendre l'outil
utilisable pour du bois, du béton, du métal léger / metal stud — par tout le monde ».

Tous les chiffres ci-dessous ont été **calculés avec le moteur de l'étude** (Glaser EN ISO 13788 et coupes 2D
EN ISO 10211 de `plans/src/thermal/`), sauf ce qui est marqué « ordre de grandeur » ou « à confirmer ». Les règles de
l'art citées (rapports de sd, réserve de séchage…) viennent de la pratique courante française / allemande / suisse et
sont **à confirmer sur les textes** (DTU 31.2, DIN 4108-3, DIN 68800-2, SIA 180) avant d'en faire des critères.

Conditions des calculs : Berne, −8 °C / 80 % dehors (calcul), mois le plus froid 0 °C (moisissure) ; dedans
« bureau » 20 °C / 50 % et « événement » 20 °C / 65 %.

---

## 0. En bref — les réponses à tes questions

| Paroi | Faut-il un pare-vapeur / pare-pluie ? | Ce qui compte vraiment |
|---|---|---|
| **Murs QuadCore** (panneau sandwich) | Non : les deux tôles sont déjà étanches à la vapeur. | L'**étanchéité à l'air des joints** (entre panneaux, contre les poteaux, entre box), surtout **côté intérieur**. Les poteaux froids (déjà traités par les capots). |
| **Murs composés bois** (KVH + laine) | Oui, côté chaud, et **dosé selon ce qu'il y a dehors** : dehors ouvert (pare-pluie, fibre de bois) ⇒ un OSB intérieur à joints scotchés suffit déjà (sd ≈ 0,75 m) ; dehors fermé (OSB, contreplaqué) ⇒ il faut sd ≥ 20 à 50 m dedans, ou mieux un frein-vapeur **hygrovariable**. Pare-pluie dehors : très ouvert (sd ≤ 0,1 m). | « Plus fermé dedans que dehors », et qu'il reste une **voie de séchage**. |
| **Plancher** (multiplex + PIR, dessous à l'air) | Pas de pare-vapeur à ajouter : le multiplex (bakélisé, 2 × 18) est déjà plus fermé que le PIR, la vapeur ne condense pas. **Ne jamais fermer le dessous par une tôle étanche** si le PIR n'est pas à parement alu scotché (condensation calculée sous la tôle). | Le vrai problème est **thermique** : les **solives acier font une ligne froide au sol** (5 à 9 °C par −8 °C, moisissure possible même dans un bureau). **20 mm de PIR continu sous les solives** règlent tout (sol à 16 °C, U ÷ 2). Fermer le dessous : **oui**, contre le vent, l'eau, les rongeurs et les chocs, mais **ouvert à la vapeur** (pare-pluie + plaque, ou plaque à joints ouverts). Bâche au sol si la box est près d'un sol humide. |
| **Toiture** (PIR alu entre gîtes + panneau 45 alu + EPDM) | La vapeur **ne peut pas s'évacuer vers le haut** (EPDM + tôle alu = fermé). Ton PIR à film alu **est** ton pare-vapeur — à condition qu'il soit **étanche à l'air** : joints scotchés alu, jour le long des gîtes mousse + ruban, passages de câbles / spots fermés. Sinon : pare-vapeur continu sd ≥ 100 m sous l'isolant. | La face du dessous du panneau 45 est à **3,9 °C** : tout air de la pièce qui y arrive par un jour **condense** (le point de rosée du local est à 9 °C, 13 °C en événement). **Pas de bois ni de panneau hygroscopique** dans cette toiture fermée des deux côtés. |
| **L'air de la box** | — | Le facteur n° 1 en événement : **la ventilation**. 15 personnes dans une box de 41 m³ avec 2 volumes / h ⇒ 96 % d'humidité (tout condense). Avec 30 m³/h par personne ⇒ 36 %. **Jamais de chauffage au gaz sans évacuation** (≈ 1,3 kg d'eau par heure pour 10 kW). |

**Correction faite aujourd'hui dans l'outil** (voir § 7) : l'étude ne contrôlait la moisissure qu'aux jonctions (poteaux,
rives…), pas **au droit des solives / gîtes en partie courante**. Elle le fait maintenant : avec la construction par
défaut (multiplex 18 sur solives acier), le plancher sort **« ⚠ moisissure possible »** dans un simple bureau.

---

## 1. Comment raisonne un thermicien : les fonctions d'une paroi

Une paroi n'est pas « une isolation » : c'est une pile de couches qui ont chacune un **rôle**. Un ingénieur vérifie que
chaque rôle est tenu, **par une couche identifiée**, **en continu** (y compris aux jonctions), et **du bon côté**.

| Rôle | Couche typique | Côté | Règle |
|---|---|---|---|
| 1. Porter | ossature acier, bois, béton | — | Ce qui porte traverse souvent l'isolant ⇒ pont thermique (§ 2.3). |
| 2. Isoler | PIR, laine, fibre de bois… | — | **Continu** : « on doit pouvoir faire le tour du bâtiment au crayon jaune sans lever le crayon ». Chaque interruption = un ψ ou un χ. |
| 3. **Étanchéité à l'air** | membrane, OSB scotché, tôle + joints, PIR alu scotché | **chaud (intérieur)** | **Continu** : le « crayon rouge » sans lever, à travers toutes les jonctions. C'est la couche **la plus importante pour l'humidité** (§ 1.2). |
| 4. Contrôle de la vapeur | pare-vapeur / frein-vapeur (souvent la même couche que 3) | chaud | **Dosé** : assez fermé pour ne pas condenser, pas plus fermé que nécessaire si l'extérieur est fermé aussi (§ 1.1). |
| 5. Vent / pluie | pare-pluie, panneau extérieur, tôle | froid (extérieur) | **Ouvert à la vapeur** (laisser sortir), étanche au vent et à l'eau. |
| 6. Protéger | bardage, plaque sous plancher, plafond | — | Chocs, UV, feu, rongeurs, oiseaux, transport. |

### 1.1 « Plus fermé dedans que dehors »

La vapeur va du chaud-humide (dedans en hiver) vers le froid-sec (dehors). Elle traverse les couches ; elle **condense**
là où elle rencontre une couche froide **plus fermée** que ce qu'elle a traversé. D'où la règle : la résistance à la
vapeur (sd, en mètres d'air équivalent) doit **diminuer** de l'intérieur vers l'extérieur.

- Ordre de grandeur des règles de l'art : **sd intérieur ≥ 5 à 10 × sd extérieur** (à confirmer : DTU 31.2,
  DIN 4108-3, SIA 180).
- Position du pare-vapeur dans l'isolant : au plus **⅓ de la résistance thermique côté chaud** du pare-vapeur
  (« règle des ⅔ – ⅓ ») — c'est ce qui permet un vide technique isolé devant le pare-vapeur.
- « **Trop pare-vapeur** » n'est un problème **que si l'extérieur est fermé aussi** : la paroi ne peut alors sécher ni
  dehors ni dedans. Toute eau qui entre (fuite, pluie au montage, bois humide) reste. Solutions : extérieur ouvert, ou
  frein-vapeur **hygrovariable** (fermé en hiver, sd ≈ 5 à 20 m quand l'air est sec ; ouvert en été, sd ≈ 0,2 à 0,5 m
  quand il est humide — valeurs typiques de fiches produits, à prendre sur la fiche du produit choisi), qui laisse
  la paroi sécher vers l'intérieur l'été.

### 1.2 L'air transporte beaucoup plus d'eau que la diffusion

Le calcul de Glaser ne traite que la **diffusion** (la vapeur qui traverse les matériaux). Dans la réalité, l'eau entre
surtout **avec l'air** qui passe par les jours, les joints, les passages de câbles.

- Calculé ici : 1 m³ d'air de la pièce (20 °C / 50 % = 8,6 g d'eau) qui arrive sur la tôle du panneau de toiture à
  3,9 °C (saturation 6,3 g/m³) y **dépose 2,3 g d'eau**. Un joint mal fermé qui laisse passer **1 m³/h** (hypothèse
  d'illustration) dépose ≈ **55 g par jour** — contre **1,7 g/m² par jour** par diffusion à travers un PIR **non**
  revêtu (le pire cas de Glaser ci-dessous).
- Ordre de grandeur souvent cité (Fraunhofer IBP) : une fente de 1 mm sur 1 m laisse entrer des **centaines de
  grammes** d'eau par jour, la diffusion à travers 1 m² de bon pare-vapeur **moins de 1 g**.

⇒ Pour des **box modulaires**, le point faible n'est pas le choix du pare-vapeur mais la **continuité de
l'étanchéité à l'air aux joints** : entre panneaux, panneau / poteau, box / box, plafond / mur, passages de câbles,
spots, gaines de clim. C'est là que l'étude doit aller (§ 4, point d).

### 1.3 Ce que Glaser ne voit pas

Glaser = régime permanent, diffusion seule, sans eau liquide, sans soleil, sans pluie, sans l'eau des matériaux mis en
œuvre. Il suffit pour des parois « simples ». Un ingénieur demande une **simulation dynamique (EN 15026, type WUFI)**
quand : ossature bois avec un **extérieur fermé** (OSB, contreplaqué, tôle, EPDM) ; toiture plate **en bois non
ventilée** ; isolation **par l'intérieur** d'un mur maçonné / béton ; frein-vapeur hygrovariable dont tout dépend ;
humidité intérieure très élevée (piscine, douches collectives). L'outil doit **le dire** au lieu de donner un faux « OK ».

---

## 2. Tes parois, calculées

### 2.1 Murs QuadCore (panneau sandwich acier)

- Vapeur : tôle acier des deux côtés ⇒ **aucune diffusion**, rien à ajouter (Glaser : « étanche des deux côtés »).
- À soigner : joints entre panneaux (emboîtement + joint usine), contact panneau / poteau (silicone), joint entre box.
  **Le joint intérieur doit être le plus étanche** (l'air chaud-humide ne doit pas entrer dans le joint) ; le joint
  extérieur doit arrêter la pluie mais pouvoir drainer.
- Poteaux tubes vides : l'air humide qui entre par le haut / le bas d'un poteau froid y condense (rouille intérieure)
  ⇒ **fermer les extrémités des poteaux**.
- Les poteaux eux-mêmes sont des ponts thermiques : déjà calculés et capotés dans l'étude (étape 3).

### 2.2 Murs composés à ossature bois (KVH 60 × 140, laine 140, OSB 15 dedans)

Pare-vapeur **minimum** pour qu'il n'y ait pas de condensation (Glaser, −8 °C / 80 %), selon ce qui ferme la laine
côté extérieur :

| Côté extérieur de la laine | sd extérieur | sd mini côté chaud — bureau 50 % | — événement 65 % |
|---|---|---|---|
| Pare-pluie HPV | 0,05 m | **aucun** (l'OSB 15 scotché suffit, sd ≈ 0,75 m) | aucun |
| Fibre de bois 35 mm | ≈ 0,18 m | **aucun** (OSB 15) | aucun |
| OSB 12 (fermé, μ sec) | ≈ 2,4 m | **≥ 20 m** | **≥ 50 m** |
| Contreplaqué 15 | ≈ 3,3 m | **≥ 50 m** | **≥ 50 m** |

Et la **voie de séchage** (eau accidentelle dans la paroi, qui peut ressortir en été) — calcul **indicatif** avec des
conditions d'été simplifiées (plan humide à 12 °C, 12 °C / 70 % des deux côtés, 90 jours ; seulement pour comparer) :

| Pare-vapeur intérieur / extérieur | Séchage possible en 90 jours | dont vers l'intérieur |
|---|---|---|
| Film PE sd 100 / pare-pluie sd 0,05 | ≈ 13 000 g/m² (dehors ouvert : tout va bien) | 7 |
| Film PE sd 100 / OSB 12 dehors | ≈ 280 g/m² | 7 |
| Frein-vapeur sd 20 / OSB 12 dehors | ≈ 300 g/m² | 33 |
| Frein-vapeur sd 5 / OSB 12 dehors | ≈ 400 g/m² (mais condense en hiver, voir plus haut) | 130 |
| Hygrovariable (≈ 0,3 m l'été) / OSB 12 dehors | ≈ 2 450 g/m² | 2 180 |

**Lecture d'ingénieur** : avec un extérieur **ouvert** (pare-pluie, fibre de bois), n'importe quel pare-vapeur fait
l'affaire et un simple **OSB intérieur à joints collés / scotchés** suffit souvent (il est à la fois l'étanchéité à
l'air et le frein-vapeur). Avec un extérieur **fermé** (OSB, contreplaqué), il faut un pare-vapeur **très fermé** en
hiver (≥ 20 à 50 m) **et** une voie de séchage ⇒ c'est le cas du frein-vapeur **hygrovariable**. C'est exactement le
« ni trop, ni pas assez » de ton ami.

Pare-pluie : sd ≤ 0,1 m (écran HPV), **résistant aux UV** si le bardage est à joints ouverts, recouvrements scotchés,
lame d'air ventilée ≥ 20 mm avec entrée en bas / sortie en haut (grille anti-insectes).

### 2.3 Plancher (multiplex bakélisé + PIR 100 entre solives acier 60 × 100, dessous à l'air)

**Vapeur (Glaser)** :

| Plancher, du dessus vers le dessous | Bureau 50 % | Événement 65 % |
|---|---|---|
| Multiplex 18 + PIR 100, dessous ouvert | pas de condensation | pas de condensation |
| Multiplex 2 × 18 + PIR 100, dessous ouvert | pas de condensation | pas de condensation |
| 2 × 18 + PIR 100 + **tôle étanche dessous** | **1,1 g/m²/jour sous la tôle** | **1,5 g/m²/jour** |
| 2 × 18 + PIR **à parement alu** + tôle dessous | pas de condensation | pas de condensation |
| 2 × 18 + PIR 100 + pare-pluie + plaque fibre-ciment | pas de condensation | pas de condensation |
| 2 × 18 + **laine** 100 + tôle dessous | **1,8 g/m²/jour** | **2,6 g/m²/jour** |
| 2 × 18 + laine 100 + pare-pluie dessous | pas de condensation | pas de condensation |

⇒ Pas de pare-vapeur à ajouter (le multiplex, surtout bakélisé, est déjà le côté le plus fermé, et il est au chaud :
17,8 °C entre le multiplex et le PIR). **Fermer le dessous : avec quelque chose d'ouvert à la vapeur**, jamais une
tôle étanche sur un PIR non revêtu ou de la laine.

**Thermique (coupe 2D, une période de solives)** — c'est ici que se trouve le vrai problème :

| Plancher | U (W/m²K) | fRsi | Sol au droit d'une solive (−8 °C) | Dessous du multiplex sur la solive |
|---|---|---|---|---|
| Multiplex 18, rien dessous | 0,444 | **0,47** | **5,3 °C** | 0 °C |
| Multiplex 2 × 18, rien dessous | 0,406 | **0,62** | **9,3 °C** | −1 °C |
| 2 × 18 + vinyle 3 mm | 0,403 | 0,64 | 9,8 °C | −1 °C |
| 2 × 18 + **PIR 20 continu sous les solives** | **0,224** | **0,86** | **16,0 °C** | 12,7 °C |
| 2 × 18 + PIR 40 continu dessous | 0,179 | 0,90 | 17,1 °C | 14,9 °C |
| 2 × 18 + PIR 60 continu dessous | 0,152 | 0,92 | 17,7 °C | 15,9 °C |
| 2 × 18, solives **bois** 60 × 100 | 0,243 | 0,88 | 16,5 °C | 13,6 °C |

Facteur minimal à respecter (moisissure au mois le plus froid à 0 °C, EN ISO 13788) : **bureau 0,63**, lounge 60 %
0,77, **événement 65 % 0,83**, douches 0,79.

**Lecture d'ingénieur** :
1. Les solives acier traversent tout l'isolant et touchent le multiplex : chaque solive est une **ligne froide** au sol.
   Avec 18 mm de multiplex la surface descend à 5 °C par grand froid ; **moisissure possible même dans un bureau**, et
   en événement il y a condensation. Le dessous du multiplex au contact de la solive est **à 0 °C** : l'air humide qui
   passe par les joints du plancher y condense ou y gèle ⇒ multiplex mouillé le long des solives, à terme décollement.
2. **20 mm de PIR continu sous les solives** (posé sous la box, joints scotchés) font passer le sol de 9 à 16 °C et
   divisent l'U par deux : c'est la mesure la plus efficace de tout le plancher. Variante : un **rupteur** (bande
   isolante / bois) entre solive et multiplex.
3. **Fermer le dessous : oui**, mais pour d'autres raisons que la vapeur :
   - le **vent** qui passe entre le PIR et les solives (« lavage » de l'isolant) annule une partie de l'isolation ;
   - l'**eau** (projections, neige, ruissellement), les **rongeurs et oiseaux** (ils nichent dans le PIR), les **chocs**
     au transport et au chariot élévateur, le **feu** (PIR à nu sous un lieu recevant du public — réaction au feu à
     vérifier selon le pays) ;
   - avec quoi : l'isolant continu du point 2 (le meilleur), ou un pare-pluie + une plaque (fibre-ciment, contreplaqué
     extérieur) — toujours **plus ouvert à la vapeur que le dessus**. Une tôle étanche seulement si le PIR est à
     parements alu **scotchés**.
4. **Sol humide** : une box posée bas sur de l'herbe / de la terre a sous elle un air à près de 100 % d'humidité ⇒
   **bâche PE au sol** sous la box, et une plinthe qui laisse ventiler (comme un vide sanitaire).

### 2.4 Toiture (PIR 60 alu entre gîtes C + panneau 45 à tôles alu + EPDM)

**Vapeur (Glaser)** :

| Toiture, du dessous vers le dessus | Bureau 50 % | Événement 65 % |
|---|---|---|
| PIR 60 **alu** + panneau 45 + EPDM (ta toiture) | étanche des deux côtés — pas de diffusion | idem |
| PIR 60 **non revêtu** + panneau 45 + EPDM | **1,7 g/m²/jour** sous la tôle du panneau | **3,4 g/m²/jour** |
| Pare-vapeur sd 100 + PIR non revêtu + panneau | 0,06 (négligeable) | 0,12 |
| Frein-vapeur sd 5 + PIR non revêtu + panneau | **0,7** (insuffisant) | **1,4** |

Températures : entre le PIR et le panneau **3,9 °C** ; point de rosée du local **9,3 °C** (bureau) / **13,2 °C**
(événement).

**Lecture d'ingénieur** — réponse à « est-ce que ça va s'évacuer ? » : **non**. Au-dessus, EPDM + tôle alu = sortie
fermée. Une toiture fermée dehors doit être **au moins aussi fermée dedans**, et surtout **étanche à l'air** :

1. Ton PIR à parement alu **est** le pare-vapeur, **si** : joints entre plaques au ruban alu, jour le long de chaque
   gîte rempli (mousse) et recouvert de ruban, contour de la box fermé, chaque passage (câble, spot, sprinkler, gaine)
   manchonné ou scotché. Le **plafond tendu n'est pas une étanchéité à l'air** (profils de bord, spots).
2. Sinon : un **pare-vapeur continu sd ≥ 100 m** (pas un frein-vapeur sd 5 : calculé insuffisant) sous les gîtes, avec
   la même continuité.
3. **Pas de bois, OSB, contreplaqué** dans ce volume fermé des deux côtés (pas de voie de séchage) — sauf étude
   dynamique.
4. Gîtes : fRsi 0,78 au droit des gîtes ⇒ correct pour un bureau (0,63), **insuffisant en événement humide (0,83) et
   pour des douches (0,79)** — l'étude le signale maintenant ; remède : plafond isolé sous les gîtes.
5. Au montage : ne **jamais refermer** une toiture avec un PIR mouillé (pluie pendant le montage) — l'eau n'en
   ressortira pas. Point de check-list.

### 2.5 L'air de la box : occupation, ventilation, chauffage

Humidité intérieure calculée pour une box de 41 m³ (5,9 × 2,5 × 2,8 m), dehors 0 °C / 80 % (3,9 g/m³), une personne
assise ≈ 70 g d'eau par heure (valeur courante, à confirmer), Δv = production / débit (EN ISO 13788 annexe A) :

| Situation | Humidité à 20 °C |
|---|---|
| 15 personnes, 2 volumes / h (≈ 83 m³/h) | **96 %** — condensation partout |
| 15 personnes, 30 m³/h par personne | 36 % |
| 8 personnes, 25 m³/h par personne | 39 % |
| Chauffage d'appoint **gaz 10 kW sans évacuation**, 2 volumes / h | **> 100 %** (≈ 1,3 kg d'eau / h) |

**Lecture d'ingénieur** : en événement, la ventilation compte plus que n'importe quel pare-vapeur. L'humidité
intérieure ne devrait pas être une valeur fixe par usage mais **calculée** (personnes, débit, douches, cuisine,
chauffage).

### 2.6 Ce qui est propre aux structures démontables

- **Montage sous la pluie** : isolants et panneaux mouillés enfermés ⇒ contrôle avant fermeture (check-list).
- **Réemploi** : rubans, joints et membranes abîmés au démontage / transport ⇒ à **refaire à chaque montage** (quantités
  dans la loading liste : mètres de ruban, mastic, m² de membrane).
- **Stockage** : panneaux stockés humides = moisissure au prochain montage.
- **Mise en chauffe** : une box montée par grand froid a toutes ses surfaces froides ⇒ condensation les premières
  heures ; chauffer avant l'arrivée du public et ventiler.
- **Durée** : quelques semaines d'hiver ne laissent pas le temps à une petite condensation de faire des dégâts, mais une
  structure réutilisée **cumule** d'une saison à l'autre si elle ne sèche pas entre deux.

---

## 3. Ce qu'un ingénieur analyse pour choisir les matériaux (liste de contrôle)

1. **Pertes** : U de chaque paroi, ponts thermiques linéiques / ponctuels, U moyen ⇒ objectif. *(fait)*
2. **Surfaces froides** : fRsi aux jonctions **et en partie courante** (ossature qui traverse l'isolant). *(jonctions
   faites ; partie courante ajoutée le 01.12.2026)*
3. **Condensation dans les parois** : Glaser aux conditions de calcul et mois par mois. *(fait)*
4. **Dosage du pare-vapeur** : sd minimum (pas de condensation) **et** sd maximum / hygrovariable (voie de séchage). *(à faire)*
5. **Réserve de séchage** : combien d'eau accidentelle la paroi peut évacuer par an (critère allemand DIN 68800-2 pour
   les parois bois : de l'ordre de 100 g/m²·an pour les murs, 250 pour les toitures — **à confirmer sur le texte**). *(à faire)*
6. **Étanchéité à l'air** : quelle couche, continue où, raccords à chaque jonction et passage ; longueurs de joints à
   fermer. *(à faire)*
7. **Humidité intérieure** : production (personnes, douches, cuisine, chauffage), ventilation ⇒ HR intérieure. *(à faire)*
8. **Pluie / vent** : pare-pluie, lame ventilée, drainage, UV. *(à faire, en règles de l'art)*
9. **Sol / vide sous plancher** : humidité du sol, ventilation du vide, fermeture du dessous (EN ISO 13370 pour les
   planchers sur vide sanitaire). *(à faire)*
10. **Matériaux** : humidité de mise en œuvre du bois (≤ 18–20 %), eau de construction du béton, comportement à l'eau
    (PIR, laine, fibre de bois, OSB), réaction au feu, rongeurs. *(dans la bibliothèque, à compléter)*
11. **Quand Glaser ne suffit pas** : le signaler et demander une simulation dynamique (EN 15026). *(à faire)*

---

## 4. Proposition T14 — « Couches et humidité » dans l'étude

Pour chaque paroi (murs, toiture, plancher), l'étude donne une **fiche des couches** : chaque couche avec son rôle et ce
qu'il faut acheter, **calculé** ou marqué « règle de l'art ».

- **a. Fiche des couches** (écran étape 2 + rapport § « Couches à mettre en œuvre ») — exemple attendu pour un mur
  KVH avec OSB dehors : « Étanchéité à l'air et frein-vapeur : côté intérieur, **sd entre 20 et 50 m l'hiver, ou
  hygrovariable** (ouvert l'été), joints scotchés, raccords aux poteaux et aux rives ; Pare-pluie : sd ≤ 0,1 m, UV si
  joints ouverts ; Lame d'air ≥ 20 mm ventilée ». Pour la toiture Viewbox : « Pare-vapeur = PIR alu, joints au ruban
  alu, gîtes moussées et scotchées : **n m de ruban** ». Pour le plancher : « Fermeture du dessous : ouverte à la
  vapeur (sd ≤ … m), ou PIR alu scotché ».
- **b. sd minimum / maximum calculés** : minimum = plus petit sd sans condensation (Glaser mois par mois si le climat
  est là) ; maximum = plus grand sd qui garde la réserve de séchage ; sinon « hygrovariable conseillé ».
- **c. Réserve de séchage** (méthode DIN 68800-2 / DIN 4108-3, conditions à confirmer sur le texte).
- **d. Étanchéité à l'air** : chaque paroi désigne sa couche étanche à l'air ; chaque détail de jonction vérifie
  qu'elle est continue (« crayon rouge ») ; liste des raccords et longueurs (ruban, mastic, manchettes) ⇒ **loading
  liste** et **check-list de montage** (« joints PIR toiture scotchés », « extrémités des poteaux fermées »,
  « PIR sec avant fermeture »).
- **e. Membranes hygrovariables** dans la bibliothèque : courbe sd(HR) de la fiche produit ; calcul mois par mois avec
  le sd à l'humidité de la membrane (approximation signalée).
- **f. Humidité intérieure calculée** : personnes, g/h, débit de ventilation, douches, chauffage (alerte gaz sans
  évacuation) ⇒ HR intérieure par mois, utilisée par tous les contrôles.
- **g. Plancher sur vide** : dessous ouvert / plinthe fermée ventilée / fermé, bâche au sol ; U par EN ISO 13370.
- **h. « Glaser ne suffit pas »** : message + raison quand une paroi entre dans les cas du § 1.3.

---

## 5. Un outil pour tous les bâtiments (bois, béton, métal léger, metal stud…)

> Lecture de ta demande : « étude structurelle en bois / béton / métal léger » = **l'étude thermique d'un bâtiment dont
> la structure est en bois, béton, métal léger…**. Si tu parlais aussi de l'**Étude structure** (le calcul de
> résistance), c'est un autre chantier (le S12 « types de structure personnalisés » y a déjà ouvert la porte) — dis-le.

### 5.1 Ce qui est déjà général et ce qui est « Viewbox »

| Déjà général (réutilisable tel quel) | Lié à la Viewbox |
|---|---|
| Calcul 1D EN ISO 6946 (couches, lames d'air, ossature bois par méthode combinée) | Enveloppe tirée de la **topologie des box** (Loading liste) |
| Moteurs 2D / 3D volumes finis (ψ, χ, fRsi) | Construction `ViewboxBuild` : rives UPN, poteaux, toiture / plancher Viewbox |
| Glaser, mois par mois, climat du lieu (NASA POWER) | **Types de jonction** = poteaux de box, rives haute / basse, jonction entre niveaux |
| Bibliothèque matériaux / produits / parois (sources, statuts) | **Capots** (concept propre aux box) |
| Usages des locaux, moisissure, bilan H_T / U moyen, solutions, rapport FR / EN / DE, éditeur de détail | Rapport et écrans qui parlent de « box », « rives », « poteaux » |

### 5.2 Modèle cible : un bâtiment = zones + parois + liaisons + points + baies

- **Zones** (locaux) : usage, température, humidité calculée (§ 4 f).
- **Parois** : une construction (couches + ossature), une aire, une orientation, **ce qu'il y a derrière** (dehors,
  sol, vide sanitaire, local non chauffé, bâtiment chauffé) — c'est déjà presque ce que fait « façade par façade ».
- **Liaisons** : type (angle, mur / toiture, mur / plancher bas, mur / plancher intermédiaire, balcon, appui /
  linteau / tableau de fenêtre, refend), longueur, **les deux constructions qui se rencontrent** ⇒ ψ calculé en 2D, ou
  pris dans un catalogue (valeur saisie avec sa source, statut « à vérifier »).
- **Points** : consoles de bardage, fixations, pieds, traversées (χ en 3D — déjà fait).
- **Baies** : Uw (EN ISO 10077-1 à partir de Ug, Uf, ψg), ψ de pose calculé en 2D.

**D'où vient la géométrie** (des « adaptateurs ») :
1. **Viewbox** : la topologie des box, comme aujourd'hui (rien ne change pour vous) ;
2. **Saisie par plan** : dessiner le contour de chaque niveau + hauteurs ⇒ murs par orientation, toiture, plancher,
   longueurs d'angles et de rives calculées ; liste des baies par façade — utilisable sans SketchUp ;
3. plus tard : SketchUp avec des « espaces » marqués, ou IFC.

### 5.3 Systèmes constructifs (modèles de parois prêts à remplir)

| Système | Ce que l'outil doit savoir faire / vérifier |
|---|---|
| **Ossature bois** (KVH, I-joist) | 2D avec montants (fait) ; pare-vapeur dosé, réserve de séchage, hygrovariable, bois sec à la pose |
| **Bois massif / CLT** | couches homogènes ; le CLT est lui-même frein-vapeur (sd selon épaisseur et colle) ; joints entre panneaux = étanchéité à l'air |
| **Métal léger / metal stud** | montants C acier = **pont thermique majeur** (U × 1,5 à 2) — 2D obligatoire (fait) ; isolant **continu extérieur** conseillé pour garder les montants chauds ; contrôle de la semelle froide |
| **Béton / maçonnerie** | isolation par l'extérieur (simple) ou par l'intérieur (**risque**, capillarité ⇒ simulation dynamique) ; eau de construction ; ponts de dalles, balcons, acrotères (2D) |
| **Panneau sandwich** | U déclaré EN 14509 ; joints et fixations (χ) ; étanchéité à l'air des joints |
| **Façade ventilée sur consoles** | χ par console (3D) × nombre / m² |
| **Toitures** | chaude (isolant sur le support), froide ventilée, inversée (XPS sous l'étanchéité, correction pluie), végétalisée ; pente / plate |
| **Planchers bas** | sur terre-plein et sur vide sanitaire (**EN ISO 13370** : pas un simple U × A), sur air extérieur (box), sur local non chauffé (b) |

### 5.4 Jonctions génériques

Un **générateur de jonctions** remplace les préréglages Viewbox : on donne le type de jonction et les deux parois, il
dessine la coupe 2D couche par couche (comme le mur dessiné dans les détails Viewbox aujourd'hui), avec des choix de
continuité (l'isolant passe devant la dalle ? le pare-vapeur se raccorde comment ?), calcule ψ et fRsi, et **vérifie la
continuité de l'isolant et de l'étanchéité à l'air**. L'éditeur de détail reste là pour les cas spéciaux.

### 5.5 Exigences et vocabulaire

- **Exigences par pays / projet** : jeux de valeurs saisis **avec leur source** (U max par paroi, U moyen, fRsi, ψ
  max…) — jamais de mémoire. Pour les bâtiments provisoires, les textes ont souvent des cas particuliers (durée) : à
  saisir avec le texte.
- **Rapport et écrans neutres** : « parois », « jonctions », « locaux » ; les mots « box », « rives », « capots »
  n'apparaissent qu'avec l'adaptateur Viewbox.

---

## 6. Phases proposées

| Phase | Contenu | Pour qui |
|---|---|---|
| **T14** | **Couches et humidité** (§ 4 : fiche des couches, sd mini / maxi, réserve de séchage, étanchéité à l'air + quantités + check-list, hygrovariables, humidité intérieure calculée, plancher sur vide, alerte « simulation dynamique ») — sur la Viewbox d'abord | Viewbox, tout de suite utile |
| **T15** | **Bâtiment quelconque** : saisie par plan, parois par système constructif (§ 5.3), planchers sur sol EN ISO 13370, adaptateur Viewbox inchangé | Bois, béton, métal léger |
| **T16** | **Jonctions génériques** + catalogue de ψ avec source + contrôle de continuité (isolant, air) | Tous |
| **T17** | **Baies** (EN ISO 10077-1, ψ de pose), **exigences par pays**, rapport neutre | Tous |
| **T18** | (option) SketchUp « espaces », import IFC | Bureaux d'études, partenaires |

Les phases T14 → T17 réutilisent les moteurs existants (1D, 2D, 3D, Glaser, bibliothèque, rapport) : ce n'est pas une
réécriture, c'est l'ajout d'une **source de géométrie générale** et d'un **générateur de jonctions** à côté de ceux
de la Viewbox.

---

## 6 bis. Fait le 02.12.2026

T14, T15, T16 et T17 sont faits (voir `PLAN.md` § « Réponses du 02.12.2026 et T14 – T17 »). T18 (import SketchUp « espaces » / IFC) reste une option.

## 7. Fait le 01.12.2026 : moisissure en partie courante

- `plans/src/thermal/core/study.ts` : les périodes toiture / plancher sont calculées avec le facteur de température
  (sauf calcul rapide des solutions) ; `StudyResult.fields` (`FieldCheck`) = toiture (gîtes), plancher (solives), murs à
  montants dessinés : fRsi, θsi, contrôle contre le local le plus exigeant.
- Écran étape 2 : ligne sous « Toiture » / « Plancher » (`roof-field` / `floor-field`) avec le remède ; en tête de
  l'étude (« pourquoi ? ») si une partie courante est à risque.
- Rapport § 6.1 : tableau « Parties courantes » (FR / EN / DE) et raison dans la synthèse.
- Test `plans/tests/thermal/fieldMould.test.ts` (plancher par défaut à risque, 20 mm de PIR dessous ou solives bois le
  règlent, toiture à risque en local humide, rapport FR / EN / DE).
- Pas encore : la pose automatique « 🪄 Capoter là où il y a un risque » ne propose pas encore l'isolant sous le
  plancher pour régler une partie courante (elle ne regarde que les jonctions) — à brancher en T14.

---

## 8. Questions (pour toi et ton ami)

1. **Plancher** : 1 ou 2 multiplex de 18 ? les solives acier touchent-elles directement le multiplex ? un revêtement est-il
   posé dessus (vinyle, moquette) ? hauteur entre le dessous du plancher et le sol ? plinthe parfois fermée ?
2. **Toiture** : les joints du PIR alu sont-ils scotchés aujourd'hui ? que met-on dans le jour le long des gîtes ? plafond
   tendu en PVC ou en textile ? comment passent les câbles et les spots ?
3. **Joints** : que met-on exactement côté intérieur et côté extérieur entre deux panneaux, panneau / poteau, box / box ?
4. **Événements** : combien de personnes par box en général ? ventilation / clim existante ? comment chauffez-vous
   (électrique, air pulsé, gaz) ?
5. **Durée** des implantations d'hiver (semaines ? mois ?) et stockage des panneaux entre deux chantiers.
6. **Généralisation** : quel système en premier (bois, béton, metal stud) ? un projet concret pour tester ? qui
   utilisera l'outil (Spantech seulement, clients, partenaires) ?
7. **Ton ami** : quelles règles applique-t-il (texte et pays) et quels produits utilise-t-il (pare-vapeur, frein-vapeur
   hygrovariable, pare-pluie, rubans) ? ⇒ à mettre dans la bibliothèque avec leur fiche.
