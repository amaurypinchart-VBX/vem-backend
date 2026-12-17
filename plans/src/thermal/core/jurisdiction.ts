// Interface avec la justification locale (lot 8, 17.12.2026). VEM prépare des données pour le bureau d'études ; il ne
// calcule pas le besoin annuel de chauffage et ne signe aucun justificatif. Règles :
// - la juridiction (pays, canton / région, commune), l'usage, la durée, la date de référence, le régime et le
//   responsable sont choisis par une personne — jamais déduits de la ville ou de l'intitulé ;
// - un U moyen ne renseigne pas seul un besoin annuel : sans valeur venue d'un justificatif externe (avec son affaire,
//   son fichier et sa page / cellule), l'écran et les rapports disent « besoin de chauffage non calculé » ;
// - une demande de dérogation ne coche jamais « accordée » : l'accord n'est compté qu'avec qui l'a accordé, la date et
//   la référence de la décision ;
// - les noms de régimes ci-dessous sont des intitulés pour choisir, pas des textes normatifs : leur champ
//   d'application, leurs exigences et leurs formulaires sont à établir par le bureau d'études (« à vérifier »).
// Pur, sans import du moteur.
import type { ProjectRef } from './audit';
import { sameProject } from './audit';

export type Country = 'CH' | 'BE' | 'FR' | 'DE' | 'other';

export interface DerogationRequest {
  at?: string;
  by?: string;
  note?: string;
}
export interface DerogationDecision {
  /** autorité ou personne qui a accordé la dérogation */
  by?: string;
  /** date de la décision (ISO) */
  at?: string;
  /** référence de la décision (numéro, courrier) */
  ref?: string;
  note?: string;
}

/** Besoin annuel repris d'un justificatif externe : toujours avec son affaire, son fichier et sa page / cellule. */
export interface AnnualDemand {
  value: number;
  unit: string;
  label: string;
  project: ProjectRef;
  file: string;
  where: string;
  at: string;
  by?: string;
}

export interface Jurisdiction {
  country?: Country;
  /** canton (CH, code « BE »), région (BE : wallonie | bruxelles | flandre), Land (DE), département (FR) */
  region?: string;
  commune?: string;
  /** usage déclaré pour la procédure (texte libre : « vestiaires provisoires ») */
  use?: string;
  /** durée d'utilisation prévue, en mois */
  durationMonths?: number;
  /** date de référence de la procédure (dépôt de la demande de permis…), ISO AAAA-MM-JJ */
  referenceDate?: string;
  /** id d'un régime de `REGIMES[country]`, ou 'other' */
  regime?: string;
  /** régime saisi à la main (regime 'other') */
  regimeText?: string;
  /** édition / version du référentiel retenue (« SIA 380/1:2016 ») — saisie, jamais supposée */
  edition?: string;
  /** bureau d'études ou personne responsable du justificatif */
  responsible?: string;
  derogation?: { requested?: DerogationRequest; granted?: DerogationDecision };
  annual?: AnnualDemand;
  /** justificatifs tiers contrôlés (résumé gardé avec l'étude) */
  external?: ExternalDossierRecord[];
}

export interface ExternalDossierRecord {
  file: string;
  at: string;
  by?: string;
  project?: ProjectRef;
  /** valeurs lues, chacune avec sa feuille / page et sa cellule */
  values: Array<{ key: string; label: string; value: string | number; unit?: string; where: string }>;
  findings: Array<{ kind: string; severity: 'error' | 'warning'; text: string; where?: string }>;
}

export interface Regime {
  id: string;
  label: string;
  /** rappel affiché : ce que le bureau d'études doit établir */
  note: string;
}

const VERIFY = 'intitulé pour choisir — champ d’application, exigences et formulaires à établir par le bureau d’études (à vérifier)';

