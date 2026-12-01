// Heures par tâche : lues directement depuis les rapports journaliers (saisie
// manuelle heures + hommes par tâche, plus d'extraction/devinette IA depuis du
// texte libre). L'IA n'intervient plus qu'à la toute fin, pour rédiger une
// courte synthèse à partir de ces chiffres déjà exacts.
async function runTimeAnalysisForReport() {
  let projectId = CURRENT_PROJECT_ID;
  if (!projectId) {
    const sel = document.getElementById('report-project-select');
    if (sel) projectId = sel.value;
  }
  if (!projectId) { toast('Sélectionne un projet d\'abord', 'error'); return; }

  const runBtn = document.getElementById('ta-run-btn');
  if (runBtn) runBtn.disabled = true;

  try {
    setTAStatus('📥', 'Chargement des heures saisies dans les rapports journaliers...');
    const res = await api('GET', `/projects/${projectId}/task-hours`);
    if (!res?.success) throw new Error('Erreur chargement des heures par tâche');
    const rows = res.data || [];

    if (!rows.length) {
      setTAStatus('⚠️', 'Aucune heure saisie — remplis le tableau "Heures par tâche" dans les rapports journaliers');
      TA_REPORT_DATA = { categories: [], insights: [], summary: {} };
      renderTAEditTable();
      if (runBtn) runBtn.disabled = false;
      return;
    }

    // Regroupe les lignes par tâche (une catégorie du tableau = une tâche du
    // template Installation/Démontage), chaque ligne = un jour saisi.
    const byTask = new Map();
    rows.forEach(r => {
      const key = r.taskTemplateId || r.taskTitle;
      if (!byTask.has(key)) {
        byTask.set(key, {
          name: r.taskTitle,
          icon: r.icon || '📋',
          color: r.color || null,
          parentCategory: r.categoryName || null,
          templateId: r.taskTemplateId || undefined,
          subtasks: [],
        });
      }
      const date = r.reportDate ? r.reportDate.split('T')[0] : '';
      byTask.get(key).subtasks.push({
        date,
        time: '',
        description: date ? `Journée du ${date}` : r.taskTitle,
        durationHours: r.hours || 0,
        workers: r.workers || 0,
        workersKnown: true,
      });
    });

    const categories = Array.from(byTask.values()).sort((a, b) => {
      const totalA = a.subtasks.reduce((s, st) => s + (st.durationHours || 0) * (st.workers || 0), 0);
      const totalB = b.subtasks.reduce((s, st) => s + (st.durationHours || 0) * (st.workers || 0), 0);
      return totalB - totalA;
    });

    const dates = [...new Set(rows.map(r => r.reportDate ? r.reportDate.split('T')[0] : '').filter(Boolean))].sort();
    const totalManHours = rows.reduce((s, r) => s + (r.hours || 0) * (r.workers || 0), 0);
    const avgWorkers = rows.length ? rows.reduce((s, r) => s + (r.workers || 0), 0) / rows.length : 0;

    TA_REPORT_DATA = {
      categories,
      insights: [],
      summary: {
        totalDays: dates.length,
        avgWorkersPerDay: Math.round(avgWorkers * 10) / 10,
        period: dates.length ? `${dates[0]} → ${dates[dates.length - 1]}` : '',
      },
    };
    renderTAEditTable();

    // Synthèse IA légère — les chiffres sont déjà exacts (saisis à la main),
    // l'IA ne fait ici que rédiger 3-5 phrases d'analyse, best-effort.
    setTAStatus('🤖', 'Rédaction de la synthèse IA...');
    try {
      const summaryLines = categories.map(c => {
        const total = c.subtasks.reduce((s, st) => s + (st.durationHours || 0) * (st.workers || 0), 0);
        return `- ${c.name}${c.parentCategory ? ` (${c.parentCategory})` : ''} : ${total.toFixed(1)}h-hommes sur ${c.subtasks.length} jour(s) saisi(s)`;
      }).join('\n');

      const prompt = `Voici les heures-hommes enregistrées par tâche sur ce chantier (période ${TA_REPORT_DATA.summary.period || 'N/A'}, ${TA_REPORT_DATA.summary.totalDays} jour(s), ${totalManHours.toFixed(1)}h-hommes au total) :

${summaryLines}

Rédige 3 à 5 phrases courtes et concrètes (une par ligne, sans puces ni numéros) qui identifient les tâches ayant pris le plus de temps, d'éventuels déséquilibres, et un point d'attention utile pour la suite. Style factuel, direct. Réponds UNIQUEMENT avec ces phrases, une par ligne, sans autre texte.`;

      const aiRes = await fetch(`${API}/ai/parse-daily`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${TOKEN}` },
        body: JSON.stringify({ text: prompt, mode: 'text' }),
      });
      const aiData = await aiRes.json();
      if (aiData.success) {
        const text = Array.isArray(aiData.data) ? aiData.data.map(e => e.text || e).join(' ') : String(aiData.data || '');
        TA_REPORT_DATA.insights = text.split('\n').map(l => l.replace(/^[-•\d.\s]+/, '').trim()).filter(Boolean);
      }
    } catch (e) {
      console.warn('[TA] synthèse IA indisponible:', e);
    }

    renderTAEditTable();
    setTAStatus('✅', `Analyse terminée — ${totalManHours.toFixed(1)}h-hommes sur ${TA_REPORT_DATA.summary.totalDays} jour(s)`);

  } catch (e) {
    console.error('[TA] error:', e);
    setTAStatus('❌', e.message || 'Erreur analyse');
    toast('Erreur analyse', 'error');
  } finally {
    if (runBtn) runBtn.disabled = false;
  }
}

function renderTAEditTable() {
  if (!TA_REPORT_DATA) return;
  const el = document.getElementById('ta-edit-result');
  if (!el) return;

  const cats = TA_REPORT_DATA.categories || [];
  const barColors = ['#e63946','#4895ef','#2dc653','#f4a261','#9b59b6','#ff6b6b','#8b5cf6','#22d3ee','#facc15','#fb923c','#6b7280'];

  const html = cats.map((cat, ci) => {
    const color = barColors[ci % barColors.length];
    const subs = cat.subtasks || [];
    const catTotalMH = subs.reduce((sum, st) => {
      const w = st.workers ?? 0;
      return sum + (st.durationHours||0) * w;
    }, 0);

    const rows = subs.map((st, si) => {
      const wDisplay = st.workersKnown && st.workers != null ? st.workers : '';
      const wPlaceholder = st.workersKnown ? '' : '?';
      return `
        <div style="display:grid;grid-template-columns:80px 1fr 90px 90px 80px 30px;gap:8px;align-items:center;padding:6px 0;border-bottom:1px solid var(--border);font-size:12px;">
          <span style="color:var(--text3);font-family:monospace;font-size:11px;">${st.date||''} ${st.time||''}</span>
          <span style="color:var(--text2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(st.description||'')}">${esc(st.description||'')}</span>
          <div style="display:flex;align-items:center;gap:4px;">
            <input type="number" step="0.25" min="0" value="${st.durationHours||0}"
              onchange="updateTASubtask(${ci},${si},'durationHours',this.value)"
              style="width:60px;background:var(--bg2);border:1px solid var(--border);border-radius:4px;padding:3px 6px;color:var(--text);font-size:12px;text-align:right;">
            <span style="color:var(--text3);font-size:11px;">h</span>
          </div>
          <div style="display:flex;align-items:center;gap:4px;">
            <span style="color:var(--text3);font-size:11px;">×</span>
            <input type="number" step="1" min="0" value="${wDisplay}" placeholder="${wPlaceholder}"
              onchange="updateTASubtask(${ci},${si},'workers',this.value)"
              style="width:50px;background:var(--bg2);border:1px solid ${st.workersKnown ? 'var(--border)' : 'var(--amber)'};border-radius:4px;padding:3px 6px;color:var(--text);font-size:12px;text-align:right;">
            <span style="color:var(--text3);font-size:11px;">h.</span>
          </div>
          <span style="text-align:right;font-weight:700;color:${color};font-size:12px;" id="ta-mh-${ci}-${si}">${((st.durationHours||0)*(st.workers||0)).toFixed(1)}H</span>
          <button onclick="removeTASubtask(${ci},${si})" style="background:none;border:none;color:var(--text3);cursor:pointer;font-size:14px;" title="Supprimer">✕</button>
        </div>`;
    }).join('');

    const catColor = cat.color || color;
    return `
      <div style="background:var(--bg2);border-radius:var(--radius);padding:12px;margin-bottom:10px;border-left:4px solid ${catColor};">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <div style="display:flex;align-items:center;gap:8px;">
            <span style="font-size:18px;">${cat.icon || '📋'}</span>
            <div>
              <div style="font-weight:700;font-size:14px;color:var(--text);">${esc(cat.name)}${cat.templateId ? '' : ' <span style="color:var(--amber);font-size:11px;">(hors templates)</span>'}</div>
              ${cat.parentCategory ? `<div style="font-size:10px;color:var(--text3);">Catégorie : ${esc(cat.parentCategory)}</div>` : ''}
            </div>
            <span style="font-size:11px;color:var(--text3);">${subs.length} tâche(s)</span>
          </div>
          <div style="text-align:right;">
            <div style="font-size:18px;font-weight:800;color:${catColor};font-family:'Syne',sans-serif;" id="ta-cattotal-${ci}">${catTotalMH.toFixed(1)}H</div>
            <div style="font-size:10px;color:var(--text3);text-transform:uppercase;">Total heures-hommes</div>
          </div>
        </div>
        ${subs.length ? `
          <div style="display:grid;grid-template-columns:80px 1fr 90px 90px 80px 30px;gap:8px;padding:4px 0;border-bottom:1px solid var(--border);font-size:10px;color:var(--text3);text-transform:uppercase;letter-spacing:.5px;font-weight:700;">
            <span>Date</span>
            <span>Description</span>
            <span style="text-align:right;">Durée</span>
            <span style="text-align:right;">Ouvriers</span>
            <span style="text-align:right;">H-hommes</span>
            <span></span>
          </div>
          ${rows}
        ` : '<div style="font-size:12px;color:var(--text3);text-align:center;padding:10px;">Aucune tâche</div>'}
      </div>`;
  }).join('');

  const grandTotal = cats.reduce((sum, cat) =>
    sum + (cat.subtasks||[]).reduce((s,st) => s + (st.durationHours||0)*(st.workers||0), 0), 0);

  el.innerHTML = `
    <div style="background:linear-gradient(135deg,rgba(230,57,70,.12),rgba(72,149,239,.12));border-radius:var(--radius);padding:12px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;">
      <div>
        <div style="font-size:11px;color:var(--text3);text-transform:uppercase;letter-spacing:.6px;font-weight:700;">Total général</div>
        <div style="font-size:11px;color:var(--text3);margin-top:2px;">${cats.reduce((n,c)=>n+(c.subtasks||[]).length,0)} tâches · ${TA_REPORT_DATA.summary?.period||''}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:26px;font-weight:800;color:var(--accent);font-family:'Syne',sans-serif;" id="ta-grandtotal">${grandTotal.toFixed(1)}H</div>
        <div style="font-size:11px;color:var(--text3);">heures-hommes</div>
      </div>
    </div>
    <div style="font-size:11px;color:var(--amber);margin-bottom:8px;">💡 Les champs bordure orange indiquent que l'IA n'a pas trouvé le nombre d'ouvriers — complète-les.</div>
    ${html}
  `;
  el.style.display = 'block';
}

function updateTASubtask(catIdx, subIdx, field, value) {
  if (!TA_REPORT_DATA?.categories?.[catIdx]?.subtasks?.[subIdx]) return;
  const st = TA_REPORT_DATA.categories[catIdx].subtasks[subIdx];
  if (field === 'durationHours') {
    st.durationHours = parseFloat(value) || 0;
  } else if (field === 'workers') {
    const v = value === '' ? null : (parseInt(value) || 0);
    st.workers = v;
    st.workersKnown = v != null;
  }
  const mh = (st.durationHours||0) * (st.workers||0);
  const mhCell = document.getElementById(`ta-mh-${catIdx}-${subIdx}`);
  if (mhCell) mhCell.textContent = `${mh.toFixed(1)}H`;

  const catTotal = (TA_REPORT_DATA.categories[catIdx].subtasks||[])
    .reduce((sum,s)=> sum + (s.durationHours||0)*(s.workers||0), 0);
  const catCell = document.getElementById(`ta-cattotal-${catIdx}`);
  if (catCell) catCell.textContent = `${catTotal.toFixed(1)}H`;

  const grand = TA_REPORT_DATA.categories.reduce((sum, cat) =>
    sum + (cat.subtasks||[]).reduce((s,s2) => s + (s2.durationHours||0)*(s2.workers||0), 0), 0);
  const grandCell = document.getElementById('ta-grandtotal');
  if (grandCell) grandCell.textContent = `${grand.toFixed(1)}H`;
}

function removeTASubtask(catIdx, subIdx) {
  if (!TA_REPORT_DATA?.categories?.[catIdx]?.subtasks) return;
  TA_REPORT_DATA.categories[catIdx].subtasks.splice(subIdx, 1);
  renderTAEditTable();
}

function getSelectedSections() {
  return Array.from(document.querySelectorAll('.report-section-toggle.active'))
    .map(el => el.dataset.section).filter(Boolean);
}

function getReportLang() {
  return document.querySelector('input[name="report-lang"]:checked')?.value || 'fr';
}

function setReportStatus(icon, text, sub='') {
  const el = document.getElementById('report-status');
  if (el) el.style.display = 'block';
  const i = document.getElementById('report-status-icon');
  const t = document.getElementById('report-status-text');
  const s = document.getElementById('report-status-sub');
  if (i) i.textContent = icon;
  if (t) t.textContent = text;
  if (s) s.textContent = sub;
}

// Rend un fragment HTML complet (doctype+head+body) dans un iframe caché, le
// capture avec html2canvas, puis découpe l'image obtenue en pages A4 pour
// produire un vrai fichier PDF (Blob) avec jsPDF — utilisé pour archiver le
// "Rapport IA" dans les fichiers du projet, en plus de l'aperçu imprimable.
async function captureHtmlToPdfBlob(html, pxWidth = 900) {
  return new Promise((resolve, reject) => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.left = '-99999px';
    iframe.style.top = '0';
    iframe.style.width = pxWidth + 'px';
    iframe.style.border = 'none';
    document.body.appendChild(iframe);

    const cleanup = () => { if (iframe.parentNode) iframe.parentNode.removeChild(iframe); };

    iframe.onload = async () => {
      try {
        const doc = iframe.contentDocument;
        const fullHeight = Math.max(doc.body.scrollHeight, doc.documentElement.scrollHeight, 200);
        iframe.style.height = fullHeight + 'px';
        // Laisse le temps au reflow avant la capture
        await new Promise(r => setTimeout(r, 200));

        const canvas = await html2canvas(doc.body, {
          width: pxWidth, windowWidth: pxWidth, height: fullHeight,
          scale: 1.5, backgroundColor: '#ffffff', useCORS: true,
        });

        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
        const pageW = pdf.internal.pageSize.getWidth();
        const pageH = pdf.internal.pageSize.getHeight();
        const imgW = pageW;
        const imgH = canvas.height * (imgW / canvas.width);
        const imgData = canvas.toDataURL('image/jpeg', 0.92);

        let heightLeft = imgH;
        let position = 0;
        pdf.addImage(imgData, 'JPEG', 0, position, imgW, imgH);
        heightLeft -= pageH;
        while (heightLeft > 0) {
          position = heightLeft - imgH;
          pdf.addPage();
          pdf.addImage(imgData, 'JPEG', 0, position, imgW, imgH);
          heightLeft -= pageH;
        }

        cleanup();
        resolve(pdf.output('blob'));
      } catch (e) {
        cleanup();
        reject(e);
      }
    };
    iframe.onerror = () => { cleanup(); reject(new Error('Chargement iframe échoué')); };
    iframe.srcdoc = html;
  });
}

// Archive le rapport (HTML déjà généré) dans les fichiers du projet — best
// effort : ne bloque jamais l'affichage/impression du rapport si ça échoue.
async function saveReportToProjectFiles(reportHTML, projectId, project) {
  try {
    const pdfBlob = await captureHtmlToPdfBlob(reportHTML);
    const fileName = `Rapport_${project?.internalNumber || project?.name || projectId}_${new Date().toISOString().slice(0,10)}_${Date.now()}.pdf`;
    const fd = new FormData();
    fd.append('file', pdfBlob, fileName);
    fd.append('category', 'rapport_ia');
    const upRes = await fetch(`${API}/upload/project-file/${projectId}`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${TOKEN}` },
      body: fd,
    });
    if (upRes.ok) toast('Rapport enregistré dans les fichiers du projet ✅', 'success');
    else toast('Rapport généré mais non sauvegardé dans le projet', 'warning');
  } catch (e) {
    console.error('[report] sauvegarde projet échouée:', e);
    toast('Rapport généré mais non sauvegardé dans le projet', 'warning');
  }
}

