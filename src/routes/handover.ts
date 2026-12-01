// src/routes/handover.ts
import { Router, Response, NextFunction } from 'express';
import { prisma } from '../config/database';
import { AuthRequest, projectWhere } from '../middleware/auth';
import { AppError } from '../utils/AppError';
import { generateHandoverPdf, generateAttestationPdf } from '../services/pdfService';
import { attestationForPdf, resolveAttestation, saveAttestation, saveCompany } from '../services/attestationService';
import { sendMail } from '../services/emailService';
import { saveProjectFilePdf } from '../utils/saveProjectFile';
import { checklistSummaries, handoverChecklist, checklistPdfData, handoverChecklistMode } from '../services/checklistService';
import crypto from 'crypto';

const router = Router();

// GET /handover — liste tous les handovers (filtrés par projet si ?projectId=)
router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const handovers = await prisma.handover.findMany({
      where: req.query.projectId ? { projectId: String(req.query.projectId) } : await projectWhere(req),
      include: {
        project: { select: { name: true, internalNumber: true } },
        siteManager: { select: { firstName: true, lastName: true } },
        items: { orderBy: { sortOrder: 'asc' } },
      },
      orderBy: { createdAt: 'desc' },
    });
    // Résumé de la check-list de montage (phase installation) du projet de chaque handover
    const summaries = await checklistSummaries(handovers.map((h) => h.projectId));
    res.json({
      success: true,
      data: handovers.map((h) => ({ ...h, checklistSummary: summaries.get(h.projectId) || null })),
    });
  } catch (err) { next(err); }
});

// ─── Attestation de bon montage (annexe V de l'arrêté du 25.07.2022), jointe au PDF une fois le client signé ───
// PUT /handover/attestation/company — coordonnées de la société pour toutes les attestations (admin / technical manager)
router.put('/attestation/company', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!['admin', 'technical_manager'].includes(req.user!.role)) throw new AppError('Réservé aux admins et technical managers', 403);
    res.json({ success: true, data: await saveCompany(req.body) });
  } catch (err) { next(err); }
});

// GET /handover/:id/attestation — valeurs (préremplies + modifiées), champs manquants, date imprimée
router.get('/:id/attestation', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const r = await resolveAttestation(req.params.id);
    if (!r) throw new AppError('Handover introuvable', 404);
    res.json({ success: true, data: r });
  } catch (err) { next(err); }
});

// PUT /handover/:id/attestation { enabled?, values? } — seuls les champs différents du préremplissage sont gardés
router.put('/:id/attestation', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const r = await saveAttestation(req.params.id, req.body, req.user?.id || null);
    if (!r) throw new AppError('Handover introuvable', 404);
    res.json({ success: true, data: r });
  } catch (err) { next(err); }
});

// GET /handover/:id/attestation/pdf[?inline=1&lang=en] — attestation seule (aperçu, impression en deux exemplaires)
router.get('/:id/attestation/pdf', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const a = await attestationForPdf(req.params.id, { force: true });
    if (!a) throw new AppError('Handover introuvable', 404);
    const pdf = await generateAttestationPdf(a, req.query.lang === 'en' ? 'en' : 'fr');
    const name = `Attestation_bon_montage_${String(a.values.eventName || 'handover').replace(/[^\w.-]+/g, '_').slice(0, 60)}.pdf`;
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `${req.query.inline === '1' ? 'inline' : 'attachment'}; filename="${name}"`);
    res.send(pdf);
  } catch (err) { next(err); }
});

// GET /handover/:id — détail complet
router.get('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const h = await prisma.handover.findUnique({
      where: { id: req.params.id },
      include: {
        project: {
          include: {
            client: true,
            technicalManager: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
            team: { include: { user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } } },
          },
        },
        siteManager: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
        items: {
          orderBy: { sortOrder: 'asc' },
          include: { photos: true, itemPhotos: true },
        },
        photos: true,
      },
    });
    if (!h) throw new AppError('Handover introuvable', 404);
    const summaries = await checklistSummaries([h.projectId]);
    if (req.access?.scope === 'client') {
      // compte client : le handover et les contacts du chantier, pas les données internes du projet / de la fiche client
      const { project, ...rest } = h as any;
      return res.json({ success: true, data: {
        ...rest, signatureToken: undefined, attestation: undefined,
        project: {
          id: project.id, name: project.name, internalNumber: project.internalNumber, address: project.address, city: project.city,
          client: project.client ? { id: project.client.id, name: project.client.name } : null,
          technicalManager: project.technicalManager, team: [],
        },
        checklistSummary: summaries.get(h.projectId) || null,
      } });
    }
    res.json({ success: true, data: { ...h, checklistSummary: summaries.get(h.projectId) || null } });
  } catch (err) { next(err); }
});

