// Textes FR / EN / DE du verdict sur l'exigence et du bilan en trois parties (lot A, 16.12.2026) — rapport PDF et
// Excel. Les jeux d'exigences de départ (`SEED_REQUIREMENTS`) ont leur nom, leur référence et leur lecture traduits ;
// un jeu saisi garde son texte. Pur.
import type { Verdict } from '../core/records';
import type { RequirementSet } from '../core/requirements';
import { SEED_REQUIREMENTS } from '../core/requirements';
import type { BilanPart } from '../core/bilanParts';
import type { Lang } from './i18n';

export interface BilanLabels {
  verdictSentence: Record<Verdict, string>;
  basisReq: (name: string) => string;
  basisTarget: string;
  statusRequirement: (name: string, st: Verdict) => string;
  reasonRow: (label: string, value: string, st: Verdict) => string;
  reasonTarget: (u: string, t: string, st: Verdict) => string;
  kvRequirement: string;
  kvTarget: string;
  coverReq: (u: string, t: string) => string;
  title: string;
  intro: string;
  cols: [string, string, string, string, string, string];
  parts: Record<BilanPart['key'], string>;
  noReq: Record<BilanPart['key'], string>;
  info: string;
  party: string;
  partyWhat: (a: string) => string;
  envelope: string;
  envelopeWhat: (u: string, a: string, t: string, st: string) => string;
  internal: string;
  studyTarget: string;
  worstPsi: (v: string) => string;
  dU: (v: string, a: string) => string;
  elements: Record<'wall' | 'roof' | 'floor' | 'door' | 'glazing', string>;
  verdict: Record<Verdict, string>;
  quote: (q: string) => string;
  readingLine: (n: string) => string;
  byPoste: string;
  verifyRequirement: (n: string) => string;
}

