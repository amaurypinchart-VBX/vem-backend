// Textes des quatre statuts et de la conclusion globale (lot 1), FR / EN / DE — écran, PDF et Excel.
import type { StatusLevel, StudyStatuses } from '../core/statuses';
import type { Lang } from './i18n';

type Num = (v: number | undefined, d?: number) => string;

export interface StatusTexts {
  title: string;
  head: { target: string; inputs: string; moisture: string; regulatory: string; global: string };
  target: (s: StudyStatuses['target'], n: Num) => string;
  inputs: (s: StudyStatuses['inputs']) => string;
  moisture: (s: StudyStatuses['moisture']) => string;
  regulatory: string;
  global: (s: StudyStatuses['global']) => string;
  level: Record<StatusLevel, string>;
  identity: { title: string; project: string; study: string; variant: string; revision: string; engine: string; date: string; origin: string; migrations: string };
  confirmedBy: (who: string, date: string, revision: string, what: string) => string;
}

const pl = (n: number, s: string, p = `${s}s`) => `${n} ${n > 1 ? p : s}`;

export const STATUS_LABELS: Record<Lang, StatusTexts> = {
  fr: {
    title: 'Statuts de l’étude',
    head: { target: 'Cible', inputs: 'Qualité des entrées', moisture: 'Humidité', regulatory: 'Procédure réglementaire', global: 'Conclusion globale' },
    target: (s, n) => {
      const eta = s.eta !== undefined ? ` (η = ${n(s.eta, 3)})` : '';
      if (s.basis === 'requirement') return { favourable: `exigence du contrat de cette affaire atteinte${eta}`, reserved: `exigence du contrat : limite ou à confirmer${eta}`, unfavourable: `exigence du contrat pas atteinte${eta}`, undetermined: 'exigence du contrat : non déterminable (données manquantes)', 'not-checked': '' }[s.level];
      return { favourable: `objectif interne atteint${eta}`, reserved: `objectif interne : limite (marge < 5 % ou données à vérifier)${eta}`, unfavourable: `objectif interne dépassé${eta}`, undetermined: 'objectif interne : non déterminable (données manquantes)', 'not-checked': '' }[s.level];
    },
    inputs: (s) =>
      [s.missing ? `${pl(s.missing, 'donnée manquante', 'données manquantes')}` : '', s.toVerify ? `${pl(s.toVerify, 'valeur à vérifier', 'valeurs à vérifier')} pour le bilan` : '', !s.missing && !s.toVerify ? 'valeurs du bilan vérifiées sur leur source' : '', s.outOfScope ? `${pl(s.outOfScope, 'point hors périmètre', 'points hors périmètre')} (à part)` : '']
        .filter(Boolean)
        .join(' ; '),
    moisture: (s) =>
      (s.missing ? `humidité intérieure non déterminable (${pl(s.missing, 'donnée manquante', 'données manquantes')}) ; ` : '') +
      (s.risky
        ? `${pl(s.risky, 'endroit', 'endroits')} sous le minimum de facteur de température (sur ${s.checked} contrôlés)`
        : !s.checked
          ? 'aucun contrôle de facteur de température possible'
          : s.toVerify
            ? `au-dessus du minimum aux ${s.checked} endroits contrôlés ; ${pl(s.toVerify, 'point', 'points')} de condensation / vapeur à vérifier`
            : `au-dessus du minimum aux ${s.checked} endroits contrôlés, aux hypothèses de l’étude (pas une preuve d’absence de risque)`),
    regulatory: 'non vérifiée par cette étude : juridiction, procédure et justificatif sont à établir par le bureau d’études (besoin de chauffage non calculé)',
    global: (s) =>
      ({
        favourable: 'favorable aux hypothèses de l’étude — conformité réglementaire non vérifiée',
        reserved: `favorable sous réserve (${s.because.map((b) => ({ target: 'cible limite', inputs: 'entrées à vérifier', moisture: 'humidité à vérifier' })[b]).join(', ')})`,
        unfavourable: `défavorable (${s.because.map((b) => ({ target: 'objectif dépassé', inputs: 'entrées', moisture: 'risque d’humidité' })[b]).join(', ')})`,
        undetermined: 'non déterminable tant que les données manquantes ne sont pas fournies',
      })[s.level],
    level: { favourable: 'favorable', reserved: 'sous réserve', unfavourable: 'défavorable', undetermined: 'non déterminable', 'not-checked': 'non vérifiée' },
    identity: { title: 'Identification du calcul', project: 'Affaire', study: 'Étude', variant: 'Variante', revision: 'Révision du modèle / du plan', engine: 'Version du moteur', date: 'Date du calcul', origin: 'Importée de l’affaire', migrations: 'Migrations des réglages' },
    confirmedBy: (who, date, rev, what) => `confirmé par ${who || '—'} le ${date || '—'}${rev ? `, révision ${rev}` : ''}${what ? ` : ${what}` : ''}`,
  },
  en: {
    title: 'Study statuses',
    head: { target: 'Target', inputs: 'Input quality', moisture: 'Moisture', regulatory: 'Regulatory procedure', global: 'Overall conclusion' },
    target: (s, n) => {
      const eta = s.eta !== undefined ? ` (η = ${n(s.eta, 3)})` : '';
      if (s.basis === 'requirement') return { favourable: `contract requirement of this project met${eta}`, reserved: `contract requirement: borderline or to be confirmed${eta}`, unfavourable: `contract requirement not met${eta}`, undetermined: 'contract requirement: not determinable (missing data)', 'not-checked': '' }[s.level];
      return { favourable: `internal target met${eta}`, reserved: `internal target: borderline (margin < 5 % or data to be verified)${eta}`, unfavourable: `internal target exceeded${eta}`, undetermined: 'internal target: not determinable (missing data)', 'not-checked': '' }[s.level];
    },
    inputs: (s) =>
      [s.missing ? `${pl(s.missing, 'missing value')}` : '', s.toVerify ? `${pl(s.toVerify, 'value')} to be verified for the balance` : '', !s.missing && !s.toVerify ? 'balance values verified on their source' : '', s.outOfScope ? `${pl(s.outOfScope, 'item')} out of scope (separate)` : ''].filter(Boolean).join('; '),
    moisture: (s) =>
      (s.missing ? `indoor humidity not determinable (${pl(s.missing, 'missing value')}); ` : '') +
      (s.risky
        ? `${pl(s.risky, 'location')} below the minimum temperature factor (of ${s.checked} checked)`
        : !s.checked
          ? 'no temperature-factor check possible'
          : s.toVerify
            ? `above the minimum at the ${s.checked} locations checked; ${pl(s.toVerify, 'condensation / vapour item')} to be verified`
            : `above the minimum at the ${s.checked} locations checked, under the study assumptions (not a proof that there is no risk)`),
    regulatory: 'not checked by this study: jurisdiction, procedure and proof are to be established by the engineering office (heating demand not calculated)',
    global: (s) =>
      ({
        favourable: 'favourable under the study assumptions — regulatory compliance not checked',
        reserved: `favourable subject to reservations (${s.because.map((b) => ({ target: 'target borderline', inputs: 'inputs to be verified', moisture: 'moisture to be verified' })[b]).join(', ')})`,
        unfavourable: `unfavourable (${s.because.map((b) => ({ target: 'target exceeded', inputs: 'inputs', moisture: 'moisture risk' })[b]).join(', ')})`,
        undetermined: 'not determinable until the missing data are supplied',
      })[s.level],
    level: { favourable: 'favourable', reserved: 'subject to reservations', unfavourable: 'unfavourable', undetermined: 'not determinable', 'not-checked': 'not checked' },
    identity: { title: 'Calculation identification', project: 'Project', study: 'Study', variant: 'Variant', revision: 'Model / plan revision', engine: 'Engine version', date: 'Calculation date', origin: 'Imported from project', migrations: 'Settings migrations' },
    confirmedBy: (who, date, rev, what) => `confirmed by ${who || '—'} on ${date || '—'}${rev ? `, revision ${rev}` : ''}${what ? `: ${what}` : ''}`,
  },
  de: {
    title: 'Status der Studie',
    head: { target: 'Ziel', inputs: 'Qualität der Eingaben', moisture: 'Feuchte', regulatory: 'Behördliches Verfahren', global: 'Gesamtschluss' },
    target: (s, n) => {
      const eta = s.eta !== undefined ? ` (η = ${n(s.eta, 3)})` : '';
      if (s.basis === 'requirement') return { favourable: `Vertragsanforderung dieses Projekts erfüllt${eta}`, reserved: `Vertragsanforderung: knapp oder zu bestätigen${eta}`, unfavourable: `Vertragsanforderung nicht erfüllt${eta}`, undetermined: 'Vertragsanforderung: nicht bestimmbar (fehlende Daten)', 'not-checked': '' }[s.level];
      return { favourable: `internes Ziel erreicht${eta}`, reserved: `internes Ziel: knapp (Reserve < 5 % oder Daten zu prüfen)${eta}`, unfavourable: `internes Ziel überschritten${eta}`, undetermined: 'internes Ziel: nicht bestimmbar (fehlende Daten)', 'not-checked': '' }[s.level];
    },
    inputs: (s) =>
      [s.missing ? `${s.missing} fehlende ${s.missing > 1 ? 'Daten' : 'Angabe'}` : '', s.toVerify ? `${s.toVerify} ${s.toVerify > 1 ? 'Werte' : 'Wert'} für die Bilanz zu prüfen` : '', !s.missing && !s.toVerify ? 'Werte der Bilanz an der Quelle geprüft' : '', s.outOfScope ? `${s.outOfScope} ${s.outOfScope > 1 ? 'Punkte' : 'Punkt'} ausserhalb des Umfangs (separat)` : '']
        .filter(Boolean)
        .join('; '),
    moisture: (s) =>
      (s.missing ? `Raumluftfeuchte nicht bestimmbar (${s.missing} fehlende ${s.missing > 1 ? 'Daten' : 'Angabe'}); ` : '') +
      (s.risky
        ? `${s.risky} ${s.risky > 1 ? 'Stellen' : 'Stelle'} unter dem minimalen Temperaturfaktor (von ${s.checked} geprüften)`
        : !s.checked
          ? 'keine Prüfung des Temperaturfaktors möglich'
          : s.toVerify
            ? `über dem Minimum an den ${s.checked} geprüften Stellen; ${s.toVerify} ${s.toVerify > 1 ? 'Punkte' : 'Punkt'} zu Kondensation / Dampf zu prüfen`
            : `über dem Minimum an den ${s.checked} geprüften Stellen, unter den Annahmen der Studie (kein Nachweis, dass kein Risiko besteht)`),
    regulatory: 'durch diese Studie nicht geprüft: Rechtsgebiet, Verfahren und Nachweis sind vom Fachplaner zu erstellen (Heizwärmebedarf nicht berechnet)',
    global: (s) =>
      ({
        favourable: 'günstig unter den Annahmen der Studie — behördliche Konformität nicht geprüft',
        reserved: `günstig unter Vorbehalt (${s.because.map((b) => ({ target: 'Ziel knapp', inputs: 'Eingaben zu prüfen', moisture: 'Feuchte zu prüfen' })[b]).join(', ')})`,
        unfavourable: `ungünstig (${s.because.map((b) => ({ target: 'Ziel überschritten', inputs: 'Eingaben', moisture: 'Feuchterisiko' })[b]).join(', ')})`,
        undetermined: 'nicht bestimmbar, solange fehlende Daten nicht geliefert sind',
      })[s.level],
    level: { favourable: 'günstig', reserved: 'unter Vorbehalt', unfavourable: 'ungünstig', undetermined: 'nicht bestimmbar', 'not-checked': 'nicht geprüft' },
    identity: { title: 'Identifikation der Berechnung', project: 'Projekt', study: 'Studie', variant: 'Variante', revision: 'Modell- / Planrevision', engine: 'Version der Berechnung', date: 'Datum der Berechnung', origin: 'Importiert aus Projekt', migrations: 'Migrationen der Einstellungen' },
    confirmedBy: (who, date, rev, what) => `bestätigt von ${who || '—'} am ${date || '—'}${rev ? `, Revision ${rev}` : ''}${what ? `: ${what}` : ''}`,
  },
};

/** Verdict de couleur (encadré du rapport) d'un niveau de conclusion globale. */
export const GLOBAL_VERDICT = { favourable: 'ok', reserved: 'limit', unfavourable: 'fail', undetermined: 'incomplete' } as const;
