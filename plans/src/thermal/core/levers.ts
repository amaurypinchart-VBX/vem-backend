// Solutions (spec § 10) : « qu'est-ce que je peux augmenter ? ». Chaque levier change un réglage de l'étude (capot PIR
// sur les poteaux ou les rives, doublage intérieur des murs, isolant continu sous le plancher, panneau de toiture plus
// épais, porte plus performante, autre paroi type) ; il est évalué par un recalcul complet de l'étude (détails 2D en
// cache), donc ΔH_T est exact pour ce levier seul. Classement par importance (ΔH_T) ou par prix (coût par W/K gagné,
// quand les prix sont saisis). Plan pour atteindre l'objectif : leviers ajoutés un à un, recalculés ensemble. Pur.
import type { Envelope } from './envelope';
import type { Cap, JunctionClass } from './presets';
import type { AutoCapsResult } from './caps';
import { CAP_VARIANTS, PIR_LAMBDA, autoCaps, capPriceKey, capStrength, capText, capVariants, setCapsAt, setClassCap } from './caps';
import type { DetailCache, StudyResult, ThermalStudySettings } from './study';
import { BRIDGE_LABEL, DOOR_CLASSES, runThermalStudy, studyBuild, studyLibrary } from './study';
import type { ThermalLibrary } from '../library/merge';
import { computeConstruction } from './layers';
import { num } from './records';

export type LeverElement = 'walls' | 'roof' | 'floor' | 'doors' | 'bridges';

export interface Lever {
  id: string;
  /** leviers exclusifs entre eux (un seul par groupe) */
  group: string;
  element: LeverElement;
  label: string;
  /** quantité posée et clé du prix unitaire */
  qty: number;
  unit: 'm' | 'm²' | 'pièce';
  priceKey: string;
  priceLabel: string;
  change: Partial<ThermalStudySettings> | ((s: ThermalStudySettings) => ThermalStudySettings);
}

export interface LeverResult {
  lever: Omit<Lever, 'change'>;
  /** W/K gagnés (seul) */
  dH: number;
  Umean?: number;
  /** atteint l'objectif à lui seul */
  reaches: boolean;
  cost?: number;
  /** coût par W/K gagné */
  costPerWK?: number;
  /** ponts thermiques qui passent le contrôle de moisissure après ce levier (sur ceux qui ne passaient pas) */
  mouldFixed: number;
}

const PIR = PIR_LAMBDA;
/** Vitrages : classes de performance (Uw, W/m²K) à demander au fournisseur — pas des produits. */
export const GLAZING_CLASSES = [2.8, 1.6, 1.1, 0.8];

export function applyLever(s: ThermalStudySettings, l: Pick<Lever, 'change'>): ThermalStudySettings {
  return typeof l.change === 'function' ? l.change(s) : { ...s, ...l.change };
}

const pirBuild = (t: number, name: string) => ({ t, lambda: PIR, material: 'PIR-022', name });

/** Le même capot sur tous les endroits du type (les réglages endroit par endroit de ce type sont retirés). */
const withCap = (cls: JunctionClass, cap: Cap) => (s: ThermalStudySettings): ThermalStudySettings => setClassCap(s, cls, cap);

