// Client du Worker de l'étude d'un bâtiment saisi (T15) : la demande la plus récente annule la précédente ; sans
// Worker (tests), calcul direct.
import type { GenericDetailCache, GenericStudyResult, GenericStudySettings } from '../core/genericStudy';
import { genericJunctionDetail, runGenericStudy } from '../core/genericStudy';
import type { ThermalLibrary } from '../library/merge';
import type { DetailResult, DetailSpec } from '../core/detail';

export interface GenericRequest {
  id: number;
  settings: GenericStudySettings;
  lib: ThermalLibrary;
  /** aussi les coupes 2D de chaque jonction (rapport) */
  details?: boolean;
}
export interface GenericDetail {
  key: string;
  detail: { spec: DetailSpec; d: DetailResult } | null;
}
export interface GenericResponse {
  id: number;
  result?: GenericStudyResult;
  details?: GenericDetail[];
  error?: string;
}

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { details: boolean; resolve: (r: { result: GenericStudyResult; details?: GenericDetail[] }) => void; reject: (e: Error) => void }>();
const inline: GenericDetailCache = new Map();

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!worker) {
    worker = new Worker(new URL('./generic.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<GenericResponse>) => {
      const p = pending.get(ev.data.id);
      if (!p) return;
      pending.delete(ev.data.id);
      if (ev.data.result) p.resolve({ result: ev.data.result, details: ev.data.details });
      else p.reject(new Error(ev.data.error ?? 'calcul impossible'));
    };
  }
  return worker;
}

export function genericAsync(settings: GenericStudySettings, lib: ThermalLibrary, opts: { details?: boolean } = {}): Promise<{ result: GenericStudyResult; details?: GenericDetail[] }> {
  const w = getWorker();
  if (!w) {
    const result = runGenericStudy(settings, lib, { cache: inline });
    const details = opts.details ? result.junctions.map((j) => ({ key: j.key, detail: genericJunctionDetail(settings, lib, result, j.key, inline) })) : undefined;
    return Promise.resolve({ result, details });
  }
  const details = !!opts.details;
  const id = ++seq;
  for (const [k, p] of pending)
    if (p.details === details) {
      pending.delete(k);
      p.reject(new Error('remplacé'));
    }
  return new Promise((resolve, reject) => {
    pending.set(id, { details, resolve, reject });
    w.postMessage({ id, settings, lib, details } satisfies GenericRequest);
  });
}