// Rapport du projet : PDF vectoriel produit par le serveur (POST /projects/:id/report/pdf, services/projectReportPdf.ts).
// Remplace l'ancienne capture HTML → image (texte coupé entre les pages, accents en image) et le résumé IA
// rédigé à chaque export : le PDF reprend l'analyse opérationnelle ENREGISTRÉE (js/24-project-review.js).
async function generateReport(mode) {
  let projectId = CURRENT_PROJECT_ID;
  if (!projectId) {
    const sel = document.getElementById('report-project-select');
    if (sel) projectId = sel.value;
  }
  if (!projectId) {
    toast('Ouvre un projet avant de générer un rapport','error');
    closeModal('modal-report');
    goto('projects');
    return;
  }
  const sections = getSelectedSections().map(s => s === 'ai_summary' ? 'analysis' : s);
  const pdfBtn = document.getElementById('report-pdf-btn');
  const prevBtn = document.getElementById('report-preview-btn');
  if (pdfBtn) pdfBtn.disabled = true;
  if (prevBtn) prevBtn.disabled = true;
  // fenêtre ouverte tout de suite (geste de l'utilisateur), remplie quand le PDF est prêt
  const win = mode === 'preview' ? window.open('', '_blank') : null;
  if (win) win.document.write('<html><body style="font-family:Arial,sans-serif;padding:60px;text-align:center;color:#555;">⏳ Préparation du rapport…</body></html>');
  try {
    setReportStatus('📄', 'Préparation du PDF…', 'Données du projet et analyse enregistrée');
    // heures par tâche corrigées dans le panneau « Temps par tâche » : reprises telles quelles
    const timeAnalysis = (sections.includes('time_analysis') && TA_REPORT_DATA?.categories?.length)
      ? TA_REPORT_DATA.categories.map(c => ({ name: c.name, rows: (c.subtasks || []).map(st => ({ date: st.date || '', hours: st.durationHours || 0, workers: st.workers || 0 })) }))
      : null;
    const body = {
      audience: REPORT_TYPE === 'client' ? 'client' : 'internal',
      lang: getReportLang(),
      sections,
      comment: document.getElementById('report-custom-comment')?.value?.trim() || null,
      analysisId: (typeof PR_REPORT_ANALYSIS !== 'undefined' && PR_REPORT_ANALYSIS) || null,
      timeAnalysis,
      save: mode !== 'preview',
    };
    const r = await fetch(`${API}/projects/${projectId}/report/pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${TOKEN}` },
      body: JSON.stringify(body),
    });
    if (!r.ok) {
      const j = await r.json().catch(() => null);
      throw new Error(j?.error || `HTTP ${r.status}`);
    }
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const name = (r.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'Rapport.pdf';
    if (mode === 'preview') {
      if (win && !win.closed) win.location.href = url; else window.open(url, '_blank');
    } else {
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      toast('Rapport téléchargé et enregistré dans les fichiers du projet ✅', 'success');
      closeModal('modal-report');
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (err) {
    console.error(err);
    toast('Erreur génération rapport : ' + err.message, 'error');
    if (win && !win.closed) win.document.body.innerHTML = `<div style="color:#e63946;">❌ ${String(err.message).replace(/</g, '&lt;')}</div>`;
  } finally {
    if (pdfBtn) pdfBtn.disabled = false;
    if (prevBtn) prevBtn.disabled = false;
    const statusEl = document.getElementById('report-status');
    if (statusEl) statusEl.style.display = 'none';
  }
}

// ═══════════════════════════════════════════════════════════
// PDF TERRAIN — Handover + Visite Client
// Style rapport de réception avec photos et numérotation
// ═══════════════════════════════════════════════════════════

function buildTerrainPDFHeader(title, subtitle, date, project, client, nextMeeting='') {
  return `
  <div style="border-bottom:2px solid #1a1a2e;padding-bottom:16px;margin-bottom:20px;display:flex;justify-content:space-between;align-items:flex-start;">
    <div style="display:flex;align-items:center;gap:14px;">
      <div style="width:48px;height:48px;background:#e63946;border-radius:10px;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:22px;color:#fff;">V</div>
      <div>
        <div style="font-weight:800;font-size:18px;">ViewBox Event Manager</div>
        <div style="font-size:12px;color:#8892a4;">viewboxsitemanagement.up.railway.app</div>
      </div>
    </div>
    <div style="text-align:right;">
      <div style="font-weight:700;font-size:15px;">${title}</div>
      <div style="font-size:12px;color:#8892a4;">${date}</div>
      ${nextMeeting ? `<div style="font-size:12px;color:#e63946;font-weight:600;">Prochaine réunion : ${nextMeeting}</div>` : ''}
    </div>
  </div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:20px;padding:14px;background:#f8f9fb;border-radius:8px;">
    <div>
      <div style="font-size:10px;color:#8892a4;text-transform:uppercase;letter-spacing:.8px;margin-bottom:4px;">Projet</div>
      <div style="font-weight:700;font-size:15px;">${project.name}</div>
      <div style="font-size:12px;color:#5a6275;">${project.internalNumber||''} ${project.address?'· '+project.address:''}</div>
    </div>
    <div>
      <div style="font-size:10px;color:#8892a4;text-transform:uppercase;letter-spacing:.8px;margin-bottom:4px;">Client</div>
      <div style="font-weight:700;font-size:15px;">${client}</div>
    </div>
  </div>`;
}

