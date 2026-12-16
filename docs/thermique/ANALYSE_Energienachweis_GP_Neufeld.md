# Analyse — l'Energienachweis G+P (Gymnasium Neufeld, Berne) face au module thermique VEM

16.12.2026 — demande d'A. Pinchart : « reprends cette étude professionnelle, dans la peau d'un ingénieur senior, d'un chef de
projet senior, d'un thermicien senior ; mixe-la avec notre étude ; dis-moi ce qu'il faut changer, améliorer, et si on fait
de la bonne manière ». Analyse seulement : **rien n'est changé dans le code**. La suite se décide après lecture.

> **Correction du 16.12.2026 (A. Pinchart, après lecture)** : « les deux PDF étaient des projets différents, donc logique
> que le U 0,80 ne soit pas le même que le U 0,20 ». Le U moyen 0,80 vient de notre étude VEM du 02.12.2026 (modèle
> Permabox) ; le dossier G+P décrit un autre projet (le bâtiment du permis). L'écart 0,80 / 0,20 n'est donc **pas** un
> résultat à expliquer. Ce qui reste vrai : la méthode (U par paroi contre l'exigence, ponts à part, § 6.1) et les lots
> A, B, C (faits le même jour, voir `PLAN.md`). Ce qui ne vaut plus tel quel : toutes les comparaisons chiffrées entre
> nos résultats de décembre et la marge du permis (points 2 à 4 ci-dessous, § 5 R1–R3, § 6.1) — elles supposaient que le
> modèle Permabox était le bâtiment du permis. Elles sont gardées comme exemple de méthode ; à refaire sur le modèle du
> bon projet si besoin.

Documents lus : voir § 9 (registre). Chiffres marqués « ≈ » = ordres de grandeur calculés ici à partir des documents,
avec leur méthode ; ce ne sont pas des résultats du module.

---

## 0. En bref

1. **Ce dossier n'est pas seulement un exemple : c'est la base du permis de construire de notre projet de Berne.** Il couvre
   deux bâtiments : un provisoire de vestiaires en containers (3 ans, ≈ 280 m², un autre fournisseur), et la **double halle
   de sport avec ses vestiaires (5 ans, 1 858 m²) — c'est le lot de Spantech** (LV K02001, annexe du contrat). Le permis
   (25.07.2025) reprend le rapport de l'office de l'énergie (AUE, 19.12.2024), qui s'appuie sur ce dossier.
2. **Le contrat demande « U ≤ 0,20 W/m²K dans tous les domaines de l'enveloppe »** (LV p. 5). G+P l'a modélisé comme le U de
   chaque paroi ; les ponts thermiques sont comptés à part, dans le besoin de chaleur. **Notre module compare un « U moyen ponts
   thermiques compris » à 0,20** : c'est beaucoup plus sévère que le contrat et que la loi. (Le 0,80 de notre étude du
   02.12.2026 est celui d'un autre projet : voir la correction en tête.)
3. **Mais même au sens du contrat, la Permabox de décembre ne passait pas partout** : mur 0,176 ✅, toiture avec traverses
   C 60 × 90 **0,323 ❌**, plancher avec solives **0,428 ❌** (nos calculs 2D du 02.12.2026). À refaire sur l'étude actuelle (capots,
   réisolation intérieure de la 8e série).
4. **Notre façon de calculer est la bonne, et plus juste que celle de G+P pour des box en acier.** G+P a pris les ponts
   thermiques dans le catalogue de l'Office fédéral de l'énergie (BFE). Ce catalogue est fait pour des bâtiments classiques : rien
   pour les poteaux acier, les jonctions entre box ou les pieds. Nous les calculons en 2D et 3D. À Berne, ces ponts que la
   méthode catalogue ne voit pas pèsent ≈ 305 W/K. Ça représente ≈ 80 % de la marge du permis de la halle (≈ 370 W/K).
5. **Ce qui manque chez nous, c'est le cadre suisse** :
   - le bilan énergétique (le besoin de chaleur QH comparé à sa valeur limite QH,li, selon SIA 380/1) ;
   - les pertes par la ventilation et la puissance de chauffage, que le LV nous demande de dimensionner ;
   - une sortie de nos résultats que l'ingénieur énergie peut reprendre dans son logiciel certifié (Lesosai).
