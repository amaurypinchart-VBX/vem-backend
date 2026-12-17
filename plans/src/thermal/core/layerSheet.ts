// Fiche des couches (T14) — pour chaque paroi de l'étude (murs, toiture, plancher) : le rôle de chaque couche, la
// couche étanche à l'air, le pare-vapeur qu'il faut (plage de sd calculée : assez fermé pour ne pas condenser, pas
// plus fermé que ce que le séchage supporte, ou hygrovariable), le pare-pluie, la fermeture du dessous du plancher,
// la réserve de séchage, les cas où Glaser ne suffit pas, les produits de la bibliothèque qui conviennent (Soudal /
// Würth…) et les points à contrôler au montage. Chaque conseil est un identifiant + des valeurs : les textes FR / EN
// / DE sont faits par `report/layersI18n.ts` (écran et rapport). Les valeurs calculées le disent (`computed`), les
// règles de l'art aussi. Pur.
import type { ThermalLibrary } from '../library/merge';
import type { MonthCondition, VapourLayer } from './glaser';
import { SD_TIGHT, glaser } from './glaser';
import type { DryingReserve, DynamicReason, VapourRange } from './hygro';
import { DRYING, coldPlane, dryingReserve, dynamicReasons, glaserHygro, sdAt, vapourRange, warmSideShare } from './hygro';
import type { SheetKind, VapourCheck, VapourElement } from './vapour';
import { familyOfKey } from './vapour';
import type { AccessoryRole, ThermalProduct } from './types';

export interface SheetItem {
  id: string;
  level: 'ok' | 'tip' | 'warn';
  /** calculé par l'outil (sinon règle de l'art, à confirmer) */
  computed: boolean;
  p?: Record<string, string | number>;
}

export interface ProductHit {
  key: string;
  brand: string;
  name: string;
  role: AccessoryRole;
  sd?: number;
  /** sd hiver / été d'un hygrovariable */
  sdWinter?: number;
  sdSummer?: number;
  /** convient à la plage calculée ; undefined = valeurs de la fiche à saisir */
  fits?: boolean;
}

export interface SheetLayer {
  name: string;
  /** mm */
  t: number;
  kind: SheetKind;
  sd?: number;
  tight?: boolean;
  hygro?: boolean;
  /** couche étanche à l'air retenue / couche qui contrôle la vapeur */
  airtight?: boolean;
  vapour?: boolean;
}

export interface LayerSheet {
  element: VapourElement;
  name: string;
  layers: SheetLayer[];
  /** indice de la couche qui contrôle la vapeur (côté chaud), −1 = aucune */
  vapourIndex: number;
  range?: VapourRange;
  drying?: DryingReserve | null;
  warmShare?: number;
  dynamic: DynamicReason[];
  items: SheetItem[];
  /** points à contrôler au montage (identifiants traduits par layersI18n) */
  montage: SheetItem[];
  products: { vapour: ProductHit[]; breather: ProductHit[]; tapes: ProductHit[] };
}

/** Fermeture du dessous du plancher (Viewbox) — EN ISO 13370 pour un vide sous plancher fermé par une plinthe. */
export interface UnderfloorSetting {
  /** open = dessous à l'air libre (plinthe ouverte) ; skirt = plinthe fermée avec des ouvertures ; closed = fermé */
  mode: 'open' | 'skirt' | 'closed';
  /** hauteur du dessous du plancher au-dessus du sol (mm) */
  h?: number;
  /** ouvertures de ventilation de la plinthe (m² par m de périmètre) */
  eps?: number;
  /** U de la plinthe (W/m²K) */
  skirtU?: number;
  /** box posée près d'un sol humide (herbe, terre) */
  wetGround?: boolean;
}

export interface SheetContext {
  lib: ThermalLibrary;
  /** clé de matériau / produit de chaque couche (même ordre que `VapourCheck.layers`) */
  months?: MonthCondition[];
  /** le mur a un bardage sur lame d'air ventilée (couches au-delà non comptées dans Glaser) */
  ventedCladding?: boolean;
  underfloor?: UnderfloorSetting;
  /** les joints du PIR alu de la toiture sont scotchés (réponse d'A. Pinchart, 01.12.2026) */
  roofJointsTaped?: boolean;
  /** paroi Viewbox (panneau sandwich des murs, poteaux tubes) */
  viewbox?: boolean;
  /** plancher d'un bâtiment saisi : ce qu'il y a dessous (fermeture du dessous seulement à l'air libre) */
  floorBelow?: 'outside' | 'crawl' | 'ground' | 'unheated';
}

