// Dalle, plancher ou toiture donnés en « charge répartie admissible » (kg/m²) — A. Pinchart 04.11.2026 : « la place
// accepte un poids de 450 kg au m², pas une pression ; ne mets pas la pression au sol mais le poids qu'il y aura sur
// le sol au m² à cet endroit ». Une telle valeur est la charge moyenne que l'ouvrage porte partout à la fois : le
// critère n'est pas la pression juste sous une plaque mais le poids rapporté à la surface de dalle chargée.
//
// Contrôle par Viewbox (05–06.11.2026 : « j'ajoute 4 supports au centre, ça devrait alléger les angles ») : la dalle
// est découpée par Viewbox posée au sol (son emprise, + ce qui dépasse autour d'elle : plaques de roulage, plaques
// centrées, rattaché à la Viewbox la plus proche) ; poids de la zone = somme, combinaison par combinaison, des
// réactions des pieds de cette Viewbox (un pied commun à plusieurs Viewbox est partagé à parts égales) + calage, la
// combinaison la plus lourde ; charge = poids / surface ≤ charge admissible. Ajouter des appuis sous une Viewbox ne
// change pas le poids qu'elle met sur la dalle : il ne la pénalise jamais (un découpage pied par pied, à mi-chemin des
// pieds voisins, faisait prendre à un bloc central peu chargé la dalle des angles). La charge sous un seul pied
// reste affichée (charge ponctuelle admissible de l'exploitant). L'ensemble = charge verticale totale (combinaison la
// plus lourde) + calage, sur toute l'emprise ; un plateau de madriers retenu = une seule zone.
// Fonctions pures ; N, mm, N/mm².
import '../../core/clipperFix';
import { Clipper, FillRule, Paths64 } from 'clipper2-js';
import type { CalageResult, SupportCheck } from './calage';
import type { BudgetLine } from './calageStack';
import type { ComboReaction, P2 } from './estimate';
import type { CalcRecord } from './records';
import { fmtNumber } from './units';

const G = 9.81;

export interface SlabZone {
  /** Viewbox (« VBX-01 »), plateau « PL », ou appui hors des Viewbox (pied d'escalier, de terrasse : « E2 ») */
  id: string;
  /** appuis de calage dont les pieds chargent cette zone */
  supports: string[];
  /** combinaison retenue (la plus lourde) */
  combo?: string;
  /** surface de dalle de la zone (mm²) et poids qui la charge (N, caractéristique) */
  area: number;
  load: number;
  /** charge de la zone (N/mm²) et taux = charge / charge admissible */
  q: number;
  eta: number;
  /** morceaux convexes de la zone en plan (monde x, z, mm) */
  pieces: P2[][];
  /** détail du poids : pied, bloc, plaques, plaques de roulage / madriers (N) */
  parts: { feet: number; block: number; plates: number; spread: number };
  /** public compris dans le poids des pieds de la combinaison retenue (N, public limité appliqué) */
  publicN: number;
  /** blocs dessinés sous aucun appui posés dans la zone (comptés dans `parts.block`) */
  loose?: string[];
  /** bilan du poids poste par poste (Viewbox, objets portés, public, report de charge, calage) — `calageStack.ts` */
  budget?: BudgetLine[];
}

/**
 * Descente de charges par appui (comme une note de bureau d'études, 99Vectors 19.11.2026) : charge de chaque appui
 * de calage (la plus forte de ses combinaisons) + son calage (bloc, plaques sous lui), rapportée à la surface de la
 * plaque qui le pose sur la dalle (bloc / cale / plaque du dessous, élargie à 45° dans l'épaisseur des plaques de
 * roulage) + le poids réparti des plaques de roulage / madriers. Ce n'est pas le critère d'une charge répartie (la
 * dalle sous chaque Viewbox) : c'est la charge locale sous chaque plaque, à faire accepter par l'exploitant, ou le
 * critère retenu quand l'exploitant l'exige (`CalageInput.slabLocal`).
 */
