// Faux backend VEM pour tester public/plans dans un vrai navigateur (outil de développement, hors production).
// Mêmes routes que src/routes/plans.ts, src/routes/structure.ts, src/routes/loading.ts et src/routes/thermal.ts (+ projects, auth/me, settings). Données en mémoire.
//   cd plans && npm run build && E2E_FIXTURE_OUT=e2e/fixture.zip npx vitest run tests/e2e-fixture.test.ts
//   node e2e/server.mjs            (ZIP=/chemin/vers/un/export.zip pour un vrai modèle)
//   node e2e/run-sheets.mjs        (autre terminal)
// FAIL_UPLOADS=n : les n premiers envois de morceaux du paquet 3D sont refusés (comme Cloudinary > 10 Mo).
import http from 'node:http';
import { readFileSync, existsSync, statSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { fork } from 'node:child_process';
import { tmpdir } from 'node:os';
import { gunzipSync } from 'node:zlib';
import { join, extname, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(here, '..', '..', 'public');
const ZIP = process.env.ZIP ?? join(here, 'fixture.zip');
const ZIP_NAME = basename(ZIP);
const PORT = Number(process.env.PORT || 4173);
const models = new Map();
const sets = new Map();
const blobs = new Map();
// projet VEM (PATCH /projects/p1 = modification faite dans VEM, pour tester la reprise dans le cartouche)
const project = {
  id: 'p1', name: 'NVIDIA Hospitality Berlin', internalNumber: '6066RNVIDVIE', address: 'Messedamm 22', city: 'Berlin', installationStart: '2026-10-05T00:00:00Z',
  client: { name: 'Image Construction Messe- und Eventbau GmbH' },
  technicalManager: { id: 'u1', firstName: 'Amaury', lastName: 'Pinchart', email: 'amaury.pinchart@span-tech.com' },
  team: [{ role: 'sales_engineer', user: { id: 'u2', firstName: 'Norick', lastName: 'Palm', email: 'norick.palm@span-tech.com' } }],
  trucks: [{ loadingDate: '2026-10-01T06:00:00Z' }],
};
let failUploads = Number(process.env.FAIL_UPLOADS || 0);
// étude structure : bibliothèque en ligne et études
const library = new Map();
const thermalLib = new Map();
const thermalStudies = new Map();
const thermalReports = new Map();
let seqThermal = 0;
const studies = new Map();
const reports = new Map();
const advisorThreads = new Map();
const advisorVariants = [];
let seqStruct = 0;
const libraryRow = (b, prev) => ({
  id: prev?.id ?? `L${++seqStruct}`, kind: b.kind, key: b.key, name: b.name, data: b.data ?? {}, source: b.source ?? null,
  keyStructRef: b.match?.structRef ?? null, keyArticle: b.match?.articleRef ?? null, keyDefinition: b.match?.definition ?? null,
  keyFingerprint: b.match?.fingerprint ?? null, keyModuleType: b.match?.moduleType ?? null, disabled: !!b.disabled,
  confirmedBy: 'u1', confirmedAt: new Date().toISOString(),
});
// loading liste : règles validées (+ historique), catalogue ajouté
const loadingRules = new Map();
const loadingHistory = [];
const loadingCatalogue = new Map();
const loadingMatches = new Map();
const loadingLists = new Map();
const thermalClimateCalls = [];
const loadingObs = [];
let saves = 0;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.rbz': 'application/zip', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff' };

const json = (res, data, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: status < 400, data, error: status >= 400 ? data : undefined }));
};
const body = (req) => new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))); });
const list = (m) => { const { sceneIndex, ...rest } = m; return rest; };
function multipart(req, raw) {
  const boundary = '--' + req.headers['content-type'].split('boundary=')[1];
  const fields = {};
  let file = null;
  for (const chunk of raw.toString('latin1').split(boundary)) {
    const m = chunk.match(/name="([^"]+)"(; filename="[^"]*")?\r\n(?:Content-Type: [^\r]*\r\n)?\r\n([\s\S]*)\r\n$/);
    if (!m) continue;
    if (m[2]) file = Buffer.from(m[3], 'latin1');
    else fields[m[1]] = m[3];
  }
  return { fields, file };
}

const appSettings = new Map();
// fichiers enregistrés dans les Fichiers du projet (PDF / DXF des planches) ; GET /__test/project-files pour les tests
const projectFiles = [];
// vues 2D partagées (PUT / GET / HEAD /plans/linework/:key) ; GET /__test/linework = nombre de vues reçues
const sharedLinework = new Map();

