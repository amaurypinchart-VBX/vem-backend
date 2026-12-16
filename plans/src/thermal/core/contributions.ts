// Bilan traçable (lot 3, 16.12.2026) : chaque terme élémentaire de H_T — surfacique (U·A), linéique (ψ·l), ponctuel
// (χ·n) — avec son unité, son signe, sa multiplicité, le côté adjacent, le facteur b et ce qui le justifie, la
// convention dimensionnelle et la méthode. L'écran, l'Excel, le PDF et la formule lisent la même liste. Règles :
// - « non saisi » (pas de valeur : le bilan est incomplet), « non applicable » (le terme n'existe pas ici, ou il est
//   déjà compté ailleurs : exclu avec sa raison) et « zéro calculé » (le moteur a trouvé 0 : compté) sont distincts ;
// - un ψ ou un χ négatif est gardé tel quel et signalé (contrôle de la convention), jamais remis à zéro ;
// - un raccord déjà compris dans un U déclaré (panneau sandwich, U système) ne s'ajoute pas une seconde fois.
// Pur.
import type { StudyResult } from './study';
import type { GenericStudyResult } from './genericStudy';
import { num } from './records';

export type ContributionFamily = 'surface' | 'linear' | 'point';
/** computed = valeur calculée ou saisie (zéro compris) ; not-entered = manque ; not-applicable = exclu, avec raison */
export type ContributionState = 'computed' | 'not-entered' | 'not-applicable';
export type Adjacent = 'exterieur' | 'local-non-chauffe' | 'batiment-chauffe' | 'sol' | 'vide-sanitaire' | 'inconnu';
export type Convention = 'exterieure' | 'interieure' | 'interieure-globale';

export type MethodKey = 'iso6946' | 'period2d' | 'fv2d' | 'fv3d' | 'element3d' | 'declared' | 'entered' | 'assumed' | 'iso13370' | 'catalogue';

export const FAMILY_UNIT: Record<ContributionFamily, { qty: string; coef: string; symbol: string }> = {
  surface: { qty: 'm²', coef: 'W/m²K', symbol: 'U' },
  linear: { qty: 'm', coef: 'W/mK', symbol: 'ψ' },
  point: { qty: 'pt', coef: 'W/K', symbol: 'χ' },
};

export interface Contribution {
  id: string;
  family: ContributionFamily;
  label: string;
  /** m², m ou nombre de points (par élément répété) */
  qty?: number;
  /** U, ψ ou χ (signe gardé) */
  coef?: number;
  /** nombre d'éléments identiques (1 sauf répétition explicite) */
  multiplicity: number;
  /** facteur de réduction de température (1 = air extérieur) */
  b: number;
  /** ce qui justifie b quand b ≠ 1 */
  bSource?: string;
  adjacent: Adjacent;
  convention: Convention;
  /** méthode : EN ISO 6946, calcul 2D EN ISO 10211, EN ISO 13370, U déclaré EN 14509, catalogue EN ISO 14683, saisi… */
  method: string;
  /** clé de la méthode (textes du rapport par langue) */
  methodKey?: MethodKey;
  /** faces / endroits regroupés dans ce terme */
  count?: number;
  state: ContributionState;
  /** raison d'un « non applicable » ou d'un « non saisi » */
  reason?: string;
  status?: 'ok' | 'suggested' | 'missing';
  /** contrôles signalés (jamais une correction automatique) */
  flags: Array<'negative' | 'double-count' | 'b-unjustified'>;
  /** classe de raccord (pour le contrôle de double comptage) */
  kind?: string;
  /** paroi à laquelle le raccord appartient (clé de construction) */
  wall?: string;
}

/** W/K d'un terme : qty × coef × b × multiplicité ; undefined si non saisi ; 0 si non applicable. */
export function contributionH(c: Contribution): number | undefined {
  if (c.state === 'not-applicable') return 0;
  if (c.state === 'not-entered' || c.qty === undefined || c.coef === undefined || !Number.isFinite(c.qty) || !Number.isFinite(c.coef)) return undefined;
  return c.qty * c.coef * c.b * c.multiplicity;
}

export interface Balance {
  /** W/K, undefined dès qu'un terme est non saisi */
  H?: number;
  families: Record<ContributionFamily, { H?: number; count: number }>;
  /** surface de référence (Σ qty des termes surfaciques b > 0, multiplicité comprise) */
  area: number;
  Umean?: number;
  notEntered: Contribution[];
  notApplicable: Contribution[];
  flagged: Contribution[];
  /** formule littérale et avec valeurs, les trois familles toujours écrites */
  formula: string;
  withValues: string;
}