const isIns = (kinds: SheetKind[]) => (k: number) => kinds[k] === 'insulation';

/** sd d'une couche pour l'affichage (hygrovariable : à 50 %). */
const sdOf = (l: VapourLayer) => (l.tight ? SD_TIGHT : l.sdCurve?.length ? sdAt(l.sdCurve, 0.5) : l.sd);

/** Produits de la bibliothèque pour un rôle, avec leur adéquation à la plage calculée. */
function productHits(lib: ThermalLibrary, roles: AccessoryRole[], fit: (p: ThermalProduct) => boolean | undefined): ProductHit[] {
  return [...lib.products.values()]
    .filter((p) => p.accessory && roles.includes(p.accessory.role))
    .map((p) => ({
      key: p.key,
      brand: p.brand,
      name: p.name,
      role: p.accessory!.role,
      sd: p.sd,
      ...(p.sdCurve?.length ? { sdWinter: sdAt(p.sdCurve, 0.4), sdSummer: sdAt(p.sdCurve, 0.8) } : {}),
      fits: fit(p),
    }))
    .sort((a, b) => Number(b.fits === true) - Number(a.fits === true) || a.brand.localeCompare(b.brand) || a.name.localeCompare(b.name));
}

/** Fiche des couches d'une paroi (résultat de `vapourChecks` : couches, rôles, local le plus humide, climat). */
export function layerSheet(v: VapourCheck, ctx: SheetContext): LayerSheet {
  const kinds: SheetKind[] = v.kinds ?? v.layers.map(() => 'board');
  const L = v.layers;
  const insulation = isIns(kinds);
  const firstIns = kinds.indexOf('insulation');
  const rs = { rsi: v.rsi, rse: v.rse };
  const design = { thetaI: v.room.theta, phiI: v.room.rh, thetaE: v.thetaE, phiE: v.phiE };
  const items: SheetItem[] = [];
  const montage: SheetItem[] = [];
  const family = (k: number) => familyOfKey(L[k].key, ctx.lib);

  // ─── couche étanche à l'air : côté chaud de l'isolant principal ───
  const warm = firstIns < 0 ? L.map((_, i) => i) : L.map((_, i) => i).filter((i) => i < firstIns || (kinds[i] === 'insulation' && L[i].tight));
  const airIdx = warm.find((i) => kinds[i] === 'vapour' || kinds[i] === 'panel' || (kinds[i] === 'insulation' && L[i].tight)) ?? warm.filter((i) => kinds[i] === 'board' || kinds[i] === 'finish').pop() ?? -1;
  // ─── couche qui contrôle la vapeur : pare-vapeur s'il y en a un côté chaud, sinon la couche étanche à l'air ───
  const vi = warm.find((i) => kinds[i] === 'vapour') ?? (airIdx >= 0 ? airIdx : warm.length ? warm.reduce((b, i) => ((sdOf(L[i]) ?? 0) > (sdOf(L[b]) ?? 0) ? i : b), warm[0]) : -1);
  const sealed = L.length > 0 && !!L[0].tight && !!L[L.length - 1].tight;
  const panelBoth = kinds.includes('panel') && L.every((l, i) => kinds[i] !== 'panel' || l.tight);

  if (airIdx >= 0) items.push({ id: 'airtight', level: 'ok', computed: false, p: { layer: L[airIdx].name } });
  else items.push({ id: 'airtight-none', level: 'warn', computed: false });

  const missing = L.filter((l) => !l.tight && l.sd === undefined && !l.sdCurve?.length).map((l) => l.name);
  let range: VapourRange | undefined;
  let drying: DryingReserve | null | undefined;
  if (missing.length) items.push({ id: 'vapour-missing', level: 'warn', computed: true, p: { names: missing.join(', ') } });
  else if (sealed || (panelBoth && v.element === 'wall' && L.every((_, i) => kinds[i] === 'panel' || kinds[i] === 'finish'))) {
    items.push({ id: 'sealed', level: 'ok', computed: true, p: { layer: L[0].name } });
  } else if (vi >= 0) {
    range = vapourRange(L, vi, { rs, design, months: ctx.months, element: v.element, isInsulation: insulation });
    const cur = L[vi];
    const p = {
      layer: cur.name,
      ...(range.sdMin !== undefined ? { sdMin: range.sdMin } : {}),
      ...(range.sdMax !== undefined ? { sdMax: range.sdMax } : {}),
      ...(range.sdSummerMax !== undefined ? { sdSummerMax: range.sdSummerMax } : {}),
      ...(range.current !== undefined ? { current: range.current } : {}),
    };
    if (range.advice === 'none-needed') items.push({ id: 'vapour-none-needed', level: 'ok', computed: true, p });
    else if (range.advice === 'range') items.push({ id: 'vapour-range', level: range.currentOk ? 'ok' : 'tip', computed: true, p });
    else if (range.advice === 'hygrovariable') items.push({ id: 'vapour-hygro', level: 'tip', computed: true, p });
    else if (range.advice === 'tight-both') items.push({ id: 'vapour-tight-both', level: range.currentOk ? 'ok' : 'warn', computed: true, p });
    else if (range.advice === 'open-outside') items.push({ id: 'vapour-open-outside', level: 'warn', computed: true, p });
    if (range.current !== undefined && range.advice !== 'none-needed' && range.advice !== 'tight-both')
      items.push({ id: range.currentOk ? 'vapour-current-ok' : 'vapour-current-ko', level: range.currentOk ? 'ok' : 'warn', computed: true, p });
    if (range.ratio !== undefined && Number.isFinite(range.ratio) && range.advice !== 'tight-both') items.push({ id: 'ratio', level: range.ratio >= 5 ? 'ok' : 'tip', computed: true, p: { ratio: range.ratio } });
    // lot 6 : une plage de sd n'est jamais une prescription de produit — valeurs typiques, produit pas encore choisi
    if (range.advice === 'range' || range.advice === 'hygrovariable' || range.advice === 'none-needed') {
      const typical = L.filter((l) => l.suggested).map((l) => l.name);
      const chosen = !!cur.key && ctx.lib.products.has(cur.key) && ctx.lib.products.get(cur.key)?.status === 'known';
      items.push({ id: 'vapour-provisional', level: 'tip', computed: false, p: { ...(typical.length ? { typical: typical.join(', ') } : {}), ...(chosen ? {} : { generic: cur.name }) } });
    }
  }
  // lot 6 : limites de la méthode, chaque fois qu'un calcul de Glaser a été fait
  if (!missing.length) items.push({ id: 'method-limits', level: 'tip', computed: false });
  if (!missing.length) {
    drying = dryingReserve(L, rs, v.element, insulation);
    if (drying && !sealed) items.push({ id: drying.sealed ? 'drying-sealed' : 'drying', level: drying.sealed ? 'tip' : drying.ok ? 'ok' : 'warn', computed: true, p: { reserve: drying.reserve, target: drying.target } });
  }
  // règle des ⅔ – ⅓ : un pare-vapeur posé dans l'isolant (vide technique isolé) garde au plus ⅓ de R côté chaud
  let warmShare: number | undefined;
  if (vi > 0 && kinds[vi] === 'vapour' && L.slice(0, vi).some((_, i) => kinds[i] === 'insulation')) {
    warmShare = warmSideShare(L, vi);
    items.push({ id: 'warm-share', level: warmShare <= 1 / 3 + 1e-9 ? 'ok' : 'warn', computed: true, p: { share: warmShare } });
  }

  // ─── pare-pluie ───
  const hasBreather = kinds.includes('breather');
  if (v.element === 'wall' && ctx.ventedCladding && !hasBreather && !panelBoth) items.push({ id: 'breather-add', level: 'tip', computed: false });
  if (hasBreather) {
    const bi = kinds.indexOf('breather');
    const sdB = sdOf(L[bi]);
    items.push({ id: sdB === undefined ? 'breather-sd-missing' : sdB <= 0.3 ? 'breather-ok' : 'breather-tight', level: sdB === undefined ? 'warn' : sdB <= 0.3 ? 'ok' : 'warn', computed: sdB !== undefined, p: { sd: sdB ?? '', layer: L[bi].name } });
  }

  // ─── plancher : fermeture du dessous ───
  if (v.element === 'floor' && (ctx.floorBelow ?? 'outside') === 'outside') {
    const uf = ctx.underfloor ?? { mode: 'open' };
    // plus grand sd d'une couche ajoutée sous le plancher qui ne fait pas condenser (calculé)
    const STEPS = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 1000];
    const extra = (sd: number): VapourLayer => ({ name: 'fermeture du dessous', d: 1, R: 0, sd });
    let sdBelow: number | undefined;
    for (const sd of STEPS) {
      const r = glaserHygro([...L, extra(sd)], { ...design, ...rs }).result;
      if (!r.planes.length && !r.missing.length) sdBelow = sd;
    }
    const tightOk = !glaser([...L, { name: 'tôle', d: 1, R: 0, tight: true }], { ...design, ...rs }).planes.length;
    items.push({ id: 'floor-close', level: 'tip', computed: true, p: { sdBelow: tightOk ? 'tight' : (sdBelow ?? 0) } });
    if (uf.mode === 'open') items.push({ id: 'floor-open', level: 'tip', computed: false });
    if (uf.wetGround) items.push({ id: 'ground-sheet', level: 'tip', computed: false });
    montage.push({ id: 'm-floor-underside', level: 'tip', computed: false, p: { sdBelow: tightOk ? 'tight' : (sdBelow ?? 0) } });
    if (uf.wetGround) montage.push({ id: 'm-ground-sheet', level: 'tip', computed: false });
    montage.push({ id: 'm-floor-joints', level: 'tip', computed: false });
  }

  // ─── cas où Glaser ne suffit pas ───
  const dynamic = dynamicReasons(L, { isInsulation: insulation, family, element: v.element, rhInside: v.room.rh });
  for (const d of dynamic) items.push({ id: `dynamic-${d}`, level: d === 'humid-room' || d === 'hygrovariable' ? 'tip' : 'warn', computed: false });

  // ─── points de montage ───
  if (airIdx >= 0) {
    const al = L[airIdx];
    if (kinds[airIdx] === 'insulation' && al.tight) montage.push({ id: 'm-alu-joints', level: ctx.roofJointsTaped ? 'ok' : 'tip', computed: false, p: { layer: al.name } });
    else if (kinds[airIdx] === 'panel') montage.push({ id: 'm-panel-joints', level: 'tip', computed: false, p: { layer: al.name } });
    else if (v.element !== 'floor') montage.push({ id: 'm-airtight-joints', level: 'tip', computed: false, p: { layer: al.name } });
  }
  montage.push({ id: 'm-penetrations', level: 'tip', computed: false });
  if (v.element === 'roof') montage.push({ id: 'm-dry-before-close', level: 'tip', computed: false });
  if (v.element === 'roof' && L.some((l) => l.tight) && kinds.includes('panel')) montage.push({ id: 'm-ceiling-not-airtight', level: 'tip', computed: false });
  if (v.element === 'wall' && ctx.viewbox && panelBoth) montage.push({ id: 'm-post-ends', level: 'tip', computed: false });

  // ─── produits (bibliothèque : Soudal, Würth…) ───
  const r = range;
  const vapourProducts = productHits(ctx.lib, ['vapour', 'hygrovariable', 'liquid-membrane'], (p) => {
    if (!r || r.advice === 'missing') return undefined;
    if (r.advice === 'tight-both') return p.sd !== undefined ? p.sd >= 1000 : undefined;
    if (p.sdCurve?.length) {
      const w = sdAt(p.sdCurve, 0.4);
      const s = sdAt(p.sdCurve, 0.8);
      return r.sdMin !== undefined && w >= r.sdMin && (r.sdMax === undefined || s <= Math.max(r.sdMax, r.sdSummerMax ?? 0));
    }
    if (p.sd === undefined) return undefined;
    if (r.advice === 'hygrovariable') return false;
    return r.sdMin !== undefined && p.sd >= r.sdMin && (r.sdMax === undefined || p.sd <= r.sdMax);
  });
  const breatherProducts = productHits(ctx.lib, ['breather'], (p) => (p.sd === undefined ? undefined : p.sd <= 0.3));
  const tapeRoles: AccessoryRole[] = airIdx >= 0 && kinds[airIdx] === 'insulation' && L[airIdx].tight ? ['alu-tape', 'foam'] : ['airtight-tape', 'sealant', 'liquid-membrane', 'foam', 'joint-tape'];
  const tapes = productHits(ctx.lib, tapeRoles, () => undefined);

  const layers: SheetLayer[] = L.map((l, i) => ({
    name: l.name,
    t: l.d,
    kind: kinds[i],
    sd: sdOf(l),
    ...(l.tight ? { tight: true } : {}),
    ...(l.sdCurve?.length ? { hygro: true } : {}),
    ...(i === airIdx ? { airtight: true } : {}),
    ...(i === vi ? { vapour: true } : {}),
  }));
  return { element: v.element, name: v.name, layers, vapourIndex: vi, range, drying, warmShare, dynamic, items, montage, products: { vapour: vapourProducts, breather: breatherProducts, tapes } };
}

