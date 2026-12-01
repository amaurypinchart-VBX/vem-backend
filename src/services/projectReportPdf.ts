// src/services/projectReportPdf.ts — rapport de projet en PDF vectoriel (pdfkit), côté serveur
//
// Remplace l'ancienne capture d'écran HTML → image → PDF du navigateur (texte coupé entre les pages, accents en image).
// Contenu : identité, synthèse factuelle par volet (projectStateLogic), chronologie, analyse opérationnelle ENREGISTRÉE
// (jamais de nouvel appel IA à l'export : le PDF reprend l'analyse telle qu'elle a été produite / validée), détails
// choisis, limites des données, annexe des sources citées. Faits, interprétations et actions proposées sont séparés.
// Audience : « internal » (complet) ou « client » (pas de tickets, journaux, suivi interne, causes / actions, brouillons).
// Coordonnées personnelles (téléphones, e-mails) jamais imprimées.

import fs from 'fs';
import path from 'path';
import { prisma } from '../config/database';
import { loadStateInput } from './projectState';
import { computeProjectState, dayOf, Tone, FOLLOWUP_KINDS, ROLE_LABELS } from './projectStateLogic';
import { analysisForReport } from './projectAnalysisService';
import { AnalysisResult, ASSESSMENT_LABELS, CATEGORY_LABELS, PHASE_LABELS, SnapshotSource } from './projectAnalysisLogic';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const PDFDocument = require('pdfkit');

export type ReportLang = 'fr' | 'en' | 'nl';
export type Audience = 'internal' | 'client';
export const REPORT_SECTIONS = ['overview', 'state', 'timeline', 'analysis', 'daily', 'handover', 'tickets', 'visite', 'logistics', 'followups', 'time_analysis', 'bookings', 'files', 'comment'] as const;
export type ReportSection = typeof REPORT_SECTIONS[number];

export interface ReportOptions {
  audience: Audience;
  lang: ReportLang;
  sections: ReportSection[];
  comment?: string | null;
  analysisId?: string | null;
  /** heures par tâche modifiées dans la fenêtre du rapport (sinon lues dans les journaux) */
  timeAnalysis?: Array<{ name: string; rows: Array<{ date: string; hours: number; workers: number }> }> | null;
  generatedBy?: string | null;
  now?: Date;
}

// ─── polices : Arimo (Unicode : œ, ’, —, noms polonais) si présente, sinon Helvetica + texte ramené au Latin-1 ───

const FONT_DIRS = [
  path.join(__dirname, '..', '..', 'plans-server', 'fonts'),
  path.join(__dirname, '..', '..', 'plans', 'src', 'sheets', 'pdf', 'fonts'),
];
let FONTS: { regular: string; bold: string; italic: string } | null | undefined;
function fontFiles() {
  if (FONTS !== undefined) return FONTS;
  FONTS = null;
  for (const dir of FONT_DIRS) {
    const f = { regular: path.join(dir, 'Arimo-Regular.ttf'), bold: path.join(dir, 'Arimo-Bold.ttf'), italic: path.join(dir, 'Arimo-Italic.ttf') };
    if (fs.existsSync(f.regular) && fs.existsSync(f.bold) && fs.existsSync(f.italic)) { FONTS = f; break; }
  }
  return FONTS;
}

const LOGO = (() => { try { const p = path.join(__dirname, '..', '..', 'public', 'logo_light.png'); return fs.existsSync(p) ? fs.readFileSync(p) : null; } catch { return null; } })();

// charte : couleurs déjà utilisées par les PDF VEM (pdfService.ts)
const C = { dark: '#1a1a2e', red: '#e63946', text: '#22262f', muted: '#6b7280', line: '#d9dce3', zebra: '#f6f7f9', blue: '#2f6fd1', green: '#1f9d4c', amber: '#c77700', grey: '#8892a4', paleBlue: '#eef4fd', paleAmber: '#fff6e5', paleGreen: '#eaf7ef', paleRed: '#fdecee', paleGrey: '#f3f4f6' };
const TONE_COLOR: Record<Tone, string> = { ok: C.green, pending: C.amber, missing: C.red, none: C.grey, na: C.muted, warn: C.amber };

// ─── libellés fixes FR / EN / NL ──────────────────────────────────────────────