/** Leviers possibles pour l'étude telle qu'elle est (verrous respectés). */
export function leverCandidates(env: Envelope, s: ThermalStudySettings, base: StudyResult, lib: ThermalLibrary): Lever[] {
  const out: Lever[] = [];
  const locks = s.locks;
  const len = (c: JunctionClass) => s.overrides.lengths?.[c] ?? env.lengths[c] ?? 0;
  const area = (e: 'wall' | 'roof' | 'floor' | 'door') => s.overrides.areas?.[e] ?? env.totals[e];
  if (!locks.bridges) {
    for (const cls of Object.keys(CAP_VARIANTS) as JunctionClass[]) {
      const list = capVariants(cls, s);
      const L = len(cls);
      if (!(L > 0)) continue;
      for (const cap of list) {
        // déjà posé partout (ou plus fort) : rien à gagner
        const here = base.locations.filter((l) => l.cls === cls);
        if (here.length && here.every((l) => l.cap && capStrength(l.cap) >= capStrength(cap))) continue;
        const fill = cap.t === 0;
        out.push({
          id: `cap:${cls}:${cap.side}:${cap.t}${cap.id ? `:${cap.id}` : ''}`,
          group: `cap:${cls}`,
          element: 'bridges',
          label: `${BRIDGE_LABEL[cls]} : ${capText(cls, cap)} (partout)`,
          qty: L,
          unit: 'm',
          priceKey: capPriceKey(cap),
          priceLabel: fill ? `Remplissage du canal de rive en ${cap.name ?? 'PIR'} (par m)` : `Capot ${cap.name ?? 'PIR'} ${cap.t} mm${cap.side === 'both' ? ' + canal' : ''} posé (par m)`,
          change: withCap(cls, cap),
        });
      }
    }
  }
  if (!locks.walls && area('wall') > 0) {
    for (const t of [40, 60, 80]) {
      if ((s.lining?.t ?? 0) >= t) continue;
      out.push({
        id: `lining:${t}`,
        group: 'lining',
        element: 'walls',
        label: `Doublage intérieur des murs en PIR ${t} mm (poteaux compris)`,
        qty: area('wall'),
        unit: 'm²',
        priceKey: `lining-${t}`,
        priceLabel: `Doublage PIR ${t} mm posé (par m²)`,
        change: { lining: { t, lambda: PIR } },
      });
    }
    // autres parois types de la bibliothèque, meilleures que l'actuelle
    const wlib = studyLibrary(s, lib);
    for (const c of wlib.constructions.values()) {
      if (c.element !== 'wall' || c.key === s.wall) continue;
      // systèmes types des bâtiments saisis (T15) : seuls ceux à ossature se posent dans une box (béton, maçonnerie, CLT non)
      if (c.key.startsWith('SYS-') && !c.framing) continue;
      // paroi à montants : U équivalent 2D (comme l'étude), y compris acier
      const u = c.framing ? (studyBuild({ ...s, wall: c.key }, lib).wall.d.Ueq ?? computeConstruction(c, wlib).Uc) : computeConstruction(c, wlib).Uc;
      if (u === undefined || base.U.wall === undefined || u >= base.U.wall - 1e-3) continue;
      out.push({ id: `wall:${c.key}`, group: 'wall', element: 'walls', label: `Murs en « ${c.name} » partout (U ${num(u, 3)})`, qty: area('wall'), unit: 'm²', priceKey: `wall-${c.key}`, priceLabel: `${c.name} (par m²)`, change: { wall: c.key, sides: wallsEverywhere(s.sides) } });
    }
  }
  if (!locks.floor && area('floor') > 0) {
    for (const t of [40, 60, 80]) {
      if ((s.build.floor.under?.t ?? 0) >= t) continue;
      out.push({
        id: `under:${t}`,
        group: 'floor-under',
        element: 'floor',
        label: `Isolant continu sous le plancher : PIR ${t} mm (sous les solives et les rives)`,
        qty: area('floor'),
        unit: 'm²',
        priceKey: `under-${t}`,
        priceLabel: `PIR ${t} mm sous plancher posé (par m²)`,
        change: (x) => ({ ...x, build: { ...x.build, floor: { ...x.build.floor, under: { t, lambda: PIR, material: 'PIR-022', name: `PIR ${t} mm sous le plancher` } } } }),
      });
    }
  }
  if (!locks.roof && area('roof') > 0) {
    for (const t of [60, 80, 100]) {
      if (s.build.roof.panel.t >= t) continue;
      out.push({
        id: `roof-panel:${t}`,
        group: 'roof-panel',
        element: 'roof',
        label: `Panneau de toiture de ${t} mm au lieu de ${s.build.roof.panel.t} mm (λ ${num(s.build.roof.panel.lambda, 3)} supposé)`,
        qty: area('roof'),
        unit: 'm²',
        priceKey: `roof-panel-${t}`,
        priceLabel: `Supplément panneau de toiture ${t} mm (par m²)`,
        change: (x) => ({ ...x, build: { ...x.build, roof: { ...x.build.roof, panel: { ...x.build.roof.panel, t, name: `Panneau sandwich ${t}` } } } }),
      });
    }
    // plafond isolé sous les gîtes (ferme le plénum : la pièce ne voit plus la rive) ; isolant par-dessus, rive comprise
    for (const t of [40, 60]) {
      if ((s.build.roof.below ?? []).some((l) => l.material === 'PIR-022' && l.t >= t)) continue;
      out.push({
        id: `ceiling:${t}`,
        group: 'ceiling',
        element: 'roof',
        label: `Plafond isolé sous les gîtes : PIR ${t} mm (la pièce ne voit plus la rive)`,
        qty: area('roof'),
        unit: 'm²',
        priceKey: `ceiling-${t}`,
        priceLabel: `Plafond isolé PIR ${t} mm (par m²)`,
        change: (x) => ({ ...x, build: { ...x.build, roof: { ...x.build.roof, below: [pirBuild(t, `PIR ${t} mm sous les gîtes`), ...(x.build.roof.below ?? [])] } } }),
      });
    }
    for (const t of [60, 100]) {
      out.push({
        id: `roof-above:${t}`,
        group: 'roof-above',
        element: 'roof',
        label: `Isolant PIR ${t} mm par-dessus la toiture (rive comprise)`,
        qty: area('roof'),
        unit: 'm²',
        priceKey: `roof-above-${t}`,
        priceLabel: `Isolant par-dessus la toiture PIR ${t} mm (par m²)`,
        change: (x) => ({ ...x, build: { ...x.build, roof: { ...x.build.roof, above: [...(x.build.roof.above ?? []), pirBuild(t, `PIR ${t} mm par-dessus`)] } } }),
      });
    }
  }
  const glazing = s.overrides.areas?.glazing ?? env.totals.glazing;
  if (!locks.doors && glazing > 0) {
    const cur = base.U.glazing ?? 99;
    for (const u of GLAZING_CLASSES) {
      if (u >= cur - 1e-9) continue;
      out.push({
        id: `glazing:${u}`,
        group: 'glazing',
        element: 'doors',
        label: `Vitrages Uw ≤ ${num(u, 1)} W/m²K (double / triple vitrage, à demander au fournisseur)`,
        qty: glazing,
        unit: 'm²',
        priceKey: `glazing-${u}`,
        priceLabel: `Supplément vitrage Uw ≤ ${num(u, 1)} (par m²)`,
        change: { glazingU: u },
      });
    }
  }
  if (!locks.doors && area('door') > 0) {
    const cur = base.U.door ?? 99;
    for (const u of DOOR_CLASSES) {
      if (u >= cur - 1e-9) continue;
      out.push({
        id: `door:${u}`,
        group: 'door',
        element: 'doors',
        label: `Portes U ≤ ${num(u, 1)} W/m²K (à demander au fournisseur)`,
        qty: Math.max(1, env.counts.doors),
        unit: 'pièce',
        priceKey: `door-${u}`,
        priceLabel: `Supplément porte U ≤ ${num(u, 1)} (par porte)`,
        change: (x) => ({ ...x, door: { ...x.door, mode: 'class', U: u } }),
      });
    }
  }
  return out;
}

