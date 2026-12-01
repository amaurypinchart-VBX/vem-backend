// ═══════════════════════════════════════════════════════════════════════════
// État du projet par volet, clôture, suivi du chantier, analyse opérationnelle IA
// (A. Pinchart 01.12.2026). API : /api/v1/project-review (src/routes/projectReview.ts).
//   - carte « 🧭 État du projet » en haut de l'onglet Infos (#detail-state-card) : un volet = une donnée nommée,
//     « Non renseigné » / « Non vérifié » plutôt qu'une réussite par défaut ;
//   - fenêtre « 📌 Suivi du chantier » : écarts de planning, livraisons, levage, réserves (preuve de levée)… ;
//   - fenêtre « 🔎 Analyse du projet » : lancer, suivre, lire (faits / interprétations / actions), ouvrir une source,
//     valider (relecture humaine), transformer des recommandations en actions (sans doublon).
// Chargé avant 21-mobile-ui.js (qui reste le dernier).
// ═══════════════════════════════════════════════════════════════════════════

const PR_ROLES = ['admin', 'technical_manager', 'project_manager', 'engineer', 'sales_engineer', 'warehouse', 'site_manager'];
const PR_TONE = { ok: 'badge-green', pending: 'badge-amber', missing: 'badge-red', none: 'badge-muted', na: 'badge-muted', warn: 'badge-amber' };
const PR_CACHE = {};

function canUseProjectReview() {
  return !!CURRENT_USER && PR_ROLES.includes(CURRENT_USER.role);
}

(function prStyles() {
  if (document.getElementById('pr-styles')) return;
  const st = document.createElement('style');
  st.id = 'pr-styles';
  st.textContent = `
    .pr-row{display:grid;grid-template-columns:minmax(120px,170px) minmax(140px,230px) 1fr;gap:10px;align-items:start;padding:8px 0;border-bottom:1px solid var(--border);}
    .pr-row:last-child{border-bottom:none;}
    .pr-volet{font-weight:700;font-size:13px;}
    .pr-detail{font-size:12px;color:var(--text2);line-height:1.45;}
    .pr-basis{font-size:11px;color:var(--text3);margin-top:3px;}
    .pr-note{border-radius:8px;padding:8px 12px;font-size:12px;margin:8px 0;line-height:1.45;}
    .pr-note.fact{background:rgba(72,149,239,.10);border:1px solid rgba(72,149,239,.3);}
    .pr-note.interp{background:rgba(244,162,97,.10);border:1px solid rgba(244,162,97,.35);}
    .pr-note.ok{background:rgba(45,198,83,.10);border:1px solid rgba(45,198,83,.35);}
    .pr-note.bad{background:rgba(230,57,70,.10);border:1px solid rgba(230,57,70,.35);}
    .pr-chip{display:inline-block;font-size:11px;font-weight:700;padding:1px 7px;margin:2px 3px 0 0;border-radius:99px;border:1px solid var(--border);background:var(--bg3);color:var(--blue);cursor:pointer;}
    .pr-chip:hover{border-color:var(--blue);}
    .pr-sec{margin:16px 0 6px;font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.6px;color:var(--text3);}
    .pr-item{border:1px solid var(--border);border-radius:var(--radius);padding:10px 12px;margin-bottom:8px;background:var(--bg3);}
    .pr-k{font-size:11px;font-weight:700;color:var(--text3);text-transform:uppercase;letter-spacing:.4px;}
    .pr-table{width:100%;border-collapse:collapse;font-size:12px;}
    .pr-table th{text-align:left;font-size:11px;color:var(--text3);font-weight:700;padding:6px;border-bottom:1px solid var(--border);}
    .pr-table td{padding:6px;border-bottom:1px solid var(--border);vertical-align:top;}
    @media (max-width:768px){.pr-row{grid-template-columns:1fr;gap:4px;}}
  `;
  document.head.appendChild(st);
})();

