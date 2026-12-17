// Textes de la juridiction et de la procédure réglementaire (lot 8), FR / EN / DE — écran, PDF et Excel.
// « Besoin de chauffage non calculé » est dit tant qu'aucune valeur d'un justificatif externe de cette affaire n'est
// reprise ; une demande de dérogation n'est jamais écrite « accordée ».
import type { Country, DecisionField, Jurisdiction, JurisdictionField, JurisdictionInvalid, JurisdictionStatus } from '../core/jurisdiction';
import { BE_REGIONS, REGIMES, cantonCode } from '../core/jurisdiction';
import type { Lang } from './i18n';
import type { Block } from '../../structure/report/doc';
import { ANNUAL_INPUTS } from '../core/jurisdiction';
import { projectText } from '../core/audit';

type Num = (v: number | undefined, d?: number) => string;

interface JurTexts {
  base: string;
  country: Record<Country, string>;
  field: (f: JurisdictionField, country?: Country) => string;
  decision: Record<DecisionField, string>;
  invalid: (x: JurisdictionInvalid) => string;
  toChoose: (list: string) => string;
  invalidHead: string;
  place: string;
  regime: string;
  edition: string;
  use: string;
  duration: (m: number, n: Num) => string;
  refDate: string;
  responsible: string;
  annualNone: string;
  annualExternal: (v: string, label: string, source: string) => string;
  annualForeign: string;
  derogation: { requested: (at?: string, by?: string) => string; incomplete: (missing: string) => string; granted: (by: string, at: string, ref: string) => string };
  regimes: Record<string, string>;
  annualInputsTitle: string;
  section: string;
  annualCols: [string, string];
  annualInputs: Record<string, [string, string]>;
  dossiersTitle: string;
  dossierCols: [string, string, string, string];
  findingKind: Record<string, string>;
  noProject: string;
}

const date = (s?: string) => (s ? s.slice(0, 10).split('-').reverse().join('.') : '—');