export interface SupportLoad {
  id: string;
  /** points d'appui du plan posés sur cet appui (P1, M2, tronçons…) */
  members: string[];
  /** charge de l'appui (N, caractéristique, la plus forte de ses combinaisons) et poids de son calage (N) */
  reaction: number;
  calage: number;
  /** plaque qui pose l'appui sur la dalle : côtés (mm) et surface (mm²) */
  plate: { dims: [number, number]; area: number; label: string };
  /** charge locale sous la plaque (N/mm², plaques de roulage comprises) et taux = q / charge admissible */
  q: number;
  eta: number;
  /** surface de plaque qu'il faudrait pour rester sous la charge admissible (mm²) */
  areaNeeded: number;
  /**
   * appui posé sur un plateau / des madriers continus : sa zone d'influence (mi-distances avec les appuis voisins posés
   * sur le même bois, limitée au bois — méthode des bureaux d'études), le poids du bois réparti (N/mm²) et la pointe
   * sous le bois du calcul sur sol élastique (N/mm², information)
   */
  zone?: { timber: number; peak: number };
}

export interface SlabResult {
  bearing: number;
  /** ensemble : surface couverte, poids total simultané (combinaison la plus lourde + calage), charge moyenne, taux */
  global: { area: number; load: number; q: number; eta: number };
  zones: SlabZone[];
  worst: SlabZone | null;
  /** descente de charges par appui (charge locale sous chaque plaque) */
  supports?: SupportLoad[];
  /** la charge locale sous chaque plaque est aussi un critère (exigé par l'exploitant / un bureau d'études) */
  local?: boolean;
  /**
   * contrôle sous chaque plaque décoché : appuis dont la charge locale dépasse l'admissible — le calage n'est pas « OK »
   * mais « à faire accepter » par l'exploitant (relecture d'un ingénieur du 10.12.2026)
   */
  toAccept?: string[];
}

const kgm2 = (q: number) => (q * 1e6) / G;
const f = (v: number, d = 1) => fmtNumber(v, d);
/** « 458 kg/m² (4,5 kN/m²) » : charge au m², en poids d'abord */
export const loadPerM2Text = (q: number) => `${f(kgm2(q), 0)} kg/m² (${f(q * 1e3, q * 1e3 < 10 ? 1 : 0)} kN/m²)`;
const kN = (n: number) => `${f(n / 1e3, 1)} kN`;
const m2 = (a: number) => `${f(a / 1e6, 2)} m²`;

const areaOf = (p: P2[]) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