export const BILAN_LABELS: Record<Lang, BilanLabels> = {
  fr: {
    verdictSentence: { ok: 'Exigence respectée', limit: 'Exigence tout juste respectée ou à confirmer', fail: 'Exigence non respectée', incomplete: 'Étude incomplète' },
    basisReq: (n) => `Verdict sur l’exigence « ${n} » ; le U moyen de l’enveloppe reste l’objectif interne (indicateur).`,
    basisTarget: 'Verdict sur l’objectif interne du U moyen : aucune exigence n’est réglée dans l’étude.',
    statusRequirement: (n, st) =>
      `Exigence « ${n} » : ${{ ok: 'respectée avec les hypothèses de ce rapport', limit: 'respectée sous réserve des hypothèses à vérifier (§ 10)', fail: 'non respectée', incomplete: 'non déterminable tant que les données manquantes ne sont pas fournies' }[st]}.`,
    reasonRow: (l, v, st) => `${l} : ${v} — ${{ ok: 'respectée', limit: 'limite', fail: 'non respectée', incomplete: 'pas calculée' }[st]}.`,
    reasonTarget: (u, t, st) => `Objectif interne (indicateur) : U moyen ${u} W/m²K ${st === 'fail' ? '>' : '≤'} ${t} W/m²K.`,
    kvRequirement: 'Exigence réglée',
    kvTarget: 'Objectif interne (indicateur)',
    coverReq: (u, t) => `U moyen ${u} (objectif interne ${t})`,
    title: 'Bilan en trois parties',
    intro: 'Parois opaques, ponts thermiques, portes et vitrages : chacune avec sa part de H_T et les lignes de l’exigence qui la concernent. Une exigence par paroi ne se compare pas à un U moyen ponts compris ; un bon U de paroi ne dit rien des ponts.',
    cols: ['Partie', 'Valeurs', 'H (W/K)', 'Part', 'Exigence', 'État'],
    parts: { opaque: 'Parois opaques (murs, toiture, plancher)', bridges: 'Ponts thermiques', openings: 'Portes et vitrages' },
    noReq: { opaque: 'pas d’exigence par paroi réglée', bridges: 'pas d’exigence sur les ponts dans le texte réglé', openings: 'hors de l’exigence réglée' },
    info: 'information',
    party: 'Contre le bâtiment voisin (mitoyen)',
    partyWhat: (a) => `${a} m² hors de la surface de référence ; perte comptée dans H_T`,
    envelope: 'Ensemble de l’enveloppe',
    envelopeWhat: (u, a, t, st) => `U moyen ${u} W/m²K (H_T / ${a} m²) ; objectif interne ≤ ${t} : ${st}`,
    internal: 'objectif interne (indicateur, hors exigence)',
    studyTarget: 'objectif de l’étude',
    worstPsi: (v) => `ψ le plus fort ${v} W/mK`,
    dU: (v, a) => `ΔU ponts = ${v} W/m²K sur ${a} m²`,
    elements: { wall: 'Murs', roof: 'Toiture', floor: 'Plancher', door: 'Portes', glazing: 'Vitrages' },
    verdict: { ok: 'respectée', limit: 'limite', fail: 'non respectée', incomplete: 'incomplet' },
    quote: (q) => `Texte de l’exigence : « ${q} »`,
    readingLine: (n) => `Lecture retenue : ${n}`,
    byPoste: 'Bilan poste par poste',
    verifyRequirement: (nm) => `Exigence « ${nm} » : lecture du texte à confirmer par celui qui l’a posée.`,
  },
  en: {
    verdictSentence: { ok: 'Requirement met', limit: 'Requirement just met or to be confirmed', fail: 'Requirement not met', incomplete: 'Study incomplete' },
    basisReq: (n) => `Verdict on the requirement “${n}”; the mean U of the envelope remains the internal target (indicator).`,
    basisTarget: 'Verdict on the internal mean-U target: no requirement is set in the study.',
    statusRequirement: (n, st) =>
      `Requirement “${n}”: ${{ ok: 'met under the assumptions of this report', limit: 'met subject to the assumptions to be verified (§ 10)', fail: 'not met', incomplete: 'not determinable until the missing data are supplied' }[st]}.`,
    reasonRow: (l, v, st) => `${l}: ${v} — ${{ ok: 'met', limit: 'limit', fail: 'not met', incomplete: 'not calculated' }[st]}.`,
    reasonTarget: (u, t, st) => `Internal target (indicator): mean U ${u} W/m²K ${st === 'fail' ? '>' : '≤'} ${t} W/m²K.`,
    kvRequirement: 'Requirement set',
    kvTarget: 'Internal target (indicator)',
    coverReq: (u, t) => `mean U ${u} (internal target ${t})`,
    title: 'Balance in three parts',
    intro: 'Opaque elements, thermal bridges, doors and glazing: each with its share of H_T and the lines of the requirement that concern it. A requirement per element is not compared with a mean U including bridges; a good element U says nothing about the bridges.',
    cols: ['Part', 'Values', 'H (W/K)', 'Share', 'Requirement', 'Status'],
    parts: { opaque: 'Opaque elements (walls, roof, floor)', bridges: 'Thermal bridges', openings: 'Doors and glazing' },
    noReq: { opaque: 'no requirement per element set', bridges: 'no requirement on bridges in the text set', openings: 'outside the requirement set' },
    info: 'information',
    party: 'Against the neighbouring building (party wall)',
    partyWhat: (a) => `${a} m² outside the reference area; loss counted in H_T`,
    envelope: 'Whole envelope',
    envelopeWhat: (u, a, t, st) => `mean U ${u} W/m²K (H_T / ${a} m²); internal target ≤ ${t}: ${st}`,
    internal: 'internal target (indicator, not a requirement)',
    studyTarget: 'study target',
    worstPsi: (v) => `highest ψ ${v} W/mK`,
    dU: (v, a) => `ΔU bridges = ${v} W/m²K over ${a} m²`,
    elements: { wall: 'Walls', roof: 'Roof', floor: 'Floor', door: 'Doors', glazing: 'Glazing' },
    verdict: { ok: 'met', limit: 'limit', fail: 'not met', incomplete: 'incomplete' },
    quote: (q) => `Text of the requirement: “${q}”`,
    readingLine: (n) => `Reading adopted: ${n}`,
    byPoste: 'Balance item by item',
    verifyRequirement: (nm) => `Requirement “${nm}”: reading of the text to be confirmed by whoever set it.`,
  },
  de: {
    verdictSentence: { ok: 'Anforderung erfüllt', limit: 'Anforderung knapp erfüllt oder zu bestätigen', fail: 'Anforderung nicht erfüllt', incomplete: 'Studie unvollständig' },
    basisReq: (n) => `Beurteilung nach der Anforderung „${n}“; der mittlere U-Wert der Hülle bleibt das interne Ziel (Kennwert).`,
    basisTarget: 'Beurteilung nach dem internen Ziel für den mittleren U-Wert: in der Studie ist keine Anforderung eingestellt.',
    statusRequirement: (n, st) =>
      `Anforderung „${n}“: ${{ ok: 'erfüllt unter den Annahmen dieses Berichts', limit: 'erfüllt vorbehaltlich der zu prüfenden Annahmen (§ 10)', fail: 'nicht erfüllt', incomplete: 'nicht bestimmbar, solange die fehlenden Daten nicht vorliegen' }[st]}.`,
    reasonRow: (l, v, st) => `${l}: ${v} — ${{ ok: 'erfüllt', limit: 'knapp', fail: 'nicht erfüllt', incomplete: 'nicht berechnet' }[st]}.`,
    reasonTarget: (u, t, st) => `Internes Ziel (Kennwert): mittlerer U-Wert ${u} W/m²K ${st === 'fail' ? '>' : '≤'} ${t} W/m²K.`,
    kvRequirement: 'Eingestellte Anforderung',
    kvTarget: 'Internes Ziel (Kennwert)',
    coverReq: (u, t) => `mittlerer U-Wert ${u} (internes Ziel ${t})`,
    title: 'Bilanz in drei Teilen',
    intro: 'Opake Bauteile, Wärmebrücken, Türen und Verglasungen: jeweils mit ihrem Anteil an H_T und den Zeilen der Anforderung, die sie betreffen. Eine Anforderung je Bauteil wird nicht mit einem mittleren U-Wert inklusive Wärmebrücken verglichen; ein guter Bauteil-U-Wert sagt nichts über die Wärmebrücken.',
    cols: ['Teil', 'Werte', 'H (W/K)', 'Anteil', 'Anforderung', 'Zustand'],
    parts: { opaque: 'Opake Bauteile (Wände, Dach, Boden)', bridges: 'Wärmebrücken', openings: 'Türen und Verglasungen' },
    noReq: { opaque: 'keine Anforderung je Bauteil eingestellt', bridges: 'keine Anforderung an Wärmebrücken im eingestellten Text', openings: 'ausserhalb der eingestellten Anforderung' },
    info: 'Information',
    party: 'Gegen das Nachbargebäude (Trennwand)',
    partyWhat: (a) => `${a} m² ausserhalb der Bezugsfläche; Verlust in H_T gezählt`,
    envelope: 'Gesamte Hülle',
    envelopeWhat: (u, a, t, st) => `mittlerer U-Wert ${u} W/m²K (H_T / ${a} m²); internes Ziel ≤ ${t}: ${st}`,
    internal: 'internes Ziel (Kennwert, keine Anforderung)',
    studyTarget: 'Ziel der Studie',
    worstPsi: (v) => `grösster ψ ${v} W/mK`,
    dU: (v, a) => `ΔU Wärmebrücken = ${v} W/m²K auf ${a} m²`,
    elements: { wall: 'Wände', roof: 'Dach', floor: 'Boden', door: 'Türen', glazing: 'Verglasungen' },
    verdict: { ok: 'erfüllt', limit: 'knapp', fail: 'nicht erfüllt', incomplete: 'unvollständig' },
    quote: (q) => `Text der Anforderung: „${q}“`,
    readingLine: (n) => `Gewählte Auslegung: ${n}`,
    byPoste: 'Bilanz nach Posten',
    verifyRequirement: (nm) => `Anforderung „${nm}“: Auslegung des Textes vom Auftraggeber zu bestätigen.`,
  },
};

