// Plan de fond calibré (lot 2, 16.12.2026) : un plan PDF coté ou une image posé sous le dessin, l'échelle calée sur
// une cote connue (deux clics + la longueur réelle), puis le contour d'un niveau tracé point par point. Le PDF est lu
// dans le navigateur (pdf.js, chargé à la demande) ; rien n'est envoyé au serveur. Le contour tracé garde sa source
// (fichier, page, échelle) dans le niveau.
import { useRef, useState } from 'react';
import type { P2 } from '../../thermal/core/genericBuilding';
import type { Calibration } from '../../thermal/core/planCalibration';
import { calibrate, measure, outlineFromClicks, snapOrtho } from '../../thermal/core/planCalibration';
import { fmtNumber } from '../../thermal/core/units';
import { checkPdfPage, checkPlanFile, checkPlanImage } from '../../thermal/core/fileChecks';

interface Underlay {
  url: string;
  w: number;
  h: number;
  file: string;
  page?: number;
}

async function pdfPage(file: File, page: number): Promise<Underlay> {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default as string;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    const name = (e as { name?: string }).name;
    throw new Error(name === 'PasswordException' ? 'PDF protégé par un mot de passe' : `PDF illisible (${(e as Error).message})`);
  }
  try {
    checkPdfPage(page, doc.numPages);
  } catch (e) {
    await task.destroy();
    throw e;
  }
  const p = await doc.getPage(page);
  const vp = p.getViewport({ scale: 2 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(vp.width);
  canvas.height = Math.ceil(vp.height);
  await p.render({ canvas, viewport: vp }).promise;
  const url = canvas.toDataURL('image/png');
  await task.destroy();
  return { url, w: canvas.width, h: canvas.height, file: file.name, page };
}

async function imageOf(file: File): Promise<Underlay> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  await img.decode();
  try {
    checkPlanImage(img.naturalWidth, img.naturalHeight);
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
  return { url, w: img.naturalWidth, h: img.naturalHeight, file: file.name };
}

type Mode = 'idle' | 'calibrate' | 'trace';

export function PlanTrace({ levels, onOutline }: { levels: Array<{ id: string; name: string }>; onOutline: (levelIndex: number, outline: P2[], source: { file: string; page?: number; mmPerUnit: number; ref: string }) => void }) {
  const [u, setU] = useState<Underlay | null>(null);
  const [page, setPage] = useState(1);
  const [msg, setMsg] = useState('');
  const [mode, setMode] = useState<Mode>('idle');
  const [pts, setPts] = useState<P2[]>([]);
  const [cal, setCal] = useState<Calibration | null>(null);
  const [realM, setRealM] = useState('');
  const [level, setLevel] = useState(0);
  const [ortho, setOrtho] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  const load = async (f: File, pg = page) => {
    setMsg('Lecture du plan…');
    try {
      // lot 8 : type reconnu par le contenu, taille, page existante — sinon une raison claire
      const kind = checkPlanFile({ name: f.name, size: f.size, head: new Uint8Array(await f.slice(0, 8).arrayBuffer()) });
      const x = kind === 'pdf' ? await pdfPage(f, pg) : await imageOf(f);
      setU(x);
      setFile(f);
      setCal(null);
      setPts([]);
      setMode('calibrate');
      setMsg('Clique les deux extrémités d’une cote connue, puis donne sa longueur réelle.');
    } catch (e) {
      setMsg(`Plan illisible : ${(e as Error).message}`);
    }
  };
  const at = (ev: React.MouseEvent): P2 | null => {
    const el = svg.current;
    if (!el || !u) return null;
    const r = el.getBoundingClientRect();
    return [((ev.clientX - r.left) / r.width) * u.w, ((ev.clientY - r.top) / r.height) * u.h];
  };
  const click = (ev: React.MouseEvent) => {
    const p = at(ev);
    if (!p) return;
    if (mode === 'calibrate') setPts((x) => (x.length >= 2 ? [p] : [...x, p]));
    else if (mode === 'trace') setPts((x) => [...x, p]);
  };
  const doCalibrate = () => {
    try {
      const c = calibrate(pts[0], pts[1], Number(realM.replace(',', '.')) * 1000);
      setCal(c);
      setPts([]);
      setMode('trace');
      setMsg(`Échelle : 1 unité = ${fmtNumber(c.mmPerUnit, 2)} mm. Clique les angles du contour dans l’ordre, puis « Utiliser ce contour ».`);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const outline = cal && pts.length >= 3 ? (ortho ? snapOrtho(outlineFromClicks(pts, cal)) : outlineFromClicks(pts, cal)) : [];
  const sw = u ? Math.max(u.w, u.h) / 400 : 1;

  return (
    <details data-testid="plan-trace">
      <summary>
        <b>📐 Tracer sur un plan (PDF coté ou image)</b> <span className="hint">— échelle calée sur une cote connue</span>
      </summary>
      <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input type="file" accept="application/pdf,image/png,image/jpeg" onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} data-testid="plan-trace-file" />
          <label>
            page{' '}
            <input type="number" min={1} value={page} style={{ width: 50 }} onChange={(e) => setPage(Math.max(1, Number(e.target.value) || 1))} onBlur={() => file && /\.pdf$/i.test(file.name) && load(file, page)} data-testid="plan-trace-page" />
          </label>
        </div>
        {msg && (
          <div className="hint" data-testid="plan-trace-msg">
            {msg}
          </div>
        )}
        {u && (
          <>
            <svg ref={svg} viewBox={`0 0 ${u.w} ${u.h}`} style={{ width: '100%', maxHeight: 520, border: '1px solid #e5e7eb', cursor: 'crosshair' }} onClick={click} data-testid="plan-trace-svg" data-mode={mode}>
              <image href={u.url} x={0} y={0} width={u.w} height={u.h} />
              {cal && <line x1={cal.a[0]} y1={cal.a[1]} x2={cal.b[0]} y2={cal.b[1]} stroke="#15803d" strokeWidth={sw * 2} />}
              {mode === 'calibrate' && pts.length === 2 && <line x1={pts[0][0]} y1={pts[0][1]} x2={pts[1][0]} y2={pts[1][1]} stroke="#dc2626" strokeWidth={sw * 2} />}
              {mode === 'trace' && pts.length > 1 && <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke="#1d4ed8" strokeWidth={sw * 2} />}
              {pts.map((p, i) => (
                <circle key={i} cx={p[0]} cy={p[1]} r={sw * 4} fill={mode === 'calibrate' ? '#dc2626' : '#1d4ed8'} />
              ))}
            </svg>
            {mode === 'calibrate' && (
              <div className="row" style={{ gap: 8 }}>
                <span>{pts.length}/2 points</span>
                <label>
                  longueur réelle (m) <input value={realM} onChange={(e) => setRealM(e.target.value)} style={{ width: 80 }} data-testid="plan-trace-real" />
                </label>
                <button className="btn small" disabled={pts.length !== 2 || !realM} onClick={doCalibrate} data-testid="plan-trace-calibrate">
                  Caler l’échelle
                </button>
              </div>
            )}
            {mode === 'trace' && cal && (
              <div style={{ display: 'grid', gap: 6 }}>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <span data-testid="plan-trace-scale">
                    échelle : cote {fmtNumber(cal.realMm / 1000, 2)} m = {fmtNumber(Math.hypot(cal.b[0] - cal.a[0], cal.b[1] - cal.a[1]), 0)} unités
                  </span>
                  <label>
                    <input type="checkbox" checked={ortho} onChange={(e) => setOrtho(e.target.checked)} /> redresser les côtés presque droits (± 3°)
                  </label>
                  <button className="btn small ghost" onClick={() => setPts((x) => x.slice(0, -1))} disabled={!pts.length}>
                    ↶ point
                  </button>
                  <button
                    className="btn small ghost"
                    onClick={() => {
                      setMode('calibrate');
                      setPts([]);
                      setCal(null);
                    }}
                  >
                    Recaler l’échelle
                  </button>
                </div>
                {pts.length >= 2 && (
                  <div className="hint" data-testid="plan-trace-last">
                    dernier côté : {fmtNumber(measure(pts[pts.length - 2], pts[pts.length - 1], cal) / 1000, 2)} m — à comparer à la cote du plan
                  </div>
                )}
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <select value={level} onChange={(e) => setLevel(Number(e.target.value))} data-testid="plan-trace-level">
                    {levels.map((l, i) => (
                      <option key={l.id} value={i}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                  <button
                    className="btn small"
                    disabled={outline.length < 3}
                    onClick={() => {
                      onOutline(level, outline, { file: u.file, ...(u.page ? { page: u.page } : {}), mmPerUnit: cal.mmPerUnit, ref: `cote ${fmtNumber(cal.realMm / 1000, 2)} m` });
                      setMsg(`Contour de « ${levels[level]?.name} » remplacé (${outline.length} points). Vérifie les longueurs dans « Contour point par point ».`);
                    }}
                    data-testid="plan-trace-use"
                  >
                    Utiliser ce contour ({outline.length} points)
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </details>
  );
}
