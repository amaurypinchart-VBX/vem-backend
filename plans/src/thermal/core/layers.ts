// Calcul 1D d'une paroi type — EN ISO 6946:2017. Fonctions pures.
// Couches de l'intérieur vers l'extérieur ; R = d / λ ; lames d'air (annexe D, § 6.9) ; paroi homogène :
// R_T = Rsi + Σ R + Rse, U = 1 / R_T ; ossature non métallique : méthode combinée (§ 6.7.2, bornes haute et basse) ;
// ossature métallique : méthode combinée interdite (spec règle 3) → U équivalent par calcul numérique 2D (detail.ts) ;
// corrections ΔU (annexe F : vides, fixations).
import type { CalcRecord } from './records';
import { num } from './records';
import type { Construction, ConstructionLayer, LayerRole, Source, Status, ThermalProduct } from './types';
import { METAL_FAMILIES } from './types';
import type { FlowDirection } from './surface';
import { RS, RS_SOURCE, airLayerR, flowOf, slightlyVentilatedRT, ventilationOf } from './surface';
import type { ThermalLibrary } from '../library/merge';
import { refName } from '../library/merge';

export interface LayerResult {
  index: number;
  name: string;
  /** mm */
  thickness: number;
  role: LayerRole;
  /** λ utilisé (W/mK) ; pour une lame d'air, λ équivalent d / R */
  lambda?: number;
  /** m²K/W ; absent = donnée manquante */
  R?: number;
  how: 'lambda' | 'declared-U' | 'sandwich-layers' | 'air' | 'neglected' | 'missing';
  status: Status;
  source?: Source;
  note?: string;
  /** lame d'air : ventilation retenue */
  vent?: 'unventilated' | 'slightly' | 'ventilated';
  /** couche ignorée (au-delà d'une lame d'air fortement ventilée) */
  excluded?: boolean;
  /** lattage compté dans la couche : fraction de bois, λ du bois, λ de la couche sans lattage */
  battens?: { key: string; fraction: number; lambda: number; lambdaLayer: number };
}

export interface ConstructionOptions {
  /** U équivalent d'une période calculé en 2D (ossature métallique obligatoire, bois en comparaison) */
  numerical?: { U: number; record: CalcRecord };
}

export interface ConstructionResult {
  element: Construction['element'];
  flow: FlowDirection;
  rsi: number;
  rse: number;
  layers: LayerResult[];
  /** épaisseur totale (mm) */
  thickness: number;
  /** R de la paroi sans Rsi / Rse (m²K/W) */
  R?: number;
  /** R_T avec Rsi + Rse */
  RT?: number;
  /** U = 1 / R_T, ossature comprise (W/m²K) */
  U?: number;
  /** U corrigé (ΔU d'EN ISO 6946 annexe F) */
  Uc?: number;
  /** U de la partie courante, sans l'ossature (information) */
  Ufield?: number;
  deltaU: { gaps: number; fasteners: number };
  method: 'homogeneous' | 'combined' | 'numerical' | 'numerical-required';
  combined?: { upper: number; lower: number; ratio: number; error: number; fraction: number; U: number };
  /** ok / à vérifier / incomplet */
  quality: 'ok' | 'suggested' | 'incomplete';
  missing: string[];
  toVerify: string[];
  /** clés des matériaux / produits « à vérifier » de la bibliothèque qui comptent dans le calcul (questions du Bilan) */
  verifyKeys: string[];
  warnings: string[];
  records: CalcRecord[];
}

const NORM_6946 = 'EN ISO 6946:2017';

function thicknessAvailable(p: ThermalProduct, t: number): boolean {
  const th = p.thicknesses;
  if (Array.isArray(th)) return th.length === 0 || th.some((x) => Math.abs(x - t) <= 0.5);
  return t >= th.min - 0.5 && t <= th.max + 0.5 && Math.abs(((t - th.min) / th.step) % 1) < 1e-6;
}

