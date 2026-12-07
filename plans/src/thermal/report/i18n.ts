// Textes du rapport de l'étude thermique (T8), français / anglais / allemand. Tous les textes fixes sont ici ; les
// valeurs viennent du calcul. Les noms saisis dans la bibliothèque (parois, produits) restent tels quels ; les
// matériaux de la base ont leur nom dans les trois langues. Pur.
import type { Verdict } from '../core/records';
import type { BridgeClass, EnvelopeElement } from '../core/envelope';
import type { ClimateAuto, UseKey } from '../core/zones';
import type { Lang } from '../../structure/report/i18n';
import { fmtNumber } from '../core/units';

export type { Lang };

/** Nombre dans la langue du rapport (virgule FR / DE, point EN), signe moins typographique. */
export function nb(lang: Lang, v: number | undefined, d = 2): string {
  if (v === undefined || !Number.isFinite(v)) return '—';
  const s = fmtNumber(v, d);
  return lang === 'en' ? s.replace(/(\d),(\d)/g, '$1.$2').replace(/(\d) (\d)/g, '$1,$2') : s;
}

export interface ThermalLabels {
  watermark: string;
  coverTitle: string;
  coverSubtitle: string;
  coverWarning: string;
  header: { number: string; client: string; project: string };
  footer: string;
  coverFields: { client: string; project: string; number: string; address: string; place: string; model: string; variant: string; author: string; date: string; software: string };
  variant: { compact: string; detailed: string };
  verdict: Record<Verdict, string>;
  verdictSentence: Record<Verdict, string>;
  coverPages: (main: number, annex: number, a3: number) => string;
  toc: string;
  record: { combination: string; elements: string };
  elements: Record<EnvelopeElement, string>;
  classes: Record<BridgeClass, string>;
  uses: Record<UseKey, string>;
  // sections
  s: {
    summary: string;
    basis: string;
    norms: string;
    conventions: string;
    climate: string;
    rooms: string;
    target: string;
    envelope: string;
    envelopePlan: string;
    facades: string;
    surfaces: string;
    lengths: string;
    parts: string;
    walls: string;
    roof: string;
    floor: string;
    openings: string;
    bridges: string;
    bridgeOverview: string;
    moisture: string;
    surfaceMoisture: string;
    interstitial: string;
    caps: string;
    capsPlan: string;
    balance: string;
    solutions: string;
    plan: string;
    levers: string;
    notVerified: string;
    toVerify: string;
    confirmed: string;
    missing: string;
    warnings: string;
    annex: string;
    allRecords: string;
    allLocations: string;
    sources: string;
  };
  t: {
    intro: (n: number, levels: number, place: string) => string;
    keyFigures: string;
    Umean: string;
    target: string;
    eta: string;
    Req: string;
    HT: string;
    area: string;
    bridgesShare: string;
    doorNeeded: string;
    doorNeededNone: string;
    doorRecommended: string;
    weighsMost: string;
    mouldSummary: (risk: number, capped: number, locs: number) => string;
    mouldNone: string;
    comparedQuantity: (target: string) => string;
    reasonFail: (u: string, t: string) => string;
    reasonOk: (u: string, t: string) => string;
    reasonLimit: string;
    reasonIncomplete: string;
    reasonSuggested: string;
    normsList: string[];
    conventionsList: string[];
    rsTable: { face: string; flow: string; value: string; rows: Array<[string, string, string]> };
    climateRows: { place: string; thetaE: string; thetaEMould: string; source: string };
    roomsCols: string[];
    heated: string;
    unheated: string;
    targetSource: string;
    envelopeIntro: string;
    surfacesCols: string[];
    lengthsCols: string[];
    unheatedNote: string;
    wallIntro: (name: string) => string;
    layersCols: string[];
    layerAir: string;
    framingLine: (txt: string) => string;
    wallSectionCaption: (name: string) => string;
    /** coupe en matériaux d'une période (toiture, plancher) ou d'une jonction */
    materialCaption: (name: string) => string;
    roofSectionName: string;
    floorSectionName: string;
    battenShort: string;
    wallFraming: (framing: string, spacing: string, u: string) => string;
    wallDrawnNote: string;
    /** pose de la paroi dessinée : out = débord en mm (texte) ou null = à fleur */
    wallPose: (out: string | null, posts: boolean, rims: boolean) => string;
    displayLegend: { vapour: string; membrane: string; outside: string; batten: string };
    /** lattage dans une couche (compté) / dans la lame ventilée (hors calcul) */
    battensIn: (w: string, spacing: string, counted: boolean) => string;
    framingWords: Array<[string, string]>;
    studsIn: (name: string, spacing: string) => string;
    ventedLayer: (t: string) => string;
    notCalculated: string;
    sectionSides: { inside: string; outside: string };
    /** étiquettes écrites dans l'air des coupes calculées */
    airLabels: { inside: string; outside: string };
    roofIntro: string;
    floorIntro: string;
    periodLine: (u: string, w: string) => string;
    roofBuild: (ins: string, joist: string, panel: string, membrane: string) => string;
    floorBuild: (board: string, ins: string, joist: string, under: string, channel: string) => string;
    floorChannel: { filled: string; underFlange: string };
    noUnder: string;
    under: (t: number) => string;
    lining: (t: number) => string;
    openingsCols: string[];
    doorFrom: { custom: string; class: string; recommended: string; best: string; default: string };
    glazingFrom: { typed: string; single: string };
    doorPsi: (psi: string) => string;
    bridgesIntro: string;
    bridgesCols: string[];
    capsCount: (capped: number, n: number) => string;
    detailCaption: (name: string) => string;
    detailFacts: (psi: string, fRsi: string, tsi: string) => string;
    capVariants: string;
    tempLegend: (thetaE: string, thetaI: string) => string;
    coldPoint: string;
    /** jonction entre niveaux : vide fermé (hauteur du vide), vide ouvert, à vérifier */
    stackNote: (gap: string) => string;
    stackNoteBand: (gap: string, band: string) => string;
    stackOpen: string;
    verifyStack: (gap: string) => string;
    /** hypothèse confirmée dans l'étude (Bilan › Questions) */
    confirmedLine: (what: 'glazing' | 'door-class' | 'door-pose' | 'stack' | 'underfloor', value: string | undefined, by: string, date: string) => string;
    verifyStackBand: (gap: string, band: string) => string;
    verifyStackOpen: string;
    moistureIntro: string;
    roomsMouldCols: string[];
    riskCols: string[];
    noRisk: string;
    /** parties courantes (au droit des gîtes / solives / montants) */
    fieldsIntro: string;
    fieldsCols: string[];
    fieldElements: { wall: string; roof: string; floor: string };
    fieldOk: string;
    fieldRisk: string;
    fieldsRisk: (n: number) => string;
    glaserIntro: (room: string, ti: string, phi: string, te: string, phe: string) => string;
    glaserCols: string[];
    glaserElements: { wall: string; roof: string; floor: string };
    glaserStatus: { sealed: string; barrier: string; none: string; cond: string; missing: string; dries: (max: string) => string; notDry: (left: string) => string; noneMonthly: string };
    glaserAt: { surfaceIn: string; surfaceOut: string; between: (a: string, b: string) => string; in: (a: string) => string };
    glaserMonths: (src: string) => string;
    /** climat mensuel trouvé par la recherche du lieu (NASA POWER) : source dans la langue du rapport */
    powerSource: (a: ClimateAuto) => string;
    glaserNoMonths: string;
    glaserMissing: (names: string) => string;
    glaserNote: string;
    glaserVerify: (element: string) => string;
    foilVerify: (element: string, layer: string) => string;
    glaserLegend: { psat: string; p: string; inside: string; outside: string };
    riskLeft: (n: number) => string;
    capsIntro: string;
    capsCols: string[];
    noCaps: string;
    capsNote: string;
    balanceIntro: string;
    balanceCols: string[];
    total: string;
    solutionsIntro: string;
    leversCols: string[];
    planCols: string[];
    planReached: string;
    planNotReached: string;
    noSolutions: string;
    notVerifiedList: string[];
    pointsNotVerified: { done: string; off: string };
    pointsTitle: string;
    pointsIntro: string;
    pointsCols: string[];
    pointKinds: Record<'corner-out' | 'corner-in' | 'box-junction', string>;
    pointZones: Record<'top' | 'bottom' | 'stack', string>;
    otherWalls: string;
    otherWallsCols: string[];
    sideHeated: (letter: string) => string;
    sideUnheated: (letter: string, b: string) => string;
    elementsTitle: string;
    elementsIntro: string;
    elementsCols: string[];
    elementWhere: { foot: string; wall: string; roof: string; floor: string };
    elementMissing: string;
    elementDefault: { foot: string; through: string };
    elementsTotal: (h: string) => string;
    elementsNotVerified: { done: string; off: string };
    pointsTotal: (h: string) => string;
    noCap: string;
    verifyMaterial: (name: string) => string;
    verifyGlazingTyped: (u: string) => string;
    verifyGlazingSingle: string;
    verifyDoorClass: (u: string) => string;
    verifyDoorPsi: (psi: string) => string;
    missingWall: string;
    missingDetail: (cls: string) => string;
    missingPeriod: (el: string) => string;
    reserve: string;
    locationsCols: string[];
    sourcesCols: string[];
    statusKnown: string;
    statusSuggested: string;
    statusMissing: string;
    yes: string;
    no: string;
    perUnit: { m: string; m2: string; piece: string };
  };
  rec: {
    U: (name: string) => string;
    Ueq: (name: string) => string;
    psi: (name: string) => string;
    fRsi: (name: string) => string;
    HT: string;
    Umean: string;
    clauseU: string;
    clauseUeq: string;
    clausePsi: string;
    clauseFRsi: string;
    clauseHT: string;
    dimsExt: string;
  };
  warnings: Array<[RegExp, (m: RegExpMatchArray) => string]>;
}