// PDF fait par le serveur : même rendu compilé que le backend (../plans-server, `vite build -c vite.server.config.ts`) ;
// NO_SERVER_PDF=1 = absent (export dans le navigateur). GET /__test/pdf-jobs = tâches terminées.
const RENDERER = join(here, '..', '..', 'plans-server', 'pdf-render.mjs');
const pdfJobs = new Map();
let packageDownloads = 0;
const pdfDone = [];
let pdfSeq = 0;
const pdfAvailable = () => !process.env.NO_SERVER_PDF && existsSync(RENDERER);
const pdfStatus = (j) => ({ id: j.id, status: j.status, page: j.page, pages: j.pages, detail: j.detail, message: j.message, size: j.size, failedImages: j.failedImages, missingViews: j.missingViews });

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (p === '/__test/project-files') return json(res, projectFiles);
  if (p === '/__test/linework') return json(res, { count: sharedLinework.size });
  if (p === '/__test/pdf-jobs') return json(res, pdfDone);
  if (p === '/__test/package-downloads') return json(res, { count: packageDownloads });
  if (p === '/__test/thermal-climate') return json(res, thermalClimateCalls);
  if (p.startsWith('/api/v1/')) {
    if (req.headers.authorization !== 'Bearer tok') return json(res, 'Non autorisé', 401);
    const a = p.slice(7);
    if (a === '/projects/p1' && req.method === 'PATCH') { Object.assign(project, JSON.parse((await body(req)).toString())); return json(res, project); }
    if (a === '/projects/p1') return json(res, project);
    if (a === '/auth/me') return json(res, { id: 'u1', firstName: 'Amaury', lastName: 'Pinchart', role: 'technical_manager', plansAccess: true });
    if (a === '/projects/p1/files') return json(res, [{ id: 'f1', fileName: ZIP_NAME, fileUrl: '/files/model.zip', fileSize: statSync(ZIP).size, createdAt: new Date().toISOString() }]);
    // vues spéciales : assistant « Décris la vue » scripté (mêmes réponses types que tests/customViews/aiFixture.ts)
    const lwk = a.match(/^\/plans\/linework\/([0-9a-f]{64})$/);
    if (lwk && req.method === 'PUT') { const b = await body(req); if (!process.env.NO_SHARE) sharedLinework.set(lwk[1], b); return json(res, { key: lwk[1] }); }
    if (lwk) {
      const b = sharedLinework.get(lwk[1]);
      if (!b) { res.writeHead(204); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      return res.end(req.method === 'HEAD' ? undefined : b);
    }
    if (a === '/plans/pdf-jobs/available') return json(res, { available: pdfAvailable() });
    if (a === '/plans/project/p1/pdf-jobs' && req.method === 'POST') {
      if (!pdfAvailable()) return json(res, 'absent', 503);
      const { manifest } = JSON.parse((await body(req)).toString());
      // images du faux serveur : adresses relatives → absolues pour le processus de rendu
      for (const s of manifest.sheets) for (const i of s.items) if (i.type === 'image3d' && i.url?.startsWith('/')) i.url = `http://localhost:${PORT}${i.url}`;
      const id = `job${++pdfSeq}`;
      const dir = mkdtempSync(join(tmpdir(), 'vem-e2e-pdf-'));
      mkdirSync(join(dir, 'views'));
      mkdirSync(join(dir, 'lw'));
      writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
      if (process.env.PDF_DEBUG) for (const s of manifest.sheets) for (const i of s.items) if (i.type === 'viewport') console.log(`[server] fenêtre ${i.id} ${s.number} ${i.label ?? ''} ${JSON.stringify(i.request.view)} ${i.frameView ? 'cadre' : ''} ${i.custom ? 'custom' : ''} ${i.request.floorCut ?? ''} ${i.lineworkKey ? 'clé' : 'SANS-CLÉ'}`);
      pdfJobs.set(id, { id, dir, keys: [], status: 'waiting', fileName: manifest.fileName, uploaded: 0, views: 0 });
      return json(res, { id }, 201);
    }
    const pj = a.match(/^\/plans\/pdf-jobs\/([a-z0-9]+)(?:\/(missing|start|file|save|linework|views)(?:\/([^/]+))?)?$/);
    if (pj && pdfJobs.has(pj[1])) {
      const j = pdfJobs.get(pj[1]);
      const what = pj[2];
      if (what === 'missing') {
        const { keys } = JSON.parse((await body(req)).toString());
        j.keys = keys;
        return json(res, { missing: keys.filter((k) => !sharedLinework.has(k)) });
      }
      if (what === 'linework') { writeFileSync(join(j.dir, 'lw', `${pj[3]}.bin`), await body(req)); j.uploaded++; return json(res, { key: pj[3] }); }
      if (what === 'views') {
        const b = await body(req);
        writeFileSync(join(j.dir, 'views', `${pj[3]}.bin`), b);
        j.views++;
        if (process.env.PDF_DEBUG) {
          const raw = gunzipSync(b);
          const head = JSON.parse(raw.subarray(8, 8 + raw.readUInt32LE(4)).toString());
          console.log(`[server] vue ${pj[3]} : clé ${head.key ? head.key.slice(0, 12) : '—'} ${head.error ?? ''} ${head.paint ? 'peinte' : ''}`);
        }
        return json(res, null);
      }
      if (what === 'start') {
        const o = JSON.parse((await body(req)).toString());
        writeFileSync(join(j.dir, 'options.json'), JSON.stringify(o));
        for (const k of j.keys) if (sharedLinework.has(k) && !existsSync(join(j.dir, 'lw', `${k}.bin`))) writeFileSync(join(j.dir, 'lw', `${k}.bin`), sharedLinework.get(k));
        Object.assign(j, { status: 'running', page: 0, pages: undefined, size: undefined, message: undefined, options: o });
        const child = fork(RENDERER, [j.dir], { execArgv: ['--max-old-space-size=1024', '--expose-gc'], stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
        j.child = child;
        child.on('message', (m) => {
          if (m.type === 'progress') Object.assign(j, { page: m.page, pages: m.pages });
          else if (m.type === 'done') Object.assign(j, { status: 'done', size: m.size, failedImages: m.failedImages, missingViews: m.missingViews });
          else if (m.type === 'error') j.message = m.message;
        });
        child.on('exit', (code) => {
          j.child = null;
          if (j.status !== 'done') Object.assign(j, { status: 'error', message: j.message ?? `code ${code}` });
          else pdfDone.push({ id: j.id, size: j.size, uploaded: j.uploaded, views: j.views, keys: j.keys.length, options: j.options, missingViews: j.missingViews, failedImages: j.failedImages });
          console.log(`[server] PDF ${j.id} : ${j.status} ${j.size ?? ''} o ${j.message ?? ''}`);
        });
        return json(res, pdfStatus(j));
      }
      if (what === 'file') { const b = readFileSync(join(j.dir, 'out.pdf')); res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': b.length }); return res.end(b); }
      if (what === 'save') {
        const b = readFileSync(join(j.dir, 'out.pdf'));
        const key = 'file-' + blobs.size;
        blobs.set(key, { buf: b, type: 'application/pdf' });
        const row = { id: key, projectId: 'p1', fileName: j.fileName, fileUrl: '/blob/' + key, fileSize: b.length, category: 'plans', createdAt: new Date().toISOString(), serverPdf: true };
        projectFiles.push(row);
        return json(res, row, 201);
      }
      if (req.method === 'DELETE') { j.child?.kill('SIGKILL'); pdfJobs.delete(j.id); rmSync(j.dir, { recursive: true, force: true }); return json(res, null); }
      return json(res, pdfStatus(j));
    }
    if (a === '/plans/ai/status') return json(res, { enabled: true, model: 'mock-haiku' });
    if (a === '/plans/ai/view' && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      const t = String(b.text || '').toLowerCase();
      const usage = { model: 'mock-haiku', inputTokens: 1200, outputTokens: 150, costUsd: 0.0002, durationMs: 40 };
      let out = { ops: [], questions: ['Je n’ai pas compris : quelle vue voulez-vous ?'], confidence: 0.2, rationale: '', removed: [] };
      if (t.includes('spanndecke') || (t.includes('toiture') && t.includes('plafond'))) {
        const mode = t.includes('ensemble puis') ? 'assembled+exploded' : t.includes('getrennt') || t.includes('séparées') ? 'exploded' : 'assembled';
        out = { ops: [{ op: 'usePreset', key: 'roof-under-no-ceiling' }, { op: 'setLayout', mode }], questions: [], confidence: 0.9, rationale: 'Préréglage « Dessous de toiture — sans plafond », disposition demandée.', name: 'Dessous de toiture — sans plafond tendu', removed: [] };
      } else if (t.includes('coupe longitudinale')) {
        const m = /vbx-\d+/i.exec(t) ?? /vbx-\d+/i.exec((b.answers || []).map((x) => x.answer).join(' '));
        out = m
          ? { ops: [{ op: 'setBox', moduleId: m[0].toUpperCase() }, { op: 'addCut', axis: 'long', ref: 'mid', offset: 0, label: 'A' }], questions: [], confidence: 0.8, rationale: `Coupe A-A au milieu de ${m[0].toUpperCase()}.`, removed: [] }
          : { ops: [{ op: 'addCut', axis: 'long', ref: 'mid', offset: 0, label: 'A' }], questions: ['Dans quelle Viewbox (VBX-xx) ?'], confidence: 0.4, rationale: 'Coupe longitudinale ; la Viewbox n’est pas précisée.', removed: [] };
      }
      return json(res, { ...out, usage });
    }
    if (a.startsWith('/settings/')) {
      // réglages partagés (app_settings) gardés en mémoire : étiquettes de vue, préréglages…
      const key = decodeURIComponent(a.slice('/settings/'.length));
      if (req.method === 'PUT') { appSettings.set(key, JSON.parse((await body(req)).toString()).value); return json(res, appSettings.get(key)); }
      return json(res, appSettings.has(key) ? appSettings.get(key) : null);
    }
    if (a === '/loading/rules' && req.method === 'GET') return json(res, [...loadingRules.values()]);
    if (a === '/loading/rules' && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      const prev = loadingRules.get(b.rule.key);
      const version = (prev?.version ?? 0) + 1;
      const row = { id: prev?.id ?? `R${loadingRules.size + 1}`, key: b.rule.key, data: { ...b.rule, version }, active: b.rule.active !== false, version, updatedBy: 'u1', updatedAt: new Date().toISOString() };
      loadingRules.set(row.key, row);
      loadingHistory.push({ id: `H${loadingHistory.length + 1}`, ruleKey: row.key, version, before: prev?.data ?? null, after: row.data, reason: b.reason ?? null, source: b.rule.source, projectId: b.projectId ?? null, listId: null, userId: 'u1', createdAt: new Date().toISOString() });
      return json(res, row, 201);
    }
    const lrd = a.match(/^\/loading\/rules\/([^/]+)$/);
    if (lrd && req.method === 'DELETE') { loadingRules.delete(decodeURIComponent(lrd[1])); return json(res, null); }
    if (a === '/loading/validated-lists' && req.method === 'GET') return json(res, [...loadingLists.values()].filter((l) => l.status === 'validee').map((l) => ({ ...l, project: { name: project.name, internalNumber: project.internalNumber } })));
    if (a === '/loading/observations' && req.method === 'GET') { const k = url.searchParams.get('kind'); return json(res, loadingObs.filter((o) => !k || o.kind === k)); }
    const llo = a.match(/^\/loading\/lists\/([^/]+)\/observations$/);
    if (llo && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      const row = { id: `O${loadingObs.length + 1}`, listId: llo[1], createdAt: new Date().toISOString(), ...b };
      loadingObs.unshift(row);
      return json(res, row, 201);
    }
    const lrh = a.match(/^\/loading\/rules\/(.+)\/history$/);
    if (lrh && req.method === 'GET') return json(res, loadingHistory.filter((h) => h.ruleKey === decodeURIComponent(lrh[1])).reverse());
    if (a === '/loading/catalogue' && req.method === 'GET') return json(res, [...loadingCatalogue.values()]);
    if (a === '/loading/catalogue' && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      const row = { ref: b.ref, designation: b.designation, data: b.data ?? {}, createdBy: 'u1', createdAt: new Date().toISOString() };
      loadingCatalogue.set(b.ref, row);
      return json(res, row, 201);
    }
    if (a === '/loading/matches' && req.method === 'GET') return json(res, [...loadingMatches.values()]);
    if (a === '/loading/matches' && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      const row = { id: loadingMatches.get(b.signature)?.id ?? `M${loadingMatches.size + 1}`, keyDefinition: null, keyFingerprint: null, triangles: null, ...b };
      loadingMatches.set(b.signature, row);
      return json(res, row, 201);
    }
    if (a === '/loading/project/p1/lists' && req.method === 'GET') return json(res, [...loadingLists.values()].reverse());
    if (a === '/loading/project/p1/lists' && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      const now = new Date().toISOString();
      const row = { id: `LL${loadingLists.size + 1}`, projectId: 'p1', topology: null, overrides: null, answers: null, lines: null, corrections: null, status: 'brouillon', rulesVersion: null, inputKey: null, orderNo: null, revision: 1, createdAt: now, updatedAt: now, ...b };
      loadingLists.set(row.id, row);
      return json(res, row, 201);
    }
    const ll = a.match(/^\/loading\/lists\/([^/]+)$/);
    const lle = a.match(/^\/loading\/lists\/([^/]+)\/export$/);
    if (lle && req.method === 'POST') {
      const row = loadingLists.get(lle[1]);
      const { fields, file } = multipart(req, await body(req));
      if (!row || !file) return json(res, 'Loading liste ou fichier introuvable', 400);
      if (file.slice(0, 2).toString('latin1') !== 'PK') return json(res, 'Pas un fichier .xlsx', 400);
      row.revision += 1;
      return json(res, { file: { id: `F${row.revision}`, fileName: fields.fileName, fileUrl: 'mock://xlsx', fileSize: file.length, category: 'loading_liste' }, list: row }, 201);
    }
    const llv = a.match(/^\/loading\/lists\/([^/]+)\/validate$/);
    if (llv && req.method === 'POST') {
      const row = loadingLists.get(llv[1]);
      const b = JSON.parse((await body(req)).toString());
      Object.assign(row, { lines: b.lines, status: 'validee', validatedAt: new Date().toISOString() });
      for (const o of b.observations ?? []) loadingObs.unshift({ id: `O${loadingObs.length + 1}`, listId: row.id, createdAt: new Date().toISOString(), ...o });
      return json(res, row);
    }
    if (ll && req.method === 'PUT') {
      const row = loadingLists.get(ll[1]);
      if (!row) return json(res, 'Loading liste introuvable', 404);
      Object.assign(row, JSON.parse((await body(req)).toString()), { updatedAt: new Date().toISOString() });
      return json(res, row);
    }
    // bibliothèque thermique (src/routes/thermal.ts)
    if (a === '/thermal/ai/status' && req.method === 'GET') return json(res, { enabled: true, model: 'mock' });
    if (a === '/thermal/ai/wall' && req.method === 'POST') {
      // paroi décrite en texte (src/services/thermalAi.ts describeWall), réponse simulée déjà contrôlée
      return json(res, {
        system: 'timber',
        stud: { width: null, spacing: null, wall: null },
        layers: [
          { kind: 'board', material: 'MDF-600', t: null, framed: false, label: 'MDF' },
          { kind: 'air', material: null, t: 40, framed: false, label: 'vide technique' },
          { kind: 'vapour', material: 'PARE-VAPEUR', t: null, framed: false, label: 'pare-vapeur' },
          { kind: 'insulation', material: 'LAINE-ROCHE-035', t: 140, framed: true, label: 'laine de roche' },
        ],
        questions: ['épaisseur du MDF : à préciser'],
        notes: '',
        removed: [],
      });
    }
    if (a === '/thermal/climate' && req.method === 'POST') {
      // climat mensuel simulé (src/services/thermalClimate.ts : NASA POWER + OpenStreetMap) — valeurs synthétiques
      const b = JSON.parse((await body(req)).toString() || '{}');
      thermalClimateCalls.push(b.place ?? '');
      if (/introuvable/i.test(b.place ?? '')) return json(res, `Lieu introuvable : « ${b.place} » — préciser (ville, pays)`, 404);
      const T = [-2, -1, 3, 7, 12, 15, 18, 17, 13, 8, 3, -1];
      return json(res, {
        place: b.place,
        found: `${b.place}, Testland`,
        lat: 46.948,
        lon: 7.447,
        elevation: 800,
        months: T.map((t, i) => ({ theta: t, rh: [0.85, 0.8, 0.75, 0.72, 0.72, 0.7, 0.7, 0.72, 0.78, 0.83, 0.86, 0.87][i] })),
        period: '2001–2020',
        source: 'NASA POWER (simulé, e2e)',
        url: 'https://power.larc.nasa.gov/',
      });
    }
    if (a === '/thermal/ai/product' && req.method === 'POST') {
      // fiche simulée (src/services/thermalAi.ts) : une valeur retrouvée dans la page, une seulement dans l'extrait, une nulle part
      const b = JSON.parse((await body(req)).toString());
      const page = { url: 'https://example.com/eurothane-g.pdf', title: 'Eurothane G — fiche technique' };
      const ok = { verified: 'citation', missing: [] };
      return json(res, {
        brand: 'Recticel',
        name: `Eurothane G (${b.query})`,
        kind: 'insulation',
        family: 'insulation',
        thicknesses: { values: [60, 80, 100, 120], ...page, quote: 'Épaisseurs : 60, 80, 100, 120 mm', check: ok },
        lambdaD: { value: 0.022, ...page, quote: 'λD = 0,022 W/(m·K)', check: ok },
        lambdaDesign: null,
        declaredU: [],
        Ud: null,
        Uw: null,
        mu: { value: 60, ...page, quote: 'μ = 60', check: { verified: 'quote', missing: [] } },
        rho: { value: 33, ...page, quote: 'densité', check: { verified: 'no', missing: [33] } },
        euroclass: { text: 'F', ...page, quote: 'Euroclasse F' },
        questions: ['Parement aluminium ou multicouche ?'],
        notes: '',
        sources: [page],
        usage: { costUsd: 0.06, durationMs: 1000 },
      });
    }
    if (a === '/thermal/library' && req.method === 'GET') return json(res, [...thermalLib.values()]);
    if ((a === '/thermal/library' || a === '/thermal/library/import') && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      const list = a.endsWith('/import') ? b.entries : [b];
      for (const e of list) {
        const k = `${e.kind}:${e.key}`;
        const prev = thermalLib.get(k);
        thermalLib.set(k, { id: prev?.id ?? `T${++seqThermal}`, kind: e.kind, key: e.key, name: e.name, data: e.data ?? {}, status: e.status ?? 'suggested', disabled: !!e.disabled, confirmedBy: 'u1', confirmedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      }
      return json(res, a.endsWith('/import') ? { imported: list.length } : thermalLib.get(`${b.kind}:${b.key}`));
    }
    if (a === '/thermal/project/p1/studies' && req.method === 'GET') return json(res, [...thermalStudies.values()].reverse());
    if (a === '/thermal/project/p1/studies' && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      const now = new Date().toISOString();
      const st = { id: `TS${++seqThermal}`, projectId: 'p1', modelVersionId: null, name: 'Étude thermique', settings: {}, resultsSummary: {}, status: 'draft', createdAt: now, updatedAt: now, ...b };
      thermalStudies.set(st.id, st);
      return json(res, st);
    }
    const ts = a.match(/^\/thermal\/studies\/(\w+)$/);
    if (ts && req.method === 'PUT') {
      const st = thermalStudies.get(ts[1]);
      if (!st) return json(res, 'Étude introuvable', 404);
      Object.assign(st, JSON.parse((await body(req)).toString()), { updatedAt: new Date().toISOString() });
      return json(res, st);
    }
    // rapports de l'étude thermique (PDF / Excel)
    const trs = a.match(/^\/thermal\/studies\/(\w+)\/reports$/);
    if (trs && req.method === 'GET') return json(res, [...thermalReports.values()].filter((r) => r.studyId === trs[1]).reverse());
    if (trs && req.method === 'POST') {
      const { fields, file } = multipart(req, await body(req));
      const xlsx = /\.xlsx$/i.test(fields.fileName || '');
      const key = 'thermal-' + blobs.size;
      blobs.set(key, { buf: file, type: xlsx ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf' });
      const r = { id: `TR${++seqThermal}`, studyId: trs[1], projectId: 'p1', kind: xlsx ? 'xlsx' : 'pdf', lang: fields.lang, variant: fields.variant, verdict: fields.verdict, pages: Number(fields.pages), fileName: fields.fileName, url: '/blob/' + key, sizeBytes: file.length, createdAt: new Date().toISOString() };
      thermalReports.set(r.id, r);
      console.log(`[server] rapport thermique ${r.id} : ${r.fileName}, ${r.pages} pages, ${file.length} octets`);
      return json(res, r);
    }
    const trd = a.match(/^\/thermal\/reports\/(\w+)$/);
    if (trd && req.method === 'DELETE') { thermalReports.delete(trd[1]); return json(res, null); }
    const tl = a.match(/^\/thermal\/library\/(\w+)$/);
    if (tl && req.method === 'DELETE') { for (const [k, v] of thermalLib) if (v.id === tl[1]) thermalLib.delete(k); return json(res, null); }
    if (a === '/structure/library' && req.method === 'GET') return json(res, [...library.values()]);
    if (a === '/structure/library' && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      const k = `${b.kind}:${b.key}`;
      library.set(k, libraryRow(b, library.get(k)));
      return json(res, library.get(k));
    }
    if (a === '/structure/library/import' && req.method === 'POST') {
      const { entries } = JSON.parse((await body(req)).toString());
      for (const b of entries) library.set(`${b.kind}:${b.key}`, libraryRow(b, library.get(`${b.kind}:${b.key}`)));
      return json(res, { imported: entries.length });
    }
    const lib = a.match(/^\/structure\/library\/(\w+)$/);
    if (lib && req.method === 'DELETE') { for (const [k, v] of library) if (v.id === lib[1]) library.delete(k); return json(res, null); }
    if (a === '/structure/project/p1/studies' && req.method === 'GET') return json(res, [...studies.values()].reverse());
    if (a === '/structure/project/p1/studies' && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      const now = new Date().toISOString();
      const st = { id: `S${++seqStruct}`, projectId: 'p1', modelVersionId: null, name: 'Étude structure', settings: {}, assignments: {}, resultsSummary: {}, status: 'draft', stale: false, createdAt: now, updatedAt: now, ...b };
      studies.set(st.id, st);
      return json(res, st);
    }
    // IA de l'étude structure : réponses simulées (le vrai serveur appelle Claude, avec contrôle des chiffres)
    const usage = { model: 'mock', inputTokens: 1200, outputTokens: 300, costUsd: 0.01, durationMs: 800 };
    if (a === '/structure/ai/status') return json(res, { enabled: process.env.AI !== '0', model: 'mock' });
    if (a === '/structure/ai/calls') return json(res, { days: 30, count: 3, costUsd: 0.03, calls: [] });
    if (a === '/structure/ai/identify' && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      console.log(`[server] IA identify : ${b.type.label}, ${b.images?.length ?? 0} image(s) de ${b.images?.map((i) => i.data.length).join(' / ')} car.`);
      return json(res, { suggestion: { role: 'load', nature: 'wall', material: null, section: null, weight: { value: 50, unit: 'kg/m' }, windClosed: true, confidence: 0.72, questions: ['La paroi est-elle vitrée ?'], rationale: 'Élément plan vertical le long d’un côté : mur léger.' }, usage });
    }
    if (a === '/structure/ai/model' && req.method === 'POST') {
      // analyse du modèle simulée (S12.6) : nouveau type, traverses de toiture confirmées, clamp proposé, produits
      const b = JSON.parse((await body(req)).toString());
      const size = Buffer.byteLength(JSON.stringify(b));
      console.log(`[server] IA modèle : ${b.modules.length} type(s) de module, ${b.structure?.groups.length ?? 0} groupe(s) de barres, ${b.products.length} produit(s), ${b.images?.length ?? 0} image(s), ${(size / 1e6).toFixed(2)} Mo, réponses ${b.answers?.length ?? 0}`);
      const g = b.structure?.groups ?? [];
      const products = b.products
        .filter((p) => p.status !== 'known')
        .slice(0, 30)
        .map((p, k) => ({
          typeKey: p.typeKey,
          role: p.category === 'STRUCTURE' ? 'ignored' : 'load',
          nature: p.category === 'STRUCTURE' ? 'decor' : 'other',
          material: null,
          section: null,
          windClosed: null,
          weight: null,
          confidence: k % 4 === 3 ? 0.35 : 0.75,
          questions: k % 4 === 3 ? ['À quoi sert cette pièce ?'] : [],
          rationale: p.category === 'STRUCTURE' ? 'petite pièce de liaison, comprise dans le type de box' : 'élément posé dans la box, sans rôle porteur',
        }));
      return json(res, {
        analysis: {
          structure: {
            verdict: g.length ? 'new-type' : 'viewbox',
            moduleType: g.length ? null : 'VIEWBOX-5900-EU',
            confidence: 0.7,
            reasons: g.length ? ['traverses seules, sans lisses, rives en C : ce n’est pas une Viewbox standard'] : ['même grille que la Viewbox'],
            barGroups: g.map((x) => ({ group: x.group, role: x.roleGuess, section: x.current, roll: null, confidence: 0.8, note: '' })),
            joints: { column: 'semi', stack: 'clamp', side: 'custom', evidence: 'aucun plat d’empilement dessiné ; un clamp en tête serrerait les box entre elles' },
            deck: { span: 'u', material: null },
          },
          products,
          groups: [],
          alerts: ['les panneaux de toiture sont exportés hors du composant de la box'],
          questions: b.answers?.length ? [] : ['Les box seront-elles empilées ?'],
        },
        removed: [],
        usage,
      });
    }
    if (a === '/structure/ai/group' && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      return json(res, { groups: b.types.length >= 2 ? [{ keys: b.types.slice(0, 2).map((t) => t.key), label: 'même pièce', reason: 'même catégorie et dimensions proches' }] : [], usage });
    }
    if (a === '/structure/ai/review' && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      const n = b.facts?.installation?.viewbox;
      return json(res, { alerts: [{ severity: 'info', message: `Les ${n} Viewbox sont reliées ; aucune incohérence de poids relevée.`, elements: [] }], dropped: 0, usage });
    }
    if (a === '/structure/ai/write' && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      const i = b.facts.installation;
      return json(res, { texts: { description: `Installation de ${i.viewbox} Viewbox sur ${i.niveaux} niveaux, rédigée par l’IA simulée.`, instructions: ['Surveiller le vent pendant l’exploitation.'], conclusion: `Conclusion de l’IA simulée : ${b.facts.verdict.resultat}.` }, attempts: 1, usage });
    }
    if (a === '/structure/ai/joint' && req.method === 'POST') {
      // assistant simulé : reprend les composants du formulaire, propose le chemin du soulèvement, pose les questions
      const b = JSON.parse((await body(req)).toString());
      const d = b.design;
      const bolt = d.components.find((c) => c.kind === 'bolt');
      return json(res, {
        reply: `J’ai compris : la pièce ${d.components[0]?.id ?? ''} passe sous le gousset et le boulon ${bolt?.id ?? ''} la tient depuis la platine de pied. Pour la calculer il me manque surtout la classe du boulon et la soudure du gousset.`,
        questions: ['Quelle est la classe du boulon (8.8 ou 10.9) ?', 'Quelle est la gorge et la longueur de la soudure du gousset ?'],
        proposal: { function: { antiSlide: true, antiUplift: true, carriesCompression: false }, principle: 'positive', replaces: 'verticalLink', perCorner: 1, paths: d.paths },
        usage,
      });
    }
    if (a === '/structure/ai/material-search' && req.method === 'POST') {
      return json(res, { name: 'Panneau mural', layers: [{ name: 'Nidaplast 8', material: 'PP', thicknessMm: 45, densityKgM3: 80, surfaceMassKgM2: null, url: 'https://example.com/nidaplast', title: 'Nidaplast', quote: 'densité 80 kg/m³', check: { verified: 'citation', missing: [] } }], frame: { name: 'profilé alu', kgPerM: 1.2, url: 'https://example.com/alu', title: 'alu', quote: '1,2 kg/m', check: { verified: 'quote', missing: [] } }, questions: [], notes: '', sources: [], usage });
    }
    // conseil ingénieur : conversation simulée (le vrai serveur appelle Claude ; les outils tournent dans le navigateur)
    const adv = a.match(/^\/structure\/studies\/(\w+)\/advisor$/);
    if (adv && req.method === 'GET') return json(res, advisorThreads.get(adv[1]) ?? { studyId: adv[1], messages: [], variants: [] });
    if (adv && req.method === 'PUT') { const b = JSON.parse((await body(req)).toString()); advisorThreads.set(adv[1], { studyId: adv[1], ...b }); return json(res, { updatedAt: new Date().toISOString() }); }
    if (a === '/structure/ai/advisor' && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      const msgs = b.messages;
      const last = msgs[msgs.length - 1];
      const results = last.content.filter((c) => c.type === 'tool_result').map((c) => { try { return JSON.parse(c.content); } catch { return c.content; } });
      const question = [...msgs].reverse().find((m) => m.role === 'user' && m.content.some((c) => c.type === 'text'))?.content.find((c) => c.type === 'text').text ?? '';
      const tool = (name, input) => ({ type: 'tool_use', id: `tu_${++seqStruct}`, name, input });
      const say = (text) => json(res, { append: [{ role: 'assistant', content: [{ type: 'thinking', thinking: 'Je relis le calcul et je vérifie la solution par une simulation.', signature: 'x' }, { type: 'text', text }] }], stopReason: 'end_turn', unverified: [], usage });
      const call = (...uses) => json(res, { append: [{ role: 'assistant', content: [{ type: 'text', text: 'Je regarde le calcul.' }, ...uses] }], stopReason: 'tool_use', unverified: [], usage });
      console.log(`[server] conseil ingénieur : ${msgs.length} messages, ${results.length} résultat(s) d'outil`);
      if (/applique/i.test(question)) {
        if (!results.length) return call(tool('appliquer_variante', { variante: [...advisorVariants].pop(), raison: 'la variante passe' }));
        return say(results[0].appliquee ? `C’est appliqué : la variante ${results[0].variante} est maintenant l’étude.` : 'D’accord, je n’applique pas.');
      }
      if (/sol/i.test(question)) {
        if (!results.length) return call(tool('etudier_sol', { portance: { valeur: 400, unite: 'kg/m²' } }));
        const r = results[0];
        const t = r.types_appui[0];
        return say(`Avec **${r.portance.kg_m2} kg/m²** (${String(r.portance.kN_m2).replace('.', ',')} kN/m²), l’appui le plus chargé (${t.appui_le_plus_charge.appui}) pousse ${t.appui_le_plus_charge.pression_kg_m2} kg/m² sur le sol.\n- Solution : ${t.solution?.resume ?? 'aucune'}\n- Public maximal : ${r.public_maximal ? r.public_maximal.personnes : '?'} personnes`);
      }
      if (!results.length) return call(tool('etat_etude', {}), tool('diagnostic', {}));
      const diag = results.find((r) => r && r.problemes);
      if (diag) {
        const piste = diag.problemes.flatMap((p) => p.pistes).find((x) => x.simulable);
        if (!piste) return say('Tout passe déjà.');
        return call(tool('simuler_variante', { titre: piste.titre, piste: piste.piste }));
      }
      const sim = results.find((r) => r && r.variante);
      if (sim) {
        advisorVariants.push(sim.variante);
        return say(`La variante **${sim.variante}** donne : ${sim.comparaison.verdict_avant} → **${sim.comparaison.verdict_apres}**.\n- ${sim.changements.join('\n- ')}\nJe peux l’appliquer à l’étude si vous êtes d’accord.`);
      }
      return say('Je n’ai pas compris le résultat.');
    }
    // rapports PDF d'une étude
    const rps = a.match(/^\/structure\/studies\/(\w+)\/reports$/);
    if (rps && req.method === 'GET') return json(res, [...reports.values()].filter((r) => r.studyId === rps[1]).reverse());
    if (rps && req.method === 'POST') {
      const { fields, file } = multipart(req, await body(req));
      const key = 'pdf-' + blobs.size;
      blobs.set(key, { buf: file, type: 'application/pdf' });
      const r = { id: `R${++seqStruct}`, studyId: rps[1], lang: fields.lang, variant: fields.variant, verdict: fields.verdict, pages: Number(fields.pages), fileName: fields.fileName, url: '/blob/' + key, sizeBytes: file.length, createdBy: 'u1', createdAt: new Date().toISOString() };
      reports.set(r.id, r);
      console.log(`[server] rapport ${r.id} : ${r.fileName}, ${r.pages} pages, ${file.length} octets`);
      return json(res, r);
    }
    const rpd = a.match(/^\/structure\/reports\/(\w+)$/);
    if (rpd && req.method === 'DELETE') { reports.delete(rpd[1]); return json(res, null); }
    const stu = a.match(/^\/structure\/studies\/(\w+)$/);
    if (stu && req.method === 'PUT') { const st = studies.get(stu[1]); Object.assign(st, JSON.parse((await body(req)).toString()), { updatedAt: new Date().toISOString() }); return json(res, st); }
    if (stu && req.method === 'GET') return json(res, studies.get(stu[1]));
    if (a === '/plans/project/p1/models' && req.method === 'GET') return json(res, [...models.values()].map(list));
    if (a === '/plans/project/p1/models' && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      const same = [...models.values()].find((x) => x.sha256 === b.sha256);
      if (same) { Object.assign(same, b, { glbUrl: null, glbParts: null, glbSize: null, glbEncoding: null, status: 'indexed', updatedAt: new Date().toISOString() }); return json(res, list(same)); }
      const id = 'm' + (models.size + 1);
      // comme le serveur : les réglages (faces avant, captures, vues spéciales, peinture) passent à la nouvelle version
      const prev = [...models.values()].at(-1);
      const m = { id, projectId: 'p1', ...b, settings: structuredClone(prev?.settings ?? {}), status: 'indexed', glbUrl: null, glbSize: null, glbParts: null, glbEncoding: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      models.set(id, m);
      return json(res, list(m), 201);
    }
    const pp = a.match(/^\/plans\/models\/(\w+)\/package\/part$/);
    if (pp) {
      const { fields, file } = multipart(req, await body(req));
      if (failUploads > 0) { failUploads--; return json(res, 'File size too large. Got 13555940. Maximum is 10485760.', 400); }
      const m = models.get(pp[1]);
      const index = Number(fields.index);
      if (index === 0) m.glbParts = [];
      const key = `${pp[1]}-${Date.now()}-${index}`;
      blobs.set(key, { buf: file, type: 'application/octet-stream' });
      m.glbParts[index] = { url: '/blob/' + key, size: file.length };
      if (index === Number(fields.count) - 1) Object.assign(m, { glbUrl: m.glbParts[0].url, glbSize: Number(fields.totalSize), glbEncoding: fields.encoding, status: 'packaged' });
      return json(res, list(m));
    }
    const pt = a.match(/^\/plans\/models\/(\w+)\/paint$/);
    if (pt && req.method === 'PATCH') {
      // peinture : opérations fusionnées par id (comme src/services/plansPaint.ts)
      const { ops } = JSON.parse((await body(req)).toString());
      const m = models.get(pt[1]);
      const p = m.settings.paint ?? { v: 1, colors: [], zones: [] };
      let colors = [...p.colors];
      let zones = [...p.zones];
      for (const o of ops) {
        if (o.op === 'color.put') { const i = colors.findIndex((c) => c.id === o.color.id); if (i >= 0) colors[i] = o.color; else colors.push(o.color); }
        else if (o.op === 'color.del') colors = colors.filter((c) => c.id !== o.id);
        else if (o.op === 'zone.put') { const i = zones.findIndex((z) => z.id === o.zone.id); if (i >= 0) zones[i] = o.zone; else zones.push(o.zone); }
        else if (o.op === 'zone.del') zones = zones.filter((z) => z.id !== o.id);
      }
      zones = zones.filter((z) => z.colorId === 'none' || colors.some((c) => c.id === z.colorId));
      m.settings = { ...m.settings, paint: { v: 1, colors, zones, updatedAt: new Date().toISOString(), updatedBy: 'Amaury Pinchart' } };
      return json(res, m.settings.paint);
    }
    const st = a.match(/^\/plans\/models\/(\w+)\/settings$/);
    if (st && req.method === 'PATCH') { const b = JSON.parse((await body(req)).toString()); delete b.settings?.paint; const m = models.get(st[1]); m.settings = { ...m.settings, ...b.settings }; return json(res, { id: m.id, settings: m.settings }); }
    const gm = a.match(/^\/plans\/models\/(\w+)$/);
    if (gm && req.method === 'GET') return json(res, models.get(gm[1]));
    if (a === '/plans/project/p1/drawing-sets' && req.method === 'GET') return json(res, [...sets.values()].map(({ data, ...r }) => r));
    if (a === '/plans/project/p1/drawing-sets' && req.method === 'POST') {
      const b = JSON.parse((await body(req)).toString());
      const id = 'd' + (sets.size + 1);
      const s = { id, projectId: 'p1', modelVersionId: b.modelVersionId ?? null, title: b.title, data: b.data, revision: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      sets.set(id, s);
      console.log(`[server] jeu de plans ${id} : ${b.data.sheets.length} planches, ${JSON.stringify(b.data).length} octets`);
      return json(res, s, 201);
    }
    const ds = a.match(/^\/plans\/drawing-sets\/(\w+)$/);
    if (ds && req.method === 'GET') return json(res, sets.get(ds[1]));
    if (ds && req.method === 'PUT') {
      const b = JSON.parse((await body(req)).toString());
      const s = sets.get(ds[1]);
      if (b.data) s.data = b.data;
      if (b.title) s.title = b.title;
      if (Number.isInteger(b.revision)) s.revision = b.revision;
      s.updatedAt = new Date().toISOString();
      console.log(`[server] enregistrement n° ${++saves}`);
      const { data, ...r } = s;
      return json(res, r);
    }
    if (ds && req.method === 'DELETE') { sets.delete(ds[1]); return json(res, null); }
    if (a === '/plans/project/p1/files' && req.method === 'POST') {
      const { file, fields } = multipart(req, await body(req));
      const name = fields?.fileName || 'plans.pdf';
      const key = 'file-' + blobs.size;
      blobs.set(key, { buf: file, type: /\.pdf$/i.test(name) ? 'application/pdf' : 'application/octet-stream' });
      const row = { id: key, projectId: 'p1', fileName: name, fileUrl: '/blob/' + key, fileSize: file.length, category: 'plans', createdAt: new Date().toISOString() };
      projectFiles.push(row);
      console.log(`[server] fichier projet : ${name} (${file.length} o)`);
      return json(res, row, 201);
    }
    if (a === '/plans/project/p1/assets') {
      const { file } = multipart(req, await body(req));
      const key = 'img-' + blobs.size;
      blobs.set(key, { buf: file, type: 'image/png' });
      return json(res, { url: '/blob/' + key, publicId: key });
    }
    return json(res, 'inconnu ' + a, 404);
  }
  if (p === '/files/model.zip') { res.writeHead(200, { 'Content-Length': statSync(ZIP).size }); return res.end(readFileSync(ZIP)); }
  if (p.startsWith('/blob/')) {
    // téléchargements du modèle 3D (morceaux du paquet GLB) : GET /__test/package-downloads
    if (/^\w+-\d+-\d+$/.test(p.slice(6))) packageDownloads++;
  }
  if (p.startsWith('/blob/')) { const g = blobs.get(p.slice(6)); res.writeHead(200, { 'Content-Length': g.buf.length, 'Content-Type': g.type }); return res.end(g.buf); }
  const f = join(PUBLIC, p.endsWith('/') ? p + 'index.html' : p);
  if (!existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[extname(f)] || 'application/octet-stream' });
  res.end(readFileSync(f));
}).listen(PORT, () => console.log(`[server] http://localhost:${PORT}/plans/?projectId=p1&token=tok`));