/**
 * Couche → R. Ne devine rien : un λ absent rend la couche « manquante ». Lattage dans la couche (lame d'air non
 * ventilée, vide technique, isolant entre lattes) : λ équivalent = f · λ bois + (1 − f) · λ couche, f = largeur /
 * entraxe — méthode des couches d'EN ISO 6946 § 6.7.2.3 (limite inférieure : prudent) ; dans une lame fortement
 * ventilée, le lattage est hors calcul comme la lame (§ 6.9.4).
 */
export function resolveLayer(l: ConstructionLayer, index: number, lib: ThermalLibrary, flow: FlowDirection): LayerResult {
  const r = resolveLayerBase(l, index, lib, flow);
  const b = l.battens;
  if (!b || r.vent === 'ventilated' || r.R === undefined || !(r.R > 0) || !(b.width > 0) || !(b.spacing > b.width)) return r;
  const m = lib.materials.get(b.material);
  const name = `${r.name} + lattage ${num(b.width, 0)} mm tous les ${num(b.spacing, 0)} mm`;
  if (!m?.lambda) return { ...r, name, R: undefined, how: 'missing', status: 'missing', note: `λ du lattage inconnu (${m?.name.fr ?? b.material})` };
  const d = l.thickness / 1000;
  const lambdaLayer = r.lambda ?? d / r.R;
  const fraction = b.width / b.spacing;
  const lambda = fraction * m.lambda + (1 - fraction) * lambdaLayer;
  const status: Status = r.status === 'missing' || m.status === 'missing' ? 'missing' : r.status === 'suggested' || m.status === 'suggested' ? 'suggested' : 'known';
  return {
    ...r,
    name,
    lambda,
    R: d / lambda,
    status,
    battens: { key: m.key, fraction, lambda: m.lambda, lambdaLayer },
    note: [r.note, `lattage compté dans la couche : λ = ${num(fraction, 3)} × ${num(m.lambda, 3)} + ${num(1 - fraction, 3)} × ${num(lambdaLayer, 3)} = ${num(lambda, 4)} W/mK (EN ISO 6946 § 6.7.2.3, limite inférieure — prudent)`]
      .filter(Boolean)
      .join(' ; '),
  };
}

