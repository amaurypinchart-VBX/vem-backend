// Capots endroit par endroit (A. Pinchart 30.11.2026 : « l'étude devrait aussi dessiner automatiquement les endroits
// où il faut capoter ») : variantes de capot par type de jonction, pose automatique là où il y a un risque de
// moisissure / condensation (le plus petit capot qui suffit), puis — si on le demande — endroit par endroit jusqu'à
// l'objectif U (le meilleur gain par mètre de capot, ou par prix quand ils sont saisis), quantités à fabriquer et codes
// du plan des capots. Tout est recalculé par le moteur 2D (détails en cache). Pur.
import type { Envelope } from './envelope';
import type { Cap, JunctionClass } from './presets';
import { capLabel, capMat } from './presets';
import type { DetailCache, LocationResult, StudyResult, ThermalStudySettings } from './study';
import { BRIDGE_LABEL, bridgeDetail, runThermalStudy } from './study';
import type { ThermalLibrary } from '../library/merge';

export const PIR_LAMBDA = 0.022;
/**
 * Gain minimal d'un capot posé pour l'objectif U (W/mK de ψ en moins) : en dessous, le capot ne vaut pas la pose
 * (une rive basse déjà sans pont thermique, un capot plus épais sur un endroit déjà capoté).
 */
export const MIN_DPSI = 0.02;
export const pirCap = (t: number, side: Cap['side']): Cap => ({ t, side, lambda: PIR_LAMBDA, overlap: 50 });

/**
 * Capots possibles par type de jonction, du plus simple au plus fort (ordre de la pose automatique). t = 0 côté
 * intérieur d'une rive = remplir le canal de la rive d'isolant.
 */
export const CAP_VARIANTS: Record<JunctionClass, Cap[]> = {
  'box-junction': [pirCap(40, 'inside'), pirCap(60, 'inside'), pirCap(40, 'outside'), pirCap(60, 'outside'), pirCap(40, 'both'), pirCap(60, 'both')],
  'corner-out': [pirCap(40, 'inside'), pirCap(60, 'inside'), pirCap(40, 'outside'), pirCap(60, 'outside'), pirCap(40, 'both')],
  'corner-in': [pirCap(40, 'inside'), pirCap(60, 'inside')],
  'roof-edge': [pirCap(0, 'inside'), pirCap(40, 'inside'), pirCap(60, 'inside'), pirCap(40, 'outside'), pirCap(60, 'outside'), pirCap(40, 'both'), pirCap(60, 'both')],
  'floor-edge': [pirCap(0, 'inside'), pirCap(40, 'outside'), pirCap(60, 'outside'), pirCap(40, 'both'), pirCap(60, 'both')],
  'roof-junction': [pirCap(0, 'inside')],
  'floor-junction': [pirCap(0, 'inside'), pirCap(40, 'outside'), pirCap(60, 'outside'), pirCap(40, 'both'), pirCap(60, 'both')],
  // jonction entre niveaux : t = 0 intérieur = canaux des deux rives et pourtour du vide remplis de PIR
  'stack-edge': [pirCap(0, 'inside'), pirCap(40, 'inside'), pirCap(60, 'inside'), pirCap(40, 'outside'), pirCap(60, 'outside'), pirCap(40, 'both'), pirCap(60, 'both')],
};

/**
 * Capots qu'on s'autorise pour l'étude : par défaut seulement par l'intérieur (A. Pinchart 30.11.2026 : « on ne vient
 * pas par l'extérieur mettre de l'isolant sur les poteaux … c'est via l'intérieur qu'on réisole ») ; `capsOutside` =
 * aussi les capots extérieurs / des deux côtés (autour des poteaux, sur et sous les rives).
 */
export const capAllowed = (s: Pick<ThermalStudySettings, 'capsOutside'>, cap: Cap | null | undefined) => !cap || cap.side === 'inside' || !!s.capsOutside;
export const capVariants = (cls: JunctionClass, s: Pick<ThermalStudySettings, 'capsOutside' | 'customCaps'>): Cap[] => [...CAP_VARIANTS[cls], ...customCapsFor(cls, s)].filter((c) => capAllowed(s, c));