/** Régimes proposés par pays : intitulés seulement (aucune valeur normative). */
export const REGIMES: Record<Country, Regime[]> = {
  CH: [
    { id: 'sia380-1', label: 'SIA 380/1 — besoin de chaleur pour le chauffage', note: `${VERIFY} ; l’édition est à saisir` },
    { id: 'cantonal', label: 'Procédure cantonale du canton choisi', note: `${VERIFY} ; autorité, formulaires et délais selon le canton` },
    { id: 'weighted', label: 'Énergie globale pondérée (exigence cantonale)', note: VERIFY },
    { id: 'other', label: 'Autre (à saisir)', note: VERIFY },
  ],
  BE: [
    { id: 'peb', label: 'PEB / EPB de la région choisie', note: `${VERIFY} ; procédure propre à chaque région` },
    { id: 'other', label: 'Autre (à saisir)', note: VERIFY },
  ],
  FR: [
    { id: 're2020', label: 'RE2020', note: `${VERIFY} ; le champ dépend de l’usage, de la durée et de la date de la demande` },
    { id: 'existant', label: 'Réglementation thermique de l’existant', note: VERIFY },
    { id: 'outside', label: 'Hors champ (à justifier par le bureau d’études)', note: VERIFY },
    { id: 'other', label: 'Autre (à saisir)', note: VERIFY },
  ],
  DE: [
    { id: 'geg', label: 'GEG (Gebäudeenergiegesetz)', note: VERIFY },
    { id: 'other', label: 'Autre (à saisir)', note: VERIFY },
  ],
  other: [{ id: 'other', label: 'Autre (à saisir)', note: VERIFY }],
};

export const BE_REGIONS = [
  { id: 'wallonie', label: 'Wallonie' },
  { id: 'bruxelles', label: 'Bruxelles-Capitale' },
  { id: 'flandre', label: 'Flandre' },
] as const;

/** Les 26 cantons : code et noms usuels (allemand, français, italien), pour reconnaître un canton écrit en toutes lettres. */
export const CANTONS: Array<{ code: string; names: string[] }> = [
  { code: 'AG', names: ['Aargau', 'Argovie', 'Argovia'] },
  { code: 'AI', names: ['Appenzell Innerrhoden', 'Appenzell Rhodes-Intérieures', 'Appenzello Interno'] },
  { code: 'AR', names: ['Appenzell Ausserrhoden', 'Appenzell Rhodes-Extérieures', 'Appenzello Esterno'] },
  { code: 'BE', names: ['Bern', 'Berne', 'Berna'] },
  { code: 'BL', names: ['Basel-Landschaft', 'Bâle-Campagne', 'Basilea Campagna'] },
  { code: 'BS', names: ['Basel-Stadt', 'Bâle-Ville', 'Basilea Città'] },
  { code: 'FR', names: ['Freiburg', 'Fribourg', 'Friburgo'] },
  { code: 'GE', names: ['Genf', 'Genève', 'Ginevra'] },
  { code: 'GL', names: ['Glarus', 'Glaris', 'Glarona'] },
  { code: 'GR', names: ['Graubünden', 'Grisons', 'Grigioni'] },
  { code: 'JU', names: ['Jura', 'Giura'] },
  { code: 'LU', names: ['Luzern', 'Lucerne', 'Lucerna'] },
  { code: 'NE', names: ['Neuenburg', 'Neuchâtel'] },
  { code: 'NW', names: ['Nidwalden', 'Nidwald', 'Nidvaldo'] },
  { code: 'OW', names: ['Obwalden', 'Obwald', 'Obvaldo'] },
  { code: 'SG', names: ['St. Gallen', 'Sankt Gallen', 'Saint-Gall', 'San Gallo'] },
  { code: 'SH', names: ['Schaffhausen', 'Schaffhouse', 'Sciaffusa'] },
  { code: 'SO', names: ['Solothurn', 'Soleure', 'Soletta'] },
  { code: 'SZ', names: ['Schwyz', 'Svitto'] },
  { code: 'TG', names: ['Thurgau', 'Thurgovie', 'Turgovia'] },
  { code: 'TI', names: ['Tessin', 'Ticino'] },
  { code: 'UR', names: ['Uri'] },
  { code: 'VD', names: ['Waadt', 'Vaud'] },
  { code: 'VS', names: ['Wallis', 'Valais', 'Vallese'] },
  { code: 'ZG', names: ['Zug', 'Zoug', 'Zugo'] },
  { code: 'ZH', names: ['Zürich', 'Zurich', 'Zurigo'] },
];

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/gi, ' ')
    .trim()
    .toLowerCase();

/** Code d'un canton écrit « BE », « Kanton Bern », « canton de Berne »… ; undefined si non reconnu. */
export function cantonCode(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const raw = text.trim();
  const up = raw.toUpperCase();
  if (/^[A-Z]{2}$/.test(up) && CANTONS.some((c) => c.code === up)) return up;
  const f = ` ${fold(raw).replace(/\b(kanton|canton|cantone|de|du|des|der)\b/g, ' ').replace(/\s+/g, ' ').trim()} `;
  for (const c of CANTONS) {
    for (const n of c.names) if (f.includes(` ${fold(n)} `)) return c.code;
  }
  return undefined;
}