function resolveLayerBase(l: ConstructionLayer, index: number, lib: ThermalLibrary, flow: FlowDirection): LayerResult {
  const d = l.thickness / 1000;
  const base = { index, thickness: l.thickness, role: l.role };
  if (l.role === 'air' || l.air) {
    const vent = l.air ?? ventilationOf(l.airOpenings);
    const R = airLayerR(d, flow, l.emissivity ?? [0.9, 0.9]);
    const eps = l.emissivity ? ` (ε ${num(l.emissivity[0], 2)} / ${num(l.emissivity[1], 2)})` : '';
    return {
      ...base,
      name: `Lame d’air ${vent === 'unventilated' ? 'non ventilée' : vent === 'slightly' ? 'faiblement ventilée' : 'fortement ventilée'}${eps}`,
      R,
      lambda: d > 0 ? d / R : undefined,
      how: 'air',
      status: 'known',
      source: { kind: 'norm', ref: `${NORM_6946} annexe D (D.2)`, date: '2026-11-30' },
      note: d > 0.3 ? 'lame de plus de 300 mm : hors du domaine de la formule' : undefined,
      vent,
    };
  }
  const name = refName(lib, l.ref);
  if (l.ref.product) {
    const p = lib.products.get(l.ref.product);
    if (!p) return { ...base, name, how: 'missing', status: 'missing', note: 'produit absent de la bibliothèque' };
    const note = thicknessAvailable(p, l.thickness) ? undefined : `épaisseur ${l.thickness} mm absente de la fiche`;
    if (p.kind === 'sandwich' || p.declaredU?.length) {
      const dec = l.ignoreDeclaredU ? undefined : p.declaredU?.find((x) => Math.abs(x.t - l.thickness) <= 0.5);
      if (dec) {
        const rs = dec.rs ?? 0.17;
        // lot 4 : un U déclaré pour un mur employé en toiture / plancher (ou l'inverse) sort du domaine de la déclaration
        const use = p.declaredUDomain?.use;
        const outOfUse = use && use !== 'both' && ((use === 'wall' && flow !== 'horizontal') || (use === 'roof' && flow === 'horizontal'));
        return {
          ...base,
          name: `${name} ${l.thickness} mm`,
          R: 1 / dec.U - rs,
          how: 'declared-U',
          status: outOfUse && p.status === 'known' ? 'suggested' : p.status,
          source: p.source,
          note: [
            `U déclaré ${num(dec.U, 3)} W/m²K (EN 14509, joints courants compris) − Rsi − Rse (${num(rs, 2)})`,
            p.declaredUDomain?.text ? `domaine de la déclaration : ${p.declaredUDomain.text}` : '',
            outOfUse ? `hors du domaine de la déclaration : U déclaré pour ${use === 'wall' ? 'un mur' : 'une toiture'}, employé en ${flow === 'horizontal' ? 'mur' : flow === 'up' ? 'toiture' : 'plancher'} (à confirmer par le fabricant)` : '',
          ]
            .filter(Boolean)
            .join(' ; '),
        };
      }
      if (p.layers?.length) {
        const fixed = p.layers.filter((x) => x.role !== 'core').reduce((s, x) => s + x.thickness, 0);
        let R = 0;
        let ok = true;
        for (const x of p.layers) {
          const t = x.role === 'core' ? Math.max(0, l.thickness - fixed) : x.thickness;
          const lam = x.lambda ?? (x.material ? lib.materials.get(x.material)?.lambda : undefined) ?? (x.role === 'core' ? (p.lambdaDesign ?? p.lambdaD) : undefined);
          if (!lam) {
            ok = false;
            break;
          }
          R += t / 1000 / lam;
        }
        if (ok) {
          // lot 4 : épaisseur sans U déclaré alors que la fiche en donne : jamais interpolé, calcul par les couches à vérifier
          const declared = p.declaredU?.length && !l.ignoreDeclaredU ? p.declaredU.map((x) => x.t) : [];
          return {
            ...base,
            name: `${name} ${l.thickness} mm`,
            R,
            lambda: d / R,
            how: 'sandwich-layers',
            status: declared.length && p.status === 'known' ? 'suggested' : p.status,
            source: p.source,
            note: [note, 'R par les couches du panneau (peaux + âme), sans l’effet des joints', declared.length ? `hors des U déclarés (${declared.join(', ')} mm) : U non interpolé` : ''].filter(Boolean).join(' ; '),
          };
        }
      }
      return { ...base, name, how: 'missing', status: 'missing', note: 'ni U déclaré à cette épaisseur, ni couches avec λ' };
    }
    const lam = p.lambdaDesign ?? p.lambdaD;
    if (!lam) {
      if (p.kind === 'membrane' && l.thickness <= 2)
        return { ...base, name, R: 0, how: 'neglected', status: 'known', source: p.source, note: 'membrane mince : résistance négligée (prudent)' };
      return { ...base, name, how: 'missing', status: 'missing', note: 'λ du produit inconnu' };
    }
    return { ...base, name, lambda: lam, R: d / lam, how: 'lambda', status: p.status, source: p.source, note };
  }
  if (l.ref.material) {
    const m = lib.materials.get(l.ref.material);
    if (!m) return { ...base, name, how: 'missing', status: 'missing', note: 'matériau absent de la bibliothèque' };
    if (!m.lambda) {
      if (m.family === 'membrane' && l.thickness <= 2)
        return { ...base, name, R: 0, how: 'neglected', status: 'known', source: m.source, note: 'membrane mince : résistance négligée (prudent)' };
      return { ...base, name, how: 'missing', status: 'missing', note: 'λ du matériau inconnu' };
    }
    return { ...base, name, lambda: m.lambda, R: d / m.lambda, how: 'lambda', status: m.status, source: m.source };
  }
  return { ...base, name: 'couche sans matériau', how: 'missing', status: 'missing' };
}

/** Matériau de l'ossature et sa famille (métal ⇒ calcul numérique). */
export function framingInfo(c: Construction, lib: ThermalLibrary) {
  if (!c.framing) return null;
  const m = lib.materials.get(c.framing.material);
  return { material: m, metal: m ? METAL_FAMILIES.has(m.family) : false };
}

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