export const JUR_LABELS: Record<Lang, JurTexts> = {
  fr: {
    base: 'non vérifiée par cette étude (VEM prépare des données, ne signe aucun justificatif)',
    country: { CH: 'Suisse', BE: 'Belgique', FR: 'France', DE: 'Allemagne', other: 'autre pays' },
    field: (f, c) => ({ country: 'pays', region: c === 'BE' ? 'région' : 'canton', commune: 'commune', use: 'usage', duration: 'durée d’utilisation', referenceDate: 'date de référence', regime: 'régime / procédure', responsible: 'responsable du justificatif' })[f],
    decision: { by: 'autorité qui l’a accordée', at: 'date de la décision', ref: 'référence de la décision' },
    invalid: (x) => ({ duration: 'durée : nombre de mois positif attendu', referenceDate: `date de référence « ${x.value ?? ''} » : date AAAA-MM-JJ attendue`, canton: `canton « ${x.value ?? ''} » non reconnu`, region: `région « ${x.value ?? ''} » non reconnue` })[x.id],
    toChoose: (l) => `juridiction à compléter : ${l}`,
    invalidHead: 'à corriger',
    place: 'juridiction',
    regime: 'régime',
    edition: 'édition',
    use: 'usage',
    duration: (m, n) => `durée ${n(m, 0)} mois`,
    refDate: 'date de référence',
    responsible: 'responsable',
    annualNone: 'besoin de chauffage non calculé (un U moyen ne renseigne pas seul un besoin annuel)',
    annualExternal: (v, l, src) => `besoin de chauffage ${v} selon le justificatif externe (« ${l} », ${src}) — non vérifié par VEM`,
    annualForeign: 'la valeur de besoin de chauffage enregistrée vient d’une autre affaire : ignorée',
    derogation: {
      requested: (at, by) => `dérogation demandée${at ? ` le ${date(at)}` : ''}${by ? ` par ${by}` : ''} — pas accordée`,
      incomplete: (m) => `dérogation : accord saisi mais non prouvé (manque : ${m}) — compte comme demandée, pas accordée`,
      granted: (by, at, ref) => `dérogation accordée par ${by} le ${date(at)} (réf. ${ref})`,
    },
    regimes: {},
    annualInputsTitle: 'Données d’un calcul annuel (extension distincte, hors de cette étude)',
    section: 'Procédure réglementaire et justificatif local',
    annualCols: ['Donnée', 'Étude VEM'],
    annualInputs: {
      envelope: ['Enveloppe : surfaces par orientation, U, ponts thermiques', 'fournie (registre des faces, ponts thermiques, dossier SIA 380/1)'],
      ventilation: ['Ventilation et infiltrations (débits, récupération de chaleur, étanchéité à l’air)', 'à fournir'],
      gains: ['Apports internes et solaires (occupation, appareils, éclairage, vitrages, ombrages)', 'à fournir'],
      inertia: ['Inertie thermique (capacité des parois)', 'à fournir'],
      summer: ['Confort d’été (protection solaire, surchauffe)', 'à fournir'],
      systems: ['Systèmes (production et distribution de chaleur, régulation)', 'à fournir'],
      dhw: ['Eau chaude sanitaire (douches, besoins journaliers)', 'à fournir'],
      schedules: ['Horaires d’utilisation et températures de consigne', 'à fournir (les températures de l’étude sont des hypothèses de dimensionnement)'],
    },
    dossiersTitle: 'Justificatifs tiers contrôlés (valeurs gardées avec leur affaire et leur emplacement, jamais reprises dans le calcul)',
    dossierCols: ['Fichier', 'Affaire du fichier', 'Valeurs lues', 'Constats'],
    findingKind: { 'formula-error': 'formule en erreur', 'canton-conflict': 'canton contradictoire', 'area-incompatible': 'surfaces de référence incompatibles', 'version-diff': 'différence de versions', 'other-project': 'autre affaire', 'no-project': 'affaire non identifiée', 'no-data': 'aucune valeur repérée', file: 'fichier refusé' },
    noProject: 'non identifiée',
  },
  en: {
    base: 'not checked by this study (VEM prepares data and signs no proof)',
    country: { CH: 'Switzerland', BE: 'Belgium', FR: 'France', DE: 'Germany', other: 'other country' },
    field: (f, c) => ({ country: 'country', region: c === 'BE' ? 'region' : 'canton', commune: 'municipality', use: 'use', duration: 'period of use', referenceDate: 'reference date', regime: 'regime / procedure', responsible: 'person responsible for the proof' })[f],
    decision: { by: 'authority that granted it', at: 'date of the decision', ref: 'reference of the decision' },
    invalid: (x) => ({ duration: 'period: positive number of months expected', referenceDate: `reference date “${x.value ?? ''}”: YYYY-MM-DD expected`, canton: `canton “${x.value ?? ''}” not recognised`, region: `region “${x.value ?? ''}” not recognised` })[x.id],
    toChoose: (l) => `jurisdiction to be completed: ${l}`,
    invalidHead: 'to be corrected',
    place: 'jurisdiction',
    regime: 'regime',
    edition: 'edition',
    use: 'use',
    duration: (m, n) => `period ${n(m, 0)} months`,
    refDate: 'reference date',
    responsible: 'responsible',
    annualNone: 'heating demand not calculated (a mean U value alone does not give an annual demand)',
    annualExternal: (v, l, src) => `heating demand ${v} according to the external proof (“${l}”, ${src}) — not checked by VEM`,
    annualForeign: 'the heating demand recorded comes from another project: ignored',
    derogation: {
      requested: (at, by) => `derogation requested${at ? ` on ${date(at)}` : ''}${by ? ` by ${by}` : ''} — not granted`,
      incomplete: (m) => `derogation: approval entered but not proven (missing: ${m}) — counts as requested, not granted`,
      granted: (by, at, ref) => `derogation granted by ${by} on ${date(at)} (ref. ${ref})`,
    },
    regimes: {
      'CH:sia380-1': 'SIA 380/1 — heating demand',
      'CH:cantonal': 'Cantonal procedure of the chosen canton',
      'CH:weighted': 'Weighted overall energy (cantonal requirement)',
      'BE:peb': 'EPB of the chosen region',
      'FR:re2020': 'RE2020',
      'FR:existant': 'Thermal regulation for existing buildings',
      'FR:outside': 'Out of scope (to be justified by the engineering office)',
      'DE:geg': 'GEG (Gebäudeenergiegesetz)',
    },
    annualInputsTitle: 'Inputs of an annual calculation (separate extension, outside this study)',
    section: 'Regulatory procedure and local proof',
    annualCols: ['Input', 'VEM study'],
    annualInputs: {
      envelope: ['Envelope: areas per orientation, U values, thermal bridges', 'supplied (face register, thermal bridges, SIA 380/1 file)'],
      ventilation: ['Ventilation and infiltration (air flows, heat recovery, airtightness)', 'to be supplied'],
      gains: ['Internal and solar gains (occupancy, appliances, lighting, glazing, shading)', 'to be supplied'],
      inertia: ['Thermal inertia (heat capacity of the elements)', 'to be supplied'],
      summer: ['Summer comfort (solar protection, overheating)', 'to be supplied'],
      systems: ['Systems (heat generation and distribution, controls)', 'to be supplied'],
      dhw: ['Domestic hot water (showers, daily needs)', 'to be supplied'],
      schedules: ['Schedules of use and set-point temperatures', 'to be supplied (the study temperatures are design assumptions)'],
    },
    dossiersTitle: 'Third-party proofs checked (values kept with their project and location, never used in the calculation)',
    dossierCols: ['File', 'Project of the file', 'Values read', 'Findings'],
    findingKind: { 'formula-error': 'formula error', 'canton-conflict': 'contradictory canton', 'area-incompatible': 'incompatible reference areas', 'version-diff': 'version difference', 'other-project': 'other project', 'no-project': 'project not identified', 'no-data': 'no value found', file: 'file refused' },
    noProject: 'not identified',
  },
  de: {
    base: 'durch diese Studie nicht geprüft (VEM bereitet Daten vor und unterzeichnet keinen Nachweis)',
    country: { CH: 'Schweiz', BE: 'Belgien', FR: 'Frankreich', DE: 'Deutschland', other: 'anderes Land' },
    field: (f, c) => ({ country: 'Land', region: c === 'BE' ? 'Region' : 'Kanton', commune: 'Gemeinde', use: 'Nutzung', duration: 'Nutzungsdauer', referenceDate: 'Stichtag', regime: 'Regelwerk / Verfahren', responsible: 'Verantwortlich für den Nachweis' })[f],
    decision: { by: 'erteilende Behörde', at: 'Datum des Entscheids', ref: 'Referenz des Entscheids' },
    invalid: (x) => ({ duration: 'Dauer: positive Anzahl Monate erwartet', referenceDate: `Stichtag «${x.value ?? ''}»: JJJJ-MM-TT erwartet`, canton: `Kanton «${x.value ?? ''}» nicht erkannt`, region: `Region «${x.value ?? ''}» nicht erkannt` })[x.id],
    toChoose: (l) => `Rechtsgebiet zu ergänzen: ${l}`,
    invalidHead: 'zu korrigieren',
    place: 'Rechtsgebiet',
    regime: 'Regelwerk',
    edition: 'Ausgabe',
    use: 'Nutzung',
    duration: (m, n) => `Dauer ${n(m, 0)} Monate`,
    refDate: 'Stichtag',
    responsible: 'verantwortlich',
    annualNone: 'Heizwärmebedarf nicht berechnet (ein mittlerer U-Wert allein ergibt keinen Jahresbedarf)',
    annualExternal: (v, l, src) => `Heizwärmebedarf ${v} gemäss externem Nachweis («${l}», ${src}) — durch VEM nicht geprüft`,
    annualForeign: 'der gespeicherte Heizwärmebedarf stammt aus einem anderen Projekt: ignoriert',
    derogation: {
      requested: (at, by) => `Ausnahme beantragt${at ? ` am ${date(at)}` : ''}${by ? ` durch ${by}` : ''} — nicht erteilt`,
      incomplete: (m) => `Ausnahme: Bewilligung erfasst, aber nicht belegt (fehlt: ${m}) — gilt als beantragt, nicht erteilt`,
      granted: (by, at, ref) => `Ausnahme erteilt durch ${by} am ${date(at)} (Ref. ${ref})`,
    },
    regimes: {
      'CH:sia380-1': 'SIA 380/1 — Heizwärmebedarf',
      'CH:cantonal': 'Kantonales Verfahren des gewählten Kantons',
      'CH:weighted': 'Gewichtete Gesamtenergie (kantonale Anforderung)',
      'BE:peb': 'PEB / EPB der gewählten Region',
      'FR:re2020': 'RE2020',
      'FR:existant': 'Wärmeschutzregeln für bestehende Gebäude',
      'FR:outside': 'Ausserhalb des Geltungsbereichs (vom Fachplaner zu begründen)',
      'DE:geg': 'GEG (Gebäudeenergiegesetz)',
    },
    annualInputsTitle: 'Eingaben einer Jahresberechnung (separate Erweiterung, ausserhalb dieser Studie)',
    section: 'Behördliches Verfahren und lokaler Nachweis',
    annualCols: ['Eingabe', 'VEM-Studie'],
    annualInputs: {
      envelope: ['Gebäudehülle: Flächen je Orientierung, U-Werte, Wärmebrücken', 'geliefert (Flächenregister, Wärmebrücken, Grundlagen SIA 380/1)'],
      ventilation: ['Lüftung und Infiltration (Luftmengen, Wärmerückgewinnung, Luftdichtheit)', 'zu liefern'],
      gains: ['Interne und solare Gewinne (Belegung, Geräte, Beleuchtung, Verglasung, Verschattung)', 'zu liefern'],
      inertia: ['Wärmespeicherfähigkeit (Bauteile)', 'zu liefern'],
      summer: ['Sommerlicher Wärmeschutz (Sonnenschutz, Überhitzung)', 'zu liefern'],
      systems: ['Anlagen (Wärmeerzeugung und -verteilung, Regelung)', 'zu liefern'],
      dhw: ['Warmwasser (Duschen, Tagesbedarf)', 'zu liefern'],
      schedules: ['Nutzungszeiten und Solltemperaturen', 'zu liefern (die Temperaturen der Studie sind Auslegungsannahmen)'],
    },
    dossiersTitle: 'Geprüfte Fremdnachweise (Werte mit Projekt und Fundstelle gespeichert, nie in die Berechnung übernommen)',
    dossierCols: ['Datei', 'Projekt der Datei', 'Gelesene Werte', 'Befunde'],
    findingKind: { 'formula-error': 'Formelfehler', 'canton-conflict': 'widersprüchlicher Kanton', 'area-incompatible': 'unvereinbare Bezugsflächen', 'version-diff': 'Versionsunterschied', 'other-project': 'anderes Projekt', 'no-project': 'Projekt nicht erkannt', 'no-data': 'kein Wert gefunden', file: 'Datei abgelehnt' },
    noProject: 'nicht erkannt',
  },
};

