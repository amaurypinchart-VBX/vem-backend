// Logique pure de l'état du projet (src/services/projectStateLogic.ts) — npm run test:project-review
import assert from 'node:assert/strict';
import { computeProjectState, handoverRequirement, journalSignals, StateInput } from '../src/services/projectStateLogic';

const NOW = new Date('2026-12-01T10:00:00Z');
let n = 0;
function test(name: string, fn: () => void) {
  try { fn(); n++; console.log(`✔ ${name}`); }
  catch (e) { console.error(`✘ ${name}`); throw e; }
}

function base(over: Partial<StateInput> = {}, project: Partial<StateInput['project']> = {}): StateInput {
  return {
    project: {
      id: 'p1', name: 'Xiaomi Hangar Y Paris 2026', internalNumber: '6078RXIAOVIE', status: 'completed',
      installationStart: '2026-11-12T07:00:00Z', installationEnd: '2026-11-15T17:00:00Z',
      dismantlingStart: '2026-11-18T07:00:00Z', dismantlingEnd: '2026-11-19T17:00:00Z',
      workersCount: 8, closure: null, ...project,
    },
    tasks: [], checklists: [], handovers: [], dailyReports: [], tickets: [], remarks: [], team: [], followups: [],
    ...over,
  };
}

const day = (d: string, workers: number, texts: string[], phase = 'installation') => ({
  id: `r-${d}`, reportDate: `${d}T08:00:00Z`, phase, workersPresent: workers, generalNotes: null,
  entries: texts.map((t, i) => ({ id: `e-${d}-${i}`, time: `0${8 + i}:00`, text: t })),
});

// 1. projet avec 0 tâche : pas de division par zéro, pas de validation implicite
test('0 tâche : « Aucune tâche renseignée », ni 0 % ni 100 %', () => {
  const s = computeProjectState(base(), NOW);
  assert.equal(s.work.tasks.state, 'none');
  assert.equal(s.work.tasks.label, 'Aucune tâche renseignée');
  assert.equal(s.work.headline.label, 'Non renseigné');
  assert.ok(!/NaN|Infinity/.test(JSON.stringify(s)));
  assert.ok(!/%/.test(s.work.headline.label) && !/%/.test(s.work.tasks.label));
  assert.equal(s.closure.complete, false);
});

// 2. tâches et check-list : dénominateurs indépendants et libellés exacts
test('tâches et check-list : deux dénominateurs, deux libellés', () => {
  const items = [...Array(55).fill({ status: 'ok' }), ...Array(5).fill({ status: 'na' })];
  const s = computeProjectState(base({
    tasks: [{ status: 'done' }, { status: 'todo' }, { status: 'cancelled' }],
    checklists: [{ phase: 'installation', validatedAt: null, items }],
  }), NOW);
  assert.equal(s.work.tasks.label, '1 / 2 tâches terminées');
  const cl = s.work.checklists[0];
  assert.equal(cl.indicator.label, '60 / 60 points clos (100 %)');
  assert.match(cl.indicator.detail!, /5 points N\.A\. comptent comme clos/);
  assert.match(cl.indicator.basis!, /points OK ou N\.A\. \/ points configurés/);
  assert.match(s.work.headline.label, /^Montage : 60 \/ 60/);
});

