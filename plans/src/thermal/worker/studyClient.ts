// Étude thermique hors du fil principal : un Worker ; par genre de demande (bilan, solutions, plan), la plus récente
// annule les précédentes. Sans Worker (tests), calcul direct.
import type { Envelope } from '../core/envelope';
import type { DetailCache, StudyResult, ThermalStudySettings } from '../core/study';
import { runThermalStudy } from '../core/study';
import type { LeverResult, MouldRescue, Plan } from '../core/levers';
import { autoCapsRescue, evaluateLevers, planToTarget } from '../core/levers';
import type { AutoCapsResult } from '../core/caps';
import type { ThermalReportData } from '../report/data';
import { thermalReportData } from '../report/data';
import type { ThermalLibrary } from '../library/merge';
import type { WallRecipe } from '../core/wallRecipe';
import type { WallAdvice } from '../core/wallAdvice';
import { adviceFor } from './advice';

export interface StudyRequest {
  id: number;
  kind: 'run' | 'levers' | 'plan' | 'caps' | 'report' | 'advice' | 'trial';
  env: Envelope;
  settings: ThermalStudySettings;
  lib: ThermalLibrary;
  mode?: 'impact' | 'price';
  /** capots : aussi jusqu'à l'objectif U */
  toTarget?: boolean;
  /** conseils sur une paroi composée */
  recipe?: WallRecipe;
}
export interface StudyResponse {
  id: number;
  result?: StudyResult;
  levers?: LeverResult[];
  plan?: Plan;
  caps?: AutoCapsResult & { rescue?: MouldRescue };
  report?: ThermalReportData;
  advice?: WallAdvice[];
  progress?: number;
  error?: string;
}
export interface StudyAnswer {
  result: StudyResult;
  advice?: WallAdvice[];
  levers?: LeverResult[];
  plan?: Plan;
  caps?: AutoCapsResult & { rescue?: MouldRescue };
  report?: ThermalReportData;
}

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { kind: StudyRequest['kind']; resolve: (a: StudyAnswer) => void; reject: (e: Error) => void; progress?: (f: number) => void }>();
const inlineCache: DetailCache = new Map();

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!worker) {
    worker = new Worker(new URL('./study.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<StudyResponse>) => {
      const p = pending.get(ev.data.id);
      if (!p) return;
      if (ev.data.progress !== undefined && !ev.data.result) return p.progress?.(ev.data.progress);
      pending.delete(ev.data.id);
      if (ev.data.result) p.resolve({ result: ev.data.result, levers: ev.data.levers, plan: ev.data.plan, caps: ev.data.caps, report: ev.data.report, advice: ev.data.advice });
      else p.reject(new Error(ev.data.error ?? 'calcul impossible'));
    };
  }
  return worker;
}

export function studyAsync(
  kind: StudyRequest['kind'],
  env: Envelope,
  settings: ThermalStudySettings,
  lib: ThermalLibrary,
  opts: { mode?: 'impact' | 'price'; progress?: (f: number) => void; toTarget?: boolean; recipe?: WallRecipe } = {},
): Promise<StudyAnswer> {
  const w = getWorker();
  if (!w) {
    if (kind === 'caps') {
      const a = autoCapsRescue(env, settings, lib, { toTarget: opts.toTarget, cache: inlineCache });
      return Promise.resolve({ result: a.after, caps: a });
    }
    if (kind === 'report') {
      const d = thermalReportData(env, settings, lib, inlineCache);
      return Promise.resolve({ result: d.result, report: d });
    }
    if (kind === 'advice' && opts.recipe) {
      const base = runThermalStudy(env, settings, lib, { cache: inlineCache, fast: true });
      return Promise.resolve({ result: base, advice: adviceFor(base, settings, lib, opts.recipe) });
    }
    const result = runThermalStudy(env, settings, lib, { cache: inlineCache });
    if (kind === 'run' || kind === 'trial') return Promise.resolve({ result });
    if (kind === 'levers') return Promise.resolve({ result, levers: evaluateLevers(env, settings, lib, result, inlineCache) });
    return Promise.resolve({ result, plan: planToTarget(env, settings, lib, opts.mode ?? 'impact', inlineCache) });
  }
  const id = ++seq;
  for (const [k, p] of pending)
    if (p.kind === kind) {
      pending.delete(k);
      p.reject(new Error('remplacé'));
    }
  return new Promise((resolve, reject) => {
    pending.set(id, { kind, resolve, reject, progress: opts.progress });
    w.postMessage({ id, kind, env, settings, lib, mode: opts.mode, toTarget: opts.toTarget, recipe: opts.recipe } satisfies StudyRequest);
  });
}