/** Libellé du régime dans la langue (intitulé saisi gardé tel quel). */
export function regimeTextIn(lang: Lang, j: Jurisdiction | undefined): string | undefined {
  if (!j?.regime) return undefined;
  if (j.regime === 'other') return j.regimeText?.trim() || undefined;
  const c = j.country ?? 'other';
  if (lang !== 'fr') {
    const t = JUR_LABELS[lang].regimes[`${c}:${j.regime}`];
    if (t) return t;
  }
  return REGIMES[c]?.find((r) => r.id === j.regime)?.label;
}

/** Lieu : « Suisse — canton BE — Bern ». */
export function placeTextIn(lang: Lang, j: Jurisdiction | undefined): string {
  if (!j?.country) return '';
  const T = JUR_LABELS[lang];
  const region = j.region?.trim()
    ? j.country === 'CH'
      ? `${T.field('region', 'CH')} ${cantonCode(j.region) ?? j.region}`
      : j.country === 'BE'
        ? (BE_REGIONS.find((r) => r.id === j.region)?.label ?? j.region)
        : j.region
    : '';
  return [T.country[j.country], region, j.commune?.trim()].filter(Boolean).join(' — ');
}

export type RegulatoryItemKind = 'place' | 'missing' | 'invalid' | 'annual' | 'annual-foreign' | 'derogation';
export type RegulatoryInput = { jurisdiction: JurisdictionStatus; annualValue?: { value: number; unit: string; label: string; source: string } };