6. **Côté projet, cinq points sont à traiter vite (§ 5)** :
   - la variante « box en annexe » change probablement la preuve énergétique : il faudrait un échange de plans et un nouveau
     formulaire EN-102b ;
   - le dossier du permis suppose des portes à U 1,0 ;
   - le concept de chauffage et de ventilation du LV n'est pas celui du permis ;
   - l'eau chaude doit être produite à 50 % au moins par des énergies renouvelables (condition du permis) ;
   - l'humidité des douches n'est vérifiée par personne : G+P l'exclut explicitement.

---

## 1. Ce qu'est ce dossier, et pourquoi il nous concerne directement

**Dossier** : « Gymnasium Neufeld, Bern – Provisorium Turnhalle / Garderobe — Energienachweis », Grolimund + Partner AG
(Liebefeld), V 1.0 du 20.08.2024, imprimé le 24.08.2024, pour l'AGG (Amt für Grundstücke und Gebäude du canton). Contenu :
- les formulaires officiels bernois :
  - EN-BE ;
  - une demande d'exception pour les panneaux photovoltaïques (PV) ;
  - EN-101 BE « gewichtete Gesamtenergieeffizienz » ×2, avec EN-101d (calcul de la ventilation) ;
  - EN-102b (preuve par système de l'isolation) ;
- la liste des parois (U) ;
- les plans ;
- le calcul du besoin de chaleur SIA 380/1:2016 avec le logiciel **Lesosai 2023** (certifié BFE/EnFK n° 1616), ponts thermiques
  compris, pour chacun des deux bâtiments.

**Les deux bâtiments** (le permis les décrit dans les mêmes termes) :

| | A — Provisoire de vestiaires en containers | B — Provisoire de la halle de sport, vestiaires compris |
|---|---|---|
| Durée | 3 ans (2026–2029) | 5 ans (2026–2031), le permis court à partir du début des travaux |
| Qui | autre fournisseur (pas dans notre LV) | **Spantech** : le LV couvre « Turnhallenprovisorium (2 Hallen), Garderobenanlage inkl. Duschen und Nebenräume » |
| Géométrie G+P | 19 containers 6,055 × 2,435 m en ligne (46,27 × 6,06 m), h 3,1 m | une seule zone de 1 858 m², h 7,89 m, vestiaires **dans** la halle (plan d'exemple) |
| Surface de référence énergétique (EBF) | 267,6 m² dans Lesosai, 286 m² dans EN-101 BE et dans le rapport AUE ⚠ incohérent | 1 858,4 m² |
| QH / QH,li (SIA 380/1) | 60,7 / 63,4 kWh/m² (**marge 4 %**) | 39,6 / 55,2 kWh/m² (marge 28 %) |
| Rapport surface d'enveloppe / EBF (Ath/AE) | 3,306 | 2,732 |

**Pourquoi c'est la référence de notre projet** :
- **le permis** (Stadt Bern, 25.07.2025, n° 2024-0425) intègre le rapport AUE du 19.12.2024 (« gelten als wiedergegeben und
  sind Bestandteil dieser Baubewilligung »). Ce rapport conclut que les deux provisoires respectent l'isolation thermique
  d'hiver des bâtiments neufs (KEnV art. 14, annexe 3), sur la base de ce dossier (EN-102b, preuve par système) ;
- **le contrat** (LV K02001, annexe VB02 du contrat Spantech) :
  - p. 2 : « Technische Varianten sind zulässig, sofern sie mindestens gleichwertig sind und die Baubewilligungsfähigkeit
    uneingeschränkt gewährleisten. **Der Auftragnehmer trägt die volle Verantwortung für die Bewilligungsfähigkeit** sowie
    für die Einhaltung sämtlicher behördlicher Anforderungen » ;
  - p. 5 : « Abweichungen zum baugenehmigten Planbeispiel müssen in Form eines Planaustausches bei der zuständigen Baubehörde bewilligt werden » ;
  - p. 5 : « **Für die gesamte Gebäudehülle gilt in allen Bereichen ein min. U-Wert von 0.2 W/m2K** (Abweichung zum
    Energiegesetz nur für temporäre Bauten) ». Le texte dit « min. », mais pour un U c'est forcément un maximum.
- **la Permabox de Berne** (22 box, emprise 324,9 m², rangée côté halle avec 5–10 cm d'air) est en fait la partie
  « vestiaires et annexes » du bâtiment B. Contrôle : les surfaces de ces locaux dans le plan G+P font 305 m², 22 × 14,74 m² =
  324 m² brut.

---

## 2. Comment G+P a fait (la méthode suisse)

**Le cadre** : loi bernoise sur l'énergie 2023, ordonnance cantonale KEnV, norme SIA 380/1:2016 (preuve par système, bâtiment
neuf, catégorie « Sportbau »), station climatique Berne-Liebefeld (SIA 2028). Deux preuves obligatoires :
1. **Isolation thermique d'hiver** : besoin de chaleur pour le chauffage QH ≤ valeur limite QH,li. Bilan mensuel :
   QH = QT (transmission) + QV (aération) − ηg·(Qi gains internes + Qs gains solaires).
   Ce n'est **pas** une limite de U ni de U moyen : une paroi à 0,20 passe si le bilan passe.
2. **Efficacité énergétique globale pondérée** (gGEE) : chauffage + ventilation + froid + éclairage + appareils, pondérés par
   l'énergie (électricité ×2), limite 50 kWh/m². Containers 48,4 et halle 45,8 ne passent qu'**avec** du PV (26 et 100 kWp).
   D'où la demande d'exception. Résultat : pas de PV sur la halle ; PV sur les containers, condition remplie par une
   modification du projet.

**Les hypothèses retenues**

| Élément | A — containers | B — halle (notre lot) |
|---|---|---|
| Toiture | U 0,15, « selon coupe type d'un container d'exemple » | U 0,20, panneau d'exemple |
| Murs | U 0,19 | U 0,20 |
| Plancher | U 0,13, **contre terre, b 0,82** (périmètre 105 m) | U 0,20, contre terre, b 0,53 |
| Fenêtres | Ug 1,0 ; Uf 1,30 dans la liste des parois, **2,5 dans Lesosai** ⚠ ; ψg 0,04 ; Uw 2,15 / 1,64 | plaques PC, Uw 1,48 (Ug 1,3), g 0,38 |
| Portes | **U 1,0** (11 portes, 18,7 m²) | **U 1,0** |
| Ponts thermiques | **catalogue BFE, « Vorgabewerte »** : acrotère 3.1-Z1 ψ 0,39 × 105 m ; 3.1-A1 ψ −0,06 × **234 m** ; socle 3.4-H9 ψ 0,03 × 105 m ; tableaux de fenêtres 5.x (0,07–0,15). Total 40,2 W/K = 19 % des pertes par transmission (H_T) | seulement les tableaux de fenêtres (21,4 W/K) + 26 ponts ponctuels χ 0,30 (b 0,53) ; **aucune arête** |
| H_T | 208,5 W/K → U moyen ≈ 0,24 | 1 170 W/K → U moyen ≈ 0,23 |
| Usage | standard SIA « Sportbau » : θi 18 °C ; 0,70 m³/h·m² ; ventilation réelle 0,95 m³/h·m² | idem ; ventilation réelle 0,57 m³/h·m² (EN-101 BE) |
| Ventilation (EN-101d) | 2 650 m³/h, récupération de chaleur 0,72, débit thermiquement efficace 229 m³/h | 4 550 + 5 000 m³/h, 0,72 |
| Puissance de chauffage | 25,2 W/m² à θe −7 °C | 19,5 W/m² |

**Deux grandeurs se retrouvent dans leurs chiffres**, utiles pour la suite :
- les deux bâtiments donnent la même chose : QT·AE / H_T ≈ **78 000 Kh/an**, soit 60,8 × 267,6 / 208,5 et
  49,1 × 1 858 / 1 170. Donc **1 W/K de pertes en plus ≈ 78 kWh/an de transmission en plus** (θi 18 °C, Berne-Liebefeld) ;
- leurs deux valeurs limites suivent exactement QH,li = (16 + 14 · Ath/AE) × 1,018 : 63,41 et 55,22 recalculées. Le
  1,018 = la « correction de température 1,8 % » imprimée par Lesosai. **Reconstitué, pas lu dans SIA 380/1** : à confirmer
  sur la norme avant tout usage.

---

## 3. Relecture critique du dossier G+P

**Ce qui est solide** (c'est un vrai dossier pour l'autorité) :
- dossier complet et signé ;
- logiciel certifié ;
- bilan mensuel ;
- protection d'été déclarée ;
- ventilation avec récupération de chaleur calculée ;
- efficacité globale et exception PV argumentées (amortissement 11 et 15 ans) ;
- conventions cohérentes. Les dimensions sont extérieures : toiture des containers 280,1 m² = 46,265 × 6,055. L'EBF exclut le
  local technique : 280,1 − 12,5 = 267,6. **C'est la même convention que notre module (dimensions extérieures, ψe)**, donc
  nos ψ peuvent être repris tels quels.

**Ce qui est faible, vu par un ingénieur senior** :
1. **Ce ne sont pas des box réelles.** Les trois parois sont des « Annahmen » (container d'exemple, panneau d'exemple). G+P
   écrit lui-même : les U, λ et épaisseurs « werden entsprechend in der Submission ausgeschrieben ». **C'est le fournisseur qui
   doit les prouver**, c'est-à-dire nous pour le bâtiment B.
2. **Les ponts thermiques sont ceux d'un bâtiment classique.**
   - Le catalogue BFE ne connaît ni les poteaux acier traversants, ni les rives acier des box, ni les jonctions entre box,
     ni les pieds.
   - Sur la halle : zéro pont d'arête.
   - Sur les containers : un ψ négatif (−0,06, « toiture plate, façade compacte ») appliqué sur 234 m. Cette longueur ne
     correspond à aucune arête de toiture : le pourtour fait 105 m. C'est probablement les jonctions entre containers,
     comptées comme un **gain** de −14 W/K. À clarifier.
   - Ce que nous mesurons, nous, sur la Permabox (02.12.2026) :
     - jonction de deux box (poteaux en contact) : ψ 1,12 ;
     - jonction de toiture entre box : ψ 1,10 ;
     - jonction de plancher : ψ 0,60 ;
     - rive haute, canal ouvert : ψ 1,0.
3. **Le plancher est compté « contre terre » (b 0,82).** Or les containers posent sur des fondations, sur 30–50 cm de gravier
   (LV). Sans plinthe fermée, le dessous est ventilé : on est plus près de b ≈ 1 (EN ISO 13370, plancher sur vide sanitaire).
   C'est optimiste.
4. **Des incohérences dans le dossier lui-même** :
   - EBF 267,6 / 286 m² ;
   - Uf 1,3 / 2,5 ;
   - « Kanton: Aargau » sur la page de garde Lesosai de la halle (la station climatique, Berne-Liebefeld, est juste) ;
   - halle en une zone à 7,89 m de haut, vestiaires compris (volume surestimé).
5. **Le dossier ne vérifie pas l'humidité** (normal pour un Energienachweis, mais c'est le premier risque de douches dans
   des box en acier). G+P le dit : « Die Notwendigkeit und Lage einer Feuchteisolation liegt in der Verantwortung des
   Bauingenieurs ».
6. **Le permis repose sur un autre concept technique que le LV** :
   - permis : chauffage et froid par la ventilation (pompe à chaleur réversible à détente directe, récupération de chaleur 72 %) ;
   - LV : pompe à chaleur air-air (halle) ou air-eau (vestiaires) avec radiateurs, « ohne Kühlung », **8 volumes/h dans les
     vestiaires et les douches**, 22 °C minimum vestiaires et douches, 16 °C halles.

   Si le concept réel change, les formulaires de l'efficacité globale et des installations (EN-101 BE, EN-103, EN-105, EN-110)
   changent aussi.
7. **La marge des containers n'est que de 4 %** (60,7 / 63,4) avec les ponts du catalogue. Avec les vrais ponts d'un container
   en acier, le fournisseur du bâtiment A sera très probablement dans la même situation que nous.

---

## 4. Notre module face à cette méthode, sujet par sujet

| Sujet | G+P (SIA 380/1, Lesosai) | Module VEM | Lecture |
|---|---|---|---|
| **Ce qu'on compare à l'exigence** | QH ≤ QH,li (la loi) ; U ≤ 0,20 par paroi, repris dans le LV | **U moyen ponts compris ≤ 0,20** ; U max par paroi seulement si on saisit une « exigence » (T17) | ❌ **à changer** : notre verdict principal ne correspond ni au contrat ni à la loi (§ 6) |
| U des parois | hypothèses (coupes types) | 1D + **2D avec l'ossature acier répétitive** (EN ISO 6946 interdit la méthode combinée pour du métal) | ✅ VEM meilleur ; et c'est bien le U « de la paroi » au sens suisse (ossature répétitive comprise) |
| Ponts linéaires | valeurs par défaut du catalogue BFE | **2D endroit par endroit** (EN ISO 10211), capots, variantes | ✅ VEM bien meilleur pour des box acier |
| Ponts ponctuels | 26 × 0,30 (halle), 0 (containers) | 3D : angles, jonctions, niveaux, pieds, traversées | ✅ VEM meilleur |
| Dessous du plancher | contre terre, b 0,82 / 0,53 | EN ISO 13370 ouvert / plinthe / fermé | ✅ VEM plus juste ; il faut le vrai détail de Berne |
| Fenêtres, portes | Uw calculé (Ug, Uf, ψg, cadre) ; portes 1,0 | portes « U nécessaire », classes ; Uw calculé seulement dans le « bâtiment saisi » | ≈ ; manque Uw par fenêtre dans l'étude Viewbox |
| Climat | SIA 2028 Berne-Liebefeld (mensuel, rayonnement par orientation), θe −7 °C | NASA POWER mensuel, défaut −8 / 0 °C | ≈ pour la physique ; ❌ pour une preuve suisse (SIA 2028 exigé) |
| Usage | standard SIA (18 °C) | par local (vestiaire et douche 22 °C, sport 18 °C), personnes, débits | ✅ VEM plus réaliste ; il faut **les deux** : standard pour la preuve, réel pour l'humidité et la puissance |
| Pertes par aération / ventilation (QV, H_V) | oui, avec récupération de chaleur | **non** | ❌ manque |
| Bilan énergétique (QT, QV, Qi, Qs, η, QH) | oui, mensuel | **non** | ❌ manque |
| Puissance de chauffage | oui (W/m²) | **non** | ❌ manque, et le LV nous demande de dimensionner : « Leistungsdimensionierung durch Unternehmer gemäß Energiebedarf » |
| Protection d'été | déclaration globale (SIA 382/1, SIA 180) | non | ⚪ plus tard |
| Humidité (moisissure, Glaser, séchage, couches) | **non** (exclu) | oui : fRsi par endroit, Glaser mensuel, réserve de séchage, fiches de couches | ✅ c'est notre point fort ; à alimenter avec les conditions du LV |
| Efficacité globale, PV, eau chaude | oui (formulaires) | non | ⚪ hors enveloppe : à lister dans le rapport comme conditions du permis |
| Format de sortie | formulaires EN + impression Lesosai signée | rapport VEM FR / EN / DE + Excel | ❌ il manque un **dossier repris tel quel par l'ingénieur énergie** (liste des parois et des ponts au format SIA) |
| Validation | logiciel certifié | tests internes, pas encore les cas de la norme EN ISO 10211 annexe C | ❌ à faire (§ 7, lot E) |

---

## 5. Ce que ça veut dire pour le projet de Berne (chef de projet senior)

Les chiffres VEM viennent de la comparaison du 02.12.2026 (`PLAN.md`), modèle réel avec les hypothèses du pré-calcul :
portes U 2,0, sans capots, toutes les façades à l'extérieur. **L'étude a bougé depuis** (capots, réisolation intérieure,
façade contre la halle) : il faut relancer l'étude actuelle avant de conclure.

| # | Risque | Ce qu'on sait | Ce qu'il faut faire |
|---|---|---|---|
| R1 | **U 0,20 du contrat, paroi par paroi** ⚠ *chiffres du modèle de décembre = autre projet (correction en tête)* | mur 0,176 ✅ ; toiture avec traverses C 0,323 ❌ ; plancher avec solives 0,428 ❌ | relancer l'étude actuelle ; chercher dans « Solutions » ce qui ramène toiture et plancher ≤ 0,20 (isolant continu sous les solives, au-dessus ou sous les traverses) ; trancher avec le client ce que veut dire « in allen Bereichen » (Q1) |
| R2 | **La preuve du permis ne tient peut-être plus** ⚠ *chiffres du modèle de décembre = autre projet (correction en tête)* | marge du permis de la halle ≈ 29 000 kWh/an ≈ **370 W/K**. Les ponts de la Permabox que la méthode catalogue ne voit pas : jonctions de toiture 149 + poteaux 67 + jonctions de plancher 82 + angles rentrants 7 = **≈ 305 W/K ≈ 80 % de la marge**. Box entières (780 W/K) contre « 0,20 partout » sur leur enveloppe (≈ 194 W/K) : ≈ +590 W/K, soit ≈ +46 000 kWh/an > marge | la variante « box en annexe » change de toute façon la géométrie de la preuve : demander à l'AGG / à l'architecte ASP si un échange de plans avec un nouveau formulaire EN-102b est exigé, et qui le fait (Q2). Le LV met la responsabilité sur nous |
| R3 | Annexe calculée seule ⚠ *chiffres du modèle de décembre = autre projet (correction en tête)* | si l'autorité fait calculer l'annexe comme une zone à part : QT ≈ 780 × 78 000 / 324 ≈ 188 kWh/m² contre QH,li ≈ 59 (Ath/AE ≈ 3,0) | même action que R2 ; montre que les ponts aux jonctions décident de tout |
| R4 | **Portes à U 1,0 dans le dossier du permis** | le pré-calcul de Berne prenait 2,0 | vérifier les portes extérieures prévues (fiche, U réel) |
| R5 | **Le concept de chauffage et de ventilation diffère du permis** | permis : chauffage et froid par la ventilation, récupération de chaleur 72 % ; LV : radiateurs, pas de froid, 8 volumes/h | coordonner avec Fortil (MEP) ; mise à jour des formulaires EN-101 BE, EN-103 et EN-105 ; puissance de chauffage à dimensionner par Spantech |
| R6 | **Eau chaude ≥ 50 % renouvelable** (condition AUE, contraignante) | LV : un chauffe-eau thermodynamique (COP ≥ 3,8) par local de douche, 2 700 l/jour à 60 °C | à suivre avec le MEP ; hors module thermique |
| R7 | **Humidité des douches** | personne ne la vérifie (G+P l'exclut) ; douches à 22 °C, box en acier, points froids mesurés : fRsi 0,23 rive haute avec canal ouvert, 0,28 aux poteaux | étude VEM avec les conditions du LV (22 °C, 8 volumes/h, humidité réelle), capots aux endroits à risque |
| R8 | Dates | LV : occupation le 01.07.2027, démontage en août 2030 (36 mois) ; permis de 5 ans à partir du début des travaux | rien à faire, noter que l'allègement « ≤ 3 ans » (KEnV art. 17 al. 1 let. c, cité par l'AUE) ne vaut **pas** pour la halle, autorisée 5 ans |

**Pour le bâtiment A (l'autre fournisseur)** : mêmes faiblesses (container d'exemple, ponts du catalogue, plancher « contre
terre »), marge de 4 %, et PV obligatoire sur les toitures (condition AUE). C'est un bon exemple de ce que donne la méthode
classique appliquée à des box : la preuve passe sur le papier, le bâtiment réel peut ne pas passer.

---

## 6. Est-ce qu'on fait « de la bonne manière » ?

**Le calcul : oui.**
- La physique du module (2D/3D aux endroits réels, ossature acier répétitive dans le U, capots, fRsi, Glaser) est ce qu'un
  bureau d'études sérieux devrait faire pour des box en acier. C'est plus juste que des valeurs de catalogue.
- Les conventions sont compatibles avec la Suisse (dimensions extérieures, ψe, facteurs b).

**Le cadre : non, sur trois points.**

1. **On juge sur la mauvaise grandeur.**
   - Le verdict principal compare un U moyen ponts compris à 0,20.
   - Ni le contrat ni la loi ne sont écrits comme ça : le contrat parle du U des parois, la loi du besoin de chaleur.
   - Effet : un U moyen ponts compris paraît toujours « bien trop mauvais » face à une limite écrite pour le U des parois,
     alors qu'au sens du contrat il faut regarder paroi par paroi ; et l'effet des ponts sur le bilan n'apparaît pas à part.
     (Le 0,80 de décembre, cité ici d'abord, est celui d'un autre projet : correction en tête.)
   - À changer : afficher **trois résultats séparés** :
     - U de chaque paroi comparé à l'exigence applicable ;
     - ponts thermiques et H_T, avec leur effet sur le bilan ;
     - U moyen, comme simple indicateur interne.

     Le verdict suit l'exigence réellement applicable, saisie avec sa source.
2. **On ne fait pas le bilan énergétique.** Sans pertes par aération, gains, besoin mensuel et puissance, on ne peut répondre
   ni à « le permis tient-il ? » ni à « quelle puissance de chauffage ? ».
3. **Nos résultats ne vont pas dans le circuit suisse.** La preuve officielle se fait avec un logiciel certifié (Lesosai ou
   équivalent) par l'ingénieur énergie. Notre module ne remplacera pas ça à court terme. Mais il peut lui fournir ce qui manque
   dans son calcul : des U et des ψ calculés pour les vraies box, au lieu de valeurs de catalogue.

---

## 7. Proposition de suite (à décider, rien n'est commencé)

Par ordre de valeur pour Berne :

| Lot | Contenu | Pourquoi |
|---|---|---|
| **A — Trois verdicts** | jeu d'exigences « Contrat Berne LV K02001 : U ≤ 0,20 pour murs, toiture, plancher » avec sa source (le mécanisme T17 existe déjà) ; verdict principal = exigence applicable ; U moyen affiché comme indicateur ; bilan qui sépare « parois », « ponts », « portes et fenêtres » | corrige l'erreur de cadre (§ 6.1) ; petit |
| **B — Dossier pour l'ingénieur énergie (SIA 380/1)** | export Excel + annexe PDF en allemand : liste des parois (codes A1 / B1 / C1 / D1 / E1 comme Lesosai, couches, U), liste des ψ typés L1–L5 (longueur, b, ψ calculé, détail), liste des χ, surfaces par orientation, EBF, Ath/AE, fenêtres (Ug, Uf, ψg) | permet à G+P (ou à un autre ingénieur) de mettre à jour le formulaire EN-102b avec nos vraies valeurs ; c'est ce qui sécurise le permis |
| **C — Données de Berne dans l'étude** | 22 °C vestiaires et douches, halle voisine à 16 °C (chiffre du LV : c'est la « température légère » de la halle), 8 volumes/h, θe −7 °C (Lesosai, Berne-Liebefeld), portes U 1,0 comme hypothèse du permis | les données sont dans le contrat ; aujourd'hui on les devine |
| **D — Ventilation, bilan indicatif, puissance** | H_V avec récupération de chaleur ; bilan mensuel QT / QV / Qi / Qs / η / QH (méthode mensuelle EN ISO 13790 / 52016-1) ; comparaison à QH,li **avec des valeurs saisies et sourcées** ; puissance de chauffage par local | répond à « le permis tient-il ? » et à la puissance demandée par le LV. Clairement marqué « indicatif, la preuve officielle reste au logiciel certifié » |
| **E — Validation sur des références suisses** | recalculer avec notre moteur 2D les détails du catalogue BFE utilisés par G+P (3.1-Z1 0,39, 3.1-A1 −0,06, 3.4-H9 0,03, 5.1-I1 0,12…) et les cas de la norme EN ISO 10211 annexe C | montre à un ingénieur suisse que notre moteur retombe sur ses références avant de lui proposer nos ψ pour les box. Il faut le PDF du catalogue et la norme |
| F — plus tard | protection d'été ; efficacité globale, PV, eau chaude listés comme conditions du permis dans le rapport | moins urgent |

