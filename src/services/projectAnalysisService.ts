// src/services/projectAnalysisService.ts — analyse opérationnelle IA d'un projet (lancement, suivi, validation, actions)
//
// Parcours : POST → ligne « running » (index unique partiel : un seul lancement à la fois par projet, double clic refusé)
// → instantané des données (projectSnapshot.ts) → appel Claude (consigne versionnée, sortie structurée json_schema)
// → validation serveur (références, liens, identifiants, longueurs ; une relance de correction au plus)
// → « draft » + contrôles d'ancrage non bloquants. Rien n'est modifié dans le projet. « validated » = relu par un humain.
// L'analyse enregistrée (et son instantané) sert telle quelle à l'affichage et au PDF : aucun nouvel appel à l'export.

import crypto from 'crypto';
import { prisma } from '../config/database';
import { AppError } from '../utils/AppError';
import { logger } from '../utils/logger';
import { anthropicRequest } from './aiService';
import { aiEnabled, logAiCall } from './structureAi';
import { costOf } from './structureAiGuard';
import { buildSnapshot } from './projectSnapshot';
import {
  AnalysisResult, anchorWarnings, OUTPUT_SCHEMA, parseOutput, PROMPT_VERSION, SCHEMA_VERSION, Snapshot,
  sourceHash, SYSTEM_PROMPT, userMessage, validateAnalysis,
} from './projectAnalysisLogic';

const db = prisma as any;

/** Modèle de l'analyse : variable dédiée, sinon Claude Opus 5.5. */
export const ANALYSIS_MODEL = process.env.ANTHROPIC_MODEL_PROJECT_ANALYSIS || 'claude-opus-5-5';
const TIMEOUT_MS = Number(process.env.PROJECT_ANALYSIS_TIMEOUT_MS) || 420_000;

/** Rôles qui valident une analyse (relecture humaine) et convertissent ses recommandations en actions. */
export const VALIDATE_ROLES = ['admin', 'technical_manager', 'project_manager', 'sales_engineer'];

/** Transport de l'appel au fournisseur : remplacé par une réponse simulée dans les tests (jamais de vrai appel en test). */
export const analysisTransport: { request: (body: Record<string, any>, opts: { timeoutMs?: number; retries?: number; betas?: string[]; signal?: AbortSignal }) => Promise<any>; enabled: () => boolean } = {
  request: anthropicRequest,
  enabled: aiEnabled,
};

const supportsEffort = (m: string) => /opus-5|fable-5|mythos-5|sonnet-5|haiku-5/.test(m);
const supportsFallback = (m: string) => /opus-5-5|fable-5|sonnet-5-5/.test(m);

/** Annulation : contrôleurs des analyses en cours dans ce processus. */
const RUNNING = new Map<string, AbortController>();

type Row = Record<string, any>;

export interface UserCtx { id: string; name: string; role: string }

/** Ligne publique (sans l'instantané complet) + état « peut-être dépassée ». */
function publicRow(r: Row, currentHash?: string | null) {
  return {
    id: r.id, projectId: r.projectId, status: r.status,
    requestedByName: r.requestedByName, createdAt: r.createdAt, finishedAt: r.finishedAt,
    validatedByName: r.validatedByName, validatedAt: r.validatedAt, validationNote: r.validationNote,
    promptVersion: r.promptVersion, schemaVersion: r.schemaVersion, model: r.model,
    error: r.error, durationMs: r.durationMs,
    coverage: r.snapshot?.coverage || null,
    sourcesCount: Array.isArray(r.snapshot?.sources) ? r.snapshot.sources.length : 0,
    stale: currentHash != null && r.sourceHash != null && r.status !== 'running' ? currentHash !== r.sourceHash : false,
  };
}

/** Liste des analyses du projet (plus récente d'abord) ; `stale` = les données sources ont changé depuis. */
export async function listAnalyses(projectId: string) {
  const rows: Row[] = await db.projectAnalysis.findMany({ where: { projectId }, orderBy: { createdAt: 'desc' }, take: 30 });
  let currentHash: string | null = null;
  if (rows.some((r) => r.status === 'draft' || r.status === 'validated')) {
    try { currentHash = sourceHash((await buildSnapshot(projectId)).snapshot.sources); } catch (e: any) { logger.warn(`[analysis] empreinte courante : ${e.message}`); }
  }
  return { analyses: rows.map((r) => publicRow(r, currentHash)), currentHash, aiConfigured: analysisTransport.enabled() };
}