const strip = (l: Lever): Omit<Lever, 'change'> => {
  const { change: _c, ...rest } = l;
  void _c;
  return rest;
};

function evaluate(env: Envelope, s: ThermalStudySettings, lib: ThermalLibrary, base: StudyResult, l: Lever, cache: DetailCache): LeverResult {
  // sans les ponts ponctuels 3D (trop longs à recalculer pour chaque levier) : ceux de l'étude sont gardés tels quels
  const r0 = runThermalStudy(env, applyLever(s, l), lib, { cache, points: false });
  const Hp = base.Hpoints ?? 0;
  const r = { ...r0, H: r0.H !== undefined ? r0.H + Hp : undefined, Umean: r0.H !== undefined && r0.area > 0 ? (r0.H + Hp) / r0.area : r0.Umean };
  const dH = (base.H ?? NaN) - (r.H ?? NaN);
  const price = s.prices[l.priceKey];
  const cost = price !== undefined && price >= 0 ? price * l.qty : undefined;
  const bad = new Set(base.locations.filter((l) => l.mould && !l.mould.ok).map((l) => l.id));
  const mouldFixed = r.locations.filter((l) => bad.has(l.id) && l.mould?.ok).length;
  return {
    lever: strip(l),
    dH,
    Umean: r.Umean,
    reaches: r.Umean !== undefined && r.Umean <= s.target.value + 1e-9,
    cost,
    costPerWK: cost !== undefined && dH > 0 ? cost / dH : undefined,
    mouldFixed,
  };
}