// POST /handover — créer un nouveau handover
router.post('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // Extraire et ignorer les champs inconnus par Prisma
    const {
      items,
      responsible,
      customFields,
      handoverDate,
      attestation: _attestation,
      ...handoverData
    } = req.body;

    // type de fiche : client | internal ; absent = non précisé (jamais deviné)
    if (handoverData.kind !== undefined && handoverData.kind !== null && !['client', 'internal'].includes(handoverData.kind)) throw new AppError('Type de fiche invalide (client ou internal)', 400);

    const h = await prisma.handover.create({
      data: {
        ...handoverData,
        createdById: req.user!.id,
        items: items?.length
          ? {
              create: items.map((item: any, i: number) => ({
                zoneName: item.zoneName || 'Zone ' + (i + 1),
                status:   item.status   || 'ok',
                comment:  item.comment  || null,
                sortOrder: i,
              })),
            }
          : {
              create: [{ zoneName: 'Inspection générale', status: 'ok', sortOrder: 0 }],
            },
      },
      include: {
        items: { orderBy: { sortOrder: 'asc' } },
        siteManager: { select: { firstName: true, lastName: true } },
      },
    });

    res.status(201).json({ success: true, data: h });
  } catch (err) { next(err); }
});

// PATCH /handover/:id — modifier un handover
router.patch('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const {
      items,
      responsible,
      project,
      createdBy,
      siteManagerUser,
      attestation: _attestation,
      ...data
    } = req.body;
    if (data.kind !== undefined && data.kind !== null && !['client', 'internal'].includes(data.kind)) throw new AppError('Type de fiche invalide (client ou internal)', 400);
    // place de la check-list : checklistMode body | annex | none (checklistAnnex seul = ancien écran, gardé)
    if (data.checklistMode !== undefined) {
      if (!['body', 'annex', 'none'].includes(data.checklistMode)) throw new AppError('checklistMode invalide', 400);
      data.checklistAnnex = data.checklistMode === 'annex';
    } else if (data.checklistAnnex !== undefined) {
      data.checklistAnnex = data.checklistAnnex === true;
      data.checklistMode = data.checklistAnnex ? 'annex' : 'body';
    }

    const h = await prisma.handover.update({
      where: { id: req.params.id },
      data,
    });

    // Mettre à jour les items si fournis
    if (items?.length) {
      for (const item of items) {
        if (item.id) {
          // On ne met à jour QUE les champs réellement transmis,
          // pour ne pas écraser zoneName/comment quand le front n'envoie que le statut.
          const itemData: any = {};
          if (item.zoneName !== undefined) itemData.zoneName = item.zoneName;
          if (item.status   !== undefined) itemData.status   = item.status;
          if (item.comment  !== undefined) itemData.comment  = item.comment;
          await prisma.handoverItem.updateMany({
            where: { id: item.id, handoverId: req.params.id },
            data: itemData,
          });
        }
      }
    }

    res.json({ success: true, data: h });
  } catch (err) { next(err); }
});

// POST /handover/:id/items — ajouter un nouveau point d'inspection à un handover existant
router.post('/:id/items', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { zoneName, status, comment } = req.body;
    if (!zoneName?.trim()) throw new AppError('zoneName requis', 400);

    // sortOrder = position après les items existants
    const count = await prisma.handoverItem.count({ where: { handoverId: req.params.id } });

    const item = await prisma.handoverItem.create({
      data: {
        handoverId: req.params.id,
        zoneName:   zoneName.trim(),
        status:     status || 'ok',
        comment:    comment || null,
        sortOrder:  count,
      },
      include: { photos: true, itemPhotos: true },
    });
    res.status(201).json({ success: true, data: item });
  } catch (err) { next(err); }
});

// DELETE /handover/:id
router.delete('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await prisma.handover.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (err) { next(err); }
});

// POST /handover/:id/sign — signer (client ou manager)
router.post('/:id/sign', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { type, signatureBase64 } = req.body;
    const updateData: any = {};

    if (type === 'manager') {
      updateData.managerSignatureUrl = signatureBase64;
      updateData.managerSignedAt     = new Date();
    } else if (type === 'client') {
      updateData.clientSignatureUrl = signatureBase64;
      updateData.clientSignedAt     = new Date();
    } else {
      throw new AppError('Type de signature invalide (manager ou client)', 400);
    }

    const h = await prisma.handover.update({
      where: { id: req.params.id },
      data: updateData,
    });

    // Si les deux ont signé → passer en signed
    if (h.managerSignedAt && h.clientSignedAt) {
      await prisma.handover.update({
        where: { id: req.params.id },
        data: { status: 'signed' },
      });
    }

    res.json({ success: true, data: h });
  } catch (err) { next(err); }
});

