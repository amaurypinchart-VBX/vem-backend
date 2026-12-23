// Images 3D des planches : captures enregistrées de la vue 3D + images déjà placées dans le jeu (fonctions pures).
import type { SavedCapture } from '../api/vem';
import type { DrawingSet, Image3dItem, PointMm, RectMm } from './types';

export interface PickableImage {
  url: string;
  name: string;
  width: number;
  height: number;
  createdAt?: string;
  /** image importée (collée, fichier) */
  imported?: boolean;
}

/** Images des planches du jeu qui ne sont pas des captures de la liste (images générées, captures retirées…). */
export function otherImagesOfSet(doc: DrawingSet, captures: SavedCapture[]): PickableImage[] {
  const known = new Set(captures.map((c) => c.url));
  const out = new Map<string, PickableImage>();
  for (const s of doc.sheets)
    for (const it of s.items) {
      if (it.type !== 'image3d' || !it.url || known.has(it.url) || out.has(it.url)) continue;
      const img = it as Image3dItem;
      out.set(img.url, { url: img.url, name: `${s.number || 'Planche'}${img.label ? ` · ${img.label}` : ''}`, width: img.width, height: img.height, ...(img.imported ? { imported: true } : {}) });
    }
  return [...out.values()];
}

/** Cadre d'une image ajoutée : aux proportions de l'image, dans la place par défaut (250 × 180 mm en A1). */
export function insertRect(img: { width: number; height: number }, k = 1, at = { x: 30, y: 60 }): RectMm {
  const ratio = img.width > 0 && img.height > 0 ? img.height / img.width : 0.75;
  let w = 250 * k;
  let h = w * ratio;
  if (h > 180 * k) {
    h = 180 * k;
    w = h / ratio;
  }
  return { x: at.x * k, y: at.y * k, w, h };
}

/** Cadre d'une image importée : même taille par défaut, centré sur `at`, gardé sur la feuille. */
export function importRect(img: { width: number; height: number }, paper: { w: number; h: number }, k: number, at: PointMm): RectMm {
  const { w, h } = insertRect(img, k);
  const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
  return { x: clamp(at.x - w / 2, paper.w - w), y: clamp(at.y - h / 2, paper.h - h), w, h };
}

/** Plus grand cadre aux proportions de l'image dans `r`, même centre (image remplacée par une autre). */
export function containRect(img: { width: number; height: number }, r: RectMm): RectMm {
  if (!(img.width > 0 && img.height > 0)) return r;
  const s = Math.min(r.w / img.width, r.h / img.height);
  const w = img.width * s;
  const h = img.height * s;
  return { x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h };
}

/** Redimensionnement par un coin en gardant les proportions de `start` (le coin opposé ne bouge pas). */
export function keepRatio(r: RectMm, start: RectMm, handle: string): RectMm {
  if (handle.length !== 2) return r;
  const s = Math.max(r.w / start.w, r.h / start.h);
  const w = start.w * s;
  const h = start.h * s;
  return { x: handle.includes('w') ? start.x + start.w - w : start.x, y: handle.includes('n') ? start.y + start.h - h : start.y, w, h };
}

/** Définition de l'image imprimée à la taille de son cadre (points par pouce). */
export function imageDpi(it: { width: number; height: number; rect: RectMm }): number {
  const mm = Math.min(it.rect.w, (it.rect.h * it.width) / (it.height || 1));
  return mm > 0 ? Math.round((it.width / mm) * 25.4) : 0;
}

/**
 * Image Cloudinary à l'écran (téléphone) : version réduite à `px` de large au plus, calculée par Cloudinary — l'image
 * d'origine (jusqu'à 3 000 px) occupe des dizaines de Mo une fois décodée. Autres adresses : inchangées.
 */
export function screenImageUrl(url: string, px: number): string {
  const m = url.match(/^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.*)$/);
  if (!m || /^(?:[a-z]_[^/,]+,?)+\//.test(m[2])) return url;
  return `${m[1]}w_${Math.round(px)},c_limit/${m[2]}`;
}