const prEsc = (s) => (typeof esc === 'function' ? esc(s) : String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
const prBadge = (ind) => `<span class="badge ${PR_TONE[ind.tone] || 'badge-muted'}" style="white-space:normal;text-align:left;">${prEsc(ind.label)}</span>`;
const prDay = (d) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—');
const prDayTime = (d) => (d ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

// ─── carte « État du projet » (onglet Infos) ──────────────────────────────────

async function loadProjectStateCard(projectId) {
  const el = document.getElementById('detail-state-card');
  const btn = document.getElementById('detail-analysis-btn');
  if (btn) btn.style.display = canUseProjectReview() ? '' : 'none';
  if (!el) return;
  if (!canUseProjectReview()) { el.innerHTML = ''; return; }
  const res = await api('GET', `/project-review/${projectId}/state`);
  if (CURRENT_PROJECT_ID && CURRENT_PROJECT_ID !== projectId) return;
  if (!res?.success) { el.innerHTML = ''; return; }
  PR_CACHE[projectId] = res.data;
  el.innerHTML = renderProjectStateCard(projectId, res.data);
}

function prVolet(name, ind, extra = '') {
  return `<div class="pr-row">
    <div class="pr-volet">${prEsc(name)}</div>
    <div>${prBadge(ind)}</div>
    <div><div class="pr-detail">${prEsc(ind.detail || '')}${extra}</div>${ind.basis ? `<div class="pr-basis">Base : ${prEsc(ind.basis)}</div>` : ''}</div>
  </div>`;
}

function renderProjectStateCard(projectId, d) {
  const s = d.state;
  const reserves = s.reception.handovers.flatMap((h) => h.reserves.map((r) => ({ ...r, date: h.date })));
  const reservesHtml = reserves.length ? `<div style="margin-top:6px;">${reserves.map((r) => `
      <div style="font-size:12px;margin-top:3px;">• ${prEsc(r.zone)} (${prDay(r.date)})${r.comment ? ` — ${prEsc(r.comment)}` : ''}
        ${r.lifted ? '<span class="badge badge-green">levée avec preuve</span>' : r.followupId ? '<span class="badge badge-amber">suivie</span>' : (d.canWrite ? `<button class="btn btn-ghost btn-sm" style="padding:2px 8px;font-size:11px;" data-zone="${prEsc(r.zone)}" onclick="prFollowReserve('${projectId}','${r.itemId}',this.dataset.zone)">📌 Suivre</button>` : '')}</div>`).join('')}</div>` : '';
  const kindsHtml = s.reception.handovers.length ? `<div style="margin-top:6px;">${s.reception.handovers.map((h) => `<div style="font-size:12px;">• ${prDay(h.date)} — ${prEsc(h.kindLabel)} : ${prBadge(h.indicator)} <span style="color:var(--text3);">(${prEsc(h.requirement)})</span></div>`).join('')}</div>` : '';
  const signals = s.maintenance.signals.length ? `<details style="margin-top:6px;"><summary style="cursor:pointer;font-size:12px;color:var(--text3);">${s.maintenance.signals.length} mention(s) repérée(s) dans les journaux — à relire</summary>
      ${s.maintenance.signals.map((x) => `<div style="font-size:12px;margin-top:4px;"><span class="badge badge-muted">${prEsc(x.categoryLabel)}</span> ${prDay(x.date)}${x.time ? ' ' + prEsc(x.time) : ''} — ${prEsc(x.excerpt)} <a href="#" onclick="event.preventDefault();openDailyDetail('${x.reportId}','${projectId}')">ouvrir</a></div>`).join('')}</details>` : '';
  const reqs = s.closure.requirements.map((r) => `
      <label style="display:flex;gap:8px;align-items:flex-start;font-size:12px;margin-top:4px;">
        <input type="checkbox" ${r.required ? 'checked' : ''} ${d.canWrite ? '' : 'disabled'} onchange="prSetRequired('${projectId}','${r.key}',this.checked)">
        <span><strong>${prEsc(r.label)}</strong>${r.required !== r.defaultRequired ? ' <span style="color:var(--text3);">(réglé à la main)</span>' : ''} —
          <span class="badge ${r.state === 'ok' ? 'badge-green' : r.state === 'not_required' ? 'badge-muted' : r.state === 'missing' ? 'badge-red' : 'badge-amber'}">${r.state === 'ok' ? 'présent' : r.state === 'not_required' ? 'non requis' : r.state === 'missing' ? 'manquant' : 'en attente'}</span>
          <span style="color:var(--text3);">${prEsc(r.detail)}</span></span>
      </label>`).join('');
  const dism = s.dismantling.state;
  const canConfirmDism = d.canWrite && !['done_confirmed', 'done_checked', 'not_planned', 'planned'].includes(dism);
  return `
    <div class="card" style="margin-bottom:14px;">
      <div class="card-header">
        <span class="card-title">🧭 État du projet</span>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn btn-ghost btn-sm" onclick="openFollowups('${projectId}')">📌 Suivi du chantier${s.followups.open ? ` (${s.followups.open})` : ''}</button>
          <button class="btn btn-primary btn-sm" onclick="openProjectAnalysis('${projectId}')">🔎 Analyser le projet</button>
        </div>
      </div>
      <div class="card-body" style="padding:10px 18px;">
        <div class="pr-note fact">Chaque volet est calculé sur des données nommées. Une liste vide n’est jamais une réussite : « Non renseigné » veut dire que VEM n’a pas l’information.</div>
        ${s.legacyStatus.note ? `<div class="pr-note interp">⚠️ ${prEsc(s.legacyStatus.note)}</div>` : ''}
        ${prVolet('Avancement des travaux', s.work.headline)}
        ${prVolet('Tâches', s.work.tasks)}
        ${s.work.checklists.map((c) => prVolet(`Check-list ${c.label.toLowerCase()}`, c.indicator)).join('')}
        ${prVolet('Réception', s.reception, kindsHtml + reservesHtml)}
        ${prVolet('Maintenance / SAV', s.maintenance, signals)}
        ${prVolet('Démontage', s.dismantling, canConfirmDism ? ` <button class="btn btn-ghost btn-sm" style="padding:2px 8px;font-size:11px;margin-top:4px;" onclick="prConfirmDismantling('${projectId}')">✅ Confirmer la fin du démontage</button>` : (dism === 'done_confirmed' && d.canWrite ? ` <a href="#" style="font-size:11px;" onclick="event.preventDefault();prUndoDismantling('${projectId}')">annuler la confirmation</a>` : ''))}
        ${prVolet('Effectif prévu', s.staffing.planned)}
        ${prVolet('Équipe nommée', s.staffing.named)}
        ${prVolet('Effectif déclaré', s.staffing.present)}
        ${prVolet('Prévu / déclaré', s.staffing.comparison)}
        ${prVolet('Suivi financier', s.financial)}
        <div class="pr-row">
          <div class="pr-volet">Clôture documentaire</div>
          <div>${prBadge(s.closure)}</div>
          <div>
            <div class="pr-detail">Documents requis pour ce projet (cocher / décocher selon le type de projet) :</div>
            ${reqs}
            <div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;">
              ${d.canWrite && s.closure.complete && !s.closure.closedAt ? `<button class="btn btn-primary btn-sm" onclick="prCloseProject('${projectId}')">🗂 Valider la clôture documentaire</button>` : ''}
              ${d.canWrite && s.closure.closedAt ? `<button class="btn btn-ghost btn-sm" onclick="prReopenClosure('${projectId}')">↺ Rouvrir la clôture</button>` : ''}
            </div>
          </div>
        </div>
      </div>
    </div>`;
}

async function prPutClosure(projectId, body) {
  const res = await api('PUT', `/project-review/${projectId}/closure`, body);
  if (!res?.success) { toast(res?.error || 'Enregistrement impossible', 'error'); return false; }
  PR_CACHE[projectId] = { ...(PR_CACHE[projectId] || {}), state: res.data.state };
  const el = document.getElementById('detail-state-card');
  if (el && CURRENT_PROJECT_ID === projectId) el.innerHTML = renderProjectStateCard(projectId, PR_CACHE[projectId]);
  return true;
}
function prSetRequired(projectId, key, on) { prPutClosure(projectId, { required: { [key]: !!on } }); }
async function prConfirmDismantling(projectId) {
  const at = prompt('Date de fin du démontage (AAAA-MM-JJ) :', new Date().toISOString().slice(0, 10));
  if (!at) return;
  const note = prompt('Note (facultatif) : contrôle fait, modules rentrés, réparations à prévoir…', '') || null;
  if (await prPutClosure(projectId, { dismantlingDone: { at: `${at}T18:00:00`, note } })) toast('Fin du démontage confirmée ✅', 'success');
}
async function prUndoDismantling(projectId) {
  if (!confirm('Retirer la confirmation de fin du démontage ?')) return;
  prPutClosure(projectId, { dismantlingDone: null });
}
async function prCloseProject(projectId) {
  const note = prompt('Clôture documentaire — note (facultatif) :', '');
  if (note === null) return;
  if (await prPutClosure(projectId, { close: true, note })) toast('Clôture documentaire validée ✅', 'success');
}
async function prReopenClosure(projectId) {
  if (!confirm('Rouvrir la clôture documentaire ?')) return;
  prPutClosure(projectId, { close: false });
}
async function prFollowReserve(projectId, itemId, zone) {
  const res = await api('POST', `/project-review/${projectId}/followups`, { kind: 'reserve', title: `Réserve : ${zone}`, sourceType: 'handover_item', sourceId: itemId });
  if (!res?.success) { toast(res?.error || 'Erreur', 'error'); return; }
  toast(res.existing ? 'Cette réserve est déjà suivie' : 'Réserve ajoutée au suivi du chantier', 'success');
  openFollowups(projectId, res.data.id);
  loadProjectStateCard(projectId);
}

// ─── suivi du chantier ────────────────────────────────────────────────────────

const PR_FOLLOW_FIELDS = {
  schedule_gap: { hint: 'Écart entre prévu et réel, avec son motif.', fields: ['plannedAt', 'actualAt', 'reason'] },
  delivery: { hint: 'Livraison : créneau d’accès, zone de stockage, ordre de déchargement.', fields: ['plannedAt', 'actualAt', 'reason', 'd:slot', 'd:storageZone', 'd:sequence'] },
  lifting: { hint: 'Moyen de levage, plage prévue / réelle, jalon dont il dépend.', fields: ['plannedAt', 'actualAt', 'reason', 'd:equipment', 'd:milestone'] },
  warehouse_check: { hint: 'Contrôle du matériel en entrepôt, point à adapter avant départ.', fields: ['ownerName', 'dueDate', 'd:item'] },
  client_decision: { hint: 'Décision du client (qui, quand, conséquence).', fields: ['actualAt', 'ownerName', 'd:decidedBy'] },
  dependency: { hint: 'Dépendance à un autre prestataire.', fields: ['ownerName', 'dueDate', 'd:provider'] },
  reserve: { hint: 'Réserve : responsable, échéance, preuve de levée (obligatoire pour lever).', fields: ['ownerName', 'dueDate'] },
  dismantling_return: { hint: 'Retour du démontage : dégât constaté, réparation avant réemploi.', fields: ['ownerName', 'dueDate', 'd:item', 'd:repair', 'd:reusable'] },
  action: { hint: 'Action d’amélioration.', fields: ['ownerName', 'dueDate', 'priority'] },
};
const PR_FIELD_LABELS = {
  plannedAt: 'Prévu le', actualAt: 'Réel le', reason: 'Motif de l’écart', ownerName: 'Responsable', dueDate: 'Échéance', priority: 'Priorité (P0 / P1 / P2)',
  'd:slot': 'Créneau d’accès', 'd:storageZone': 'Zone de stockage', 'd:sequence': 'Ordre de déchargement', 'd:equipment': 'Moyen de levage', 'd:milestone': 'Jalon qui conditionne la disponibilité',
  'd:item': 'Matériel concerné', 'd:decidedBy': 'Décidé par', 'd:provider': 'Prestataire', 'd:repair': 'Réparation à faire', 'd:reusable': 'Réutilisable en l’état ? (oui / non / après réparation)',
};

async function openFollowups(projectId, focusId) {
  document.getElementById('pr-follow-overlay')?.remove();
  const res = await api('GET', `/project-review/${projectId}/followups`);
  if (!res?.success) { toast(res?.error || 'Suivi indisponible', 'error'); return; }
  const { followups, kinds, canWrite } = res.data;
  PR_CACHE.kinds = kinds;
  const el = document.createElement('div');
  el.className = 'overlay open';
  el.id = 'pr-follow-overlay';
  const row = (f) => {
    const details = f.details ? Object.entries(f.details).filter(([k, v]) => v && !['actionId', 'issueIds', 'relativeDeadline', 'successCriterion', 'ownerRoleProposed'].includes(k)).map(([k, v]) => `${PR_FIELD_LABELS['d:' + k] || k} : ${prEsc(Array.isArray(v) ? v.join(', ') : v)}`).join(' · ') : '';
    const late = f.status === 'open' && f.dueDate && new Date(f.dueDate) < new Date();
    return `<div class="pr-item" id="pr-f-${f.id}" style="${f.id === focusId ? 'border-color:var(--accent);' : ''}">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <div><span class="badge badge-muted">${prEsc(kinds[f.kind] || f.kind)}</span> <strong>${prEsc(f.title)}</strong>
          ${f.origin === 'analysis' ? '<span class="badge badge-purple">issue d’une analyse validée</span>' : ''}${f.priority ? ` <span class="badge badge-blue">${prEsc(f.priority)}</span>` : ''}</div>
        <span class="badge ${f.status === 'done' ? 'badge-green' : f.status === 'cancelled' ? 'badge-muted' : late ? 'badge-red' : 'badge-amber'}">${f.status === 'done' ? 'Fait' : f.status === 'cancelled' ? 'Annulé' : late ? 'En retard' : 'Ouvert'}</span>
      </div>
      ${f.description ? `<div style="font-size:12px;color:var(--text2);margin-top:4px;white-space:pre-wrap;">${prEsc(f.description)}</div>` : ''}
      <div style="font-size:12px;color:var(--text2);margin-top:4px;">
        ${[f.plannedAt ? `Prévu ${prDayTime(f.plannedAt)}` : '', f.actualAt ? `Réel ${prDayTime(f.actualAt)}` : '', f.reason ? `Motif : ${prEsc(f.reason)}` : '', f.ownerName ? `Responsable : ${prEsc(f.ownerName)}` : '', f.dueDate ? `Échéance ${prDay(f.dueDate)}` : ''].filter(Boolean).join(' · ')}
      </div>
      ${details ? `<div style="font-size:12px;color:var(--text3);margin-top:2px;">${details}</div>` : ''}
      ${f.proofNote || f.proofUrl ? `<div style="font-size:12px;margin-top:4px;">🧾 Preuve : ${prEsc(f.proofNote || '')} ${f.proofUrl ? `<a href="${prEsc(f.proofUrl)}" target="_blank" rel="noopener">fichier</a>` : ''}</div>` : ''}
      ${canWrite ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
        ${f.status === 'open' ? `<button class="btn btn-primary btn-sm" onclick="prCloseFollowup('${projectId}','${f.id}','${f.kind}')">✓ ${f.kind === 'reserve' ? 'Lever (avec preuve)' : 'Marquer fait'}</button>` : `<button class="btn btn-ghost btn-sm" onclick="prPatchFollowup('${projectId}','${f.id}',{status:'open'})">↺ Rouvrir</button>`}
        <button class="btn btn-ghost btn-sm" onclick="prEditFollowup('${projectId}','${f.id}')">✏️ Modifier</button>
        ${f.status === 'open' ? `<button class="btn btn-ghost btn-sm" onclick="prPatchFollowup('${projectId}','${f.id}',{status:'cancelled'})">Annuler</button>` : ''}
        <button class="btn btn-ghost btn-sm" style="color:var(--text3);" onclick="prDeleteFollowup('${projectId}','${f.id}')">🗑</button>
      </div>` : ''}
    </div>`;
  };
  const open = followups.filter((f) => f.status === 'open'), rest = followups.filter((f) => f.status !== 'open');
  el.innerHTML = `
    <div class="modal" style="max-width:820px;max-height:90vh;display:flex;flex-direction:column;overflow:hidden;">
      <div class="modal-head" style="flex-shrink:0;">
        <div><div class="modal-title">📌 Suivi du chantier</div><div style="font-size:12px;color:var(--text2);">Écarts de planning, livraisons, levage, contrôles, décisions client, dépendances, réserves, retours de démontage, actions.</div></div>
        <button class="modal-close" onclick="this.closest('.overlay').remove()">×</button>
      </div>
      <div style="flex:1;overflow-y:auto;padding:4px 2px 10px;">
        ${canWrite ? `<div class="pr-item" style="background:transparent;">
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <select class="input" id="pr-new-kind" style="max-width:260px;">${Object.entries(kinds).map(([k, l]) => `<option value="${k}">${prEsc(l)}</option>`).join('')}</select>
            <button class="btn btn-primary btn-sm" onclick="prEditFollowup('${projectId}', null, document.getElementById('pr-new-kind').value)">＋ Ajouter</button>
          </div></div>` : ''}
        <div class="pr-sec">Ouverts (${open.length})</div>
        ${open.map(row).join('') || '<div style="font-size:13px;color:var(--text3);">Rien d’ouvert.</div>'}
        ${rest.length ? `<div class="pr-sec">Faits / annulés (${rest.length})</div>${rest.map(row).join('')}` : ''}
      </div>
    </div>`;
  document.body.appendChild(el);
  if (focusId) document.getElementById(`pr-f-${focusId}`)?.scrollIntoView({ block: 'center' });
}

function prToLocalInput(d) {
  if (!d) return '';
  const x = new Date(d);
  const p = (n) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}T${p(x.getHours())}:${p(x.getMinutes())}`;
}

async function prEditFollowup(projectId, id, kind) {
  let f = { kind, title: '', details: {} };
  if (id) {
    const res = await api('GET', `/project-review/${projectId}/followups`);
    f = (res?.data?.followups || []).find((x) => x.id === id) || f;
  }
  const spec = PR_FOLLOW_FIELDS[f.kind] || PR_FOLLOW_FIELDS.action;
  const input = (key) => {
    const isD = key.startsWith('d:');
    const v = isD ? (f.details || {})[key.slice(2)] || '' : f[key] || '';
    const type = ['plannedAt', 'actualAt'].includes(key) ? 'datetime-local' : key === 'dueDate' ? 'date' : 'text';
    const val = type === 'datetime-local' ? prToLocalInput(v) : type === 'date' ? (v ? String(v).slice(0, 10) : '') : prEsc(v);
    return `<div class="form-group2" style="margin:6px 0 0;"><label class="form-label2">${PR_FIELD_LABELS[key]}</label><input class="input" type="${type}" data-k="${key}" value="${val}"></div>`;
  };
  const el = document.createElement('div');
  el.className = 'overlay open';
  el.innerHTML = `
    <div class="modal" style="max-width:520px;">
      <div class="modal-head"><div class="modal-title">${id ? '✏️ Modifier' : '＋ Ajouter'} — ${prEsc((PR_CACHE.kinds || {})[f.kind] || f.kind)}</div><button class="modal-close" onclick="this.closest('.overlay').remove()">×</button></div>
      <div style="font-size:12px;color:var(--text3);">${prEsc(spec.hint)}</div>
      <div class="form-group2" style="margin:8px 0 0;"><label class="form-label2">Intitulé *</label><input class="input" data-k="title" value="${prEsc(f.title)}"></div>
      <div class="form-group2" style="margin:6px 0 0;"><label class="form-label2">Description</label><textarea class="input" data-k="description" rows="3">${prEsc(f.description || '')}</textarea></div>
      ${spec.fields.map(input).join('')}
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
        <button class="btn btn-outline" onclick="this.closest('.overlay').remove()">Annuler</button>
        <button class="btn btn-primary" id="pr-follow-save">💾 Enregistrer</button>
      </div>
    </div>`;
  document.body.appendChild(el);
  el.querySelector('#pr-follow-save').onclick = async (ev) => {
    const body = { kind: f.kind, details: { ...(f.details || {}) } };
    el.querySelectorAll('[data-k]').forEach((i) => {
      const k = i.dataset.k, v = i.value.trim();
      if (k.startsWith('d:')) body.details[k.slice(2)] = v || null;
      else if (['plannedAt', 'actualAt'].includes(k)) body[k] = v ? new Date(v).toISOString() : null;
      else body[k] = v || null;
    });
    if (!body.title) { toast('Intitulé requis', 'error'); return; }
    ev.target.disabled = true;
    const res = id ? await api('PATCH', `/project-review/followups/${id}`, body) : await api('POST', `/project-review/${projectId}/followups`, body);
    ev.target.disabled = false;
    if (!res?.success) { toast(res?.error || 'Erreur', 'error'); return; }
    el.remove();
    openFollowups(projectId, res.data.id);
    loadProjectStateCard(projectId);
  };
}

async function prPatchFollowup(projectId, id, body) {
  const res = await api('PATCH', `/project-review/followups/${id}`, body);
  if (!res?.success) { toast(res?.error || 'Erreur', 'error'); return; }
  openFollowups(projectId, id);
  loadProjectStateCard(projectId);
}

async function prCloseFollowup(projectId, id, kind) {
  const el = document.createElement('div');
  el.className = 'overlay open';
  el.innerHTML = `
    <div class="modal" style="max-width:480px;">
      <div class="modal-head"><div class="modal-title">${kind === 'reserve' ? '🧾 Lever la réserve' : '✓ Marquer fait'}</div><button class="modal-close" onclick="this.closest('.overlay').remove()">×</button></div>
      <div class="form-group2"><label class="form-label2">Preuve / constat ${kind === 'reserve' ? '*' : ''}</label><textarea class="input" id="pr-proof-note" rows="3" placeholder="Ce qui a été fait, par qui, comment c’est vérifié"></textarea></div>
      <div class="form-group2"><label class="form-label2">Photo ou document (facultatif)</label><input class="input" type="file" id="pr-proof-file" accept="image/*,application/pdf"></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">
        <button class="btn btn-outline" onclick="this.closest('.overlay').remove()">Annuler</button>
        <button class="btn btn-primary" id="pr-proof-save">Enregistrer</button>
      </div>
    </div>`;
  document.body.appendChild(el);
  el.querySelector('#pr-proof-save').onclick = async (ev) => {
    const note = el.querySelector('#pr-proof-note').value.trim();
    const file = el.querySelector('#pr-proof-file').files[0];
    if (kind === 'reserve' && !note && !file) { toast('Une preuve est demandée pour lever une réserve', 'error'); return; }
    ev.target.disabled = true;
    let proofUrl, proofFileId;
    if (file) {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('category', 'preuve');
      const r = await fetch(`${API}/upload/project-file/${projectId}`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: fd });
      const j = await r.json().catch(() => null);
      if (!j?.success) { ev.target.disabled = false; toast(j?.error || 'Envoi du fichier impossible', 'error'); return; }
      proofUrl = j.data.fileUrl; proofFileId = j.data.id;
    }
    el.remove();
    prPatchFollowup(projectId, id, { status: 'done', proofNote: note || null, ...(proofUrl ? { proofUrl, proofFileId } : {}) });
  };
}

async function prDeleteFollowup(projectId, id) {
  if (!confirm('Supprimer cet élément du suivi ?')) return;
  const res = await api('DELETE', `/project-review/followups/${id}`);
  if (!res?.success) { toast(res?.error || 'Erreur', 'error'); return; }
  openFollowups(projectId);
  loadProjectStateCard(projectId);
}

// ─── analyse opérationnelle IA ────────────────────────────────────────────────

const PR_STATUS = {
  running: ['badge-blue', '⏳ En cours'], draft: ['badge-amber', '📝 Brouillon — à relire'], validated: ['badge-green', '✅ Validée'],
  failed: ['badge-red', '❌ Échec'], cancelled: ['badge-muted', '⏹ Annulée'],
};
const PR_ASSESS = { supported_complete: ['badge-green', 'Étayé et complet'], documented_pending: ['badge-amber', 'Documenté, en attente'], to_confirm: ['badge-amber', 'À confirmer'], not_documented: ['badge-muted', 'Non documenté'], not_applicable: ['badge-muted', 'Sans objet'] };
const PR_PHASE = { preparation: 'Préparation', logistics: 'Transport et logistique', lifting: 'Levage', installation: 'Montage', finishing: 'Finitions', reception: 'Réception', maintenance: 'Maintenance', dismantling: 'Démontage', warehouse_return: 'Retour entrepôt', documentation: 'Clôture documentaire', financial: 'Suivi financier' };
const PR_CAT = { logistics: 'Logistique', site_access: 'Accès au site', lifting: 'Levage', preparation: 'Préparation technique', technical: 'Technique', weather: 'Météo', client: 'Client', subcontractor: 'Autres prestataires', safety: 'Sécurité', quality: 'Qualité', reception: 'Réception', dismantling: 'Démontage', staffing: 'Effectifs', documentation: 'Documentation', other: 'Autre' };
let PR_POLL = null;
let PR_CURRENT = null;

async function openProjectAnalysis(projectId, analysisId, poll) {
  clearTimeout(PR_POLL);
  let el = document.getElementById('pr-analysis-overlay');
  if (!el) {
    el = document.createElement('div');
    el.className = 'overlay open';
    el.id = 'pr-analysis-overlay';
    el.innerHTML = `<div class="modal" style="max-width:980px;width:96vw;max-height:92vh;display:flex;flex-direction:column;overflow:hidden;">
      <div class="modal-head" style="flex-shrink:0;"><div><div class="modal-title">🔎 Analyse du projet</div><div style="font-size:12px;color:var(--text2);" id="pr-a-sub">Chargement…</div></div>
      <button class="modal-close" onclick="clearTimeout(PR_POLL);this.closest('.overlay').remove()">×</button></div>
      <div id="pr-a-body" style="flex:1;overflow-y:auto;padding:4px 2px 12px;"></div></div>`;
    document.body.appendChild(el);
  }
  // pendant le suivi d'une analyse en cours, seule celle-ci est relue (la liste est rechargée à la fin)
  if (poll && analysisId && PR_CURRENT?.projectId === projectId) {
    const r = await api('GET', `/project-review/analyses/${analysisId}`);
    if (r?.success && r.data.status === 'running') {
      PR_POLL = setTimeout(() => document.getElementById('pr-analysis-overlay') && openProjectAnalysis(projectId, analysisId, true), 2500);
      return;
    }
  }
  const list = await api('GET', `/project-review/${projectId}/analyses`);
  if (!list?.success) { document.getElementById('pr-a-body').innerHTML = `<div class="pr-note bad">${prEsc(list?.error || 'Indisponible')}</div>`; return; }
  const L = list.data;
  const pick = analysisId || (L.analyses.find((a) => a.status === 'running') || L.analyses.find((a) => a.status === 'validated' || a.status === 'draft') || L.analyses[0] || {}).id;
  let A = null;
  if (pick) { const r = await api('GET', `/project-review/analyses/${pick}`); A = r?.success ? r.data : null; }
  PR_CURRENT = { projectId, list: L, analysis: A };
  renderProjectAnalysis();
  if (A?.status === 'running') PR_POLL = setTimeout(() => document.getElementById('pr-analysis-overlay') && openProjectAnalysis(projectId, A.id, true), 2500);
}

function prRefs(refs) {
  return (refs || []).map((id) => `<span class="pr-chip" onclick="prShowSource('${id}')" title="Voir la donnée">${prEsc(id)}</span>`).join('');
}

function renderProjectAnalysis() {
  const { projectId, list, analysis: A } = PR_CURRENT;
  const sub = document.getElementById('pr-a-sub');
  const body = document.getElementById('pr-a-body');
  if (!body) return;
  const history = list.analyses.length ? `<select class="input" style="max-width:340px;" onchange="openProjectAnalysis('${projectId}', this.value)">${list.analyses.map((a) => `<option value="${a.id}" ${A && a.id === A.id ? 'selected' : ''}>${prDayTime(a.createdAt)} — ${PR_STATUS[a.status]?.[1] || a.status}${a.stale ? ' (données modifiées depuis)' : ''}</option>`).join('')}</select>` : '';
  const canRun = list.canRun && list.aiConfigured && !list.analyses.some((a) => a.status === 'running');
  const runBtn = list.canRun ? `<button class="btn btn-primary btn-sm" ${canRun ? '' : 'disabled'} onclick="prRunAnalysis('${projectId}', this)">${list.analyses.length ? '↻ Nouvelle analyse' : '▶ Lancer l’analyse'}</button>` : '';
  const noAi = !list.aiConfigured ? '<div class="pr-note bad">L’IA n’est pas configurée sur le serveur (clé ANTHROPIC_API_KEY absente) : l’analyse ne peut pas être lancée. Les analyses déjà enregistrées restent lisibles.</div>' : '';
  sub.textContent = A ? `${PR_STATUS[A.status]?.[1] || A.status} · demandée par ${A.requestedByName || '—'} le ${prDayTime(A.createdAt)}` : 'Aucune analyse pour ce projet';
  const head = `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px;">${runBtn}${history}</div>${noAi}
    <div class="pr-note fact">L’analyse lit les données du projet (journaux, réceptions, check-lists, suivi, équipe sans coordonnées…), propose des constats et des actions, et cite ses sources. Elle reste un <strong>brouillon</strong> tant qu’une personne ne l’a pas validée. Elle ne modifie rien dans le projet et n’envoie rien au client.</div>`;
  if (!A) { body.innerHTML = head; return; }
  if (A.status === 'running') {
    body.innerHTML = `${head}<div class="pr-item" style="text-align:center;padding:24px;">⏳ Analyse en cours… (une à quelques minutes)<div style="margin-top:10px;"><button class="btn btn-ghost btn-sm" onclick="prCancelAnalysis('${projectId}','${A.id}')">⏹ Annuler</button></div></div>`;
    return;
  }
  if (A.status === 'failed' || A.status === 'cancelled') {
    body.innerHTML = `${head}<div class="pr-note bad">${prEsc(A.error || 'Analyse interrompue')}</div>
      ${A.warnings?.length ? `<details><summary style="cursor:pointer;font-size:12px;color:var(--text3);">Détail des erreurs de format (${A.warnings.length})</summary>${A.warnings.map((w) => `<div style="font-size:12px;">• ${prEsc(w.message)}</div>`).join('')}</details>` : ''}
      ${list.canRun ? `<button class="btn btn-ghost btn-sm" onclick="prDeleteAnalysis('${projectId}','${A.id}')">🗑 Supprimer cette tentative</button>` : ''}`;
    return;
  }
  const R = A.result;
  const cov = A.coverage || {};
  const converted = new Map((A.convertedActions || []).map((c) => [c.actionId, c]));
  const prio = { P0: 'badge-red', P1: 'badge-amber', P2: 'badge-blue' };
  body.innerHTML = `${head}
    ${A.stale ? '<div class="pr-note interp">⚠️ Les données du projet ont changé depuis cette analyse : elle peut être dépassée. Relancer une analyse pour en tenir compte (celle-ci reste enregistrée).</div>' : ''}
    ${A.status === 'validated' ? `<div class="pr-note ok">✅ Validée par ${prEsc(A.validatedByName || '—')} le ${prDayTime(A.validatedAt)}${A.validationNote ? ` — ${prEsc(A.validationNote)}` : ''}</div>` : ''}
    <div style="font-size:12px;color:var(--text3);">Couverture : ${A.sourcesCount} données transmises${cov.dailyDays?.length ? `, journaux du ${prEsc(cov.dailyDays.map(prDay).join(', '))}` : ', aucun journal'}${cov.excluded?.length ? `, <strong>${cov.excluded.length} élément(s) exclu(s) pour le volume</strong>` : ''}${cov.truncatedTexts ? `, ${cov.truncatedTexts} texte(s) raccourci(s)` : ''}. Non transmis : ${prEsc((cov.notIncluded || []).join(' ; '))}.</div>

    ${A.status === 'draft' && A.warnings?.length ? `<div class="pr-note interp"><strong>Points à vérifier avant de valider</strong> (contrôles automatiques : chiffres absents des données, affirmations que les données ne démontrent pas)${A.warnings.map((w) => `<div>• ${prEsc(w.where)} — ${prEsc(w.message)}</div>`).join('')}</div>` : ''}

    <div class="pr-sec">Synthèse <span style="font-weight:400;text-transform:none;">(interprétation)</span></div>
    <div class="pr-item"><div style="font-weight:700;margin-bottom:4px;">${prEsc(R.summary.headline)}</div><div style="font-size:13px;line-height:1.5;">${prEsc(R.summary.text)}</div><div>${prRefs(R.summary.source_refs)}</div></div>

    ${R.phase_assessments.length ? `<div class="pr-sec">Appréciation par phase <span style="font-weight:400;text-transform:none;">(distincte du statut officiel du projet)</span></div>
    <table class="pr-table"><tr><th>Phase</th><th>Appréciation</th><th>Commentaire</th><th>Sources</th></tr>
      ${R.phase_assessments.map((p) => `<tr><td>${prEsc(PR_PHASE[p.phase] || p.phase)}</td><td><span class="badge ${PR_ASSESS[p.assessment]?.[0] || 'badge-muted'}">${PR_ASSESS[p.assessment]?.[1] || p.assessment}</span></td><td>${prEsc(p.text)}</td><td>${prRefs(p.source_refs)}</td></tr>`).join('')}</table>` : ''}

    <div class="pr-sec" style="color:var(--green);">Points positifs (faits cités)</div>
    ${R.strengths.map((s) => `<div class="pr-item"><strong>${prEsc(s.title)}</strong><div style="font-size:13px;">${prEsc(s.observation)}</div><div>${prRefs(s.source_refs)}</div></div>`).join('') || '<div style="font-size:13px;color:var(--text3);">Aucun constat étayé.</div>'}

    <div class="pr-sec" style="color:var(--accent);">Difficultés</div>
    ${R.issues.map((x) => `<div class="pr-item">
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;"><strong>${prEsc(x.title)}</strong><span class="badge badge-muted">${prEsc(PR_CAT[x.category] || x.category)}</span><span style="font-size:11px;color:var(--text3);">${prEsc(x.id)}</span></div>
      <div style="margin-top:6px;"><span class="pr-k">Constat (fait)</span><div style="font-size:13px;">${prEsc(x.observation)} ${prRefs(x.source_refs)}</div></div>
      <div style="margin-top:4px;"><span class="pr-k">Impact documenté</span><div style="font-size:13px;">${prEsc(x.documented_impact || '—')}</div></div>
      ${x.potential_impact ? `<div style="margin-top:4px;"><span class="pr-k">Impact possible (interprétation)</span><div style="font-size:13px;font-style:italic;">${prEsc(x.potential_impact)}</div></div>` : ''}
      ${x.cause_hypotheses.length ? `<div style="margin-top:4px;"><span class="pr-k">Causes probables — hypothèses à confirmer</span>${x.cause_hypotheses.map((h) => `<div style="font-size:13px;">• ${prEsc(h.text)} ${prRefs(h.source_refs)}</div>`).join('')}</div>` : ''}
    </div>`).join('') || '<div style="font-size:13px;color:var(--text3);">Aucune difficulté étayée.</div>'}

    <div class="pr-sec">Plan d’amélioration <span style="font-weight:400;text-transform:none;">(propositions : rôles et échéances à décider)</span></div>
    ${R.actions.length ? `<table class="pr-table"><tr><th></th><th>Prio.</th><th>Action</th><th>Rôle proposé</th><th>Échéance</th><th>Critère de réussite</th><th>Constat</th></tr>
      ${R.actions.map((a) => `<tr>
        <td>${converted.has(a.id) ? '<span class="badge badge-green" title="Déjà dans le suivi du chantier">✓</span>' : (A.status === 'validated' && list.canRun ? `<input type="checkbox" class="pr-act" value="${a.id}">` : '')}</td>
        <td><span class="badge ${prio[a.priority] || 'badge-muted'}">${a.priority}</span></td><td>${prEsc(a.title)}</td><td>${prEsc(a.owner_role_proposed)}</td><td>${prEsc(a.relative_deadline)}</td><td>${prEsc(a.success_criterion)}</td><td>${prEsc(a.issue_ids.join(', '))}</td></tr>`).join('')}</table>
      ${A.status === 'validated' && list.canRun ? `<button class="btn btn-ghost btn-sm" style="margin-top:6px;" onclick="prCreateActions('${projectId}','${A.id}', this)">📌 Ajouter les actions cochées au suivi du chantier</button>` : '<div style="font-size:12px;color:var(--text3);margin-top:4px;">Les actions peuvent être ajoutées au suivi du chantier une fois l’analyse validée.</div>'}` : '<div style="font-size:13px;color:var(--text3);">Aucune action proposée.</div>'}

    <div class="pr-sec">Qualité et limites des données</div>
    ${[['Informations manquantes', R.data_quality.missing_information], ['Clarifications à demander', R.data_quality.clarifications_needed], ['Limites', R.data_quality.limitations]].filter(([, l]) => l.length).map(([t, l]) => `<div style="font-size:13px;margin-top:4px;"><strong>${t}</strong>${l.map((x) => `<div>• ${prEsc(x)}</div>`).join('')}</div>`).join('')}
    ${R.data_quality.inconsistencies.length ? `<div style="font-size:13px;margin-top:4px;"><strong>Incohérences (même périmètre)</strong>${R.data_quality.inconsistencies.map((x) => `<div>• ${prEsc(x.text)} ${prRefs(x.source_refs)}</div>`).join('')}</div>` : ''}

    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px;border-top:1px solid var(--border);padding-top:12px;">
      ${A.status === 'draft' && list.canValidate ? `<button class="btn btn-primary btn-sm" onclick="prValidateAnalysis('${projectId}','${A.id}')">✅ Valider après relecture</button>` : ''}
      ${A.status === 'draft' && !list.canValidate ? '<span style="font-size:12px;color:var(--text3);">Validation : admin, technical manager, chef de projet ou sales engineer.</span>' : ''}
      <button class="btn btn-ghost btn-sm" onclick="showReportModal();setTimeout(()=>prPreselectAnalysis('${A.id}'),50)">📄 Rapport PDF avec cette analyse</button>
      ${A.status === 'draft' && list.canRun ? `<button class="btn btn-ghost btn-sm" style="color:var(--text3);" onclick="prDeleteAnalysis('${projectId}','${A.id}')">🗑 Supprimer le brouillon</button>` : ''}
    </div>
    <div style="font-size:11px;color:var(--text3);margin-top:8px;">Analyse ${prEsc(A.promptVersion)} · schéma ${prEsc(A.schemaVersion)}</div>`;
}

function prShowSource(id) {
  const A = PR_CURRENT?.analysis;
  if (!A) return;
  const s = (A.sources || []).find((x) => x.id === id);
  const ref = (A.refs || {})[id];
  document.getElementById('pr-src-pop')?.remove();
  const el = document.createElement('div');
  el.className = 'overlay open';
  el.id = 'pr-src-pop';
  el.style.zIndex = '100001';
  const content = !s ? 'Source introuvable dans l’instantané.' : typeof s.content === 'string' ? s.content : Object.entries(s.content || {}).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => `${k.replace(/_/g, ' ')} : ${typeof v === 'object' ? JSON.stringify(v) : v}`).join('\n');
  const open = ref?.open;
  const canOpen = open && ['daily', 'handover', 'checklist', 'project', 'team', 'truck', 'followup', 'file', 'remark', 'ticket'].includes(open.kind);
  el.innerHTML = `<div class="modal" style="max-width:560px;">
    <div class="modal-head"><div><div class="modal-title">${prEsc(id)} — ${prEsc(s?.label || '')}</div><div style="font-size:12px;color:var(--text3);">${prEsc(s?.type || '')} · ${prEsc(s?.path || '')}${s?.truncated ? ' · texte raccourci pour l’analyse' : ''}</div></div><button class="modal-close" onclick="this.closest('.overlay').remove()">×</button></div>
    <div style="white-space:pre-wrap;font-size:13px;background:var(--bg3);border-radius:8px;padding:10px;">${prEsc(content)}</div>
    <div style="font-size:11px;color:var(--text3);margin-top:6px;">Donnée telle qu’envoyée à l’analyse${s?.type === 'computed' ? ' (indicateur calculé par VEM)' : ''}.</div>
    ${canOpen ? `<div style="margin-top:10px;"><button class="btn btn-primary btn-sm" onclick="prOpenRef('${id}')">↗ Ouvrir dans VEM</button></div>` : ''}
  </div>`;
  document.body.appendChild(el);
}