/**
 * Données qu'un calcul annuel du besoin de chauffage demande en plus de l'enveloppe, et ce que l'étude VEM fournit.
 * Le calcul annuel est une extension distincte : ni programmé ici, ni approché par le U moyen.
 */
export const ANNUAL_INPUTS: Array<{ id: string; label: string; vem: string }> = [
  { id: 'envelope', label: 'Enveloppe : surfaces par orientation, U, ponts thermiques', vem: 'fourni (registre des faces, ponts thermiques, dossier SIA 380/1)' },
  { id: 'ventilation', label: 'Ventilation et infiltrations (débits, récupération de chaleur, étanchéité à l’air)', vem: 'à fournir' },
  { id: 'gains', label: 'Apports internes et solaires (occupation, appareils, éclairage, vitrages, ombrages)', vem: 'à fournir' },
  { id: 'inertia', label: 'Inertie thermique (capacité des parois)', vem: 'à fournir' },
  { id: 'summer', label: 'Confort d’été (protection solaire, surchauffe)', vem: 'à fournir' },
  { id: 'systems', label: 'Systèmes (production et distribution de chaleur, régulation)', vem: 'à fournir' },
  { id: 'dhw', label: 'Eau chaude sanitaire (douches, besoins journaliers)', vem: 'à fournir' },
  { id: 'schedules', label: 'Horaires d’utilisation et températures de consigne', vem: 'à fournir (les températures de l’étude VEM sont des hypothèses de dimensionnement)' },
];

export type DerogationState = 'none' | 'requested' | 'granted' | 'granted-incomplete';

export type JurisdictionField = 'country' | 'region' | 'commune' | 'use' | 'duration' | 'referenceDate' | 'regime' | 'responsible';
export type DecisionField = 'by' | 'at' | 'ref';
export interface JurisdictionInvalid {
  id: 'duration' | 'referenceDate' | 'canton' | 'region';
  value?: string;
}

export interface JurisdictionStatus {
  /** VEM ne vérifie pas la conformité réglementaire : toujours « non vérifiée » */
  level: 'not-checked';
  /** champs de juridiction encore à choisir */
  missing: JurisdictionField[];
  /** saisies incohérentes (durée, date…) */
  invalid: JurisdictionInvalid[];
  derogation: DerogationState;
  /** pièces qui manquent pour compter l'accord */
  derogationMissing: DecisionField[];
  annual: 'not-calculated' | 'external';
  /** valeur externe reprise d'une autre affaire : jamais comptée */
  annualForeign: boolean;
  regimeLabel?: string;
}

const filled = (s?: string) => !!s && !!s.trim();

/** Libellé du régime choisi (intitulé du tableau, ou texte saisi pour « Autre »). */
export function regimeLabel(j: Jurisdiction | undefined): string | undefined {
  if (!j?.regime) return undefined;
  if (j.regime === 'other') return filled(j.regimeText) ? j.regimeText!.trim() : undefined;
  return REGIMES[j.country ?? 'other']?.find((r) => r.id === j.regime)?.label;
}

/** Accord de dérogation compté seulement avec qui l'a accordé, la date et la référence de la décision. */
export function derogationState(d: Jurisdiction['derogation']): { state: DerogationState; missing: DecisionField[] } {
  if (!d || (!d.requested && !d.granted)) return { state: 'none', missing: [] };
  const g = d.granted;
  if (g) {
    const missing: DecisionField[] = [];
    if (!filled(g.by)) missing.push('by');
    if (!validDate(g.at)) missing.push('at');
    if (!filled(g.ref)) missing.push('ref');
    return missing.length ? { state: 'granted-incomplete', missing } : { state: 'granted', missing: [] };
  }
  return { state: 'requested', missing: [] };
}

