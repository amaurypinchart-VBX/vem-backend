// src/services/projectState.ts — lecture en base des données de l'état du projet (logique : projectStateLogic.ts)
import { prisma } from '../config/database';
import { AppError } from '../utils/AppError';
import { ClosureData, computeProjectState, ProjectState, StateInput } from './projectStateLogic';

const db = prisma as any;

/** Données brutes d'un projet pour computeProjectState (pas de téléphone ni d'e-mail). */
export async function loadStateInput(projectId: string): Promise<StateInput & { raw: { project: any } }> {
  const p = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      id: true, name: true, internalNumber: true, status: true,
      installationStart: true, installationEnd: true, dismantlingStart: true, dismantlingEnd: true,
      workersCount: true, address: true, city: true, scope: true, installNotes: true, dismantleNotes: true,
      description: true, specialInstructions: true, createdAt: true, updatedAt: true, clientId: true,
    },
  });
  if (!p) throw new AppError('Projet introuvable', 404);
  // colonne ajoutée par SQL (client Prisma local éventuellement ancien) : lue à part
  const closureRow: Array<{ closure: ClosureData | null }> = await prisma.$queryRawUnsafe(`SELECT "closure" FROM "projects" WHERE "id" = $1`, projectId).catch(() => [] as any);
  const closure = closureRow[0]?.closure ?? null;

  const [tasks, checklists, handovers, handoverKinds, dailyReports, tickets, remarks, team, followups, timesheets] = await Promise.all([
    prisma.task.findMany({ where: { projectId }, select: { status: true, taskDate: true } }),
    prisma.projectChecklist.findMany({ where: { projectId }, select: { phase: true, validatedAt: true, items: { select: { status: true, critical: true } } } }),
    prisma.handover.findMany({
      where: { projectId },
      select: {
        id: true, status: true, clientName: true, createdAt: true, clientSignedAt: true, managerSignedAt: true,
        signatureToken: true, signatureTokenUsed: true, generalNotes: true,
        items: { orderBy: { sortOrder: 'asc' }, select: { id: true, zoneName: true, status: true, comment: true } },
      },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.$queryRawUnsafe(`SELECT "id", "kind" FROM "handovers" WHERE "project_id" = $1`, projectId).catch(() => [] as any) as Promise<Array<{ id: string; kind: string | null }>>,
    prisma.dailyReport.findMany({
      where: { projectId },
      select: {
        id: true, reportDate: true, phase: true, workersPresent: true, generalNotes: true, weather: true,
        entries: { select: { id: true, entryTime: true, description: true }, orderBy: { entryTime: 'asc' } },
      },
      orderBy: { reportDate: 'asc' },
    }),
    prisma.ticket.findMany({ where: { projectId }, select: { status: true, urgency: true } }),
    prisma.clientRemark.findMany({ where: { projectId }, select: { status: true } }),
    prisma.projectTeam.findMany({ where: { projectId }, select: { role: true, isLead: true, phase: true, user: { select: { role: true } } } }),
    db.projectFollowup.findMany({ where: { projectId }, select: { id: true, kind: true, status: true, dueDate: true, sourceType: true, sourceId: true, proofNote: true, proofUrl: true } }).catch(() => []),
    db.siteTimesheet.findMany({ where: { projectId }, select: { workDate: true, status: true, present: true } }).catch(() => []),
  ]);
  const kindOf = new Map(handoverKinds.map((h) => [h.id, h.kind]));

  return {
    raw: { project: p },
    project: {
      id: p.id, name: p.name, internalNumber: p.internalNumber, status: String(p.status),
      installationStart: p.installationStart, installationEnd: p.installationEnd,
      dismantlingStart: p.dismantlingStart, dismantlingEnd: p.dismantlingEnd,
      workersCount: p.workersCount, closure,
    },
    tasks: tasks.map((t) => ({ status: String(t.status), taskDate: t.taskDate })),
    checklists: checklists.map((c) => ({ phase: c.phase, validatedAt: c.validatedAt, items: c.items })),
    handovers: handovers.map((h) => ({
      id: h.id, kind: kindOf.get(h.id) ?? null, status: h.status, clientName: h.clientName, createdAt: h.createdAt,
      clientSignedAt: h.clientSignedAt, managerSignedAt: h.managerSignedAt,
      signatureLinkSent: !!h.signatureToken && !h.signatureTokenUsed, generalNotes: h.generalNotes,
      items: h.items,
    })),
    dailyReports: dailyReports.map((r) => ({
      id: r.id, reportDate: r.reportDate, phase: r.phase, workersPresent: r.workersPresent, generalNotes: r.generalNotes,
      entries: r.entries.map((e) => ({ id: e.id, time: e.entryTime, text: e.description })),
    })),
    tickets: tickets.map((t) => ({ status: String(t.status), urgency: String(t.urgency) })),
    remarks,
    team: team.map((m) => ({ role: m.role, isLead: m.isLead, phase: m.phase, userRole: m.user ? String(m.user.role) : null })),
    followups: followups as StateInput['followups'],
    timesheets: (timesheets || []).map((t: any) => ({
      date: String(t.workDate),
      status: t.status,
      present: Array.isArray(t.present) ? t.present.length : 0,
    })),
  };
}

export async function projectState(projectId: string, now = new Date()): Promise<ProjectState> {
  const input = await loadStateInput(projectId);
  return computeProjectState(input, now);
}