/**
 * Lignes de la procédure réglementaire (statut toujours « non vérifiée ») : juridiction choisie ou à compléter,
 * besoin de chauffage non calculé / externe, dérogation. Chaque ligne a sa nature (repères de l'écran).
 */
export function regulatoryItems(lang: Lang, reg: RegulatoryInput, j: Jurisdiction | undefined, n: Num): Array<{ kind: RegulatoryItemKind; text: string }> {
  const T = JUR_LABELS[lang];
  const js = reg.jurisdiction;
  const colon = lang === 'fr' ? ' : ' : ': ';
  const out: Array<{ kind: RegulatoryItemKind; text: string }> = [];
  const parts: string[] = [];
  const place = placeTextIn(lang, j);
  if (place) parts.push(`${T.place}${colon}${place}`);
  const rl = regimeTextIn(lang, j);
  if (rl) parts.push(`${T.regime} ${rl}${j?.edition?.trim() ? ` (${T.edition} ${j.edition.trim()})` : ''}`);
  if (j?.use?.trim()) parts.push(`${T.use} ${j.use.trim()}`);
  if (j?.durationMonths !== undefined && Number.isFinite(j.durationMonths) && j.durationMonths > 0) parts.push(T.duration(j.durationMonths, n));
  if (j?.referenceDate?.trim() && !js.invalid.some((x) => x.id === 'referenceDate')) parts.push(`${T.refDate} ${date(j.referenceDate)}`);
  if (j?.responsible?.trim()) parts.push(`${T.responsible} ${j.responsible.trim()}`);
  if (parts.length) out.push({ kind: 'place', text: parts.join(lang === 'fr' ? ' ; ' : '; ') });
  if (js.missing.length) out.push({ kind: 'missing', text: T.toChoose(js.missing.map((f) => T.field(f, j?.country)).join(', ')) });
  if (js.invalid.length) out.push({ kind: 'invalid', text: `${T.invalidHead}${colon}${js.invalid.map(T.invalid).join(lang === 'fr' ? ' ; ' : '; ')}` });
  out.push({ kind: 'annual', text: reg.annualValue ? T.annualExternal(`${n(reg.annualValue.value, 1)} ${reg.annualValue.unit}`.trim(), reg.annualValue.label, reg.annualValue.source) : T.annualNone });
  if (js.annualForeign) out.push({ kind: 'annual-foreign', text: T.annualForeign });
  const d = j?.derogation;
  if (js.derogation === 'requested') out.push({ kind: 'derogation', text: T.derogation.requested(d?.requested?.at, d?.requested?.by) });
  else if (js.derogation === 'granted-incomplete') out.push({ kind: 'derogation', text: T.derogation.incomplete(js.derogationMissing.map((x) => T.decision[x]).join(', ')) });
  else if (js.derogation === 'granted' && d?.granted) out.push({ kind: 'derogation', text: T.derogation.granted(d.granted.by ?? '', d.granted.at ?? '', d.granted.ref ?? '') });
  return out;
}

