// src/services/projectStateLogic.ts — logique pure (aucun import base de données : testée dans tests/projectState.test.ts)
//
// État d'un projet par VOLET, chacun calculé sur des données nommées (A. Pinchart 01.12.2026, rapport « Xiaomi Hangar Y
// Paris 2026 » : 100 % d'avancement + statut « completed » alors que les réceptions étaient en brouillon, 0/0 tâches,
// 8 ouvriers sur la fiche et 7 dans les journaux, démontage daté mais non documenté) :
//   travaux (tâches ≠ check-list : deux ensembles, deux dénominateurs), réception (fiche client / interne), maintenance
//   (tickets + mentions des journaux), démontage (date ≠ réalisation), effectifs (prévu ≠ nommé ≠ présent),
//   clôture documentaire (documents requis), financier (absent de VEM).
// Règles : une liste vide n'est jamais une réussite (« Aucune tâche renseignée »), une donnée absente = « Non renseigné »,
// un contrôle absent = « Non vérifié », un écart de périmètre n'est pas une erreur, l'absence de ticket ne prouve rien,
// le statut historique « completed » reste affiché tel quel mais ne vaut pas clôture.

export type Tone = 'ok' | 'pending' | 'missing' | 'none' | 'na' | 'warn';

export interface Indicator {
  /** état machine (dépend du volet) */
  state: string;
  tone: Tone;
  /** libellé court affiché (« 2 fiches en brouillon ») */
  label: string;
  /** phrase d'explication : sur quelles données, quelle règle */
  detail?: string;
  /** base de calcul (« check-list de montage : points OK ou N.A. / points configurés ») */
  basis?: string;
}

// ─── entrées (données brutes déjà lues en base) ───────────────────────────────

export interface ClosureRequired {
  checklist?: boolean;
  clientReception?: boolean;
  reserves?: boolean;
  dailyReports?: boolean;
  dismantling?: boolean;
}

export interface ClosureData {
  required?: ClosureRequired;
  dismantlingDone?: { at: string; by?: string | null; byName?: string | null; note?: string | null } | null;
  closedAt?: string | null;
  closedBy?: string | null;
  closedByName?: string | null;
  note?: string | null;
  history?: Array<Record<string, unknown>>;
}

export interface StateInput {
  project: {
    id: string;
    name: string;
    internalNumber: string;
    status: string;
    installationStart: Date | string | null;
    installationEnd: Date | string | null;
    dismantlingStart: Date | string | null;
    dismantlingEnd: Date | string | null;
    workersCount: number | null;
    closure: ClosureData | null;
  };
  tasks: Array<{ status: string; taskDate?: Date | string | null }>;
  checklists: Array<{ phase: string; validatedAt?: Date | string | null; items: Array<{ status: string; critical?: boolean }> }>;
  handovers: Array<{
    id: string;
    kind?: string | null;
    status: string;
    clientName?: string | null;
    createdAt: Date | string;
    clientSignedAt?: Date | string | null;
    managerSignedAt?: Date | string | null;
    signatureLinkSent?: boolean;
    generalNotes?: string | null;
    items: Array<{ id: string; zoneName: string; status: string; comment?: string | null }>;
  }>;
  dailyReports: Array<{
    id: string;
    reportDate: Date | string;
    phase?: string | null;
    workersPresent: number | null;
    generalNotes?: string | null;
    entries: Array<{ id: string; time?: string | null; text: string }>;
  }>;
  tickets: Array<{ status: string; urgency?: string | null }>;
  remarks: Array<{ status: string }>;
  team: Array<{ role: string; userRole?: string | null; isLead?: boolean; phase?: string | null }>;
  timesheets?: Array<{ date: string; status: string; present: number }>;
  followups: Array<{ id: string; kind: string; status: string; dueDate?: Date | string | null; sourceType?: string | null; sourceId?: string | null; proofNote?: string | null; proofUrl?: string | null }>;
}

// ─── sortie ───────────────────────────────────────────────────────────────────

export interface PhaseChecklist {
  phase: string;
  label: string;
  total: number;
  ok: number;
  na: number;
  partial: number;
  nok: number;
  pending: number;
  closed: number;
  /** % de points clos (OK ou N.A.) ; null si aucun point */
  percent: number | null;
  validatedAt: string | null;
  indicator: Indicator;
}

export interface HandoverState {
  id: string;
  kind: 'client' | 'internal' | 'unspecified';
  kindLabel: string;
  date: string;
  name: string | null;
  signedClient: boolean;
  signedManager: boolean;
  /** exigences de ce type de fiche remplies */
  complete: boolean;
  requirement: string;
  reserves: Array<{ itemId: string; zone: string; status: string; comment: string | null; followupId: string | null; lifted: boolean }>;
  indicator: Indicator;
}

export interface JournalSignal {
  category: string;
  categoryLabel: string;
  reportId: string;
  entryId: string | null;
  date: string;
  time: string | null;
  excerpt: string;
}

export interface ClosureRequirement {
  key: keyof ClosureRequired;
  label: string;
  required: boolean;
  /** valeur par défaut (sans choix enregistré) */
  defaultRequired: boolean;
  state: 'ok' | 'pending' | 'missing' | 'not_required';
  detail: string;
}