/** Chaque levier seul, classé par importance (ΔH_T décroissant). */
export function evaluateLevers(env: Envelope, s: ThermalStudySettings, lib: ThermalLibrary, base: StudyResult, cache: DetailCache, onProgress?: (f: number) => void): LeverResult[] {
  const cands = leverCandidates(env, s, base, lib);
  const out: LeverResult[] = [];
  cands.forEach((l, i) => {
    out.push(evaluate(env, s, lib, base, l, cache));
    onProgress?.((i + 1) / cands.length);
  });
  return out.filter((r) => Number.isFinite(r.dH)).sort((a, b) => b.dH - a.dH);
}

export interface PlanStep {
  lever: Omit<Lever, 'change'>;
  Umean?: number;
  H?: number;
  cost?: number;
}
export interface Plan {
  steps: PlanStep[];
  reached: boolean;
  Umean?: number;
  cost?: number;
  /** au moins un levier du plan n'a pas de prix */
  priceMissing: boolean;
  /** lot 7 : classement par prix impossible — prix manquants (libellés des prix à saisir) ; aucun pas n'est proposé */
  unavailable?: string[];
  settings: ThermalStudySettings;
}

/**
 * Plan pour atteindre l'objectif : à chaque pas, le levier qui gagne le plus (importance) ou qui coûte le moins par
 * W/K gagné (prix : seulement si chaque levier en lice a son prix, sinon « classement indisponible » avec la liste des
 * prix à saisir — lot 7), un seul par groupe, recalculé avec les précédents.
 */
export function planToTarget(env: Envelope, s0: ThermalStudySettings, lib: ThermalLibrary, mode: 'impact' | 'price', cache: DetailCache, maxSteps = 8): Plan {
  let s = s0;
  let cur = runThermalStudy(env, s, lib, { cache, fast: true });
  const steps: PlanStep[] = [];
  const used = new Set<string>();
  let cost = 0;
  let anyPrice = false;
  let priceMissing = false;
  for (let k = 0; k < maxSteps; k++) {
    if (cur.Umean !== undefined && cur.Umean <= s.target.value + 1e-9) break;
    const cands = leverCandidates(env, s, cur, lib).filter((l) => !used.has(l.group));
    if (!cands.length) break;
    const evals = cands.map((l) => ({ l, r: evaluate(env, s, lib, cur, l, cache) })).filter((x) => x.r.dH > 1e-6);
    if (!evals.length) break;
    // lot 7 : un classement par prix n'a de sens que si chaque levier en lice a son prix — sinon il n'est pas fait
    if (mode === 'price') {
      const noPrice = [...new Set(evals.filter((x) => x.r.cost === undefined).map((x) => x.l.priceLabel))];
      if (noPrice.length) return { steps, reached: false, Umean: cur.Umean, cost: anyPrice ? cost : undefined, priceMissing: true, unavailable: noPrice, settings: s };
    }
    evals.sort((a, b) => (mode === 'price' ? (a.r.costPerWK as number) - (b.r.costPerWK as number) || b.r.dH - a.r.dH : b.r.dH - a.r.dH));
    const best = evals[0];
    s = applyLever(s, best.l);
    used.add(best.l.group);
    cur = runThermalStudy(env, s, lib, { cache, fast: true });
    if (best.r.cost !== undefined) {
      cost += best.r.cost;
      anyPrice = true;
    } else priceMissing = true;
    steps.push({ lever: strip(best.l), Umean: cur.Umean, H: cur.H, cost: best.r.cost });
  }
  return { steps, reached: cur.Umean !== undefined && cur.Umean <= s.target.value + 1e-9, Umean: cur.Umean, cost: anyPrice ? cost : undefined, priceMissing, settings: s };
}

/** Côtés sans type de mur propre (« remplacer tous les murs ») ; ce qu'il y a derrière chaque côté est gardé. */
export function wallsEverywhere(sides: ThermalStudySettings['sides']): ThermalStudySettings['sides'] {
  if (!sides) return undefined;
  const out: NonNullable<ThermalStudySettings['sides']> = {};
  for (const [id, x] of Object.entries(sides)) {
    const { wall: _w, ...rest } = x;
    void _w;
    if (Object.keys(rest).length) out[id] = rest;
  }
  return Object.keys(out).length ? out : undefined;
}

export interface MouldRescue {
  /** leviers appliqués, dans l'ordre, avec les endroits qu'ils règlent */
  steps: Array<{ id: string; label: string; fixed: number }>;
  /** endroits encore à risque après les leviers */
  left: Array<{ id: string; label: string }>;
}

