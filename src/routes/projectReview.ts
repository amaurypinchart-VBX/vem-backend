// src/routes/projectReview.ts — état du projet par volet, clôture, suivi du chantier, analyse opérationnelle IA
// Monté sur /api/v1/project-review avec authMiddleware + requireRole (rôles internes, pas installateur / ouvrier / client) ;
// chaque route vérifie l'accès au projet (assertProjectAccess : un site manager ne voit que ses projets).
import { Router, Response, NextFunction } from 'express';
import { prisma } from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { assertProjectAccess } from '../middleware/projectAccess';
import { AppError } from '../utils/AppError';
import { projectState, loadStateInput } from '../services/projectState';
import { cleanRequired, ClosureData, computeProjectState, FOLLOWUP_KINDS } from '../services/projectStateLogic';
import {
  cancelAnalysis, createActions, deleteAnalysis, getAnalysis, listAnalyses, startAnalysis, UserCtx, validateAnalysisRow, VALIDATE_ROLES,
} from '../services/projectAnalysisService';

const router = Router();
const db = prisma as any;

/** Rôles qui peuvent consulter (le montage dans index.ts restreint déjà la liste). */
export const REVIEW_ROLES = ['admin', 'technical_manager', 'project_manager', 'engineer', 'sales_engineer', 'warehouse', 'site_manager'];

const userOf = (req: AuthRequest): UserCtx => ({ id: req.user!.id, name: `${req.user!.firstName || ''} ${req.user!.lastName || ''}`.trim(), role: req.user!.role });

function assertWrite(req: AuthRequest) {
  if (!req.access?.write) throw new AppError('Modification réservée au site manager et aux rôles qui gèrent les projets.', 403);
}

async function analysisProject(id: string): Promise<string> {
  const r = await db.projectAnalysis.findUnique({ where: { id }, select: { projectId: true } });
  if (!r) throw new AppError('Analyse introuvable', 404);
  return r.projectId;
}
async function followupProject(id: string): Promise<string> {
  const r = await db.projectFollowup.findUnique({ where: { id }, select: { projectId: true } });
  if (!r) throw new AppError('Élément de suivi introuvable', 404);
  return r.projectId;
}

// ─── état du projet ───────────────────────────────────────────────────────────

router.get('/:projectId/state', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertProjectAccess(req, req.params.projectId);
    const state = await projectState(req.params.projectId);
    res.json({ success: true, data: { state, canWrite: !!req.access?.write, canValidate: VALIDATE_ROLES.includes(req.user!.role) } });
  } catch (err) { next(err); }
});

/**
 * PUT /:projectId/closure { required?, dismantlingDone?: { at, note } | null, close?: boolean, note? }
 * Documents requis (par projet), confirmation de fin de démontage, validation de la clôture documentaire
 * (refusée tant qu'un document requis manque). Chaque changement est ajouté à closure.history.
 */