const FR: ThermalLabels = {
  watermark: 'Pré-étude interne — non vérifiée par un ingénieur',
  coverTitle: 'Étude thermique',
  coverSubtitle: 'Enveloppe des Viewbox : parois, ponts thermiques, humidité de surface, solutions',
  coverWarning: 'PRÉ-ÉTUDE INTERNE — NON VÉRIFIÉE PAR UN INGÉNIEUR',
  header: { number: 'N° projet', client: 'Client', project: 'Projet' },
  footer: 'Viewbox International SA · Étude thermique VEM',
  coverFields: { client: 'Client', project: 'Projet', number: 'N° projet', address: 'Adresse', place: 'Lieu / climat', model: 'Modèle', variant: 'Version', author: 'Établi par', date: 'Date', software: 'Logiciel' },
  variant: { compact: 'rapport', detailed: 'rapport détaillé (avec annexe)' },
  verdict: { ok: 'atteint', limit: 'limite', fail: 'pas atteint', incomplete: 'incomplet' },
  verdictSentence: { ok: 'Objectif atteint', limit: 'Objectif tout juste atteint ou à confirmer', fail: 'Objectif pas atteint', incomplete: 'Étude incomplète' },
  coverPages: (m, a, a3) => `${m} pages${a ? ` + annexe ${a} pages` : ''}${a3 ? ` + plan des capots (${a3} A3)` : ''}`,
  toc: 'Sommaire',
  record: { combination: 'Cas', elements: 'Éléments' },
  elements: { wall: 'Murs', roof: 'Toiture', floor: 'Plancher', door: 'Portes', glazing: 'Vitrages' },
  classes: {
    'box-junction': 'Jonctions de box en façade (poteaux)',
    'corner-out': 'Angles sortants',
    'corner-in': 'Angles rentrants',
    'roof-edge': 'Rive haute',
    'floor-edge': 'Rive basse',
    'roof-junction': 'Jonctions de toiture entre box',
    'floor-junction': 'Jonctions de plancher entre box',
    'stack-edge': 'Jonctions entre niveaux',
    'door-install': 'Pose des portes',
  },
  uses: { bureau: 'Bureau / accueil', reunion: 'Salle de réunion / lounge', couloir: 'Couloir / circulation', vestiaire: 'Vestiaire', douche: 'Douches / sanitaires', sport: 'Salle de sport', stockage: 'Stockage', technique: 'Local technique', autre: 'Autre' },
  s: {
    summary: 'Synthèse',
    basis: 'Bases et hypothèses',
    norms: 'Normes et méthode',
    conventions: 'Conventions',
    climate: 'Climat',
    rooms: 'Locaux',
    target: 'Objectif',
    envelope: 'Enveloppe',
    envelopePlan: 'Plan de l’installation',
    facades: 'Façades',
    surfaces: 'Surfaces',
    lengths: 'Longueurs des ponts thermiques',
    parts: 'Parois',
    walls: 'Murs',
    roof: 'Toiture',
    floor: 'Plancher',
    openings: 'Portes et vitrages',
    bridges: 'Ponts thermiques',
    bridgeOverview: 'Vue d’ensemble',
    moisture: 'Humidité de surface et condensation',
    surfaceMoisture: 'Humidité de surface (moisissure, condensation en surface)',
    interstitial: 'Condensation dans les parois (Glaser)',
    caps: 'Capots isolants',
    capsPlan: 'Plan des capots',
    balance: 'Bilan de l’enveloppe',
    solutions: 'Solutions',
    plan: 'Plan pour atteindre l’objectif',
    levers: 'Solutions évaluées une à une',
    notVerified: 'Non vérifié et réserves',
    toVerify: 'Données à vérifier',
    confirmed: 'Hypothèses confirmées',
    missing: 'Données manquantes',
    warnings: 'Remarques',
    annex: 'Annexe — détail des calculs',
    allRecords: 'Formules',
    allLocations: 'Endroits des ponts thermiques',
    sources: 'Matériaux et produits utilisés',
  },
  t: {
    intro: (n, l, p) => `Installation de ${n} Viewbox chauffée${n > 1 ? 's' : ''} sur ${l} niveau${l > 1 ? 'x' : ''}, ${p}. Les surfaces et les ponts thermiques sont tirés du modèle SketchUp analysé ; chaque pont thermique est calculé en 2D (volumes finis, EN ISO 10211).`,
    keyFigures: 'Chiffres clés',
    Umean: 'U moyen de l’enveloppe, ponts thermiques compris',
    target: 'Objectif',
    eta: 'Taux U moyen / objectif',
    Req: 'R équivalent = 1 / U moyen (Rsi + Rse compris)',
    HT: 'H_T (coefficient de transmission)',
    area: 'Surface de l’enveloppe (dimensions extérieures)',
    bridgesShare: 'Part des ponts thermiques dans H_T',
    doorNeeded: 'U des portes nécessaire pour atteindre l’objectif (le reste inchangé)',
    doorNeededNone: 'même une porte parfaite ne suffit pas',
    doorRecommended: 'Classe de porte conseillée',
    weighsMost: 'Ce qui pèse le plus',
    mouldSummary: (r, c, n) => `${n} endroits contrôlés : ${r ? `${r} avec un risque de moisissure ou de condensation` : 'aucun risque de moisissure ou de condensation'}${c ? `, ${c} capotés` : ''}.`,
    mouldNone: 'Aucun pont thermique calculé.',
    comparedQuantity: (t) => `Grandeur comparée : U moyen de l’enveloppe en W/m²K = H_T / A, ponts thermiques compris, Rsi et Rse compris, dimensions extérieures, objectif ≤ ${t}.`,
    reasonFail: (u, t) => `U moyen ${u} W/m²K > objectif ${t} W/m²K.`,
    reasonOk: (u, t) => `U moyen ${u} W/m²K ≤ objectif ${t} W/m²K.`,
    reasonLimit: 'Moins de 5 % de marge sur l’objectif.',
    reasonIncomplete: 'Des données manquent : le résultat n’est pas complet (voir « Données manquantes »).',
    reasonSuggested: 'Des valeurs sont encore « à vérifier » : le verdict reste au mieux « limite ».',
    normsList: [
      'EN ISO 6946:2017 — résistance et coefficient de transmission thermiques des parois (méthode de calcul)',
      'EN ISO 10211:2017 — ponts thermiques, calcul numérique détaillé (2D, volumes finis)',
      'EN ISO 13788:2012 — température superficielle pour éviter l’humidité critique et la condensation',
      'EN ISO 13789:2017 — coefficient de transmission de l’enveloppe H_T',
      'EN 14509:2013 — panneaux sandwich (U déclaré)',
      'EN ISO 10456:2007 — valeurs de calcul des matériaux',
    ],
    conventionsList: [
      'Dimensions extérieures : les surfaces et les longueurs de ponts thermiques sont mesurées à l’extérieur de l’enveloppe ; ψ est donné dans la même convention.',
      'R d’une paroi : sans les résistances superficielles ; R_T = Rsi + R + Rse ; U = 1 / R_T.',
      'Une ossature métallique qui traverse l’isolant est toujours calculée en 2D (jamais par la méthode combinée).',
      'Facteur de température fRsi calculé avec Rsi = 0,25 m²K/W sur toutes les faces intérieures (EN ISO 13788).',
      'Une box chauffée contre une box chauffée : pas de perte entre elles.',
    ],
    rsTable: {
      face: 'Face',
      flow: 'Flux',
      value: 'R (m²K/W)',
      rows: [
        ['Rsi', 'horizontal (murs)', '0,13'],
        ['Rsi', 'montant (plafond, toiture)', '0,10'],
        ['Rsi', 'descendant (plancher)', '0,17'],
        ['Rse', 'tous', '0,04'],
        ['Rsi (humidité)', 'toutes faces intérieures', '0,25'],
      ],
    },
    climateRows: { place: 'Lieu', thetaE: 'Température extérieure de calcul (condensation)', thetaEMould: 'Moyenne du mois le plus froid (moisissure)', source: 'Source' },
    roomsCols: ['Box', 'Usage', 'Chauffée', 'θi (°C)', 'HR (%)', 'fRsi,min'],
    heated: 'oui',
    unheated: 'non',
    targetSource: 'Source de l’objectif',
    envelopeIntro: 'Ce que l’étude a lu dans le modèle : murs extérieurs (côté de box qui donne dehors), toitures et planchers non couverts, portes et vitrages de façade, et chaque endroit d’un pont thermique.',
    surfacesCols: ['Élément', 'Surface (m²)', 'dont vers une box non chauffée (m²)'],
    lengthsCols: ['Pont thermique', 'Endroits', 'Longueur (m)'],
    unheatedNote: 'Une paroi vers une box non chauffée compte avec le facteur b.',
    wallIntro: (n) => `Paroi type : ${n}.`,
    layersCols: ['Couche (int. → ext.)', 'e (mm)', 'λ (W/mK)', 'R (m²K/W)', 'Statut'],
    layerAir: 'lame d’air',
    framingLine: (t) => `Ossature : ${t}.`,
    materialCaption: (n) => `Coupe en matériaux : ${n}`,
    roofSectionName: 'toiture courante (une période des solives, coupe verticale)',
    floorSectionName: 'plancher courant (une période des solives, coupe verticale)',
    battenShort: 'lattes',
    wallSectionCaption: (n) => `Coupe en plan du mur courant (une période des montants) — ${n}`,
    wallFraming: (f, e, u) => `Montants ${f} tous les ${e} mm dans l’isolant : U équivalent calculé en 2D sur une période = ${u} W/m²K (le même mur sert de flanc aux coupes des ponts thermiques).`,
    wallDrawnNote: 'Les coupes des ponts thermiques (§ 5) sont dessinées avec cette paroi : montants, isolant, membranes, lame d’air ventilée et bardage (ces deux derniers dessinés, hors calcul : Rse = Rsi, EN ISO 6946 § 6.9.4).',
    wallPose: (out, posts, rims) =>
      out === null
        ? 'Pose : à fleur de la box, rien par l’extérieur — les poteaux et les rives ne sont pas couverts dehors, ils sont réisolés par l’intérieur.'
        : `Pose : la paroi dépasse de ${out} mm vers l’extérieur, ${posts ? 'devant les poteaux' : 'entre les poteaux (poteaux non couverts dehors)'}, ${rims ? 'et devant les rives de toiture et de plancher' : 'sans remonter sur la toiture ni descendre sur le plancher (rives réisolées par l’intérieur)'}.`,
    displayLegend: { vapour: 'pare-vapeur', membrane: 'membrane mince (pare-pluie…)', outside: 'dessiné, hors calcul (bardage)', batten: 'lattage' },
    battensIn: (w, e, counted) => `+ lattage ${w} mm tous les ${e} mm${counted ? '' : ' (hors calcul)'}`,
    framingWords: [],
    studsIn: (n, e) => `+ montants ${n} tous les ${e} mm`,
    ventedLayer: (t) => `Lame d’air fortement ventilée ${t} mm (Rse = Rsi)`,
    notCalculated: 'dessiné, hors calcul',
    sectionSides: { inside: 'intérieur', outside: 'extérieur' },
    airLabels: { inside: 'INTÉRIEUR', outside: 'EXTÉRIEUR' },
    roofIntro: 'La toiture est calculée en 2D sur une période de gîtes acier (U équivalent).',
    floorIntro: 'Le plancher est calculé en 2D sur une période de solives acier (U équivalent), dessous à l’air extérieur.',
    periodLine: (u, w) => `U équivalent = ${u} W/m²K (période de ${w} mm).`,
    roofBuild: (i, j, p, m) => `Composition : ${i} entre gîtes ${j}, ${p}${m ? `, ${m}` : ''}.`,
    floorBuild: (b, i, j, u, c) => `Composition : ${b}, ${i} entre solives ${j}${u ? `, ${u}` : ''} ; canal des rives : ${c}.`,
    floorChannel: { filled: 'rempli d’isolant', underFlange: 'isolé sous l’aile haute' },
    noUnder: '',
    under: (t) => `PIR continu de ${t} mm sous le plancher`,
    lining: (t) => `Doublage intérieur en PIR de ${t} mm (poteaux compris).`,
    openingsCols: ['Élément', 'Surface (m²)', 'U (W/m²K)', 'Origine'],
    doorFrom: { custom: 'porte réelle (saisie)', class: 'classe choisie, à demander au fournisseur', recommended: 'classe conseillée pour atteindre l’objectif', best: 'meilleure classe proposée (ne suffit pas seule)', default: 'classe par défaut' },
    glazingFrom: { typed: 'Uw saisi', single: 'simple vitrage 10 mm (à remplacer par l’Uw du produit)' },
    doorPsi: (p) => `Pose des portes : ψ = ${p} W/mK supposé (pré-calcul de Berne), à calculer avec le dormant réel.`,
    bridgesIntro: 'Chaque type de jonction est dessiné en coupe et calculé en 2D. ψ en dimensions extérieures. Un type peut avoir des endroits avec et sans capot : ψ du type = moyenne pondérée par les longueurs.',
    bridgesCols: ['Pont thermique', 'Long. (m)', 'ψ (W/mK)', 'H (W/K)', 'Capotés', 'fRsi le plus bas', 'Humidité'],
    capsCount: (c, n) => `${c} / ${n}`,
    detailCaption: (n) => `Coupe calculée : ${n}`,
    detailFacts: (p, f, t) => `ψ = ${p} W/mK · fRsi = ${f} · θsi,min = ${t} °C (aux conditions de la coupe)`,
    capVariants: 'Capots utilisés pour ce type',
    tempLegend: (e, i) => `Températures pour θe = ${e} °C et θi = ${i} °C`,
    coldPoint: 'point le plus froid',
    stackNote: (gap) => `Jonctions entre niveaux : la box du haut est posée sur la box du bas avec un vide de ${gap} mm entre la toiture du bas et le plancher du haut, fermé en façade par une bande ; la toiture du bas et le plancher du haut séparent deux locaux chauffés (pas de perte), le pont thermique est calculé sur la coupe de la jonction.`,
    stackNoteBand: (gap, band) => `Jonctions entre niveaux : la box du haut est posée sur la box du bas avec un vide de ${gap} mm entre la toiture du bas et le plancher du haut, réisolé par l’extérieur sur toute la hauteur (PIR ${band} mm devant les rives et le vide) ; la toiture du bas et le plancher du haut séparent deux locaux chauffés (pas de perte), le pont thermique est calculé sur la coupe de la jonction.`,
    stackOpen: 'Jonctions entre niveaux : vide entre les box superposées derrière un parement non isolé (ou ouvert) ; le parement abrite du vent mais n’isole pas, le vide est compté comme l’air extérieur (prudent) : la toiture du bas et le plancher du haut sont des parois extérieures, avec une rive haute en bas et une rive basse en haut.',
    confirmedLine: (what, value, by, date) =>
      `${{ glazing: 'Uw des vitrages', 'door-class': 'U des portes (fournisseur)', 'door-pose': 'ψ de pose des portes', stack: 'vide entre niveaux', underfloor: 'plancher sur vide fermé par une plinthe : méthode EN ISO 13370 § 9.3' }[what]}${value ? ` : ${value}` : ''} — confirmé par ${by} le ${date}`,
    verifyStack: (gap) => `jonctions entre niveaux : vide de ${gap} mm fermé en façade par une bande (hypothèse à confirmer sur l’installation)`,
    verifyStackBand: (gap, band) => `jonctions entre niveaux : vide de ${gap} mm réisolé par l’extérieur (PIR ${band} mm) — hauteur du vide à confirmer sur l’installation`,
    verifyStackOpen: 'box superposées : vide derrière un parement non isolé compté comme l’air extérieur (prudent) — l’isoler par l’extérieur supprime ces pertes',
    moistureIntro: 'Une surface intérieure ne doit pas dépasser 80 % d’humidité relative au mois le plus froid (moisissure) ni descendre sous le point de rosée à la température extérieure de calcul (condensation). Chaque endroit est comparé au local le plus exigeant des box qui le touchent.',
    roomsMouldCols: ['Usage', 'θi (°C)', 'HR (%)', 'θsi min. moisissure (°C)', 'fRsi,min moisissure', 'fRsi,min rosée'],
    riskCols: ['Endroit', 'Capot', 'fRsi', 'Minimum', 'Local'],
    noRisk: 'Aucun endroit à risque.',
    fieldsIntro: 'Parties courantes : surface intérieure la plus froide au droit des profils qui traversent l’isolant (gîtes, solives, montants), calculée en 2D sur une période — une ligne froide sur toute la longueur de chaque profil.',
    fieldsCols: ['Paroi', 'Au droit de', 'θsi (°C)', 'fRsi', 'Minimum', 'État'],
    fieldElements: { wall: 'Murs', roof: 'Toiture (plafond)', floor: 'Plancher (sol)' },
    fieldOk: 'sans risque',
    fieldRisk: 'risque',
    fieldsRisk: (n) => `${n === 1 ? 'Une paroi a' : `${n} parois ont`} une ligne froide en partie courante (au droit des profils) : voir § 6.1.`,
    glaserIntro: (room, ti, phi, te, phe) => `Diffusion de vapeur à travers les parois courantes, en régime permanent aux conditions de calcul : local le plus humide « ${room} » (${ti} °C, ${phi} %), extérieur ${te} °C et ${phe} %. La pression de vapeur ne peut pas dépasser la pression de saturation : là où elle la touche, de l’eau condense.`,
    glaserCols: ['Paroi', 'Couches (intérieur → extérieur)', 'Résultat', 'Où', 'g/m² par jour', 'Mois par mois'],
    glaserElements: { wall: 'Murs', roof: 'Toiture', floor: 'Plancher' },
    glaserStatus: { sealed: 'étanche (peau métallique, parement aluminium) : pas de diffusion', barrier: 'pas de condensation (couche étanche côté intérieur)', none: 'pas de condensation', cond: 'condensation', missing: 'donnée manquante', dries: (max) => `jusqu’à ${max} g/m², sèche dans l’année`, notDry: (left) => `ne sèche pas : ${left} g/m² restent après un an`, noneMonthly: 'pas de condensation' },
    glaserAt: { surfaceIn: 'face intérieure', surfaceOut: 'face extérieure', between: (a, b) => `entre ${a} et ${b}`, in: (a) => `dans ${a}` },
    glaserMonths: (src) => `Calcul mois par mois avec le climat mensuel du lieu${src ? ` (${src})` : ''}.`,
    powerSource: (a) =>
      `NASA POWER (NASA LaRC), climatologie MERRA-2${a.period ? ` ${a.period}` : ''}, moyennes mensuelles T2M / RH2M au point ${a.lat.toFixed(3)} / ${a.lon.toFixed(3)} (${a.found ? a.found.split(',').slice(0, 2).join(',').trim() : a.place}, lieu par OpenStreetMap)${a.elevation !== undefined ? `, altitude de la maille ≈ ${a.elevation} m` : ''} — moyennes de maille d’environ 50 km, pas une station : à vérifier`,
    glaserNoMonths: 'Climat mensuel du lieu non saisi : calcul aux seules conditions de calcul, qui surestime la quantité sur l’année — le calcul mois par mois dit si l’eau sèche.',
    glaserMissing: (names) => `Donnée manquante : ${names} (fiche du produit).`,
    glaserVerify: (e) => `${e} : condensation dans la paroi aux conditions de calcul — à vérifier mois par mois avec le climat du lieu (§ 6.2)`,
    foilVerify: (e, l) => `${e} : « ${l} » compté étanche à la vapeur par ses parements aluminium — joints entre plaques et le long des gîtes à fermer au ruban aluminium`,
    glaserNote: 'Murs au droit de l’isolant (entre les montants) ; ce qui est au-delà d’une lame d’air ventilée n’est pas compté ; une peau acier arrête la vapeur, un isolant PIR à parement aluminium aussi (préciser le produit dans la bibliothèque change le résultat). μ des matériaux génériques : valeurs à vérifier.',
    glaserLegend: { psat: 'pression de saturation', p: 'pression de vapeur', inside: 'intérieur', outside: 'extérieur' },
    riskLeft: (n) => `${n} endroit${n > 1 ? 's' : ''} encore à risque : voir la colonne « Minimum ».`,
    capsIntro: 'Capots en PIR (λ 0,022 W/mK), débord de 50 mm sur les panneaux voisins. L’étude les pose là où il y a un risque d’humidité et, sur demande, endroit par endroit jusqu’à l’objectif.',
    capsCols: ['Code', 'Où / capot', 'Nb', 'Long. (m)'],
    noCaps: 'Aucun capot posé.',
    capsNote: 'Le plan des capots (A3) est joint à la fin du rapport.',
    balanceIntro: 'H_T = Σ b·U·A + Σ ψ·l (EN ISO 13789, dimensions extérieures) ; U moyen = H_T / A.',
    balanceCols: ['Poste', 'Quantité', 'U ou ψ', 'H (W/K)', 'Part'],
    total: 'Total',
    solutionsIntro: 'Chaque solution est recalculée avec le moteur (détails 2D compris) ; le gain est exact pour cette solution seule.',
    leversCols: ['Solution', 'Quantité', 'ΔH (W/K)', 'U moyen après', 'Coût'],
    planCols: ['Étape', 'Solution', 'U moyen après', 'Coût'],
    planReached: 'Objectif atteint avec ce plan.',
    planNotReached: 'Objectif pas atteint avec les solutions disponibles.',
    noSolutions: 'Solutions non cherchées pour ce rapport (onglet « Solutions »).',
    notVerifiedList: [
      'Étanchéité à l’air, ventilation, apports solaires, régime dynamique, besoins de chauffage.',
      'Jonctions des parois intérieures (cloisons) avec l’enveloppe.',
      'Diffusion de vapeur dans les parois (Glaser) : non calculée.',
    ],
    pointsNotVerified: {
      done: 'Les angles et jonctions de poteaux × rives et jonctions entre niveaux sont calculés en 3D (§ 5).',
      off: 'Ponts ponctuels des angles et jonctions de poteaux × rives / jonctions entre niveaux : non comptés — option « Ponts ponctuels 3D » de l’étude.',
    },
    pointsTitle: 'Ponts thermiques ponctuels (calcul 3D)',
    pointsIntro: 'Là où un poteau (angle ou jonction de deux box) rencontre la rive haute ou la rive basse, le flux est calculé en 3D (volumes finis) ; χ = L3D − Σ L2D·l + Σ U·A, les modèles 2D étant tirés du même modèle 3D. Un χ négatif signifie que les ponts linéaires comptaient déjà un peu trop à cet endroit.',
    pointsCols: ['Point', 'Capots', 'Nombre', 'χ (W/K)', 'H (W/K)'],
    pointKinds: { 'corner-out': 'Angle sortant', 'corner-in': 'Angle rentrant', 'box-junction': 'Jonction de 2 box (poteaux)' },
    pointZones: { top: 'rive haute', bottom: 'rive basse', stack: 'jonction entre niveaux' },
    otherWalls: 'Autres types de murs, choisis façade par façade (les ponts thermiques de ces façades sont calculés avec leur mur) :',
    otherWallsCols: ['Mur', 'U (W/m²K)', 'Surface (m²)', 'H (W/K)'],
    sideHeated: (l) => `Façade ${l} : contre un bâtiment chauffé et isolé — mur, portes, vitrages et ponts thermiques de cette façade non comptés (b = 0).`,
    sideUnheated: (l, b) => `Façade ${l} : contre un local non chauffé — pertes × b = ${b} (EN ISO 13789).`,
    elementsTitle: 'Pieds et traversées (calcul 3D)',
    elementsIntro: 'Éléments saisis dans l’étude : pieds sous la rive basse (réception de pied plat 130 × 15 de la bibliothèque structure, pied à la distance de la façade du gabarit Viewbox) et traversées d’un mur, de la toiture ou du plancher (gaine, tuyau, fixation…), avec la géométrie saisie. χ = flux avec l’élément − flux sans, sur le même modèle 3D (la partie courante ou la rive basse sur 1,2 m) ; un rond est pris comme un carré de même section.',
    elementsCols: ['Élément', 'Où', 'Nombre', 'χ (W/K)', 'H (W/K)'],
    elementWhere: { foot: 'pied sous la rive basse', wall: 'à travers un mur', roof: 'à travers la toiture', floor: 'à travers le plancher' },
    elementMissing: 'données à saisir',
    elementDefault: { foot: 'Pieds', through: 'Traversée' },
    elementsTotal: (h) => `Total des pieds et traversées : ${h} W/K (compté dans H_T).`,
    elementsNotVerified: {
      done: 'Pieds et traversées : calculés avec la géométrie saisie (§ 5) ; platines, fixations et traversées non saisies ne sont pas comptées.',
      off: 'Pieds, platines et traversées techniques (gaines, tuyaux, fixations) : non saisis, non comptés.',
    },
    pointsTotal: (h) => `Total des ponts ponctuels : ${h} W/K (compté dans H_T).`,
    noCap: 'sans capot',
    verifyMaterial: (n) => `λ de « ${n} » : valeur de base, à vérifier sur la fiche du produit`,
    verifyGlazingTyped: (u) => `Vitrages : Uw ${u} W/m²K saisi, à confirmer par la fiche`,
    verifyGlazingSingle: 'Vitrages : U d’un simple vitrage 10 mm calculé, à remplacer par l’Uw du produit',
    verifyDoorClass: (u) => `Portes : U ≤ ${u} W/m²K à demander au fournisseur`,
    verifyDoorPsi: (p) => `Pose des portes : ψ ${p} W/mK supposé, à calculer avec le dormant réel`,
    missingWall: 'Paroi type des murs absente de la bibliothèque',
    missingDetail: (c) => `${c} : détail incomplet`,
    missingPeriod: (e) => `${e} : calcul 2D incomplet`,
    reserve: 'Pré-étude interne établie avec l’outil VEM, à faire vérifier par un ingénieur thermicien avant de la transmettre comme justificatif.',
    locationsCols: ['Endroit', 'Long. (m)', 'Capot', 'ψ', 'H (W/K)', 'fRsi'],
    sourcesCols: ['Matériau / produit', 'λ (W/mK)', 'Statut', 'Source'],
    statusKnown: 'vérifié',
    statusSuggested: 'à vérifier',
    statusMissing: 'manquant',
    yes: 'oui',
    no: 'non',
    perUnit: { m: 'm', m2: 'm²', piece: 'pièce' },
  },
  rec: {
    U: (n) => `U de la paroi — ${n}`,
    Ueq: (n) => `U équivalent d’une période — ${n}`,
    psi: (n) => `ψ — ${n}`,
    fRsi: (n) => `Facteur de température — ${n}`,
    HT: 'Coefficient de transmission de l’enveloppe',
    Umean: 'U moyen de l’enveloppe (ponts thermiques compris)',
    clauseU: 'EN ISO 6946:2017 § 6',
    clauseUeq: 'EN ISO 10211:2017 / EN ISO 6946:2017 § 6.7.1 (calcul numérique)',
    clausePsi: 'EN ISO 10211:2017 § 10.3 (formule 19)',
    clauseFRsi: 'EN ISO 13788:2012 (Rsi = 0,25 m²K/W)',
    clauseHT: 'EN ISO 13789:2017 (dimensions extérieures)',
    dimsExt: 'dimensions extérieures',
  },
  warnings: [],
};