/**
 * Endroits où aucun capot ne suffit (A. Pinchart 01.12.2026 : « il y a des rives qui auront toujours de l'humidité ; je
 * veux qu'on trouve une solution ») : on essaie chaque autre solution de l'étude (paroi, doublage, panneau de toiture,
 * isolant sous le plancher, portes…) — chacune recalculée en entier — et on applique celle qui règle le plus d'endroits
 * à risque sans en créer d'autres (à égalité : le plus de W/K gagnés), puis on recommence (4 fois au plus).
 */
export function rescueMould(env: Envelope, s0: ThermalStudySettings, lib: ThermalLibrary, cache: DetailCache, onProgress?: (f: number) => void): { settings: ThermalStudySettings; result: StudyResult; rescue: MouldRescue } {
  const run = (s: ThermalStudySettings) => runThermalStudy(env, s, lib, { cache, points: false });
  const risky = (r: StudyResult) => new Set(r.locations.filter((l) => l.mould && !l.mould.ok).map((l) => l.id));
  // manque de facteur de température sur les endroits à risque (0 = tous passent) : progrès même sans régler un endroit
  const deficit = (r: StudyResult) => r.locations.reduce((a, l) => (l.mould && !l.mould.ok ? a + Math.max(0, Math.max(l.mould.fMin, l.mould.fDew) - (l.fRsi ?? 0)) : a), 0);
  const first = run(s0);
  const start = risky(first);
  let s = s0;
  let cur = first;
  const steps: MouldRescue['steps'] = [];
  const used = new Set<string>();
  for (let round = 0; round < 4; round++) {
    const bad = risky(cur);
    if (!bad.size) break;
    const d0 = deficit(cur);
    // les capots du catalogue ont déjà été essayés endroit par endroit : les autres solutions, et des solutions ciblées
    const cands = [...leverCandidates(env, s, cur, lib).filter((l) => l.element !== 'bridges'), ...rescueCandidates(env, s, cur)].filter((l) => !used.has(l.group));
    let best: { l: Lever; r: StudyResult; fixed: number; net: number; gain: number; dH: number } | undefined;
    cands.forEach((l, i) => {
      const r = run(applyLever(s, l));
      onProgress?.((round + (i + 1) / cands.length) / 4);
      const after = risky(r);
      const fixed = [...bad].filter((id) => !after.has(id)).length;
      const created = [...after].filter((id) => !bad.has(id)).length;
      const net = fixed - created;
      const gain = d0 - deficit(r);
      const dH = Number.isFinite((cur.H ?? NaN) - (r.H ?? NaN)) ? (cur.H as number) - (r.H as number) : -Infinity;
      // un levier qui ne règle encore aucun endroit compte s'il rapproche nettement les endroits du seuil (combinaison)
      if (created > 0 || (net <= 0 && gain < 0.02)) return;
      const better = !best || net > best.net || (net === best.net && (gain > best.gain + 1e-9 || (Math.abs(gain - best.gain) <= 1e-9 && dH > best.dH)));
      if (better) best = { l, r, fixed, net, gain, dH };
    });
    if (!best) break;
    const b = best as { l: Lever; r: StudyResult; fixed: number };
    s = applyLever(s, b.l);
    cur = b.r;
    used.add(b.l.group);
    steps.push({ id: b.l.id, label: b.l.label, fixed: b.fixed });
  }
  // rien de réglé au bout du compte : on ne change rien
  if (risky(cur).size >= start.size) return { settings: s0, result: first, rescue: { steps: [], left: first.locations.filter((l) => l.mould && !l.mould.ok).map((l) => ({ id: l.id, label: l.label })) } };
  const left = cur.locations.filter((l) => l.mould && !l.mould.ok).map((l) => ({ id: l.id, label: l.label }));
  return { settings: s, result: cur, rescue: { steps, left } };
}

/**
 * Solutions ciblées sur les endroits encore humides (en plus des leviers de « Solutions », dont le plafond isolé sous
 * les gîtes et l'isolant par-dessus la toiture) : isolant continu plus épais sous le plancher, capots plus épais
 * seulement à ces endroits.
 */
