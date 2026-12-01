// Conseils sur une paroi composée (« 🧱 Composer une paroi ») — A. Pinchart 01.12.2026 : « que le logiciel me dise :
// là ce serait mieux 50 mm de plus, ou il faut mettre un pare-vapeur si tu utilises ça ». Chaque conseil est calculé
// par l'outil (U en 2D avec les montants, Glaser), jamais inventé : épaisseur d'isolant qui atteint l'objectif de
// l'enveloppe, pare-vapeur nécessaire et son sd minimum, panneau extérieur trop fermé à la vapeur, montants acier,
// vide technique isolé. Les règles de l'art non calculées sont signalées comme telles. Pur (Worker et tests).
import type { Construction } from './types';
import type { ThermalLibrary } from '../library/merge';
import { materialLookup } from '../library/merge';
import type { ViewboxBuild } from './presets';
import { wallPeriod } from './presets';
import { buildWithWall } from './wallDraw';
import { computeDetail } from './detail';
import { computeConstruction } from './layers';
import type { RecipeLayer, WallRecipe } from './wallRecipe';
import { framedIndex, recipeLayers, wallFromRecipe } from './wallRecipe';
import { vapourChecks, vapourElements } from './vapour';
import type { Climate } from './zones';

export interface WallAdvice {
  id: string;
  level: 'ok' | 'tip' | 'warn';
  title: string;
  detail?: string;
  /** composition proposée (« Appliquer ») */
  recipe?: WallRecipe;
  /** calculé : règle de l'art non calculée = false */
  computed: boolean;
}

/** Ce que l'étude donne pour situer la paroi (bilan actuel). */
export interface WallAdviceContext {
  build: ViewboxBuild;
  lib: ThermalLibrary;
  /** objectif U moyen de l'enveloppe */
  target: number;
  /** bilan actuel : H_T, U moyen, H et U des murs */
  H?: number;
  Umean?: number;
  Hwall?: number;
  Uwall?: number;
  room: { theta: number; rh: number; label?: string; use?: string };
  climate: Climate;
}

const f = (v: number, d = 2) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/ /g, ' ');
const mm = (v: number) => (Math.round(v * 10) / 10).toLocaleString('fr-FR').replace(/ /g, ' ');

const withC = (lib: ThermalLibrary, c: Construction): ThermalLibrary => ({ ...lib, constructions: new Map(lib.constructions).set(c.key, c) });

/** U d'une composition (2D avec les montants, sinon 1D). */
export function recipeU(r: WallRecipe, ctx: Pick<WallAdviceContext, 'build' | 'lib'>, cache?: Map<string, number | undefined>): number | undefined {
  const c = wallFromRecipe(r);
  if (cache?.has(c.key)) return cache.get(c.key);
  const lib = withC(ctx.lib, c);
  let U: number | undefined;
  if (c.framing) {
    try {
      const d = computeDetail(wallPeriod(buildWithWall(ctx.build, c, lib)), materialLookup(lib), { skipCondensation: true });
      U = d.quality === 'incomplete' ? undefined : d.Ueq;
    } catch {
      U = undefined;
    }
  } else U = computeConstruction(c, lib).U;
  cache?.set(c.key, U);
  return U;
}

/** Glaser de la paroi seule pour le local et le climat de l'étude. */
export function recipeVapour(r: WallRecipe, ctx: Pick<WallAdviceContext, 'build' | 'lib' | 'room' | 'climate'>) {
  const c = wallFromRecipe(r);
  const lib = withC(ctx.lib, c);
  const el = vapourElements({ construction: c }, ctx.build, lib).filter((e) => e.element === 'wall');
  return vapourChecks(el, [{ theta: ctx.room.theta, rh: ctx.room.rh, label: ctx.room.label ?? 'local' }], ctx.climate)[0];
}