/** Nom, référence et lecture des jeux de départ dans la langue du rapport (un jeu saisi garde son texte). */
const SEED_TEXT: Record<string, Partial<Record<Lang, { name: string; ref: string; note?: string }>>> = {
  'REQ-BERNE-LV-K02001': {
    en: {
      name: 'Bern (Gymnasium Neufeld) — contract LV K02001: U ≤ 0.20 W/m²K walls, roof, floor',
      ref: 'LV K02001 (specification of the AGG, appendix to the contract), p. 5',
      note: 'Reading adopted, to be confirmed by the AGG (Q1): maximum U of each opaque element, repetitive framing included (2D period U), thermal bridges counted separately; doors and windows outside this requirement (the permit file takes them at U 1.0 and Uw 1.48–2.15).',
    },
    de: {
      name: 'Bern (Gymnasium Neufeld) — Vertrag LV K02001: U ≤ 0,20 W/m²K Wände, Dach, Boden',
      ref: 'LV K02001 (Leistungsverzeichnis des AGG, Vertragsbeilage), S. 5',
      note: 'Gewählte Auslegung, vom AGG zu bestätigen (Q1): maximaler U-Wert jedes opaken Bauteils, regelmässige Unterkonstruktion eingeschlossen (U der 2D-Periode), Wärmebrücken separat; Türen und Fenster nicht Teil dieser Anforderung (das Baugesuchsdossier rechnet sie mit U 1,0 und Uw 1,48–2,15).',
    },
  },
  'REQ-OBJECTIF-ENVELOPPE': {
    en: { name: 'Project target (Bern): mean U of the envelope ≤ 0.20 W/m²K', ref: 'A. Pinchart 30.11.2026' },
    de: { name: 'Projektziel (Bern): mittlerer U-Wert der Hülle ≤ 0,20 W/m²K', ref: 'A. Pinchart 30.11.2026' },
  },
};