const L = {
  fr: {
    internal: 'Rapport de projet', client: 'Rapport client', internalBadge: 'DIFFUSION INTERNE', clientBadge: 'VERSION CLIENT',
    generated: 'Généré le', by: 'par', page: 'Page', of: 'sur',
    identity: 'Identité du projet', state: 'Synthèse factuelle', timeline: 'Chronologie', analysis: 'Analyse opérationnelle',
    daily: 'Journal de chantier', handover: 'Réception', tickets: 'Tickets SAV', visite: 'Visites et remarques client', logistics: 'Logistique',
    followups: 'Suivi du chantier', time: 'Heures saisies par tâche', bookings: 'Transports de l’équipe', files: 'Fichiers du projet', comment: 'Commentaire', limits: 'Limites des données', sources: 'Annexe — sources citées',
    project: 'Projet', ref: 'Référence', clientL: 'Client', place: 'Lieu', installation: 'Installation prévue', dismantling: 'Démontage prévu', statusVem: 'Statut VEM', team: 'Équipe VEM', workers: 'Ouvriers prévus', notes: 'Notes',
    volet: 'Volet', etat: 'État', detail: 'Détail', base: 'Base de calcul',
    factsNote: 'FAITS — calculés par VEM à partir des données enregistrées. Un indicateur sans donnée est marqué « Non renseigné », jamais compté comme une réussite.',
    v_work: 'Avancement des travaux', v_tasks: 'Tâches', v_check: 'Check-list', v_reception: 'Réception', v_maint: 'Maintenance / SAV', v_dism: 'Démontage', v_staff_p: 'Effectif prévu', v_staff_n: 'Équipe nommée', v_staff_d: 'Effectif déclaré (journaux)', v_staff_c: 'Prévu / déclaré', v_closure: 'Clôture documentaire', v_fin: 'Suivi financier', v_follow: 'Suivi du chantier',
    date: 'Date', event: 'Événement', source: 'Source', time_: 'Heure', text: 'Texte', zone: 'Zone', statusL: 'Statut', remark: 'Commentaire',
    aValidated: (by: string, d: string) => `Analyse validée par ${by} le ${d}.`, aDraft: 'BROUILLON — analyse non validée : à relire avant toute diffusion.', aStale: 'Les données du projet ont changé depuis cette analyse : elle peut être dépassée.',
    aNote: (d: string, v: string) => `INTERPRÉTATIONS — analyse générée par IA le ${d} (consigne ${v}) à partir des données citées [S…], puis relue par une personne. Les causes sont des hypothèses, les actions des propositions.`,
    aNone: 'Aucune analyse opérationnelle enregistrée pour ce projet.', aNoneClient: 'Aucune analyse validée : section non incluse dans la version client.',
    summary: 'Synthèse', phases: 'Appréciation par phase', phase: 'Phase', assessment: 'Appréciation', strengths: 'Points positifs', issues: 'Difficultés', actions: 'Plan d’amélioration (propositions)', quality: 'Qualité et limites des données', toCheck: 'Points à vérifier avant validation (contrôles automatiques)',
    fact: 'Constat (fait)', docImpact: 'Impact documenté', potImpact: 'Impact possible (interprétation)', causes: 'Causes probables (hypothèses à confirmer)', sourcesL: 'Sources',
    prio: 'Prio.', action: 'Action', owner: 'Rôle proposé', deadline: 'Échéance', criterion: 'Critère de réussite', linked: 'Constat',
    actionsNote: 'Responsables et échéances sont des propositions : rien n’est décidé ni créé tant qu’une personne ne l’a pas validé.',
    missing: 'Informations manquantes', inconsistencies: 'Incohérences (même périmètre)', clarifications: 'Clarifications à demander', limitations: 'Limites',
    none: 'Aucun élément.', notIncludedClient: 'Section interne, non incluse dans la version client.',
    langNote: '', checklistL: 'Check-list',
    signals: 'Mentions repérées dans les journaux (mots-clés, à relire)', coverage: 'Couverture de l’analyse', excludedL: 'éléments exclus pour le volume', truncatedL: 'textes raccourcis', notIncluded: 'Non transmis à l’analyse',
    hours: 'Heures × hommes', days: 'Jours', manHours: 'Heures-hommes', task: 'Tâche', file: 'Fichier', category: 'Catégorie', vehicle: 'Véhicule', loading: 'Chargement', departure: 'Départ', arrival: 'Arrivée prévue', person: 'Personne', onSite: 'Sur site', travel: 'Trajets', kind: 'Type', title: 'Intitulé', planned: 'Prévu', actual: 'Réel', reason: 'Motif', ownerL: 'Responsable', due: 'Échéance', proof: 'Preuve',
    present: 'présents', weather: 'météo', phaseL: 'phase', signedClient: 'signature client', signedVbx: 'signature Viewbox', yes: 'oui', no: 'non', photos: 'Photos',
    legacy: 'Statut historique',
  },
  en: {} as Record<string, any>,
  nl: {} as Record<string, any>,
};
L.en = {
  ...L.fr,
  internal: 'Project report', client: 'Client report', internalBadge: 'INTERNAL', clientBadge: 'CLIENT VERSION',
  generated: 'Generated on', by: 'by', page: 'Page', of: 'of',
  identity: 'Project identity', state: 'Factual summary', timeline: 'Timeline', analysis: 'Operational review',
  daily: 'Site log', handover: 'Handover', tickets: 'Service tickets', visite: 'Client visits and remarks', logistics: 'Logistics',
  followups: 'Site follow-up', time: 'Hours logged per task', bookings: 'Team travel', files: 'Project files', comment: 'Comment', limits: 'Data limitations', sources: 'Appendix — cited sources',
  project: 'Project', ref: 'Reference', clientL: 'Client', place: 'Location', installation: 'Planned installation', dismantling: 'Planned dismantling', statusVem: 'VEM status', team: 'VEM team', workers: 'Planned workers', notes: 'Notes',
  volet: 'Area', etat: 'Status', detail: 'Detail (French)', base: 'Basis',
  factsNote: 'FACTS — computed by VEM from recorded data. An indicator without data is marked “Not recorded”, never counted as a success.',
  v_work: 'Work progress', v_tasks: 'Tasks', v_check: 'Checklist', v_reception: 'Handover', v_maint: 'Maintenance / service', v_dism: 'Dismantling', v_staff_p: 'Planned workforce', v_staff_n: 'Named team', v_staff_d: 'Reported workforce (logs)', v_staff_c: 'Planned / reported', v_closure: 'Documentation close-out', v_fin: 'Financial tracking', v_follow: 'Site follow-up',
  date: 'Date', event: 'Event', source: 'Source', time_: 'Time', text: 'Text', zone: 'Zone', statusL: 'Status', remark: 'Comment',
  aValidated: (by: string, d: string) => `Review approved by ${by} on ${d}.`, aDraft: 'DRAFT — not approved: to be reviewed before any distribution.', aStale: 'Project data changed since this review: it may be outdated.',
  aNote: (d: string, v: string) => `INTERPRETATIONS — AI-generated review of ${d} (instructions ${v}) based on the cited data [S…], reviewed by a person. Causes are hypotheses, actions are proposals. Written in French.`,
  aNone: 'No operational review recorded for this project.', aNoneClient: 'No approved review: section not included in the client version.',
  summary: 'Summary', phases: 'Assessment by phase', phase: 'Phase', assessment: 'Assessment', strengths: 'What went well', issues: 'Difficulties', actions: 'Improvement plan (proposals)', quality: 'Data quality and limits', toCheck: 'Points to check before approval (automatic checks)',
  fact: 'Finding (fact)', docImpact: 'Documented impact', potImpact: 'Possible impact (interpretation)', causes: 'Probable causes (hypotheses)', sourcesL: 'Sources',
  prio: 'Prio.', action: 'Action', owner: 'Suggested role', deadline: 'Deadline', criterion: 'Success criterion', linked: 'Finding',
  actionsNote: 'Owners and deadlines are proposals: nothing is decided or created until a person approves it.',
  missing: 'Missing information', inconsistencies: 'Inconsistencies (same scope)', clarifications: 'Clarifications needed', limitations: 'Limitations',
  none: 'None.', notIncludedClient: 'Internal section, not included in the client version.',
  langNote: 'Detailed explanations, site logs and the review are in French.', checklistL: 'Checklist',
  signals: 'Mentions found in the site logs (keywords, to be read)', coverage: 'Review coverage', excludedL: 'items excluded for size', truncatedL: 'shortened texts', notIncluded: 'Not sent to the review',
  hours: 'Hours × workers', days: 'Days', manHours: 'Man-hours', task: 'Task', file: 'File', category: 'Category', vehicle: 'Vehicle', loading: 'Loading', departure: 'Departure', arrival: 'Planned arrival', person: 'Person', onSite: 'On site', travel: 'Travel', kind: 'Type', title: 'Title', planned: 'Planned', actual: 'Actual', reason: 'Reason', ownerL: 'Owner', due: 'Due', proof: 'Proof',
  present: 'present', weather: 'weather', phaseL: 'phase', signedClient: 'client signature', signedVbx: 'Viewbox signature', yes: 'yes', no: 'no', photos: 'Photos',
  legacy: 'Historical status',
};
L.nl = {
  ...L.en,
  internal: 'Projectrapport', client: 'Klantrapport', internalBadge: 'INTERN', clientBadge: 'KLANTVERSIE',
  generated: 'Gegenereerd op', by: 'door', page: 'Pagina', of: 'van',
  identity: 'Projectgegevens', state: 'Feitelijke samenvatting', timeline: 'Tijdlijn', analysis: 'Operationele analyse',
  daily: 'Werfdagboek', handover: 'Oplevering', tickets: 'Servicetickets', visite: 'Klantbezoeken en opmerkingen', logistics: 'Logistiek',
  followups: 'Opvolging werf', time: 'Uren per taak', bookings: 'Reizen van het team', files: 'Projectbestanden', comment: 'Opmerking', limits: 'Beperkingen van de gegevens', sources: 'Bijlage — geciteerde bronnen',
  project: 'Project', ref: 'Referentie', clientL: 'Klant', place: 'Locatie', installation: 'Geplande montage', dismantling: 'Geplande demontage', statusVem: 'VEM-status', team: 'VEM-team', workers: 'Geplande arbeiders', notes: 'Notities',
  volet: 'Onderdeel', etat: 'Status', detail: 'Detail (Frans)', base: 'Basis',
  factsNote: 'FEITEN — berekend door VEM op basis van de geregistreerde gegevens. Een indicator zonder gegevens is « Niet ingevuld », nooit een succes.',
  v_work: 'Voortgang', v_tasks: 'Taken', v_check: 'Checklist', v_reception: 'Oplevering', v_maint: 'Onderhoud / service', v_dism: 'Demontage', v_staff_p: 'Gepland personeel', v_staff_n: 'Benoemd team', v_staff_d: 'Gemeld personeel (dagboek)', v_staff_c: 'Gepland / gemeld', v_closure: 'Documentaire afsluiting', v_fin: 'Financiële opvolging', v_follow: 'Opvolging werf',
  date: 'Datum', event: 'Gebeurtenis', source: 'Bron', time_: 'Uur', text: 'Tekst', zone: 'Zone', statusL: 'Status', remark: 'Opmerking',
  aValidated: (by: string, d: string) => `Analyse goedgekeurd door ${by} op ${d}.`, aDraft: 'ONTWERP — niet goedgekeurd: na te lezen voor verspreiding.', aStale: 'De projectgegevens zijn gewijzigd sinds deze analyse: ze kan verouderd zijn.',
  aNote: (d: string, v: string) => `INTERPRETATIES — AI-analyse van ${d} (instructies ${v}) op basis van de geciteerde gegevens [S…], nagelezen door een persoon. Oorzaken zijn hypotheses, acties zijn voorstellen. In het Frans opgesteld.`,
  aNone: 'Geen operationele analyse geregistreerd.', aNoneClient: 'Geen goedgekeurde analyse: niet opgenomen in de klantversie.',
  summary: 'Samenvatting', phases: 'Beoordeling per fase', phase: 'Fase', assessment: 'Beoordeling', strengths: 'Positieve punten', issues: 'Moeilijkheden', actions: 'Verbeterplan (voorstellen)', quality: 'Kwaliteit en beperkingen van de gegevens', toCheck: 'Na te kijken vóór goedkeuring',
  fact: 'Vaststelling (feit)', docImpact: 'Gedocumenteerde impact', potImpact: 'Mogelijke impact (interpretatie)', causes: 'Waarschijnlijke oorzaken (hypotheses)', sourcesL: 'Bronnen',
  owner: 'Voorgestelde rol', deadline: 'Termijn', criterion: 'Succescriterium', linked: 'Vaststelling',
  actionsNote: 'Verantwoordelijken en termijnen zijn voorstellen: niets is beslist of aangemaakt zonder goedkeuring.',
  missing: 'Ontbrekende informatie', inconsistencies: 'Inconsistenties (zelfde scope)', clarifications: 'Te verduidelijken', limitations: 'Beperkingen',
  none: 'Geen.', notIncludedClient: 'Interne sectie, niet in de klantversie.',
  langNote: 'Uitleg, werfdagboek en analyse zijn in het Frans.', checklistL: 'Checklist',
  signals: 'Vermeldingen in het dagboek (trefwoorden, na te lezen)', coverage: 'Dekking van de analyse',
  photos: 'Foto’s', legacy: 'Historische status',
};