/** Polygone convexe coupé par le demi-plan (p − m) · n ≤ 0 (Sutherland–Hodgman). */
function clipHalf(poly: P2[], m: P2, n: P2): P2[] {
  const out: P2[] = [];
  const s = (p: P2) => (p[0] - m[0]) * n[0] + (p[1] - m[1]) * n[1];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const sa = s(a);
    const sb = s(b);
    if (sa <= 0) out.push(a);
    if ((sa < 0 && sb > 0) || (sa > 0 && sb < 0)) {
      const t = sa / (sa - sb);
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  return out;
}

/** Polygones → chemins Clipper en mm entiers (sens trigonométrique). */
function toPaths(polys: P2[][]): Paths64 {
  const out = new Paths64();
  for (const p of polys) {
    const q = ccw(p);
    if (q.length >= 3 && areaOf(q) > 1) out.push(Clipper.makePath(q.flatMap((a) => [Math.round(a[0]), Math.round(a[1])])));
  }
  return out;
}
/** Résultat Clipper copié (ses points sont partagés avec son état interne) : boucles en mm, aire signée. */
function fromPaths(ps: Paths64): Array<{ loop: P2[]; area: number }> {
  const out: Array<{ loop: P2[]; area: number }> = [];
  for (const path of ps) {
    const loop: P2[] = path.map((pt) => [Number(pt.x), Number(pt.y)] as P2);
    if (loop.length >= 3) out.push({ loop, area: Clipper.area(path) });
  }
  return out;
}

/** Rectangle (4 angles) agrandi de `d` mm de chaque côté. */
export function grownRect(c: P2[], d: number): P2[] {
  if (!(d > 0) || c.length !== 4) return c;
  const unit = (a: P2, b: P2): P2 => {
    const l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
    return [(a[0] - b[0]) / l, (a[1] - b[1]) / l];
  };
  return c.map((a, k) => {
    const prev = c[(k + 3) % 4];
    const next = c[(k + 1) % 4];
    const u1 = unit(a, next);
    const u2 = unit(a, prev);
    return [a[0] + d * (u1[0] + u2[0]), a[1] + d * (u1[1] + u2[1])] as P2;
  });
}

/** Surface couverte (union des polygones) et son aire (mm²). */
export function coveredArea(polys: P2[][]): number {
  const u = Clipper.Union(toPaths(polys), undefined, FillRule.NonZero);
  return fromPaths(u).reduce((s, x) => s + x.area, 0);
}

/** Contours extérieurs de l'union de polygones (plaques de roulage jointives sur toute la surface). */
export function unionLoops(polys: P2[][]): P2[][] {
  const u = Clipper.Union(toPaths(polys), undefined, FillRule.NonZero);
  return fromPaths(u).filter((x) => x.area > 0).map((x) => x.loop);
}

/** Contour d'un rectangle (4 angles) remis dans le sens trigonométrique. */
function ccw(p: P2[]): P2[] {
  const s = p.reduce((acc, a, i) => { const b = p[(i + 1) % p.length]; return acc + a[0] * b[1] - b[0] * a[1]; }, 0);
  return s < 0 ? [...p].reverse() : p;
}

/** Poids des plaques posées sous un appui (N). */
const platesWeight = (c: SupportCheck) => c.layerList.reduce((s, l) => s + l.n * l.massKg * G, 0);

/** Options du contrôle par Viewbox. */
export interface SlabOptions {
  /** Viewbox posées au sol (zones) ; absent / vide = une seule zone pour toute la surface */
  modules?: Array<{ id: string; level: number; corners: P2[] }>;
  /** Rz,k = Rz,Ed / 1,35 (méthode statico) */
  statico?: boolean;
  /** toute la surface est une seule zone (plateau de madriers retenu) */
  single?: string;
  /** poids posés sur la dalle sans porter d'appui (blocs dessinés sous aucun pied) : comptés dans la zone où ils sont */
  loose?: Array<{ id: string; at: P2; N: number }>;
}

const dist2Rect = (p: P2, c: P2[]) => {
  // distance d'un point à un polygone convexe (0 dedans)
  let inside = true;
  let best = Infinity;
  for (let i = 0; i < c.length; i++) {
    const a = c[i];
    const b = c[(i + 1) % c.length];
    const cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    if (cross < 0) inside = false;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]));
  }
  return inside ? 0 : best;
};
const centroid = (p: P2[]): P2 => [p.reduce((s, a) => s + a[0], 0) / p.length, p.reduce((s, a) => s + a[1], 0) / p.length];

/**
 * Zones de dalle (une par Viewbox posée au sol) et charge au m². `surface` = polygones couverts (emprise des Viewbox
 * au sol, ce qui dépasse, ou le plateau de madriers retenu) ; `spread` = poids réparti sur toute la surface (plaques de
 * roulage, madriers), N/mm². Les pieds d'escalier et de terrasse, hors de l'emprise, gardent la surface de leur plaque.
 */
