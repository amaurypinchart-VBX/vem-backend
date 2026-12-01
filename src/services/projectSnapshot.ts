// src/services/projectSnapshot.ts — instantané des données d'un projet pour l'analyse opérationnelle IA
//
// Chaque donnée transmise = une source { id opaque S1…, type, date, chemin du champ, contenu } ; la correspondance
// S… → table / ligne / objet ouvrable dans VEM reste côté serveur (snapshot.refs, enregistré avec l'analyse).
// Pas de téléphone ni d'e-mail. Les résumés IA déjà produits ne sont jamais repris (texte dérivé, pas une preuve).
// Volume : textes longs raccourcis (signalé), puis exclusions par ordre de priorité, toujours listées dans la couverture ;
// les derniers jours, les réceptions et le démontage ne sont jamais retirés.

import { prisma } from '../config/database';
import { loadStateInput } from './projectState';
import { computeProjectState, dayOf, frDay, ProjectState } from './projectStateLogic';
import { AnchorFacts, Coverage, Snapshot, SnapshotRef, SnapshotSource } from './projectAnalysisLogic';

const db = prisma as any;

/** Taille maximale des sources envoyées (caractères JSON) et d'un texte. */
export const MAX_SNAPSHOT_CHARS = 160_000;
const MAX_TEXT = 1500;

const SKIP_FILE_CATEGORIES = ['rapport_ia', 'rapport_projet'];

interface Draft { type: string; date: string | null; label: string; path: string; content: unknown; ref: SnapshotRef; priority: number; truncated?: boolean }

function cut(v: string | null | undefined, max = MAX_TEXT): { text: string | null; truncated: boolean } {
  if (v == null) return { text: null, truncated: false };
  const t = String(v).replace(/\r/g, '').trim();
  if (t.length <= max) return { text: t, truncated: false };
  return { text: `${t.slice(0, max)} […]`, truncated: true };
}

const dt = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString().slice(0, 16).replace('T', ' ') : null);