/**
 * « Mes capots » (A. Pinchart 01.12.2026 : « dessiner des capots ou autre appliqués à tout le projet aux mêmes endroits,
 * ajouter mais enlever, savoir l'épaisseur et le produit ») : capots définis dans l'étude (produit de la bibliothèque,
 * épaisseur, côté, recouvrement), proposés partout avec les capots PIR. Un capot d'épaisseur 0 côté intérieur n'a de
 * sens que sur une rive (canal rempli).
 */
export function customCapsFor(cls: JunctionClass, s: Pick<ThermalStudySettings, 'customCaps'>): Cap[] {
  return (s.customCaps ?? []).filter((c) => c.t > 0 || (RIMS.has(cls) || cls === 'stack-edge'));
}

/** Clé d'un capot (sélecteurs, regroupements) : côté, épaisseur, matériau, λ, recouvrement. */
export const capKeyOf = (c: Cap | null | undefined) => (c ? `${c.side}:${c.t}:${c.material ?? 'PIR-022'}:${c.lambda}:${c.overlap}` : '');

/** Que faire quand aucun capot ne suffit (proposé dans Solutions). */
export const UNRESOLVED_HINT: Record<JunctionClass, string> = {
  'box-junction': 'doublage intérieur des murs, ou baisser l’humidité du local (ventilation)',
  'corner-out': 'doublage intérieur des murs, ou baisser l’humidité du local (ventilation)',
  'corner-in': 'doublage intérieur des murs, ou baisser l’humidité du local (ventilation)',
  'roof-edge': 'isoler le plénum au-dessus du plafond, ou baisser l’humidité du local',
  'floor-edge': 'isolant continu sous le plancher (sous les solives et les rives)',
  'roof-junction': 'isoler le plénum au-dessus du plafond, ou baisser l’humidité du local',
  'floor-junction': 'isolant continu sous le plancher (sous les solives et les rives)',
  'stack-edge': 'isoler la bande entre les deux niveaux, ou baisser l’humidité du local',
};

const RIMS = new Set<JunctionClass>(['roof-edge', 'floor-edge', 'roof-junction', 'floor-junction']);

/** Libellé court d'un capot pour un type (le canal rempli d'une rive n'est pas un « capot de 0 mm »). */
export function capText(cls: JunctionClass, cap: Cap | null | undefined): string {
  if (!cap) return 'sans capot';
  if (cls === 'stack-edge') {
    if (cap.side === 'outside') return `capot ${capMat(cap)} ${cap.t} mm extérieur sur les deux rives`;
    if (cap.t === 0) return `canaux des rives et pourtour du vide remplis de ${capMat(cap)}`;
    return `canaux et vide remplis + capot ${capMat(cap)} ${cap.t} mm intérieur${cap.side === 'both' ? ' et extérieur' : ''}`;
  }
  if (!RIMS.has(cls)) return capLabel(cap);
  if (cap.side === 'outside') return cls === 'floor-junction' || cls === 'floor-edge' ? `capot ${capMat(cap)} ${cap.t} mm sous la rive` : capLabel(cap);
  if (cap.t === 0) return cls === 'roof-junction' || cls === 'floor-junction' ? `canaux des rives remplis de ${capMat(cap)}` : `canal de la rive rempli de ${capMat(cap)}`;
  if (cls === 'roof-edge') return `canal rempli + capot ${capMat(cap)} ${cap.t} mm intérieur${cap.side === 'both' ? ' et extérieur' : ''}`;
  if (cls === 'floor-edge') return `canal rempli + capot ${capMat(cap)} ${cap.t} mm sous la rive`;
  return `canaux remplis + capot ${capMat(cap)} ${cap.t} mm sous les rives`;
}

export const sameCap = (a: Cap | null | undefined, b: Cap | null | undefined) =>
  (!a && !b) || (!!a && !!b && a.t === b.t && a.side === b.side && a.lambda === b.lambda && a.overlap === b.overlap && (a.material ?? 'PIR-022') === (b.material ?? 'PIR-022'));

/** Clé de prix d'un capot (mêmes clés que les leviers). */
export const capPriceKey = (cap: Cap) => (cap.id ? `cap-${cap.id}` : cap.t === 0 ? 'canal' : `cap-${cap.t}${cap.side === 'both' ? '-both' : ''}`);

