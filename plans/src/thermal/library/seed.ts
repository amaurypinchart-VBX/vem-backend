// Base de départ de la bibliothèque thermique (code du module). Les entrées enregistrées en base la complètent ou la
// remplacent (merge.ts). Ne jamais y mettre une valeur sans source : statut « missing » si on ne sait pas.
import type { ThermalSeed } from './merge';
import { mergeThermal } from './merge';
import { MATERIALS } from './materials.data';
import { PRODUCTS } from './products.data';
import { CONSTRUCTIONS } from './constructions';
import { viewboxPresets } from '../core/presets';

export const THERMAL_SEED: ThermalSeed = {
  materials: MATERIALS,
  products: PRODUCTS,
  constructions: CONSTRUCTIONS,
  details: viewboxPresets(),
};

/** Bibliothèque du module seul (tests, hors ligne). */
export const seedLibrary = () => mergeThermal(THERMAL_SEED, []);
