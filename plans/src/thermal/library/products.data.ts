// Produits de la bibliothèque thermique (base de départ) : produits Viewbox / Spantech vus dans les modèles.
// Les valeurs viennent de la spec (fiches Kingspan citées en annexe B) ou des hypothèses de l'annexe A : statut
// « suggested » tant que la fiche du produit exact n'a pas été relue. Les produits du marché s'ajoutent depuis
// Réglages › Bibliothèque thermique (fiche / DoP, ou recherche IA en T9) — jamais de valeur inventée.
import type { Source, ThermalProduct } from '../core/types';

const D = '2026-11-30';
const KINGSPAN_QC: Source = {
  kind: 'datasheet',
  ref: 'Kingspan QuadCore KS1000RW / AWP — fiches techniques (spec annexe B)',
  url: 'https://www.kingspan.com/content/dam/kingspan/kip-west/wall-panels/quadcore-ks1000rw-wall-panel/kingspan-quadcore-ks1000rw-wall-panel-data-sheet-en-gb-ie.pdf',
  quote: 'λD 0,018 ; U ≈ 0,18–0,19 W/m²K à 100 mm selon le produit (résumé de la spec, fiche non relue dans la session)',
  date: D,
  note: 'confirmer sur la fiche du produit exact (référence, épaisseurs disponibles)',
};
const SPEC_A: Source = { kind: 'spec', ref: 'Spec étude thermique, annexe A (hypothèse du pré-calcul de Berne)', date: D, note: 'produit à identifier (fiche)' };

export const PRODUCTS: ThermalProduct[] = [
  {
    key: 'KINGSPAN-QUADCORE-100',
    brand: 'Kingspan',
    name: 'QuadCore — panneau de façade',
    kind: 'sandwich',
    thicknesses: [100],
    lambdaD: 0.018,
    layers: [
      { role: 'skin', thickness: 0.5, material: 'ACIER', name: 'peau acier' },
      { role: 'core', thickness: 0, name: 'âme QuadCore' },
      { role: 'skin', thickness: 0.5, material: 'ACIER', name: 'peau acier' },
    ],
    declaredU: [{ t: 100, U: 0.18 }],
    family: 'insulation',
    color: '#f2e8c9',
    source: KINGSPAN_QC,
    status: 'suggested',
  },
  {
    key: 'PANNEAU-TOIT-60',
    brand: 'Kingspan',
    name: 'Panneau sandwich de toiture 60 mm (Viewbox Light, entre traverses)',
    kind: 'sandwich',
    thicknesses: [60],
    lambdaD: 0.022,
    layers: [
      { role: 'skin', thickness: 0.5, material: 'ACIER' },
      { role: 'core', thickness: 0 },
      { role: 'skin', thickness: 0.5, material: 'ACIER' },
    ],
    family: 'insulation',
    source: SPEC_A,
    status: 'suggested',
  },
  {
    key: 'PANNEAU-TOIT-45',
    brand: '',
    name: 'Panneau sandwich de toiture 45 mm à tôles aluminium (Viewbox, sur les gîtes)',
    kind: 'sandwich',
    thicknesses: [45],
    lambdaD: 0.022,
    layers: [
      { role: 'skin', thickness: 0.5, material: 'ALU' },
      { role: 'core', thickness: 0 },
      { role: 'skin', thickness: 0.5, material: 'ALU' },
    ],
    family: 'insulation',
    source: { ...SPEC_A, note: 'tôles aluminium : A. Pinchart 01.12.2026 ; produit à identifier (fiche)' },
    status: 'suggested',
  },
  {
    key: 'NIDAPLAST-MUR',
    brand: 'Nidaplast',
    name: 'Mur Nidaplast (Viewbox)',
    kind: 'sandwich',
    thicknesses: [],
    family: 'polymer',
    source: { kind: 'user', ref: 'fiche à fournir', date: D },
    status: 'missing',
  },
  {
    key: 'PORTE-VIEWBOX',
    brand: 'Viewbox',
    name: 'Porte extérieure Viewbox',
    kind: 'door',
    thicknesses: [],
    source: { kind: 'user', ref: 'U de la porte à fournir (fabricant)', date: D },
    status: 'missing',
  },
];