// 3. projet à 100 % avec réception en brouillon
test('montage à 100 % + réceptions en brouillon : deux volets séparés', () => {
  const s = computeProjectState(base({
    checklists: [{ phase: 'installation', items: Array(60).fill({ status: 'ok' }) }],
    handovers: [
      { id: 'h1', kind: null, status: 'draft', clientName: 'Mme Cliente', createdAt: '2026-11-16T09:00:00Z', items: [{ id: 'i1', zoneName: 'Inspection générale', status: 'ok' }] },
      { id: 'h2', kind: null, status: 'draft', clientName: 'Site Manager', createdAt: '2026-11-16T10:00:00Z', items: [{ id: 'i2', zoneName: 'Toiture', status: 'remark', comment: 'petite fuite' }] },
    ],
  }), NOW);
  assert.equal(s.work.headline.tone, 'ok');
  assert.equal(s.reception.state, 'draft');
  assert.equal(s.reception.label, 'En attente : 2 fiches en brouillon');
  assert.match(s.reception.detail!, /Type non précisé sur 2 fiches/);
  assert.equal(s.reception.reservesTotal, 1);
  const req = s.closure.requirements.find((r) => r.key === 'clientReception')!;
  assert.equal(req.state, 'pending');
  assert.match(s.legacyStatus.note!, /ne prouve pas que tous les volets sont clôturés/);
});

// 4. réception interne et client : exigences selon le type
test('réception interne : signature Viewbox seule ; client : deux signatures', () => {
  const internal = { id: 'a', kind: 'internal', status: 'draft', createdAt: '2026-11-16', managerSignedAt: '2026-11-16', items: [] };
  const clientH = { id: 'b', kind: 'client', status: 'draft', createdAt: '2026-11-16', managerSignedAt: '2026-11-16', items: [] };
  assert.equal(handoverRequirement(internal).complete, true);
  assert.equal(handoverRequirement(clientH).complete, false);
  const s = computeProjectState(base({ handovers: [internal, { ...clientH, clientSignedAt: '2026-11-16' }] }), NOW);
  assert.equal(s.reception.state, 'signed');
  // une fiche interne signée ne remplace pas la réception client
  const s2 = computeProjectState(base({ handovers: [internal] }), NOW);
  assert.equal(s2.reception.state, 'internal_only');
  assert.equal(s2.closure.requirements.find((r) => r.key === 'clientReception')!.state, 'pending');
});

// 5. date de démontage sans réalisation confirmée
test('démontage daté, passé, sans journal ni confirmation : non effectué', () => {
  const s = computeProjectState(base(), NOW);
  assert.equal(s.dismantling.state, 'date_passed_unconfirmed');
  assert.equal(s.dismantling.label, 'Date passée, réalisation non confirmée');
  assert.match(s.dismantling.detail!, /un démontage daté n’est pas un démontage effectué/);
  assert.match(s.dismantling.detail!, /Statut du projet « Terminé » \(saisi à la main\)/);
  const confirmed = computeProjectState(base({}, { closure: { dismantlingDone: { at: '2026-11-19T18:00:00Z', byName: 'A. Pinchart' } } }), NOW);
  assert.equal(confirmed.dismantling.state, 'done_confirmed');
  const checked = computeProjectState(base({ checklists: [{ phase: 'dismantling', validatedAt: '2026-11-19', items: [{ status: 'ok' }] }] }), NOW);
  assert.equal(checked.dismantling.state, 'done_checked');
  const future = computeProjectState(base({}, { dismantlingStart: '2027-01-10', dismantlingEnd: '2027-01-11' }), NOW);
  assert.equal(future.dismantling.state, 'planned');
});

// 6. journaux mentionnant des fuites sans ticket
test('fuites dans les journaux, aucun ticket : pas de conclusion « aucun problème »', () => {
  const s = computeProjectState(base({ dailyReports: [day('2026-11-14', 7, ['Petites fuites sur la toiture, roof tape posé'])] }), NOW);
  assert.equal(s.maintenance.state, 'no_ticket_but_mentions');
  assert.match(s.maintenance.detail!, /L’absence de ticket ne prouve pas l’absence de problème/);
  assert.equal(s.maintenance.signals[0].category, 'leak');
  const none = computeProjectState(base(), NOW);
  assert.equal(none.maintenance.label, 'Aucun ticket enregistré');
  assert.notEqual(none.maintenance.tone, 'ok');
});

