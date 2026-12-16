// Textes FR / EN / DE du bilan détaillé terme par terme (lot 3, 16.12.2026) : tableau des termes élémentaires du
// rapport (§ 8.3), onglet Excel « Bilan détaillé », tableau de l'écran, qualification des moteurs numériques. Les
// libellés des termes sont refaits par langue à partir de leur nature (paroi, type de raccord, point 3D), jamais du
// texte français du moteur. Pur.
import type { Adjacent, Contribution, ContributionFamily, Convention, MethodKey } from '../core/contributions';
import type { EngineId, EngineQualification } from '../core/validation';
import type { EnvelopeElement } from '../core/envelope';
import type { Lang } from './i18n';
import { THERMAL_LABELS } from './i18n';

export interface ContribLabels {
  title: string;
  intro: string;
  cols: [string, string, string, string, string, string, string, string, string, string];
  family: Record<ContributionFamily, string>;
  /** mots de la formule avec valeurs (surfacique, linéique, ponctuel) */
  words: [string, string, string];
  adjacent: Record<Adjacent, string>;
  method: Record<MethodKey, string>;
  state: { computed: string; zero: string; notEntered: string; notApplicable: string };
  status: Record<'ok' | 'suggested' | 'missing', string>;
  flags: Record<Contribution['flags'][number], string>;
  faces: (n: number) => string;
  places: (n: number) => string;
  convention: Record<Convention, string>;
  conventionLine: (c: string) => string;
  subtotal: (f: string) => string;
  total: string;
  checksTitle: string;
  noFlag: string;
  notEnteredLine: (n: number) => string;
  notApplicableLine: (label: string, reason: string) => string;
  qualTitle: string;
  qualIntro: string;
  qualCols: [string, string, string, string];
  qualStatus: Record<EngineQualification['status'], string>;
  engines: Record<EngineId, { name: string; checks: string; boundary: string; missing: string }>;
  sheet: string;
  register: {
    title: string;
    intro: string;
    cols: [string, string, string, string, string, string, string, string, string];
    element: Record<'wall' | 'roof' | 'floor', string>;
    source: Record<'reconnue' | 'saisie' | 'supposee-fermee' | 'a-qualifier', string>;
    openings: Record<'model' | 'entered' | 'confirmed-zero' | 'not-entered', string>;
    totals: (gross: string, openings: string, net: string, ref: string) => string;
    bToEnter: string;
    party: string;
  };
}

const FR_ENGINES = (): ContribLabels['engines'] => ({
  fv2d: {
    name: 'Détails 2D (volumes finis, EN ISO 10211)',
    checks: 'exactitude 1D, bilan d’énergie < 1e-6, maillage deux fois plus fin : ψ et L2D à moins de 1 %, fRsi à moins de 0,01, invariance par rotation et symétrie',
    boundary: 'Rsi 0,13 / 0,10 / 0,17, Rse 0,04 ; Rsi 0,25 pour fRsi ; bords coupés adiabatiques ; distance des plans de coupe non contrôlée automatiquement',
    missing: 'EN ISO 10211:2017 annexe C (cas de référence 2D et tolérances) : texte non disponible',
  },
  fv3d: {
    name: 'Ponts ponctuels 3D (volumes finis)',
    checks: 'dalle 1D exacte en 3D, modèle extrudé ⇒ χ = 0, angles symétriques, bilan équilibré',
    boundary: 'mêmes coefficients de surface que le 2D ; χ = L3D − Σ L2D·l + Σ U·A',
    missing: 'EN ISO 10211:2017 annexe C (cas de référence 3D et tolérances) : texte non disponible',
  },
  layers: {
    name: 'Parois en couches (EN ISO 6946)',
    checks: 'résistances des couches, lames d’air (annexe D), méthode combinée et ses limites',
    boundary: 'Rsi / Rse du tableau 7 ; lame très ventilée : couches extérieures ignorées, Rse = Rsi',
    missing: 'exemples chiffrés de la norme non disponibles',
  },
  glaser: {
    name: 'Diffusion de vapeur (EN ISO 13788 § 7)',
    checks: 'plans de condensation, cumul mensuel et séchage sur climats d’essai',
    boundary: 'régime permanent par mois ; ne remplace pas une simulation EN 15026',
    missing: 'exemple de calcul de la norme non disponible',
  },
  iso13370: {
    name: 'Planchers sur sol (EN ISO 13370)',
    checks: 'dalle sur terre-plein, vide sanitaire, plancher sur air extérieur',
    boundary: 'λ du sol 2,0 W/mK par défaut (à vérifier) ; formules relues sur sources secondaires',
    missing: 'texte d’EN ISO 13370 et ses exemples non disponibles',
  },
});

