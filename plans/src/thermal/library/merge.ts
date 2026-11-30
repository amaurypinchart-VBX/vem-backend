// Bibliothèque thermique effective = base de départ du module (seed.ts) + entrées enregistrées en base
// (table thermal_library_items). Une ligne de même genre + clé remplace l'entrée du seed, jamais l'inverse
// (comme structure/core/libraryStore.ts). Fonctions pures.
import type { Construction, ThermalKind, ThermalMaterial, ThermalProduct } from '../core/types';
import type { DetailSpec, MaterialLookup } from '../core/detail';

export interface ThermalLibrary {
  materials: Map<string, ThermalMaterial>;
  products: Map<string, ThermalProduct>;
  constructions: Map<string, Construction>;
  details: Map<string, DetailSpec>;
  /** origine de chaque entrée (« kind:key ») : base de départ, base modifiée, ajoutée */
  origin: Map<string, 'seed' | 'override' | 'user'>;
  /** id de la ligne en base (« kind:key ») */
  ids: Map<string, string>;
  disabled: Set<string>;
}

/** Ligne de la table telle que renvoyée par GET /thermal/library. */
export interface ThermalLibraryRow {
  id: string;
  kind: ThermalKind;
  key: string;
  name: string;
  data: Record<string, unknown>;
  status: string;
  disabled: boolean;
  confirmedBy: string | null;
  confirmedAt: string | null;
  updatedAt?: string;
}

/** Corps envoyé à POST /thermal/library. */
export interface ThermalLibraryPayload {
  kind: ThermalKind;
  key: string;
  name: string;
  status: string;
  data: Record<string, unknown>;
  disabled?: boolean;
}

export interface ThermalSeed {
  materials: ThermalMaterial[];
  products: ThermalProduct[];
  constructions: Construction[];
  details: DetailSpec[];
}

export const libKey = (kind: ThermalKind, key: string) => `${kind}:${key}`;

export function mergeThermal(seed: ThermalSeed, rows: ThermalLibraryRow[]): ThermalLibrary {
  const lib: ThermalLibrary = {
    materials: new Map(seed.materials.map((m) => [m.key, m])),
    products: new Map(seed.products.map((p) => [p.key, p])),
    constructions: new Map(seed.constructions.map((c) => [c.key, c])),
    details: new Map(seed.details.map((d) => [d.key, d])),
    origin: new Map(),
    ids: new Map(),
    disabled: new Set(),
  };
  for (const m of seed.materials) lib.origin.set(libKey('material', m.key), 'seed');
  for (const p of seed.products) lib.origin.set(libKey('product', p.key), 'seed');
  for (const c of seed.constructions) lib.origin.set(libKey('construction', c.key), 'seed');
  for (const d of seed.details) lib.origin.set(libKey('detail', d.key), 'seed');
  for (const r of rows) {
    const k = libKey(r.kind, r.key);
    const data = { ...(r.data ?? {}), key: r.key } as Record<string, unknown>;
    const wasSeed = lib.origin.get(k) === 'seed';
    if (r.kind === 'material') lib.materials.set(r.key, { ...(data as unknown as ThermalMaterial), status: (r.status as ThermalMaterial['status']) || 'suggested' });
    else if (r.kind === 'product') lib.products.set(r.key, { ...(data as unknown as ThermalProduct), status: (r.status as ThermalProduct['status']) || 'suggested' });
    else if (r.kind === 'construction') lib.constructions.set(r.key, data as unknown as Construction);
    else if (r.kind === 'detail') lib.details.set(r.key, data as unknown as DetailSpec);
    else continue;
    lib.origin.set(k, wasSeed ? 'override' : 'user');
    lib.ids.set(k, r.id);
    if (r.disabled) lib.disabled.add(k);
  }
  return lib;
}

/** Entrée enregistrable (matériau, produit, paroi type, détail…). */
export type ThermalEntryInput = { key: string };

/** Entrée → corps d'enregistrement. */
export function thermalPayload<T extends ThermalEntryInput>(kind: ThermalKind, input: T, disabled?: boolean): ThermalLibraryPayload {
  const entry = input as unknown as { key: string; name?: unknown; status?: unknown } & Record<string, unknown>;
  const name =
    typeof entry.name === 'string'
      ? entry.name
      : entry.name && typeof entry.name === 'object' && 'fr' in (entry.name as object)
        ? String((entry.name as { fr: string }).fr)
        : entry.key;
  const { key, ...rest } = entry;
  return { kind, key, name: name.slice(0, 200), status: typeof entry.status === 'string' ? entry.status : 'known', data: rest, disabled };
}

/** λ, famille et statut d'une clé de matériau ou de produit (régions des détails 2D). */
export function materialLookup(lib: ThermalLibrary): MaterialLookup {
  return (key: string) => {
    const m = lib.materials.get(key);
    if (m) return { lambda: m.lambda, family: m.family, name: m.name.fr, status: m.status };
    const p = lib.products.get(key);
    if (p) return { lambda: p.lambdaDesign ?? p.lambdaD, family: p.family ?? 'insulation', name: `${p.brand ? p.brand + ' ' : ''}${p.name}`, status: p.status };
    return undefined;
  };
}

/** Nom affiché d'un matériau ou d'un produit. */
export function refName(lib: ThermalLibrary, ref: { material?: string; product?: string }, lang: 'fr' | 'de' | 'en' = 'fr'): string {
  if (ref.product) {
    const p = lib.products.get(ref.product);
    return p ? `${p.brand ? p.brand + ' ' : ''}${p.name}` : `produit inconnu (${ref.product})`;
  }
  if (ref.material) {
    const m = lib.materials.get(ref.material);
    return m ? m.name[lang] || m.name.fr : `matériau inconnu (${ref.material})`;
  }
  return '—';
}