/** Détail : résultat, avertissements, sources citées (contenu de l'instantané) et références ouvrables. */
export async function getAnalysis(id: string) {
  const r: Row | null = await db.projectAnalysis.findUnique({ where: { id } });
  if (!r) throw new AppError('Analyse introuvable', 404);
  let currentHash: string | null = null;
  if (r.status === 'draft' || r.status === 'validated') {
    try { currentHash = sourceHash((await buildSnapshot(r.projectId)).snapshot.sources); } catch { /* sans empreinte */ }
  }
  const actions = await db.projectFollowup.findMany({ where: { projectId: r.projectId, origin: 'analysis', sourceType: 'analysis', sourceId: r.id }, select: { id: true, originKey: true, status: true, title: true } }).catch(() => []);
  return {
    ...publicRow(r, currentHash),
    result: r.result as AnalysisResult | null,
    warnings: r.warnings || [],
    sources: r.snapshot?.sources || [],
    refs: r.snapshot?.refs || {},
    convertedActions: actions.map((a: Row) => ({ followupId: a.id, actionId: String(a.originKey || '').split(':').pop(), status: a.status, title: a.title })),
  };
}

/** Lance une analyse (asynchrone). 409 si une analyse est déjà en cours pour ce projet. */
export async function startAnalysis(projectId: string, user: UserCtx) {
  if (!analysisTransport.enabled()) throw new AppError('IA non configurée sur le serveur (clé ANTHROPIC_API_KEY absente) : l’analyse ne peut pas être lancée.', 503);
  let row: Row;
  try {
    row = await db.projectAnalysis.create({
      data: { projectId, status: 'running', requestedById: user.id, requestedByName: user.name, promptVersion: PROMPT_VERSION, schemaVersion: SCHEMA_VERSION, model: ANALYSIS_MODEL },
    });
  } catch (e: any) {
    if (e?.code === 'P2002' || /unique|duplicate/i.test(e?.message || '')) throw new AppError('Une analyse de ce projet est déjà en cours : attendre son résultat.', 409);
    throw e;
  }
  const ctrl = new AbortController();
  RUNNING.set(row.id, ctrl);
  // en arrière-plan : le navigateur suit l'état par GET /analyses/:id
  void runAnalysis(row.id, projectId, user, ctrl.signal).finally(() => RUNNING.delete(row.id));
  return publicRow(row);
}

async function finish(id: string, data: Row) {
  // seulement si l'analyse est encore « running » (annulée entre-temps : on n'écrase rien)
  const r = await db.projectAnalysis.updateMany({ where: { id, status: 'running' }, data: { ...data, finishedAt: new Date() } });
  return r.count > 0;
}

function textOf(data: any): string {
  return (data?.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
}

async function callModel(body: Record<string, any>, signal: AbortSignal) {
  const opts = { timeoutMs: TIMEOUT_MS, retries: 1, signal };
  if (supportsFallback(ANALYSIS_MODEL)) {
    try {
      return await analysisTransport.request({ ...body, fallbacks: 'default' }, { ...opts, betas: ['server-side-fallback-2026-07-01'] });
    } catch (e: any) {
      if (!(e instanceof AppError) || !/fallback|beta/i.test(e.message)) throw e;
    }
  }
  return analysisTransport.request(body, opts);
}

/** Corps de la requête : consigne (en cache), données balisées, sortie structurée json_schema. */
export function requestBody(snapshot: Snapshot, history: Array<{ role: 'user' | 'assistant'; content: any }> = []) {
  return {
    model: ANALYSIS_MODEL,
    max_tokens: 16000,
    system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: userMessage(snapshot) }, ...history],
    output_config: {
      ...(supportsEffort(ANALYSIS_MODEL) ? { effort: 'high' } : {}),
      format: { type: 'json_schema', schema: OUTPUT_SCHEMA },
    },
  };
}