export function slabZones(res: CalageResult, bearing: number, surface: P2[][], spread: number, opts: SlabOptions = {}): SlabResult {
  const covered = Clipper.Union(toPaths(surface), undefined, FillRule.NonZero);
  const coveredLoops = fromPaths(covered);
  const total = coveredLoops.reduce((s, x) => s + x.area, 0);
  const sites = res.checks.filter((c) => !c.reaction.group.stair && !c.reaction.group.terrace);
  const boxes = opts.single ? [] : (opts.modules ?? []).filter((m) => m.level === 0).map((m) => ({ id: m.id, poly: ccw(m.corners) }));
  // surface couverte découpée par Viewbox : entre deux Viewbox voisines, frontière au milieu de l'espace qui les
  // sépare (perpendiculaire à la ligne de leurs centres) — ce qui dépasse autour d'une Viewbox lui revient
  const pts = coveredLoops.flatMap((x) => x.loop);
  const bb: P2[] = pts.length
    ? [
        [Math.min(...pts.map((p) => p[0])) - 10, Math.min(...pts.map((p) => p[1])) - 10],
        [Math.max(...pts.map((p) => p[0])) + 10, Math.min(...pts.map((p) => p[1])) - 10],
        [Math.max(...pts.map((p) => p[0])) + 10, Math.max(...pts.map((p) => p[1])) + 10],
        [Math.min(...pts.map((p) => p[0])) - 10, Math.max(...pts.map((p) => p[1])) + 10],
      ]
    : [];
  const regions: Array<{ id: string; pieces: Array<{ loop: P2[]; area: number }> }> = boxes.length
    ? boxes.map((b, i) => {
        let cell: P2[] = bb;
        const ci = centroid(b.poly);
        boxes.forEach((o, j) => {
          if (j === i || cell.length < 3) return;
          const cj = centroid(o.poly);
          const len = Math.hypot(cj[0] - ci[0], cj[1] - ci[1]);
          if (len < 1) return;
          const d: P2 = [(cj[0] - ci[0]) / len, (cj[1] - ci[1]) / len];
          const pr = (p: P2) => p[0] * d[0] + p[1] * d[1];
          const hi = Math.max(...b.poly.map(pr));
          const lo = Math.min(...o.poly.map(pr));
          // espace entre les deux Viewbox le long de leurs centres ; si elles se chevauchent dans ce sens : milieu des centres
          const m = lo >= hi - 1 ? (hi + lo) / 2 : (pr(ci) + pr(cj)) / 2;
          cell = clipHalf(cell, [d[0] * m, d[1] * m], d);
        });
        return { id: b.id, pieces: cell.length >= 3 ? fromPaths(Clipper.Intersect(covered, toPaths([cell]), FillRule.NonZero)) : [] };
      })
    : [{ id: opts.single ?? 'dalle', pieces: coveredLoops }];
  // pieds → zones : les Viewbox de l'appui (posées au sol), sinon celle sous le pied, sinon la plus proche
  const shareOf = (c: SupportCheck): Array<{ k: number; w: number }> => {
    if (!boxes.length) return [{ k: 0, w: 1 }];
    const own = c.reaction.group.moduleIds.map((id) => boxes.findIndex((b) => b.id === id)).filter((k) => k >= 0);
    if (own.length) return [...new Set(own)].map((k) => ({ k, w: 1 / new Set(own).size }));
    let k = 0;
    boxes.forEach((b, i) => {
      if (dist2Rect(c.at, b.poly) < dist2Rect(c.at, boxes[k].poly)) k = i;
    });
    return [{ k, w: 1 }];
  };
  const shares = sites.map(shareOf);
  // appui commun à plusieurs Viewbox (bloc sous les pieds de deux Viewbox) : chaque point d'appui posé dessus va à
  // sa propre Viewbox (ses combinaisons), au lieu d'une part égale de l'appui commun
  const boxIndex = (id: string) => boxes.findIndex((b) => b.id === id);
  const memberShares = (p: NonNullable<SupportCheck['parts']>[number]): Array<{ k: number; w: number }> => {
    const ks = [...new Set(p.moduleIds.map(boxIndex).filter((k) => k >= 0))];
    return ks.map((k) => ({ k, w: 1 / ks.length }));
  };
  const split = sites.map((c) => (boxes.length && c.parts?.length && c.parts.every((p) => memberShares(p).length) ? c.parts : null));
  // charge des pieds de chaque zone combinaison par combinaison (public limité : au plus le public limité dans la zone)
  const est = res.estimate;
  const cap = est.publicLimit !== undefined ? est.publicLimit * (est.publicCap ?? 1) : Infinity;
  const allCombos = sites.every((c) => c.reaction.combos?.length);
  const useSls = !opts.statico && sites.some((c) => c.reaction.combos?.some((x) => x.cls === 'SLS'));
  // réactions (combinaisons ou Rz,k) qui chargent la zone k : appuis d'une seule Viewbox entiers, appuis communs
  // découpés par point d'appui
  const sourcesOf = (k: number): Array<{ w: number; Rk: number; combos?: ComboReaction[] }> =>
    sites.flatMap((c, i) => {
      const parts = split[i];
      if (parts) return parts.map((p) => ({ w: memberShares(p).find((x) => x.k === k)?.w ?? 0, Rk: p.Rk, ...(p.combos ? { combos: p.combos } : {}) })).filter((x) => x.w > 0);
      const w = shares[i].find((x) => x.k === k)?.w ?? 0;
      return w > 0 ? [{ w, Rk: c.Rzk, ...(c.reaction.combos ? { combos: c.reaction.combos } : {}) }] : [];
    });
  const feetOf = (k: number): { N: number; combo?: string; Q: number } => {
    const mine = sourcesOf(k);
    if (!mine.length) return { N: 0, Q: 0 };
    if (!allCombos || !mine.every((x) => x.combos?.length)) return { N: mine.reduce((a, x) => a + x.w * x.Rk, 0), Q: 0 };
    const by = new Map<string, { R: number; Q: number; gQ: number; name: string }>();
    for (const { combos, w } of mine)
      for (const x of combos!) {
        if (useSls ? x.cls !== 'SLS' : x.cls !== 'ULS') continue;
        const key = `${x.cls}|${x.combo}`;
        const acc = by.get(key) ?? { R: 0, Q: 0, gQ: x.gQ, name: x.combo };
        acc.R += w * x.R;
        acc.Q += w * x.Q;
        by.set(key, acc);
      }
    let best = { N: 0, combo: undefined as string | undefined, Q: 0 };
    for (const v of by.values()) {
      const R = (v.R - v.gQ * Math.max(0, v.Q - cap)) / (useSls ? 1 : 1.35);
      if (R > best.N) best = { N: R, combo: v.name, Q: (v.gQ * Math.min(v.Q, cap)) / (useSls ? 1 : 1.35) };
    }
    return best;
  };
  // poids posés sans porter d'appui (blocs sous aucun pied) : dans la zone qui les contient, sinon la plus proche
  const looseOf = new Map<number, Array<{ id: string; N: number }>>();
  for (const l of opts.loose ?? []) {
    let k = 0;
    boxes.forEach((b, i) => {
      if (dist2Rect(l.at, b.poly) < dist2Rect(l.at, boxes[k].poly)) k = i;
    });
    if (!looseOf.has(k)) looseOf.set(k, []);
    looseOf.get(k)!.push({ id: l.id, N: l.N });
  }
  const zones: SlabZone[] = regions.map((r, k) => {
    const area = r.pieces.reduce((s, x) => s + x.area, 0);
    // appuis qui chargent la zone ; poids d'un bloc / de plaques communs à plusieurs Viewbox : parts égales (à cheval)
    const mine = sites.map((c, i) => ({ c, w: shares[i].find((x) => x.k === k)?.w ?? 0 })).filter((x) => x.w > 0);
    const f = feetOf(k);
    const loose = looseOf.get(k) ?? [];
    const parts = {
      feet: f.N,
      block: mine.reduce((s, x) => s + x.w * (x.c.block ? x.c.block.massKg * G : 0), 0) + loose.reduce((s, l) => s + l.N, 0),
      plates: mine.reduce((s, x) => s + x.w * platesWeight(x.c), 0),
      spread: spread * area,
    };
    const load = parts.feet + parts.block + parts.plates + parts.spread;
    const q = area > 0 ? load / area : Infinity;
    return {
      id: r.id,
      supports: mine.map((x) => x.c.id),
      ...(f.combo ? { combo: f.combo } : {}),
      area,
      load,
      q,
      eta: q / bearing,
      pieces: r.pieces.filter((x) => x.area > 0).map((x) => x.loop),
      parts,
      publicN: f.Q,
      ...(loose.length ? { loose: loose.map((l) => l.id) } : {}),
    };
  });
  // escaliers, terrasses : la surface de leur plaque du dessous (ou du contact)
  for (const c of res.checks.filter((x) => !sites.includes(x))) {
    const poly = c.plan?.corners ?? null;
    const area = poly ? areaOf(poly) : c.geometry.contact[0] * c.geometry.contact[1];
    const parts = { feet: c.Rzk, block: 0, plates: platesWeight(c), spread: 0 };
    const load = parts.feet + parts.plates;
    const q = load / area;
    zones.push({ id: c.id, supports: [c.id], area, load, q, eta: q / bearing, pieces: poly ? [poly] : [], parts, publicN: 0 });
  }
  // ensemble : charge verticale de la combinaison la plus lourde (pas la somme des maxima de chaque pied) + calage
  const calageN = sites.reduce((s, c) => s + (c.block ? c.block.massKg * G : 0) + platesWeight(c), 0) + spread * total + (opts.loose ?? []).reduce((s, l) => s + l.N, 0);
  const gLoad = (est.verticalK ?? est.totalG + est.totalQ) + calageN;
  const gq = total > 0 ? gLoad / total : Infinity;
  const worst = zones.reduce<SlabZone | null>((a, z) => (!a || z.eta > a.eta ? z : a), null);
  return { bearing, global: { area: total, load: gLoad, q: gq, eta: gq / bearing }, zones, worst };
}