const EN: ThermalLabels = {
  watermark: 'Internal pre-study — not checked by an engineer',
  coverTitle: 'Thermal study',
  coverSubtitle: 'Viewbox building envelope: walls, thermal bridges, surface humidity, solutions',
  coverWarning: 'INTERNAL PRE-STUDY — NOT CHECKED BY AN ENGINEER',
  header: { number: 'Project no.', client: 'Client', project: 'Project' },
  footer: 'Viewbox International SA · VEM thermal study',
  coverFields: { client: 'Client', project: 'Project', number: 'Project no.', address: 'Address', place: 'Location / climate', model: 'Model', variant: 'Version', author: 'Prepared by', date: 'Date', software: 'Software' },
  variant: { compact: 'report', detailed: 'detailed report (with annex)' },
  verdict: { ok: 'met', limit: 'borderline', fail: 'not met', incomplete: 'incomplete' },
  verdictSentence: { ok: 'Target met', limit: 'Target just met or to be confirmed', fail: 'Target not met', incomplete: 'Study incomplete' },
  coverPages: (m, a, a3) => `${m} pages${a ? ` + annex ${a} pages` : ''}${a3 ? ` + insulation cap plan (${a3} A3)` : ''}`,
  toc: 'Contents',
  record: { combination: 'Case', elements: 'Elements' },
  elements: { wall: 'Walls', roof: 'Roof', floor: 'Floor', door: 'Doors', glazing: 'Glazing' },
  classes: {
    'box-junction': 'Box junctions in the façade (posts)',
    'corner-out': 'Outer corners',
    'corner-in': 'Inner corners',
    'roof-edge': 'Top edge',
    'floor-edge': 'Bottom edge',
    'roof-junction': 'Roof junctions between boxes',
    'floor-junction': 'Floor junctions between boxes',
    'stack-edge': 'Junctions between levels',
    'door-install': 'Door installation',
  },
  uses: { bureau: 'Office / reception', reunion: 'Meeting room / lounge', couloir: 'Corridor', vestiaire: 'Changing room', douche: 'Showers / toilets', sport: 'Gym', stockage: 'Storage', technique: 'Plant room', autre: 'Other' },
  s: {
    summary: 'Summary',
    basis: 'Basis and assumptions',
    norms: 'Standards and method',
    conventions: 'Conventions',
    climate: 'Climate',
    rooms: 'Rooms',
    target: 'Target',
    envelope: 'Envelope',
    envelopePlan: 'Plan of the installation',
    facades: 'Elevations',
    surfaces: 'Areas',
    lengths: 'Thermal bridge lengths',
    parts: 'Building elements',
    walls: 'Walls',
    roof: 'Roof',
    floor: 'Floor',
    openings: 'Doors and glazing',
    bridges: 'Thermal bridges',
    bridgeOverview: 'Overview',
    moisture: 'Surface humidity and condensation',
    surfaceMoisture: 'Surface humidity (mould, surface condensation)',
    interstitial: 'Interstitial condensation (Glaser)',
    caps: 'Insulation caps',
    capsPlan: 'Insulation cap plan',
    balance: 'Envelope balance',
    solutions: 'Solutions',
    plan: 'Plan to reach the target',
    levers: 'Solutions assessed one by one',
    notVerified: 'Not checked and reservations',
    toVerify: 'Data to be verified',
    confirmed: 'Confirmed assumptions',
    missing: 'Missing data',
    warnings: 'Remarks',
    annex: 'Annex — calculation details',
    allRecords: 'Formulas',
    allLocations: 'Thermal bridge locations',
    sources: 'Materials and products used',
  },
  t: {
    intro: (n, l, p) => `Installation of ${n} heated Viewbox on ${l} level${l > 1 ? 's' : ''}, ${p}. Areas and thermal bridges are taken from the analysed SketchUp model; every thermal bridge is calculated in 2D (finite volumes, EN ISO 10211).`,
    keyFigures: 'Key figures',
    Umean: 'Mean U of the envelope, thermal bridges included',
    target: 'Target',
    eta: 'Ratio mean U / target',
    Req: 'Equivalent R = 1 / mean U (Rsi + Rse included)',
    HT: 'H_T (transmission coefficient)',
    area: 'Envelope area (external dimensions)',
    bridgesShare: 'Share of thermal bridges in H_T',
    doorNeeded: 'Door U needed to reach the target (everything else unchanged)',
    doorNeededNone: 'even a perfect door is not enough',
    doorRecommended: 'Recommended door class',
    weighsMost: 'What weighs most',
    mouldSummary: (r, c, n) => `${n} locations checked: ${r ? `${r} with a mould or condensation risk` : 'no mould or condensation risk'}${c ? `, ${c} capped` : ''}.`,
    mouldNone: 'No thermal bridge calculated.',
    comparedQuantity: (t) => `Compared quantity: mean U of the envelope in W/m²K = H_T / A, thermal bridges included, Rsi and Rse included, external dimensions, target ≤ ${t}.`,
    reasonFail: (u, t) => `Mean U ${u} W/m²K > target ${t} W/m²K.`,
    reasonOk: (u, t) => `Mean U ${u} W/m²K ≤ target ${t} W/m²K.`,
    reasonLimit: 'Less than 5 % margin on the target.',
    reasonIncomplete: 'Data are missing: the result is not complete (see “Missing data”).',
    reasonSuggested: 'Some values are still “to be verified”: the verdict is “borderline” at best.',
    normsList: [
      'EN ISO 6946:2017 — thermal resistance and transmittance of building elements (calculation method)',
      'EN ISO 10211:2017 — thermal bridges, detailed numerical calculation (2D, finite volumes)',
      'EN ISO 13788:2012 — internal surface temperature to avoid critical surface humidity and condensation',
      'EN ISO 13789:2017 — transmission heat transfer coefficient H_T',
      'EN 14509:2013 — sandwich panels (declared U)',
      'EN ISO 10456:2007 — design values of materials',
    ],
    conventionsList: [
      'External dimensions: areas and thermal bridge lengths are measured on the outside of the envelope; ψ is given in the same convention.',
      'R of an element: without surface resistances; R_T = Rsi + R + Rse; U = 1 / R_T.',
      'Steel framing crossing the insulation is always calculated in 2D (never with the combined method).',
      'Temperature factor fRsi calculated with Rsi = 0.25 m²K/W on every internal face (EN ISO 13788).',
      'A heated box against a heated box: no loss between them.',
    ],
    rsTable: {
      face: 'Face',
      flow: 'Heat flow',
      value: 'R (m²K/W)',
      rows: [
        ['Rsi', 'horizontal (walls)', '0.13'],
        ['Rsi', 'upwards (ceiling, roof)', '0.10'],
        ['Rsi', 'downwards (floor)', '0.17'],
        ['Rse', 'all', '0.04'],
        ['Rsi (humidity)', 'all internal faces', '0.25'],
      ],
    },
    climateRows: { place: 'Location', thetaE: 'External design temperature (condensation)', thetaEMould: 'Mean of the coldest month (mould)', source: 'Source' },
    roomsCols: ['Box', 'Use', 'Heated', 'θi (°C)', 'RH (%)', 'fRsi,min'],
    heated: 'yes',
    unheated: 'no',
    targetSource: 'Source of the target',
    envelopeIntro: 'What the study read in the model: external walls (box sides facing outside), roofs and floors not covered, façade doors and glazing, and every location of a thermal bridge.',
    surfacesCols: ['Element', 'Area (m²)', 'of which towards an unheated box (m²)'],
    lengthsCols: ['Thermal bridge', 'Locations', 'Length (m)'],
    unheatedNote: 'An element towards an unheated box counts with the factor b.',
    wallIntro: (n) => `Wall type: ${n}.`,
    layersCols: ['Layer (int. → ext.)', 'd (mm)', 'λ (W/mK)', 'R (m²K/W)', 'Status'],
    layerAir: 'air layer',
    framingLine: (t) => `Framing: ${t}.`,
    materialCaption: (n) => `Section by material: ${n}`,
    roofSectionName: 'plain roof (one joist period, vertical section)',
    floorSectionName: 'plain floor (one joist period, vertical section)',
    battenShort: 'battens',
    wallSectionCaption: (n) => `Horizontal section of the plain wall (one stud period) — ${n}`,
    wallFraming: (f, e, u) => `Studs ${f} every ${e} mm in the insulation: equivalent U calculated in 2D over one period = ${u} W/m²K (the same wall is the flanking element of the thermal bridge sections).`,
    wallDrawnNote: 'The thermal bridge sections (§ 5) are drawn with this wall: studs, insulation, membranes, ventilated air layer and cladding (the last two drawn, not calculated: Rse = Rsi, EN ISO 6946 § 6.9.4).',
    wallPose: (out, posts, rims) =>
      out === null
        ? 'Installation: flush with the box, nothing on the outside — the posts and rims are not covered outside, they are insulated again from the inside.'
        : `Installation: the wall projects ${out} mm outwards, ${posts ? 'in front of the posts' : 'between the posts (posts not covered outside)'}, ${rims ? 'and in front of the roof and floor rims' : 'without running up over the roof or down over the floor (rims insulated from the inside)'}.`,
    displayLegend: { vapour: 'vapour control layer', membrane: 'thin membrane (breather…)', outside: 'drawn, not calculated (cladding)', batten: 'battens' },
    battensIn: (w, e, counted) => `+ battens ${w} mm every ${e} mm${counted ? '' : ' (not calculated)'}`,
    framingWords: [['bois', 'timber'], ['acier', 'steel'], ['montant', 'stud']],
    studsIn: (n, e) => `+ studs ${n} every ${e} mm`,
    ventedLayer: (t) => `Well-ventilated air layer ${t} mm (Rse = Rsi)`,
    notCalculated: 'drawn, not calculated',
    sectionSides: { inside: 'inside', outside: 'outside' },
    airLabels: { inside: 'INSIDE', outside: 'OUTSIDE' },
    roofIntro: 'The roof is calculated in 2D over one period of steel joists (equivalent U).',
    floorIntro: 'The floor is calculated in 2D over one period of steel joists (equivalent U), underside open to outside air.',
    periodLine: (u, w) => `Equivalent U = ${u} W/m²K (period of ${w} mm).`,
    roofBuild: (i, j, p, m) => `Build-up: ${i} between ${j} joists, ${p}${m ? `, ${m}` : ''}.`,
    floorBuild: (b, i, j, u, c) => `Build-up: ${b}, ${i} between ${j} joists${u ? `, ${u}` : ''}; rim channel: ${c}.`,
    floorChannel: { filled: 'filled with insulation', underFlange: 'insulated under the top flange' },
    noUnder: '',
    under: (t) => `continuous PIR ${t} mm under the floor`,
    lining: (t) => `Internal PIR lining ${t} mm (posts included).`,
    openingsCols: ['Element', 'Area (m²)', 'U (W/m²K)', 'Origin'],
    doorFrom: { custom: 'actual door (entered)', class: 'chosen class, to be requested from the supplier', recommended: 'class recommended to reach the target', best: 'best class offered (not enough on its own)', default: 'default class' },
    glazingFrom: { typed: 'Uw entered', single: 'single glazing 10 mm (replace with the product Uw)' },
    doorPsi: (p) => `Door installation: ψ = ${p} W/mK assumed (Bern pre-calculation), to be calculated with the actual frame.`,
    bridgesIntro: 'Each junction type is drawn in section and calculated in 2D. ψ in external dimensions. A type can have locations with and without a cap: ψ of the type = length-weighted mean.',
    bridgesCols: ['Thermal bridge', 'Length (m)', 'ψ (W/mK)', 'H (W/K)', 'Capped', 'Lowest fRsi', 'Humidity'],
    capsCount: (c, n) => `${c} / ${n}`,
    detailCaption: (n) => `Calculated section: ${n}`,
    detailFacts: (p, f, t) => `ψ = ${p} W/mK · fRsi = ${f} · θsi,min = ${t} °C (at the section conditions)`,
    capVariants: 'Caps used for this type',
    tempLegend: (e, i) => `Temperatures for θe = ${e} °C and θi = ${i} °C`,
    coldPoint: 'coldest point',
    stackNote: (gap) => `Junctions between levels: the upper box stands on the lower box with a ${gap} mm gap between the lower roof and the upper floor, closed at the façade by a band; the lower roof and the upper floor separate two heated rooms (no loss), the thermal bridge is calculated on the section of the junction.`,
    stackNoteBand: (gap, band) => `Junctions between levels: the upper box stands on the lower box with a ${gap} mm gap between the lower roof and the upper floor, insulated from the outside over the whole height (${band} mm PIR in front of the edge beams and the gap); the lower roof and the upper floor separate two heated rooms (no loss), the thermal bridge is calculated on the section of the junction.`,
    stackOpen: 'Junctions between levels: the gap between the stacked boxes is behind an uninsulated cladding (or open); the cladding shelters from the wind but does not insulate, the gap is counted as outside air (on the safe side): the lower roof and the upper floor are external elements, with a top edge below and a bottom edge above.',
    confirmedLine: (what, value, by, date) =>
      `${{ glazing: 'glazing Uw', 'door-class': 'door U (supplier)', 'door-pose': 'door installation ψ', stack: 'gap between levels', underfloor: 'suspended floor closed by a skirt: EN ISO 13370 § 9.3 method' }[what]}${value ? `: ${value}` : ''} — confirmed by ${by} on ${date}`,
    verifyStack: (gap) => `junctions between levels: ${gap} mm gap closed at the façade by a band (assumption to be confirmed on the installation)`,
    verifyStackBand: (gap, band) => `junctions between levels: ${gap} mm gap insulated from the outside (${band} mm PIR) — gap height to be confirmed on the installation`,
    verifyStackOpen: 'stacked boxes: gap behind an uninsulated cladding counted as outside air (on the safe side) — insulating it from the outside removes these losses',
    moistureIntro: 'An internal surface must not exceed 80 % relative humidity in the coldest month (mould) nor fall below the dew point at the external design temperature (condensation). Each location is compared with the most demanding room among the boxes it touches.',
    roomsMouldCols: ['Use', 'θi (°C)', 'RH (%)', 'Min. θsi mould (°C)', 'fRsi,min mould', 'fRsi,min dew'],
    riskCols: ['Location', 'Cap', 'fRsi', 'Minimum', 'Room'],
    noRisk: 'No location at risk.',
    fieldsIntro: 'Plain areas: coldest internal surface over the profiles that cross the insulation (roof joists, floor joists, studs), calculated in 2D over one period — a cold line along each profile.',
    fieldsCols: ['Element', 'Over', 'θsi (°C)', 'fRsi', 'Minimum', 'Status'],
    fieldElements: { wall: 'Walls', roof: 'Roof (ceiling)', floor: 'Floor' },
    fieldOk: 'no risk',
    fieldRisk: 'risk',
    fieldsRisk: (n) => `${n === 1 ? 'One element has' : `${n} elements have`} a cold line in the plain area (over the profiles): see § 6.1.`,
    glaserIntro: (room, ti, phi, te, phe) => `Vapour diffusion through the plain elements, steady state at the design conditions: most humid room “${room}” (${ti} °C, ${phi} %), outside ${te} °C and ${phe} %. The vapour pressure cannot exceed the saturation pressure: where it touches it, water condenses.`,
    glaserCols: ['Element', 'Layers (inside → outside)', 'Result', 'Where', 'g/m² per day', 'Month by month'],
    glaserElements: { wall: 'Walls', roof: 'Roof', floor: 'Floor' },
    glaserStatus: { sealed: 'vapour-tight (metal skin, aluminium facing): no diffusion', barrier: 'no condensation (vapour-tight layer on the inside)', none: 'no condensation', cond: 'condensation', missing: 'missing data', dries: (max) => `up to ${max} g/m², dries within the year`, notDry: (left) => `does not dry: ${left} g/m² left after one year`, noneMonthly: 'no condensation' },
    glaserAt: { surfaceIn: 'inner surface', surfaceOut: 'outer surface', between: (a, b) => `between ${a} and ${b}`, in: (a) => `within ${a}` },
    glaserMonths: (src) => `Month-by-month calculation with the monthly climate of the site${src ? ` (${src})` : ''}.`,
    powerSource: (a) =>
      `NASA POWER (NASA LaRC), MERRA-2 climatology${a.period ? ` ${a.period}` : ''}, monthly means T2M / RH2M at point ${a.lat.toFixed(3)} / ${a.lon.toFixed(3)} (${a.found ? a.found.split(',').slice(0, 2).join(',').trim() : a.place}, location by OpenStreetMap)${a.elevation !== undefined ? `, grid cell elevation ≈ ${a.elevation} m` : ''} — averages over a grid cell of about 50 km, not a weather station: to be checked`,
    glaserNoMonths: 'Monthly climate of the place not entered: calculation at the design conditions only, which overestimates the amount over the year — the month-by-month calculation tells whether the water dries out.',
    glaserMissing: (names) => `Missing data: ${names} (product data sheet).`,
    glaserVerify: (e) => `${e}: interstitial condensation at the design conditions — to be checked month by month with the local climate (§ 6.2)`,
    foilVerify: (e, l) => `${e}: “${l}” counted as vapour-tight through its aluminium facings — joints between boards and along the joists to be sealed with aluminium tape`,
    glaserNote: 'Walls through the insulation (between the studs); what lies beyond a ventilated air layer is not counted; a steel skin stops the vapour, and so does a PIR board with aluminium facings (entering the actual product in the library changes the result). μ of the generic materials: values to be verified.',
    glaserLegend: { psat: 'saturation pressure', p: 'vapour pressure', inside: 'inside', outside: 'outside' },
    riskLeft: (n) => `${n} location${n > 1 ? 's' : ''} still at risk: see the “Minimum” column.`,
    capsIntro: 'PIR caps (λ 0.022 W/mK), overlapping the neighbouring panels by 50 mm. The study places them where there is a humidity risk and, on request, location by location up to the target.',
    capsCols: ['Code', 'Where / cap', 'Qty', 'Length (m)'],
    noCaps: 'No cap placed.',
    capsNote: 'The insulation cap plan (A3) is attached at the end of the report.',
    balanceIntro: 'H_T = Σ b·U·A + Σ ψ·l (EN ISO 13789, external dimensions); mean U = H_T / A.',
    balanceCols: ['Item', 'Quantity', 'U or ψ', 'H (W/K)', 'Share'],
    total: 'Total',
    solutionsIntro: 'Every solution is recalculated with the engine (2D details included); the gain is exact for that solution alone.',
    leversCols: ['Solution', 'Quantity', 'ΔH (W/K)', 'Mean U after', 'Cost'],
    planCols: ['Step', 'Solution', 'Mean U after', 'Cost'],
    planReached: 'Target reached with this plan.',
    planNotReached: 'Target not reached with the available solutions.',
    noSolutions: 'Solutions not searched for this report (“Solutions” tab).',
    notVerifiedList: [
      'Airtightness, ventilation, solar gains, dynamic behaviour, heating demand.',
      'Junctions of internal partitions with the envelope.',
      'Vapour diffusion through the elements (Glaser): not calculated.',
    ],
    pointsNotVerified: {
      done: 'Corners and post junctions × rims and junctions between levels are calculated in 3D (§ 5).',
      off: 'Point thermal bridges of corners and post junctions × rims / junctions between levels: not counted — option “3D point bridges” of the study.',
    },
    pointsTitle: 'Point thermal bridges (3D calculation)',
    pointsIntro: 'Where a post (corner or junction of two boxes) meets the top or bottom rim, the heat flow is calculated in 3D (finite volumes); χ = L3D − Σ L2D·l + Σ U·A, the 2D models being taken from the same 3D model. A negative χ means that the linear bridges already counted slightly too much at that point.',
    pointsCols: ['Point', 'Caps', 'Number', 'χ (W/K)', 'H (W/K)'],
    pointKinds: { 'corner-out': 'External corner', 'corner-in': 'Internal corner', 'box-junction': 'Junction of 2 boxes (posts)' },
    pointZones: { top: 'top rim', bottom: 'bottom rim', stack: 'junction between levels' },
    otherWalls: 'Other wall types, chosen façade by façade (the thermal bridges of those façades are calculated with their wall):',
    otherWallsCols: ['Wall', 'U (W/m²K)', 'Area (m²)', 'H (W/K)'],
    sideHeated: (l) => `Façade ${l}: against a heated and insulated building — wall, doors, glazing and thermal bridges of this façade not counted (b = 0).`,
    sideUnheated: (l, b) => `Façade ${l}: against an unheated room — losses × b = ${b} (EN ISO 13789).`,
    elementsTitle: 'Feet and penetrations (3D calculation)',
    elementsIntro: 'Elements entered in the study: feet under the bottom rim (foot reception as the 130 × 15 flat of the structure library, foot at the Viewbox template distance from the façade) and penetrations of a wall, the roof or the floor (duct, pipe, fixing…), with the geometry entered. χ = heat flow with the element − without it, on the same 3D model (the plain part or the bottom rim over 1.2 m); a round section is taken as a square of the same area.',
    elementsCols: ['Element', 'Where', 'Number', 'χ (W/K)', 'H (W/K)'],
    elementWhere: { foot: 'foot under the bottom rim', wall: 'through a wall', roof: 'through the roof', floor: 'through the floor' },
    elementMissing: 'data to be entered',
    elementDefault: { foot: 'Feet', through: 'Penetration' },
    elementsTotal: (h) => `Total of feet and penetrations: ${h} W/K (included in H_T).`,
    elementsNotVerified: {
      done: 'Feet and penetrations: calculated with the geometry entered (§ 5); base plates, fixings and penetrations not entered are not counted.',
      off: 'Feet, base plates and service penetrations (ducts, pipes, fixings): not entered, not counted.',
    },
    pointsTotal: (h) => `Total of point bridges: ${h} W/K (included in H_T).`,
    noCap: 'no cap',
    verifyMaterial: (n) => `λ of “${n}”: default value, to be checked against the product data sheet`,
    verifyGlazingTyped: (u) => `Glazing: Uw ${u} W/m²K entered, to be confirmed by the data sheet`,
    verifyGlazingSingle: 'Glazing: U of a single 10 mm glazing calculated, to be replaced by the product Uw',
    verifyDoorClass: (u) => `Doors: U ≤ ${u} W/m²K to be requested from the supplier`,
    verifyDoorPsi: (p) => `Door installation: ψ ${p} W/mK assumed, to be calculated with the actual frame`,
    missingWall: 'Wall type missing from the library',
    missingDetail: (c) => `${c}: incomplete detail`,
    missingPeriod: (e) => `${e}: incomplete 2D calculation`,
    reserve: 'Internal pre-study prepared with the VEM tool, to be checked by a building physics engineer before being submitted as evidence.',
    locationsCols: ['Location', 'Length (m)', 'Cap', 'ψ', 'H (W/K)', 'fRsi'],
    sourcesCols: ['Material / product', 'λ (W/mK)', 'Status', 'Source'],
    statusKnown: 'verified',
    statusSuggested: 'to be verified',
    statusMissing: 'missing',
    yes: 'yes',
    no: 'no',
    perUnit: { m: 'm', m2: 'm²', piece: 'pc' },
  },
  rec: {
    U: (n) => `U of the element — ${n}`,
    Ueq: (n) => `Equivalent U of one period — ${n}`,
    psi: (n) => `ψ — ${n}`,
    fRsi: (n) => `Temperature factor — ${n}`,
    HT: 'Transmission coefficient of the envelope',
    Umean: 'Mean U of the envelope (thermal bridges included)',
    clauseU: 'EN ISO 6946:2017 § 6',
    clauseUeq: 'EN ISO 10211:2017 / EN ISO 6946:2017 § 6.7.1 (numerical calculation)',
    clausePsi: 'EN ISO 10211:2017 § 10.3 (formula 19)',
    clauseFRsi: 'EN ISO 13788:2012 (Rsi = 0.25 m²K/W)',
    clauseHT: 'EN ISO 13789:2017 (external dimensions)',
    dimsExt: 'external dimensions',
  },
  warnings: [
    [/^Installation sur plusieurs niveaux, vide entre les box derrière.*/, () => 'Installation on several levels, gap between the boxes behind an uninsulated cladding (or open): lower roof and upper floor counted as external (top edge below, bottom edge above); edge outline approximated.'],
    [/^Installation sur plusieurs niveaux.*/, () => 'Installation on several levels: gap between the stacked boxes insulated at the façade (junction between levels calculated), to be confirmed; edge outline approximated.'],
    [/^Box non chauffées : aucune paroi commune.*/, () => 'Unheated boxes: no common element with a heated box found.'],
    [/^Hauteur de porte non lue dans le modèle : (\d+) mm par défaut\.$/, (m) => `Door height not read in the model: ${m[1]} mm by default.`],
    [/^(.+) : les ouvertures dépassent la surface du mur$/, (m) => `${m[1]}: the openings exceed the wall area`],
  ],
};