/** Libellés traduits des états (le détail explicatif reste en français, signalé dans le rapport). */
const STATE_TR: Record<'en' | 'nl', Record<string, string>> = {
  en: {
    none: 'Not recorded', in_progress: 'In progress', done: 'Done', closed: 'All points closed', validated: 'Validated', empty: 'No points',
    not_started: 'No handover yet', missing: 'Missing', internal_only: 'Internal handover only', signed: 'Client handover signed', signed_with_reserves: 'Signed with reservations', awaiting_signature: 'Awaiting signature', draft: 'Draft(s), not signed',
    open: 'Open tickets', no_ticket_but_mentions: 'No ticket, but difficulties mentioned', none_recorded: 'No ticket recorded',
    done_checked: 'Done and checked', done_confirmed: 'Done (confirmed), check not documented', documented_no_date: 'Partly documented, no planned date', not_planned: 'No dismantling planned', planned: 'Planned', documented_unconfirmed: 'Ongoing or done: end not confirmed', scheduled_now: 'Ongoing per schedule, not documented', date_passed_unconfirmed: 'Date passed, completion not confirmed',
    set: 'Recorded', not_comparable: 'Cannot be compared', consistent: 'Planned = max reported', scope_difference: 'Difference (scope may differ)',
    ready: 'Documents present, close-out not approved', incomplete: 'Required documents missing', closed_incomplete: 'Closed, documents missing since', not_available: 'Not recorded in VEM', all_cancelled: 'All cancelled',
  },
  nl: {
    none: 'Niet ingevuld', in_progress: 'Bezig', done: 'Klaar', closed: 'Alle punten afgesloten', validated: 'Goedgekeurd', empty: 'Geen punten',
    not_started: 'Nog geen oplevering', missing: 'Ontbreekt', internal_only: 'Enkel interne oplevering', signed: 'Oplevering ondertekend', signed_with_reserves: 'Ondertekend met voorbehoud', awaiting_signature: 'Wacht op handtekening', draft: 'Ontwerp, niet ondertekend',
    open: 'Open tickets', no_ticket_but_mentions: 'Geen ticket, wel moeilijkheden vermeld', none_recorded: 'Geen ticket',
    done_checked: 'Uitgevoerd en gecontroleerd', done_confirmed: 'Uitgevoerd (bevestigd)', documented_no_date: 'Deels gedocumenteerd', not_planned: 'Geen demontage gepland', planned: 'Gepland', documented_unconfirmed: 'Einde niet bevestigd', scheduled_now: 'Volgens planning bezig', date_passed_unconfirmed: 'Datum voorbij, uitvoering niet bevestigd',
    set: 'Ingevuld', not_comparable: 'Niet vergelijkbaar', consistent: 'Gepland = max gemeld', scope_difference: 'Verschil (scope kan verschillen)',
    ready: 'Documenten aanwezig, niet afgesloten', incomplete: 'Vereiste documenten ontbreken', closed_incomplete: 'Afgesloten, documenten ontbreken', not_available: 'Niet in VEM', all_cancelled: 'Alles geannuleerd',
  },
};

// ─── moteur de mise en page ───────────────────────────────────────────────────

const PAGE = { w: 595.28, h: 841.89, left: 48, right: 48, top: 64, bottom: 56 };
const CONTENT_W = PAGE.w - PAGE.left - PAGE.right;

class Writer {
  doc: any;
  unicode: boolean;
  lang: ReportLang;
  sectionNo = 0;
  header: { left: string; right: string } = { left: '', right: '' };
  constructor(doc: any, unicode: boolean, lang: ReportLang) { this.doc = doc; this.unicode = unicode; this.lang = lang; }

