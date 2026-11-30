// Bibliothèque thermique effective dans l'interface : base de départ du module + entrées en base (GET /thermal/library),
// droits d'écriture (admin, responsable technique, ingénieur), enregistrement / suppression.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { VemUser } from '../../api/vem';
import { vem } from '../../api/vem';
import type { ThermalEntryInput, ThermalLibrary, ThermalLibraryRow } from '../../thermal/library/merge';
import { libKey, mergeThermal, thermalPayload } from '../../thermal/library/merge';
import { THERMAL_SEED } from '../../thermal/library/seed';
import type { ThermalKind } from '../../thermal/core/types';

export const THERMAL_EDITORS = ['admin', 'technical_manager', 'engineer'];

export interface ThermalLibraryState {
  lib: ThermalLibrary;
  rows: ThermalLibraryRow[];
  canEdit: boolean;
  me: VemUser | null;
  error: string;
  loaded: boolean;
  save: <T extends ThermalEntryInput>(kind: ThermalKind, entry: T, disabled?: boolean) => Promise<void>;
  remove: (kind: ThermalKind, key: string) => Promise<void>;
  refresh: () => Promise<void>;
}

export function useThermalLibrary(): ThermalLibraryState {
  const [rows, setRows] = useState<ThermalLibraryRow[]>([]);
  const [me, setMe] = useState<VemUser | null>(null);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const refresh = useCallback(async () => {
    try {
      setRows(await vem.thermalLibrary());
      setError('');
    } catch (e) {
      setError(`Bibliothèque en ligne non chargée (${(e as Error).message}) : base du module seulement.`);
    } finally {
      setLoaded(true);
    }
  }, []);
  useEffect(() => {
    void refresh();
    vem.me().then(setMe).catch(() => {});
  }, [refresh]);
  const lib = useMemo(() => mergeThermal(THERMAL_SEED, rows), [rows]);
  const canEdit = THERMAL_EDITORS.includes(me?.role ?? '');
  const save = useCallback(
    async <T extends ThermalEntryInput>(kind: ThermalKind, entry: T, disabled?: boolean) => {
      const row = await vem.saveThermalEntry(thermalPayload(kind, entry, disabled));
      setRows((rs) => [...rs.filter((r) => !(r.kind === row.kind && r.key === row.key)), row]);
    },
    [],
  );
  const remove = useCallback(
    async (kind: ThermalKind, key: string) => {
      const id = lib.ids.get(libKey(kind, key));
      if (!id) return;
      await vem.deleteThermalEntry(id);
      setRows((rs) => rs.filter((r) => r.id !== id));
    },
    [lib],
  );
  return { lib, rows, canEdit, me, error, loaded, save, remove, refresh };
}

/** Options d'un sélecteur de matériau / produit (valeur « m:CLÉ » / « p:CLÉ »). */
export function materialOptions(lib: ThermalLibrary, opts: { products?: boolean; void?: boolean } = {}) {
  const groups: Array<{ label: string; items: Array<{ value: string; label: string; status: string }> }> = [];
  const fam: Record<string, string> = {
    insulation: 'Isolants',
    steel: 'Métaux',
    aluminium: 'Métaux',
    stainless: 'Métaux',
    timber: 'Bois',
    board: 'Panneaux et revêtements',
    membrane: 'Membranes',
    glass: 'Verre',
    air: 'Air',
    concrete: 'Béton',
    polymer: 'Polymères',
    other: 'Autres',
  };
  const by = new Map<string, Array<{ value: string; label: string; status: string }>>();
  for (const m of lib.materials.values()) {
    if (lib.disabled.has(libKey('material', m.key))) continue;
    const g = fam[m.family] ?? 'Autres';
    if (!by.has(g)) by.set(g, []);
    by.get(g)!.push({ value: `m:${m.key}`, label: `${m.name.fr}${m.lambda !== undefined ? ` — λ ${String(m.lambda).replace('.', ',')}` : ''}`, status: m.status });
  }
  if (opts.products !== false) {
    const items: Array<{ value: string; label: string; status: string }> = [];
    for (const p of lib.products.values()) {
      if (lib.disabled.has(libKey('product', p.key)) || p.kind === 'door' || p.kind === 'window') continue;
      items.push({ value: `p:${p.key}`, label: `${p.brand ? p.brand + ' ' : ''}${p.name}`, status: p.status });
    }
    if (items.length) groups.push({ label: 'Produits de marque', items });
  }
  for (const [label, items] of by) groups.push({ label, items: items.sort((a, b) => a.label.localeCompare(b.label)) });
  if (opts.void) groups.unshift({ label: 'Air', items: [{ value: 'm:VOID', label: 'Vide (air : intérieur, extérieur ou cavité fermée)', status: 'known' }] });
  return groups;
}

export const STATUS_BADGE: Record<string, { cls: string; label: string }> = {
  known: { cls: 'ok', label: 'vérifié' },
  suggested: { cls: 'orange', label: 'à vérifier' },
  missing: { cls: 'ko', label: 'manquant' },
};