const sum = (xs: Array<number | undefined>) => (xs.some((x) => x === undefined) ? undefined : xs.reduce((s: number, x) => s + (x as number), 0));

/**
 * Contrôles sans correction : ψ / χ négatif (convention à vérifier) ; raccord déjà dans un U déclaré (le terme passe en
 * « non applicable », avec sa raison) ; b ≠ 1 sans justification.
 */
export function checkContributions(cs: Contribution[], declared: Map<string, { covers: string[]; source: string }> = new Map()): Contribution[] {
  return cs.map((c) => {
    const flags = new Set(c.flags);
    let out: Contribution = c;
    if (c.family !== 'surface' && c.coef !== undefined && c.coef < 0) flags.add('negative');
    if (c.b !== 1 && !c.bSource) flags.add('b-unjustified');
    const d = c.wall ? declared.get(c.wall) : undefined;
    if (c.family === 'linear' && c.kind && d?.covers.includes(c.kind) && c.state === 'computed') {
      flags.add('double-count');
      out = { ...c, state: 'not-applicable', reason: `déjà compris dans le U déclaré de « ${c.wall} » (${d.source}) : pas compté une seconde fois` };
    }
    return { ...out, flags: [...flags] };
  });
}

export function balanceOf(cs: Contribution[]): Balance {
  const fam = (f: ContributionFamily) => cs.filter((c) => c.family === f);
  const families = {
    surface: { H: sum(fam('surface').map(contributionH)), count: fam('surface').length },
    linear: { H: sum(fam('linear').map(contributionH)), count: fam('linear').length },
    point: { H: sum(fam('point').map(contributionH)), count: fam('point').length },
  };
  const H = sum([families.surface.H, families.linear.H, families.point.H]);
  const area = fam('surface')
    .filter((c) => c.state !== 'not-applicable' && c.b > 0 && c.adjacent !== 'batiment-chauffe')
    .reduce((s, c) => s + (c.qty ?? 0) * c.multiplicity, 0);
  const f = (v?: number) => (v === undefined ? '?' : num(v, 2));
  return {
    ...(H !== undefined ? { H } : {}),
    families,
    area,
    ...(H !== undefined && area > 0 ? { Umean: H / area } : {}),
    notEntered: cs.filter((c) => contributionH(c) === undefined),
    notApplicable: cs.filter((c) => c.state === 'not-applicable'),
    flagged: cs.filter((c) => c.flags.length),
    formula: 'H_T = Σ b·U·A·n + Σ b·ψ·l·n + Σ b·χ·n',
    withValues: `H_T = ${f(families.surface.H)} (surfacique) + ${f(families.linear.H)} (linéique) + ${f(families.point.H)} (ponctuel) = ${f(H)} W/K`,
  };
}

const ELEMENT_FR: Record<string, string> = { wall: 'Murs', roof: 'Toiture', floor: 'Plancher', door: 'Portes', glazing: 'Vitrages' };
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

/**
 * Termes d'une étude Viewbox : faces regroupées par paroi, type de mur, b et côté (deux faces à b différents restent
 * deux lignes), endroits de pont regroupés par type, ψ et b, points 3D, pieds et traversées.
 */
