// Étude thermique d'une installation (T3–T7) : enveloppe (envelope.ts) × construction Viewbox (presets.ts) × parois de
// la bibliothèque → U de chaque paroi, ψ de chaque type de jonction (calcul 2D), H_T, U moyen, verdict par rapport à
// l'objectif, porte nécessaire, contrôle de moisissure / condensation par local, puis solutions (capots, portes,
// doublages, épaisseurs) classées par impact et par prix. Pur : tourne dans un Worker et dans les tests.
import type { CalcRecord, Verdict } from './records';
import { num, thermalVerdict } from './records';
import type { Construction } from './types';
import type { DetailResult, DetailSpec, MaterialLookup } from './detail';
import { computeDetail } from './detail';
import type { BridgeClass, Envelope, EnvelopeElement } from './envelope';
import type { Cap, JunctionClass, ViewboxBuild } from './presets';
import { BUILD_VIEWBOX, JUNCTION_PRESET, capLabel, floorPeriod, roofPeriod, wallU } from './presets';
import type { ThermalLibrary } from '../library/merge';
import { materialLookup } from '../library/merge';
import { computeConstruction } from './layers';
import type { Climate, ZoneSetting } from './zones';
import { DEFAULT_CLIMATE, fRsiMin, zoneConditions } from './zones';

/** Portes : classes de performance à demander au fournisseur (W/m²K) — pas des produits. */
export const DOOR_CLASSES = [2.0, 1.6, 1.3, 1.0, 0.8];
/** ψ de pose d'une porte par défaut : hypothèse du pré-calcul de Berne (annexe A), à remplacer. */
export const DOOR_PSI_DEFAULT = 0.15;

export interface DoorSetting {
  /** conseillée = la classe qui suffit pour atteindre l'objectif ; classe choisie ; valeur de la porte réelle */
  mode: 'recommended' | 'class' | 'custom';
  U?: number;
  psi: number;
}

export interface Lining {
  t: number;
  lambda: number;
}

export interface ThermalStudySettings {
  version: 1;
  build: ViewboxBuild;
  /** paroi type des murs (bibliothèque) */
  wall: string;
  /** doublage intérieur des murs (isolant ajouté sur toute la face intérieure, poteaux compris) */
  lining?: Lining;
  caps: Partial<Record<JunctionClass, Cap | null>>;
  door: DoorSetting;
  /** U des vitrages (Uw, W/m²K) ; absent = simple vitrage 10 mm calculé */
  glazingU?: number;
  zones: Record<string, ZoneSetting>;
  climate: Climate;
  target: { value: number; source?: string };
  /** valeurs saisies à la main (remplacent celles du modèle) : aires (m²) par élément, longueurs (m) par type */
  overrides: { areas?: Partial<Record<EnvelopeElement, number>>; lengths?: Partial<Record<BridgeClass, number>> };
  locks: Partial<Record<'walls' | 'roof' | 'floor' | 'doors' | 'bridges', boolean>>;
  /** prix unitaires (€ ou CHF) : capot par m et épaisseur, doublage / isolant par m² et épaisseur, porte par pièce et classe */
  prices: Record<string, number>;
  currency: 'CHF' | 'EUR';
}

export function defaultSettings(): ThermalStudySettings {
  return {
    version: 1,
    build: BUILD_VIEWBOX,
    wall: 'MUR-QUADCORE-100',
    caps: {},
    door: { mode: 'recommended', psi: DOOR_PSI_DEFAULT },
    zones: {},
    climate: DEFAULT_CLIMATE,
    target: { value: 0.2, source: 'A. Pinchart 30.11.2026 : « U ≤ 0,20 W/m²K pour l’enveloppe » (Berne)' },
    overrides: {},
    locks: {},
    prices: {},
    currency: 'CHF',
  };
}

export interface Poste {
  key: string;
  label: string;
  kind: 'surface' | 'bridge';
  /** m² ou m */
  qty: number;
  /** U (W/m²K) ou ψ (W/mK) */
  value?: number;
  /** W/K */
  H?: number;
  share?: number;
  status: 'ok' | 'suggested' | 'missing';
  note?: string;
}

