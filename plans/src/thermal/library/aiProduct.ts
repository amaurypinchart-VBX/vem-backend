// Fiche produit trouvée par l'IA (POST /thermal/ai/product) → produit de la bibliothèque « à vérifier ». L'IA ne
// donne que des valeurs recopiées d'une page, chacune avec son adresse et un extrait ; le serveur dit si la valeur
// figure dans un extrait exact de la recherche (citation), seulement dans l'extrait recopié (quote) ou nulle part (no).
// Seules les valeurs gardées par l'utilisateur entrent dans le produit, qui reste « à vérifier » (statut suggested)
// jusqu'à la confirmation sur la source. Pur.
import type { ProductKind, Source, ThermalProduct } from '../core/types';

export type Verified = 'citation' | 'quote' | 'no';
export interface AiCheck {
  verified: Verified;
  missing: number[];
}
export interface AiSourced {
  url: string;
  title: string;
  quote: string;
}
export interface AiNum extends AiSourced {
  value: number;
  check: AiCheck;
}

/** Réponse du serveur. */
export interface AiProductAnswer {
  brand: string;
  name: string;
  kind: ProductKind;
  family: ThermalProduct['family'] | null;
  thicknesses: (AiSourced & { values: number[]; check: AiCheck }) | null;
  lambdaD: AiNum | null;
  lambdaDesign: AiNum | null;
  declaredU: Array<AiSourced & { t: number; U: number; rs: number | null; check: AiCheck }>;
  Ud: AiNum | null;
  Uw: AiNum | null;
  mu: AiNum | null;
  rho: AiNum | null;
  euroclass: (AiSourced & { text: string }) | null;
  questions: string[];
  notes: string;
  sources: Array<{ url: string; title: string }>;
  usage?: { costUsd: number | null; durationMs: number };
}

/** Une ligne du tableau de revue : un champ, sa valeur, d'où elle vient, si elle est confirmée par la recherche. */
export interface AiRow {
  id: string;
  label: string;
  text: string;
  url: string;
  title: string;
  quote: string;
  verified: Verified;
}

const fr = (v: number) => String(v).replace('.', ',');

/** Lignes à revoir, dans l'ordre d'affichage. */
export function aiRows(a: AiProductAnswer): AiRow[] {
  const rows: AiRow[] = [];
  const n = (id: string, label: string, f: AiNum | null, unit: string) => {
    if (f) rows.push({ id, label, text: `${fr(f.value)} ${unit}`.trim(), url: f.url, title: f.title, quote: f.quote, verified: f.check.verified });
  };
  n('lambdaD', 'λD déclaré', a.lambdaD, 'W/mK');
  n('lambdaDesign', 'λ de calcul', a.lambdaDesign, 'W/mK');
  if (a.thicknesses?.values.length)
    rows.push({ id: 'thicknesses', label: 'Épaisseurs', text: `${a.thicknesses.values.map(fr).join(', ')} mm`, url: a.thicknesses.url, title: a.thicknesses.title, quote: a.thicknesses.quote, verified: a.thicknesses.check.verified });
  a.declaredU.forEach((d, i) =>
    rows.push({ id: `declaredU:${i}`, label: `U déclaré ${fr(d.t)} mm`, text: `${fr(d.U)} W/m²K${d.rs !== null ? ` (Rsi + Rse ${fr(d.rs)})` : ''}`, url: d.url, title: d.title, quote: d.quote, verified: d.check.verified }),
  );
  n('Ud', 'Ud (porte)', a.Ud, 'W/m²K');
  n('Uw', 'Uw (fenêtre)', a.Uw, 'W/m²K');
  n('mu', 'μ (diffusion)', a.mu, '');
  n('rho', 'Masse volumique', a.rho, 'kg/m³');
  if (a.euroclass?.text) rows.push({ id: 'euroclass', label: 'Euroclasse', text: a.euroclass.text, url: a.euroclass.url, title: a.euroclass.title, quote: a.euroclass.quote, verified: 'quote' });
  return rows;
}