const DE: ThermalLabels = {
  watermark: 'Interne Vorstudie — nicht von einem Ingenieur geprüft',
  coverTitle: 'Wärmetechnische Studie',
  coverSubtitle: 'Gebäudehülle der Viewbox: Bauteile, Wärmebrücken, Oberflächenfeuchte, Lösungen',
  coverWarning: 'INTERNE VORSTUDIE — NICHT VON EINEM INGENIEUR GEPRÜFT',
  header: { number: 'Projekt-Nr.', client: 'Kunde', project: 'Projekt' },
  footer: 'Viewbox International SA · VEM Wärmeschutz-Studie',
  coverFields: { client: 'Kunde', project: 'Projekt', number: 'Projekt-Nr.', address: 'Adresse', place: 'Ort / Klima', model: 'Modell', variant: 'Fassung', author: 'Erstellt von', date: 'Datum', software: 'Software' },
  variant: { compact: 'Bericht', detailed: 'ausführlicher Bericht (mit Anhang)' },
  verdict: { ok: 'erreicht', limit: 'grenzwertig', fail: 'nicht erreicht', incomplete: 'unvollständig' },
  verdictSentence: { ok: 'Ziel erreicht', limit: 'Ziel knapp erreicht oder zu bestätigen', fail: 'Ziel nicht erreicht', incomplete: 'Studie unvollständig' },
  coverPages: (m, a, a3) => `${m} Seiten${a ? ` + Anhang ${a} Seiten` : ''}${a3 ? ` + Plan der Dämmkappen (${a3} A3)` : ''}`,
  toc: 'Inhalt',
  record: { combination: 'Fall', elements: 'Bauteile' },
  elements: { wall: 'Wände', roof: 'Dach', floor: 'Boden', door: 'Türen', glazing: 'Verglasungen' },
  classes: {
    'box-junction': 'Modulstöße in der Fassade (Stützen)',
    'corner-out': 'Außenecken',
    'corner-in': 'Innenecken',
    'roof-edge': 'Oberer Randträger',
    'floor-edge': 'Unterer Randträger',
    'roof-junction': 'Dachstöße zwischen Modulen',
    'floor-junction': 'Bodenstöße zwischen Modulen',
    'stack-edge': 'Stöße zwischen Ebenen',
    'door-install': 'Türeinbau',
  },
  uses: { bureau: 'Büro / Empfang', reunion: 'Besprechungsraum / Lounge', couloir: 'Flur / Verkehrsfläche', vestiaire: 'Umkleide', douche: 'Duschen / Sanitär', sport: 'Fitnessraum', stockage: 'Lager', technique: 'Technikraum', autre: 'Sonstiges' },
  s: {
    summary: 'Zusammenfassung',
    basis: 'Grundlagen und Annahmen',
    norms: 'Normen und Verfahren',
    conventions: 'Vereinbarungen',
    climate: 'Klima',
    rooms: 'Räume',
    target: 'Ziel',
    envelope: 'Gebäudehülle',
    envelopePlan: 'Grundriss der Anlage',
    facades: 'Ansichten',
    surfaces: 'Flächen',
    lengths: 'Längen der Wärmebrücken',
    parts: 'Bauteile',
    walls: 'Wände',
    roof: 'Dach',
    floor: 'Boden',
    openings: 'Türen und Verglasungen',
    bridges: 'Wärmebrücken',
    bridgeOverview: 'Übersicht',
    moisture: 'Oberflächenfeuchte und Tauwasser',
    surfaceMoisture: 'Oberflächenfeuchte (Schimmel, Oberflächentauwasser)',
    interstitial: 'Tauwasser im Bauteil (Glaser)',
    caps: 'Dämmkappen',
    capsPlan: 'Plan der Dämmkappen',
    balance: 'Bilanz der Gebäudehülle',
    solutions: 'Lösungen',
    plan: 'Plan zum Erreichen des Ziels',
    levers: 'Einzeln bewertete Lösungen',
    notVerified: 'Nicht nachgewiesen und Vorbehalte',
    toVerify: 'Zu prüfende Angaben',
    confirmed: 'Bestätigte Annahmen',
    missing: 'Fehlende Angaben',
    warnings: 'Hinweise',
    annex: 'Anhang — Rechendetails',
    allRecords: 'Formeln',
    allLocations: 'Stellen der Wärmebrücken',
    sources: 'Verwendete Baustoffe und Produkte',
  },
  t: {
    intro: (n, l, p) => `Anlage aus ${n} beheizten Viewbox auf ${l} Ebene${l > 1 ? 'n' : ''}, ${p}. Flächen und Wärmebrücken stammen aus dem ausgewerteten SketchUp-Modell; jede Wärmebrücke wird zweidimensional berechnet (Finite-Volumen-Verfahren, EN ISO 10211).`,
    keyFigures: 'Kennwerte',
    Umean: 'Mittlerer U-Wert der Hülle, Wärmebrücken eingeschlossen',
    target: 'Ziel',
    eta: 'Verhältnis mittlerer U-Wert / Ziel',
    Req: 'Äquivalentes R = 1 / mittlerer U-Wert (mit Rsi + Rse)',
    HT: 'H_T (Transmissionswärmeverlustkoeffizient)',
    area: 'Hüllfläche (Außenmaße)',
    bridgesShare: 'Anteil der Wärmebrücken an H_T',
    doorNeeded: 'Erforderlicher U-Wert der Türen für das Ziel (alles andere unverändert)',
    doorNeededNone: 'selbst eine perfekte Tür reicht nicht',
    doorRecommended: 'Empfohlene Türklasse',
    weighsMost: 'Größte Anteile',
    mouldSummary: (r, c, n) => `${n} Stellen geprüft: ${r ? `${r} mit Schimmel- oder Tauwasserrisiko` : 'kein Schimmel- oder Tauwasserrisiko'}${c ? `, ${c} mit Kappe` : ''}.`,
    mouldNone: 'Keine Wärmebrücke berechnet.',
    comparedQuantity: (t) => `Verglichene Größe: mittlerer U-Wert der Hülle in W/m²K = H_T / A, mit Wärmebrücken, mit Rsi und Rse, Außenmaße, Ziel ≤ ${t}.`,
    reasonFail: (u, t) => `Mittlerer U-Wert ${u} W/m²K > Ziel ${t} W/m²K.`,
    reasonOk: (u, t) => `Mittlerer U-Wert ${u} W/m²K ≤ Ziel ${t} W/m²K.`,
    reasonLimit: 'Weniger als 5 % Reserve zum Ziel.',
    reasonIncomplete: 'Es fehlen Angaben: das Ergebnis ist nicht vollständig (siehe „Fehlende Angaben“).',
    reasonSuggested: 'Einige Werte sind noch „zu prüfen“: das Urteil ist bestenfalls „grenzwertig“.',
    normsList: [
      'EN ISO 6946:2017 — Wärmedurchlasswiderstand und Wärmedurchgangskoeffizient von Bauteilen (Berechnungsverfahren)',
      'EN ISO 10211:2017 — Wärmebrücken, detaillierte numerische Berechnung (2D, Finite Volumen)',
      'EN ISO 13788:2012 — raumseitige Oberflächentemperatur zur Vermeidung kritischer Oberflächenfeuchte und Tauwasser',
      'EN ISO 13789:2017 — spezifischer Transmissionswärmeverlustkoeffizient H_T',
      'EN 14509:2013 — Sandwichelemente (deklarierter U-Wert)',
      'EN ISO 10456:2007 — Bemessungswerte der Baustoffe',
    ],
    conventionsList: [
      'Außenmaße: Flächen und Längen der Wärmebrücken werden außen an der Hülle gemessen; ψ wird in derselben Vereinbarung angegeben.',
      'R eines Bauteils: ohne Wärmeübergangswiderstände; R_T = Rsi + R + Rse; U = 1 / R_T.',
      'Stahl, der die Dämmung durchdringt, wird immer zweidimensional berechnet (nie mit dem kombinierten Verfahren).',
      'Temperaturfaktor fRsi mit Rsi = 0,25 m²K/W an allen Innenoberflächen (EN ISO 13788).',
      'Ein beheiztes Modul neben einem beheizten Modul: kein Verlust dazwischen.',
    ],
    rsTable: {
      face: 'Oberfläche',
      flow: 'Wärmestrom',
      value: 'R (m²K/W)',
      rows: [
        ['Rsi', 'horizontal (Wände)', '0,13'],
        ['Rsi', 'aufwärts (Decke, Dach)', '0,10'],
        ['Rsi', 'abwärts (Boden)', '0,17'],
        ['Rse', 'alle', '0,04'],
        ['Rsi (Feuchte)', 'alle Innenoberflächen', '0,25'],
      ],
    },
    climateRows: { place: 'Ort', thetaE: 'Außenbemessungstemperatur (Tauwasser)', thetaEMould: 'Mittel des kältesten Monats (Schimmel)', source: 'Quelle' },
    roomsCols: ['Modul', 'Nutzung', 'Beheizt', 'θi (°C)', 'rF (%)', 'fRsi,min'],
    heated: 'ja',
    unheated: 'nein',
    targetSource: 'Quelle des Ziels',
    envelopeIntro: 'Was die Studie im Modell gelesen hat: Außenwände (nach außen gerichtete Modulseiten), nicht überdeckte Dächer und Böden, Fassadentüren und -verglasungen sowie jede Stelle einer Wärmebrücke.',
    surfacesCols: ['Bauteil', 'Fläche (m²)', 'davon gegen unbeheiztes Modul (m²)'],
    lengthsCols: ['Wärmebrücke', 'Stellen', 'Länge (m)'],
    unheatedNote: 'Ein Bauteil gegen ein unbeheiztes Modul zählt mit dem Faktor b.',
    wallIntro: (n) => `Wandtyp: ${n}.`,
    layersCols: ['Schicht (innen → außen)', 'd (mm)', 'λ (W/mK)', 'R (m²K/W)', 'Status'],
    layerAir: 'Luftschicht',
    framingLine: (t) => `Tragwerk: ${t}.`,
    materialCaption: (n) => `Schnitt nach Baustoffen: ${n}`,
    roofSectionName: 'Regeldach (ein Balkenfeld, Vertikalschnitt)',
    floorSectionName: 'Regelboden (ein Balkenfeld, Vertikalschnitt)',
    battenShort: 'Latten',
    wallSectionCaption: (n) => `Horizontalschnitt der Regelwand (ein Ständerfeld) — ${n}`,
    wallFraming: (f, e, u) => `Ständer ${f} im Abstand von ${e} mm in der Dämmung: äquivalenter U-Wert, 2D über ein Feld berechnet = ${u} W/m²K (dieselbe Wand ist das flankierende Bauteil der Wärmebrückenschnitte).`,
    wallDrawnNote: 'Die Wärmebrückenschnitte (§ 5) sind mit dieser Wand gezeichnet: Ständer, Dämmung, Bahnen, belüftete Luftschicht und Bekleidung (die beiden letzten gezeichnet, nicht berechnet: Rse = Rsi, EN ISO 6946 § 6.9.4).',
    wallPose: (out, posts, rims) =>
      out === null
        ? 'Einbau: bündig mit der Box, außen nichts — Stützen und Randträger sind außen nicht abgedeckt, sie werden von innen nachgedämmt.'
        : `Einbau: die Wand steht ${out} mm nach außen vor, ${posts ? 'vor den Stützen' : 'zwischen den Stützen (Stützen außen nicht abgedeckt)'}, ${rims ? 'und vor den Randträgern von Dach und Boden' : 'ohne über das Dach oder den Boden zu laufen (Randträger von innen gedämmt)'}.`,
    displayLegend: { vapour: 'Dampfbremse', membrane: 'dünne Bahn (Unterdeckbahn…)', outside: 'gezeichnet, nicht berechnet (Bekleidung)', batten: 'Lattung' },
    battensIn: (w, e, counted) => `+ Lattung ${w} mm, Abstand ${e} mm${counted ? '' : ' (nicht berechnet)'}`,
    framingWords: [['bois', 'Holz'], ['acier', 'Stahl'], ['tube', 'Rohr'], ['montant', 'Ständer']],
    studsIn: (n, e) => `+ Ständer ${n} im Abstand von ${e} mm`,
    ventedLayer: (t) => `Stark belüftete Luftschicht ${t} mm (Rse = Rsi)`,
    notCalculated: 'gezeichnet, nicht berechnet',
    sectionSides: { inside: 'innen', outside: 'außen' },
    airLabels: { inside: 'INNEN', outside: 'AUSSEN' },
    roofIntro: 'Das Dach wird zweidimensional über ein Feld der Stahlpfetten berechnet (äquivalenter U-Wert).',
    floorIntro: 'Der Boden wird zweidimensional über ein Feld der Stahlträger berechnet (äquivalenter U-Wert), Unterseite gegen Außenluft.',
    periodLine: (u, w) => `Äquivalenter U-Wert = ${u} W/m²K (Feldbreite ${w} mm).`,
    roofBuild: (i, j, p, m) => `Aufbau: ${i} zwischen Pfetten ${j}, ${p}${m ? `, ${m}` : ''}.`,
    floorBuild: (b, i, j, u, c) => `Aufbau: ${b}, ${i} zwischen Trägern ${j}${u ? `, ${u}` : ''}; Kanal der Randträger: ${c}.`,
    floorChannel: { filled: 'gedämmt', underFlange: 'unter dem Obergurt gedämmt' },
    noUnder: '',
    under: (t) => `durchgehendes PIR ${t} mm unter dem Boden`,
    lining: (t) => `Innendämmung PIR ${t} mm (Stützen eingeschlossen).`,
    openingsCols: ['Bauteil', 'Fläche (m²)', 'U (W/m²K)', 'Herkunft'],
    doorFrom: { custom: 'tatsächliche Tür (eingegeben)', class: 'gewählte Klasse, beim Lieferanten anzufragen', recommended: 'für das Ziel empfohlene Klasse', best: 'beste angebotene Klasse (reicht allein nicht)', default: 'Standardklasse' },
    glazingFrom: { typed: 'Uw eingegeben', single: 'Einfachverglasung 10 mm (durch das Uw des Produkts ersetzen)' },
    doorPsi: (p) => `Türeinbau: ψ = ${p} W/mK angenommen (Vorberechnung Bern), mit der tatsächlichen Zarge zu berechnen.`,
    bridgesIntro: 'Jeder Anschlusstyp wird im Schnitt gezeichnet und zweidimensional berechnet. ψ auf Außenmaße bezogen. Ein Typ kann Stellen mit und ohne Kappe haben: ψ des Typs = längengewichtetes Mittel.',
    bridgesCols: ['Wärmebrücke', 'Länge (m)', 'ψ (W/mK)', 'H (W/K)', 'Mit Kappe', 'Niedrigster fRsi', 'Feuchte'],
    capsCount: (c, n) => `${c} / ${n}`,
    detailCaption: (n) => `Berechneter Schnitt: ${n}`,
    detailFacts: (p, f, t) => `ψ = ${p} W/mK · fRsi = ${f} · θsi,min = ${t} °C (bei den Bedingungen des Schnitts)`,
    capVariants: 'Kappen dieses Typs',
    tempLegend: (e, i) => `Temperaturen für θe = ${e} °C und θi = ${i} °C`,
    coldPoint: 'kältester Punkt',
    stackNote: (gap) => `Stöße zwischen Ebenen: die obere Box steht auf der unteren mit einem Zwischenraum von ${gap} mm zwischen dem unteren Dach und dem oberen Boden, an der Fassade durch ein Band geschlossen; unteres Dach und oberer Boden trennen zwei beheizte Räume (kein Verlust), die Wärmebrücke wird am Schnitt des Stoßes berechnet.`,
    stackNoteBand: (gap, band) => `Stöße zwischen Ebenen: die obere Box steht auf der unteren mit einem Zwischenraum von ${gap} mm zwischen dem unteren Dach und dem oberen Boden, von außen über die ganze Höhe gedämmt (PIR ${band} mm vor den Randträgern und dem Zwischenraum); unteres Dach und oberer Boden trennen zwei beheizte Räume (kein Verlust), die Wärmebrücke wird am Schnitt des Stoßes berechnet.`,
    stackOpen: 'Stöße zwischen Ebenen: der Zwischenraum zwischen den gestapelten Boxen liegt hinter einer ungedämmten Verkleidung (oder ist offen); die Verkleidung schützt vor Wind, dämmt aber nicht, der Zwischenraum zählt als Außenluft (auf der sicheren Seite): unteres Dach und oberer Boden sind Außenbauteile, mit einem oberen Randträger unten und einem unteren Randträger oben.',
    confirmedLine: (what, value, by, date) =>
      `${{ glazing: 'Uw der Verglasung', 'door-class': 'U der Türen (Lieferant)', 'door-pose': 'ψ des Türeinbaus', stack: 'Zwischenraum zwischen Ebenen', underfloor: 'Boden über geschlossenem Kriechraum: Verfahren EN ISO 13370 § 9.3' }[what]}${value ? `: ${value}` : ''} — bestätigt von ${by} am ${date}`,
    verifyStack: (gap) => `Stöße zwischen Ebenen: Zwischenraum ${gap} mm, an der Fassade durch ein Band geschlossen (Annahme, an der Anlage zu bestätigen)`,
    verifyStackBand: (gap, band) => `Stöße zwischen Ebenen: Zwischenraum ${gap} mm, von außen gedämmt (PIR ${band} mm) — Höhe des Zwischenraums an der Anlage zu bestätigen`,
    verifyStackOpen: 'gestapelte Boxen: Zwischenraum hinter einer ungedämmten Verkleidung als Außenluft gerechnet (auf der sicheren Seite) — eine Außendämmung beseitigt diese Verluste',
    moistureIntro: 'Eine Innenoberfläche darf im kältesten Monat 80 % relative Feuchte nicht überschreiten (Schimmel) und bei der Außenbemessungstemperatur nicht unter den Taupunkt fallen (Tauwasser). Jede Stelle wird mit dem anspruchsvollsten Raum der angrenzenden Module verglichen.',
    roomsMouldCols: ['Nutzung', 'θi (°C)', 'rF (%)', 'Min. θsi Schimmel (°C)', 'fRsi,min Schimmel', 'fRsi,min Taupunkt'],
    riskCols: ['Stelle', 'Kappe', 'fRsi', 'Minimum', 'Raum'],
    noRisk: 'Keine Stelle mit Risiko.',
    fieldsIntro: 'Regelbereiche: kälteste raumseitige Oberfläche über den Profilen, die die Dämmung durchdringen (Dachträger, Bodenträger, Ständer), in 2D über ein Raster berechnet — eine kalte Linie entlang jedes Profils.',
    fieldsCols: ['Bauteil', 'Über', 'θsi (°C)', 'fRsi', 'Minimum', 'Zustand'],
    fieldElements: { wall: 'Wände', roof: 'Dach (Decke)', floor: 'Boden' },
    fieldOk: 'kein Risiko',
    fieldRisk: 'Risiko',
    fieldsRisk: (n) => `${n === 1 ? 'Ein Bauteil hat' : `${n} Bauteile haben`} im Regelbereich eine kalte Linie (über den Profilen): siehe § 6.1.`,
    glaserIntro: (room, ti, phi, te, phe) => `Dampfdiffusion durch die Regelbauteile, stationär bei den Bemessungsbedingungen: feuchtester Raum „${room}“ (${ti} °C, ${phi} %), außen ${te} °C und ${phe} %. Der Dampfdruck kann den Sättigungsdruck nicht überschreiten: wo er ihn berührt, fällt Tauwasser aus.`,
    glaserCols: ['Bauteil', 'Schichten (innen → außen)', 'Ergebnis', 'Wo', 'g/m² pro Tag', 'Monatsverfahren'],
    glaserElements: { wall: 'Wände', roof: 'Dach', floor: 'Boden' },
    glaserStatus: { sealed: 'dampfdicht (Metalldeckschicht, Aluminiumkaschierung): keine Diffusion', barrier: 'kein Tauwasser (dampfdichte Schicht auf der Innenseite)', none: 'kein Tauwasser', cond: 'Tauwasser', missing: 'Angabe fehlt', dries: (max) => `bis ${max} g/m², trocknet im Jahr aus`, notDry: (left) => `trocknet nicht aus: ${left} g/m² bleiben nach einem Jahr`, noneMonthly: 'kein Tauwasser' },
    glaserAt: { surfaceIn: 'Innenoberfläche', surfaceOut: 'Außenoberfläche', between: (a, b) => `zwischen ${a} und ${b}`, in: (a) => `in ${a}` },
    glaserMonths: (src) => `Monatsverfahren mit dem Monatsklima des Ortes${src ? ` (${src})` : ''}.`,
    powerSource: (a) =>
      `NASA POWER (NASA LaRC), Klimatologie MERRA-2${a.period ? ` ${a.period}` : ''}, Monatsmittel T2M / RH2M am Punkt ${a.lat.toFixed(3)} / ${a.lon.toFixed(3)} (${a.found ? a.found.split(',').slice(0, 2).join(',').trim() : a.place}, Ort über OpenStreetMap)${a.elevation !== undefined ? `, Höhe der Gitterzelle ≈ ${a.elevation} m` : ''} — Mittelwerte einer Gitterzelle von etwa 50 km, keine Messstation: zu prüfen`,
    glaserNoMonths: 'Monatsklima des Ortes nicht eingegeben: Berechnung nur bei den Bemessungsbedingungen, die die Jahresmenge überschätzt — das Monatsverfahren zeigt, ob das Wasser austrocknet.',
    glaserMissing: (names) => `Angabe fehlt: ${names} (Datenblatt des Produkts).`,
    glaserVerify: (e) => `${e}: Tauwasser im Bauteil bei den Bemessungsbedingungen — mit dem Monatsklima des Ortes zu prüfen (§ 6.2)`,
    foilVerify: (e, l) => `${e}: „${l}“ durch die Aluminiumkaschierung als dampfdicht gerechnet — Stöße zwischen den Platten und entlang der Pfetten mit Aluminiumklebeband zu schließen`,
    glaserNote: 'Wände im Bereich der Dämmung (zwischen den Ständern); was hinter einer belüfteten Luftschicht liegt, zählt nicht; eine Stahldeckschicht hält den Dampf auf, ebenso eine PIR-Platte mit Aluminiumkaschierung (das tatsächliche Produkt in der Bibliothek ändert das Ergebnis). μ der generischen Baustoffe: Werte zu prüfen.',
    glaserLegend: { psat: 'Sättigungsdruck', p: 'Dampfdruck', inside: 'innen', outside: 'außen' },
    riskLeft: (n) => `${n} Stelle${n > 1 ? 'n' : ''} weiterhin mit Risiko: siehe Spalte „Minimum“.`,
    capsIntro: 'Kappen aus PIR (λ 0,022 W/mK), 50 mm Überlappung auf die Nachbarpaneele. Die Studie setzt sie dort, wo ein Feuchterisiko besteht, und auf Wunsch Stelle für Stelle bis zum Ziel.',
    capsCols: ['Code', 'Wo / Kappe', 'Anz.', 'Länge (m)'],
    noCaps: 'Keine Kappe gesetzt.',
    capsNote: 'Der Plan der Dämmkappen (A3) liegt am Ende des Berichts bei.',
    balanceIntro: 'H_T = Σ b·U·A + Σ ψ·l (EN ISO 13789, Außenmaße); mittlerer U-Wert = H_T / A.',
    balanceCols: ['Posten', 'Menge', 'U oder ψ', 'H (W/K)', 'Anteil'],
    total: 'Summe',
    solutionsIntro: 'Jede Lösung wird mit dem Rechenkern neu berechnet (2D-Details eingeschlossen); der Gewinn gilt genau für diese Lösung allein.',
    leversCols: ['Lösung', 'Menge', 'ΔH (W/K)', 'Mittlerer U-Wert danach', 'Kosten'],
    planCols: ['Schritt', 'Lösung', 'Mittlerer U-Wert danach', 'Kosten'],
    planReached: 'Ziel mit diesem Plan erreicht.',
    planNotReached: 'Ziel mit den verfügbaren Lösungen nicht erreicht.',
    noSolutions: 'Für diesen Bericht keine Lösungen gesucht (Reiter „Lösungen“).',
    notVerifiedList: [
      'Luftdichtheit, Lüftung, solare Gewinne, instationäres Verhalten, Heizwärmebedarf.',
      'Anschlüsse der Innenwände an die Hülle.',
      'Dampfdiffusion in den Bauteilen (Glaser): nicht berechnet.',
    ],
    pointsNotVerified: {
      done: 'Ecken und Stützenstöße × Randträger und Geschossstöße sind in 3D berechnet (§ 5).',
      off: 'Punktförmige Wärmebrücken der Ecken und Stützenstöße × Randträger / Geschossstöße: nicht berücksichtigt — Option „Punktförmige Wärmebrücken 3D“ der Studie.',
    },
    pointsTitle: 'Punktförmige Wärmebrücken (3D-Berechnung)',
    pointsIntro: 'Wo eine Stütze (Ecke oder Stoß zweier Boxen) auf den oberen oder unteren Randträger trifft, wird der Wärmestrom in 3D berechnet (finite Volumen); χ = L3D − Σ L2D·l + Σ U·A, die 2D-Modelle stammen aus demselben 3D-Modell. Ein negatives χ bedeutet, dass die linienförmigen Wärmebrücken an dieser Stelle schon etwas zu viel zählten.',
    pointsCols: ['Punkt', 'Dämmkappen', 'Anzahl', 'χ (W/K)', 'H (W/K)'],
    pointKinds: { 'corner-out': 'Außenecke', 'corner-in': 'Innenecke', 'box-junction': 'Stoß zweier Boxen (Stützen)' },
    pointZones: { top: 'oberer Randträger', bottom: 'unterer Randträger', stack: 'Geschossstoß' },
    otherWalls: 'Weitere Wandtypen, Fassade für Fassade gewählt (die Wärmebrücken dieser Fassaden sind mit ihrer Wand berechnet):',
    otherWallsCols: ['Wand', 'U (W/m²K)', 'Fläche (m²)', 'H (W/K)'],
    sideHeated: (l) => `Fassade ${l}: an ein beheiztes, gedämmtes Gebäude angrenzend — Wand, Türen, Verglasungen und Wärmebrücken dieser Fassade nicht gerechnet (b = 0).`,
    sideUnheated: (l, b) => `Fassade ${l}: an einen unbeheizten Raum angrenzend — Verluste × b = ${b} (EN ISO 13789).`,
    elementsTitle: 'Füße und Durchdringungen (3D-Berechnung)',
    elementsIntro: 'In der Studie erfasste Elemente: Füße unter dem unteren Randträger (Fußaufnahme als Flachstahl 130 × 15 der Tragwerksbibliothek, Fuß im Abstand der Viewbox-Vorlage von der Fassade) und Durchdringungen einer Wand, des Daches oder des Bodens (Leitung, Rohr, Befestigung…), mit der eingegebenen Geometrie. χ = Wärmestrom mit dem Element − ohne, am selben 3D-Modell (Regelbereich oder unterer Randträger auf 1,2 m); ein runder Querschnitt wird als flächengleiches Quadrat gerechnet.',
    elementsCols: ['Element', 'Ort', 'Anzahl', 'χ (W/K)', 'H (W/K)'],
    elementWhere: { foot: 'Fuß unter dem unteren Randträger', wall: 'durch eine Wand', roof: 'durch das Dach', floor: 'durch den Boden' },
    elementMissing: 'Angaben fehlen',
    elementDefault: { foot: 'Füße', through: 'Durchdringung' },
    elementsTotal: (h) => `Summe Füße und Durchdringungen: ${h} W/K (in H_T enthalten).`,
    elementsNotVerified: {
      done: 'Füße und Durchdringungen: mit der eingegebenen Geometrie berechnet (§ 5); nicht erfasste Fußplatten, Befestigungen und Durchdringungen sind nicht berücksichtigt.',
      off: 'Füße, Fußplatten und technische Durchdringungen (Leitungen, Rohre, Befestigungen): nicht erfasst, nicht berücksichtigt.',
    },
    pointsTotal: (h) => `Summe der punktförmigen Wärmebrücken: ${h} W/K (in H_T enthalten).`,
    noCap: 'ohne Dämmkappe',
    verifyMaterial: (n) => `λ von „${n}“: Standardwert, mit dem Datenblatt des Produkts zu prüfen`,
    verifyGlazingTyped: (u) => `Verglasungen: Uw ${u} W/m²K eingegeben, mit dem Datenblatt zu bestätigen`,
    verifyGlazingSingle: 'Verglasungen: U einer Einfachverglasung 10 mm berechnet, durch das Uw des Produkts zu ersetzen',
    verifyDoorClass: (u) => `Türen: U ≤ ${u} W/m²K beim Lieferanten anzufragen`,
    verifyDoorPsi: (p) => `Türeinbau: ψ ${p} W/mK angenommen, mit der tatsächlichen Zarge zu berechnen`,
    missingWall: 'Wandtyp fehlt in der Bibliothek',
    missingDetail: (c) => `${c}: Detail unvollständig`,
    missingPeriod: (e) => `${e}: 2D-Berechnung unvollständig`,
    reserve: 'Interne Vorstudie mit dem VEM-Werkzeug, vor der Weitergabe als Nachweis von einem Bauphysiker zu prüfen.',
    locationsCols: ['Stelle', 'Länge (m)', 'Kappe', 'ψ', 'H (W/K)', 'fRsi'],
    sourcesCols: ['Baustoff / Produkt', 'λ (W/mK)', 'Status', 'Quelle'],
    statusKnown: 'geprüft',
    statusSuggested: 'zu prüfen',
    statusMissing: 'fehlt',
    yes: 'ja',
    no: 'nein',
    perUnit: { m: 'm', m2: 'm²', piece: 'Stk.' },
  },
  rec: {
    U: (n) => `U-Wert des Bauteils — ${n}`,
    Ueq: (n) => `Äquivalenter U-Wert eines Feldes — ${n}`,
    psi: (n) => `ψ — ${n}`,
    fRsi: (n) => `Temperaturfaktor — ${n}`,
    HT: 'Transmissionswärmeverlustkoeffizient der Hülle',
    Umean: 'Mittlerer U-Wert der Hülle (mit Wärmebrücken)',
    clauseU: 'EN ISO 6946:2017 § 6',
    clauseUeq: 'EN ISO 10211:2017 / EN ISO 6946:2017 § 6.7.1 (numerische Berechnung)',
    clausePsi: 'EN ISO 10211:2017 § 10.3 (Gleichung 19)',
    clauseFRsi: 'EN ISO 13788:2012 (Rsi = 0,25 m²K/W)',
    clauseHT: 'EN ISO 13789:2017 (Außenmaße)',
    dimsExt: 'Außenmaße',
  },
  warnings: [
    [/^Installation sur plusieurs niveaux, vide entre les box derrière.*/, () => 'Anlage auf mehreren Ebenen, Zwischenraum zwischen den Boxen hinter einer ungedämmten Verkleidung (oder offen): unteres Dach und oberer Boden zählen als außen (oberer Randträger unten, unterer Randträger oben); Umriss der Randträger angenähert.'],
    [/^Installation sur plusieurs niveaux.*/, () => 'Anlage auf mehreren Ebenen: Zwischenraum zwischen den gestapelten Boxen an der Fassade gedämmt (Stoß zwischen den Ebenen berechnet), zu bestätigen; Umriss der Randträger angenähert.'],
    [/^Box non chauffées : aucune paroi commune.*/, () => 'Unbeheizte Module: kein gemeinsames Bauteil mit einem beheizten Modul gefunden.'],
    [/^Hauteur de porte non lue dans le modèle : (\d+) mm par défaut\.$/, (m) => `Türhöhe nicht im Modell gelesen: ${m[1]} mm als Standard.`],
    [/^(.+) : les ouvertures dépassent la surface du mur$/, (m) => `${m[1]}: die Öffnungen übersteigen die Wandfläche`],
  ],
};

