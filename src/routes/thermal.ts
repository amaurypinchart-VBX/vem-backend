// src/routes/thermal.ts
// Module Plans Viewbox › Étude thermique : bibliothèque partagée entre projets (matériaux, produits de marque, parois
// types, détails 2D…). La base de départ est dans le code du module (plans/src/thermal/library) ; la table garde ce
// que les utilisateurs ont ajouté, confirmé ou modifié, avec l'historique. Tous les calculs se font dans le navigateur.
import { Router, Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth';
import { prisma } from '../config/database';
import { AppError } from '../utils/AppError';

const router = Router();
const db = prisma as any; // modèle ajouté au schéma ; client typé régénéré au build Docker

const KINDS = ['material', 'product', 'construction', 'detail', 'opening', 'psi', 'requirement'];
const STATUSES = ['known', 'suggested', 'missing'];
// écriture : mêmes profils que la bibliothèque structure
const EDITORS = ['admin', 'technical_manager', 'engineer'];
const canEdit = (req: AuthRequest) => EDITORS.includes(req.user?.role ?? '');
const HISTORY_MAX = 50;

interface EntryInput {
  kind: string;
  key: string;
  name: string;
  data: unknown;
  status: string;
  disabled: boolean;
}

function cleanEntry(b: any): EntryInput {
  if (!b || typeof b !== 'object') throw new AppError('Entrée invalide', 400);
  if (!KINDS.includes(b.kind)) throw new AppError(`Genre inconnu : ${b.kind}`, 400);
  const key = typeof b.key === 'string' ? b.key.slice(0, 120) : '';
  if (!key || !/^[A-Za-z0-9_./:-]+$/.test(key)) throw new AppError('Clé invalide (lettres, chiffres, - _ . : /)', 400);
  const name = typeof b.name === 'string' ? b.name.trim().slice(0, 200) : '';
  if (!name) throw new AppError('Nom requis', 400);
  const status = STATUSES.includes(b.status) ? b.status : 'suggested';
  const data = b.data && typeof b.data === 'object' && !Array.isArray(b.data) ? b.data : {};
  if (JSON.stringify(data).length > 300_000) throw new AppError('Données trop volumineuses', 400);
  return { kind: b.kind, key, name, data, status, disabled: b.disabled === true };
}

/** Crée ou met à jour une entrée (genre + clé) ; l'état précédent va dans l'historique. */
async function upsertEntry(e: EntryInput, userId: string | undefined) {
  const existing = await db.thermalLibraryItem.findUnique({ where: { kind_key: { kind: e.kind, key: e.key } } });
  const now = new Date();
  const confirm = e.status === 'known' ? { confirmedBy: userId ?? null, confirmedAt: now } : {};
  if (!existing) return db.thermalLibraryItem.create({ data: { ...e, ...confirm, history: [] } });
  const history = Array.isArray(existing.history) ? existing.history : [];
  const before = { name: existing.name, data: existing.data, status: existing.status, disabled: existing.disabled, at: existing.updatedAt, by: existing.confirmedBy };
  return db.thermalLibraryItem.update({
    where: { id: existing.id },
    data: { ...e, ...confirm, history: [...history, before].slice(-HISTORY_MAX) },
  });
}

const forbidden = () => new AppError('Bibliothèque thermique : modification réservée aux admins, responsables techniques et ingénieurs', 403);

// GET /thermal/library — entrées ajoutées ou modifiées (la base de départ est dans le module)
router.get('/library', async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const items = await db.thermalLibraryItem.findMany({
      orderBy: [{ kind: 'asc' }, { name: 'asc' }],
      select: { id: true, kind: true, key: true, name: true, data: true, status: true, disabled: true, confirmedBy: true, confirmedAt: true, updatedAt: true },
    });
    res.json({ success: true, data: items });
  } catch (err) { next(err); }
});

// GET /thermal/library/:id/history — versions précédentes d'une entrée
router.get('/library/:id/history', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const item = await db.thermalLibraryItem.findUnique({ where: { id: req.params.id }, select: { history: true } });
    if (!item) throw new AppError('Entrée introuvable', 404);
    res.json({ success: true, data: item.history ?? [] });
  } catch (err) { next(err); }
});