export function validDate(s?: string): boolean {
  if (!s || !/^\d{4}-\d{2}-\d{2}/.test(s)) return false;
  const d = new Date(s.slice(0, 10) + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s.slice(0, 10);
}

export function jurisdictionStatus(j: Jurisdiction | undefined, project?: ProjectRef): JurisdictionStatus {
  const x = j ?? {};
  const missing: JurisdictionField[] = [];
  if (!x.country) missing.push('country');
  if ((x.country === 'CH' || x.country === 'BE') && !filled(x.region)) missing.push('region');
  if (!filled(x.commune)) missing.push('commune');
  if (!filled(x.use)) missing.push('use');
  if (x.durationMonths === undefined) missing.push('duration');
  if (!filled(x.referenceDate)) missing.push('referenceDate');
  if (!regimeLabel(x)) missing.push('regime');
  if (!filled(x.responsible)) missing.push('responsible');
  const invalid: JurisdictionInvalid[] = [];
  if (x.durationMonths !== undefined && !(Number.isFinite(x.durationMonths) && x.durationMonths > 0)) invalid.push({ id: 'duration' });
  if (filled(x.referenceDate) && !validDate(x.referenceDate)) invalid.push({ id: 'referenceDate', value: x.referenceDate });
  if (x.country === 'CH' && filled(x.region) && !cantonCode(x.region)) invalid.push({ id: 'canton', value: x.region });
  if (x.country === 'BE' && filled(x.region) && !BE_REGIONS.some((r) => r.id === x.region)) invalid.push({ id: 'region', value: x.region });
  const d = derogationState(x.derogation);
  const annualForeign = !!x.annual && !sameProject(x.annual.project, project);
  const label = regimeLabel(x);
  return {
    level: 'not-checked',
    missing,
    invalid,
    derogation: d.state,
    derogationMissing: d.missing,
    annual: x.annual && !annualForeign && Number.isFinite(x.annual.value) ? 'external' : 'not-calculated',
    annualForeign,
    ...(label ? { regimeLabel: label } : {}),
  };
}

/**
 * Reprend une valeur d'un justificatif tiers comme besoin annuel de cette étude : refusé si le justificatif est d'une
 * autre affaire (ou d'une affaire non identifiée), si la valeur n'est pas un nombre fini ou n'a pas d'emplacement.
 */
export function annualFromDossier(
  v: { label: string; value: string | number; unit?: string; where: string },
  dossier: { file: string; project?: ProjectRef },
  project: ProjectRef | undefined,
  at: string,
  by?: string,
): AnnualDemand {
  if (!dossier.project || !sameProject(dossier.project, project)) throw new Error('justificatif d’une autre affaire (ou affaire non identifiée dans le fichier) : sa valeur n’est pas reprise pour cette étude');
  const value = typeof v.value === 'number' ? v.value : parseLooseNumber(v.value);
  if (value === undefined || !Number.isFinite(value)) throw new Error(`« ${v.label} » : pas un nombre`);
  if (!v.where) throw new Error('emplacement (feuille / page, cellule) manquant');
  return { value, unit: v.unit ?? '', label: v.label, project: { ...dossier.project }, file: dossier.file, where: v.where, at, ...(by ? { by } : {}) };
}

/** Nombre écrit « 1'234.5 », « 1 234,5 », « 1.234,5 », « 12,3 » ; undefined sinon. */
export function parseLooseNumber(s: string | number | null | undefined): number | undefined {
  if (typeof s === 'number') return Number.isFinite(s) ? s : undefined;
  if (s === null || s === undefined) return undefined;
  const m = /^[^\d−-]*([−-]?[\d'’  .,]*\d)/.exec(String(s).trim());
  if (!m) return undefined;
  let t = m[1].replace(/[−]/g, '-').replace(/['’  ]/g, '');
  if (/,\d+$/.test(t) && t.includes('.')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  else t = t.replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return undefined;
  const v = Number(t);
  return Number.isFinite(v) ? v : undefined;
}

/** AE approchée (m²) : aire extérieure des boxes chauffées, niveau par niveau (même règle que le dossier SIA 380/1, à vérifier selon le régime). */
export function heatedAE(modules: Array<{ id: string; outline: Array<[number, number]> }>, zones: Record<string, { heated?: boolean } | undefined>): number {
  let a = 0;
  for (const m of modules) {
    if (zones[m.id]?.heated === false) continue;
    const o = m.outline;
    let s = 0;
    for (let i = 0; i < o.length; i++) s += o[i][0] * o[(i + 1) % o.length][1] - o[(i + 1) % o.length][0] * o[i][1];
    a += Math.abs(s) / 2;
  }
  return a / 1e6;
}
