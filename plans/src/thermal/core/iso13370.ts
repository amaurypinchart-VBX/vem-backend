// Transmission de chaleur par le sol — EN ISO 13370:2017 (T15). Fonctions pures.
// Formules saisies sans relecture du texte de la norme (pas d'accès au texte dans la session) : chaque enregistrement
// le dit (« à vérifier sur le texte »). Unités : m, m², W/(m·K), m²K/W.
// - Dalle sur terre-plein (§ 9.1) : B' = A / (0,5 P) ; dt = w + λ (Rsi + Rf + Rse) ;
//   dt < B' : U = 2λ / (π B' + dt) · ln(π B' / dt + 1) ; dt ≥ B' : U = λ / (0,457 B' + dt).
// - Plancher sur vide sanitaire / sur pieds avec plinthe (§ 9.3) : 1/U = 1/Uf + 1/(Ug + Ux) ;
//   Uf = 1 / (Rsi + Rf + Rsi) (air calme sous le plancher) ; Ug comme une dalle avec dg = w + λ (Rsi + Rg + Rse) ;
//   Ux = 2 h Uw / B' + 1450 ε v fw / B' (ε = ouvertures de ventilation par m de périmètre, v = vent à 10 m,
//   fw = 0,02 abrité / 0,05 moyen / 0,10 exposé).
// - Plancher sur l'air extérieur (comparaison) : U = 1 / (Rsi + Rf + Rse).
import type { CalcRecord } from './records';
import { num } from './records';

/** λ du sol (W/mK) : argile / limon, sable / gravier, roche homogène (valeurs courantes d'EN ISO 13370 — à vérifier sur le texte). */
export const GROUND_LAMBDA = { clay: 1.5, sand: 2.0, rock: 3.5 } as const;
export const GROUND_LAMBDA_DEFAULT = 2.0;
/** Facteur d'abri au vent du vide sanitaire. */
export const WIND_SHIELDING = { sheltered: 0.02, average: 0.05, exposed: 0.1 } as const;

const CLAUSE = 'EN ISO 13370:2017';
const VERIFY = 'formule saisie sans relecture du texte — à vérifier sur le texte';
const RSI_DOWN = 0.17;
const RSE = 0.04;

export interface SlabInput {
  /** aire du plancher (m²) */
  area: number;
  /** périmètre exposé (m) : murs donnant sur l'extérieur ou un local non chauffé */
  perimeter: number;
  /** épaisseur totale des murs (m) */
  wallThickness: number;
  /** résistance des couches du plancher sans résistances superficielles (m²K/W) */
  Rf: number;
  lambdaGround?: number;
  Rsi?: number;
  Rse?: number;
}

export interface SlabResult {
  /** dimension caractéristique B' (m) */
  Bp: number;
  /** épaisseur équivalente (m) */
  dt: number;
  U: number;
  branch: 'dt<B' | 'dt>=B';
  record: CalcRecord;
}

/** Dimension caractéristique B' = A / (0,5 P) (un plancher sans périmètre exposé n'a pas de pertes par le sol). */
export function characteristic(area: number, perimeter: number): number {
  return perimeter > 0 ? area / (0.5 * perimeter) : Infinity;
}

/** U d'une dalle de dimension caractéristique B' et d'épaisseur équivalente dt (formules 9.1). */
function slabU(lambda: number, Bp: number, dt: number): { U: number; branch: SlabResult['branch'] } {
  if (!Number.isFinite(Bp)) return { U: 0, branch: 'dt>=B' };
  if (dt < Bp) return { U: ((2 * lambda) / (Math.PI * Bp + dt)) * Math.log((Math.PI * Bp) / dt + 1), branch: 'dt<B' };
  return { U: lambda / (0.457 * Bp + dt), branch: 'dt>=B' };
}

/** Dalle sur terre-plein. */
export function slabOnGround(inp: SlabInput): SlabResult {
  const lambda = inp.lambdaGround ?? GROUND_LAMBDA_DEFAULT;
  const rsi = inp.Rsi ?? RSI_DOWN;
  const rse = inp.Rse ?? RSE;
  const Bp = characteristic(inp.area, inp.perimeter);
  const dt = inp.wallThickness + lambda * (rsi + inp.Rf + rse);
  const { U, branch } = slabU(lambda, Bp, dt);
  const formula = branch === 'dt<B' ? "U = 2λ / (π B' + dt) · ln(π B' / dt + 1)" : "U = λ / (0,457 B' + dt)";
  return {
    Bp,
    dt,
    U,
    branch,
    record: {
      key: 'thermal.iso13370.slab',
      title: 'Plancher sur terre-plein',
      clause: `${CLAUSE} § 9.1 (${VERIFY})`,
      formula: `B' = A / (0,5 P) ; dt = w + λ (Rsi + Rf + Rse) ; ${formula}`,
      withValues: `B' = ${num(inp.area, 2)} / (0,5 × ${num(inp.perimeter, 2)}) = ${num(Bp, 3)} m ; dt = ${num(inp.wallThickness, 3)} + ${num(lambda, 2)} × (${num(rsi, 2)} + ${num(inp.Rf, 3)} + ${num(rse, 2)}) = ${num(dt, 3)} m ; U = ${num(U, 3)} W/m²K`,
      result: U,
    },
  };
}