// POST /thermal/library — crée ou remplace (même genre + clé)
router.post('/library', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!canEdit(req)) throw forbidden();
    const item = await upsertEntry(cleanEntry(req.body), req.user?.id);
    res.json({ success: true, data: item });
  } catch (err) { next(err); }
});

// DELETE /thermal/library/:id — supprime (une entrée de la base de départ redevient celle du module)
router.delete('/library/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!canEdit(req)) throw forbidden();
    await db.thermalLibraryItem.delete({ where: { id: req.params.id } });
    res.json({ success: true, data: null });
  } catch (err) { next(err); }
});

// POST /thermal/library/import — import d'un export JSON { entries: [...] }
router.post('/library/import', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!canEdit(req)) throw forbidden();
    const entries = Array.isArray(req.body?.entries) ? req.body.entries : null;
    if (!entries) throw new AppError('Body.entries (tableau) requis', 400);
    if (entries.length > 2000) throw new AppError('Import limité à 2 000 entrées', 400);
    const clean = entries.map(cleanEntry);
    for (const e of clean) await upsertEntry(e, req.user?.id);
    res.json({ success: true, data: { imported: clean.length } });
  } catch (err) { next(err); }
});

// ─── études (une par version de modèle) ───

function cleanStudy(b: any) {
  const out: Record<string, unknown> = {};
  if (b.name !== undefined) out.name = typeof b.name === 'string' && b.name.trim() ? b.name.slice(0, 200) : 'Étude thermique';
  if (b.modelVersionId !== undefined) out.modelVersionId = typeof b.modelVersionId === 'string' ? b.modelVersionId.slice(0, 60) : null;
  for (const [k, max] of [['settings', 500_000], ['resultsSummary', 500_000]] as const) {
    if (b[k] === undefined) continue;
    if (!b[k] || typeof b[k] !== 'object' || Array.isArray(b[k])) throw new AppError(`${k} doit être un objet`, 400);
    if (JSON.stringify(b[k]).length > max) throw new AppError(`${k} trop volumineux`, 400);
    out[k] = b[k];
  }
  if (b.status !== undefined) out.status = typeof b.status === 'string' ? b.status.slice(0, 40) : 'draft';
  return out;
}

// GET /thermal/project/:projectId/studies — études du projet (les plus récentes d'abord)
router.get('/project/:projectId/studies', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const studies = await db.thermalStudy.findMany({ where: { projectId: req.params.projectId }, orderBy: { updatedAt: 'desc' } });
    res.json({ success: true, data: studies });
  } catch (err) { next(err); }
});

// POST /thermal/project/:projectId/studies — nouvelle étude (liée à une version de modèle)
router.post('/project/:projectId/studies', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const project = await db.project.findUnique({ where: { id: req.params.projectId }, select: { id: true } });
    if (!project) throw new AppError('Projet introuvable', 404);
    const study = await db.thermalStudy.create({ data: { name: 'Étude thermique', ...cleanStudy(req.body ?? {}), projectId: req.params.projectId, createdBy: req.user?.id ?? null } });
    res.json({ success: true, data: study });
  } catch (err) { next(err); }
});

router.get('/studies/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const study = await db.thermalStudy.findUnique({ where: { id: req.params.id } });
    if (!study) throw new AppError('Étude introuvable', 404);
    res.json({ success: true, data: study });
  } catch (err) { next(err); }
});

// PUT /thermal/studies/:id — enregistrement automatique
router.put('/studies/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const study = await db.thermalStudy.update({ where: { id: req.params.id }, data: cleanStudy(req.body ?? {}) });
    res.json({ success: true, data: study });
  } catch (err) { next(err); }
});

router.delete('/studies/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await db.thermalStudy.delete({ where: { id: req.params.id } });
    res.json({ success: true, data: null });
  } catch (err) { next(err); }
});

export default router;