/** Plan humide de la réserve de séchage (pour les textes). */
export const dryingPlane = coldPlane;
export { DRYING };

// ─── quantités de mise en œuvre (Viewbox) ───────────────────────────────────────────────────────────────────────

export interface MontageRow {
  id: 'roof-joints' | 'post-joints' | 'roof-edge-joint' | 'floor-edge-joint' | 'door-joints' | 'floor-board-joints';
  /** m de joint à fermer */
  m: number;
  /** détail du métré (texte FR, chiffres) */
  detail: string;
  product?: string;
  /** unités du produit (rouleaux, cartouches) si son conditionnement est connu */
  units?: number;
  unit?: 'roll' | 'cartridge';
}

export interface MontageSettings {
  /** longueur des plaques de PIR de toiture (mm) — joints transversaux */
  roofBoard?: number;
  /** plaques du plancher (mm) — joints du multiplex quand il fait l'étanchéité à l'air */
  floorBoard?: [number, number];
  /** produit choisi par ligne */
  products?: Partial<Record<MontageRow['id'], string>>;
  /** section du cordon de mastic (mm²), défaut 10 × 10 */
  bead?: number;
}

const f1 = (v: number) => (Math.round(v * 10) / 10).toLocaleString('fr-FR').replace(/ /g, ' ');