export function studyContributions(r: StudyResult, wallName: (key: string) => string = (k) => k): Contribution[] {
  const out: Contribution[] = [];
  const groups = new Map<string, Contribution & { faces: number }>();
  for (const t of r.surfaceTerms ?? []) {
    const adjacent: Adjacent = t.party ? 'batiment-chauffe' : t.b === 0 ? 'batiment-chauffe' : Math.abs(t.b - 1) > 1e-9 ? 'local-non-chauffe' : 'exterieur';
    const key = [t.element, t.wall ?? '', r6(t.b), adjacent, t.U ?? 'x', t.entered ? 'saisi' : ''].join('|');
    const g = groups.get(key);
    if (g) {
      g.qty = (g.qty ?? 0) + t.area;
      g.faces += 1;
      continue;
    }
    groups.set(key, {
      id: `S:${key}`,
      family: 'surface',
      label: `${ELEMENT_FR[t.element] ?? t.element}${t.wall && t.element === 'wall' ? ` — ${wallName(t.wall)}` : ''}`,
      qty: t.area,
      ...(t.U !== undefined ? { coef: t.U } : {}),
      multiplicity: 1,
      b: r6(t.b),
      ...(t.party ? { bSource: 'contre un bâtiment chauffé : b selon sa température (0 sans description)' } : t.unheatedBox ? { bSource: 'contre une box non chauffée de l’installation' } : Math.abs(t.b - 1) > 1e-9 ? { bSource: 'local non chauffé (b saisi pour le côté)' } : {}),
      adjacent,
      convention: 'exterieure',
      method: t.element === 'roof' || t.element === 'floor' ? 'calcul 2D d’une période (EN ISO 10211, EN ISO 6946 § 6.7.1)' : t.element === 'door' || t.element === 'glazing' ? 'U saisi ou classe (fiche à confirmer)' : 'EN ISO 6946 (calcul 2D pour une ossature métallique)',
      methodKey: t.element === 'roof' || t.element === 'floor' ? 'period2d' : t.element === 'door' || t.element === 'glazing' ? 'entered' : 'iso6946',
      state: t.U === undefined ? 'not-entered' : 'computed',
      flags: [],
      kind: t.element,
      ...(t.wall ? { wall: t.wall } : {}),
      ...(t.party ? { reason: 'hors de la surface de référence du U moyen (perte comptée dans H_T)' } : {}),
      ...(t.entered ? { reason: 'surface saisie à la main (remplace le modèle)' } : {}),
      faces: 1,
    });
  }
  for (const g of groups.values()) {
    const { faces, ...c } = g;
    out.push({ ...c, count: faces, label: `${c.label}${faces > 1 ? ` (${faces} faces)` : ''}${c.b !== 1 ? ` — b ${num(c.b, 2)}` : ''}` });
  }
  // endroits de pont regroupés : type × ψ × b (somme exacte de ψ·b·l)
  const lin = new Map<string, Contribution & { n: number }>();
  for (const l of r.locations) {
    const b = l.b ?? 1;
    const key = [l.cls, l.psi === undefined ? 'x' : r6(l.psi), r6(b)].join('|');
    const g = lin.get(key);
    if (g) {
      g.qty = (g.qty ?? 0) + l.length;
      g.n += 1;
      continue;
    }
    const br = r.bridges.find((x) => x.cls === l.cls);
    lin.set(key, {
      id: `L:${key}`,
      family: 'linear',
      label: br?.label ?? l.cls,
      qty: l.length,
      ...(l.psi !== undefined ? { coef: l.psi } : {}),
      multiplicity: 1,
      b: r6(b),
      ...(Math.abs(b - 1) > 1e-9 ? { bSource: 'endroit contre un bâtiment chauffé ou un local non chauffé' } : {}),
      adjacent: b < 1e-9 ? 'batiment-chauffe' : Math.abs(b - 1) > 1e-9 ? 'local-non-chauffe' : 'exterieur',
      convention: 'exterieure',
      method: 'calcul 2D EN ISO 10211:2017 (volumes finis)',
      methodKey: 'fv2d',
      state: l.psi === undefined ? 'not-entered' : 'computed',
      status: l.quality === 'incomplete' ? 'missing' : l.quality,
      flags: [],
      kind: l.cls,
      ...(l.wall ? { wall: l.wall } : {}),
      n: 1,
    });
  }
  for (const g of lin.values()) {
    const { n, ...c } = g;
    out.push({ ...c, count: n, label: `${c.label} (${n} endroit${n > 1 ? 's' : ''})${c.b !== 1 ? ` — b ${num(c.b, 2)}` : ''}` });
  }
  const pose = r.postes.find((p) => p.key === 'door-install');
  if (pose)
    out.push({ id: 'L:door-install', family: 'linear', label: pose.label, qty: pose.qty, ...(pose.value !== undefined ? { coef: pose.value } : {}), multiplicity: 1, b: 1, adjacent: 'exterieur', convention: 'exterieure', method: 'ψ supposé (à calculer avec le dormant réel)', methodKey: 'assumed', state: 'computed', status: 'suggested', flags: [], kind: 'door-install' });
  for (const p of r.points ?? [])
    out.push({
      id: `P:${p.kind}.${p.zone}`,
      family: 'point',
      label: p.label,
      qty: 1,
      ...(p.chi !== undefined ? { coef: p.chi } : {}),
      multiplicity: p.count,
      b: 1,
      adjacent: 'exterieur',
      convention: 'exterieure',
      method: 'calcul 3D EN ISO 10211:2017 § 10.4',
      methodKey: 'fv3d',
      state: p.chi === undefined ? 'not-entered' : 'computed',
      status: p.quality === 'incomplete' ? 'missing' : p.quality,
      flags: [],
      kind: `${p.kind}.${p.zone}`,
      ...(p.missing?.length ? { reason: p.missing.join(', ') } : {}),
    });
  for (const e of r.elements ?? [])
    out.push({
      id: `P:element.${e.id}`,
      family: 'point',
      label: e.name,
      qty: 1,
      ...(e.chi !== undefined ? { coef: e.chi } : {}),
      multiplicity: e.count,
      b: 1,
      adjacent: 'exterieur',
      convention: 'exterieure',
      method: 'calcul 3D (avec / sans l’élément, même modèle)',
      methodKey: 'element3d',
      state: e.chi === undefined ? 'not-entered' : 'computed',
      status: e.chi === undefined ? 'missing' : e.quality === 'ok' ? 'ok' : 'suggested',
      flags: [],
      kind: 'element',
      ...(e.missing.length ? { reason: e.missing.join(', ') } : {}),
    });
  return checkContributions(out);
}