/** Zone de dalle d'un appui : la plus chargée des zones qu'il charge. */
export function zoneOfSupport(s: SlabResult, id: string): SlabZone | undefined {
  return s.zones.filter((z) => z.supports.includes(id)).reduce<SlabZone | undefined>((a, z) => (!a || z.eta > a.eta ? z : a), undefined);
}

/** Fiche de calcul d'une zone de dalle (une Viewbox). */
export function zoneRecord(z: SlabZone, bearing: number): CalcRecord {
  const extra = [z.parts.block > 0 ? `bloc ${kN(z.parts.block)}` : '', z.parts.plates > 0 ? `plaques ${kN(z.parts.plates)}` : '', z.parts.spread > 0 ? `plaques de roulage / madriers ${kN(z.parts.spread)}` : '']
    .filter(Boolean)
    .join(' + ');
  return {
    key: 'slab.zone',
    title: `Charge sur la dalle — sous ${z.id}`,
    clause: `charge répartie admissible de l’ouvrage : poids sur la dalle sous ${z.id} (somme des pieds dans la combinaison la plus lourde${z.combo ? ` ${z.combo}` : ''}, + calage) / surface de dalle chargée`,
    formula: 'q = (ΣRz,k + G calage) / A ≤ charge admissible',
    withValues: `q = (${kN(z.parts.feet)}${extra ? ` + ${extra}` : ''}) / ${m2(z.area)} = ${loadPerM2Text(z.q)} ≤ ${loadPerM2Text(bearing)}`,
    result: z.q,
    limit: bearing,
    eta: z.eta,
  };
}