/** La paroi a-t-elle un problème de vapeur (calcul) : donnée manquante, condensation qui ne sèche pas, ou condensation sans climat mensuel. */
function vapourState(v: ReturnType<typeof recipeVapour> | undefined): 'missing' | 'bad' | 'ok' {
  if (!v) return 'ok';
  if (v.result.missing.length) return 'missing';
  if (v.monthly) return v.monthly.none || v.monthly.dries ? 'ok' : 'bad';
  return v.result.planes.length ? 'bad' : 'ok';
}

const SD_LADDER = [0.5, 1, 2, 5, 10, 20, 50, 100];

const setLayers = (r: WallRecipe, layers: RecipeLayer[]): WallRecipe => ({ ...r, layers });

/** Conseils calculés pour une composition. */
export function wallAdvice(r0: WallRecipe, ctx: WallAdviceContext, insName: (key: string) => string = (k) => k): WallAdvice[] {
  const r: WallRecipe = { ...r0, layers: recipeLayers(r0) };
  const L = r.layers as RecipeLayer[];
  const out: WallAdvice[] = [];
  const cache = new Map<string, number | undefined>();
  const U0 = recipeU(r, ctx, cache);
  if (U0 === undefined) return [{ id: 'u-missing', level: 'warn', title: 'U pas calculable : une couche n’a pas de λ (matériau à compléter)', computed: true }];

  // ─── épaisseur pour l'objectif de l'enveloppe ───
  const ok = ctx.H !== undefined && ctx.Umean !== undefined && ctx.Hwall !== undefined && ctx.Uwall !== undefined && ctx.Uwall > 0 && ctx.Umean > 0;
  if (ok) {
    const Atot = (ctx.H as number) / (ctx.Umean as number);
    const Aw = (ctx.Hwall as number) / (ctx.Uwall as number);
    const rest = (ctx.H as number) - (ctx.Hwall as number);
    const Umean1 = (rest + U0 * Aw) / Atot;
    const needU = (ctx.target * Atot - rest) / Aw;
    out.push({
      id: 'effect',
      level: 'ok',
      title: `Avec cette paroi : U = ${f(U0, 3)} W/m²K — U moyen de l’enveloppe ≈ ${f(Umean1, 3)} (objectif ${f(ctx.target)}, actuel ${f(ctx.Umean as number, 3)})`,
      detail: 'Estimation : murs remplacés partout, ponts thermiques des jonctions non recalculés ici (« Essayer sur l’étude » recalcule tout).',
      computed: true,
    });
    const ii = framedIndex(L) >= 0 ? framedIndex(L) : L.reduce((b, l, i) => (l.kind === 'insulation' && (b < 0 || l.t > L[b].t) ? i : b), -1);
    if (needU <= 0)
      out.push({ id: 'target-impossible', level: 'warn', title: 'L’objectif ne peut pas être atteint avec les seuls murs : toiture, plancher, portes et ponts thermiques dépassent déjà l’objectif à eux seuls', detail: 'Voir l’étape 5 « Solutions ».', computed: true });
    else if (U0 <= needU + 1e-9) out.push({ id: 'target-ok', level: 'ok', title: `Suffisant pour l’objectif : U ≤ ${f(needU, 3)} W/m²K nécessaire pour les murs`, computed: true });
    else if (ii >= 0) {
      let found: { add: number; U: number } | null = null;
      for (let add = 20; add <= 200; add += 20) {
        const L2 = L.map((l, k) => (k === ii ? { ...l, t: l.t + add } : l));
        const U = recipeU(setLayers(r, L2), ctx, cache);
        if (U !== undefined && U <= needU + 1e-9) {
          found = { add, U };
          break;
        }
      }
      const ins = L[ii];
      const name = ins.material ? insName(ins.material) : 'isolant';
      if (found)
        out.push({
          id: 'thicker',
          level: 'tip',
          title: `Mettre ${mm(ins.t + found.add)} mm de ${name.toLowerCase()} au lieu de ${mm(ins.t)} (+${found.add} mm) : U ${f(U0, 3)} → ${f(found.U, 3)} W/m²K, l’objectif est atteint`,
          detail: `Il faut U ≤ ${f(needU, 3)} W/m²K pour les murs.${framedIndex(L) === ii ? ' Les montants suivent l’épaisseur.' : ''}`,
          recipe: setLayers(r, L.map((l, k) => (k === ii ? { ...l, t: l.t + found.add } : l))),
          computed: true,
        });
      else {
        const L2 = L.map((l, k) => (k === ii ? { ...l, t: l.t + 200 } : l));
        const U = recipeU(setLayers(r, L2), ctx, cache);
        out.push({ id: 'thicker-not-enough', level: 'warn', title: `Même +200 mm d’isolant ne suffisent pas (U ${f(U ?? NaN, 3)} ; il faudrait ≤ ${f(needU, 3)}) : le reste de l’enveloppe pèse trop`, detail: 'Voir l’étape 5 « Solutions » (toiture, plancher, ponts thermiques).', computed: true });
      }
    }
  }

  // ─── vide technique : l'isoler ───
  const ai = L.findIndex((l) => l.kind === 'air' && l.t >= 20);
  const insMat = L.find((l) => l.kind === 'insulation')?.material ?? 'LAINE-ROCHE-035';
  if (ai >= 0) {
    const L2 = L.map((l, k) => (k === ai ? { kind: 'insulation' as const, material: insMat, t: l.t } : l));
    const U = recipeU(setLayers(r, L2), ctx, cache);
    if (U !== undefined && U < U0 - 0.005)
      out.push({ id: 'fill-void', level: 'tip', title: `Isoler le vide technique de ${mm(L[ai].t)} mm (${insName(insMat).toLowerCase()}) : U ${f(U0, 3)} → ${f(U, 3)} W/m²K`, detail: 'Les gaines passent alors dans l’isolant, côté chaud du pare-vapeur — le pare-vapeur reste intact.', recipe: setLayers(r, L2), computed: true });
  }

  // ─── montants acier ───
  if (r.system === 'steel' && framedIndex(L) >= 0) {
    const Ut = recipeU({ ...r, system: 'timber', stud: { width: 60, depth: r.stud.depth } }, ctx, cache);
    if (Ut !== undefined && Ut < U0 - 0.005)
      out.push({ id: 'steel-studs', level: 'tip', title: `Montants acier : U ${f(U0, 3)} ; avec des montants bois 60 mm : U ${f(Ut, 3)} W/m²K (pont thermique de l’acier)`, recipe: { ...r, system: 'timber', stud: { width: 60, depth: r.stud.depth } }, computed: true });
  }

  // ─── vapeur (Glaser, local le plus humide et climat de l'étude) ───
  const v = recipeVapour(r, ctx);
  const st = vapourState(v);
  if (st === 'missing') {
    const miss = v.layers.filter((l) => !l.tight && l.sd === undefined);
    const others = miss.length === 1;
    const vi = L.findIndex((l) => l.kind === 'vapour' && l.sd === undefined);
    if (others && vi >= 0) {
      const need = SD_LADDER.find((sd) => vapourState(recipeVapour(setLayers(r, L.map((l, k) => (k === vi ? { ...l, sd } : l))), ctx)) === 'ok');
      out.push({ id: 'vapour-sd', level: 'warn', title: `Donner le sd du pare-vapeur (fiche du produit)${need !== undefined ? ` — il faut au moins sd ≥ ${f(need, need < 1 ? 1 : 0)} m pour qu’il n’y ait pas de condensation` : ''}`, computed: true });
    } else out.push({ id: 'vapour-missing', level: 'warn', title: `Résistance à la vapeur à saisir (fiche du produit) : ${miss.map((l) => l.name).join(', ')}`, detail: 'Sans elle, la condensation dans la paroi n’est pas calculée.', computed: true });
  } else if (st === 'bad') {
    const where = v.result.planes[0]?.name ?? v.monthly?.maxPlane ?? '';
    out.push({ id: 'condensation', level: 'warn', title: `Condensation dans la paroi${where ? ` (${where})` : ''}${v.monthly ? ` — ${v.monthly.dries ? 'sèche dans l’année' : `${f(v.monthly.left, 0)} g/m² restent après un an`}` : ' aux conditions de calcul'}`, computed: true });
    // remède 1 : pare-vapeur côté intérieur (ajouté s'il n'y en a pas), sd minimum qui suffit
    const vi = L.findIndex((l) => l.kind === 'vapour');
    const firstIns = L.findIndex((l) => l.kind === 'insulation');
    for (const sd of SD_LADDER) {
      const L2 = vi >= 0 ? L.map((l, k) => (k === vi ? { ...l, sd: Math.max(sd, l.sd ?? 0) } : l)) : [...L.slice(0, Math.max(0, firstIns)), { kind: 'vapour' as const, material: 'PARE-VAPEUR', t: 0.2, sd }, ...L.slice(Math.max(0, firstIns))];
      if (vapourState(recipeVapour(setLayers(r, L2), ctx)) === 'ok') {
        out.push({ id: 'add-vapour', level: 'tip', title: vi >= 0 ? `Pare-vapeur plus fermé : sd ≥ ${f(sd, sd < 1 ? 1 : 0)} m (au lieu de ${f(L[vi].sd ?? 0, 1)} m) — plus de condensation` : `Ajouter un pare-vapeur côté intérieur de l’isolant, sd ≥ ${f(sd, sd < 1 ? 1 : 0)} m — plus de condensation`, detail: 'Valeur minimale calculée : choisir un produit dont la fiche donne au moins ce sd, puis saisir le sd de la fiche.', recipe: setLayers(r, L2), computed: true });
        break;
      }
    }
    // remède 2 : panneau extérieur fermé à la vapeur → panneau ouvert (fibre de bois)
    const vent = L.findIndex((l) => l.kind === 'vented');
    const outer = (vent >= 0 ? L.slice(0, vent) : L).map((l, k) => ({ l, k })).filter((x) => x.l.kind === 'board').pop();
    if (outer && outer.k > (firstIns >= 0 ? firstIns : -1)) {
      const L2 = L.map((l, k) => (k === outer.k ? { kind: 'insulation' as const, material: 'FIBRE-BOIS-040', t: Math.max(l.t, 35) } : l));
      if (vapourState(recipeVapour(setLayers(r, L2), ctx)) === 'ok')
        out.push({ id: 'open-outer', level: 'tip', title: `Côté extérieur, remplacer ${insName(outer.l.material ?? '').toLowerCase()} par un panneau ouvert à la diffusion (fibre de bois ${mm(Math.max(outer.l.t, 35))} mm) — plus de condensation`, detail: 'Un panneau fermé côté froid retient la vapeur qui traverse l’isolant.', recipe: setLayers(r, L2), computed: true });
    }
  } else out.push({ id: 'vapour-ok', level: 'ok', title: `Pas de condensation dans la paroi (Glaser, ${ctx.room.label ?? 'local'} ${f(ctx.room.theta, 0)} °C / ${f(ctx.room.rh * 100, 0)} %${v?.monthly ? ', mois par mois' : ''})`, computed: true });

  // ─── pare-vapeur du mauvais côté (repère simple) ───
  const vi = L.findIndex((l) => l.kind === 'vapour');
  const mainIns = framedIndex(L);
  if (vi >= 0 && mainIns >= 0 && vi > mainIns) out.push({ id: 'vapour-side', level: 'warn', title: 'Le pare-vapeur est côté extérieur de l’isolant : il doit être côté chaud (intérieur)', computed: false });

  // ─── règle de l'art (non calculée) : pare-pluie derrière un bardage ventilé ───
  const vent = L.findIndex((l) => l.kind === 'vented');
  if (vent > 0 && !L.some((l) => l.kind === 'breather')) {
    const before = L[vent - 1];
    const m = before.material ? ctx.lib.materials.get(before.material) : undefined;
    if (before.kind === 'insulation' && (m?.mu ?? 99) <= 2)
      out.push({ id: 'breather', level: 'tip', title: 'Pare-pluie conseillé devant la laine, derrière le bardage ventilé (protège l’isolant du vent et de l’eau)', detail: 'Règle de l’art, pas un calcul.', computed: false });
  }
  return out;
}