export const CONTRIB_LABELS: Record<Lang, ContribLabels> = {
  fr: {
    title: 'Bilan détaillé terme par terme',
    intro:
      'Chaque terme de H_T avec sa quantité, son coefficient (signe gardé), sa multiplicité n, le facteur b et ce qu’il y a derrière, la méthode et la convention dimensionnelle. Un terme « non saisi » rend le bilan incomplet ; « non applicable » est exclu avec sa raison ; « zéro calculé » est compté.',
    cols: ['Terme', 'Famille', 'Quantité', 'U / ψ / χ', 'n', 'b', 'Derrière', 'Méthode', 'H (W/K)', 'État'],
    family: { surface: 'surfacique', linear: 'linéique', point: 'ponctuel' },
    words: ['surfacique', 'linéique', 'ponctuel'],
    adjacent: { exterieur: 'air extérieur', 'local-non-chauffe': 'local non chauffé', 'batiment-chauffe': 'bâtiment chauffé', sol: 'sol', 'vide-sanitaire': 'vide sanitaire', inconnu: 'non renseigné' },
    method: {
      iso6946: 'EN ISO 6946',
      period2d: 'période 2D (EN ISO 10211)',
      fv2d: 'calcul 2D EN ISO 10211',
      fv3d: 'calcul 3D EN ISO 10211',
      element3d: 'calcul 3D avec / sans l’élément',
      declared: 'U déclaré (EN 14509)',
      entered: 'U saisi ou classe',
      assumed: 'valeur supposée',
      iso13370: 'EN ISO 13370',
      catalogue: 'catalogue (EN ISO 14683)',
    },
    state: { computed: 'calculé', zero: 'zéro calculé', notEntered: 'non saisi', notApplicable: 'non applicable' },
    status: { ok: 'vérifié', suggested: 'à vérifier', missing: 'manquant' },
    flags: {
      negative: 'valeur négative gardée : contrôler la convention dimensionnelle (normal à un angle sortant en dimensions extérieures)',
      'double-count': 'déjà compris dans un U déclaré : pas compté une seconde fois',
      'b-unjustified': 'facteur b ≠ 1 sans justification saisie',
    },
    faces: (n) => `${n} face${n > 1 ? 's' : ''}`,
    places: (n) => `${n} endroit${n > 1 ? 's' : ''}`,
    convention: { exterieure: 'dimensions extérieures', interieure: 'dimensions intérieures', 'interieure-globale': 'dimensions intérieures hors tout' },
    conventionLine: (c) => `Convention : ${c} (EN ISO 13789:2017) pour tous les termes ; les ψ sont calculés dans la même convention.`,
    subtotal: (f) => `Sous-total ${f}`,
    total: 'H_T',
    checksTitle: 'Contrôles du bilan',
    noFlag: 'Aucun terme signalé : pas de valeur négative, pas de double comptage, chaque b ≠ 1 a sa justification.',
    notEnteredLine: (n) => `${n} terme${n > 1 ? 's' : ''} non saisi${n > 1 ? 's' : ''} : H_T n’est pas déterminable tant qu’ils manquent.`,
    notApplicableLine: (l, r) => `${l} : non applicable — ${r}.`,
    qualTitle: 'Qualification des moteurs numériques',
    qualIntro:
      'Aucun détail n’est marqué « validé sur référence » sans rapport de test (cas de référence, édition de la norme, version du moteur, tolérance de la source). Ce qui est vérifié aujourd’hui par les tests du dépôt :',
    qualCols: ['Moteur', 'État', 'Vérifié par les tests', 'Pièce manquante'],
    qualStatus: { 'validated-reference': 'validé sur référence', 'not-validated': 'non validé sur cas de référence' },
    engines: FR_ENGINES(),
    sheet: 'Bilan détaillé',
    register: {
      title: 'Registre des faces',
      intro: 'Chaque face de l’enveloppe : surface brute, baies, surface nette, ce qu’il y a derrière (une seule affectation par face), facteur b, source de la géométrie et état des baies. « Aucune baie (confirmé) » et « non renseignées » sont distincts : la seconde reste à qualifier.',
      cols: ['Face', 'Paroi', 'Brut (m²)', 'Baies (m²)', 'Net (m²)', 'Derrière', 'b', 'Source', 'Baies'],
      element: { wall: 'mur', roof: 'toiture', floor: 'plancher' },
      source: { reconnue: 'reconnue (modèle)', saisie: 'saisie', 'supposee-fermee': 'supposée fermée', 'a-qualifier': 'à qualifier' },
      openings: { model: 'lues dans le modèle', entered: 'saisies', 'confirmed-zero': 'aucune (confirmé)', 'not-entered': 'non renseignées' },
      totals: (g, o, n, r) => `Total : brut ${g} m², baies ${o} m², net ${n} m² ; surface de référence (b > 0, hors mitoyen) ${r} m².`,
      bToEnter: 'à saisir',
      party: 'hors référence',
    },
  },
  en: {
    title: 'Term-by-term balance',
    intro:
      'Each term of H_T with its quantity, its coefficient (sign kept), its multiplicity n, the factor b and what lies behind, the method and the dimension convention. A term « not entered » makes the balance incomplete; « not applicable » is excluded with its reason; « computed zero » is counted.',
    cols: ['Term', 'Family', 'Quantity', 'U / ψ / χ', 'n', 'b', 'Behind', 'Method', 'H (W/K)', 'State'],
    family: { surface: 'surface', linear: 'linear', point: 'point' },
    words: ['surface', 'linear', 'point'],
    adjacent: { exterieur: 'outside air', 'local-non-chauffe': 'unheated space', 'batiment-chauffe': 'heated building', sol: 'ground', 'vide-sanitaire': 'crawl space', inconnu: 'not given' },
    method: {
      iso6946: 'EN ISO 6946',
      period2d: '2D period (EN ISO 10211)',
      fv2d: '2D calculation EN ISO 10211',
      fv3d: '3D calculation EN ISO 10211',
      element3d: '3D calculation with / without the element',
      declared: 'declared U (EN 14509)',
      entered: 'U entered or class',
      assumed: 'assumed value',
      iso13370: 'EN ISO 13370',
      catalogue: 'catalogue (EN ISO 14683)',
    },
    state: { computed: 'computed', zero: 'computed zero', notEntered: 'not entered', notApplicable: 'not applicable' },
    status: { ok: 'verified', suggested: 'to check', missing: 'missing' },
    flags: {
      negative: 'negative value kept: check the dimension convention (normal at an outer corner with external dimensions)',
      'double-count': 'already included in a declared U: not counted twice',
      'b-unjustified': 'factor b ≠ 1 without a stated reason',
    },
    faces: (n) => `${n} face${n > 1 ? 's' : ''}`,
    places: (n) => `${n} location${n > 1 ? 's' : ''}`,
    convention: { exterieure: 'external dimensions', interieure: 'internal dimensions', 'interieure-globale': 'overall internal dimensions' },
    conventionLine: (c) => `Convention: ${c} (EN ISO 13789:2017) for every term; the ψ values are calculated in the same convention.`,
    subtotal: (f) => `Subtotal ${f}`,
    total: 'H_T',
    checksTitle: 'Balance checks',
    noFlag: 'No term flagged: no negative value, no double counting, every b ≠ 1 has its reason.',
    notEnteredLine: (n) => `${n} term${n > 1 ? 's' : ''} not entered: H_T cannot be determined while ${n > 1 ? 'they are' : 'it is'} missing.`,
    notApplicableLine: (l, r) => `${l}: not applicable — ${r}.`,
    qualTitle: 'Qualification of the numerical engines',
    qualIntro:
      'No detail is marked « validated on reference » without a test report (reference case, edition of the standard, engine version, tolerance of the source). What the repository tests check today:',
    qualCols: ['Engine', 'State', 'Checked by the tests', 'Missing piece'],
    qualStatus: { 'validated-reference': 'validated on reference', 'not-validated': 'not validated on reference cases' },
    engines: {
      fv2d: {
        name: '2D details (finite volumes, EN ISO 10211)',
        checks: '1D exactness, energy balance < 1e-6, mesh twice as fine: ψ and L2D within 1 %, fRsi within 0.01, invariance under rotation and mirror',
        boundary: 'Rsi 0.13 / 0.10 / 0.17, Rse 0.04; Rsi 0.25 for fRsi; cut edges adiabatic; distance of the cut planes not checked automatically',
        missing: 'EN ISO 10211:2017 annex C (2D reference cases and tolerances): text not available',
      },
      fv3d: {
        name: '3D point bridges (finite volumes)',
        checks: '1D slab exact in 3D, extruded model ⇒ χ = 0, symmetric corners, balanced',
        boundary: 'same surface coefficients as in 2D; χ = L3D − Σ L2D·l + Σ U·A',
        missing: 'EN ISO 10211:2017 annex C (3D reference cases and tolerances): text not available',
      },
      layers: {
        name: 'Layered elements (EN ISO 6946)',
        checks: 'layer resistances, air layers (annex D), combined method and its limits',
        boundary: 'Rsi / Rse of table 7; well-ventilated layer: outer layers ignored, Rse = Rsi',
        missing: 'worked examples of the standard not available',
      },
      glaser: {
        name: 'Vapour diffusion (EN ISO 13788 § 7)',
        checks: 'condensation planes, monthly accumulation and drying on test climates',
        boundary: 'steady state per month; does not replace an EN 15026 simulation',
        missing: 'worked example of the standard not available',
      },
      iso13370: {
        name: 'Ground floors (EN ISO 13370)',
        checks: 'slab on ground, crawl space, floor over outside air',
        boundary: 'ground λ 2.0 W/mK by default (to check); formulas read from secondary sources',
        missing: 'text of EN ISO 13370 and its examples not available',
      },
    },
    sheet: 'Detailed balance',
    register: {
      title: 'Register of faces',
      intro: 'Each face of the envelope: gross area, openings, net area, what lies behind (one assignment per face), factor b, source of the geometry and state of the openings. « None (confirmed) » and « not given » are distinct: the latter remains to be qualified.',
      cols: ['Face', 'Element', 'Gross (m²)', 'Openings (m²)', 'Net (m²)', 'Behind', 'b', 'Source', 'Openings'],
      element: { wall: 'wall', roof: 'roof', floor: 'floor' },
      source: { reconnue: 'recognised (model)', saisie: 'entered', 'supposee-fermee': 'assumed closed', 'a-qualifier': 'to qualify' },
      openings: { model: 'read from the model', entered: 'entered', 'confirmed-zero': 'none (confirmed)', 'not-entered': 'not given' },
      totals: (g, o, n, r) => `Total: gross ${g} m², openings ${o} m², net ${n} m²; reference area (b > 0, party walls excluded) ${r} m².`,
      bToEnter: 'to enter',
      party: 'outside the reference',
    },
  },
  de: {
    title: 'Bilanz Term für Term',
    intro:
      'Jeder Term von H_T mit Menge, Koeffizient (Vorzeichen beibehalten), Anzahl n, Faktor b und angrenzendem Bereich, Methode und Maßbezug. Ein Term « nicht erfasst » macht die Bilanz unvollständig; « nicht anwendbar » ist mit Begründung ausgeschlossen; « berechnet null » wird gezählt.',
    cols: ['Term', 'Art', 'Menge', 'U / ψ / χ', 'n', 'b', 'Angrenzend', 'Methode', 'H (W/K)', 'Stand'],
    family: { surface: 'flächig', linear: 'linear', point: 'punktuell' },
    words: ['flächig', 'linear', 'punktuell'],
    adjacent: { exterieur: 'Außenluft', 'local-non-chauffe': 'unbeheizter Raum', 'batiment-chauffe': 'beheiztes Gebäude', sol: 'Erdreich', 'vide-sanitaire': 'Kriechkeller', inconnu: 'nicht angegeben' },
    method: {
      iso6946: 'EN ISO 6946',
      period2d: '2D-Periode (EN ISO 10211)',
      fv2d: '2D-Berechnung EN ISO 10211',
      fv3d: '3D-Berechnung EN ISO 10211',
      element3d: '3D-Berechnung mit / ohne Element',
      declared: 'deklarierter U-Wert (EN 14509)',
      entered: 'U-Wert eingegeben oder Klasse',
      assumed: 'angenommener Wert',
      iso13370: 'EN ISO 13370',
      catalogue: 'Katalog (EN ISO 14683)',
    },
    state: { computed: 'berechnet', zero: 'berechnet null', notEntered: 'nicht erfasst', notApplicable: 'nicht anwendbar' },
    status: { ok: 'geprüft', suggested: 'zu prüfen', missing: 'fehlt' },
    flags: {
      negative: 'negativer Wert beibehalten: Maßbezug prüfen (bei Außenmaßen an einer Außenecke üblich)',
      'double-count': 'bereits im deklarierten U-Wert enthalten: nicht doppelt gezählt',
      'b-unjustified': 'Faktor b ≠ 1 ohne angegebene Begründung',
    },
    faces: (n) => `${n} Fläche${n > 1 ? 'n' : ''}`,
    places: (n) => `${n} Stelle${n > 1 ? 'n' : ''}`,
    convention: { exterieure: 'Außenmaße', interieure: 'Innenmaße', 'interieure-globale': 'Gesamtinnenmaße' },
    conventionLine: (c) => `Maßbezug: ${c} (EN ISO 13789:2017) für alle Terme; die ψ-Werte sind mit demselben Maßbezug berechnet.`,
    subtotal: (f) => `Zwischensumme ${f}`,
    total: 'H_T',
    checksTitle: 'Kontrollen der Bilanz',
    noFlag: 'Kein Term markiert: kein negativer Wert, keine Doppelzählung, jedes b ≠ 1 ist begründet.',
    notEnteredLine: (n) => `${n} Term${n > 1 ? 'e' : ''} nicht erfasst: H_T ist nicht bestimmbar, solange ${n > 1 ? 'sie fehlen' : 'er fehlt'}.`,
    notApplicableLine: (l, r) => `${l}: nicht anwendbar — ${r}.`,
    qualTitle: 'Qualifizierung der numerischen Rechenkerne',
    qualIntro:
      'Kein Detail wird ohne Prüfbericht (Referenzfall, Ausgabe der Norm, Version des Rechenkerns, Toleranz der Quelle) als « an Referenz validiert » markiert. Was die Tests des Repositorys heute prüfen:',
    qualCols: ['Rechenkern', 'Stand', 'Durch Tests geprüft', 'Fehlendes Dokument'],
    qualStatus: { 'validated-reference': 'an Referenz validiert', 'not-validated': 'nicht an Referenzfällen validiert' },
    engines: {
      fv2d: {
        name: '2D-Details (Finite Volumen, EN ISO 10211)',
        checks: '1D exakt, Energiebilanz < 1e-6, doppelt so feines Netz: ψ und L2D auf 1 %, fRsi auf 0,01, invariant bei Drehung und Spiegelung',
        boundary: 'Rsi 0,13 / 0,10 / 0,17, Rse 0,04; Rsi 0,25 für fRsi; Schnittränder adiabat; Abstand der Schnittebenen nicht automatisch geprüft',
        missing: 'EN ISO 10211:2017 Anhang C (2D-Referenzfälle und Toleranzen): Text nicht verfügbar',
      },
      fv3d: {
        name: 'Punktuelle Wärmebrücken 3D (Finite Volumen)',
        checks: '1D-Platte in 3D exakt, extrudiertes Modell ⇒ χ = 0, symmetrische Ecken, Bilanz ausgeglichen',
        boundary: 'gleiche Oberflächenkoeffizienten wie in 2D; χ = L3D − Σ L2D·l + Σ U·A',
        missing: 'EN ISO 10211:2017 Anhang C (3D-Referenzfälle und Toleranzen): Text nicht verfügbar',
      },
      layers: {
        name: 'Mehrschichtige Bauteile (EN ISO 6946)',
        checks: 'Schichtwiderstände, Luftschichten (Anhang D), kombiniertes Verfahren und seine Grenzen',
        boundary: 'Rsi / Rse nach Tabelle 7; stark belüftete Schicht: äußere Schichten unberücksichtigt, Rse = Rsi',
        missing: 'Rechenbeispiele der Norm nicht verfügbar',
      },
      glaser: {
        name: 'Dampfdiffusion (EN ISO 13788 § 7)',
        checks: 'Tauwasserebenen, monatliche Anreicherung und Austrocknung mit Testklimata',
        boundary: 'stationär je Monat; ersetzt keine Simulation nach EN 15026',
        missing: 'Rechenbeispiel der Norm nicht verfügbar',
      },
      iso13370: {
        name: 'Böden gegen Erdreich (EN ISO 13370)',
        checks: 'Bodenplatte auf Erdreich, Kriechkeller, Boden über Außenluft',
        boundary: 'λ des Erdreichs 2,0 W/mK als Vorgabe (zu prüfen); Formeln aus Sekundärquellen',
        missing: 'Text der EN ISO 13370 und ihre Beispiele nicht verfügbar',
      },
    },
    sheet: 'Bilanz detailliert',
    register: {
      title: 'Flächenverzeichnis',
      intro: 'Jede Fläche der Gebäudehülle: Bruttofläche, Öffnungen, Nettofläche, angrenzender Bereich (eine Zuordnung je Fläche), Faktor b, Herkunft der Geometrie und Stand der Öffnungen. « Keine (bestätigt) » und « nicht angegeben » sind verschieden: Letzteres ist noch zu klären.',
      cols: ['Fläche', 'Bauteil', 'Brutto (m²)', 'Öffnungen (m²)', 'Netto (m²)', 'Angrenzend', 'b', 'Herkunft', 'Öffnungen'],
      element: { wall: 'Wand', roof: 'Dach', floor: 'Boden' },
      source: { reconnue: 'erkannt (Modell)', saisie: 'eingegeben', 'supposee-fermee': 'als geschlossen angenommen', 'a-qualifier': 'zu klären' },
      openings: { model: 'aus dem Modell', entered: 'eingegeben', 'confirmed-zero': 'keine (bestätigt)', 'not-entered': 'nicht angegeben' },
      totals: (g, o, n, r) => `Summe: brutto ${g} m², Öffnungen ${o} m², netto ${n} m²; Bezugsfläche (b > 0, ohne angrenzende beheizte Gebäude) ${r} m².`,
      bToEnter: 'einzugeben',
      party: 'außerhalb der Bezugsfläche',
    },
  },
};