router.put('/:projectId/closure', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const projectId = req.params.projectId;
    await assertProjectAccess(req, projectId);
    assertWrite(req);
    const u = userOf(req);
    const rows: Array<{ closure: ClosureData | null }> = await prisma.$queryRawUnsafe(`SELECT "closure" FROM "projects" WHERE "id" = $1`, projectId);
    if (!rows.length) throw new AppError('Projet introuvable', 404);
    const before: ClosureData = rows[0].closure || {};
    const next_: ClosureData = { ...before, history: Array.isArray(before.history) ? [...before.history] : [] };
    const changes: string[] = [];
    if (req.body.required !== undefined) {
      next_.required = { ...(before.required || {}), ...cleanRequired(req.body.required) };
      changes.push('documents requis');
    }
    if (req.body.dismantlingDone !== undefined) {
      const d = req.body.dismantlingDone;
      if (d === null) { next_.dismantlingDone = null; changes.push('confirmation du démontage retirée'); }
      else {
        const at = new Date(d.at || Date.now());
        if (Number.isNaN(at.getTime())) throw new AppError('Date de fin de démontage invalide', 400);
        if (at.getTime() > Date.now() + 36 * 3600_000) throw new AppError('La fin du démontage ne peut pas être dans le futur', 400);
        next_.dismantlingDone = { at: at.toISOString(), by: u.id, byName: u.name, note: d.note ? String(d.note).slice(0, 1000) : null };
        changes.push('démontage confirmé');
      }
    }
    if (req.body.close === true || req.body.close === false) {
      if (req.body.close) {
        const input = await loadStateInput(projectId);
        input.project.closure = next_;
        const st = computeProjectState(input);
        if (!st.closure.complete) throw new AppError(`Clôture documentaire impossible : ${st.closure.requirements.filter((r) => r.required && r.state !== 'ok').map((r) => r.label.toLowerCase()).join(', ')}.`, 409);
        next_.closedAt = new Date().toISOString(); next_.closedBy = u.id; next_.closedByName = u.name;
        next_.note = req.body.note ? String(req.body.note).slice(0, 1000) : null;
        changes.push('clôture documentaire validée');
      } else {
        next_.closedAt = null; next_.closedBy = null; next_.closedByName = null;
        changes.push('clôture documentaire rouverte');
      }
    }
    if (!changes.length) throw new AppError('Rien à modifier', 400);
    next_.history!.push({ at: new Date().toISOString(), by: u.name, changes, required: next_.required || null });
    if (next_.history!.length > 100) next_.history = next_.history!.slice(-100);
    await prisma.$executeRawUnsafe(`UPDATE "projects" SET "closure" = $2::jsonb, "updated_at" = NOW() WHERE "id" = $1`, projectId, JSON.stringify(next_));
    res.json({ success: true, data: { state: await projectState(projectId) } });
  } catch (err) { next(err); }
});

// ─── suivi du chantier ────────────────────────────────────────────────────────

const dateOrNull = (v: unknown, field: string): Date | null => {
  if (v === undefined || v === null || v === '') return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) throw new AppError(`${field} : date invalide`, 400);
  return d;
};
const str = (v: unknown, max: number) => (v === undefined || v === null ? null : String(v).trim().slice(0, max) || null);

function followupData(b: Record<string, any>, partial: boolean) {
  const out: Record<string, any> = {};
  if (!partial || b.kind !== undefined) {
    if (!FOLLOWUP_KINDS[b.kind]) throw new AppError('Type de suivi inconnu', 400);
    out.kind = b.kind;
  }
  if (!partial || b.title !== undefined) {
    const t = str(b.title, 200);
    if (!t) throw new AppError('Titre requis', 400);
    out.title = t;
  }
  for (const [k, max] of [['description', 4000], ['phase', 40], ['reason', 2000], ['ownerName', 200], ['proofNote', 2000], ['proofUrl', 1000], ['proofFileId', 60], ['priority', 10]] as const) {
    if (b[k] !== undefined) out[k] = str(b[k], max);
  }
  for (const k of ['plannedAt', 'actualAt', 'dueDate'] as const) if (b[k] !== undefined) out[k] = dateOrNull(b[k], k);
  if (b.details !== undefined) {
    if (b.details !== null && (typeof b.details !== 'object' || Array.isArray(b.details))) throw new AppError('details : objet attendu', 400);
    const d = b.details ? JSON.stringify(b.details) : null;
    if (d && d.length > 8000) throw new AppError('details trop long', 400);
    out.details = b.details ?? null;
  }
  if (b.status !== undefined) {
    if (!['open', 'done', 'cancelled'].includes(b.status)) throw new AppError('Statut invalide', 400);
    out.status = b.status;
  }
  return out;
}

router.get('/:projectId/followups', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertProjectAccess(req, req.params.projectId);
    const rows = await db.projectFollowup.findMany({ where: { projectId: req.params.projectId }, orderBy: [{ status: 'asc' }, { dueDate: 'asc' }, { createdAt: 'asc' }] });
    res.json({ success: true, data: { followups: rows, kinds: FOLLOWUP_KINDS, canWrite: !!req.access?.write } });
  } catch (err) { next(err); }
});

