// Worker de l'étude thermique : bilan, solutions, plan (core/study.ts, core/levers.ts). Les calculs 2D des détails
// restent en cache dans le Worker d'une demande à l'autre (clé = contenu du détail).
import type { StudyRequest, StudyResponse } from './studyClient';
import type { DetailCache } from '../core/study';
import { runThermalStudy } from '../core/study';
import { autoCapsRescue, evaluateLevers, planToTarget } from '../core/levers';
import { thermalReportData } from '../report/data';
import { adviceFor } from './advice';

const cache: DetailCache = new Map();

self.onmessage = (ev: MessageEvent<StudyRequest>) => {
  const q = ev.data;
  const post = (m: StudyResponse) => (self as unknown as Worker).postMessage(m);
  try {
    if (cache.size > 400) cache.clear();
    if (q.kind === 'caps') {
      const a = autoCapsRescue(q.env, q.settings, q.lib, { toTarget: q.toTarget, cache, onProgress: (f) => post({ id: q.id, progress: f }) });
      // le résultat affiché compte les ponts ponctuels 3D si l'étude les demande
      return post({ id: q.id, result: q.settings.points3d ? runThermalStudy(q.env, a.settings, q.lib, { cache }) : a.after, caps: a });
    }
    if (q.kind === 'report') {
      const d = thermalReportData(q.env, q.settings, q.lib, cache);
      return post({ id: q.id, result: d.result, report: d });
    }
    if (q.kind === 'advice' && q.recipe) {
      const fast = runThermalStudy(q.env, q.settings, q.lib, { cache, fast: true });
      return post({ id: q.id, result: fast, advice: adviceFor(fast, q.settings, q.lib, q.recipe) });
    }
    const base = runThermalStudy(q.env, q.settings, q.lib, { cache });
    if (q.kind === 'run' || q.kind === 'trial') return post({ id: q.id, result: base });
    if (q.kind === 'levers') return post({ id: q.id, result: base, levers: evaluateLevers(q.env, q.settings, q.lib, base, cache, (f) => post({ id: q.id, progress: f })) });
    const plan = planToTarget(q.env, q.settings, q.lib, q.mode ?? 'impact', cache);
    return post({ id: q.id, result: base, plan: { ...plan } });
  } catch (e) {
    post({ id: q.id, error: (e as Error).message });
  }
};