  /** Texte prêt pour la police : sans emoji ni caractère de contrôle ; Latin-1 seulement avec Helvetica. */
  t(v: unknown): string {
    if (v === null || v === undefined) return '';
    let s = String(v)
      .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}️‍]/gu, '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .replace(/ | /g, ' ');
    if (!this.unicode) {
      s = s.replace(/[‘’‚‛]/g, "'").replace(/[“”„‟]/g, '"').replace(/[–—―]/g, '-').replace(/…/g, '...').replace(/[•‣◦]/g, '-').replace(/→/g, '->').replace(/œ/g, 'oe').replace(/Œ/g, 'OE').replace(/[^\x00-\xFF]/g, '?');
    }
    return s;
  }
  font(kind: 'regular' | 'bold' | 'italic') {
    if (this.unicode) this.doc.font(kind === 'regular' ? 'R' : kind === 'bold' ? 'B' : 'I');
    else this.doc.font(kind === 'regular' ? 'Helvetica' : kind === 'bold' ? 'Helvetica-Bold' : 'Helvetica-Oblique');
    return this.doc;
  }
  get bottom() { return PAGE.h - PAGE.bottom; }
  ensure(h: number) { if (this.doc.y + h > this.bottom) this.newPage(); }
  newPage() { this.doc.addPage(); }

  /** En-tête courant des pages 2 et suivantes (dessiné à l'ajout de chaque page). */
  drawRunningHeader() {
    const d = this.doc;
    const bottom = d.page.margins.bottom;
    d.page.margins.bottom = 0;
    this.font('bold').fontSize(8).fillColor(C.dark).text(this.t(this.header.left), PAGE.left, 26, { width: CONTENT_W * 0.6, lineBreak: false, ellipsis: true });
    this.font('regular').fontSize(8).fillColor(C.muted).text(this.t(this.header.right), PAGE.left + CONTENT_W * 0.6, 26, { width: CONTENT_W * 0.4, align: 'right', lineBreak: false });
    d.moveTo(PAGE.left, 40).lineTo(PAGE.w - PAGE.right, 40).lineWidth(0.6).strokeColor(C.line).stroke();
    d.page.margins.bottom = bottom;
    d.x = PAGE.left; d.y = PAGE.top;
  }

  h1(title: string) {
    // un titre n'est jamais laissé seul en bas de page
    this.ensure(120);
    this.sectionNo++;
    const d = this.doc;
    d.moveDown(0.6);
    const y = d.y;
    d.rect(PAGE.left, y + 1, 3.5, 15).fill(C.red);
    this.font('bold').fontSize(14).fillColor(C.dark).text(this.t(`${this.sectionNo}. ${title}`), PAGE.left + 10, y, { width: CONTENT_W - 10 });
    d.moveDown(0.45);
    d.x = PAGE.left;
  }
  h2(title: string, color = C.dark) {
    this.ensure(80);
    const d = this.doc;
    d.moveDown(0.35);
    this.font('bold').fontSize(11).fillColor(color).text(this.t(title), PAGE.left, d.y, { width: CONTENT_W });
    d.moveDown(0.25);
  }
  para(text: string, o: { size?: number; color?: string; italic?: boolean; bold?: boolean; indent?: number; gap?: number } = {}) {
    if (!text) return;
    const d = this.doc;
    const x = PAGE.left + (o.indent || 0), w = CONTENT_W - (o.indent || 0);
    this.font(o.bold ? 'bold' : o.italic ? 'italic' : 'regular').fontSize(o.size || 9.5);
    const h = d.heightOfString(this.t(text), { width: w, lineGap: 1.5 });
    if (h < this.bottom - PAGE.top) this.ensure(Math.min(h, 40));
    d.fillColor(o.color || C.text).text(this.t(text), x, d.y, { width: w, lineGap: 1.5 });
    d.moveDown(o.gap ?? 0.35);
    d.x = PAGE.left;
  }
  bullets(items: string[], o: { size?: number; color?: string; indent?: number } = {}) {
    for (const it of items) this.para(`•  ${it}`, { size: o.size || 9.5, color: o.color, indent: (o.indent || 0) + 6, gap: 0.15 });
    this.doc.moveDown(0.2);
  }
  /** Encadré : barre de couleur à gauche, fond pâle. */
  callout(text: string, color: string, bg: string, o: { title?: string; size?: number } = {}) {
    const d = this.doc;
    const pad = 7, w = CONTENT_W - 2 * pad - 4;
    const size = o.size || 9;
    this.font('regular').fontSize(size);
    const th = o.title ? (this.font('bold').fontSize(size), d.heightOfString(this.t(o.title), { width: w })) : 0;
    this.font('regular').fontSize(size);
    const bh = text ? d.heightOfString(this.t(text), { width: w, lineGap: 1.2 }) : 0;
    const h = th + bh + 2 * pad + (o.title && text ? 3 : 0);
    this.ensure(Math.min(h, 200) + 4);
    const y = d.y;
    if (y + h <= this.bottom) {
      d.rect(PAGE.left, y, CONTENT_W, h).fill(bg);
      d.rect(PAGE.left, y, 3, h).fill(color);
    }
    let cy = y + pad;
    if (o.title) { this.font('bold').fontSize(size).fillColor(color).text(this.t(o.title), PAGE.left + pad + 4, cy, { width: w }); cy = d.y + 3; }
    if (text) this.font('regular').fontSize(size).fillColor(C.text).text(this.t(text), PAGE.left + pad + 4, cy, { width: w, lineGap: 1.2 });
    d.y = Math.max(d.y, y + h) + 6;
    d.x = PAGE.left;
  }
  /** Paires libellé / valeur sur deux colonnes. */
  kv(rows: Array<[string, string]>) {
    const d = this.doc;
    const lw = 135, vw = CONTENT_W - lw - 8;
    for (const [k, v] of rows) {
      if (!v) continue;
      this.font('regular').fontSize(9.5);
      const h = Math.max(d.heightOfString(this.t(v), { width: vw }), 11);
      this.ensure(h + 4);
      const y = d.y;
      this.font('regular').fontSize(9).fillColor(C.muted).text(this.t(k), PAGE.left, y, { width: lw });
      this.font('bold').fontSize(9.5).fillColor(C.text).text(this.t(v), PAGE.left + lw + 8, y, { width: vw });
      d.y = Math.max(d.y, y + h) + 3;
    }
    d.x = PAGE.left;
    d.moveDown(0.3);
  }
  /**
   * Tableau : en-tête répété à chaque page, lignes zébrées, retour à la ligne dans les cellules, couleur par cellule.
   * Une ligne plus haute qu'une page est coupée proprement (texte continué sur la page suivante).
   */
  table(cols: Array<{ header: string; width: number; align?: 'left' | 'right' | 'center'; bold?: boolean }>, rows: Array<Array<string | { text: string; color?: string; bold?: boolean }>>, o: { size?: number } = {}) {
    const d = this.doc;
    const size = o.size || 8.5;
    const total = cols.reduce((n, c) => n + c.width, 0);
    const widths = cols.map((c) => (c.width / total) * CONTENT_W);
    const pad = 4;
    const headerH = () => {
      this.font('bold').fontSize(size - 0.5);
      return Math.max(...cols.map((c, i) => d.heightOfString(this.t(c.header), { width: widths[i] - 2 * pad }))) + 2 * pad;
    };
    const drawHeader = () => {
      const h = headerH();
      const y = d.y;
      d.rect(PAGE.left, y, CONTENT_W, h).fill(C.dark);
      let x = PAGE.left;
      cols.forEach((c, i) => {
        this.font('bold').fontSize(size - 0.5).fillColor('#ffffff').text(this.t(c.header), x + pad, y + pad, { width: widths[i] - 2 * pad, align: c.align || 'left' });
        x += widths[i];
      });
      d.y = y + h;
    };
    if (!rows.length) { this.para(L[this.lang].none, { color: C.muted, italic: true }); return; }
    this.ensure(headerH() + 22);
    drawHeader();
    rows.forEach((row, ri) => {
      const cells = row.map((c) => (typeof c === 'string' ? { text: c } : c));
      const heightOf = (texts: string[]) => Math.max(...texts.map((t, i) => {
        this.font(cells[i]?.bold || cols[i].bold ? 'bold' : 'regular').fontSize(size);
        return d.heightOfString(this.t(t) || ' ', { width: widths[i] - 2 * pad, lineGap: 1 });
      })) + 2 * pad;
      let texts = cells.map((c) => c.text || '');
      let h = heightOf(texts);
      // ligne trop haute pour la place restante : page suivante, puis découpe si plus haute qu'une page
      if (d.y + Math.min(h, 60) > this.bottom) { this.newPage(); drawHeader(); }
      while (d.y + h > this.bottom) {
        const room = this.bottom - d.y - 2 * pad;
        const parts = texts.map((t, i) => this.splitToHeight(t, widths[i] - 2 * pad, room, size, !!(cells[i]?.bold || cols[i].bold)));
        this.drawRow(parts.map((p) => p[0]), cells, cols, widths, size, pad, ri, this.bottom - d.y);
        texts = parts.map((p) => p[1]);
        this.newPage(); drawHeader();
        h = heightOf(texts);
      }
      this.drawRow(texts, cells, cols, widths, size, pad, ri, h);
    });
    d.x = PAGE.left;
    d.moveDown(0.5);
  }
  private drawRow(texts: string[], cells: Array<{ text: string; color?: string; bold?: boolean }>, cols: Array<{ align?: string; bold?: boolean }>, widths: number[], size: number, pad: number, ri: number, h: number) {
    const d = this.doc;
    const y = d.y;
    if (ri % 2 === 1) d.rect(PAGE.left, y, CONTENT_W, h).fill(C.zebra);
    d.moveTo(PAGE.left, y + h).lineTo(PAGE.left + CONTENT_W, y + h).lineWidth(0.4).strokeColor(C.line).stroke();
    let x = PAGE.left;
    texts.forEach((t, i) => {
      this.font(cells[i]?.bold || cols[i].bold ? 'bold' : 'regular').fontSize(size).fillColor(cells[i]?.color || C.text)
        .text(this.t(t), x + pad, y + pad, { width: widths[i] - 2 * pad, align: (cols[i].align as any) || 'left', lineGap: 1 });
      x += widths[i];
    });
    d.y = y + h;
  }
  /** Coupe un texte à la hauteur disponible (par mots). */
  private splitToHeight(text: string, width: number, height: number, size: number, bold: boolean): [string, string] {
    const d = this.doc;
    this.font(bold ? 'bold' : 'regular').fontSize(size);
    const s = this.t(text);
    if (d.heightOfString(s, { width, lineGap: 1 }) <= height) return [text, ''];
    const words = s.split(/(\s+)/);
    let lo = 0, hi = words.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (d.heightOfString(words.slice(0, mid).join(''), { width, lineGap: 1 }) <= height) lo = mid; else hi = mid - 1;
    }
    return [words.slice(0, lo).join(''), words.slice(lo).join('').trimStart()];
  }
}