export interface ProjectState {
  computedAt: string;
  legacyStatus: { status: string; label: string; note: string | null };
  work: {
    headline: Indicator;
    tasks: Indicator & { total: number; done: number; cancelled: number; open: number; overdue: number };
    checklists: PhaseChecklist[];
  };
  reception: Indicator & { handovers: HandoverState[]; openClientRemarks: number; reservesTotal: number; reservesLifted: number };
  maintenance: Indicator & { ticketsTotal: number; ticketsOpen: number; signals: JournalSignal[] };
  dismantling: Indicator & { evidence: string[]; dailyDays: string[] };
  staffing: {
    planned: Indicator & { value: number | null };
    named: Indicator & { value: number; roles: Array<{ role: string; count: number }> };
    present: Indicator & { days: number; min: number | null; max: number | null; byDay: Array<{ date: string; phase: string | null; workers: number }> };
    comparison: Indicator;
  };
  closure: Indicator & { requirements: ClosureRequirement[]; complete: boolean; closedAt: string | null; closedByName: string | null };
  financial: Indicator;
  followups: { open: number; overdue: number; byKind: Record<string, { open: number; done: number }> };
  /** limites des données, pour le rapport (« Non renseigné », « Non vérifié ») */
  limitations: string[];
}

// ─── outils ───────────────────────────────────────────────────────────────────

const TZ = 'Europe/Brussels';