/** Fiche de calcul de l'ensemble de l'installation. */
export function globalRecord(s: SlabResult): CalcRecord {
  return {
    key: 'slab.global',
    title: 'Charge sur la dalle — ensemble de l’installation',
    clause: 'poids total (combinaison la plus lourde + calage) / surface couverte',
    formula: 'q = ΣG / A ≤ charge admissible',
    withValues: `q = ${kN(s.global.load)} / ${m2(s.global.area)} = ${loadPerM2Text(s.global.q)} ≤ ${loadPerM2Text(s.bearing)}`,
    result: s.global.q,
    limit: s.bearing,
    eta: s.global.eta,
  };
}

/**
 * Zones d'influence d'appuis posés sur un même bois continu (plateau, madriers d'une rangée) : chaque point du bois va
 * à l'appui le plus proche (mi-distances entre appuis), dans les limites du contour du bois (A. Pinchart 24.11.2026,
 * méthode de la note ASIME3D « σ = R / A zone + p »). Appuis confondus (< 1 mm) : la zone est partagée à parts égales.
 */
export function influenceZones(points: Array<{ id: string; at: P2 }>, outline: P2[]): Map<string, { area: number; dims: [number, number]; poly: P2[] }> {
  const out = new Map<string, { area: number; dims: [number, number]; poly: P2[] }>();
  for (const a of points) {
    let poly = ccw(outline);
    let same = 1;
    for (const b of points) {
      if (b === a) continue;
      const d: P2 = [b.at[0] - a.at[0], b.at[1] - a.at[1]];
      if (Math.hypot(d[0], d[1]) < 1) {
        same++;
        continue;
      }
      poly = clipHalf(poly, [(a.at[0] + b.at[0]) / 2, (a.at[1] + b.at[1]) / 2], d);
      if (poly.length < 3) break;
    }
    const area = poly.length >= 3 ? areaOf(poly) / same : 0;
    const xs = poly.map((p) => p[0]);
    const zs = poly.map((p) => p[1]);
    const dims: [number, number] = poly.length >= 3 ? [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)] : [0, 0];
    out.set(a.id, { area, dims, poly });
  }
  return out;
}