/** Réglages avec un capot posé à des endroits (le capot du type ne change pas). */
export function setCapsAt(s: ThermalStudySettings, entries: Array<{ cls: JunctionClass; id: string; cap: Cap | null | undefined }>): ThermalStudySettings {
  const capsAt: NonNullable<ThermalStudySettings['capsAt']> = { ...(s.capsAt ?? {}) };
  for (const { cls, id, cap } of entries) {
    const m = { ...(capsAt[cls] ?? {}) };
    if (cap === undefined) delete m[id];
    else m[id] = cap;
    capsAt[cls] = m;
  }
  return { ...s, capsAt };
}

/** Le même capot partout pour un type : les réglages endroit par endroit de ce type sont retirés. */
export function setClassCap(s: ThermalStudySettings, cls: JunctionClass, cap: Cap | null): ThermalStudySettings {
  const capsAt = { ...(s.capsAt ?? {}) };
  delete capsAt[cls];
  return { ...s, caps: { ...s.caps, [cls]: cap }, capsAt };
}

/**
 * Réisolation par l'intérieur (A. Pinchart 07.12.2026 : « tout via l'intérieur, à fleur ; à tous les coins intérieurs
 * on revient avec un PIR de 60 mm, de 40 mm dans les coins — il faut que je puisse le dire ») : capot intérieur du type
 * d'épaisseur `t` (PIR, ou « Mes capots » de cette épaisseur) ; un type qui n'a pas de capot intérieur de cette
 * épaisseur (rive basse, jonctions de toiture / plancher) reçoit son canal rempli ; `t` null = retirer les capots
 * intérieurs. Les types absents de l'installation ne changent pas ; les réglages endroit par endroit du type sont retirés.
 */
export function insideCapsEverywhere(s: ThermalStudySettings, classes: JunctionClass[], t: number | null): ThermalStudySettings {
  let out = s;
  for (const cls of classes) {
    const inside = [...CAP_VARIANTS[cls], ...customCapsFor(cls, s)].filter((c) => c.side === 'inside');
    if (t === null) {
      if (!s.caps[cls] || s.caps[cls]?.side === 'inside') out = setClassCap(out, cls, null);
      continue;
    }
    const pick = inside.find((c) => c.t === t && !c.id) ?? inside.find((c) => c.t === t) ?? inside.find((c) => c.t === 0);
    if (pick) out = setClassCap(out, cls, pick);
  }
  return out;
}

/** Retire tous les capots (types et endroits). */
export const clearCaps = (s: ThermalStudySettings): ThermalStudySettings => ({ ...s, caps: {}, capsAt: {} });

export interface AutoCapsResult {
  settings: ThermalStudySettings;
  /** endroits capotés pour la moisissure / condensation */
  mould: Array<{ id: string; label: string; cap: Cap }>;
  /** endroits où même le plus fort capot ne suffit pas (capot le plus fort posé) + ce qu'il reste à faire */
  unresolved: Array<{ id: string; cls: JunctionClass; label: string; fRsi?: number; fMin: number; hint: string }>;
  /** endroits capotés pour l'objectif U */
  target: Array<{ id: string; label: string; cap: Cap; dH: number }>;
  reached: boolean;
  before: StudyResult;
  after: StudyResult;
}

/**
 * Capote automatiquement :
 * 1. là où il y a un risque de moisissure ou de condensation, le premier capot permis (`capVariants`) qui suffit (le plus
 *    fort s'il n'y en a pas) — les autres endroits ne changent pas ; un capot déjà posé n'est jamais affaibli ;
 * 2. avec `toTarget`, endroit par endroit, le capot qui gagne le plus par mètre posé (par prix quand tous les prix sont
 *    saisis) jusqu'à U moyen ≤ objectif ou plus rien qui gagne au moins MIN_DPSI. Le reste de l'étude (portes, parois) ne change pas.
 */