export function regulatoryLines(lang: Lang, reg: RegulatoryInput, j: Jurisdiction | undefined, n: Num): string[] {
  return regulatoryItems(lang, reg, j, n).map((x) => x.text);
}

/** Texte d'une ligne (statut réglementaire dans les tableaux) : base + lignes. */
export function regulatoryTextIn(lang: Lang, reg: Parameters<typeof regulatoryLines>[1], j: Jurisdiction | undefined, n: Num): string {
  return [JUR_LABELS[lang].base, ...regulatoryLines(lang, reg, j, n)].join(lang === 'fr' ? ' ; ' : '; ');
}

/** Blocs du rapport : lignes de la procédure, données d'un calcul annuel, justificatifs tiers contrôlés. */
export function jurisdictionBlocks(lang: Lang, reg: Parameters<typeof regulatoryLines>[1], j: Jurisdiction | undefined, n: Num, size?: number): Block[] {
  const T = JUR_LABELS[lang];
  const blocks: Block[] = [{ t: 'bullets', items: [T.base, ...regulatoryLines(lang, reg, j, n)], ...(size ? { size } : {}) }];
  blocks.push({ t: 'para', text: T.annualInputsTitle, bold: true, ...(size ? { size } : {}) });
  blocks.push({ t: 'table', cols: [{ title: T.annualCols[0], w: 3 }, { title: T.annualCols[1], w: 2 }], rows: ANNUAL_INPUTS.map((a) => [T.annualInputs[a.id][0], T.annualInputs[a.id][1]]) });
  const ext = j?.external ?? [];
  if (ext.length) {
    blocks.push({ t: 'para', text: T.dossiersTitle, bold: true, ...(size ? { size } : {}) });
    blocks.push({
      t: 'table',
      cols: T.dossierCols.map((t, k) => ({ title: t, w: [2, 1.6, 2.6, 2.6][k] })),
      rows: ext.map((d) => [
        d.file,
        d.project ? projectText(d.project) : T.noProject,
        d.values.map((v) => `${v.key} = ${typeof v.value === 'number' ? n(v.value, 1) : v.value}${v.unit ? ` ${v.unit}` : ''} (${v.where})`).join(' ; ') || '—',
        d.findings.map((f) => `${T.findingKind[f.kind] ?? f.kind}${f.where ? ` (${f.where})` : ''}`).join(' ; ') || '—',
      ]),
    });
  }
  return blocks;
}