export function computeConstruction(c: Construction, lib: ThermalLibrary, opts: ConstructionOptions = {}): ConstructionResult {
  const flow = flowOf(c.element);
  const rsi = RS.si[flow];
  const missing: string[] = [];
  const toVerify: string[] = [];
  const warnings: string[] = [];
  const records: CalcRecord[] = [];
  const layers = c.layers.map((l, i) => resolveLayer(l, i, lib, flow));

  // lame d'air fortement ventilée : elle et tout ce qui est à l'extérieur sont ignorés, Rse = Rsi (air calme)
  let rse = RS.se;
  const ventIdx = layers.findIndex((l) => l.vent === 'ventilated');
  if (ventIdx >= 0) {
    for (const l of layers) if (l.index >= ventIdx) l.excluded = true;
    rse = rsi;
  }
  const active = layers.filter((l) => !l.excluded);
  for (const l of active) {
    if (l.R === undefined) missing.push(`${l.name} (couche ${l.index + 1})${l.note ? ' : ' + l.note : ''}`);
    else if (l.status === 'suggested') toVerify.push(l.name);
    else if (l.status === 'missing') missing.push(`${l.name} (couche ${l.index + 1})`);
    if (l.note && l.R !== undefined && (l.note.includes('absente') || l.note.includes('hors du domaine'))) warnings.push(`${l.name} : ${l.note}`);
  }
  // matériaux / produits « à vérifier » réellement utilisés (couches calculées, lattage, ossature)
  const verifyKeys = new Set<string>();
  const statusOf = (key: string | undefined) => (key ? (lib.materials.get(key)?.status ?? lib.products.get(key)?.status) : undefined);
  for (const l of active) {
    if (l.status !== 'suggested') continue;
    const ref = c.layers[l.index]?.ref ?? {};
    const key = ref.product ?? ref.material;
    if (key && statusOf(key) === 'suggested') verifyKeys.add(key);
    if (l.battens && statusOf(l.battens.key) === 'suggested') verifyKeys.add(l.battens.key);
  }
  if (c.framing && statusOf(c.framing.material) === 'suggested') verifyKeys.add(c.framing.material);
  const thickness = sum(layers.map((l) => l.thickness));
  const result: ConstructionResult = {
    element: c.element,
    flow,
    rsi,
    rse,
    layers,
    thickness,
    deltaU: { gaps: 0, fasteners: 0 },
    method: 'homogeneous',
    quality: 'ok',
    missing,
    toVerify,
    verifyKeys: [...verifyKeys],
    warnings,
    records,
  };
  if (ventIdx >= 0) warnings.push(`Lame d’air fortement ventilée (couche ${ventIdx + 1}) : elle et les couches extérieures sont ignorées, Rse = Rsi = ${num(rsi, 2)} (${NORM_6946} § 6.9.4)`);

  const fi = framingInfo(c, lib);
  if (c.framing && !fi?.material) missing.push(`matériau de l’ossature (${c.framing.material})`);
  if (fi?.material && fi.material.lambda === undefined) missing.push(`λ de l’ossature (${fi.material.name.fr})`);
  else if (fi?.material?.status === 'suggested') toVerify.push(`${fi.material.name.fr} (ossature)`);

  if (missing.length) {
    result.quality = 'incomplete';
    return result;
  }

  const Rs = active.map((l) => l.R as number);
  let R = sum(Rs);
  let RT = rsi + R + rse;
  records.push({
    key: 'thermal.R',
    title: 'Résistance thermique des couches',
    clause: `${NORM_6946} § 6.7.1`,
    formula: 'R = Σ dj / λj',
    withValues: `R = ${active.map((l) => (l.how === 'lambda' ? `${num(l.thickness / 1000, 4)} / ${num(l.lambda as number, 3)}` : num(l.R as number, 3))).join(' + ')} = ${num(R, 3)} m²K/W`,
    result: R,
  });

  // lame faiblement ventilée : interpolation entre non ventilée et fortement ventilée (§ 6.9.3)
  const slightIdx = active.findIndex((l) => l.vent === 'slightly');
  if (slightIdx >= 0) {
    const av = c.layers[active[slightIdx].index].airOpenings ?? 1000;
    const rtU = RT;
    const rtV = rsi + sum(Rs.slice(0, slightIdx)) + rsi;
    RT = slightlyVentilatedRT(av, rtU, rtV);
    R = RT - rsi - rse;
    records.push({
      key: 'thermal.slightlyVentilated',
      title: 'Lame d’air faiblement ventilée',
      clause: `${NORM_6946} § 6.9.3`,
      formula: 'R_T = (1 500 − Av)/1 000 · R_T,u + (Av − 500)/1 000 · R_T,v',
      withValues: `R_T = (1 500 − ${num(av, 0)})/1 000 · ${num(rtU, 3)} + (${num(av, 0)} − 500)/1 000 · ${num(rtV, 3)} = ${num(RT, 3)} m²K/W`,
      result: RT,
    });
  }
  const RTfield = RT;
  result.Ufield = 1 / RTfield;

  records.push({
    key: 'thermal.RT',
    title: 'Résistance totale',
    clause: `${NORM_6946} § 6.7.1 ; ${RS_SOURCE}`,
    formula: 'R_T = Rsi + R + Rse',
    withValues: `R_T = ${num(rsi, 2)} + ${num(R, 3)} + ${num(rse, 2)} = ${num(RT, 3)} m²K/W`,
    result: RT,
  });

  let U = 1 / RT;
  if (c.framing && fi?.material?.lambda) {
    const f = c.framing;
    const j = f.layer;
    const lay = active.find((l) => l.index === j);
    const fa = Math.min(1, Math.max(0, f.width / f.spacing));
    if (!lay) warnings.push(`Ossature : couche ${j + 1} introuvable ou ignorée`);
    else if (f.depth !== undefined && Math.abs(f.depth - lay.thickness) > 0.5)
      warnings.push(`Ossature de ${f.depth} mm dans une couche de ${lay.thickness} mm : prise sur toute l’épaisseur de la couche (le calcul 2D tient compte de la vraie hauteur)`);
    if (fi.metal) {
      result.method = opts.numerical ? 'numerical' : 'numerical-required';
      if (!opts.numerical) {
        result.quality = 'incomplete';
        missing.push('ossature métallique qui traverse l’isolant : U équivalent à calculer en 2D (EN ISO 10211)');
        result.R = R;
        result.RT = RT;
        return result;
      }
    } else if (lay) {
      const lamF = fi.material.lambda;
      const d = lay.thickness / 1000;
      const Ra = d / lamF;
      const Rb = lay.R as number;
      const others = R - Rb;
      const RTa = rsi + others + Ra + rse;
      const RTb = RTfield;
      const upper = 1 / (fa / RTa + (1 - fa) / RTb);
      const Rj = 1 / (fa / Ra + (1 - fa) / Rb);
      const lower = rsi + others + Rj + rse;
      const RTc = (upper + lower) / 2;
      const ratio = upper / lower;
      const error = (upper - lower) / (2 * RTc);
      result.combined = { upper, lower, ratio, error, fraction: fa, U: 1 / RTc };
      result.method = opts.numerical ? 'numerical' : 'combined';
      records.push({
        key: 'thermal.combined',
        title: 'Méthode combinée (ossature)',
        clause: `${NORM_6946} § 6.7.2`,
        formula: "R'_T = 1 / (fa / R_Ta + fb / R_Tb) ; R''_T = Rsi + Σ R''j + Rse ; R_T = (R'_T + R''_T) / 2",
        withValues: `fa = ${num(f.width, 0)} / ${num(f.spacing, 0)} = ${num(fa, 3)} ; R'_T = ${num(upper, 3)} ; R''_T = ${num(lower, 3)} ; R_T = ${num(RTc, 3)} m²K/W (erreur max ${num(error * 100, 1)} %, rapport ${num(ratio, 2)})`,
        result: RTc,
      });
      if (ratio > 1.5) warnings.push(`Méthode combinée hors domaine (R'_T / R''_T = ${num(ratio, 2)} > 1,5) : utiliser le calcul 2D`);
      RT = RTc;
      R = RT - rsi - rse;
      U = 1 / RT;
    }
    if (opts.numerical) {
      U = opts.numerical.U;
      RT = 1 / U;
      R = RT - rsi - rse;
      records.push(opts.numerical.record);
    }
  }

  // corrections ΔU (annexe F) — R_T,h = R_T de la paroi sans ponts thermiques
  const RTh = RTfield;
  let dg = 0;
  for (const l of active) {
    const lv = c.layers[l.index].gapLevel ?? 0;
    if (!lv) continue;
    const dU2 = lv === 1 ? 0.01 : 0.04;
    const v = dU2 * Math.pow((l.R as number) / RTh, 2);
    dg += v;
    records.push({
      key: `thermal.dUg.${l.index}`,
      title: `Correction pour vides — ${l.name}`,
      clause: `${NORM_6946} annexe F.2`,
      formula: 'ΔUg = ΔU″ · (R_I / R_T,h)²',
      withValues: `ΔUg = ${num(dU2, 2)} · (${num(l.R as number, 3)} / ${num(RTh, 3)})² = ${num(v, 4)} W/m²K (niveau ${lv})`,
      result: v,
    });
  }
  let df = 0;
  const fx = c.fasteners;
  if (fx) {
    const lay = active.find((l) => l.index === fx.layer);
    if (!lay) warnings.push(`Fixations : couche ${fx.layer + 1} introuvable`);
    else if (fx.lambda < 1) warnings.push(`Fixations de λ < 1 W/mK : pas de correction (${NORM_6946} annexe F.3)`);
    else {
      const d0 = lay.thickness / 1000;
      const d1 = (fx.penetration ?? lay.thickness) / 1000;
      const alpha = fx.penetration !== undefined && fx.penetration < lay.thickness ? (0.8 * d1) / d0 : 0.8;
      const Af = (Math.PI * Math.pow(fx.diameter / 1000, 2)) / 4;
      df = ((alpha * fx.lambda * Af * fx.perM2) / d0) * Math.pow((lay.R as number) / RTh, 2);
      records.push({
        key: 'thermal.dUf',
        title: 'Correction pour fixations mécaniques',
        clause: `${NORM_6946} annexe F.3`,
        formula: 'ΔUf = α · λf · Af · nf / d0 · (R1 / R_T,h)²',
        withValues: `ΔUf = ${num(alpha, 2)} · ${num(fx.lambda, 1)} · ${num(Af * 1e6, 2)}·10⁻⁶ · ${num(fx.perM2, 1)} / ${num(d0, 3)} · (${num(lay.R as number, 3)} / ${num(RTh, 3)})² = ${num(df, 4)} W/m²K`,
        result: df,
      });
      warnings.push('Fixations : si les deux extrémités touchent des tôles métalliques, la correction ne suffit pas (calcul 2D / 3D)');
    }
  }
  result.deltaU = { gaps: dg, fasteners: df };
  result.R = R;
  result.RT = RT;
  result.U = U;
  result.Uc = U + dg + df;
  records.push({
    key: 'thermal.U',
    title: 'Coefficient de transmission',
    clause: NORM_6946,
    formula: dg + df > 0 ? 'U = 1 / R_T + ΔUg + ΔUf' : 'U = 1 / R_T',
    withValues: dg + df > 0 ? `U = 1 / ${num(RT, 3)} + ${num(dg, 4)} + ${num(df, 4)} = ${num(result.Uc, 3)} W/m²K` : `U = 1 / ${num(RT, 3)} = ${num(U, 3)} W/m²K`,
    result: result.Uc,
  });
  result.quality = toVerify.length ? 'suggested' : 'ok';
  return result;
}

/** Comparaison d'un résultat de paroi à un objectif U max, R min (sans Rsi/Rse) ou R_T min. */
export function constructionEta(r: ConstructionResult, t: { kind: 'U' | 'R' | 'RT'; value: number }): number | undefined {
  if (r.Uc === undefined || r.RT === undefined) return undefined;
  if (t.kind === 'U') return r.Uc / t.value;
  // U corrigé ⇒ R équivalent = 1 / Uc (dit explicitement : avec ou sans Rsi + Rse)
  const RTeq = 1 / r.Uc;
  if (t.kind === 'RT') return t.value / RTeq;
  return t.value / (RTeq - r.rsi - r.rse);
}
