// Image venue de l'extérieur (capture d'écran collée, fichier choisi ou déposé) → image prête pour une planche :
// toujours PNG ou JPEG (seuls formats lus par l'export PDF), droite (rotation des photos appliquée), ≤ 4 000 px et
// sous la limite d'envoi de 10 Mo.
import { UPLOAD_MAX_BYTES } from '../../viewer/uploadSize';

const MAX_SIDE = 4000;

export interface ReadyImage {
  blob: Blob;
  width: number;
  height: number;
  name: string;
}

/** Images d'un presse-papiers ou d'un glisser-déposer (aucune = tableau vide). */
export function imageFilesOf(dt: DataTransfer | null): File[] {
  return dt ? [...dt.files].filter(isImage) : [];
}

export const isImage = (f: File) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg|heic|heif|avif)$/i.test(f.name);

/** Image du presse-papiers lue sur demande (bouton « Coller » : téléphone, tablette) ; null = pas d'image copiée. */
export async function readClipboardImage(): Promise<File | null> {
  for (const item of await navigator.clipboard.read()) {
    const type = item.types.find((t) => t.startsWith('image/'));
    if (type) return new File([await item.getType(type)], 'image.png', { type });
  }
  return null;
}

function decode(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('format d’image non lisible par ce navigateur (utilise un PNG ou un JPEG)'));
    img.src = url;
  });
}

const encode = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('conversion de l’image impossible'))), type, 0.92));

export async function prepareImage(file: File): Promise<ReadyImage> {
  // une capture d'écran collée s'appelle toujours « image.png » : nom sans intérêt
  const base = file.name.replace(/\.[^.]+$/, '').trim();
  const name = !base || base.toLowerCase() === 'image' ? 'Image collée' : base.slice(0, 80);
  const src = URL.createObjectURL(file);
  try {
    const img = await decode(src);
    // un SVG sans dimensions propres n'a pas de taille en pixels
    const w0 = img.naturalWidth || 1600;
    const h0 = img.naturalHeight || 1200;
    const svg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
    let k = svg ? 2000 / Math.max(w0, h0) : Math.min(1, MAX_SIDE / Math.max(w0, h0));
    if (file.type === 'image/png' && k === 1 && file.size <= UPLOAD_MAX_BYTES) return { blob: file, width: w0, height: h0, name };
    let type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    for (;;) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w0 * k));
      canvas.height = Math.max(1, Math.round(h0 * k));
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      if (type === 'image/jpeg') {
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await encode(canvas, type);
      if (blob.size <= UPLOAD_MAX_BYTES) return { blob, width: canvas.width, height: canvas.height, name };
      // trop lourde : JPEG d'abord (même définition), puis plus petite
      if (type === 'image/png') type = 'image/jpeg';
      else k *= 0.8;
    }
  } finally {
    URL.revokeObjectURL(src);
  }
}