export function autoCaps(env: Envelope, s0: ThermalStudySettings, lib: ThermalLibrary, opts: { toTarget?: boolean; cache?: DetailCache } = {}): AutoCapsResult {
  const cache = opts.cache ?? new Map();
  // sans les ponts ponctuels 3D (recalculés une fois à la fin, par le Worker)
  const run = (s: ThermalStudySettings) => runThermalStudy(env, s, lib, { cache, points: false });
  const before = run(s0);
  // ψ / fRsi d'un capot pour un type : un seul détail par couple (les seuils du local restent ceux de l'endroit)
  const detail = new Map<string, { psi?: number; fRsi?: number }>();
  const of = (cls: JunctionClass, cap: Cap) => {
    const k = `${cls}|${JSON.stringify(cap)}`;
    if (!detail.has(k)) {
      const { d } = bridgeDetail(s0, lib, cls, cap, cache);
      detail.set(k, { psi: d.psiE, fRsi: d.fRsi });
    }
    return detail.get(k)!;
  };
  const passes = (l: LocationResult, f?: number) => f !== undefined && !!l.mould && f >= l.mould.fMin && f >= l.mould.fDew;

  // 1. moisissure / condensation
  const mould: AutoCapsResult['mould'] = [];
  const unresolved: AutoCapsResult['unresolved'] = [];
  const fixes: Array<{ cls: JunctionClass; id: string; cap: Cap | null }> = [];
  if (!s0.locks.bridges)
    for (const l of before.locations.filter((x) => x.mould && !x.mould.ok)) {
      let chosen: Cap | undefined;
      let best: { cap: Cap; f: number } | undefined;
      for (const cap of capVariants(l.cls, s0)) {
        if (l.cap && capStrength(cap) < capStrength(l.cap)) continue;
        const f = of(l.cls, cap).fRsi;
        if (f !== undefined && (!best || f > best.f)) best = { cap, f };
        if (passes(l, f)) {
          chosen = cap;
          break;
        }
      }
      const pick = chosen ?? best?.cap;
      if (!pick) continue;
      fixes.push({ cls: l.cls, id: l.id, cap: pick });
      if (chosen) mould.push({ id: l.id, label: l.label, cap: pick });
      else unresolved.push({ id: l.id, cls: l.cls, label: l.label, fRsi: best?.f, fMin: Math.max(l.mould!.fMin, l.mould!.fDew), hint: `${UNRESOLVED_HINT[l.cls]}${!s0.capsOutside && CAP_VARIANTS[l.cls].some((c) => c.side !== 'inside') ? ', ou autoriser les capots par l’extérieur' : ''}` });
    }
  let s = setCapsAt(s0, fixes);
  let cur = fixes.length ? run(s) : before;

  // 2. objectif U (calcul incrémental : seul le ψ de l'endroit change ; recalcul complet à la fin)
  const target: AutoCapsResult['target'] = [];
  const goal = s.target.value;
  if (opts.toTarget && !s.locks.bridges && cur.H !== undefined && cur.area > 0) {
    const prices = s.prices;
    const allPriced = (Object.keys(CAP_VARIANTS) as JunctionClass[]).flatMap((c) => capVariants(c, s)).every((c) => prices[capPriceKey(c)] !== undefined);
    let H = cur.H;
    const state = new Map(cur.locations.map((l) => [l.id, { l, cap: l.cap, psi: l.psi }]));
    const entries: Array<{ cls: JunctionClass; id: string; cap: Cap }> = [];
    for (let guard = 0; guard < 2000 && H / cur.area > goal + 1e-9; guard++) {
      let best: { id: string; cap: Cap; psi: number; dH: number; score: number } | undefined;
      for (const [id, st] of state) {
        if (st.psi === undefined) continue;
        for (const cap of capVariants(st.l.cls, s)) {
          if (st.cap && capStrength(cap) <= capStrength(st.cap)) continue;
          const p = of(st.l.cls, cap).psi;
          if (p === undefined) continue;
          if (!(st.psi - p >= MIN_DPSI)) continue;
          // un endroit contre un bâtiment chauffé (b = 0) ne gagne rien sur H
          const dH = (st.psi - p) * st.l.length * (st.l.b ?? 1);
          if (!(dH > 0)) continue;
          const price = prices[capPriceKey(cap)];
          const score = allPriced && price !== undefined ? dH / Math.max(1e-9, price * st.l.length) : dH / st.l.length;
          if (!best || score > best.score + 1e-12 || (Math.abs(score - best.score) <= 1e-12 && dH > best.dH)) best = { id, cap, psi: p, dH, score };
        }
      }
      if (!best) break;
      const st = state.get(best.id)!;
      H -= best.dH;
      st.cap = best.cap;
      st.psi = best.psi;
      const k = entries.findIndex((e) => e.id === best!.id);
      if (k >= 0) entries.splice(k, 1);
      entries.push({ cls: st.l.cls, id: best.id, cap: best.cap });
      const t = target.findIndex((e) => e.id === best!.id);
      const prevDH = t >= 0 ? target[t].dH : 0;
      if (t >= 0) target.splice(t, 1);
      target.push({ id: best.id, label: st.l.label, cap: best.cap, dH: prevDH + best.dH });
    }
    if (entries.length) {
      s = setCapsAt(s, entries);
      cur = run(s);
    }
  }
  return { settings: s, mould, unresolved, target, reached: cur.Umean !== undefined && cur.Umean <= goal + 1e-9, before, after: cur };
}