export const THERMAL_LABELS: Record<Lang, ThermalLabels> = { fr: FR, en: EN, de: DE };

/** Remarque de l'enveloppe (en français dans le moteur) dans la langue du rapport. */
export function warningIn(lang: Lang, text: string): string {
  for (const [re, f] of THERMAL_LABELS[lang].warnings) {
    const m = text.match(re);
    if (m) return f(m);
  }
  return text;
}

/** Mots français qui ne doivent pas rester dans un rapport anglais / allemand (test). */
export const FRENCH_MARKERS = [' de la ', ' des ', ' du ', ' avec ', ' sans ', ' pour ', 'capot', 'Rive ', 'Jonction', 'Angle sortant', 'Plancher', 'Toiture', 'Murs ', 'à vérifier', 'chauff', 'Pose des', ' côté', 'moisissure', 'Douches'];

/** Textes par défaut de l'étude (source du climat, de l'objectif) traduits ; un texte saisi reste tel quel. */
export const DEFAULT_TEXTS: Array<{ fr: string; en: string; de: string }> = [
  {
    fr: 'θe −8 °C : exemple du pré-calcul de Berne (spec § 3.4) ; mois le plus froid 0 °C : valeur d’attente — à confirmer sur SIA 2028 / MétéoSuisse',
    en: 'θe −8 °C: example of the Bern pre-calculation; coldest month 0 °C: provisional value — to be confirmed with SIA 2028 / MeteoSwiss',
    de: 'θe −8 °C: Beispiel der Vorberechnung Bern; kältester Monat 0 °C: vorläufiger Wert — mit SIA 2028 / MeteoSchweiz zu bestätigen',
  },
  {
    fr: 'A. Pinchart 30.11.2026 : « U ≤ 0,20 W/m²K pour l’enveloppe » (Berne)',
    en: 'A. Pinchart 30.11.2026: “U ≤ 0.20 W/m²K for the envelope” (Bern)',
    de: 'A. Pinchart 30.11.2026: „U ≤ 0,20 W/m²K für die Hülle“ (Bern)',
  },
  { fr: 'saisi dans l’étude', en: 'entered in the study', de: 'in der Studie eingegeben' },
  { fr: 'Berne (CH)', en: 'Bern (CH)', de: 'Bern (CH)' },
  // bibliothèque de départ : noms des produits et sources (annexe des rapports EN / DE)
  { fr: 'QuadCore — panneau de façade', en: 'QuadCore — façade panel', de: 'QuadCore — Fassadenpaneel' },
  { fr: 'Panneau sandwich de toiture 60 mm (Viewbox Light, entre traverses)', en: 'Roof sandwich panel 60 mm (Viewbox Light, between cross-members)', de: 'Dach-Sandwichpaneel 60 mm (Viewbox Light, zwischen den Querträgern)' },
  { fr: 'Panneau sandwich de toiture 45 mm à tôles aluminium (Viewbox, sur les gîtes)', en: 'Roof sandwich panel 45 mm with aluminium sheets (Viewbox, on the joists)', de: 'Dach-Sandwichpaneel 45 mm mit Aluminiumdeckschichten (Viewbox, auf den Pfetten)' },
  { fr: 'Mur Nidaplast (Viewbox)', en: 'Nidaplast wall (Viewbox)', de: 'Nidaplast-Wand (Viewbox)' },
  { fr: 'Porte extérieure Viewbox', en: 'Viewbox external door', de: 'Viewbox-Außentür' },
  { fr: 'EN ISO 10456:2007 tableau 3', en: 'EN ISO 10456:2007 table 3', de: 'EN ISO 10456:2007 Tabelle 3' },
  { fr: 'Kingspan QuadCore KS1000RW / AWP — fiches techniques (spec annexe B)', en: 'Kingspan QuadCore KS1000RW / AWP — data sheets (spec annex B)', de: 'Kingspan QuadCore KS1000RW / AWP — Datenblätter (Spezifikation Anhang B)' },
  { fr: 'Spec étude thermique, annexe A (hypothèse du pré-calcul de Berne)', en: 'Thermal study spec, annex A (assumption of the Bern pre-calculation)', de: 'Spezifikation Wärmeschutz-Studie, Anhang A (Annahme der Vorberechnung Bern)' },
  { fr: 'U de la porte à fournir (fabricant)', en: 'Door U to be supplied (manufacturer)', de: 'U der Tür vom Hersteller anzugeben' },
  { fr: 'fiche à fournir', en: 'data sheet to be supplied', de: 'Datenblatt anzugeben' },
  { fr: 'film mince : résistance thermique négligée', en: 'thin film: thermal resistance neglected', de: 'dünne Folie: Wärmedurchlasswiderstand vernachlässigt' },
  { fr: 'valeur typique du marché (λD courant)', en: 'typical market value (usual λD)', de: 'marktüblicher Wert (üblicher λD)' },
];

export function defaultTextIn(lang: Lang, text: string): string {
  if (lang === 'fr') return text;
  return DEFAULT_TEXTS.find((t) => t.fr === text)?.[lang] ?? text;
}
