// Contrôles des fichiers tiers lus par l'étude thermique (lot 8) : fichier d'étude (.json), plan de fond (PDF / image).
// Un fichier refusé l'est avec une raison claire ; rien n'est lu à moitié. Pur.

/** Taille maximale d'un fichier d'étude thermique (JSON). */
export const STUDY_FILE_MAX_BYTES = 5 * 1024 * 1024;
/** Taille maximale d'un plan de fond lu dans le navigateur. */
export const PLAN_FILE_MAX_BYTES = 30 * 1024 * 1024;
/** Côté maximal d'une image de plan (pixels) : au-delà, le navigateur d'un téléphone peut fermer l'onglet. */
export const PLAN_IMAGE_MAX_PX = 12000;

const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

/**
 * Parcourt un JSON déjà lu : profondeur, nombre d'éléments, clés dangereuses, nombres non finis (« 1e999 » devient
 * Infinity à la lecture). Lève une erreur avec le chemin fautif.
 */
export function scanJson(value: unknown, opts: { maxDepth?: number; maxNodes?: number } = {}): void {
  const maxDepth = opts.maxDepth ?? 64;
  const maxNodes = opts.maxNodes ?? 500000;
  let nodes = 0;
  const walk = (v: unknown, path: string, depth: number): void => {
    if (++nodes > maxNodes) throw new Error(`fichier trop gros (plus de ${maxNodes} éléments)`);
    if (depth > maxDepth) throw new Error(`structure trop profonde à ${path || 'la racine'}`);
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) throw new Error(`nombre non fini à ${path || 'la racine'}`);
      return;
    }
    if (v === null || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      v.forEach((x, i) => walk(x, `${path}[${i}]`, depth + 1));
      return;
    }
    for (const k of Object.keys(v as object)) {
      if (FORBIDDEN_KEYS.has(k)) throw new Error(`clé interdite « ${k} » à ${path || 'la racine'}`);
      walk((v as Record<string, unknown>)[k], path ? `${path}.${k}` : k, depth + 1);
    }
  };
  walk(value, '', 0);
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Lit le texte d'un fichier d'étude : taille, JSON valide, structure saine, forme attendue (format, version, identité,
 * réglages objets). Le contrôle « même affaire / autre affaire » reste celui d'`importStudyFile`.
 */
export function parseStudyFile(text: string, size = text.length): unknown {
  if (size > STUDY_FILE_MAX_BYTES) throw new Error(`fichier de ${(size / 1048576).toFixed(1)} Mo : au-delà de ${STUDY_FILE_MAX_BYTES / 1048576} Mo, ce n’est pas une étude thermique VEM`);
  if (!text.trim()) throw new Error('fichier vide');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error(`JSON illisible (${(e as Error).message})`);
  }
  scanJson(data);
  checkStudyShape(data);
  return data;
}

/** Forme d'un fichier d'étude : sinon une erreur qui dit ce qui manque. */
export function checkStudyShape(data: unknown): void {
  if (!isPlainObject(data)) throw new Error('le fichier ne contient pas un objet');
  if (data.format !== 'vem-etude-thermique') throw new Error('Ce fichier n’est pas une étude thermique VEM (format « vem-etude-thermique » v1).');
  if (data.version !== 1) throw new Error(`version ${String(data.version)} du fichier d’étude non prise en charge (attendu : 1)`);
  if (!isPlainObject(data.identity)) throw new Error('identité de l’étude absente');
  if (data.identity.project !== undefined && !isPlainObject(data.identity.project)) throw new Error('affaire de l’étude illisible');
  if (!isPlainObject(data.settings)) throw new Error('réglages de l’étude absents');
  const s = data.settings;
  for (const k of ['migrations', 'foreign', 'customWalls', 'customConstructions', 'pointElements'] as const) if (s[k] !== undefined && !Array.isArray(s[k])) throw new Error(`réglages : « ${k} » devrait être une liste`);
  for (const k of ['zones', 'climate', 'target', 'requirement', 'project', 'jurisdiction', 'building', 'confirmed'] as const) if (s[k] !== undefined && s[k] !== null && !isPlainObject(s[k])) throw new Error(`réglages : « ${k} » devrait être un objet`);
  if (isPlainObject(s.building)) for (const k of ['levels', 'openings', 'halls', 'columns'] as const) if (s.building[k] !== undefined && !Array.isArray(s.building[k])) throw new Error(`bâtiment : « ${k} » devrait être une liste`);
}

export type PlanFileKind = 'pdf' | 'png' | 'jpeg';

/**
 * Plan de fond : type reconnu par ses premiers octets (pas seulement par l'extension), taille. Renvoie le type ou lève
 * une erreur claire. `head` = au moins les 8 premiers octets du fichier.
 */
export function checkPlanFile(f: { name: string; size: number; head: Uint8Array }): PlanFileKind {
  if (f.size <= 0) throw new Error('fichier vide');
  if (f.size > PLAN_FILE_MAX_BYTES) throw new Error(`plan de ${(f.size / 1048576).toFixed(1)} Mo : au-delà de ${PLAN_FILE_MAX_BYTES / 1048576} Mo (exporter seulement la page utile)`);
  const h = f.head;
  const kind: PlanFileKind | undefined =
    h[0] === 0x25 && h[1] === 0x50 && h[2] === 0x44 && h[3] === 0x46
      ? 'pdf'
      : h[0] === 0x89 && h[1] === 0x50 && h[2] === 0x4e && h[3] === 0x47
        ? 'png'
        : h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff
          ? 'jpeg'
          : undefined;
  if (!kind) throw new Error(`« ${f.name} » n’est ni un PDF, ni une image PNG / JPEG (contenu du fichier)`);
  const ext = /\.([a-z0-9]+)$/i.exec(f.name)?.[1]?.toLowerCase();
  const expected: Record<PlanFileKind, string[]> = { pdf: ['pdf'], png: ['png'], jpeg: ['jpg', 'jpeg'] };
  if (ext && !expected[kind].includes(ext)) throw new Error(`« ${f.name} » : l’extension .${ext} ne correspond pas au contenu (${kind.toUpperCase()})`);
  return kind;
}

/** Page demandée d'un PDF : refusée hors de 1…n (au lieu de prendre une autre page sans le dire). */
export function checkPdfPage(page: number, pages: number): number {
  if (!Number.isInteger(page) || page < 1) throw new Error('numéro de page : entier à partir de 1');
  if (page > pages) throw new Error(`le PDF a ${pages} page${pages > 1 ? 's' : ''} : la page ${page} n’existe pas`);
  return page;
}

/** Dimensions d'une image de plan : refusée si vide ou trop grande pour être affichée sans risque. */
export function checkPlanImage(w: number, h: number): void {
  if (!(w > 0 && h > 0)) throw new Error('image vide ou illisible');
  if (Math.max(w, h) > PLAN_IMAGE_MAX_PX) throw new Error(`image de ${w} × ${h} px : au-delà de ${PLAN_IMAGE_MAX_PX} px de côté (réduire l’image ou n’exporter que la zone utile)`);
}