/** Valeurs cochées d'office : seulement celles retrouvées dans un extrait exact de la page (comme la structure). */
export const defaultKept = (rows: AiRow[]) => new Set(rows.filter((r) => r.verified === 'citation').map((r) => r.id));

/** Produit « à vérifier » construit avec les valeurs gardées ; la source = la page de la première valeur gardée. */
export function productFromAnswer(a: AiProductAnswer, kept: Set<string>, meta: { key: string; date: string; by: string }): ThermalProduct {
  const rows = aiRows(a).filter((r) => kept.has(r.id));
  const first = rows.find((r) => r.url) ?? rows[0];
  const pages = [...new Set(rows.map((r) => r.url).filter(Boolean))];
  const source: Source = {
    kind: 'ai',
    ref: first?.title || a.sources[0]?.title || `${a.brand} ${a.name}`.trim(),
    url: first?.url || a.sources[0]?.url,
    quote: rows
      .map((r) => r.quote)
      .filter(Boolean)
      .join(' … ')
      .slice(0, 1500),
    date: meta.date,
    by: meta.by,
    note: `fiche trouvée par l’IA (recherche internet) — à vérifier sur la source${pages.length > 1 ? ` ; pages : ${pages.join(' ; ')}` : ''}${a.notes ? ` ; ${a.notes}` : ''}`.slice(0, 1500),
  };
  const take = (id: string, f: AiNum | null) => (f && kept.has(id) ? f.value : undefined);
  const declaredU = a.declaredU.filter((_, i) => kept.has(`declaredU:${i}`)).map((d) => ({ t: d.t, U: d.U, ...(d.rs !== null ? { rs: d.rs } : {}) }));
  const thicknesses = kept.has('thicknesses') && a.thicknesses ? a.thicknesses.values : declaredU.map((d) => d.t);
  const p: ThermalProduct = {
    key: meta.key,
    brand: a.brand,
    name: a.name,
    kind: a.kind,
    thicknesses,
    source,
    status: 'suggested',
  };
  const set = <K extends keyof ThermalProduct>(k: K, v: ThermalProduct[K] | undefined) => {
    if (v !== undefined) p[k] = v;
  };
  set('lambdaD', take('lambdaD', a.lambdaD));
  set('lambdaDesign', take('lambdaDesign', a.lambdaDesign));
  if (declaredU.length) p.declaredU = declaredU;
  set('Ud', take('Ud', a.Ud));
  set('Uw', take('Uw', a.Uw));
  set('mu', take('mu', a.mu));
  set('rho', take('rho', a.rho));
  if (kept.has('euroclass') && a.euroclass?.text) p.euroclass = a.euroclass.text;
  if (a.family) p.family = a.family;
  else if (a.kind === 'insulation' || a.kind === 'sandwich') p.family = 'insulation';
  return p;
}

/** « 100 = 0,18 ; 120 = 0,15 » ⇄ U déclarés (champ du formulaire produit). */
export function declaredUText(d: ThermalProduct['declaredU']): string {
  return (d ?? []).map((x) => `${fr(x.t)} = ${fr(x.U)}`).join(' ; ');
}
export function parseDeclaredU(text: string): ThermalProduct['declaredU'] {
  const out: NonNullable<ThermalProduct['declaredU']> = [];
  for (const part of text.split(/[;\n]+/)) {
    const m = part.match(/^\s*(\d+(?:[.,]\d+)?)\s*(?:mm)?\s*[=:→]\s*(\d+(?:[.,]\d+)?)\s*$/);
    if (!m) continue;
    const t = Number(m[1].replace(',', '.'));
    const U = Number(m[2].replace(',', '.'));
    if (t > 0 && U > 0 && U < 10) out.push({ t, U });
  }
  return out.length ? out : undefined;
}