export function requirementTextIn(lang: Lang, req: RequirementSet): { name: string; ref: string; note?: string } {
  // traduit seulement tant que le nom est celui du jeu de départ (un jeu modifié garde le texte saisi)
  const seed = SEED_REQUIREMENTS.find((x) => x.id === req.id);
  const t = lang === 'fr' || !seed || seed.name !== req.name ? undefined : SEED_TEXT[req.id]?.[lang];
  return t ?? { name: req.name, ref: req.source.ref, ...(req.note ? { note: req.note } : {}) };
}

/** Ligne d'exigence dans la langue voulue (« Murs : U ≤ 0,20 W/m²K »), `lim` déjà formaté. */
export function requirementRowIn(lang: Lang, key: string, lim: string): string {
  const el: Record<Lang, Record<string, string>> = {
    fr: { wall: 'Murs', roof: 'Toiture', floor: 'Plancher', window: 'Fenêtres', door: 'Portes' },
    en: { wall: 'Walls', roof: 'Roof', floor: 'Floor', window: 'Windows', door: 'Doors' },
    de: { wall: 'Wände', roof: 'Dach', floor: 'Boden', window: 'Fenster', door: 'Türen' },
  };
  const sep = lang === 'fr' ? ' : ' : ': ';
  if (key.startsWith('umax.')) return `${el[lang][key.slice(5)] ?? key}${sep}U ≤ ${lim} W/m²K`;
  if (key === 'umean') return `${{ fr: 'U moyen', en: 'Mean U', de: 'Mittlerer U-Wert' }[lang]} ≤ ${lim} W/m²K`;
  if (key === 'psiMax') return `ψ ≤ ${lim} W/mK`;
  return `fRsi ≥ ${lim}`;
}