// ─── données du rapport ───────────────────────────────────────────────────────

const fmtDay = (day: string | null, lang: ReportLang) => {
  if (!day) return '—';
  const [y, m, d] = day.split('-');
  return lang === 'nl' ? `${d}-${m}-${y}` : `${d}/${m}/${y}`;
};
const fmtD = (d: Date | string | null | undefined, lang: ReportLang) => fmtDay(dayOf(d), lang);
const fmtDT = (d: Date | string | null | undefined, lang: ReportLang) => {
  if (!d) return '—';
  const date = new Date(d);
  const hm = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit' }).format(date);
  return `${fmtD(date, lang)} ${hm}`;
};

/** Construit le PDF ; ne fait aucun appel au fournisseur IA (l'analyse est lue telle qu'enregistrée). */
export async function buildProjectReportPdf(projectId: string, opts: ReportOptions): Promise<{ buffer: Buffer; fileName: string; analysisId: string | null; pages: number }> {
  const now = opts.now || new Date();
  const lang = opts.lang;
  const T = L[lang];
  const client = opts.audience === 'client';
  const want = (s: ReportSection) => opts.sections.includes(s);

  const input = await loadStateInput(projectId);
  const state = computeProjectState(input, now);
  const p = input.raw.project;
  const [clientRow, team, trucks, followups, remarks, visits, tickets, handoverItems, files, bookings, taskHours, weather] = await Promise.all([
    prisma.client.findUnique({ where: { id: p.clientId }, select: { name: true } }),
    prisma.projectTeam.findMany({ where: { projectId }, select: { role: true, isLead: true, phase: true, user: { select: { firstName: true, lastName: true, role: true } } } }),
    prisma.truck.findMany({ where: { projectId }, orderBy: { loadingDate: 'asc' }, select: { vehicleType: true, truckNumber: true, loadingDate: true, departureDate: true, arrivalDate: true, status: true, unloadingLocation: true, notes: true } }),
    (prisma as any).projectFollowup.findMany({ where: { projectId }, orderBy: [{ createdAt: 'asc' }] }).catch(() => []),
    prisma.clientRemark.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' }, select: { title: true, zone: true, status: true, priority: true, createdAt: true, resolvedAt: true } }),
    prisma.clientVisit.findMany({ where: { projectId }, orderBy: { visitDate: 'asc' }, select: { title: true, visitDate: true } }),
    prisma.ticket.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' }, select: { title: true, status: true, urgency: true, locationOnSite: true, createdAt: true, resolvedAt: true } }),
    prisma.handover.findMany({ where: { projectId }, select: { id: true, items: { orderBy: { sortOrder: 'asc' }, select: { zoneName: true, status: true, comment: true, itemPhotos: { select: { photoUrl: true }, take: 2 } } } } }),
    prisma.projectFile.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' }, select: { fileName: true, fileUrl: true, category: true, createdAt: true } }),
    prisma.teamBooking.findMany({ where: { projectId }, orderBy: { onSiteStart: 'asc' }, select: { phase: true, onSiteStart: true, onSiteEnd: true, outboundMode: true, outboundDate: true, returnMode: true, returnDate: true, user: { select: { firstName: true, lastName: true } } } }),
    prisma.dailyReportTaskHours.findMany({ where: { report: { projectId } }, select: { taskTitle: true, hours: true, workers: true, report: { select: { reportDate: true } } } }),
    prisma.dailyReport.findMany({ where: { projectId }, select: { id: true, weather: true } }),
  ]);
  const weatherOf = new Map(weather.map((w) => [w.id, w.weather]));
  const analysis = want('analysis') ? await analysisForReport(projectId, opts.audience, opts.analysisId || null) : null;

  const fonts = fontFiles();
  const doc = new PDFDocument({ size: 'A4', bufferPages: true, autoFirstPage: false, margins: { top: PAGE.top, bottom: PAGE.bottom, left: PAGE.left, right: PAGE.right }, info: { Title: `${client ? T.client : T.internal} — ${p.name}`, Author: 'VEM — ViewBox Event Manager', Subject: p.internalNumber, Creator: 'VEM' }, lang: lang === 'nl' ? 'nl-BE' : lang === 'en' ? 'en-GB' : 'fr-BE' });
  if (fonts) { doc.registerFont('R', fonts.regular); doc.registerFont('B', fonts.bold); doc.registerFont('I', fonts.italic); }
  const w = new Writer(doc, !!fonts, lang);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<void>((resolve, reject) => { doc.on('end', resolve); doc.on('error', reject); });

  const title = client ? T.client : T.internal;
  w.header = { left: `${p.name} · ${p.internalNumber}`, right: `${title} · ${fmtD(now, lang)}` };
  let first = true;
  doc.on('pageAdded', () => { if (!first) w.drawRunningHeader(); });

  // ── page de garde (bandeau) ──
  doc.addPage();
  first = false;
  doc.rect(0, 0, PAGE.w, 170).fill(C.dark);
  doc.rect(0, 170, PAGE.w, 4).fill(C.red);
  if (LOGO) doc.image(LOGO, PAGE.left, 34, { fit: [130, 28] });
  else w.font('bold').fontSize(20).fillColor('#ffffff').text('VIEWBOX', PAGE.left, 34);
  w.font('bold').fontSize(8).fillColor(client ? '#9fd8b4' : '#f4a3aa').text(client ? T.clientBadge : T.internalBadge, PAGE.left, 40, { width: CONTENT_W, align: 'right', characterSpacing: 1 });
  w.font('regular').fontSize(11).fillColor('#c9cdd6').text(w.t(title), PAGE.left, 80, { width: CONTENT_W });
  w.font('bold').fontSize(21).fillColor('#ffffff').text(w.t(p.name), PAGE.left, 98, { width: CONTENT_W, lineBreak: true, height: 50, ellipsis: true });
  w.font('regular').fontSize(10).fillColor('#c9cdd6').text(w.t([p.internalNumber, clientRow?.name, p.city].filter(Boolean).join('  ·  ')), PAGE.left, 146, { width: CONTENT_W, lineBreak: false, ellipsis: true });
  doc.y = 192; doc.x = PAGE.left;
  w.para(`${T.generated} ${fmtDT(now, lang)}${opts.generatedBy ? ` ${T.by} ${opts.generatedBy}` : ''} · VEM — ViewBox Event Manager`, { size: 8.5, color: C.muted });
  if (T.langNote) w.para(T.langNote, { size: 8.5, color: C.muted, italic: true });

  // ── 1. identité (toujours) ──
  {
    w.h1(T.identity);
    const named = team.map((m) => `${m.user?.firstName || ''} ${m.user?.lastName || ''}`.trim() + (m.role ? ` (${ROLE_LABELS[m.role] || m.role})` : '')).filter(Boolean);
    const rows: Array<[string, string]> = [
      [T.project, p.name],
      [T.ref, p.internalNumber],
      [T.clientL, clientRow?.name || '—'],
      [T.place, [p.address, p.city].filter(Boolean).join(', ') || '—'],
      [T.installation, `${fmtD(p.installationStart, lang)} → ${fmtD(p.installationEnd, lang)}`],
      [T.dismantling, p.dismantlingStart ? `${fmtD(p.dismantlingStart, lang)} → ${fmtD(p.dismantlingEnd || p.dismantlingStart, lang)}` : '—'],
      [T.workers, state.staffing.planned.value !== null ? String(state.staffing.planned.value) : '—'],
      [T.statusVem, state.legacyStatus.note || state.legacyStatus.label],
      [T.team, named.join(', ') || '—'],
    ];
    if (!client) {
      const notes = [p.scope, p.installNotes, p.dismantleNotes].filter(Boolean).map((n: string) => n.trim()).join('\n');
      if (notes) rows.push([T.notes, notes.length > 1500 ? `${notes.slice(0, 1500)} […]` : notes]);
    }
    w.kv(rows);
  }

  // ── 2. synthèse factuelle (toujours) ──
  const stateLabel = (state: string, fr: string) => (lang === 'fr' ? fr : STATE_TR[lang][state] || fr);
  {
    w.h1(T.state);
    w.callout(T.factsNote, C.blue, C.paleBlue, { size: 8.5 });
    const row = (volet: string, ind: { state: string; tone: Tone; label: string; detail?: string; basis?: string }) => [
      { text: volet, bold: true },
      { text: stateLabel(ind.state, ind.label), color: TONE_COLOR[ind.tone], bold: true },
      ind.detail || '',
      ind.basis || '',
    ];
    const rows: any[] = [];
    rows.push(row(T.v_work, state.work.headline));
    rows.push(row(T.v_tasks, state.work.tasks));
    for (const c of state.work.checklists) rows.push(row(`${T.checklistL} ${c.label.toLowerCase()}`, c.indicator));
    rows.push(row(T.v_reception, state.reception));
    if (!client) rows.push(row(T.v_maint, state.maintenance));
    rows.push(row(T.v_dism, state.dismantling));
    rows.push(row(T.v_staff_p, state.staffing.planned));
    rows.push(row(T.v_staff_n, state.staffing.named));
    rows.push(row(T.v_staff_d, state.staffing.present));
    rows.push(row(T.v_staff_c, state.staffing.comparison));
    rows.push(row(T.v_closure, state.closure));
    if (!client) rows.push(row(T.v_fin, state.financial));
    w.table([{ header: T.volet, width: 18 }, { header: T.etat, width: 20 }, { header: T.detail, width: 42 }, { header: T.base, width: 20 }], rows, { size: 8 });
    if (!client && state.maintenance.signals.length) {
      w.h2(T.signals);
      w.table([{ header: T.date, width: 13 }, { header: T.kind, width: 18 }, { header: T.text, width: 69 }],
        state.maintenance.signals.slice(0, 40).map((s) => [`${fmtDay(s.date, lang)}${s.time ? ` ${s.time}` : ''}`, s.categoryLabel, s.excerpt]), { size: 8 });
    }
  }

  // ── 3. chronologie ──
  if (want('timeline')) {
    w.h1(T.timeline);
    const ev: Array<{ key: string; date: string; text: string; src: string }> = [];
    const push = (d: Date | string | null | undefined, text: string, src: string, withTime = false) => { const day = dayOf(d); if (day) ev.push({ key: `${day}${withTime && d ? new Date(d).toISOString() : ''}`, date: withTime ? fmtDT(d, lang) : fmtDay(day, lang), text, src }); };
    push(p.installationStart, `Début d’installation prévu`, 'Fiche projet (prévision)');
    push(p.installationEnd, `Fin d’installation prévue`, 'Fiche projet (prévision)');
    if (!client) for (const t of trucks) {
      push(t.loadingDate, `Chargement prévu — ${t.vehicleType || 'véhicule'} ${t.truckNumber || ''}`.trim(), 'Logistique (prévision)', true);
      push(t.arrivalDate, `Arrivée prévue sur site — ${t.vehicleType || 'véhicule'} ${t.truckNumber || ''} (statut ${t.status})`, 'Logistique (prévision)', true);
    }
    if (!client) for (const r of input.dailyReports) {
      push(r.reportDate, `Journal ${r.phase === 'dismantling' ? 'de démontage' : 'de montage'} : ${r.workersPresent || '?'} présent(s) déclaré(s), ${r.entries.length} entrée(s)`, 'Journal (réalisé)');
    }
    for (const h of state.reception.handovers) push(h.date, `Fiche de réception (${h.kindLabel.toLowerCase()}) : ${h.indicator.label}${h.reserves.length ? `, ${h.reserves.length} réserve(s)` : ''}`, 'Fiche de réception');
    for (const v of visits) push(v.visitDate, `Visite client : ${v.title}`, 'Visites client');
    if (!client) for (const f of followups as any[]) {
      if (f.plannedAt) push(f.plannedAt, `${FOLLOWUP_KINDS[f.kind] || f.kind} prévu : ${f.title}`, 'Suivi (prévision)', true);
      if (f.actualAt) push(f.actualAt, `${FOLLOWUP_KINDS[f.kind] || f.kind} réel : ${f.title}${f.reason ? ` — motif : ${f.reason}` : ''}`, 'Suivi (réalisé)', true);
    }
    push(p.dismantlingStart, 'Début de démontage prévu', 'Fiche projet (prévision)');
    if (input.project.closure?.dismantlingDone) push(input.project.closure.dismantlingDone.at, `Fin du démontage confirmée${input.project.closure.dismantlingDone.byName ? ` par ${input.project.closure.dismantlingDone.byName}` : ''}`, 'Clôture');
    if (input.project.closure?.closedAt) push(input.project.closure.closedAt, 'Clôture documentaire validée', 'Clôture');
    ev.sort((a, b) => a.key.localeCompare(b.key));
    w.table([{ header: T.date, width: 17 }, { header: T.event, width: 58 }, { header: T.source, width: 25 }], ev.map((e) => [e.date, e.text, { text: e.src, color: C.muted }]), { size: 8 });
  }

  // ── 4. analyse opérationnelle (enregistrée) ──
  const cited = new Set<string>();
  // version client : pas de renvoi aux sources (journaux, notes internes) ni d'annexe des sources
  const refsTxt = (r: string[]) => { if (client) return ''; r.forEach((x) => cited.add(x)); return r.length ? `[${r.join(', ')}]` : ''; };
  if (want('analysis')) {
    w.h1(T.analysis);
    if (!analysis) w.callout(client ? T.aNoneClient : T.aNone, C.grey, C.paleGrey);
    else {
      const a: AnalysisResult = analysis.result;
      const row = analysis.row;
      w.callout(T.aNote(fmtD(row.finishedAt || row.createdAt, lang), row.promptVersion), C.amber, C.paleAmber, { size: 8.5 });
      if (row.status === 'validated') w.callout(T.aValidated(row.validatedByName || '—', fmtD(row.validatedAt, lang)) + (row.validationNote && !client ? ` ${row.validationNote}` : ''), C.green, C.paleGreen, { size: 8.5 });
      else w.callout(T.aDraft, C.red, C.paleRed, { size: 8.5 });
      if (analysis.stale && !client) w.callout(T.aStale, C.amber, C.paleAmber, { size: 8.5 });

      w.h2(`${T.summary} — ${a.summary.headline}`);
      w.para(a.summary.text);
      if (!client) w.para(`${T.sourcesL} : ${refsTxt(a.summary.source_refs)}`, { size: 8, color: C.muted });

      // version client : pas d'appréciation financière (information interne)
      const phases = a.phase_assessments.filter((x) => !client || x.phase !== 'financial');
      if (phases.length) {
        w.h2(T.phases);
        const cols = [{ header: T.phase, width: 18 }, { header: T.assessment, width: 17 }, { header: T.remark, width: client ? 65 : 50 }, ...(client ? [] : [{ header: T.sourcesL, width: 15 }])];
        w.table(cols, phases.map((x) => [PHASE_LABELS[x.phase] || x.phase, { text: ASSESSMENT_LABELS[x.assessment] || x.assessment, bold: true, color: x.assessment === 'supported_complete' ? C.green : x.assessment === 'not_documented' ? C.grey : x.assessment === 'not_applicable' ? C.muted : C.amber }, x.text, ...(client ? [] : [refsTxt(x.source_refs)])]), { size: 8 });
      }

      w.h2(T.strengths, C.green);
      if (!a.strengths.length) w.para(T.none, { color: C.muted, italic: true });
      for (const s of a.strengths) {
        w.para(s.title, { bold: true, gap: 0.1 });
        w.para(`${s.observation} ${refsTxt(s.source_refs)}`, { size: 9, gap: 0.4 });
      }

      if (!client) {
        w.h2(T.issues, C.red);
        if (!a.issues.length) w.para(T.none, { color: C.muted, italic: true });
        for (const x of a.issues) {
          w.ensure(80);
          w.para(`${x.title}  ·  ${CATEGORY_LABELS[x.category] || x.category}  ·  ${x.id}`, { bold: true, gap: 0.15 });
          w.para(`${T.fact} : ${x.observation} ${refsTxt(x.source_refs)}`, { size: 9, indent: 8, gap: 0.15 });
          w.para(`${T.docImpact} : ${x.documented_impact || '—'}`, { size: 9, indent: 8, gap: 0.15 });
          if (x.potential_impact) w.para(`${T.potImpact} : ${x.potential_impact}`, { size: 9, indent: 8, italic: true, gap: 0.15 });
          if (x.cause_hypotheses.length) {
            w.para(`${T.causes} :`, { size: 9, indent: 8, gap: 0.1 });
            w.bullets(x.cause_hypotheses.map((h) => `${h.text} ${refsTxt(h.source_refs)}`.trim()), { size: 8.5, indent: 14, color: C.text });
          }
          w.doc.moveDown(0.3);
        }

        w.h2(T.actions);
        w.para(T.actionsNote, { size: 8, color: C.muted, italic: true });
        const order = { P0: 0, P1: 1, P2: 2 } as Record<string, number>;
        w.table([{ header: T.prio, width: 7, bold: true }, { header: T.action, width: 27 }, { header: T.owner, width: 15 }, { header: T.deadline, width: 15 }, { header: T.criterion, width: 26 }, { header: T.linked, width: 10 }],
          [...a.actions].sort((x, y) => order[x.priority] - order[y.priority]).map((x) => [{ text: x.priority, color: x.priority === 'P0' ? C.red : x.priority === 'P1' ? C.amber : C.blue, bold: true }, x.title, x.owner_role_proposed, x.relative_deadline, x.success_criterion, x.issue_ids.join(', ')]), { size: 8 });

        w.h2(T.quality);
        const dq = a.data_quality;
        const block = (label: string, items: string[]) => { if (items.length) { w.para(label, { bold: true, size: 9, gap: 0.1 }); w.bullets(items, { size: 8.5 }); } };
        block(T.missing, dq.missing_information);
        block(T.inconsistencies, dq.inconsistencies.map((x) => `${x.text} ${refsTxt(x.source_refs)}`));
        block(T.clarifications, dq.clarifications_needed);
        block(T.limitations, dq.limitations);
        if (!dq.missing_information.length && !dq.inconsistencies.length && !dq.clarifications_needed.length && !dq.limitations.length) w.para(T.none, { color: C.muted, italic: true });

        if (row.status !== 'validated' && Array.isArray(analysis.warnings) && analysis.warnings.length) {
          w.h2(T.toCheck, C.amber);
          w.bullets((analysis.warnings as any[]).slice(0, 25).map((x) => `${x.where} — ${x.message}`), { size: 8.5 });
        }
      }
    }
  }

  // ── détails choisis ──
  if (want('daily') && !client) {
    w.h1(T.daily);
    if (!input.dailyReports.length) w.para(T.none, { color: C.muted, italic: true });
    for (const r of input.dailyReports) {
      const day = dayOf(r.reportDate);
      w.h2(`${fmtDay(day, lang)} — ${T.phaseL} ${r.phase === 'dismantling' ? 'démontage' : r.phase === 'installation' ? 'montage' : '—'} · ${r.workersPresent || '—'} ${T.present}${weatherOf.get(r.id) ? ` · ${T.weather} ${weatherOf.get(r.id)}` : ''}`);
      if (r.entries.length) w.table([{ header: T.time_, width: 10 }, { header: T.text, width: 90 }], r.entries.map((e) => [e.time || '—', e.text]), { size: 8.5 });
      if (r.generalNotes) w.para(r.generalNotes, { size: 9, italic: true });
    }
  }

  if (want('handover')) {
    w.h1(T.handover);
    if (!state.reception.handovers.length) w.para(T.none, { color: C.muted, italic: true });
    for (const h of state.reception.handovers) {
      w.h2(`${fmtDay(h.date, lang)} — ${h.kindLabel} — ${h.indicator.label}`);
      w.para(`${h.requirement}. ${T.signedClient} : ${h.signedClient ? T.yes : T.no} · ${T.signedVbx} : ${h.signedManager ? T.yes : T.no}${h.name ? ` · ${h.name}` : ''}`, { size: 8.5, color: C.muted });
      const items = handoverItems.find((x) => x.id === h.id)?.items || [];
      w.table([{ header: T.zone, width: 30 }, { header: T.statusL, width: 15 }, { header: T.remark, width: 55 }],
        items.map((it) => [it.zoneName, { text: it.status === 'ok' ? 'OK' : it.status === 'remark' ? 'Remarque' : it.status, color: it.status === 'ok' ? C.green : C.amber, bold: true }, it.comment || '']), { size: 8.5 });
      const lifted = h.reserves.filter((x) => x.lifted).length;
      if (h.reserves.length) w.para(`${h.reserves.length} réserve(s), ${lifted} levée(s) avec preuve.`, { size: 8.5, color: lifted === h.reserves.length ? C.green : C.amber });
    }
  }

  if (want('tickets') && !client) {
    w.h1(T.tickets);
    w.table([{ header: T.date, width: 13 }, { header: T.title, width: 42 }, { header: T.statusL, width: 15 }, { header: 'Urgence', width: 12 }, { header: T.zone, width: 18 }],
      tickets.map((t) => [fmtD(t.createdAt, lang), t.title, String(t.status), String(t.urgency), t.locationOnSite || '']), { size: 8.5 });
    if (!tickets.length) w.para(state.maintenance.detail || '', { size: 8.5, color: C.muted });
  }

  if (want('visite')) {
    w.h1(T.visite);
    w.table([{ header: T.date, width: 14 }, { header: T.title, width: 46 }, { header: T.zone, width: 18 }, { header: T.statusL, width: 22 }],
      remarks.map((r) => [fmtD(r.createdAt, lang), r.title, r.zone || '', r.status === 'resolved' ? `Résolue ${r.resolvedAt ? fmtD(r.resolvedAt, lang) : ''}`.trim() : 'Ouverte']), { size: 8.5 });
  }

  if (want('logistics') && !client) {
    w.h1(T.logistics);
    w.table([{ header: T.vehicle, width: 20 }, { header: T.loading, width: 18 }, { header: T.departure, width: 18 }, { header: T.arrival, width: 18 }, { header: T.statusL, width: 12 }, { header: T.remark, width: 14 }],
      trucks.map((t) => [`${t.vehicleType || 'véhicule'} ${t.truckNumber || ''}`.trim(), fmtDT(t.loadingDate, lang), fmtDT(t.departureDate, lang), fmtDT(t.arrivalDate, lang), t.status, t.notes || '']), { size: 8 });
  }

  if (want('followups') && !client) {
    w.h1(T.followups);
    w.table([{ header: T.kind, width: 15 }, { header: T.title, width: 24 }, { header: T.planned, width: 12 }, { header: T.actual, width: 12 }, { header: T.reason, width: 15 }, { header: T.ownerL, width: 10 }, { header: T.statusL, width: 12 }],
      (followups as any[]).map((f) => [FOLLOWUP_KINDS[f.kind] || f.kind, f.title, f.plannedAt ? fmtDT(f.plannedAt, lang) : (f.dueDate ? `${T.due} ${fmtD(f.dueDate, lang)}` : '—'), f.actualAt ? fmtDT(f.actualAt, lang) : '—', f.reason || '', f.ownerName || '', `${f.status === 'done' ? 'Fait' : f.status === 'cancelled' ? 'Annulé' : 'Ouvert'}${f.kind === 'reserve' && f.status === 'done' ? (f.proofNote || f.proofUrl ? ' · preuve' : ' · sans preuve') : ''}`]), { size: 8 });
  }

  if (want('time_analysis') && !client) {
    w.h1(T.time);
    type Group = { name: string; rows: Array<{ date: string; hours: number; workers: number }> };
    const groups: Group[] = opts.timeAnalysis?.length
      ? opts.timeAnalysis
      : Object.values(taskHours.reduce((acc: Record<string, { name: string; rows: Array<{ date: string; hours: number; workers: number }> }>, r) => {
          (acc[r.taskTitle] ||= { name: r.taskTitle, rows: [] }).rows.push({ date: dayOf(r.report.reportDate) || '', hours: r.hours, workers: r.workers });
          return acc;
        }, {}));
    const rows = groups.map((g) => {
      const mh = g.rows.reduce((n, r) => n + (r.hours || 0) * (r.workers || 0), 0);
      return { g, mh };
    }).sort((a, b) => b.mh - a.mh);
    const total = rows.reduce((n, r) => n + r.mh, 0);
    w.table([{ header: T.task, width: 46 }, { header: T.days, width: 12, align: 'right' }, { header: T.hours, width: 24 }, { header: T.manHours, width: 18, align: 'right' }],
      [...rows.map(({ g, mh }) => [g.name, String(new Set(g.rows.map((r) => r.date)).size), g.rows.map((r) => `${fmtDay(r.date, lang)} ${r.hours} h × ${r.workers}`).join(' ; '), `${Math.round(mh * 10) / 10} h`]),
        ...(rows.length ? [[{ text: 'Total', bold: true }, '', '', { text: `${Math.round(total * 10) / 10} h`, bold: true }]] : [])], { size: 8 });
    w.para('Heures et nombres d’hommes saisis dans les journaux (tableau « Heures par tâche ») : ce n’est pas une amplitude de journée ni un temps facturable.', { size: 8, color: C.muted, italic: true });
  }

  if (want('bookings') && !client) {
    w.h1(T.bookings);
    w.table([{ header: T.person, width: 25 }, { header: T.phaseL, width: 15 }, { header: T.onSite, width: 25 }, { header: T.travel, width: 35 }],
      bookings.map((b) => [`${b.user?.firstName || ''} ${b.user?.lastName || ''}`.trim(), b.phase === 'dismantling' ? 'démontage' : 'montage', `${fmtD(b.onSiteStart, lang)} → ${fmtD(b.onSiteEnd, lang)}`, [b.outboundMode ? `aller ${b.outboundMode} ${fmtD(b.outboundDate, lang)}` : '', b.returnMode ? `retour ${b.returnMode} ${fmtD(b.returnDate, lang)}` : ''].filter(Boolean).join(' · ') || '—']), { size: 8 });
  }

  if (want('files')) {
    w.h1(T.files);
    const list = files.filter((f) => !client || !['rapport_ia', 'rapport_projet', 'daily_report', 'loading_liste', 'thermique'].includes(f.category || ''));
    w.table([{ header: T.file, width: 60 }, { header: T.category, width: 22 }, { header: T.date, width: 18 }], list.map((f) => [f.fileName, f.category || '', fmtD(f.createdAt, lang)]), { size: 8 });
  }

  if (want('comment') && opts.comment?.trim()) {
    w.h1(T.comment);
    w.callout(opts.comment.trim().slice(0, 6000), C.amber, C.paleAmber);
  }

  // ── limites des données (toujours) ──
  w.h1(T.limits);
  w.bullets(state.limitations.filter((x) => !client || !/ticket|financ/i.test(x)));
  if (analysis && !client && analysis.coverage) {
    const cov = analysis.coverage as any;
    w.para(T.coverage, { bold: true, size: 9, gap: 0.1 });
    w.bullets([
      `${Object.values(cov.byType || {}).reduce((n: number, x: any) => n + (x.included || 0), 0)} sources transmises, ${cov.excluded?.length || 0} ${T.excludedL}, ${cov.truncatedTexts || 0} ${T.truncatedL}.`,
      `${T.notIncluded} : ${(cov.notIncluded || []).join(' ; ')}.`,
      ...(cov.dailyDays?.length ? [`Journaux couverts : ${cov.dailyDays.map((d: string) => fmtDay(d, lang)).join(', ')}.`] : []),
    ], { size: 8.5 });
  }

  // ── annexe : sources citées ──
  if (analysis && cited.size) {
    w.h1(T.sources);
    const byId = new Map((analysis.sources as SnapshotSource[]).map((s) => [s.id, s]));
    const ids = [...cited].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
    const visible = ids.filter((id) => {
      const s = byId.get(id);
      if (!s) return false;
      // version client : pas de journal, de ticket, de suivi ni d'équipe dans l'annexe
      return !client || !['daily_entry', 'daily_report', 'ticket', 'followup', 'team_member', 'task_hours', 'timesheet', 'project_note', 'truck'].includes(s.type);
    });
    w.table([{ header: 'ID', width: 7, bold: true }, { header: T.source, width: 25 }, { header: T.date, width: 12 }, { header: T.text, width: 56 }],
      visible.map((id) => {
        const s = byId.get(id)!;
        const val = (v: unknown): string => (v === true ? 'oui' : v === false ? 'non' : typeof v === 'object' ? JSON.stringify(v).replace(/["{}]/g, '').replace(/,/g, ', ').replace(/:/g, ' : ').replace(/_/g, ' ') : String(v));
        const c = typeof s.content === 'string' ? s.content : Object.entries(s.content as Record<string, unknown>).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => `${k.replace(/_/g, ' ')} : ${val(v)}`).join(' · ');
        return [id, s.label, fmtDay(s.date, lang), c.length > 420 ? `${c.slice(0, 420)} […]` : c];
      }), { size: 7.5 });
    if (visible.length < ids.length) w.para(`${ids.length - visible.length} source(s) interne(s) non reproduite(s) dans cette version.`, { size: 8, color: C.muted, italic: true });
  }

  // ── pieds de page : n / N ──
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.moveTo(PAGE.left, PAGE.h - 38).lineTo(PAGE.w - PAGE.right, PAGE.h - 38).lineWidth(0.6).strokeColor(C.line).stroke();
    w.font('regular').fontSize(7.5).fillColor(C.muted).text(w.t(`VEM — ViewBox Event Manager · ${p.internalNumber} · ${client ? T.clientBadge : T.internalBadge}`), PAGE.left, PAGE.h - 30, { width: CONTENT_W * 0.7, lineBreak: false });
    w.font('bold').fontSize(7.5).fillColor(C.dark).text(w.t(`${T.page} ${i + 1} ${T.of} ${range.count}`), PAGE.left + CONTENT_W * 0.7, PAGE.h - 30, { width: CONTENT_W * 0.3, align: 'right', lineBreak: false });
    doc.page.margins.bottom = bottom;
  }
  const pages = range.count;
  doc.end();
  await done;
  const safe = String(p.internalNumber || 'projet').replace(/[^\w.-]+/g, '_');
  return {
    buffer: Buffer.concat(chunks),
    fileName: `${client ? 'Rapport_client' : 'Rapport'}_${safe}_${dayOf(now)}.pdf`,
    analysisId: analysis?.row?.id || null,
    pages,
  };
}

/** Nettoie les options envoyées par le navigateur. */
export function reportOptions(q: Record<string, any>, user?: { firstName?: string; lastName?: string } | null): ReportOptions {
  const lang: ReportLang = q.lang === 'en' || q.lang === 'nl' ? q.lang : 'fr';
  const audience: Audience = q.audience === 'client' ? 'client' : 'internal';
  const raw = Array.isArray(q.sections) ? q.sections : typeof q.sections === 'string' ? q.sections.split(',') : null;
  const sections = (raw ? raw.map(String).filter((s: string) => (REPORT_SECTIONS as readonly string[]).includes(s)) : ['overview', 'state', 'timeline', 'analysis', 'handover', 'daily', 'followups']) as ReportSection[];
  const ta = Array.isArray(q.timeAnalysis) ? q.timeAnalysis.slice(0, 200).map((g: any) => ({
    name: String(g?.name || '').slice(0, 200),
    rows: (Array.isArray(g?.rows) ? g.rows : []).slice(0, 400).map((r: any) => ({ date: String(r?.date || '').slice(0, 10), hours: Math.max(0, Math.min(24, Number(r?.hours) || 0)), workers: Math.max(0, Math.min(500, Math.round(Number(r?.workers) || 0))) })),
  })).filter((g: any) => g.name) : null;
  return {
    lang, audience, sections,
    comment: typeof q.comment === 'string' ? q.comment.slice(0, 6000) : null,
    analysisId: typeof q.analysisId === 'string' ? q.analysisId : null,
    timeAnalysis: ta,
    generatedBy: user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() || null : null,
  };
}

