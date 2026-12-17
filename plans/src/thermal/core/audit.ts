// Traçabilité d'une étude thermique (lot 1, 16.12.2026) : de quelle affaire, de quelle variante, de quelle révision
// du modèle ou du plan, avec quelle version du moteur une grandeur affichée a été calculée — et rien d'une autre
// affaire qui s'y glisse. Règles :
// - deux affaires ne se rapprochent JAMAIS par la ville, l'intitulé ou l'usage : seulement par l'identifiant VEM ou le
//   numéro d'affaire exact (`sameProject`) ;
// - une valeur reprise du document d'une autre affaire (exigence, climat, U de porte…) reste marquée comme telle
//   (`ForeignValue`) : elle n'est ni une limite, ni un climat validé, ni une cible de cette étude tant qu'une personne
//   ne l'a pas remplacée par une source du projet ;
// - une migration ne change aucune valeur en silence et ne met jamais une inconnue à zéro : elle garde l'état d'origine
//   et sa trace (`MigrationTrace`).
// Pur, sans import du moteur (réutilisé par l'étude Viewbox et le bâtiment saisi).
import { checkStudyShape, scanJson } from './fileChecks';

/**
 * Version du moteur de l'étude thermique, imprimée avec chaque résultat (écran, PDF, Excel). À changer quand un
 * résultat calculé change pour une même entrée (format AAAA.MM.JJ-n).
 */
export const THERMAL_ENGINE_VERSION = '2026.12.16-1';

/** Une affaire : identifiant VEM (projects.id) et / ou numéro d'affaire (« 6083RBERNSGE »), nom pour l'affichage. */
export interface ProjectRef {
  id?: string;
  number?: string;
  name?: string;
  /** organisme ou auteur du document (bureau d'études d'une autre affaire…) */
  by?: string;
}

/** Révision du modèle (export SketchUp = version de modèle VEM) ou du plan sur laquelle l'étude est calculée. */
export interface RevisionRef {
  id: string;
  label?: string;
  /** date de la révision (ISO) */
  at?: string;
}

export interface StudyIdentity {
  project: ProjectRef;
  studyId?: string;
  /** nom de l'étude / de la variante (« Étude thermique », « Variante B — PIR 140 ») */
  variant?: string;
  revision?: RevisionRef;
  engine: string;
  /** date du calcul affiché (ISO) */
  date?: string;
  /** étude importée d'une autre affaire : affaire d'origine */
  origin?: ProjectRef;
}

/** Valeur de l'étude reprise d'un document d'une autre affaire : à remplacer, jamais une donnée validée. */
export interface ForeignValue {
  /** chemin dans les réglages (« climate.thetaE », « door », « zones.VBX-01.theta », « requirement ») */
  path: string;
  project: ProjectRef;
  note: string;
}

/** Trace d'une migration des réglages enregistrés : ce qui a changé, quand, et l'état d'origine gardé tel quel. */
export interface MigrationTrace {
  id: string;
  at: string;
  text: string;
  /** fragment d'origine (JSON), pour revenir en arrière ou auditer */
  before?: unknown;
}

const norm = (s?: string) => (s ?? '').trim().toUpperCase();

/**
 * Même affaire : même identifiant VEM, sinon même numéro d'affaire exact. Ni la ville, ni le nom, ni l'usage ne
 * suffisent (« Bern Sports hall » et « Gymnasium Neufeld, Bern — Turnhalle » sont deux affaires).
 */
export function sameProject(a?: ProjectRef, b?: ProjectRef): boolean {
  if (!a || !b) return false;
  if (a.id && b.id) return a.id === b.id;
  if (norm(a.number) && norm(b.number)) return norm(a.number) === norm(b.number);
  return false;
}

/** Texte court d'une affaire : « 6083RBERNSGE — Bern Sports hall » ou « Gymnasium Neufeld (Grolimund + Partner) ». */
export function projectText(p?: ProjectRef): string {
  if (!p) return '—';
  const head = [p.number, p.name].filter((x) => x && x.trim()).join(' — ');
  return `${head || p.id || '—'}${p.by ? ` (${p.by})` : ''}`;
}

/**
 * Affaire documentée dans l'analyse du 16.12.2026 : l'Energienachweis Grolimund + Partner B8592 (Gymnasium Neufeld,
 * Berne) et son cahier des charges LV K02001. Méthode documentaire seulement — aucune de ses valeurs n'est une
 * donnée d'une étude Viewbox.
 */
export const GP_NEUFELD: ProjectRef = { number: 'B8592', name: 'Gymnasium Neufeld, Berne — Provisorium Turnhalle / Garderobe', by: 'Grolimund + Partner AG / AGG' };

