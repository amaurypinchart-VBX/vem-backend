// Capots de l'étude thermique renvoyés dans SketchUp (T9) : chaque endroit capoté (poteaux de jonction, angles,
// côtés de rive, jonctions de toiture / plancher) devient un ou plusieurs blocs (parallélépipèdes) à la place réelle
// du capot, avec son code C1, C2… du plan des capots. Les formes sont celles des détails 2D (`presets.ts`), posées
// le long de l'endroit dans le repère du modèle. Fichier JSON lu par l'extension SketchUp (« Importer les capots de
// l'étude thermique… », `sketchup/viewbox_prep/thermal_caps.rb`) : coordonnées SketchUp en mm (Z en haut ; VEM est
// Y en haut : point SketchUp = (X, −Z, Y)). Pur.
import type { ModuleTopo, P2, Topology } from '../../loading/topology/types';
import type { Cap, JunctionClass, ViewboxBuild } from './presets';
import { STACK_FILL, floorInsBottom, postCapRects, roofChannelInsBottom, roofInsBottom, roofLevels, stackBandFaces, stackLevels, wallInnerFace } from './presets';
import type { LocationResult } from './study';
import { capCodes, isMembraneCap } from './caps';

type V3 = [number, number, number];

/** Bloc en mm (repère SketchUp) : origine et trois arêtes. */
export interface CapBox {
  origin: V3;
  u: V3;
  v: V3;
  w: V3;
}

export interface CapsFile {
  format: 'vem-capots-thermiques';
  version: 1;
  units: 'mm';
  axes: 'sketchup';
  project?: string;
  model?: string;
  date: string;
  codes: Array<{ code: string; text: string; count: number; length: number; color: string }>;
  caps: Array<{ code: string; location: string; label: string; boxes: CapBox[] }>;
  /** endroits capotés qu'on n'a pas su placer (pas de géométrie dans la topologie) */
  skipped: Array<{ location: string; label: string; reason: string }>;
}

/** Couleurs des codes (une par code, dans l'ordre). */
export const CODE_COLORS = ['#16a34a', '#2563eb', '#d97706', '#9333ea', '#0891b2', '#dc2626', '#65a30d', '#db2777', '#4f46e5', '#ca8a04'];

const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]];
const add = (a: P2, b: P2): P2 => [a[0] + b[0], a[1] + b[1]];
const mul = (a: P2, k: number): P2 => [a[0] * k, a[1] * k];
const unit = (a: P2): P2 => {
  const l = Math.hypot(a[0], a[1]) || 1;
  return [a[0] / l, a[1] / l];
};
const r1 = (v: number) => Math.round(v * 10) / 10;

/** VEM (plan x, hauteur y, plan z) → SketchUp (x, y, z) en mm. */
const skp = (x: number, y: number, z: number): V3 => [r1(x), r1(-z), r1(y)];

/**
 * Bloc d'une forme de détail : rectangle (a0, b0) – (a1, b1) dans le repère local du détail, étendu le long de
 * l'endroit sur `along` mm. `pos(a, b)` = point en plan + hauteur, `ea` / `eb` = vecteurs (plan + hauteur) des axes a / b.
 */