// 7. effectif prévu ≠ effectif journalier : pas d'erreur automatique
test('8 prévus, 7 déclarés, 6 nommés : notions séparées, écart de périmètre', () => {
  const s = computeProjectState(base({
    dailyReports: ['2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15'].map((d) => day(d, 7, ['montage'])),
    team: [
      { role: 'Site manager', userRole: 'site_manager' }, { role: 'Pilote', userRole: 'installer' }, { role: 'Chef de projet', userRole: 'project_manager' },
      { role: 'Sales', userRole: 'sales_engineer' }, { role: 'TM', userRole: 'technical_manager' }, { role: 'Monteur', userRole: 'installer' },
    ],
  }), NOW);
  assert.equal(s.staffing.planned.value, 8);
  assert.equal(s.staffing.present.max, 7);
  assert.equal(s.staffing.named.value, 6);
  assert.match(s.staffing.named.detail!, /ni le nombre de pilotes ni l’effectif présent/);
  assert.equal(s.staffing.comparison.state, 'scope_difference');
  assert.notEqual(s.staffing.comparison.tone, 'missing');
  assert.match(s.staffing.comparison.detail!, /ce n’est pas une erreur en soi/);
});

// 8. ancien projet : données sans colonnes nouvelles, statut « completed », fiche signée
test('ancien projet : calcul sans closure ni type de fiche, rien d’inventé', () => {
  const s = computeProjectState(base({
    handovers: [{ id: 'old', status: 'signed', createdAt: '2025-06-01', clientSignedAt: '2025-06-01', managerSignedAt: '2025-06-01', items: [{ id: 'z', zoneName: 'Général', status: 'ok' }] }],
    dailyReports: [day('2025-05-30', 4, ['ok'])],
  }, { installationStart: '2025-05-28', installationEnd: '2025-05-31', dismantlingStart: null, dismantlingEnd: null }), NOW);
  assert.equal(s.reception.state, 'signed');
  assert.equal(s.reception.handovers[0].kind, 'unspecified');
  assert.equal(s.dismantling.state, 'not_planned');
  assert.equal(s.closure.requirements.find((r) => r.key === 'dismantling')!.required, false);
  assert.equal(s.closure.complete, true);
  assert.equal(s.closure.state, 'ready'); // documents présents, mais clôture non validée : jamais déclarée à la place de quelqu'un
});

test('réserves : levée comptée seulement avec preuve', () => {
  const s = computeProjectState(base({
    handovers: [{ id: 'h', status: 'signed', createdAt: '2026-11-16', clientSignedAt: '2026-11-16', managerSignedAt: '2026-11-16', items: [{ id: 'z1', zoneName: 'Toit', status: 'remark' }, { id: 'z2', zoneName: 'Porte', status: 'defect' }] }],
    followups: [
      { id: 'f1', kind: 'reserve', status: 'done', sourceType: 'handover_item', sourceId: 'z1', proofNote: 'photo après réparation' },
      { id: 'f2', kind: 'reserve', status: 'done', sourceType: 'handover_item', sourceId: 'z2' },
    ],
  }), NOW);
  assert.equal(s.reception.state, 'signed_with_reserves');
  assert.equal(s.reception.reservesLifted, 1);
  assert.equal(s.closure.requirements.find((r) => r.key === 'reserves')!.state, 'pending');
});

test('mentions des journaux : catégories et extrait', () => {
  const sig = journalSignals([day('2026-11-12', 7, [
    'Camions qui attendent à l’entrée, accès encombré',
    'La grue prévue jusqu’à 16h quitte le site à 17h30',
    'Peinture intérieure arrêtée à la demande de la cliente (odeur)',
    'Gel le matin, humidité sur les panneaux',
    'Plafonds à adapter sur place, tests de bardage',
  ])]);
  const cats = new Set(sig.map((s) => s.category));
  for (const c of ['logistics', 'lifting', 'client', 'weather', 'adaptation']) assert.ok(cats.has(c), c);
});

console.log(`\n${n} tests OK`);