export async function buildSnapshot(projectId: string, opts: { now?: Date; maxChars?: number } = {}): Promise<{ snapshot: Snapshot; state: ProjectState }> {
  const now = opts.now || new Date();
  const maxChars = opts.maxChars ?? MAX_SNAPSHOT_CHARS;
  const input = await loadStateInput(projectId);
  const state = computeProjectState(input, now);
  const p = input.raw.project;

  const [client, team, trucks, followups, remarks, visits, tickets, checklistItems, handoverExtra, taskHours, files, weather] = await Promise.all([
    prisma.client.findUnique({ where: { id: p.clientId }, select: { name: true } }).catch(() => null),
    prisma.projectTeam.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' }, select: { id: true, role: true, isLead: true, phase: true, crewLead: true, user: { select: { firstName: true, lastName: true, role: true } } } }),
    prisma.truck.findMany({ where: { projectId }, orderBy: { loadingDate: 'asc' }, select: { id: true, vehicleType: true, truckNumber: true, loadingDate: true, departureDate: true, arrivalDate: true, status: true, loadingLocation: true, unloadingLocation: true, notes: true } }),
    db.projectFollowup.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' } }).catch(() => []),
    prisma.clientRemark.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' }, select: { id: true, title: true, description: true, zone: true, status: true, priority: true, createdAt: true, resolvedAt: true, visitId: true } }),
    prisma.clientVisit.findMany({ where: { projectId }, orderBy: { visitDate: 'asc' }, select: { id: true, title: true, visitDate: true, notes: true } }),
    prisma.ticket.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' }, select: { id: true, title: true, description: true, status: true, urgency: true, locationOnSite: true, createdAt: true, resolvedAt: true, resolutionNotes: true } }),
    prisma.projectChecklistItem.findMany({
      where: { checklist: { projectId } },
      select: { id: true, categoryName: true, label: true, status: true, critical: true, comment: true, checkedAt: true, checklist: { select: { id: true, phase: true } } },
      orderBy: { sortOrder: 'asc' },
    }),
    prisma.handover.findMany({ where: { projectId }, select: { id: true, scopeOfWork: true } }),
    prisma.dailyReportTaskHours.findMany({ where: { report: { projectId } }, select: { id: true, taskTitle: true, hours: true, workers: true, report: { select: { id: true, reportDate: true } } } }),
    prisma.projectFile.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' }, select: { id: true, fileName: true, category: true, createdAt: true } }),
    prisma.dailyReport.findMany({ where: { projectId }, select: { id: true, weather: true } }),
  ]);
  const weatherOf = new Map(weather.map((w) => [w.id, w.weather]));
  const scopeOf = new Map<string, string | null>(handoverExtra.map((h) => [h.id, h.scopeOfWork]));

  const drafts: Draft[] = [];
  let truncatedTexts = 0;
  const add = (d: Omit<Draft, 'priority'> & { priority?: number }) => { drafts.push({ priority: 9, ...d }); if (d.truncated) truncatedTexts++; };
  const txt = (v: string | null | undefined, max = MAX_TEXT) => { const c = cut(v, max); return c; };

  // ── projet (fiche) ──
  const inst = { du: dayOf(p.installationStart), au: dayOf(p.installationEnd) };
  const dism = p.dismantlingStart ? { du: dayOf(p.dismantlingStart), au: dayOf(p.dismantlingEnd) } : null;
  add({ type: 'project', date: null, label: 'Fiche projet : identité', path: 'projects.name,internal_number,client,city', content: { nom: p.name, numero: p.internalNumber, client: client?.name || 'non renseigné', ville: p.city || 'non renseignée' }, ref: { table: 'projects', rowId: p.id, open: { kind: 'project', id: p.id } }, priority: 0 });
  add({ type: 'project', date: inst.du, label: 'Fiche projet : dates d’installation prévues', path: 'projects.installation_start,installation_end', content: { installation_prevue: inst, nature: 'dates planifiées (pas une exécution)' }, ref: { table: 'projects', rowId: p.id, open: { kind: 'project', id: p.id } }, priority: 0 });
  add({ type: 'project', date: dism?.du || null, label: 'Fiche projet : dates de démontage prévues', path: 'projects.dismantling_start,dismantling_end', content: dism ? { demontage_prevu: dism, nature: 'dates planifiées (pas une exécution)' } : { demontage_prevu: 'non renseigné' }, ref: { table: 'projects', rowId: p.id, open: { kind: 'project', id: p.id } }, priority: 0 });
  add({ type: 'project', date: null, label: 'Fiche projet : ouvriers prévus', path: 'projects.workers_count', content: { ouvriers_prevus: p.workersCount || 'non renseigné', nature: 'prévision saisie sur la fiche' }, ref: { table: 'projects', rowId: p.id, open: { kind: 'project', id: p.id } }, priority: 0 });
  add({ type: 'project', date: null, label: 'Fiche projet : statut VEM', path: 'projects.status', content: { statut: state.legacyStatus.label, nature: 'statut choisi à la main dans VEM, ne prouve pas que tous les volets sont clôturés' }, ref: { table: 'projects', rowId: p.id, open: { kind: 'project', id: p.id } }, priority: 0 });
  for (const [field, col, label] of [['scope', 'scope', 'notes globales'], ['description', 'description', 'description'], ['specialInstructions', 'special_instructions', 'instructions particulières'], ['installNotes', 'install_notes', 'notes d’installation'], ['dismantleNotes', 'dismantle_notes', 'notes de démontage']] as const) {
    const c = txt(p[field]);
    if (c.text) add({ type: 'project_note', date: null, label: `Fiche projet : ${label}`, path: `projects.${col}`, content: c.text, truncated: c.truncated, ref: { table: 'projects', rowId: p.id, open: { kind: 'project', id: p.id } }, priority: 1 });
  }
  if (input.project.closure) {
    const cl = input.project.closure;
    add({ type: 'project', date: dayOf(cl.closedAt || null), label: 'Fiche projet : clôture', path: 'projects.closure', content: { documents_requis_choisis: cl.required || {}, demontage_confirme: cl.dismantlingDone ? { le: dayOf(cl.dismantlingDone.at), par: cl.dismantlingDone.byName || null, note: cl.dismantlingDone.note || null } : null, cloture_documentaire_le: dayOf(cl.closedAt || null), par: cl.closedByName || null }, ref: { table: 'projects', rowId: p.id, open: { kind: 'project', id: p.id } }, priority: 0 });
  }

  // ── indicateurs calculés par VEM (explicites, jamais une source primaire) ──
  const comp = (key: string, label: string, content: unknown) => add({ type: 'computed', date: null, label: `Indicateur VEM : ${label}`, path: `vem.calcul.${key}`, content, ref: { table: 'computed', rowId: null, open: { kind: 'project', id: p.id } }, priority: 0 });
  comp('taches', 'tâches', { valeur: state.work.tasks.label, regle: state.work.tasks.basis, detail: state.work.tasks.detail || null, total: state.work.tasks.total, terminees: state.work.tasks.done });
  for (const c of state.work.checklists) comp(`checklist.${c.phase}`, `check-list ${c.label.toLowerCase()}`, { valeur: c.indicator.label, regle: c.indicator.basis, detail: c.indicator.detail || null, points: c.total, ok: c.ok, na: c.na, partiels: c.partial, non_faits: c.nok, a_traiter: c.pending, closed: c.closed, total: c.total, validee_le: c.validatedAt });
  if (!state.work.checklists.length) comp('checklist', 'check-list', { valeur: 'Aucune check-list configurée sur ce projet' });
  comp('reception', 'réception', { valeur: state.reception.label, regle: state.reception.basis, detail: state.reception.detail || null });
  comp('maintenance', 'tickets et mentions des journaux', { valeur: state.maintenance.label, detail: state.maintenance.detail || null, tickets: state.maintenance.ticketsTotal, mentions_journaux: state.maintenance.signals.length, regle: 'mentions repérées par mots-clés : à relire, ce ne sont pas des conclusions' });
  comp('demontage', 'démontage', { valeur: state.dismantling.label, regle: state.dismantling.basis, detail: state.dismantling.detail || null });
  comp('effectifs', 'effectifs', { prevu: state.staffing.planned.label, equipe_nommee: state.staffing.named.label, presents_journaux: state.staffing.present.label, comparaison: state.staffing.comparison.label, detail: state.staffing.comparison.detail || null });
  comp('cloture', 'clôture documentaire', { valeur: state.closure.label, documents: state.closure.requirements.map((r) => ({ document: r.label, requis: r.required, etat: r.state, detail: r.detail })) });
  comp('financier', 'suivi financier', { valeur: state.financial.label, detail: state.financial.detail });

  // ── équipe (noms et fonctions ; ni téléphone ni e-mail) ──
  for (const m of team) {
    add({ type: 'team_member', date: null, label: `Équipe : ${m.user?.firstName || ''} ${m.user?.lastName || ''}`.trim(), path: 'project_team.role', content: { nom: `${m.user?.firstName || ''} ${m.user?.lastName || ''}`.trim(), fonction_projet: m.role, role_vem: m.user?.role || null, phase: m.phase, responsable: m.isLead || undefined, chef_equipe: m.crewLead || undefined }, ref: { table: 'project_team', rowId: m.id, open: { kind: 'team' } }, priority: 3 });
  }

  // ── logistique ──
  for (const t of trucks) {
    const n = txt(t.notes, 600);
    add({ type: 'truck', date: dayOf(t.loadingDate || t.departureDate || t.arrivalDate), label: `Logistique : ${t.vehicleType || 'véhicule'} ${t.truckNumber || ''}`.trim(), path: 'trucks.*', content: { type: t.vehicleType, numero: t.truckNumber, chargement_prevu: dt(t.loadingDate), depart_prevu: dt(t.departureDate), arrivee_prevue: dt(t.arrivalDate), statut: t.status, lieu_chargement: t.loadingLocation, lieu_dechargement: t.unloadingLocation, notes: n.text }, truncated: n.truncated, ref: { table: 'trucks', rowId: t.id, open: { kind: 'truck', id: t.id } }, priority: 3 });
  }

  // ── journaux ──
  const days = input.dailyReports.map((r) => dayOf(r.reportDate) || '').sort();
  const lastDays = new Set(days.slice(-3));
  for (const r of input.dailyReports) {
    const date = dayOf(r.reportDate);
    const g = txt(r.generalNotes);
    const keep = r.phase === 'dismantling' || lastDays.has(date || '') ? 0 : 5;
    add({ type: 'daily_report', date, label: `Journal du ${frDay(date)}`, path: 'daily_reports.*', content: { date, phase: r.phase || 'non précisée', ouvriers_presents: r.workersPresent || 'non renseigné', meteo: weatherOf.get(r.id) || null, notes_generales: g.text }, truncated: g.truncated, ref: { table: 'daily_reports', rowId: r.id, open: { kind: 'daily', id: r.id } }, priority: keep });
    for (const e of r.entries) {
      const c = txt(e.text);
      add({ type: 'daily_entry', date, label: `Journal du ${frDay(date)}${e.time ? ` à ${e.time}` : ''}`, path: 'daily_report_entries.description', content: { heure: e.time || null, texte: c.text }, truncated: c.truncated, ref: { table: 'daily_report_entries', rowId: e.id, open: { kind: 'daily', id: r.id } }, priority: keep });
    }
  }
  for (const th of taskHours) {
    add({ type: 'task_hours', date: dayOf(th.report.reportDate), label: `Heures saisies : ${th.taskTitle}`, path: 'daily_report_task_hours.*', content: { tache: th.taskTitle, heures: th.hours, hommes: th.workers }, ref: { table: 'daily_report_task_hours', rowId: th.id, open: { kind: 'daily', id: th.report.id } }, priority: 7 });
  }
  for (const ts of input.timesheets || []) {
    add({ type: 'timesheet', date: ts.date, label: `Feuille de temps VEM Chantier du ${frDay(ts.date)}`, path: 'site_timesheets.present,status', content: { date: ts.date, statut: ts.status, presents: ts.present }, ref: { table: 'site_timesheets', rowId: null, open: { kind: 'timesheet' } }, priority: 6 });
  }

  // ── check-lists : résumé par phase + points non OK ou commentés ──
  for (const it of checklistItems) {
    if (it.status === 'ok' && !it.comment) continue;
    const c = txt(it.comment, 600);
    add({ type: 'checklist_item', date: dayOf(it.checkedAt), label: `Check-list ${it.checklist.phase} : ${it.label}`, path: 'project_checklist_items.status,comment', content: { phase: it.checklist.phase, categorie: it.categoryName, point: it.label, statut: it.status, critique: it.critical || undefined, commentaire: c.text }, truncated: c.truncated, ref: { table: 'project_checklist_items', rowId: it.id, open: { kind: 'checklist', id: it.checklist.id, phase: it.checklist.phase } }, priority: it.checklist.phase === 'dismantling' ? 0 : 4 });
  }

  // ── réceptions (jamais retirées) ──
  for (const h of input.handovers) {
    const hs = state.reception.handovers.find((x) => x.id === h.id);
    const notes = txt(h.generalNotes);
    const scope = txt(scopeOf.get(h.id), 600);
    add({ type: 'handover', date: dayOf(h.createdAt), label: `Fiche de réception du ${frDay(dayOf(h.createdAt))}`, path: 'handovers.*', content: { date: dayOf(h.createdAt), type: hs?.kindLabel || 'Type non précisé', nom_indique: h.clientName || null, statut: hs?.indicator.label || h.status, client_signe_le: dayOf(h.clientSignedAt), viewbox_signe_le: dayOf(h.managerSignedAt), lien_de_signature_envoye: !!h.signatureLinkSent, exigence: hs?.requirement || null, remarques_generales: notes.text, perimetre: scope.text }, truncated: notes.truncated || scope.truncated, ref: { table: 'handovers', rowId: h.id, open: { kind: 'handover', id: h.id } }, priority: 0 });
    for (const it of h.items) {
      const c = txt(it.comment, 600);
      add({ type: 'handover_item', date: dayOf(h.createdAt), label: `Réception du ${frDay(dayOf(h.createdAt))} : ${it.zoneName}`, path: 'handover_items.status,comment', content: { zone: it.zoneName, statut: it.status, commentaire: c.text }, truncated: c.truncated, ref: { table: 'handover_items', rowId: it.id, open: { kind: 'handover', id: h.id } }, priority: 0 });
    }
  }

  // ── tickets, visites et remarques client ──
  for (const t of tickets) {
    const d = txt(t.description, 800), r = txt(t.resolutionNotes, 600);
    add({ type: 'ticket', date: dayOf(t.createdAt), label: `Ticket : ${t.title}`, path: 'tickets.*', content: { titre: t.title, description: d.text, statut: t.status, urgence: t.urgency, lieu: t.locationOnSite, cree_le: dayOf(t.createdAt), resolu_le: dayOf(t.resolvedAt), resolution: r.text }, truncated: d.truncated || r.truncated, ref: { table: 'tickets', rowId: t.id, open: { kind: 'ticket', id: t.id } }, priority: 1 });
  }
  for (const v of visits) {
    const n = txt(v.notes);
    add({ type: 'client_visit', date: dayOf(v.visitDate), label: `Visite client : ${v.title}`, path: 'client_visits.*', content: { titre: v.title, date: dayOf(v.visitDate), notes: n.text }, truncated: n.truncated, ref: { table: 'client_visits', rowId: v.id, open: { kind: 'remark' } }, priority: 1 });
  }
  for (const r of remarks) {
    const d = txt(r.description, 800);
    add({ type: 'client_remark', date: dayOf(r.createdAt), label: `Remarque client : ${r.title}`, path: 'client_remarks.*', content: { titre: r.title, description: d.text, zone: r.zone, statut: r.status, priorite: r.priority, cree_le: dayOf(r.createdAt), resolu_le: dayOf(r.resolvedAt) }, truncated: d.truncated, ref: { table: 'client_remarks', rowId: r.id, open: { kind: 'remark', id: r.id } }, priority: 1 });
  }

  // ── suivi du chantier (écarts, livraisons, levage, réserves…) ──
  for (const f of followups as any[]) {
    const d = txt(f.description, 800);
    add({ type: 'followup', date: dayOf(f.plannedAt || f.actualAt || f.createdAt), label: `Suivi : ${f.title}`, path: 'project_followups.*', content: { type: f.kind, titre: f.title, description: d.text, statut: f.status, prevu: dt(f.plannedAt), reel: dt(f.actualAt), motif: f.reason || null, responsable: f.ownerName || null, echeance: dayOf(f.dueDate), preuve: f.proofNote || f.proofUrl ? 'oui' : 'non', origine: f.origin, details: f.details || null }, truncated: d.truncated, ref: { table: 'project_followups', rowId: f.id, open: { kind: 'followup', id: f.id } }, priority: 1 });
  }

  // ── fichiers : noms seulement (le contenu n'est pas lu) ; anciens rapports IA exclus ──
  const docFiles = files.filter((f) => !SKIP_FILE_CATEGORIES.includes(f.category || ''));
  if (docFiles.length) {
    add({ type: 'files', date: null, label: 'Fichiers du projet (noms)', path: 'project_files.file_name,category', content: docFiles.slice(0, 120).map((f) => ({ nom: f.fileName, categorie: f.category, le: dayOf(f.createdAt) })), ref: { table: 'project_files', rowId: null, open: { kind: 'file' } }, priority: 8 });
  }

  // ── volume : exclusions par priorité décroissante (9 → 1), jamais la priorité 0 ──
  const excluded: Coverage['excluded'] = [];
  const size = () => drafts.reduce((n, d) => n + JSON.stringify(d.content).length + d.label.length + 60, 0);
  let total = size();
  for (const prio of [9, 8, 7, 6, 5, 4, 3, 2, 1]) {
    if (total <= maxChars) break;
    // les plus anciennes d'abord
    const cand = drafts.filter((d) => d.priority === prio).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    for (const d of cand) {
      if (total <= maxChars) break;
      drafts.splice(drafts.indexOf(d), 1);
      total -= JSON.stringify(d.content).length + d.label.length + 60;
      excluded.push({ type: d.type, label: d.label, reason: 'volume trop important (éléments les plus anciens ou les moins utiles exclus en premier)' });
    }
  }

  const sources: SnapshotSource[] = [];
  const refs: Record<string, SnapshotRef> = {};
  drafts.forEach((d, i) => {
    const id = `S${i + 1}`;
    sources.push({ id, type: d.type, date: d.date, label: d.label, path: d.path, content: d.content, ...(d.truncated ? { truncated: true } : {}) });
    refs[id] = d.ref;
  });
  const byType: Coverage['byType'] = {};
  for (const s of sources) (byType[s.type] ||= { included: 0, excluded: 0 }).included++;
  for (const e of excluded) (byType[e.type] ||= { included: 0, excluded: 0 }).excluded++;

  const coverage: Coverage = {
    periods: {
      installation: inst.du ? `${inst.du} → ${inst.au}` : null,
      dismantling: dism?.du ? `${dism.du} → ${dism.au}` : null,
    },
    dailyDays: [...new Set(sources.filter((s) => s.type === 'daily_report').map((s) => s.date || ''))].filter(Boolean).sort(),
    byType,
    excluded,
    truncatedTexts,
    notIncluded: [
      'Résumés et rapports IA déjà produits (texte dérivé : jamais une preuve)',
      'Numéros de téléphone et adresses e-mail',
      'Contenu des fichiers et des photos (seulement les noms de fichiers)',
      'Données financières (non suivies dans VEM)',
    ],
    chars: total,
  };

  const facts: AnchorFacts = {
    financialAvailable: false,
    clientReceptionSigned: state.reception.state === 'signed' || state.reception.state === 'signed_with_reserves',
    dismantlingDone: state.dismantling.state === 'done_checked' || state.dismantling.state === 'done_confirmed',
    ticketsTotal: state.maintenance.ticketsTotal,
    journalMentions: state.maintenance.signals.length,
  };

  return {
    snapshot: { generatedAt: now.toISOString(), project: { id: p.id, name: p.name, internalNumber: p.internalNumber }, sources, refs, coverage, facts },
    state,
  };
}
