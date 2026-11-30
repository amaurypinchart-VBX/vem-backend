// Worker du calcul 2D d'un détail (thermal/core/detail.ts) : l'interface reste fluide pendant le calcul.
import type { DetailRequest, DetailResponse } from './detailClient';
import { computeDetail } from '../core/detail';

self.onmessage = (ev: MessageEvent<DetailRequest>) => {
  const { id, spec, table, opts } = ev.data;
  try {
    const result = computeDetail(spec, (k) => table[k], opts);
    const msg: DetailResponse = { id, result };
    (self as unknown as Worker).postMessage(msg, [result.cellMat.buffer, result.temps.buffer]);
  } catch (e) {
    const msg: DetailResponse = { id, error: (e as Error).message };
    (self as unknown as Worker).postMessage(msg);
  }
};