export interface SuspendedInput {
  area: number;
  perimeter: number;
  wallThickness: number;
  /** résistance des couches du plancher (sans Rsi / Rse) */
  Rf: number;
  /** hauteur du dessus du plancher au-dessus du sol extérieur (m) */
  h: number;
  /** U des murs du vide sanitaire / de la plinthe (W/m²K) */
  Uw: number;
  /** aire des ouvertures de ventilation par m de périmètre (m²/m) */
  eps: number;
  /** vent moyen à 10 m (m/s), défaut 4 */
  v?: number;
  /** facteur d'abri, défaut 0,05 (moyen) */
  fw?: number;
  lambdaGround?: number;
  /** isolant posé sur le sol du vide sanitaire (m²K/W), défaut 0 */
  Rg?: number;
}

export interface SuspendedResult {
  Bp: number;
  Uf: number;
  Ug: number;
  Ux: number;
  U: number;
  records: CalcRecord[];
}

/** Plancher sur vide sanitaire ventilé (ou sur pieds fermé par une plinthe percée). */
export function suspendedFloor(inp: SuspendedInput): SuspendedResult {
  const lambda = inp.lambdaGround ?? GROUND_LAMBDA_DEFAULT;
  const v = inp.v ?? 4;
  const fw = inp.fw ?? WIND_SHIELDING.average;
  const Rg = inp.Rg ?? 0;
  const Bp = characteristic(inp.area, inp.perimeter);
  const Uf = 1 / (RSI_DOWN + inp.Rf + RSI_DOWN);
  const dg = inp.wallThickness + lambda * (RSI_DOWN + Rg + RSE);
  const Ug = slabU(lambda, Bp, dg).U;
  const Ux = Number.isFinite(Bp) ? (2 * inp.h * inp.Uw) / Bp + (1450 * inp.eps * v * fw) / Bp : 0;
  const U = Ug + Ux > 0 ? 1 / (1 / Uf + 1 / (Ug + Ux)) : 0;
  return {
    Bp,
    Uf,
    Ug,
    Ux,
    U,
    records: [
      {
        key: 'thermal.iso13370.suspended',
        title: 'Plancher sur vide sanitaire ventilé',
        clause: `${CLAUSE} § 9.3 (${VERIFY})`,
        formula: "1/U = 1/Uf + 1/(Ug + Ux) ; Uf = 1/(Rsi + Rf + Rsi) ; Ux = 2 h Uw / B' + 1450 ε v fw / B'",
        withValues: `B' = ${num(Bp, 3)} m ; Uf = 1/(${num(RSI_DOWN, 2)} + ${num(inp.Rf, 3)} + ${num(RSI_DOWN, 2)}) = ${num(Uf, 3)} ; Ug = ${num(Ug, 3)} (dg = ${num(dg, 3)} m) ; Ux = 2 × ${num(inp.h, 2)} × ${num(inp.Uw, 2)} / ${num(Bp, 3)} + 1450 × ${num(inp.eps, 4)} × ${num(v, 1)} × ${num(fw, 2)} / ${num(Bp, 3)} = ${num(Ux, 3)} ; U = ${num(U, 3)} W/m²K`,
        result: U,
      },
    ],
  };
}

/** Plancher au-dessus de l'air extérieur (Viewbox sur pieds, plinthe ouverte) — pour comparer. */
export function outsideFloor(inp: { Rf: number }): { U: number; record: CalcRecord } {
  const U = 1 / (RSI_DOWN + inp.Rf + RSE);
  return {
    U,
    record: {
      key: 'thermal.floor.outside',
      title: 'Plancher sur l’air extérieur',
      clause: 'EN ISO 6946:2017 § 6.7.1',
      formula: 'U = 1 / (Rsi + Rf + Rse)',
      withValues: `U = 1 / (${num(RSI_DOWN, 2)} + ${num(inp.Rf, 3)} + ${num(RSE, 2)}) = ${num(U, 3)} W/m²K`,
      result: U,
    },
  };
}