export interface BridgeResult {
  cls: JunctionClass;
  label: string;
  length: number;
  cap: Cap | null;
  detailKey: string;
  psi?: number;
  fRsi?: number;
  thetaSi?: number;
  /** contrôle par rapport au local le plus exigeant */
  mould?: { fMin: number; fDew: number; ok: boolean; dew: boolean; zone: string };
  quality: DetailResult['quality'];
  missing: string[];
}

export interface StudyResult {
  inputKey: string;
  U: { wall?: number; roof?: number; floor?: number; door?: number; doorFrom: string; glazing?: number };
  postes: Poste[];
  bridges: BridgeResult[];
  area: number;
  H?: number;
  Umean?: number;
  /** H sans les ponts thermiques (parois seules) */
  Hsurfaces?: number;
  eta?: number;
  verdict: Verdict;
  quality: 'ok' | 'suggested' | 'incomplete';
  /** U de porte nécessaire pour atteindre l'objectif (le reste inchangé) ; négatif = même une porte parfaite ne suffit pas */
  doorNeeded?: number;
  doorRecommended?: number;
  missing: string[];
  toVerify: string[];
  warnings: string[];
  records: CalcRecord[];
  notVerified: string[];
}

export const BRIDGE_LABEL: Record<BridgeClass, string> = {
  'box-junction': 'Jonctions de box en façade (poteaux)',
  'corner-out': 'Angles sortants',
  'corner-in': 'Angles rentrants',
  'roof-edge': 'Rive haute',
  'floor-edge': 'Rive basse',
  'roof-junction': 'Jonctions de toiture entre box',
  'floor-junction': 'Jonctions de plancher entre box',
  'stack-edge': 'Jonctions entre niveaux',
  'door-install': 'Pose des portes',
};
export const ELEMENT_LABEL: Record<EnvelopeElement, string> = { wall: 'Murs', roof: 'Toiture', floor: 'Plancher', door: 'Portes', glazing: 'Vitrages' };

/** Cache des calculs 2D d'une session (clé = détail sérialisé) : les solutions recalculent les mêmes détails. */
export type DetailCache = Map<string, DetailResult>;

function runDetail(spec: DetailSpec, lookup: MaterialLookup, cache?: DetailCache, skipCondensation = false): DetailResult {
  const key = JSON.stringify([spec.regions.map((r) => [r.rect, r.poly, r.material, r.lambda]), spec.seeds, spec.flanks, spec.kind, spec.section, spec.periodWidth, skipCondensation]);
  const hit = cache?.get(key);
  if (hit) return hit;
  const r = computeDetail(spec, lookup, { skipCondensation });
  cache?.set(key, r);
  return r;
}

/** Construction Viewbox avec un doublage intérieur des murs (dessiné sur toute la face intérieure, poteaux compris). */
export function withLining(b: ViewboxBuild, lining?: Lining): ViewboxBuild {
  if (!lining || !(lining.t > 0)) return b;
  return { ...b, key: `${b.key}+doublage${lining.t}`, wall: { ...b.wall, lining: { t: lining.t, lambda: lining.lambda } } };
}

/** U des murs : paroi type de la bibliothèque (+ doublage intérieur). */
export function wallConstruction(settings: ThermalStudySettings, lib: ThermalLibrary): Construction | undefined {
  const c = lib.constructions.get(settings.wall);
  if (!c) return undefined;
  if (!settings.lining?.t) return c;
  return {
    ...c,
    key: `${c.key}+doublage`,
    layers: [{ ref: { material: 'PIR-022' }, thickness: settings.lining.t, role: 'insulation' }, ...c.layers],
  };
}

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

/** Fingerprint des entrées (résultat « périmé » quand elles changent). */
export function studyKey(env: Envelope, s: ThermalStudySettings): string {
  const str = JSON.stringify([env.totals, env.lengths, s.build, s.wall, s.lining, s.caps, s.door, s.glazingU, s.zones, s.climate, s.target, s.overrides]);
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
  return h.toString(36);
}

export interface RunOptions {
  cache?: DetailCache;
  /** calcul rapide (solutions) : sans le second calcul de condensation */
  fast?: boolean;
}

