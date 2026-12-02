// Membranes et accessoires de mise en œuvre (T14) : pare-vapeur, frein-vapeur hygrovariable, pare-pluie, rubans
// d'étanchéité à l'air, ruban aluminium (joints du PIR à parement alu), mousse PU, mastic, membrane liquide.
// A. Pinchart 01.12.2026 : « prends ceux de Soudal et Würth ». Les sites des deux fabricants n'étaient pas joignables
// depuis la session de développement : chaque entrée donne la famille de produit et la marque, **sans aucune valeur**
// (sd, longueur de rouleau, volume) — statut « missing » : la valeur se saisit depuis la fiche technique (Réglages ›
// 🌡 Bibliothèque thermique › produit › modifier) ou par « 🔎 Chercher une fiche (IA) », qui recopie la fiche avec
// sa source. Le nom exact (référence commerciale) est aussi à préciser à ce moment-là.
import type { AccessoryRole, Source, ThermalProduct } from '../core/types';

const D = '2026-12-01';
const TODO = (brand: string): Source => ({
  kind: 'datasheet',
  ref: `${brand} — fiche technique à relire (référence exacte, sd, conditionnement)`,
  date: D,
  note: 'site du fabricant non joignable depuis la session de développement : valeurs à saisir depuis la fiche, ou recherche IA de la fiche dans l’app',
});

const acc = (key: string, brand: string, name: string, kind: ThermalProduct['kind'], role: AccessoryRole, side: 'interior' | 'exterior' | 'both'): ThermalProduct => ({
  key,
  brand,
  name,
  kind,
  thicknesses: [],
  family: 'membrane',
  accessory: { role, side },
  source: TODO(brand),
  status: 'missing',
});

export const ACCESSORIES: ThermalProduct[] = [
  // Würth — gamme de membranes WÜTOP (pare-vapeur, frein-vapeur, pare-pluie)
  acc('WURTH-PARE-VAPEUR', 'Würth', 'Pare-vapeur (membrane intérieure, gamme WÜTOP — référence à préciser)', 'membrane', 'vapour', 'interior'),
  acc('WURTH-FREIN-HYGRO', 'Würth', 'Frein-vapeur hygrovariable (gamme WÜTOP — référence à préciser)', 'membrane', 'hygrovariable', 'interior'),
  acc('WURTH-PARE-PLUIE', 'Würth', 'Pare-pluie / écran de sous-toiture ouvert à la diffusion (gamme WÜTOP — référence à préciser)', 'membrane', 'breather', 'exterior'),
  acc('WURTH-PARE-PLUIE-UV', 'Würth', 'Écran de façade résistant aux UV, pour bardage à joints ouverts (référence à préciser)', 'membrane', 'breather', 'exterior'),
  acc('WURTH-RUBAN-INT', 'Würth', 'Ruban adhésif d’étanchéité à l’air intérieur (référence à préciser)', 'tape', 'airtight-tape', 'interior'),
  acc('WURTH-RUBAN-EXT', 'Würth', 'Ruban adhésif extérieur pour pare-pluie (référence à préciser)', 'tape', 'exterior-tape', 'exterior'),
  acc('WURTH-RUBAN-ALU', 'Würth', 'Ruban aluminium (joints des isolants à parement alu) (référence à préciser)', 'tape', 'alu-tape', 'interior'),
  acc('WURTH-MOUSSE-PU', 'Würth', 'Mousse PU de calfeutrement (référence à préciser)', 'foam', 'foam', 'both'),
  acc('WURTH-MASTIC', 'Würth', 'Mastic d’étanchéité (référence à préciser)', 'sealant', 'sealant', 'both'),
  // Soudal — Soudal Window System (membranes et rubans de raccord), Soudatight (membrane liquide), Soudafoam
  acc('SOUDAL-MEMBRANE-INT', 'Soudal', 'Membrane de raccord intérieure, étanche à l’air et à la vapeur (Soudal Window System — référence à préciser)', 'membrane', 'vapour', 'interior'),
  acc('SOUDAL-MEMBRANE-EXT', 'Soudal', 'Membrane de raccord extérieure, ouverte à la diffusion (Soudal Window System — référence à préciser)', 'membrane', 'breather', 'exterior'),
  acc('SOUDAL-RUBAN-INT', 'Soudal', 'Ruban d’étanchéité à l’air intérieur (référence à préciser)', 'tape', 'airtight-tape', 'interior'),
  acc('SOUDAL-RUBAN-ALU', 'Soudal', 'Ruban aluminium (joints des isolants à parement alu) (référence à préciser)', 'tape', 'alu-tape', 'interior'),
  acc('SOUDAL-SOUDATIGHT', 'Soudal', 'Membrane liquide d’étanchéité à l’air (Soudatight — référence à préciser)', 'sealant', 'liquid-membrane', 'both'),
  acc('SOUDAL-SOUDAFOAM', 'Soudal', 'Mousse PU de calfeutrement (Soudafoam — référence à préciser)', 'foam', 'foam', 'both'),
  acc('SOUDAL-MASTIC', 'Soudal', 'Mastic d’étanchéité (référence à préciser)', 'sealant', 'sealant', 'both'),
  acc('SOUDAL-JOINT-MOUSSE', 'Soudal', 'Bande de joint pré-comprimée (Soudaband — référence à préciser)', 'tape', 'joint-tape', 'both'),
];