/** Le point est dans le contour convexe (bord compris, tolérance 1 mm). */
function inside(p: P2, poly: P2[]): boolean {
  const q = ccw(poly);
  return q.every((a, i) => {
    const b = q[(i + 1) % q.length];
    return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= -1 * Math.hypot(b[0] - a[0], b[1] - a[1]);
  });
}

/** Côtés (mm) et surface (mm²) d'un contour convexe à 4 angles (rectangle). */
function rectDims(c: P2[]): [number, number] {
  const d = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  return c.length === 4 ? [d(c[0], c[1]), d(c[1], c[2])] : [Math.sqrt(areaOf(c)), Math.sqrt(areaOf(c))];
}

/**
 * Descente de charges par appui (`SupportLoad`) : `spread` = poids réparti des plaques de roulage / madriers (N/mm²),
 * `grow` = épaisseur des plaques de roulage sous les appuis (diffusion à 45° : la plaque de l'appui s'élargit de
 * 2 × grow), `bearing` = charge admissible (N/mm²).
 */
export function supportLoads(res: CalageResult, bearing: number, spread: number, grow = 0): SupportLoad[] {
  // bois continu retenu (plateau, madriers sous les rangées) : zone d'influence de chaque appui sur le bois du dessous
  const lower = (res.remedy?.outlines ?? []).filter((o) => o.timber?.layer === 'lower');
  const onTimber = res.checks.filter((c) => c.chainBase.timber);
  const zoneOf = new Map<string, { area: number; dims: [number, number]; poly: P2[] }>();
  if (lower.length && onTimber.length) {
    for (const o of lower) {
      const pts = onTimber.filter((c) => inside(c.at, o.corners)).map((c) => ({ id: c.id, at: c.at }));
      for (const [id, z] of influenceZones(pts, o.corners)) if (!zoneOf.has(id)) zoneOf.set(id, z);
    }
  }
  return res.checks.map((c): SupportLoad => {
    const calage = (c.block ? c.block.massKg * G : 0) + platesWeight(c);
    const tb = c.chainBase.timber;
    const z = tb ? zoneOf.get(c.id) : undefined;
    // appui posé sur un plateau / des madriers continus : sa zone d'influence sur le bois (mi-distances avec ses
    // voisins), le poids du bois réparti (déjà dans `spread`, avec la solution retenue), la pointe sous le bois (sol
    // élastique) en information
    if (tb && z && z.area > 0) {
      const load = c.Rzk + calage;
      const q = load / z.area + spread;
      const platform = tb.label.startsWith('Plateau');
      return {
        id: c.id,
        members: c.reaction.group.strip && c.block ? [c.block.id] : c.members,
        reaction: c.Rzk,
        calage,
        plate: { dims: z.dims, area: z.area, label: `zone d’influence ${f(z.dims[0] / 10, 0)} × ${f(z.dims[1] / 10, 0)} cm ${platform ? 'sur le plateau de madriers' : 'sur les madriers de la rangée'}` },
        q,
        eta: q / bearing,
        areaNeeded: bearing > spread ? load / (bearing - spread) : Infinity,
        zone: { timber: spread, peak: tb.pressure },
      };
    }
    // sinon (bois sans contour) : la pointe sous le bois (sol élastique, poids du bois compris)
    if (tb) {
      const side = Math.sqrt(tb.area);
      const platform = tb.label.startsWith('Plateau');
      return {
        id: c.id,
        members: c.reaction.group.strip && c.block ? [c.block.id] : c.members,
        reaction: c.Rzk,
        calage,
        plate: { dims: [side, side], area: tb.area, label: platform ? 'plateau de madriers (pointe sous le bois)' : 'madriers de la rangée (pointe sous le bois)' },
        q: tb.pressure,
        eta: tb.pressure / bearing,
        areaNeeded: (c.Rzk + calage) / bearing,
      };
    }
    const outline = c.plan?.corners ?? (c.block ? c.block.outline : null);
    const base: [number, number] = outline ? rectDims(outline) : c.block ? c.block.size : [c.geometry.contact[0], c.geometry.contact[1]];
    const dims: [number, number] = [base[0] + 2 * grow, base[1] + 2 * grow];
    const area = dims[0] * dims[1];
    const what = c.plan ? 'plaque' : c.block ? (c.block.composition ? 'cale' : 'bloc') : 'pied';
    const load = c.Rzk + calage;
    const q = load / area + spread;
    return {
      id: c.id,
      // tronçons de profil posés sur un bloc : le bloc (les tronçons L… du calcul ne parlent pas sur site)
      members: c.reaction.group.strip && c.block ? [c.block.id] : c.members,
      reaction: c.Rzk,
      calage,
      plate: { dims, area, label: `${what} ${f(base[0] / 10, 0)} × ${f(base[1] / 10, 0)} cm${grow > 0 ? ` (+ ${f(grow / 10, 1)} cm à 45°)` : ''}` },
      q,
      eta: q / bearing,
      areaNeeded: bearing > spread ? load / (bearing - spread) : Infinity,
    };
  });
}