function prOpenRef(id) {
  const { projectId, analysis: A } = PR_CURRENT;
  const open = (A.refs || {})[id]?.open;
  if (!open) return;
  document.getElementById('pr-src-pop')?.remove();
  if (open.kind === 'daily' && open.id) { openDailyDetail(open.id, projectId); return; }
  if (open.kind === 'followup') { openFollowups(projectId, open.id); return; }
  // autres objets : l'onglet du projet qui les contient (fenêtre d'analyse fermée)
  const tabs = { handover: 'dtab-handover', checklist: open.phase === 'preparation' ? 'dtab-info' : 'dtab-daily', team: 'dtab-team', truck: 'dtab-trucks', file: 'dtab-files', remark: 'dtab-remarks', project: 'dtab-info', ticket: 'dtab-tickets' };
  const tabId = tabs[open.kind];
  clearTimeout(PR_POLL);
  document.getElementById('pr-analysis-overlay')?.remove();
  if (CURRENT_PROJECT_ID !== projectId) openProject(projectId);
  const tabEl = [...document.querySelectorAll('#proj-tabs .tab')].find((t) => (t.getAttribute('onclick') || '').includes(`'${tabId}'`));
  if (tabEl) { if (tabEl.style.display === 'none') tabEl.style.display = ''; switchTab(tabEl, tabId); if (tabId === 'dtab-files' && typeof loadDetailFiles === 'function') loadDetailFiles(projectId); }
}

