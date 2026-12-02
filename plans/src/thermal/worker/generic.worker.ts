// Worker de l'étude d'un bâtiment saisi (T15) : le calcul 2D des jonctions reste hors du fil principal ; les détails
// déjà calculés restent en cache d'une demande à l'autre.
import type { GenericRequest, GenericResponse } from './genericClient';
import type { GenericDetailCache } from '../core/genericStudy';
import { genericJunctionDetail, runGenericStudy } from '../core/genericStudy';

const cache: GenericDetailCache = new Map();

self.onmessage = (ev: MessageEvent<GenericRequest>) => {
  const q = ev.data;
  const post = (m: GenericResponse) => (self as unknown as Worker).postMessage(m);
  try {
    if (cache.size > 300) cache.clear();
    const result = runGenericStudy(q.settings, q.lib, { cache });
    const details = q.details ? result.junctions.map((j) => ({ key: j.key, detail: genericJunctionDetail(q.settings, q.lib, result, j.key, cache) })) : undefined;
    post({ id: q.id, result, details });
  } catch (e) {
    post({ id: q.id, error: (e as Error).message });
  }
};