type Frame = { pos: (a: number, b: number) => [P2, number]; ea: [P2, number]; eb: [P2, number]; along: [P2, number] };
function block(f: Frame, r: [number, number, number, number]): CapBox | null {
  const [a0, b0, a1, b1] = [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
  if (a1 - a0 < 0.5 || b1 - b0 < 0.5) return null;
  const [p, y] = f.pos(a0, b0);
  const vec = (e: [P2, number], k: number): V3 => skp(e[0][0] * k, e[1] * k, e[0][1] * k);
  return { origin: skp(p[0], y, p[1]), u: vec(f.ea, a1 - a0), v: vec(f.eb, b1 - b0), w: vec(f.along, 1) };
}

function inConvex(p: P2, poly: P2[]): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const c = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    if (Math.abs(c) < 1e-9) continue;
    const s = Math.sign(c);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

/** Rectangles des capots dans le repère des détails 2D (mêmes formules que presets.ts). */
function capRects(cls: JunctionClass, cap: Cap, b: ViewboxBuild): Array<[number, number, number, number]> {
  const t = cap.t;
  const ov = cap.overlap;
  const P = b.post.b;
  const g = b.postJoint.t / 2;
  const { h, b: w, tw, tf } = b.rim;
  const inner = wallInnerFace(b);
  const isOut = cap.side === 'outside' || cap.side === 'both';
  const out: Array<[number, number, number, number]> = [];
  // capot intérieur d'un poteau posé derrière le parement d'une paroi dessinée (logement + surépaisseur) : les formes
  // du détail 2D ; l'extérieur (capot des deux côtés) est ajouté par les cas ci-dessous
  const behind = postCapRects(cls, b, cap);
  if (behind) out.push(...behind);
  const isIn = (cap.side === 'inside' || cap.side === 'both') && !behind;
  if (cls === 'box-junction') {
    // plan : x le long de la façade (centré sur le joint), y vers l'extérieur (0 = face extérieure des poteaux)
    const xL = -(g + P);
    if (isOut) out.push([xL - ov, 0, -xL + ov, t]);
    if (isIn) out.push([xL - ov, -inner - t, -xL + ov, -inner], ...(inner > P ? ([[xL, -inner, -xL, -P]] as Array<[number, number, number, number]>) : []));
  } else if (cls === 'corner-out') {
    // plan : poteau [0, P] × [−P, 0], façade A le long de +x (dehors y > 0), façade B le long de −y (dehors x < 0)
    if (isOut) out.push([-t, 0, P + ov, t], [-t, -P - ov, 0, 0]);
    if (isIn && t > 0) out.push([P, -inner - t, P + ov, -inner], [inner, -P - ov, inner + t, -P], [P, -P - t, inner + t, -P]);
  } else if (cls === 'corner-in') {
    // plan : dehors dans le quart x > 0, y > 0 ; poteau [−P, 0] × [−P, 0]
    if (isIn) out.push([-P - t, -inner - t, ov, -P], [-inner - t, -P - t, -P, ov]);
    if (isOut) out.push([0, 0, ov, t], [0, 0, t, ov]);
  } else if (cls === 'roof-edge') {
    // coupe : x vers l'intérieur depuis la face extérieure de la rive, y vers le haut depuis le bas de la rive
    const insBottom = roofInsBottom(b, h);
    const roofTop = roofLevels(b, h).roofTop;
    if (isIn) {
      out.push([tw, tf, w, roofChannelInsBottom(b, h)]);
      if (t > 0) out.push([w, 0, inner + t, insBottom], [inner, -ov, inner + t, 0]);
    }
    if (isOut) out.push([-t, -ov, 0, roofTop]);
  } else if (cls === 'floor-edge') {
    if (isIn) out.push([tw, tf, w, h - tf]);
    if (isOut) out.push([-t, -ov, 0, h + ov]);
  } else if (cls === 'roof-junction') {
    // coupe : x en travers de la jonction (0 = joint entre les deux rives), y vers le haut depuis le bas des rives
    const insBot = roofChannelInsBottom(b, h);
    if (isIn) out.push([-g - w, tf, -g - tw, insBot], [g + tw, tf, g + w, insBot]);
  } else if (cls === 'stack-edge') {
    // coupe : x vers l'intérieur depuis la façade, y vers le haut depuis le bas de la rive de toiture de la box du bas
    const L = stackLevels(b);
    if (isIn) {
      out.push([tw, tf, w, roofChannelInsBottom(b, h)], [tw, L.yU + tf, w, L.topU - tf]);
      if (L.gap > 0) out.push([0, L.roofTop, STACK_FILL, L.yU], [w, L.yU, STACK_FILL, floorInsBottom(b, L.topU)]);
      if (t > 0) out.push([w, 0, inner + t, L.insBottom], [inner, -ov, inner + t, 0]);
    }
    // devant l'isolant extérieur de la jonction quand le vide est réisolé par l'extérieur
    const { xo } = stackBandFaces(b);
    if (isOut) out.push([xo - t, -ov, xo, L.topU + ov]);
  } else if (cls === 'floor-junction') {
    const ut = b.floor.under?.t ?? 0;
    if (isIn) out.push([-g - w, tf, -g - tw, h - tf], [g + tw, tf, g + w, h - tf]);
    if (isOut) out.push([-g - w - ov, -ut - t, g + w + ov, -ut]);
  }
  return out;
}

/**
 * Fichier des capots pour SketchUp : un bloc par rectangle de capot, posé le long de l'endroit (hauteur de la box pour
 * les poteaux et les angles, longueur du côté pour les rives, longueur de contact pour les jonctions).
 */
export function capsForSketchup(topo: Topology, locations: LocationResult[], build: ViewboxBuild, meta: { project?: string; model?: string; date: string }): CapsFile {
  const codes = capCodes(locations);
  const codeOf = new Map<string, string>();
  codes.forEach((c) => c.ids.forEach((id) => codeOf.set(id, c.code)));
  const mods = new Map(topo.modules.map((m) => [m.id, m]));
  const sides = new Map(topo.sides.map((s) => [s.id, s]));
  const junctions = new Map(topo.junctions.map((j) => [j.id, j]));
  const caps: CapsFile['caps'] = [];
  const skipped: CapsFile['skipped'] = [];
  const up: [P2, number] = [[0, 0], 1];
  const rimTopOf = (m: ModuleTopo) => m.y[1] - (roofLevels(build, 0).roofTop);

  for (const l of locations) {
    if (!l.cap) continue;
    const code = codeOf.get(l.id);
    if (!code) {
      // lot 7 : longueur nulle ou membrane — rien à fabriquer, rien à dessiner dans SketchUp
      skipped.push({ location: l.id, label: l.label, reason: isMembraneCap(l.cap) ? 'membrane : pas un capot à fabriquer' : 'longueur nulle : rien à fabriquer' });
      continue;
    }
    const rects = capRects(l.cls, l.cap, build);
    let frame: Frame | null = null;
    let why = '';
    if (l.cls === 'box-junction') {
      const [jid, end] = l.id.split(':');
      const j = junctions.get(jid);
      const ma = j && mods.get(j.modules[0]);
      const mb = j && mods.get(j.modules[1]);
      if (!j || !ma || !mb) why = 'jonction introuvable';
      else {
        const [a, b] = j.segment;
        const e = end === 'a' ? a : b;
        const n = unit(end === 'a' ? sub(a, b) : sub(b, a));
        const t: P2 = [-n[1], n[0]];
        const y0 = Math.max(ma.y[0], mb.y[0]);
        const y1 = Math.min(ma.y[1], mb.y[1]);
        frame = { pos: (x, y) => [add(add(e, mul(t, x)), mul(n, y)), y0], ea: [t, 0], eb: [n, 0], along: [[0, 0], y1 - y0] };
      }
    } else if (l.cls === 'corner-out' || l.cls === 'corner-in') {
      const level = Number(l.id.match(/^L(-?\d+):/)?.[1] ?? NaN);
      const atLevel = topo.modules.filter((m) => m.level === level);
      const near = l.modules.map((id) => mods.get(id)).filter((m): m is ModuleTopo => !!m);
      const ref = near[0] ?? atLevel[0];
      if (!ref) why = 'box de l’angle introuvables';
      else {
        const e1 = unit(sub(ref.outline[1], ref.outline[0]));
        const e2: P2 = [-e1[1], e1[0]];
        const inside = (s1: number, s2: number) => atLevel.some((m) => inConvex(add(l.at, add(mul(e1, 150 * s1), mul(e2, 150 * s2))), m.outline));
        const quads = [
          [1, 1],
          [1, -1],
          [-1, 1],
          [-1, -1],
        ].map(([s1, s2]) => ({ s1, s2, in: inside(s1, s2) }));
        const y0 = Math.min(...(near.length ? near : atLevel).map((m) => m.y[0]));
        const y1 = Math.max(...(near.length ? near : atLevel).map((m) => m.y[1]));
        const along: [P2, number] = [[0, 0], y1 - y0];
        if (l.cls === 'corner-out') {
          const q = quads.filter((x) => x.in);
          if (q.length !== 1) why = 'angle sortant non reconnu dans le plan';
          else {
            // x du détail le long de +s1·e1 (façade A), y du détail = −(s2·e2) (l'intérieur de la box est en y < 0)
            const ex = mul(e1, q[0].s1);
            const ey = mul(e2, -q[0].s2);
            frame = { pos: (x, y) => [add(add(l.at, mul(ex, x)), mul(ey, y)), y0], ea: [ex, 0], eb: [ey, 0], along };
          }
        } else {
          const q = quads.filter((x) => !x.in);
          if (q.length !== 1) why = 'angle rentrant non reconnu dans le plan';
          else {
            // le quart extérieur est x > 0, y > 0 dans le détail
            const ex = mul(e1, q[0].s1);
            const ey = mul(e2, q[0].s2);
            frame = { pos: (x, y) => [add(add(l.at, mul(ex, x)), mul(ey, y)), y0], ea: [ex, 0], eb: [ey, 0], along };
          }
        }
      }
    } else if (l.cls === 'roof-edge' || l.cls === 'floor-edge') {
      const side = sides.get(l.id.slice(l.id.indexOf(':') + 1));
      const m = side && mods.get(side.moduleId);
      if (!side || !m) why = 'côté introuvable';
      else {
        const t = unit(sub(side.b, side.a));
        const n = unit(side.normal);
        const L = Math.hypot(side.b[0] - side.a[0], side.b[1] - side.a[1]);
        const base = l.cls === 'roof-edge' ? rimTopOf(m) - build.rim.h : m.y[0];
        // x vers l'intérieur (−n), y vers le haut
        frame = { pos: (x, y) => [add(side.a, mul(n, -x)), base + y], ea: [mul(n, -1), 0], eb: up, along: [mul(t, L), 0] };
      }
    } else if (l.cls === 'stack-edge') {
      // côté de la box du haut ; y = 0 au bas de la rive de toiture de la box du bas
      const side = sides.get(l.id.slice(l.id.indexOf(':') + 1));
      const m = side && mods.get(side.moduleId);
      if (!side || !m) why = 'côté introuvable';
      else {
        const t = unit(sub(side.b, side.a));
        const n = unit(side.normal);
        const L = Math.hypot(side.b[0] - side.a[0], side.b[1] - side.a[1]);
        const base = m.y[0] - stackLevels(build).yU;
        frame = { pos: (x, y) => [add(side.a, mul(n, -x)), base + y], ea: [mul(n, -1), 0], eb: up, along: [mul(t, L), 0] };
      }
    } else if (l.cls === 'roof-junction' || l.cls === 'floor-junction') {
      const j = junctions.get(l.id.split(':')[0]);
      const ma = j && mods.get(j.modules[0]);
      const mb = j && mods.get(j.modules[1]);
      if (!j || !ma || !mb) why = 'jonction introuvable';
      else {
        const [a, b] = j.segment;
        const t = unit(sub(b, a));
        const n: P2 = [-t[1], t[0]];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const base = l.cls === 'roof-junction' ? Math.min(rimTopOf(ma), rimTopOf(mb)) - build.rim.h : Math.max(ma.y[0], mb.y[0]);
        frame = { pos: (x, y) => [add(a, mul(n, x)), base + y], ea: [n, 0], eb: up, along: [mul(t, L), 0] };
      }
    }
    if (!frame) {
      skipped.push({ location: l.id, label: l.label, reason: why || 'type d’endroit non pris en charge' });
      continue;
    }
    const f = frame;
    const boxes = rects.map((r) => block(f, r)).filter((x): x is CapBox => !!x);
    if (!boxes.length) skipped.push({ location: l.id, label: l.label, reason: 'capot sans volume' });
    else caps.push({ code, location: l.id, label: l.label, boxes });
  }
  return {
    format: 'vem-capots-thermiques',
    version: 1,
    units: 'mm',
    axes: 'sketchup',
    ...(meta.project ? { project: meta.project } : {}),
    ...(meta.model ? { model: meta.model } : {}),
    date: meta.date,
    codes: codes.map((c, i) => ({ code: c.code, text: c.text, count: c.count, length: Math.round(c.length * 100) / 100, color: CODE_COLORS[i % CODE_COLORS.length] })),
    caps,
    skipped,
  };
}