/**
 * Mètres de joints à fermer (étanchéité à l'air) d'après l'enveloppe Viewbox : joints du PIR de toiture (deux par gîte
 * + joints transversaux + pourtour), joints intérieurs aux poteaux de jonction, rive haute, rive basse, pose des
 * portes, joints du multiplex. + 10 % de chutes pour les rouleaux.
 */
export function montageRows(
  env: { totals: Record<string, number>; lengths: Partial<Record<string, number>> },
  build: { roof: { joist: { spacing: number } } },
  m: MontageSettings,
  lib: ThermalLibrary,
): MontageRow[] {
  const out: MontageRow[] = [];
  const Ar = env.totals.roof ?? 0;
  const sp = build.roof.joist.spacing / 1000;
  const L = (m.roofBoard ?? 2400) / 1000;
  const L1 = (k: string) => env.lengths[k] ?? 0;
  if (Ar > 0) {
    const along = (2 * Ar) / sp;
    const cross = Ar / L;
    const perim = L1('roof-edge') + 2 * L1('roof-junction');
    out.push({ id: 'roof-joints', m: along + cross + perim, detail: `2 × ${f1(Ar)} m² / ${f1(sp)} m (le long des gîtes) + ${f1(Ar)} / ${f1(L)} m (joints transversaux) + ${f1(perim)} m (pourtour)` });
  }
  if (L1('box-junction') > 0) out.push({ id: 'post-joints', m: L1('box-junction'), detail: `${f1(L1('box-junction'))} m de poteaux de jonction (joint intérieur)` });
  if (L1('roof-edge') > 0) out.push({ id: 'roof-edge-joint', m: L1('roof-edge'), detail: `${f1(L1('roof-edge'))} m de rive haute (mur / plafond)` });
  if (L1('floor-edge') > 0) out.push({ id: 'floor-edge-joint', m: L1('floor-edge'), detail: `${f1(L1('floor-edge'))} m de rive basse (mur / plancher)` });
  if (L1('door-install') > 0) out.push({ id: 'door-joints', m: L1('door-install'), detail: `${f1(L1('door-install'))} m de pourtour de portes` });
  const Af = env.totals.floor ?? 0;
  if (Af > 0) {
    const [a, b] = m.floorBoard ?? [1250, 2500];
    const per = 1 / (a / 1000) + 1 / (b / 1000);
    out.push({ id: 'floor-board-joints', m: Af * per, detail: `${f1(Af)} m² × (1 / ${f1(a / 1000)} + 1 / ${f1(b / 1000)}) m/m² (plaques ${a} × ${b} mm)` });
  }
  for (const r of out) {
    const key = m.products?.[r.id];
    const p = key ? lib.products.get(key) : undefined;
    if (!p?.accessory) continue;
    r.product = key;
    if (p.accessory.roll) {
      r.units = Math.ceil((r.m * 1.1) / p.accessory.roll);
      r.unit = 'roll';
    } else if (p.accessory.yieldM) {
      r.units = Math.ceil(r.m / p.accessory.yieldM);
      r.unit = 'cartridge';
    } else if (p.accessory.volume) {
      const ml = (r.m * (m.bead ?? 100)) / 1000; // mm² × m = ml
      r.units = Math.ceil(ml / p.accessory.volume);
      r.unit = 'cartridge';
    }
  }
  return out;
}

/** Profondeur des conditions de séchage, pour le rapport (texte FR de la source). */
export const DRYING_SOURCE = DRYING.source;