/** Classement grossier des capots (pour ne jamais en retirer : un capot posé n'est remplacé que par un plus fort). */
export function capStrength(c: Cap): number {
  // résistance de l'isolant (épaisseur équivalente en PIR) : un capot en laine de roche de 60 vaut moins qu'un PIR 60
  return (c.side === 'both' ? 2 : 1) * ((c.t || 20) * (c.lambda > 0 ? PIR_LAMBDA / c.lambda : 1)) + (c.side === 'outside' ? 1 : 0);
}

export interface CapCode {
  code: string;
  cls: JunctionClass;
  cap: Cap;
  text: string;
  /** endroits, longueur totale (m) */
  count: number;
  length: number;
  ids: string[];
}

/** Codes du plan des capots (C1, C2…) : un par type de jonction et par capot, dans l'ordre des types. */
/** Matériaux de membrane connus (sans bibliothèque) : un film n'est pas un capot à fabriquer. */
const MEMBRANE_KEYS = new Set(['EPDM', 'PARE-VAPEUR', 'PARE-PLUIE']);

/** Lot 7 : « capot » en membrane (épaisseur < 1 mm ou matériau de la famille membrane) — pas une pièce à fabriquer. */
export function isMembraneCap(cap: Cap | null | undefined, lib?: Pick<ThermalLibrary, 'materials'>): boolean {
  if (!cap) return false;
  if (cap.t > 0 && cap.t < 1) return true;
  if (cap.material) {
    const fam = lib?.materials.get(cap.material)?.family;
    return fam ? fam === 'membrane' : MEMBRANE_KEYS.has(cap.material);
  }
  return false;
}

/** Endroit capoté qui donne une pièce à fabriquer : longueur > 0 et pas une membrane. */
export const fabricatedCap = (l: Pick<LocationResult, 'cap' | 'length'>, lib?: Pick<ThermalLibrary, 'materials'>) => !!l.cap && l.length > 0 && !isMembraneCap(l.cap, lib);

/** Endroits capotés laissés hors des pièces à fabriquer : longueur nulle, membrane. */
export function capExclusions(locations: Array<Pick<LocationResult, 'id' | 'cap' | 'length'>>, lib?: Pick<ThermalLibrary, 'materials'>): { zero: string[]; membrane: string[] } {
  const zero: string[] = [];
  const membrane: string[] = [];
  for (const l of locations) {
    if (!l.cap) continue;
    if (isMembraneCap(l.cap, lib)) membrane.push(l.id);
    else if (!(l.length > 0)) zero.push(l.id);
  }
  return { zero, membrane };
}

/** Longueur affichée : une longueur positive plus petite que la précision n'est jamais montrée « 0,00 ». */
export function fmtCapLength(m: number, fmt: (v: number, d: number) => string, d = 2): string {
  const step = 10 ** -d;
  if (m > 0 && m < step / 2) return `< ${fmt(step, d)}`;
  return fmt(m, d);
}

export function capCodes(locations: Array<Pick<LocationResult, 'id' | 'cls' | 'cap' | 'length'>>, lib?: Pick<ThermalLibrary, 'materials'>): CapCode[] {
  const out: CapCode[] = [];
  const order = Object.keys(CAP_VARIANTS) as JunctionClass[];
  for (const cls of order) {
    // lot 7 : une longueur nulle ne crée aucune pièce ; une membrane n'est pas un capot à fabriquer
    for (const l of locations.filter((x) => x.cls === cls && fabricatedCap(x, lib))) {
      let c = out.find((x) => x.cls === cls && sameCap(x.cap, l.cap));
      if (!c) {
        c = { code: '', cls, cap: l.cap as Cap, text: `${BRIDGE_LABEL[cls]} — ${capText(cls, l.cap)}`, count: 0, length: 0, ids: [] };
        out.push(c);
      }
      c.count++;
      c.length += l.length;
      c.ids.push(l.id);
    }
  }
  out.forEach((c, i) => (c.code = `C${i + 1}`));
  return out;
}