/** État d'un terme dans la langue voulue (zéro calculé ≠ non saisi ≠ non applicable). */
export function contribState(lang: Lang, c: Contribution): string {
  const S = CONTRIB_LABELS[lang].state;
  if (c.state === 'not-applicable') return S.notApplicable;
  if (c.state === 'not-entered' || c.coef === undefined) return S.notEntered;
  return c.coef === 0 || c.qty === 0 ? S.zero : S.computed;
}

/**
 * Libellé d'un terme refait dans la langue voulue à partir de sa nature : surfacique = paroi (+ type de mur),
 * linéique = type de raccord, ponctuel = type de point × zone, élément = son nom (saisi par l'utilisateur).
 */
export function contribLabel(lang: Lang, c: Contribution, wallName: (key: string) => string = (k) => k): string {
  const L = THERMAL_LABELS[lang];
  const C = CONTRIB_LABELS[lang];
  const nb2 = (v: number) => (lang === 'en' ? String(Math.round(v * 100) / 100) : String(Math.round(v * 100) / 100).replace('.', ','));
  const bTail = c.b !== 1 ? ` — b ${nb2(c.b)}` : '';
  if (c.family === 'surface') {
    const el = L.elements[(c.kind ?? 'wall') as EnvelopeElement] ?? c.kind ?? '';
    const wall = c.kind === 'wall' && c.wall ? ` — ${wallName(c.wall)}` : '';
    return `${el}${wall}${c.count && c.count > 1 ? ` (${C.faces(c.count)})` : ''}${bTail}`;
  }
  if (c.family === 'linear') {
    const name = (L.classes as Record<string, string>)[c.kind ?? ''] ?? c.kind ?? '';
    return `${name}${c.count ? ` (${C.places(c.count)})` : ''}${bTail}`;
  }
  if (c.kind && c.kind !== 'element' && c.kind.includes('.')) {
    const [kind, zone] = c.kind.split('.') as ['corner-out', 'top'];
    return `${L.t.pointKinds[kind] ?? kind} × ${L.t.pointZones[zone] ?? zone}`;
  }
  return c.label;
}