**Action projet immédiate (sans code)** : relancer l'étude Berne actuelle dans VEM et noter U mur / toiture / plancher,
H_T, ponts par type. Puis poser les questions du § 8 avant de choisir entre les lots.

---

## 8. Questions à poser

| # | À qui | Contexte | Question | Décision attendue |
|---|---|---|---|---|
| Q1 | AGG / architecte ASP | LV p. 5 « min. U-Wert von 0.2 in allen Bereichen » | Confirmez-vous qu'il s'agit d'un U **maximum**, par paroi opaque, ossature répétitive comprise, ponts thermiques non compris ? Portes et fenêtres exclues ? Le dossier G+P prend 1,0 et 1,48–2,15 | lecture écrite de l'exigence |
| Q2 | AGG / ASP / Bauinspektorat de la ville de Berne | variante Spantech : box en annexe hors de la halle, contre « dans la halle » dans le permis | Faut-il un échange de plans avec un nouveau formulaire EN-102b ? Qui le fait (G+P pour le client ou Spantech) ? Avant quelle date ? | démarche et responsable |
| Q3 | G+P | leur méthode utilise les valeurs par défaut du catalogue | Acceptez-vous des ψ calculés (EN ISO 10211) pour les jonctions des box ? Sous quel format pour Lesosai ? | format du lot B |
| Q4 | Fortil (MEP) | LV : radiateurs, pas de froid, 8 volumes/h ; permis : chauffage et froid par la ventilation, récupération de chaleur 72 % | Quel concept est retenu ? Qui met à jour les formulaires EN-101 BE, EN-103, EN-105 et EN-110 ? Quelle puissance de chauffage, sur quelles pertes ? | concept CVC et données d'entrée |
| Q5 | interne | dessous des box sur 30–50 cm de gravier | Plinthe fermée, ouverte, hauteur du vide ? | b du plancher (EN ISO 13370) |
| Q6 | interne | portes extérieures de la Permabox | Produit et U réel (permis 1,0 ; pré-calcul 2,0) ? | U des portes |
| Q7 | interne | humidité des douches | Ventilation 8 volumes/h en continu ou seulement aux heures d'usage ? Fréquence des douches ? | humidité de calcul des douches |

