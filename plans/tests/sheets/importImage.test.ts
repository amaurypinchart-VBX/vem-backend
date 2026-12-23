// Images importées sur une planche (capture d'écran collée, fichier) : placement, proportions, duplication.
import { describe, expect, it } from 'vitest';
import { containRect, imageDpi, importRect, keepRatio, otherImagesOfSet } from '../../src/sheets/images';
import type { DrawingSet } from '../../src/sheets/types';

const A1 = { w: 841, h: 594 };

describe('images importées', () => {
  it('centrée sur le point visé, aux proportions de l’image, jamais hors de la feuille', () => {
    const img = { width: 1600, height: 800 };
    expect(importRect(img, A1, 1, { x: 400, y: 300 })).toEqual({ x: 275, y: 237.5, w: 250, h: 125 });
    expect(importRect(img, A1, 1, { x: 0, y: 0 })).toMatchObject({ x: 0, y: 0 });
    const r = importRect(img, A1, 1, { x: 841, y: 594 });
    expect([r.x + r.w, r.y + r.h]).toEqual([841, 594]);
  });
  it('un coin garde les proportions et le coin opposé ; un côté reste libre', () => {
    const start = { x: 100, y: 100, w: 200, h: 100 };
    expect(keepRatio({ x: 100, y: 100, w: 300, h: 110 }, start, 'se')).toEqual({ x: 100, y: 100, w: 300, h: 150 });
    expect(keepRatio({ x: 0, y: 90, w: 300, h: 110 }, start, 'nw')).toEqual({ x: 0, y: 50, w: 300, h: 150 });
    const side = { x: 100, y: 100, w: 300, h: 100 };
    expect(keepRatio(side, start, 'e')).toBe(side);
  });
  it('image remplacée : dans l’ancien cadre, même centre', () => {
    expect(containRect({ width: 100, height: 100 }, { x: 10, y: 10, w: 200, h: 100 })).toEqual({ x: 60, y: 10, w: 100, h: 100 });
  });
  it('définition à l’impression', () => {
    expect(imageDpi({ width: 1000, height: 500, rect: { x: 0, y: 0, w: 254, h: 127 } })).toBe(100);
  });
  it('reste « importée » quand elle est reprise depuis la liste des images du jeu', () => {
    const item = { id: 'c1', type: 'image3d', rect: { x: 0, y: 0, w: 1, h: 1 }, url: 'u', width: 1, height: 1, imported: true };
    const doc = { sheets: [{ number: 'A1.1', items: [item] }] } as unknown as DrawingSet;
    expect(otherImagesOfSet(doc, [])[0]).toMatchObject({ url: 'u', imported: true });
  });
});