// POST /handover/:id/items/:itemId/photo — ajouter une photo sur un item
router.post('/:id/items/:itemId/photo', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { photoUrl, publicId } = req.body;
    if (!photoUrl) throw new AppError('photoUrl requis', 400);

    const photo = await prisma.handoverItemPhoto.create({
      data: {
        itemId:   req.params.itemId,
        photoUrl,
        publicId: publicId || null,
      },
    });
    res.status(201).json({ success: true, data: photo });
  } catch (err) { next(err); }
});

// PATCH /handover/:id/items/:itemId — modifier le statut d'un item
router.patch('/:id/items/:itemId', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { status, comment } = req.body;
    const item = await prisma.handoverItem.update({
      where: { id: req.params.itemId },
      data: { status, comment },
    });
    res.json({ success: true, data: item });
  } catch (err) { next(err); }
});

// POST /handover/:id/send — génère le PDF et l'envoie par email
// Body optionnel : { recipients?: string[] } — sinon utilise l'email du client du projet
router.post('/:id/send', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // Langue du PDF + email — par défaut français, mais le frontend peut passer 'en'
    const lang: 'fr' | 'en' = (req.body?.lang === 'en') ? 'en' : 'fr';

    const h = await prisma.handover.findUnique({
      where: { id: req.params.id },
      include: {
        project: { include: { client: true } },
        siteManager: { select: { firstName: true, lastName: true } },
        items: {
          orderBy: { sortOrder: 'asc' },
          include: { photos: true, itemPhotos: true },
        },
      },
    });
    if (!h) throw new AppError('Handover introuvable', 404);

    const items = h.items.map((it: any) => ({
      zoneName: it.zoneName,
      status:   it.status,
      comment:  it.comment,
      photos:   [
        ...(it.photos     || []).map((p: any) => ({ photoUrl: p.photoUrl })),
        ...(it.itemPhotos || []).map((p: any) => ({ photoUrl: p.photoUrl })),
      ],
    }));

    const pdfBuffer = await generateHandoverPdf({
      project: { name: h.project.name, internalNumber: h.project.internalNumber, address: h.project.address },
      clientName: h.clientName || h.project.client?.name || 'Client',
      siteManagerName: h.siteManager ? `${h.siteManager.firstName} ${h.siteManager.lastName}` : 'N/A',
     items,
      generalNotes: h.generalNotes,
      scopeOfWork: h.scopeOfWork,
      customFields: (h.customFields as Record<string, any> | null) || null,
      managerSignatureUrl: h.managerSignatureUrl,
      clientSignatureUrl:  h.clientSignatureUrl,
      date: h.createdAt,
      lang,
      checklist: handoverChecklistMode(h) === 'none' ? null : checklistPdfData(await handoverChecklist(h.projectId)),
      checklistAnnex: handoverChecklistMode(h) === 'annex',
      // attestation de bon montage en dernière page, seulement une fois le client signé
      attestation: await attestationForPdf(h.id),
    });
    saveProjectFilePdf(h.projectId, pdfBuffer, `Handover_${h.project.internalNumber}_${lang}.pdf`, 'handover', req.user?.id);
    const recipients = new Set<string>();
    const customList: string[] = Array.isArray(req.body?.recipients) ? req.body.recipients : [];
    if (customList.length > 0) {
      customList
        .map(e => String(e).trim().toLowerCase())
        .filter(e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
        .forEach(e => recipients.add(e));
    } else if (h.project.client?.email) {
      recipients.add(h.project.client.email);
    }

    if (recipients.size === 0) throw new AppError('Aucun destinataire valide (client sans email et aucun email manuel)', 400);

    // Email body localisé
    const dateStr = new Date(h.createdAt).toLocaleDateString(lang === 'en' ? 'en-US' : 'fr-FR');
    const greeting   = lang === 'en' ? 'Hello,'                                      : 'Bonjour,';
    const bodyLine   = lang === 'en' ? 'Please find attached the handover report for the project' : 'Veuillez trouver ci-joint le rapport de handover pour le projet';
    const dateLabel  = lang === 'en' ? 'Date'                                        : 'Date';
    const signature  = lang === 'en' ? 'Best regards,<br>The VIEWBOX team'           : 'Cordialement,<br>L\'équipe VIEWBOX';
    const subject    = lang === 'en'
      ? `[VEM] Handover Report — ${h.project.name} (${h.project.internalNumber})`
      : `[VEM] Rapport de handover — ${h.project.name} (${h.project.internalNumber})`;

    await sendMail({
      to: Array.from(recipients),
      subject,
      html: `<p>${greeting}</p>
<p>${bodyLine} <strong>${h.project.name}</strong> (réf. ${h.project.internalNumber}).</p>
<p>${dateLabel} : ${dateStr}</p>
<p>${signature}</p>`,
      attachments: [{
        filename: `Handover_${h.project.internalNumber}.pdf`,
        content: pdfBuffer,
        contentType: 'application/pdf',
      }],
    });

    res.json({ success: true, data: { sentTo: recipients.size, recipients: Array.from(recipients) } });
  } catch (err) { next(err); }
});
// GET /handover/:id/pdf?lang=fr|en — télécharge le PDF (sans envoyer d'email)
router.get('/:id/pdf', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const lang: 'fr' | 'en' = (req.query.lang === 'en') ? 'en' : 'fr';

    const h = await prisma.handover.findUnique({
      where: { id: req.params.id },
      include: {
        project: { include: { client: true } },
        siteManager: { select: { firstName: true, lastName: true } },
        items: {
          orderBy: { sortOrder: 'asc' },
          include: { photos: true, itemPhotos: true },
        },
      },
    });
    if (!h) throw new AppError('Handover introuvable', 404);

    const items = h.items.map((it: any) => ({
      zoneName: it.zoneName,
      status:   it.status,
      comment:  it.comment,
      photos:   [
        ...(it.photos     || []).map((p: any) => ({ photoUrl: p.photoUrl })),
        ...(it.itemPhotos || []).map((p: any) => ({ photoUrl: p.photoUrl })),
      ],
    }));

   const pdfBuffer = await generateHandoverPdf({
      project: { name: h.project.name, internalNumber: h.project.internalNumber, address: h.project.address },
      clientName: h.clientName || h.project.client?.name || 'Client',
      siteManagerName: h.siteManager ? `${h.siteManager.firstName} ${h.siteManager.lastName}` : 'N/A',
    items,
      generalNotes: h.generalNotes,
      scopeOfWork: h.scopeOfWork,
      customFields: (h.customFields as Record<string, any> | null) || null,
      managerSignatureUrl: h.managerSignatureUrl,
      clientSignatureUrl:  h.clientSignatureUrl,
      date: h.createdAt,
      lang,
      checklist: handoverChecklistMode(h) === 'none' ? null : checklistPdfData(await handoverChecklist(h.projectId)),
      checklistAnnex: handoverChecklistMode(h) === 'annex',
      // attestation de bon montage en dernière page, seulement une fois le client signé
      attestation: await attestationForPdf(h.id),
    });

    const filename = `Handover_${h.project.internalNumber}_${lang}.pdf`;
    saveProjectFilePdf(h.projectId, pdfBuffer, filename, 'handover', req.user?.id);
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(pdfBuffer);
  } catch (err) { next(err); }
});
// POST /handover/:id/signature-token — génère un nouveau token de signature (single-use)
// Invalide automatiquement tout token précédent pour le même handover.
// Si la check-list de montage (installation) a des points critiques ouverts ou « À vérifier », renvoie 409
// avec data.checklist ; seuls admin / technical_manager peuvent passer outre avec { force: true }.
const SIGNATURE_FORCE_ROLES = ['admin', 'technical_manager'];
router.post('/:id/signature-token', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const h = await prisma.handover.findUnique({ where: { id: req.params.id } });
    if (!h) throw new AppError('Handover introuvable', 404);

    // check-list retirée du handover : elle ne bloque pas la signature
    const summary = handoverChecklistMode(h) === 'none' ? undefined : (await checklistSummaries([h.projectId])).get(h.projectId);
    if (summary && (summary.criticalOpen > 0 || summary.pending > 0)) {
      const canForce = SIGNATURE_FORCE_ROLES.includes(req.user!.role);
      if (req.body?.force !== true || !canForce) {
        const parts = [
          summary.criticalOpen ? `${summary.criticalOpen} point(s) critique(s) non validé(s)` : '',
          summary.pending ? `${summary.pending} point(s) « À vérifier »` : '',
        ].filter(Boolean).join(' et ');
        return res.status(409).json({
          success: false,
          error: `Check-list de montage incomplète : ${parts}.${canForce ? '' : ' Seul un admin ou un technical manager peut générer le lien quand même.'}`,
          data: { checklist: summary, canForce, projectId: h.projectId },
        });
      }
    }

    // Génère un token cryptographique URL-safe (43 caractères)
    const token = crypto.randomBytes(32).toString('base64url');
    // langue de la page de signature, du PDF signé et de l'e-mail envoyé après la signature
    const lang = req.body?.lang === 'en' ? 'en' : 'fr';

    await prisma.handover.update({
      where: { id: req.params.id },
      data: {
        signatureToken: token,
        signatureTokenUsed: false,
        signatureTokenCreatedAt: new Date(),
        signatureLang: lang,
      },
    });

    res.json({ success: true, data: { token, lang } });
  } catch (err) { next(err); }
});
export default router;