/** Ids des jeux d'exigences et préréglages venus de ce dossier (retirés le 16.12.2026, reconnus pour la migration). */
export const GP_NEUFELD_IDS = { requirement: 'REQ-BERNE-LV-K02001', preset: 'berne-lv-k02001' } as const;

/** Une exigence s'applique à l'étude : sans affaire = saisie pour cette étude ; sinon la même affaire exactement. */
export function requirementApplies(req: { project?: ProjectRef } | undefined, project: ProjectRef | undefined): boolean {
  if (!req) return false;
  if (!req.project) return true;
  return sameProject(req.project, project);
}

/** Confirmation à revoir : faite sur une autre révision du modèle / du plan pour une hypothèse qui dépend de la géométrie. */
export function confirmationNeedsReview(c: { revision?: string } | undefined, current: RevisionRef | undefined, geometric: boolean): boolean {
  if (!c || !geometric) return false;
  if (!c.revision || !current) return false;
  return c.revision !== current.id;
}

// ─── fichier d'étude (export / import entre affaires) ───

export interface StudyFile<S> {
  format: 'vem-etude-thermique';
  version: 1;
  identity: StudyIdentity;
  settings: S;
}

export function studyFile<S>(settings: S, identity: StudyIdentity): StudyFile<S> {
  return { format: 'vem-etude-thermique', version: 1, identity, settings: JSON.parse(JSON.stringify(settings)) as S };
}

/** Réglages communs aux études Viewbox et « bâtiment saisi » que l'import doit traiter. */
interface ImportableSettings {
  project?: ProjectRef;
  requirement?: { project?: ProjectRef; name?: string };
  confirmed?: Record<string, unknown>;
  migrations?: MigrationTrace[];
  origin?: ProjectRef;
  foreign?: ForeignValue[];
  jurisdiction?: { derogation?: unknown; annual?: unknown; external?: unknown[] };
}

/**
 * Lit un fichier d'étude pour une affaire. Même affaire : réglages repris tels quels. Autre affaire : nouvelle étude
 * qui garde l'affaire d'origine ; l'exigence de l'origine reste rattachée à l'origine (non appliquée ici), les
 * confirmations (faites pour l'autre affaire) sont retirées et tracées. Jamais de fusion avec une étude existante.
 */
export function importStudyFile<S extends ImportableSettings>(file: unknown, target: ProjectRef, at = new Date().toISOString()): { settings: S; sameProject: boolean; warnings: string[] } {
  // lot 8 : structure saine (nombres finis, pas de clé dangereuse, profondeur) et forme attendue avant toute lecture
  scanJson(file);
  checkStudyShape(file);
  const f = file as StudyFile<S>;
  const s = JSON.parse(JSON.stringify(f.settings)) as S;
  const from = f.identity.project;
  if (sameProject(from, target)) return { settings: { ...s, project: { ...target } }, sameProject: true, warnings: [] };
  const warnings: string[] = [`étude importée de l’affaire ${projectText(from)} : rien n’est fusionné avec les études de cette affaire`];
  const trace: MigrationTrace[] = [...(s.migrations ?? [])];
  if (s.requirement) {
    if (!s.requirement.project) s.requirement = { ...s.requirement, project: { ...from } };
    if (!sameProject(s.requirement.project, target)) warnings.push(`exigence « ${s.requirement.name ?? ''} » de l’affaire ${projectText(s.requirement.project)} : gardée pour mémoire, non appliquée`);
  }
  if (s.confirmed && Object.keys(s.confirmed).length) {
    trace.push({ id: `import-confirmations-${at}`, at, text: `confirmations faites pour l’affaire ${projectText(from)} retirées à l’import`, before: s.confirmed });
    warnings.push('confirmations de l’autre affaire retirées : à refaire pour celle-ci');
    delete s.confirmed;
  }
  // lot 8 : dérogation, besoin annuel et justificatifs tiers appartiennent à l'autre affaire — jamais repris
  const j = s.jurisdiction;
  if (j && (j.derogation || j.annual || (j.external && j.external.length))) {
    trace.push({ id: `import-jurisdiction-${at}`, at, text: `dérogation, besoin annuel et justificatifs de l’affaire ${projectText(from)} retirés à l’import`, before: { derogation: j.derogation, annual: j.annual, external: j.external } });
    warnings.push('dérogation, besoin de chauffage externe et justificatifs tiers de l’autre affaire retirés');
    const { derogation: _d, annual: _a, external: _e, ...rest } = j;
    void _d;
    void _a;
    void _e;
    s.jurisdiction = rest;
  }
  trace.push({ id: `import-${at}`, at, text: `importée de l’affaire ${projectText(from)} dans ${projectText(target)}` });
  return { settings: { ...s, project: { ...target }, origin: { ...from }, migrations: trace }, sameProject: false, warnings };
}