async function prRunAnalysis(projectId, btn) {
  if (btn) btn.disabled = true; // double clic : le serveur refuse aussi un 2e lancement (409)
  const res = await api('POST', `/project-review/${projectId}/analyses`, {});
  if (!res?.success) { if (btn) btn.disabled = false; toast(res?.error || 'Lancement impossible', 'error'); openProjectAnalysis(projectId); return; }
  openProjectAnalysis(projectId, res.data.id);
}
async function prCancelAnalysis(projectId, id) {
  const res = await api('POST', `/project-review/analyses/${id}/cancel`, {});
  if (!res?.success) toast(res?.error || 'Erreur', 'error');
  openProjectAnalysis(projectId, id);
}
async function prValidateAnalysis(projectId, id) {
  const A = PR_CURRENT?.analysis;
  const warn = A?.warnings?.length ? `\n\n${A.warnings.length} point(s) à vérifier signalé(s) par les contrôles automatiques.` : '';
  const note = prompt(`Valider cette analyse après relecture ?${warn}\n\nLa synthèse et les points positifs validés pourront figurer dans le rapport client.\nNote de relecture (facultatif) :`, '');
  if (note === null) return;
  const res = await api('POST', `/project-review/analyses/${id}/validate`, { note });
  if (!res?.success) { toast(res?.error || 'Erreur', 'error'); return; }
  toast('Analyse validée ✅', 'success');
  openProjectAnalysis(projectId, id);
}
async function prDeleteAnalysis(projectId, id) {
  if (!confirm('Supprimer cette analyse (brouillon ou tentative) ?')) return;
  const res = await api('DELETE', `/project-review/analyses/${id}`);
  if (!res?.success) { toast(res?.error || 'Erreur', 'error'); return; }
  openProjectAnalysis(projectId);
}
async function prCreateActions(projectId, id, btn) {
  const ids = [...document.querySelectorAll('.pr-act:checked')].map((i) => i.value);
  if (!ids.length) { toast('Coche au moins une action', 'error'); return; }
  btn.disabled = true;
  const res = await api('POST', `/project-review/analyses/${id}/actions`, { actionIds: ids });
  btn.disabled = false;
  if (!res?.success) { toast(res?.error || 'Erreur', 'error'); return; }
  toast(`${res.data.created.length} action(s) ajoutée(s)${res.data.existing.length ? `, ${res.data.existing.length} déjà présente(s)` : ''}`, 'success');
  openProjectAnalysis(projectId, id);
  loadProjectStateCard(projectId);
}

// ─── rapport PDF (fenêtre « 📊 Rapport ») : produit par le serveur, sans nouvel appel IA ───

let PR_REPORT_ANALYSIS = null;
function prPreselectAnalysis(id) {
  PR_REPORT_ANALYSIS = id;
  const t = document.querySelector('.report-section-toggle[data-section="analysis"]');
  if (t && !t.classList.contains('active')) toggleReportSection(t);
  const hint = document.getElementById('report-analysis-hint');
  if (hint) hint.textContent = 'Analyse choisie dans la fenêtre « Analyse du projet ».';
}