export function rescueCandidates(env: Envelope, s: ThermalStudySettings, base: StudyResult): Lever[] {
  const risky = base.locations.filter((l) => l.mould && !l.mould.ok);
  const cls = new Set(risky.map((l) => l.cls));
  const out: Lever[] = [];
  const floorA = s.overrides.areas?.floor ?? env.totals.floor;
  if (!s.locks.floor && (cls.has('floor-edge') || cls.has('floor-junction'))) {
    for (const t of [100, 120]) {
      if ((s.build.floor.under?.t ?? 0) >= t) continue;
      out.push({
        id: `rescue:under:${t}`,
        group: 'rescue-under',
        element: 'floor',
        label: `Isolant continu sous le plancher : PIR ${t} mm`,
        qty: floorA,
        unit: 'm²',
        priceKey: `under-${t}`,
        priceLabel: `Isolant sous le plancher PIR ${t} mm (par m²)`,
        change: (x) => ({ ...x, build: { ...x.build, floor: { ...x.build.floor, under: pirBuild(t, `PIR ${t} mm sous le plancher`) } } }),
      });
    }
  }
  if (!s.locks.bridges)
    for (const c of cls)
      for (const t of [80, 100]) {
        const cap: Cap = { t, side: 'inside', lambda: PIR, overlap: 50 };
        const here = risky.filter((l) => l.cls === c);
        out.push({
          id: `rescue:cap:${c}:${t}`,
          group: `rescue-cap-${c}`,
          element: 'bridges',
          label: `${BRIDGE_LABEL[c]} : capot PIR ${t} mm intérieur aux ${here.length} endroit${here.length > 1 ? 's' : ''} à risque`,
          qty: here.reduce((a, l) => a + l.length, 0),
          unit: 'm',
          priceKey: `cap-${t}`,
          priceLabel: `Capot PIR ${t} mm (par m)`,
          change: (x) => setCapsAt(x, here.map((l) => ({ cls: l.cls, id: l.id, cap }))),
        });
      }
  return out;
}

/** Pose automatique des capots, puis — s'il reste des endroits où aucun capot ne suffit — les autres solutions. */
export function autoCapsRescue(env: Envelope, s0: ThermalStudySettings, lib: ThermalLibrary, opts: { toTarget?: boolean; cache: DetailCache; onProgress?: (f: number) => void }): AutoCapsResult & { rescue?: MouldRescue } {
  const a = autoCaps(env, s0, lib, { toTarget: opts.toTarget, cache: opts.cache });
  if (!a.unresolved.length || s0.locks.bridges) return a;
  const r = rescueMould(env, a.settings, lib, opts.cache, opts.onProgress);
  if (!r.rescue.steps.length) return { ...a, rescue: r.rescue };
  const left = new Set(r.rescue.left.map((l) => l.id));
  return { ...a, settings: r.settings, after: r.result, unresolved: a.unresolved.filter((u) => left.has(u.id)), reached: r.result.Umean !== undefined && r.result.Umean <= r.settings.target.value + 1e-9, rescue: r.rescue };
}

/** Portée d'une variante de paroi (lot 4) : tout le projet, certaines box, certains côtés (une façade = ses côtés). */
export type WallScope = { kind: 'project' } | { kind: 'modules'; ids: string[] } | { kind: 'sides'; ids: string[] };

/**
 * Applique un type de mur à une portée. Projet : le mur de l'étude, plus aucun côté avec son propre mur. Box / côtés :
 * seuls ces côtés prennent le mur ; ce qu'il y a derrière chaque côté est gardé ; le reste de l'étude ne change pas.
 */
export function applyWallScope(s: ThermalStudySettings, wallKey: string, scope: WallScope, facades: Array<{ id: string; moduleId: string }>): ThermalStudySettings {
  if (scope.kind === 'project') return { ...s, wall: wallKey, sides: wallsEverywhere(s.sides) };
  const ids = new Set(scope.kind === 'sides' ? scope.ids : facades.filter((f) => scope.ids.includes(f.moduleId)).map((f) => f.id));
  const sides: NonNullable<ThermalStudySettings['sides']> = { ...(s.sides ?? {}) };
  for (const id of ids) {
    const cur = sides[id] ?? {};
    if (wallKey === s.wall) {
      const { wall: _w, ...rest } = cur;
      void _w;
      if (Object.keys(rest).length) sides[id] = rest;
      else delete sides[id];
    } else sides[id] = { ...cur, wall: wallKey };
  }
  return { ...s, sides: Object.keys(sides).length ? sides : undefined };
}