/** Fiche de calcul de la charge locale sous la plaque d'un appui (descente de charges par appui). */
export function supportLoadRecord(l: SupportLoad, bearing: number, spread: number): CalcRecord {
  if (l.zone)
    return {
      key: 'slab.local',
      title: `Charge locale sous ${l.id} : zone d’influence sur le bois`,
      clause: 'descente de charges par appui sur un plateau / des madriers continus : zone d’influence de l’appui (mi-distances avec les appuis voisins, limitée au bois), poids du bois réparti',
      formula: 'q = (Rz,k + G calage) / A zone + g bois ≤ charge admissible',
      withValues: `q = (${kN(l.reaction)} + ${kN(l.calage)}) / ${m2(l.plate.area)} + ${loadPerM2Text(l.zone.timber)} = ${loadPerM2Text(l.q)} ≤ ${loadPerM2Text(bearing)} ; pointe sous le bois (sol élastique, information) ${loadPerM2Text(l.zone.peak)}`,
      result: l.q,
      limit: bearing,
      eta: l.eta,
    };
  return {
    key: 'slab.local',
    title: `Charge locale sous la plaque de ${l.id}`,
    clause: 'descente de charges par appui : charge de l’appui + son calage, sur la surface de la plaque qui le pose sur la dalle (+ plaques de roulage / madriers répartis)',
    formula: 'q = (Rz,k + G calage) / A + g plaques de roulage ≤ charge admissible',
    withValues: `q = (${kN(l.reaction)} + ${kN(l.calage)}) / ${m2(l.plate.area)}${spread > 0 ? ` + ${loadPerM2Text(spread)}` : ''} = ${loadPerM2Text(l.q)} ≤ ${loadPerM2Text(bearing)}`,
    result: l.q,
    limit: bearing,
    eta: l.eta,
  };
}