/** Jour civil à Bruxelles 'YYYY-MM-DD' (null si date absente / illisible). */
export function dayOf(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('fr-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** 'YYYY-MM-DD' → '12/11/2026' */
export function frDay(day: string | null): string {
  if (!day) return '—';
  const [y, m, d] = day.split('-');
  return `${d}/${m}/${y}`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

export const PROJECT_STATUS_LABELS: Record<string, string> = {
  draft: 'Brouillon', confirmed: 'Confirmé', quote_to_validate: 'Devis à valider', quote_validated: 'Devis validé',
  in_preparation: 'En préparation', loading: 'Chargement', on_site: 'Sur site', installation: 'En installation',
  handover: 'Handover', handover_ok: 'Handover OK', dismantling: 'Démontage', completed: 'Terminé', cancelled: 'Annulé',
};

export const PHASE_LABELS: Record<string, string> = {
  preparation: 'Préparation', installation: 'Montage', dismantling: 'Démontage',
};

export const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin', project_manager: 'Chef de projet', site_manager: 'Site manager', technical_manager: 'Technical manager',
  engineer: 'Ingénieur', worker: 'Ouvrier', client: 'Client', warehouse: 'Entrepôt', sales_engineer: 'Sales engineer', installer: 'Installateur',
};

export const HANDOVER_KIND_LABELS: Record<HandoverState['kind'], string> = {
  client: 'Réception client',
  internal: 'Réception interne',
  unspecified: 'Type non précisé',
};

/** Type d'une fiche de réception : la colonne `kind`, sinon « non précisé » (anciennes fiches : jamais deviné). */
export function handoverKind(kind: string | null | undefined): HandoverState['kind'] {
  return kind === 'client' || kind === 'internal' ? kind : 'unspecified';
}

/**
 * Exigences d'une fiche selon son type (pas deux signatures client imposées à des fiches de types différents) :
 *   client (et non précisé, traité comme une réception client possible) = signature client + signature Viewbox ;
 *   interne = validation (signature) du site manager / Viewbox seulement.
 */
export function handoverRequirement(h: StateInput['handovers'][number]): { complete: boolean; requirement: string; signedClient: boolean; signedManager: boolean } {
  const kind = handoverKind(h.kind);
  const signedClient = !!h.clientSignedAt;
  const signedManager = !!h.managerSignedAt;
  if (kind === 'internal') {
    return { complete: signedManager, requirement: 'Signature Viewbox (site manager)', signedClient, signedManager };
  }
  return { complete: signedClient && signedManager, requirement: 'Signature client + signature Viewbox', signedClient, signedManager };
}

// ─── mentions des journaux (mots-clés, à relire : jamais une conclusion) ──────

interface SignalRule { category: string; label: string; re: RegExp }

/** Mots repérés dans les journaux : FR / EN / NL. Une mention n'est pas une conclusion : elle est montrée à relire. */
/** Expression « mot entier » qui tient compte des lettres accentuées (\b de JavaScript ne les voit pas). */
const words = (src: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${src})(?![\\p{L}\\p{N}])`, 'iu');

export const SIGNAL_RULES: SignalRule[] = [
  { category: 'leak', label: 'Étanchéité / fuite', re: words('fuit\\p{L}*|fuites?|infiltr\\p{L}*|goutt\\p{L}*|roof ?tape|leak\\p{L}*|lek\\p{L}*|étanch\\p{L}*') },
  { category: 'logistics', label: 'Logistique / accès', re: words('attend\\p{L}*|attentes?|wait\\p{L}*|wacht\\p{L}*|encombr\\p{L}*|bouchons?|accès (difficile|bloqué|encombré)|retards? (de |du |des )?(livraison|camion)s?|camions? (en )?retard|livraisons? (en )?retard') },
  { category: 'lifting', label: 'Levage', re: words('(grues?|cranes?|kraan|nacelles?|manitou)[^.!?\\n]{0,80}(part\\p{L}*|quitt\\p{L}*|retard\\p{L}*|prolong\\p{L}*|jusqu[\'’]?à|until|tard|supplément\\p{L}*|panne)') },
  { category: 'weather', label: 'Météo / humidité', re: words('gel|gelée?s?|givr\\p{L}*|humid\\p{L}*|condensation|pluie|pluvieu\\p{L}*|neige|vent fort|tempête|frost|rain\\p{L}*|regen|vorst') },
  { category: 'adaptation', label: 'Adaptation sur place', re: words('adapt\\p{L}*|recoup\\p{L}*|retouch\\p{L}*|ajust\\p{L}*|modifi\\p{L}* sur (place|site)|tests? (de |du |des )?(bardage|tension|bâche)\\p{L}*|on site adjust\\p{L}*') },
  { category: 'client', label: 'Demande / décision client', re: words('(à la |a la )?demande (du |de la |de l[\'’])?client\\p{L}*|clientes?|client requests?|odeurs?|smell') },
  { category: 'stop', label: 'Arrêt / problème signalé', re: words('arrêt\\p{L}*|stopp\\p{L}*|bloqu\\p{L}*|problèmes?|soucis?|manqu\\p{L}*|cass\\p{L}*|endommag\\p{L}*|dégâts?|damag\\p{L}*|broken|missing|defect\\p{L}*') },
];

function excerpt(text: string, idx: number, len = 170): string {
  const start = Math.max(0, idx - 60);
  const s = text.slice(start, start + len).replace(/\s+/g, ' ').trim();
  return (start > 0 ? '… ' : '') + s + (start + len < text.length ? ' …' : '');
}

/** Mentions de difficultés dans les journaux (une par entrée et par catégorie, au plus `max`). */
export function journalSignals(reports: StateInput['dailyReports'], max = 60): JournalSignal[] {
  const out: JournalSignal[] = [];
  const sorted = [...reports].sort((a, b) => String(dayOf(a.reportDate)).localeCompare(String(dayOf(b.reportDate))));
  for (const r of sorted) {
    const date = dayOf(r.reportDate) || '';
    const texts: Array<{ entryId: string | null; time: string | null; text: string }> = [
      ...r.entries.map((e) => ({ entryId: e.id, time: e.time || null, text: e.text || '' })),
      ...(r.generalNotes ? [{ entryId: null, time: null, text: r.generalNotes }] : []),
    ];
    for (const t of texts) {
      for (const rule of SIGNAL_RULES) {
        const m = rule.re.exec(t.text);
        if (!m) continue;
        out.push({ category: rule.category, categoryLabel: rule.label, reportId: r.id, entryId: t.entryId, date, time: t.time, excerpt: excerpt(t.text, m.index) });
        if (out.length >= max) return out;
      }
    }
  }
  return out;
}

// ─── volets ───────────────────────────────────────────────────────────────────

function tasksIndicator(tasks: StateInput['tasks'], today: string): ProjectState['work']['tasks'] {
  const total = tasks.length;
  const cancelled = tasks.filter((t) => t.status === 'cancelled').length;
  const done = tasks.filter((t) => t.status === 'done').length;
  const open = total - cancelled - done;
  const overdue = tasks.filter((t) => t.status !== 'done' && t.status !== 'cancelled' && t.taskDate && (dayOf(t.taskDate) || '') < today).length;
  const counted = total - cancelled;
  if (total === 0) {
    return {
      state: 'none', tone: 'none', label: 'Aucune tâche renseignée',
      detail: 'Aucune tâche n’est enregistrée dans l’onglet Tâches de ce projet : aucun avancement n’est calculé sur les tâches (ce n’est ni 0 % ni 100 %).',
      basis: 'Tâches du projet (onglet Tâches)', total, done, cancelled, open, overdue,
    };
  }
  if (counted === 0) {
    return { state: 'all_cancelled', tone: 'na', label: `${plural(cancelled, 'tâche annulée', 'tâches annulées')}, aucune à faire`, basis: 'Tâches du projet, annulées exclues', total, done, cancelled, open, overdue };
  }
  return {
    state: done === counted ? 'done' : 'in_progress',
    tone: done === counted ? 'ok' : 'pending',
    label: `${done} / ${counted} tâches terminées`,
    detail: `${open} à faire ou en cours${overdue ? `, dont ${overdue} dont la date est passée` : ''}${cancelled ? ` ; ${cancelled} annulée(s) non comptée(s)` : ''}.`,
    basis: 'Tâches du projet : terminées / tâches non annulées',
    total, done, cancelled, open, overdue,
  };
}

function checklistStates(lists: StateInput['checklists']): PhaseChecklist[] {
  const order = ['preparation', 'installation', 'dismantling'];
  return lists
    .map((cl) => {
      const c = (st: string) => cl.items.filter((i) => i.status === st).length;
      const total = cl.items.length;
      const ok = c('ok'), na = c('na'), partial = c('partial'), nok = c('nok');
      const pending = total - ok - na - partial - nok;
      const closed = ok + na;
      const percent = total ? Math.round((closed / total) * 100) : null;
      const validatedAt = dayOf(cl.validatedAt || null);
      const label = PHASE_LABELS[cl.phase] || cl.phase;
      let indicator: Indicator;
      if (!total) indicator = { state: 'empty', tone: 'none', label: 'Check-list configurée sans point', basis: `Check-list ${label.toLowerCase()}` };
      else {
        const parts = [`${ok} OK`, na ? `${na} N.A.` : '', partial ? `${partial} partiel(s)` : '', nok ? `${nok} non fait(s)` : '', pending ? `${pending} à traiter` : ''].filter(Boolean);
        indicator = {
          state: closed === total ? (validatedAt ? 'validated' : 'closed') : 'in_progress',
          tone: closed === total ? 'ok' : nok ? 'warn' : 'pending',
          label: `${closed} / ${total} points clos (${percent} %)`,
          detail: `${parts.join(', ')}.${validatedAt ? ` Check-list validée le ${frDay(validatedAt)}.` : closed === total ? ' Tous les points sont clos, check-list non validée.' : ''}${na ? ` Les ${na} points N.A. comptent comme clos.` : ''}`,
          basis: `Check-list ${label.toLowerCase()} : points OK ou N.A. / points configurés`,
        };
      }
      return { phase: cl.phase, label, total, ok, na, partial, nok, pending, closed, percent, validatedAt, indicator };
    })
    .sort((a, b) => order.indexOf(a.phase) - order.indexOf(b.phase));
}

function handoverStates(input: StateInput): HandoverState[] {
  const followBySource = new Map<string, StateInput['followups'][number]>();
  for (const f of input.followups) if (f.kind === 'reserve' && f.sourceType === 'handover_item' && f.sourceId) followBySource.set(f.sourceId, f);
  return [...input.handovers]
    .sort((a, b) => String(dayOf(a.createdAt)).localeCompare(String(dayOf(b.createdAt))))
    .map((h) => {
      const kind = handoverKind(h.kind);
      const req = handoverRequirement(h);
      const reserves = h.items
        .filter((it) => it.status !== 'ok' && it.status !== 'na')
        .map((it) => {
          const f = followBySource.get(it.id) || null;
          return {
            itemId: it.id, zone: it.zoneName, status: it.status, comment: it.comment || null,
            followupId: f?.id || null,
            lifted: !!f && f.status === 'done' && !!(f.proofNote || f.proofUrl),
          };
        });
      const sigs = [req.signedClient ? 'client signé' : kind !== 'internal' ? 'client non signé' : '', req.signedManager ? 'Viewbox signé' : 'Viewbox non signé'].filter(Boolean).join(', ');
      let indicator: Indicator;
      if (req.complete) indicator = { state: 'signed', tone: 'ok', label: 'Signée', detail: `${sigs}.` };
      else if (req.signedClient || req.signedManager || h.signatureLinkSent) indicator = { state: 'awaiting_signature', tone: 'pending', label: 'En attente de signature', detail: `${sigs}${h.signatureLinkSent ? ', lien de signature envoyé' : ''}.` };
      else indicator = { state: 'draft', tone: 'pending', label: 'Brouillon', detail: 'Aucune signature.' };
      return {
        id: h.id, kind, kindLabel: HANDOVER_KIND_LABELS[kind], date: dayOf(h.createdAt) || '', name: h.clientName || null,
        signedClient: req.signedClient, signedManager: req.signedManager, complete: req.complete, requirement: req.requirement,
        reserves, indicator,
      };
    });
}

function receptionIndicator(input: StateInput, handovers: HandoverState[], today: string): ProjectState['reception'] {
  const openClientRemarks = input.remarks.filter((r) => r.status !== 'resolved' && r.status !== 'archived').length;
  const reserves = handovers.flatMap((h) => h.reserves);
  const reservesTotal = reserves.length;
  const reservesLifted = reserves.filter((r) => r.lifted).length;
  const base = { handovers, openClientRemarks, reservesTotal, reservesLifted };
  const clientLike = handovers.filter((h) => h.kind !== 'internal');
  const internal = handovers.filter((h) => h.kind === 'internal');
  const installEnd = dayOf(input.project.installationEnd);
  const remarksTxt = openClientRemarks ? ` ${plural(openClientRemarks, 'remarque de visite client ouverte', 'remarques de visite client ouvertes')}.` : '';
  const reservesTxt = reservesTotal ? ` ${plural(reservesTotal, 'réserve', 'réserves')} (zones non OK), ${reservesLifted} levée(s) avec preuve.` : '';
  const unspecified = clientLike.filter((h) => h.kind === 'unspecified').length;
  const unspecTxt = unspecified ? ` Type non précisé sur ${plural(unspecified, 'fiche', 'fiches')} : à préciser (client ou interne).` : '';
  const internalTxt = internal.length ? ` Réception interne : ${internal.filter((h) => h.complete).length} / ${internal.length} validée(s).` : '';

  if (!handovers.length) {
    const due = installEnd && installEnd < today;
    return {
      ...base, state: due ? 'missing' : 'not_started', tone: due ? 'missing' : 'none',
      label: due ? 'Aucune fiche de réception' : 'Pas encore de fiche de réception',
      detail: `${due ? 'La fin d’installation prévue est passée et aucune fiche de réception n’est enregistrée.' : 'Aucune fiche de réception enregistrée.'}${remarksTxt}`,
      basis: 'Fiches Handover du projet',
    };
  }
  if (!clientLike.length) {
    return {
      ...base, state: 'internal_only', tone: 'pending', label: 'Réception interne seulement',
      detail: `Aucune fiche de réception client.${internalTxt}${reservesTxt}${remarksTxt}`,
      basis: 'Fiches Handover : type « client » ou non précisé, signature client + Viewbox',
    };
  }
  const signed = clientLike.filter((h) => h.complete);
  if (signed.length) {
    const tone: Tone = reservesTotal > reservesLifted || openClientRemarks ? 'warn' : 'ok';
    return {
      ...base, state: reservesTotal > reservesLifted ? 'signed_with_reserves' : 'signed', tone,
      label: reservesTotal > reservesLifted ? 'Signée avec réserves' : 'Réception client signée',
      detail: `${plural(signed.length, 'fiche signée', 'fiches signées')} (client + Viewbox) sur ${clientLike.length}.${reservesTxt}${remarksTxt}${internalTxt}`,
      basis: 'Fiches Handover : type « client » ou non précisé, signature client + Viewbox',
    };
  }
  const drafts = clientLike.filter((h) => h.indicator.state === 'draft').length;
  const awaiting = clientLike.length - drafts;
  const parts = [drafts ? plural(drafts, 'fiche en brouillon', 'fiches en brouillon') : '', awaiting ? `${awaiting} en attente de signature` : ''].filter(Boolean).join(', ');
  return {
    ...base, state: awaiting ? 'awaiting_signature' : 'draft', tone: 'pending',
    label: `En attente : ${parts}`,
    detail: `Aucune fiche de réception signée (client + Viewbox).${unspecTxt}${reservesTxt}${remarksTxt}${internalTxt}`,
    basis: 'Fiches Handover : type « client » ou non précisé, signature client + Viewbox',
  };
}

function dismantlingIndicator(input: StateInput, checklists: PhaseChecklist[], today: string): ProjectState['dismantling'] {
  const p = input.project;
  const start = dayOf(p.dismantlingStart), end = dayOf(p.dismantlingEnd) || start;
  const dailyDays = [...new Set(input.dailyReports.filter((r) => r.phase === 'dismantling').map((r) => dayOf(r.reportDate) || ''))].filter(Boolean).sort();
  const cl = checklists.find((c) => c.phase === 'dismantling') || null;
  const confirm = p.closure?.dismantlingDone || null;
  const evidence: string[] = [];
  if (dailyDays.length) evidence.push(`${plural(dailyDays.length, 'journal de démontage', 'journaux de démontage')} (${dailyDays.map(frDay).join(', ')})`);
  if (cl) evidence.push(`check-list démontage : ${cl.indicator.label}${cl.validatedAt ? `, validée le ${frDay(cl.validatedAt)}` : ''}`);
  if (confirm) evidence.push(`fin du démontage confirmée le ${frDay(dayOf(confirm.at))}${confirm.byName ? ` par ${confirm.byName}` : ''}`);
  const dates = start ? `${frDay(start)}${end && end !== start ? ` → ${frDay(end)}` : ''}` : '';
  const basis = 'Dates prévues, journaux « démontage », check-list démontage, confirmation de fin';
  const statusNote = p.status === 'completed' || p.status === 'dismantling' ? ` Statut du projet « ${PROJECT_STATUS_LABELS[p.status]} » (saisi à la main) : il ne prouve pas la réalisation.` : '';

  if (cl && cl.total > 0 && cl.closed === cl.total && (cl.validatedAt || confirm)) {
    return { state: 'done_checked', tone: 'ok', label: 'Effectué et contrôlé', detail: `Démontage ${dates}. Preuves : ${evidence.join(' ; ')}.`, basis, evidence, dailyDays };
  }
  if (confirm) {
    return { state: 'done_confirmed', tone: 'ok', label: 'Effectué (confirmé), contrôle non documenté', detail: `Preuves : ${evidence.join(' ; ')}.${cl ? '' : ' Pas de check-list de démontage.'}`, basis, evidence, dailyDays };
  }
  if (!start) {
    if (dailyDays.length || cl) return { state: 'documented_no_date', tone: 'pending', label: 'Documenté en partie, sans date prévue', detail: `${evidence.join(' ; ')}. Fin non confirmée.`, basis, evidence, dailyDays };
    return { state: 'not_planned', tone: 'na', label: 'Pas de démontage prévu', detail: 'Aucune date de démontage sur la fiche projet.', basis, evidence, dailyDays };
  }
  if (start > today) return { state: 'planned', tone: 'none', label: `Prévu ${dates}`, detail: 'Démontage à venir.', basis, evidence, dailyDays };
  if (dailyDays.length || (cl && cl.closed > 0)) {
    return { state: 'documented_unconfirmed', tone: 'pending', label: 'En cours ou terminé : fin non confirmée', detail: `Prévu ${dates}. ${evidence.join(' ; ')}. Aucune confirmation de fin ni check-list démontage validée.${statusNote}`, basis, evidence, dailyDays };
  }
  if (end && end >= today) return { state: 'scheduled_now', tone: 'pending', label: `En cours selon le planning (${dates})`, detail: `Aucun journal ni check-list de démontage pour l’instant.${statusNote}`, basis, evidence, dailyDays };
  return {
    state: 'date_passed_unconfirmed', tone: 'missing', label: 'Date passée, réalisation non confirmée',
    detail: `Démontage prévu ${dates}. Aucun journal de démontage, aucune check-list de démontage, aucune confirmation de fin : un démontage daté n’est pas un démontage effectué.${statusNote}`,
    basis, evidence, dailyDays,
  };
}

function staffingState(input: StateInput): ProjectState['staffing'] {
  const plannedN = input.project.workersCount && input.project.workersCount > 0 ? input.project.workersCount : null;
  const planned = plannedN === null
    ? { state: 'missing', tone: 'none' as Tone, label: 'Non renseigné', detail: 'Le nombre d’ouvriers prévu n’est pas saisi sur la fiche projet.', basis: 'Fiche projet, champ « Ouvriers »', value: null }
    : { state: 'set', tone: 'na' as Tone, label: `${plannedN} prévu(s)`, detail: 'Nombre saisi sur la fiche projet (prévision, pas une présence).', basis: 'Fiche projet, champ « Ouvriers »', value: plannedN };

  const roleCount = new Map<string, number>();
  for (const m of input.team) {
    const r = ROLE_LABELS[m.userRole || ''] || m.role || 'Autre';
    roleCount.set(r, (roleCount.get(r) || 0) + 1);
  }
  const roles = [...roleCount.entries()].map(([role, count]) => ({ role, count })).sort((a, b) => b.count - a.count);
  const named = {
    state: input.team.length ? 'set' : 'missing', tone: (input.team.length ? 'na' : 'none') as Tone,
    label: input.team.length ? `${plural(input.team.length, 'personne nommée', 'personnes nommées')}` : 'Aucune personne dans l’équipe VEM',
    detail: input.team.length
      ? `Équipe VEM du projet (${roles.map((r) => `${r.role} : ${r.count}`).join(', ')}) : fonctions différentes, ce n’est ni le nombre de pilotes ni l’effectif présent chaque jour.`
      : 'Personne n’est affecté au projet dans l’onglet Équipe.',
    basis: 'Onglet Équipe du projet', value: input.team.length, roles,
  };

  const byDay = input.dailyReports
    .filter((r) => (r.workersPresent || 0) > 0)
    .map((r) => ({ date: dayOf(r.reportDate) || '', phase: r.phase || null, workers: r.workersPresent || 0 }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const vals = byDay.map((d) => d.workers);
  const min = vals.length ? Math.min(...vals) : null;
  const max = vals.length ? Math.max(...vals) : null;
  const reportsWithout = input.dailyReports.length - byDay.length;
  const present = {
    state: vals.length ? 'set' : 'missing', tone: (vals.length ? 'na' : 'none') as Tone,
    label: vals.length ? (min === max ? `${max} présent(s) déclaré(s)` : `${min} à ${max} présent(s) déclaré(s)`) : 'Non renseigné',
    detail: vals.length
      ? `Effectif saisi dans ${plural(byDay.length, 'journal', 'journaux')} (${byDay.map((d) => `${frDay(d.date)} : ${d.workers}`).join(', ')})${reportsWithout ? ` ; ${reportsWithout} journal(aux) sans effectif` : ''}.`
      : input.dailyReports.length ? 'Les journaux ne donnent pas l’effectif présent.' : 'Aucun journal.',
    basis: 'Journaux quotidiens, champ « Ouvriers présents »',
    days: byDay.length, min, max, byDay,
  };

  let comparison: Indicator;
  if (plannedN === null || max === null) {
    comparison = { state: 'not_comparable', tone: 'none', label: 'Comparaison impossible', detail: 'Il manque l’effectif prévu ou l’effectif déclaré dans les journaux.' };
  } else if (plannedN === max) {
    comparison = { state: 'consistent', tone: 'ok', label: 'Prévu = maximum déclaré', detail: `${plannedN} prévu(s), ${max} au plus déclaré(s) dans les journaux.` };
  } else {
    comparison = {
      state: 'scope_difference', tone: 'na', label: `Écart de ${Math.abs(plannedN - max)} entre prévu et déclaré`,
      detail: `${plannedN} prévu(s) sur la fiche, ${max} au plus déclaré(s) dans les journaux. Les deux chiffres n’ont pas forcément le même périmètre (la fiche peut compter des personnes qui ne sont pas là tous les jours, les journaux peuvent ne compter que les monteurs) : ce n’est pas une erreur en soi.`,
    };
  }
  return { planned, named, present, comparison };
}

function maintenanceIndicator(input: StateInput, signals: JournalSignal[]): ProjectState['maintenance'] {
  const ticketsTotal = input.tickets.length;
  const ticketsOpen = input.tickets.filter((t) => !['resolved', 'validated', 'closed'].includes(t.status)).length;
  const difficulty = signals.filter((s) => s.category !== 'client' && s.category !== 'adaptation');
  const cats = [...new Set(signals.map((s) => s.categoryLabel.toLowerCase()))];
  const sigTxt = signals.length ? ` Les journaux contiennent ${plural(signals.length, 'mention', 'mentions')} à relire (${cats.join(', ')}).` : '';
  const basis = 'Tickets SAV du projet + mentions repérées par mots-clés dans les journaux';
  if (ticketsOpen) return { state: 'open', tone: 'pending', label: `${plural(ticketsOpen, 'ticket ouvert', 'tickets ouverts')} sur ${ticketsTotal}`, detail: `Tickets non résolus.${sigTxt}`, basis, ticketsTotal, ticketsOpen, signals };
  if (ticketsTotal) return { state: 'closed', tone: 'ok', label: `${plural(ticketsTotal, 'ticket', 'tickets')}, tous résolus`, detail: `Aucun ticket ouvert.${sigTxt}`, basis, ticketsTotal, ticketsOpen, signals };
  if (difficulty.length) {
    return {
      state: 'no_ticket_but_mentions', tone: 'warn', label: 'Aucun ticket, mais des difficultés mentionnées',
      detail: `Aucun ticket n’est enregistré, pourtant${sigTxt.replace(' Les journaux', ' les journaux')} L’absence de ticket ne prouve pas l’absence de problème.`,
      basis, ticketsTotal, ticketsOpen, signals,
    };
  }
  return { state: 'none_recorded', tone: 'none', label: 'Aucun ticket enregistré', detail: `L’absence de ticket ne prouve pas l’absence de problème.${sigTxt}`, basis, ticketsTotal, ticketsOpen, signals };
}

const REQ_LABELS: Record<keyof ClosureRequired, string> = {
  checklist: 'Check-list de montage close',
  clientReception: 'Réception client signée',
  reserves: 'Réserves levées avec preuve',
  dailyReports: 'Journaux de chantier',
  dismantling: 'Démontage effectué et confirmé',
};

/** Documents requis par défaut, déduits des données (jamais imposés sans base) — modifiables par projet (closure.required). */
export function defaultRequired(input: StateInput, checklists: PhaseChecklist[], reservesTotal: number): Required<ClosureRequired> {
  return {
    checklist: checklists.some((c) => c.phase === 'installation' && c.total > 0),
    clientReception: true,
    reserves: reservesTotal > 0,
    dailyReports: true,
    dismantling: !!input.project.dismantlingStart,
  };
}

function closureState(input: StateInput, st: { checklists: PhaseChecklist[]; reception: ProjectState['reception']; dismantling: ProjectState['dismantling'] }): ProjectState['closure'] {
  const defaults = defaultRequired(input, st.checklists, st.reception.reservesTotal);
  const chosen = input.project.closure?.required || {};
  const inst = st.checklists.find((c) => c.phase === 'installation') || null;
  const installDays = input.dailyReports.filter((r) => r.phase !== 'dismantling').length;
  const reqs: ClosureRequirement[] = (Object.keys(REQ_LABELS) as Array<keyof ClosureRequired>).map((key) => {
    const required = typeof chosen[key] === 'boolean' ? !!chosen[key] : defaults[key];
    let state: ClosureRequirement['state'] = 'pending';
    let detail = '';
    switch (key) {
      case 'checklist':
        if (!inst || !inst.total) { state = 'missing'; detail = 'Pas de check-list de montage configurée.'; }
        else if (inst.closed === inst.total) { state = 'ok'; detail = `${inst.indicator.label}${inst.validatedAt ? `, validée le ${frDay(inst.validatedAt)}` : ''}.`; }
        else { state = 'pending'; detail = `${inst.indicator.label}.`; }
        break;
      case 'clientReception':
        state = st.reception.state === 'signed' || st.reception.state === 'signed_with_reserves' ? 'ok' : st.reception.handovers.length ? 'pending' : 'missing';
        detail = st.reception.label;
        break;
      case 'reserves':
        if (!st.reception.reservesTotal) { state = 'ok'; detail = 'Aucune réserve sur les fiches de réception.'; }
        else { state = st.reception.reservesLifted === st.reception.reservesTotal ? 'ok' : 'pending'; detail = `${st.reception.reservesLifted} / ${st.reception.reservesTotal} réserve(s) levée(s) avec preuve.`; }
        break;
      case 'dailyReports':
        state = installDays ? 'ok' : 'missing';
        detail = installDays ? `${plural(installDays, 'journal', 'journaux')} hors démontage.` : 'Aucun journal de chantier.';
        break;
      case 'dismantling':
        state = st.dismantling.state === 'done_checked' || st.dismantling.state === 'done_confirmed' ? 'ok' : st.dismantling.state === 'not_planned' ? 'missing' : 'pending';
        detail = st.dismantling.label;
        break;
    }
    return { key, label: REQ_LABELS[key], required, defaultRequired: defaults[key], state: required ? state : 'not_required', detail };
  });
  const needed = reqs.filter((r) => r.required);
  const missing = needed.filter((r) => r.state !== 'ok');
  const complete = missing.length === 0;
  const c = input.project.closure;
  const closedAt = c?.closedAt ? dayOf(c.closedAt) : null;
  let ind: Indicator;
  if (closedAt && complete) ind = { state: 'closed', tone: 'ok', label: `Clôturée le ${frDay(closedAt)}`, detail: `Clôture documentaire validée${c?.closedByName ? ` par ${c.closedByName}` : ''}.` };
  else if (closedAt && !complete) ind = { state: 'closed_incomplete', tone: 'warn', label: 'Clôturée, mais des documents manquent depuis', detail: `Clôture validée le ${frDay(closedAt)} ; à revoir : ${missing.map((m) => m.label.toLowerCase()).join(', ')}.` };
  else if (complete) ind = { state: 'ready', tone: 'pending', label: 'Documents requis présents, clôture non validée', detail: 'Tous les documents requis sont là : la clôture documentaire peut être validée.' };
  else ind = { state: 'incomplete', tone: 'missing', label: `${plural(missing.length, 'document requis manquant', 'documents requis manquants')}`, detail: missing.map((m) => `${m.label} : ${m.detail}`).join(' ') };
  return { ...ind, basis: 'Documents requis pour ce projet (réglables)', requirements: reqs, complete, closedAt, closedByName: c?.closedByName || null };
}

// ─── calcul complet ───────────────────────────────────────────────────────────

export function computeProjectState(input: StateInput, now: Date = new Date()): ProjectState {
  const today = dayOf(now) || '';
  const tasks = tasksIndicator(input.tasks, today);
  const checklists = checklistStates(input.checklists);
  const handovers = handoverStates(input);
  const reception = receptionIndicator(input, handovers, today);
  const signals = journalSignals(input.dailyReports);
  const maintenance = maintenanceIndicator(input, signals);
  const dismantling = dismantlingIndicator(input, checklists, today);
  const staffing = staffingState(input);
  const closure = closureState(input, { checklists, reception, dismantling });

  // Avancement des travaux : la check-list de montage si elle existe, sinon les tâches, sinon « Non renseigné » (jamais 100 % par défaut)
  const inst = checklists.find((c) => c.phase === 'installation' && c.total > 0);
  let headline: Indicator;
  if (inst) headline = { ...inst.indicator, label: `Montage : ${inst.indicator.label}`, basis: inst.indicator.basis };
  else if (tasks.total - tasks.cancelled > 0) headline = { ...tasks, label: `Tâches : ${tasks.label}` };
  else headline = { state: 'none', tone: 'none', label: 'Non renseigné', detail: 'Ni check-list de montage ni tâche : l’avancement des travaux n’est pas mesuré.', basis: '—' };

  const followByKind: Record<string, { open: number; done: number }> = {};
  let fOpen = 0, fOverdue = 0;
  for (const f of input.followups) {
    const k = (followByKind[f.kind] ||= { open: 0, done: 0 });
    if (f.status === 'open') { k.open++; fOpen++; if (f.dueDate && (dayOf(f.dueDate) || '') < today) fOverdue++; }
    else if (f.status === 'done') k.done++;
  }

  const statusLabel = PROJECT_STATUS_LABELS[input.project.status] || input.project.status;
  const needs = closure.requirements.filter((r) => r.required && r.state !== 'ok');
  const legacyNote = input.project.status === 'completed' && needs.length
    ? `Statut « Terminé » saisi dans VEM : il ne prouve pas que tous les volets sont clôturés (${plural(needs.length, 'document requis non documenté', 'documents requis non documentés')} : ${needs.map((n) => n.label.toLowerCase()).join(', ')}).`
    : input.project.status === 'completed' ? 'Statut « Terminé » saisi dans VEM.' : null;

  const financial: Indicator = {
    state: 'not_available', tone: 'none', label: 'Non renseigné dans VEM',
    detail: 'Budget, coûts réels et facturation ne sont pas suivis dans VEM (Odoo) : aucun surcoût, aucune économie ni aucune marge ne peut être déduit de ce rapport.',
    basis: '—',
  };

  const limitations: string[] = [];
  if (tasks.total === 0) limitations.push('Aucune tâche renseignée : l’avancement n’est pas mesuré sur les tâches.');
  if (!checklists.length) limitations.push('Aucune check-list configurée : l’avancement du montage n’est pas mesuré.');
  if (staffing.present.state === 'missing') limitations.push('Effectif présent non renseigné dans les journaux.');
  if (!input.dailyReports.length) limitations.push('Aucun journal de chantier.');
  if (maintenance.state === 'none_recorded' || maintenance.state === 'no_ticket_but_mentions') limitations.push('Aucun ticket enregistré : l’absence de ticket ne prouve pas l’absence de problème.');
  if (dismantling.state === 'date_passed_unconfirmed' || dismantling.state === 'documented_unconfirmed') limitations.push('Démontage : réalisation non confirmée.');
  if (!['signed', 'signed_with_reserves'].includes(reception.state)) limitations.push(`Réception : ${reception.label.toLowerCase()}.`);
  limitations.push('Suivi financier (budget, coût réel, heures facturables) : non renseigné dans VEM.');
  limitations.push('Retour client : non documenté dans VEM en dehors des fiches de réception et des visites client.');

  return {
    computedAt: now.toISOString(),
    legacyStatus: { status: input.project.status, label: statusLabel, note: legacyNote },
    work: { headline, tasks, checklists },
    reception,
    maintenance,
    dismantling,
    staffing,
    closure,
    financial,
    followups: { open: fOpen, overdue: fOverdue, byKind: followByKind },
    limitations,
  };
}

// ─── clôture : contrôle des écritures (route PUT /project-state/:id/closure) ─

export const FOLLOWUP_KINDS: Record<string, string> = {
  schedule_gap: 'Écart de planning',
  delivery: 'Livraison / accès',
  lifting: 'Levage',
  warehouse_check: 'Contrôle entrepôt / adaptation',
  client_decision: 'Décision client',
  dependency: 'Dépendance autre prestataire',
  reserve: 'Réserve',
  dismantling_return: 'Retour de démontage / réparation',
  action: 'Action',
};

/** Nettoie les documents requis envoyés par le navigateur (booléens seulement, clés connues). */
export function cleanRequired(v: unknown): ClosureRequired {
  const out: ClosureRequired = {};
  if (!v || typeof v !== 'object') return out;
  for (const k of Object.keys(REQ_LABELS) as Array<keyof ClosureRequired>) {
    const x = (v as Record<string, unknown>)[k];
    if (typeof x === 'boolean') out[k] = x;
  }
  return out;
}
