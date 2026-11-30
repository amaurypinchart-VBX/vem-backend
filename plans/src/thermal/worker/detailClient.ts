// Calcul d'un détail 2D hors du fil principal : un Worker, une demande à la fois (la nouvelle annule la précédente).
// Sans Worker (tests), le calcul se fait directement.
import type { DetailOptions, DetailResult, DetailSpec, MaterialLookup } from '../core/detail';
import { computeDetail } from '../core/detail';

type LookupRow = ReturnType<MaterialLookup>;
export interface DetailRequest {
  id: number;
  spec: DetailSpec;
  table: Record<string, LookupRow>;
  opts: Omit<DetailOptions, 'constructionU'>;
}
export interface DetailResponse {
  id: number;
  result?: DetailResult;
  error?: string;
}

/** Table des matériaux utilisés par le détail (le Worker ne reçoit pas de fonction). */
export function lookupTable(spec: DetailSpec, lookup: MaterialLookup): Record<string, LookupRow> {
  const t: Record<string, LookupRow> = {};
  for (const r of spec.regions) t[r.material] = lookup(r.material);
  return t;
}

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (r: DetailResult) => void; reject: (e: Error) => void }>();

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!worker) {
    worker = new Worker(new URL('./detail.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<DetailResponse>) => {
      const p = pending.get(ev.data.id);
      if (!p) return;
      pending.delete(ev.data.id);
      if (ev.data.result) p.resolve(ev.data.result);
      else p.reject(new Error(ev.data.error ?? 'calcul impossible'));
    };
  }
  return worker;
}

/** Calcule un détail ; les U des parois de part et d'autre doivent déjà être dans `spec.flanks[].U`. */
export function computeDetailAsync(spec: DetailSpec, lookup: MaterialLookup, opts: DetailRequest['opts'] = {}): Promise<DetailResult> {
  const w = getWorker();
  if (!w) return Promise.resolve(computeDetail(spec, lookup, opts));
  const id = ++seq;
  // une demande plus récente rend les précédentes inutiles
  for (const [k, p] of pending) {
    pending.delete(k);
    p.reject(new Error('remplacé'));
  }
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ id, spec, table: lookupTable(spec, lookup), opts } satisfies DetailRequest);
  });
}