async function runAnalysis(id: string, projectId: string, user: UserCtx, signal: AbortSignal) {
  const t0 = Date.now();
  let usageIn = 0, usageOut = 0, cost = 0, model = ANALYSIS_MODEL;
  const account = (data: any) => {
    model = data?.model || model;
    usageIn += (data?.usage?.input_tokens ?? 0) + (data?.usage?.cache_read_input_tokens ?? 0) + (data?.usage?.cache_creation_input_tokens ?? 0);
    usageOut += data?.usage?.output_tokens ?? 0;
    cost += costOf(model, data?.usage ?? {}) ?? 0;
  };
  try {
    const { snapshot } = await buildSnapshot(projectId);
    const known = new Set(snapshot.sources.map((s) => s.id));
    const hash = sourceHash(snapshot.sources);
    await db.projectAnalysis.updateMany({ where: { id, status: 'running' }, data: { snapshot, sourceHash: hash } });

    let body = requestBody(snapshot);
    let data = await callModel(body, signal);
    account(data);
    let check = checkResponse(data, known);
    if (!check.ok && check.retryable) {
      // une relance de correction : la réponse précédente + la liste des erreurs
      logger.warn(`[analysis] ${id} : sortie invalide, relance (${check.errors.slice(0, 3).join(' | ')})`);
      body = requestBody(snapshot, [
        { role: 'assistant', content: data.content },
        { role: 'user', content: `Ta réponse ne respecte pas le format attendu :\n- ${check.errors.slice(0, 20).join('\n- ')}\nRenvoie la structure complète corrigée, en n'utilisant que les identifiants de sources fournis.` },
      ]);
      data = await callModel(body, signal);
      account(data);
      check = checkResponse(data, known);
    }
    const usage = { model, inputTokens: usageIn, outputTokens: usageOut, costUsd: Math.round(cost * 10000) / 10000 };
    if (!check.ok || !check.value) {
      await logAiCall('project-analysis', { userId: user.id }, { ...usage, durationMs: Date.now() - t0 }, false, check.errors[0]);
      await finish(id, { status: 'failed', error: check.message, warnings: check.errors.length ? check.errors.map((m) => ({ where: 'validation', kind: 'schema', message: m })) : null, usage, durationMs: Date.now() - t0, model });
      return;
    }
    const warnings = anchorWarnings(check.value, snapshot.sources, snapshot.facts);
    await logAiCall('project-analysis', { userId: user.id }, { ...usage, durationMs: Date.now() - t0 }, true);
    await finish(id, { status: 'draft', result: check.value, warnings, usage, durationMs: Date.now() - t0, model });
  } catch (e: any) {
    const cancelled = signal.aborted;
    if (!cancelled) {
      logger.error(`[analysis] ${id} : ${e?.message || e}`);
      await logAiCall('project-analysis', { userId: user.id }, { model, inputTokens: usageIn, outputTokens: usageOut, costUsd: cost, durationMs: Date.now() - t0 }, false, String(e?.message || e).slice(0, 300)).catch(() => {});
    }
    await finish(id, {
      status: cancelled ? 'cancelled' : 'failed',
      error: cancelled ? 'Analyse annulée.' : providerMessage(e),
      durationMs: Date.now() - t0,
    }).catch(() => {});
  }
}

/** Message exploitable pour l'utilisateur, sans contenu du projet. */
function providerMessage(e: any): string {
  const m = String(e?.message || e || '');
  if (e instanceof AppError && e.statusCode === 504) return 'Le fournisseur IA n’a pas répondu à temps : relancer plus tard.';
  if (/\(429\)/.test(m)) return 'Le fournisseur IA est saturé (limite de débit) : relancer dans quelques minutes.';
  if (/\(5\d\d\)/.test(m) || /overloaded/i.test(m)) return 'Le fournisseur IA est indisponible pour le moment : relancer plus tard.';
  if (/\(401\)|\(403\)/.test(m)) return 'Clé du fournisseur IA refusée : vérifier la configuration du serveur.';
  if (/\(400\)/.test(m)) return 'Requête refusée par le fournisseur IA (paramètres) : prévenir l’administrateur.';
  if (e instanceof AppError) return m.slice(0, 300);
  return 'Erreur pendant l’analyse : relancer. Si le problème revient, prévenir l’administrateur.';
}

interface Check { ok: boolean; value: AnalysisResult | null; errors: string[]; message: string; retryable: boolean }

function checkResponse(data: any, known: ReadonlySet<string>): Check {
  const stop = data?.stop_reason;
  if (stop === 'refusal') return { ok: false, value: null, errors: [], message: 'Le fournisseur IA a refusé d’analyser ces données.', retryable: false };
  if (stop === 'max_tokens') return { ok: false, value: null, errors: [], message: 'Réponse de l’IA interrompue (trop longue) : relancer.', retryable: false };
  const parsed = parseOutput(textOf(data));
  if (parsed === null) return { ok: false, value: null, errors: ['La réponse n’est pas un JSON lisible.'], message: 'Réponse de l’IA illisible (JSON invalide) : relancer.', retryable: true };
  const v = validateAnalysis(parsed, known);
  if (!v.ok) return { ok: false, value: null, errors: v.errors, message: `Réponse de l’IA hors du format attendu (${v.errors.length} erreur(s), ex. : ${v.errors[0]}) : rien n’a été enregistré comme analyse.`, retryable: true };
  return { ok: true, value: v.value, errors: [], message: '', retryable: false };
}

export async function cancelAnalysis(id: string) {
  const r: Row | null = await db.projectAnalysis.findUnique({ where: { id }, select: { id: true, status: true } });
  if (!r) throw new AppError('Analyse introuvable', 404);
  if (r.status !== 'running') throw new AppError('Cette analyse n’est plus en cours.', 409);
  RUNNING.get(id)?.abort();
  await finish(id, { status: 'cancelled', error: 'Analyse annulée.' });
  return { id, status: 'cancelled' };
}