---

## 9. Registre des références et limites de cette analyse

| Réf. | Document | Version / date | Où | Accès |
|---|---|---|---|---|
| P1 | G+P, Energienachweis Provisorium Turnhalle / Garderobe (formulaires, Lesosai ×2, liste des parois, plans) | V 1.0, 20.08.2024, imprimé le 24.08.2024 | SharePoint › 6083RBERNSGE › 3 - Suppliers › MEP › Fortil Group › Working folder › Spantech Input and Contract | texte intégral lu ; **coupes des parois (images) non lues** |
| P2 | AUE, Amtsbericht Energie, G24250 / eBau 206239 | 19.12.2024 | même dossier | lu intégralement |
| P3 | Stadt Bern, Ordentliche Baubewilligung n° 2024-0425 | 25.07.2025 | SharePoint › Joint quoting › … › DOCS - Architekten 14-09-26 | lu intégralement |
| P4 | LV K02001_A_GN_P « Temporäre, Provisorische Turnhallen mit Garderoben- und Duschanlagen » (annexe VB02 du contrat) | dans le contrat signé | SharePoint › 6083RBERNSGE › 2 - Client › 2.2 - Contract › Annex documents | lu (14 p.) |
| L1 | KEnV Berne (BSG 741.111) art. 14, 16, 17 al. 1 let. c, 21 al. 3, 28, 30 + annexe 7, 31a, annexe 3 | — | belex.sites.be.ch | **référence identifiée par P2, texte non consulté** (belex et lexfind ne sont pas autorisés par le réseau de la session) |
| L2 | KEnG Berne art. 36 ; BauG art. 26 | — | — | via P2, non consulté |
| N1 | SIA 380/1:2016 | 2016 | norme payante | identifiée, non consultée ; QH,li **reconstitué** depuis P1 |
| N2 | SIA 2028, SIA 2024, SIA 387/4, SIA 382/1, SIA 180 | — | normes payantes | identifiées par P1, non consultées |
| C1 | BFE, Wärmebrückenkatalog (codes 3.1-Z1, 3.1-A1, 3.4-H9, 5.1–5.3) | — | — | cité par P1, non consulté |
| I1 | VEM, comparaison Berne du 02.12.2026 | — | `docs/thermique/PLAN.md` | interne |

**Limites** :
- les chiffres VEM de Berne datent du 02.12.2026 ; l'étude a changé depuis et le modèle n'est pas dans ce conteneur
  (`test-models/` vide). Ils doivent être recalculés ;
- les ordres de grandeur du § 5 négligent le facteur d'utilisation des gains (proche de 1 en hiver) ;
- aucune conclusion réglementaire n'est tirée : ce document ne dit pas si le projet est conforme. Il montre où regarder et
  qui doit trancher.