/**
 * Termes d'une étude « bâtiment saisi » : une ligne par paroi (construction × b), une par baie, une par raccord
 * calculé. Le plancher garde sa méthode (EN ISO 13370 sur sol / vide sanitaire, b saisi sur local non chauffé).
 */
export function genericContributions(r: GenericStudyResult): Contribution[] {
  const out: Contribution[] = [];
  for (const x of r.surfaces) {
    const floorKind = x.element === 'floor' ? x.from : undefined;
    const adjacent: Adjacent = x.party ? 'batiment-chauffe' : floorKind === 'ground' ? 'sol' : floorKind === 'crawl' ? 'vide-sanitaire' : floorKind === 'unheated' || Math.abs(x.b - 1) > 1e-9 ? 'local-non-chauffe' : 'exterieur';
    const opening = x.element === 'window' || x.element === 'door';
    out.push({
      id: `S:${x.key}`,
      family: 'surface',
      label: x.label,
      qty: x.area,
      ...(x.U !== undefined ? { coef: x.U } : {}),
      multiplicity: 1,
      b: r6(x.b),
      ...(x.bSource ? { bSource: x.bSource } : Math.abs(x.b - 1) > 1e-9 ? { bSource: 'b saisi pour le plancher sur local non chauffé' } : {}),
      ...(x.party ? { reason: 'hors de la surface de référence du U moyen (perte comptée dans H_T)' } : {}),
      adjacent,
      convention: 'exterieure',
      method: floorKind === 'ground' || floorKind === 'crawl' ? 'EN ISO 13370' : opening ? 'EN ISO 10077-1 simplifiée ou U saisi' : 'EN ISO 6946 (période 2D pour une ossature)',
      methodKey: floorKind === 'ground' || floorKind === 'crawl' ? 'iso13370' : opening ? 'entered' : 'iso6946',
      state: x.U === undefined ? 'not-entered' : 'computed',
      flags: [],
      kind: x.element === 'window' ? 'glazing' : x.element,
      ...(x.construction ? { wall: x.construction } : {}),
    });
  }
  for (const j of r.junctions)
    out.push({
      id: `L:${j.key}`,
      family: 'linear',
      label: j.label,
      qty: j.length,
      ...(j.psi !== undefined ? { coef: j.psi } : {}),
      multiplicity: 1,
      b: 1,
      adjacent: j.kind.startsWith('wall-floor-ground') ? 'sol' : 'exterieur',
      convention: 'exterieure',
      method: j.override ? `catalogue : ${j.override.source}` : 'calcul 2D EN ISO 10211:2017 (volumes finis)',
      methodKey: j.override ? 'catalogue' : 'fv2d',
      state: j.psi === undefined ? 'not-entered' : 'computed',
      ...(j.override ? { status: 'suggested' as const } : {}),
      flags: [],
      kind: j.kind,
      wall: j.wall,
      ...(j.missing.length ? { reason: j.missing.join(', ') } : {}),
    });
  return checkContributions(out);
}

/** Texte du contrôle signalé (écran, rapport). */
export const FLAG_TEXT: Record<Contribution['flags'][number], string> = {
  negative: 'valeur négative gardée : contrôler la convention dimensionnelle (dimensions extérieures : un ψ négatif est normal à un angle sortant)',
  'double-count': 'déjà compris dans un U déclaré : pas compté une seconde fois',
  'b-unjustified': 'facteur b ≠ 1 sans justification saisie',
};