router.post('/:projectId/followups', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const projectId = req.params.projectId;
    await assertProjectAccess(req, projectId);
    assertWrite(req);
    const data = followupData(req.body || {}, false);
    // réserve suivie depuis une fiche de réception : une seule ligne par zone (clé unique)
    let originKey: string | null = null, sourceType: string | null = null, sourceId: string | null = null;
    if (req.body.sourceType === 'handover_item' && req.body.sourceId) {
      const it = await prisma.handoverItem.findUnique({ where: { id: String(req.body.sourceId) }, select: { id: true, handover: { select: { projectId: true } } } });
      if (!it || it.handover.projectId !== projectId) throw new AppError('Zone de réception introuvable pour ce projet', 404);
      sourceType = 'handover_item'; sourceId = it.id; originKey = `handover_item:${it.id}`;
      const exists = await db.projectFollowup.findUnique({ where: { originKey } });
      if (exists) return res.json({ success: true, data: exists, existing: true });
    }
    const row = await db.projectFollowup.create({
      data: { ...data, projectId, status: data.status || 'open', origin: originKey ? 'handover' : 'manual', originKey, sourceType, sourceId, createdById: req.user!.id, ...(data.status === 'done' ? { closedAt: new Date(), closedById: req.user!.id } : {}) },
    });
    res.status(201).json({ success: true, data: row });
  } catch (err) { next(err); }
});

router.patch('/followups/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const projectId = await followupProject(req.params.id);
    await assertProjectAccess(req, projectId);
    assertWrite(req);
    const data = followupData(req.body || {}, true);
    const cur = await db.projectFollowup.findUnique({ where: { id: req.params.id } });
    // réserve : la levée exige une preuve (note ou fichier)
    if (data.status === 'done' && cur.kind === 'reserve') {
      const proof = (data.proofNote !== undefined ? data.proofNote : cur.proofNote) || (data.proofUrl !== undefined ? data.proofUrl : cur.proofUrl);
      if (!proof) throw new AppError('Lever une réserve demande une preuve (note ou photo / document).', 400);
    }
    if (data.status === 'done' && cur.status !== 'done') { data.closedAt = new Date(); data.closedById = req.user!.id; }
    if (data.status === 'open') { data.closedAt = null; data.closedById = null; }
    const row = await db.projectFollowup.update({ where: { id: req.params.id }, data });
    res.json({ success: true, data: row });
  } catch (err) { next(err); }
});

router.delete('/followups/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const projectId = await followupProject(req.params.id);
    await assertProjectAccess(req, projectId);
    assertWrite(req);
    await db.projectFollowup.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (err) { next(err); }
});

// ─── analyse opérationnelle IA ────────────────────────────────────────────────

router.get('/:projectId/analyses', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertProjectAccess(req, req.params.projectId);
    res.json({ success: true, data: { ...(await listAnalyses(req.params.projectId)), canValidate: VALIDATE_ROLES.includes(req.user!.role), canRun: !!req.access?.write } });
  } catch (err) { next(err); }
});

router.post('/:projectId/analyses', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertProjectAccess(req, req.params.projectId);
    assertWrite(req);
    res.status(202).json({ success: true, data: await startAnalysis(req.params.projectId, userOf(req)) });
  } catch (err) { next(err); }
});

router.get('/analyses/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertProjectAccess(req, await analysisProject(req.params.id));
    res.json({ success: true, data: await getAnalysis(req.params.id) });
  } catch (err) { next(err); }
});

router.post('/analyses/:id/validate', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertProjectAccess(req, await analysisProject(req.params.id));
    res.json({ success: true, data: await validateAnalysisRow(req.params.id, userOf(req), req.body?.note || null) });
  } catch (err) { next(err); }
});

router.post('/analyses/:id/cancel', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertProjectAccess(req, await analysisProject(req.params.id));
    assertWrite(req);
    res.json({ success: true, data: await cancelAnalysis(req.params.id) });
  } catch (err) { next(err); }
});

router.post('/analyses/:id/actions', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertProjectAccess(req, await analysisProject(req.params.id));
    assertWrite(req);
    res.json({ success: true, data: await createActions(req.params.id, Array.isArray(req.body?.actionIds) ? req.body.actionIds : [], userOf(req)) });
  } catch (err) { next(err); }
});

router.delete('/analyses/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertProjectAccess(req, await analysisProject(req.params.id));
    assertWrite(req);
    res.json({ success: true, data: await deleteAnalysis(req.params.id) });
  } catch (err) { next(err); }
});

export default router;