/** Relecture humaine : brouillon → validée. Une analyse validée n'est plus modifiée ni supprimée. */
export async function validateAnalysisRow(id: string, user: UserCtx, note: string | null) {
  if (!VALIDATE_ROLES.includes(user.role)) throw new AppError('Validation réservée aux admins, technical managers, chefs de projet et sales engineers.', 403);
  const r = await db.projectAnalysis.updateMany({
    where: { id, status: 'draft' },
    data: { status: 'validated', validatedById: user.id, validatedByName: user.name, validatedAt: new Date(), validationNote: note ? String(note).slice(0, 1000) : null },
  });
  if (!r.count) throw new AppError('Seule une analyse en brouillon peut être validée.', 409);
  return getAnalysis(id);
}

export async function deleteAnalysis(id: string) {
  const r = await db.projectAnalysis.deleteMany({ where: { id, status: { in: ['draft', 'failed', 'cancelled'] } } });
  if (!r.count) throw new AppError('Une analyse validée ou en cours ne peut pas être supprimée.', 409);
  return { id };
}

/**
 * Recommandations → actions du suivi du chantier, sur demande explicite, après validation.
 * Clé unique `analysis:<id>:<action>` : un 2e clic ne crée pas de doublon.
 */
export async function createActions(id: string, actionIds: string[], user: UserCtx) {
  if (!VALIDATE_ROLES.includes(user.role) && user.role !== 'site_manager') throw new AppError('Création d’actions réservée aux rôles qui gèrent le projet.', 403);
  const r: Row | null = await db.projectAnalysis.findUnique({ where: { id } });
  if (!r) throw new AppError('Analyse introuvable', 404);
  if (r.status !== 'validated') throw new AppError('Valider l’analyse avant de créer des actions.', 409);
  const result = r.result as AnalysisResult;
  const wanted = [...new Set((actionIds || []).map(String))];
  const chosen = result.actions.filter((a) => wanted.includes(a.id));
  if (!chosen.length) throw new AppError('Aucune recommandation choisie.', 400);
  const created: string[] = [], existing: string[] = [];
  for (const a of chosen) {
    const originKey = `analysis:${id}:${a.id}`;
    const issues = result.issues.filter((x) => a.issue_ids.includes(x.id)).map((x) => x.title);
    const rows: Array<{ id: string }> = await prisma.$queryRawUnsafe(
      `INSERT INTO "project_followups" ("id","project_id","kind","title","description","status","owner_name","origin","origin_key","source_type","source_id","priority","details","created_by","created_at","updated_at")
       VALUES ($10,$1,'action',$2,$3,'open',$4,'analysis',$5,'analysis',$6,$7,$8::jsonb,$9,NOW(),NOW())
       ON CONFLICT ("origin_key") DO NOTHING RETURNING "id"`,
      r.projectId, a.title.slice(0, 200),
      `Critère de réussite : ${a.success_criterion}\nÉchéance proposée : ${a.relative_deadline}${issues.length ? `\nConstat(s) : ${issues.join(' ; ')}` : ''}`,
      `${a.owner_role_proposed} (rôle proposé)`, originKey, id, a.priority,
      JSON.stringify({ actionId: a.id, issueIds: a.issue_ids, ownerRoleProposed: a.owner_role_proposed, relativeDeadline: a.relative_deadline, successCriterion: a.success_criterion }),
      user.id, crypto.randomUUID(),
    );
    (rows.length ? created : existing).push(a.id);
  }
  return { created, existing };
}

/** Dernière analyse à inclure dans un rapport : validée de préférence ; brouillon seulement en interne. */
export async function analysisForReport(projectId: string, audience: 'internal' | 'client', analysisId?: string | null) {
  const where: Row = analysisId ? { id: analysisId, projectId } : { projectId, status: audience === 'client' ? 'validated' : { in: ['validated', 'draft'] } };
  const rows: Row[] = await db.projectAnalysis.findMany({ where, orderBy: [{ createdAt: 'desc' }], take: 10 });
  const pick = rows.find((x) => x.status === 'validated') || (audience === 'internal' ? rows.find((x) => x.status === 'draft') : null) || null;
  if (!pick || (audience === 'client' && pick.status !== 'validated')) return null;
  let stale = false;
  try { stale = sourceHash((await buildSnapshot(projectId)).snapshot.sources) !== pick.sourceHash; } catch { /* inconnu */ }
  return { row: pick, result: pick.result as AnalysisResult, sources: (pick.snapshot?.sources || []) as Snapshot['sources'], coverage: pick.snapshot?.coverage || null, warnings: pick.warnings || [], stale };
}