/** Calcule toute l'étude. */
export function runThermalStudy(env: Envelope, settings: ThermalStudySettings, lib: ThermalLibrary, opts: RunOptions = {}): StudyResult {
  const lookup = materialLookup(lib);
  const missing: string[] = [];
  const toVerify: string[] = [];
  const warnings: string[] = [...env.warnings];
  const records: CalcRecord[] = [];
  const build = withLining(settings.build, settings.lining);

  // ─── U des parois ───
  const wc = wallConstruction(settings, lib);
  let Uwall: number | undefined;
  if (!wc) missing.push(`paroi type des murs « ${settings.wall} » absente de la bibliothèque`);
  else {
    const r = computeConstruction(wc, lib);
    Uwall = r.Uc;
    missing.push(...r.missing.map((m) => `Murs : ${m}`));
    toVerify.push(...r.toVerify);
    const rec = r.records.find((x) => x.key === 'thermal.U');
    if (rec) records.push({ ...rec, title: `Murs — ${wc.name}` });
  }
  const roofD = runDetail(roofPeriod(build), lookup, opts.cache, true);
  const floorD = runDetail(floorPeriod(build), lookup, opts.cache, true);
  const Uroof = roofD.Ueq;
  const Ufloor = floorD.Ueq;
  for (const [d, name] of [
    [roofD, 'Toiture'],
    [floorD, 'Plancher'],
  ] as Array<[DetailResult, string]>) {
    missing.push(...d.missing.map((m) => `${name} : ${m}`));
    if (d.quality === 'suggested') toVerify.push(`${name} (λ à vérifier)`);
    const rec = d.records.find((x) => x.key === 'thermal.Ueq');
    if (rec) records.push({ ...rec, title: `${name} — ${rec.title}` });
  }

  // ─── quantités (modèle ou saisies) ───
  const area = (e: EnvelopeElement) => settings.overrides.areas?.[e] ?? env.totals[e];
  const length = (c: BridgeClass) => settings.overrides.lengths?.[c] ?? env.lengths[c] ?? 0;
  const bWeighted = (e: EnvelopeElement) => {
    // parois vers une box non chauffée : b < 1
    if (settings.overrides.areas?.[e] !== undefined) return area(e);
    return sum(env.surfaces.filter((s) => s.element === e).map((s) => s.area * (s.b ?? 1)));
  };
  const Atot = (['wall', 'roof', 'floor', 'door', 'glazing'] as EnvelopeElement[]).reduce((s, e) => s + area(e), 0);

  // ─── ponts thermiques ───
  const ids = [...new Set(env.surfaces.map((x) => x.moduleId))].filter((id) => settings.zones[id]?.heated !== false);
  const worst = (ids.length ? ids : ['']).map((id) => ({ id, ...zoneConditions(settings.zones[id]) })).map((z) => ({ ...z, ...fRsiMin(z.theta, z.rh, settings.climate.thetaE, settings.climate.thetaEMould ?? settings.climate.thetaE) }));
  const worstZone = worst.reduce((a, b) => (b.fMould > a.fMould ? b : a), worst[0]);
  const classes = Object.keys(JUNCTION_PRESET) as JunctionClass[];
  const bridges: BridgeResult[] = [];
  for (const cls of classes) {
    const L = length(cls);
    if (!(L > 0)) continue;
    const cap = settings.caps[cls] ?? null;
    const spec = JUNCTION_PRESET[cls](build, cap ?? undefined);
    const d = runDetail(spec, lookup, opts.cache, !!opts.fast);
    const ok = d.fRsi !== undefined ? d.fRsi >= worstZone.fMould && d.fRsi >= worstZone.fDew : true;
    bridges.push({
      cls,
      label: BRIDGE_LABEL[cls],
      length: L,
      cap,
      detailKey: spec.key,
      psi: d.psiE,
      fRsi: d.fRsi,
      thetaSi: d.fRsi !== undefined ? settings.climate.thetaE + d.fRsi * (worstZone.theta - settings.climate.thetaE) : undefined,
      mould: d.fRsi !== undefined ? { fMin: worstZone.fMould, fDew: worstZone.fDew, ok, dew: d.fRsi < worstZone.fDew, zone: worstZone.label } : undefined,
      quality: d.quality,
      missing: d.missing,
    });
    missing.push(...d.missing.map((m) => `${BRIDGE_LABEL[cls]} : ${m}`));
  }
  const stack = length('stack-edge');
  if (stack > 0) missing.push(`${BRIDGE_LABEL['stack-edge']} (${num(stack, 1)} m) : détail entre niveaux à dessiner (ψ inconnu)`);

  // ─── portes ───
  const Adoor = area('door');
  const Lpose = length('door-install');
  const H0 = (Uwall ?? NaN) * bWeighted('wall') + (Uroof ?? NaN) * bWeighted('roof') + (Ufloor ?? NaN) * bWeighted('floor');
  // simple vitrage 10 mm (EN ISO 6946) tant que l'Uw du produit n'est pas saisi
  const glazingU = settings.glazingU ?? 1 / (0.13 + 0.01 / 1.0 + 0.04);
  const Hglazing = area('glazing') > 0 ? glazingU * bWeighted('glazing') : 0;
  if (area('glazing') > 0) toVerify.push(settings.glazingU ? `vitrages : Uw ${num(glazingU, 2)} saisi, à confirmer par la fiche` : 'vitrages : U d’un simple vitrage 10 mm calculé, à remplacer par l’Uw du produit');
  const Hbridges = sum(bridges.map((b) => (b.psi ?? NaN) * b.length));
  const HdoorPose = settings.door.psi * Lpose;
  const target = settings.target.value;
  const Hrest = H0 + Hglazing + Hbridges + HdoorPose;
  const doorNeeded = Adoor > 0 ? (target * Atot - Hrest) / Adoor : undefined;
  const doorRecommended = doorNeeded === undefined || !Number.isFinite(doorNeeded) ? undefined : (DOOR_CLASSES.find((u) => u <= doorNeeded + 1e-9) ?? DOOR_CLASSES[DOOR_CLASSES.length - 1]);
  let Udoor: number | undefined;
  let doorFrom: string;
  if (settings.door.mode === 'custom' && settings.door.U) {
    Udoor = settings.door.U;
    doorFrom = 'porte réelle (saisie)';
  } else if (settings.door.mode === 'class' && settings.door.U) {
    Udoor = settings.door.U;
    doorFrom = `classe choisie (U ≤ ${num(Udoor, 1)}, à demander au fournisseur)`;
    toVerify.push('portes : classe de performance à confirmer par la fiche du fournisseur');
  } else {
    Udoor = doorRecommended ?? DOOR_CLASSES[0];
    doorFrom =
      doorRecommended === undefined
        ? 'classe par défaut (le reste n’est pas encore calculable)'
        : (doorNeeded as number) < DOOR_CLASSES[DOOR_CLASSES.length - 1]
          ? 'meilleure classe proposée (ne suffit pas seule)'
          : 'classe conseillée pour atteindre l’objectif';
    if (Adoor > 0) toVerify.push(`portes : U ≤ ${num(Udoor, 1)} conseillé — à demander au fournisseur`);
  }
  if (Lpose > 0) toVerify.push(`pose des portes : ψ ${num(settings.door.psi, 2)} W/mK supposé (pré-calcul de Berne), à calculer avec le dormant réel`);
  const Hdoor = Adoor * Udoor;

  // ─── bilan ───
  const H = Hrest + Hdoor;
  const Umean = Atot > 0 ? H / Atot : undefined;
  const postes: Poste[] = [];
  const pushS = (key: EnvelopeElement, U: number | undefined, status: Poste['status'], note?: string) => {
    const A = area(key);
    if (!(A > 0)) return;
    postes.push({ key, label: ELEMENT_LABEL[key], kind: 'surface', qty: A, value: U, H: U !== undefined ? U * bWeighted(key) : undefined, status, note });
  };
  pushS('floor', Ufloor, floorD.quality === 'ok' ? 'ok' : floorD.quality === 'suggested' ? 'suggested' : 'missing', 'avec les solives acier (calcul 2D)');
  pushS('roof', Uroof, roofD.quality === 'ok' ? 'ok' : roofD.quality === 'suggested' ? 'suggested' : 'missing', 'avec les gîtes acier (calcul 2D)');
  pushS('wall', Uwall, Uwall === undefined ? 'missing' : 'suggested', wc?.name);
  pushS('door', Udoor, 'suggested', doorFrom);
  pushS('glazing', glazingU, 'suggested', settings.glazingU ? 'Uw saisi' : 'simple vitrage 10 mm (à remplacer)');
  for (const b of bridges)
    postes.push({ key: b.cls, label: `${b.label}${b.cap ? ` (${capLabel(b.cap)})` : ''}`, kind: 'bridge', qty: b.length, value: b.psi, H: b.psi !== undefined ? b.psi * b.length : undefined, status: b.psi === undefined ? 'missing' : b.quality === 'ok' ? 'ok' : 'suggested' });
  if (Lpose > 0) postes.push({ key: 'door-install', label: BRIDGE_LABEL['door-install'], kind: 'bridge', qty: Lpose, value: settings.door.psi, H: HdoorPose, status: 'suggested', note: 'ψ supposé' });
  if (stack > 0) postes.push({ key: 'stack-edge', label: BRIDGE_LABEL['stack-edge'], kind: 'bridge', qty: stack, status: 'missing' });
  for (const p of postes) if (p.H !== undefined && Number.isFinite(H)) p.share = p.H / H;
  postes.sort((a, b) => (b.H ?? 0) - (a.H ?? 0));

  const Hsurfaces = H0 + Hglazing + Hdoor;
  const incomplete = missing.length > 0 || !Number.isFinite(H);
  const quality: StudyResult['quality'] = incomplete ? 'incomplete' : toVerify.length ? 'suggested' : 'ok';
  const eta = Umean !== undefined && Number.isFinite(Umean) ? Umean / target : undefined;
  const verdict = thermalVerdict(eta, quality);
  if (Number.isFinite(H)) {
    records.push({
      key: 'thermal.HT',
      title: 'Coefficient de transmission de l’enveloppe',
      clause: 'EN ISO 13789:2017 (dimensions extérieures)',
      formula: 'H_T = Σ b·U·A + Σ ψ·l',
      withValues: `H_T = ${postes.filter((p) => p.H !== undefined).map((p) => num(p.H as number, 1)).join(' + ')} = ${num(H, 1)} W/K`,
      result: H,
    });
    records.push({
      key: 'thermal.Umean',
      title: 'U moyen de l’enveloppe (ponts thermiques compris)',
      clause: 'EN ISO 13789:2017',
      formula: 'U = H_T / A',
      withValues: `U = ${num(H, 1)} / ${num(Atot, 1)} = ${num(Umean as number, 3)} W/m²K ≤ ${num(target, 2)} ?`,
      result: Umean,
      limit: target,
      eta,
    });
  }
  const notVerified = [
    'Ponts ponctuels (pieds, platines, nœuds poteau / rive, traversées techniques) : calcul 3D à venir (χ)',
    'Étanchéité à l’air, ventilation, apports solaires, régime dynamique, besoins de chauffage',
    'Jonctions des parois intérieures (cloisons) avec l’enveloppe',
  ];
  if (stack > 0) notVerified.unshift('Jonctions entre niveaux (détail à dessiner)');
  return {
    inputKey: studyKey(env, settings),
    U: { wall: Uwall, roof: Uroof, floor: Ufloor, door: Udoor, doorFrom, glazing: area('glazing') > 0 ? glazingU : undefined },
    postes,
    bridges,
    area: Atot,
    H: Number.isFinite(H) ? H : undefined,
    Umean: Umean !== undefined && Number.isFinite(Umean) ? Umean : undefined,
    Hsurfaces: Number.isFinite(Hsurfaces) ? Hsurfaces : undefined,
    eta,
    verdict,
    quality,
    doorNeeded,
    doorRecommended,
    missing: [...new Set(missing)],
    toVerify: [...new Set(toVerify)],
    warnings,
    records,
    notVerified,
  };
}

/** Vérifie que l'U de toiture / plancher et le mur des détails restent cohérents (information). */
export const drawnWallU = (s: ThermalStudySettings) => wallU(withLining(s.build, s.lining));
