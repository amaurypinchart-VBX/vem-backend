// Systèmes constructifs types (T15) : parois de départ pour un bâtiment quelconque — ossature bois, metal stud,
// remplissage bois entre portiques acier (« métal acier puis bois dans les murs », A. Pinchart 01.12.2026), béton et
// maçonnerie isolés par l'extérieur ou par l'intérieur, CLT, toitures et planchers courants. Couches de l'intérieur
// vers l'extérieur (planchers : du dessus vers le dessous). Ce sont des exemples à adapter au projet : épaisseurs et
// produits à remplacer par ceux réellement posés ; sd des freins-vapeur laissés vides (fiche du produit choisi).
// Matériaux ajoutés : mêmes règles que materials.data.ts — valeur d'ordre de grandeur = « à vérifier », jamais
// présentée comme vérifiée ; valeur inconnue = λ absent (statut « missing »).
import type { Construction, MaterialFamily, Source, ThermalMaterial } from '../core/types';

const D = '2026-12-01';
const TYPICAL: Source = { kind: 'user', ref: 'valeur typique (ordre de grandeur)', date: D, note: 'générique : remplacer par la valeur déclarée du produit / du fabricant (EN 1745 pour les maçonneries)' };
const UNKNOWN: Source = { kind: 'user', ref: 'valeur dépendant du produit', date: D, note: 'λ à saisir depuis la fiche du fabricant' };
const SYS: Source = { kind: 'user', ref: 'système type VEM (T15), à adapter au projet', date: D };

const m = (
  key: string,
  fr: string,
  de: string,
  en: string,
  family: MaterialFamily,
  lambda: number | undefined,
  extra: Partial<ThermalMaterial> = {},
  source: Source = TYPICAL,
): ThermalMaterial => ({ key, name: { fr, de, en }, family, lambda, source: lambda === undefined ? UNKNOWN : source, status: lambda === undefined ? 'missing' : 'suggested', ...extra });

export const SYSTEM_MATERIALS: ThermalMaterial[] = [
  m('MACONNERIE-BRIQUE-1600', 'Maçonnerie de briques terre cuite (λ 0,65, ordre de grandeur)', 'Ziegelmauerwerk (λ 0,65, Größenordnung)', 'Clay brick masonry (λ 0.65, order of magnitude)', 'other', 0.65, { rho: 1600, cp: 1000, mu: 10 }),
  m('BLOC-BETON-CREUX', 'Blocs béton creux (λ selon le bloc)', 'Hohlblocksteine Beton (λ je nach Stein)', 'Hollow concrete blocks (λ depends on the block)', 'concrete', undefined, { mu: 10 }),
  m('BETON-CELLULAIRE-500', 'Béton cellulaire 500 kg/m³ (λ 0,13, ordre de grandeur)', 'Porenbeton 500 kg/m³ (λ 0,13, Größenordnung)', 'Aerated concrete 500 kg/m³ (λ 0.13, order of magnitude)', 'concrete', 0.13, { rho: 500, cp: 1000, mu: 8 }),
  m('CHAPE-CIMENT-2000', 'Chape ciment (λ 1,4, ordre de grandeur)', 'Zementestrich (λ 1,4, Größenordnung)', 'Cement screed (λ 1.4, order of magnitude)', 'concrete', 1.4, { rho: 2000, cp: 1000, mu: 15 }),
  m('ENDUIT-1800', 'Enduit / mortier (λ 1,0, ordre de grandeur)', 'Putz / Mörtel (λ 1,0, Größenordnung)', 'Render / mortar (λ 1.0, order of magnitude)', 'other', 1.0, { rho: 1800, cp: 1000, mu: 15 }),
  m('FIBRE-GYPSE-1150', 'Plaque fibre-gypse (λ 0,32, ordre de grandeur)', 'Gipsfaserplatte (λ 0,32, Größenordnung)', 'Gypsum fibre board (λ 0.32, order of magnitude)', 'board', 0.32, { rho: 1150, cp: 1100, mu: 13 }),
  m('VERRE-CELLULAIRE-041', 'Verre cellulaire (λ 0,041, ordre de grandeur)', 'Schaumglas (λ 0,041, Größenordnung)', 'Cellular glass (λ 0.041, order of magnitude)', 'insulation', 0.041, { rho: 115, cp: 1000, vapourTight: true }),
  m('FIBRE-BOIS-DENSE-046', 'Panneau fibre de bois dense (λ 0,046, ordre de grandeur)', 'Holzfaserplatte dicht (λ 0,046, Größenordnung)', 'Dense wood-fibre board (λ 0.046, order of magnitude)', 'insulation', 0.046, { rho: 230, cp: 2100, mu: 5 }),
];

const LAYERS = {
  plaster: { ref: { material: 'PLATRE-900' }, thickness: 12.5, role: 'finish' as const },
  vcl: { ref: { material: 'PARE-VAPEUR' }, thickness: 0.2, role: 'vapour-barrier' as const },
  breather: { ref: { material: 'PARE-PLUIE' }, thickness: 0.5, role: 'membrane' as const },
  vent: { ref: {}, thickness: 30, role: 'air' as const, air: 'ventilated' as const },
  cladding: { ref: { material: 'BOIS-RESINEUX-500' }, thickness: 20, role: 'cladding' as const },
  render: { ref: { material: 'ENDUIT-1800' }, thickness: 10, role: 'finish' as const },
};

const timberFrame = (key: string, name: string, note: string): Construction => ({
  key,
  name,
  element: 'wall',
  layers: [
    LAYERS.plaster,
    { ref: { material: 'OSB-650' }, thickness: 15, role: 'board', note: 'frein-vapeur et étanchéité à l’air : joints scotchés (sd selon la fiche du panneau)' },
    { ref: { material: 'LAINE-ROCHE-035' }, thickness: 160, role: 'insulation' },
    LAYERS.breather,
    LAYERS.vent,
    LAYERS.cladding,
  ],
  framing: { material: 'BOIS-RESINEUX-500', width: 60, depth: 160, spacing: 625, layer: 2, name: 'KVH 60 × 160' },
  placement: 'replace-drawn',
  note,
  source: SYS,
});

export const SYSTEM_CONSTRUCTIONS: Construction[] = [
  // ─── murs ───
  timberFrame('SYS-MUR-OSSATURE-BOIS-160', 'Mur ossature bois KVH 60 × 160 e = 625, laine 160, OSB 15 intérieur, pare-pluie, bardage ventilé', 'Ossature bois : OSB intérieur à joints scotchés = étanchéité à l’air et frein-vapeur ; extérieur ouvert (pare-pluie) ⇒ séchage vers l’extérieur.'),
  timberFrame(
    'SYS-MUR-ACIER-REMPLISSAGE-BOIS',
    'Remplissage ossature bois entre portiques acier (KVH 60 × 160, laine 160, OSB 15, bardage ventilé)',
    'Bâtiment à structure acier, murs en ossature bois entre les poteaux (A. Pinchart 01.12.2026). Les poteaux acier dans le mur sont des ponts thermiques du bâtiment (« poteaux » de la saisie), pas de cette paroi.',
  ),
  {
    key: 'SYS-MUR-METAL-STUD-C100',
    name: 'Mur metal stud C 100 × 50 × 1,0 e = 600, laine 100, isolant extérieur continu 60, enduit',
    element: 'wall',
    layers: [
      LAYERS.plaster,
      LAYERS.vcl,
      { ref: { material: 'LAINE-ROCHE-035' }, thickness: 100, role: 'insulation' },
      { ref: { material: 'FIBRE-CIMENT-1400' }, thickness: 12, role: 'board' },
      { ref: { material: 'LAINE-ROCHE-035' }, thickness: 60, role: 'insulation', note: 'panneau rigide continu devant les montants : garde les montants acier au chaud' },
      LAYERS.render,
    ],
    framing: { material: 'ACIER', width: 50, depth: 100, spacing: 600, layer: 2, wall: 1, shape: 'c', name: 'C 100 × 50 × 1,0' },
    placement: 'replace-drawn',
    note: 'Montants acier : pont thermique majeur, U calculé en 2D (méthode combinée interdite).',
    source: SYS,
  },
  {
    key: 'SYS-MUR-BETON-ETICS-EPS160',
    name: 'Mur béton armé 200 + isolation extérieure EPS 160 enduite (ETICS)',
    element: 'wall',
    layers: [LAYERS.render, { ref: { material: 'BETON-ARME-1' }, thickness: 200, role: 'structure' }, { ref: { material: 'EPS-032' }, thickness: 160, role: 'insulation' }, { ...LAYERS.render, thickness: 8 }],
    placement: 'replace-drawn',
    note: 'Fixations de l’ETICS non comptées (ΔU à ajouter selon le système).',
    source: SYS,
  },
  {
    key: 'SYS-MUR-BETON-ITI-PIR100',
    name: 'Mur béton armé 200 isolé par l’intérieur : PIR 100 + plaque de plâtre',
    element: 'wall',
    layers: [LAYERS.plaster, LAYERS.vcl, { ref: { material: 'PIR-022' }, thickness: 100, role: 'insulation' }, { ref: { material: 'BETON-ARME-1' }, thickness: 200, role: 'structure' }, LAYERS.render],
    placement: 'replace-drawn',
    note: 'Isolation par l’intérieur : simulation dynamique conseillée (EN 15026) — le béton reste froid, ponts thermiques des dalles et refends.',
    source: SYS,
  },
  {
    key: 'SYS-MUR-MACONNERIE-ETICS',
    name: 'Mur maçonnerie de briques 200 + isolation extérieure EPS 140 enduite',
    element: 'wall',
    layers: [{ ...LAYERS.render, thickness: 15 }, { ref: { material: 'MACONNERIE-BRIQUE-1600' }, thickness: 200, role: 'structure' }, { ref: { material: 'EPS-032' }, thickness: 140, role: 'insulation' }, { ...LAYERS.render, thickness: 8 }],
    placement: 'replace-drawn',
    note: 'λ de la maçonnerie : valeur du fabricant (EN 1745) à saisir.',
    source: SYS,
  },
  {
    key: 'SYS-MUR-CLT-FIBRE-160',
    name: 'Mur bois massif CLT 100 + fibre de bois 160 + pare-pluie + bardage ventilé',
    element: 'wall',
    layers: [
      { ref: { material: 'BOIS-RESINEUX-500' }, thickness: 100, role: 'structure', note: 'CLT (bois résineux) : frein-vapeur et étanchéité à l’air par ses joints scotchés' },
      { ref: { material: 'FIBRE-BOIS-040' }, thickness: 160, role: 'insulation' },
      LAYERS.breather,
      LAYERS.vent,
      LAYERS.cladding,
    ],
    placement: 'replace-drawn',
    source: SYS,
  },
  // ─── toitures (du dessous vers le dessus) ───
  {
    key: 'SYS-TOIT-BETON-PIR160',
    name: 'Toiture plate chaude : dalle béton 200 + pare-vapeur + PIR 160 + étanchéité bitumineuse',
    element: 'roof',
    layers: [{ ref: { material: 'BETON-ARME-1' }, thickness: 200, role: 'structure' }, LAYERS.vcl, { ref: { material: 'PIR-022' }, thickness: 160, role: 'insulation' }, { ref: { material: 'BITUME' }, thickness: 8, role: 'membrane' }],
    placement: 'replace-drawn',
    source: SYS,
  },
  {
    key: 'SYS-TOIT-CHEVRONS-200',
    name: 'Toiture en pente : chevrons 80 × 200 e = 600, laine 200, OSB 15 intérieur, pare-pluie, lame ventilée',
    element: 'roof',
    layers: [
      LAYERS.plaster,
      { ref: { material: 'OSB-650' }, thickness: 15, role: 'board', note: 'frein-vapeur et étanchéité à l’air : joints scotchés' },
      { ref: { material: 'LAINE-VERRE-032' }, thickness: 200, role: 'insulation' },
      LAYERS.breather,
      { ...LAYERS.vent, thickness: 40 },
    ],
    framing: { material: 'BOIS-RESINEUX-500', width: 80, depth: 200, spacing: 600, layer: 2, name: 'Chevrons 80 × 200' },
    placement: 'replace-drawn',
    source: SYS,
  },
  {
    key: 'SYS-TOIT-BAC-ACIER-PIR140',
    name: 'Toiture plate sur bac acier : pare-vapeur + PIR 140 + membrane d’étanchéité',
    element: 'roof',
    layers: [
      { ref: { material: 'ACIER' }, thickness: 0.75, role: 'structure', note: 'bac acier compté comme une tôle plane (profil ignoré)' },
      LAYERS.vcl,
      { ref: { material: 'PIR-022' }, thickness: 140, role: 'insulation' },
      { ref: { material: 'BITUME' }, thickness: 5, role: 'membrane' },
    ],
    placement: 'replace-drawn',
    source: SYS,
  },
  // ─── planchers bas (du dessus vers le dessous) ───
  {
    key: 'SYS-PLANCHER-TP-XPS100',
    name: 'Dallage béton 200 sur isolant XPS 100 (terre-plein)',
    element: 'floor',
    layers: [{ ref: { material: 'BETON-ARME-1' }, thickness: 200, role: 'structure' }, { ref: { material: 'XPS-034' }, thickness: 100, role: 'insulation' }],
    placement: 'replace-drawn',
    below: 'ground',
    note: 'U du plancher seul ; la perte par le sol se calcule par EN ISO 13370 (périmètre, aire, sol).',
    source: SYS,
  },
  {
    key: 'SYS-PLANCHER-TP-PIR80-CHAPE',
    name: 'Chape 60 + PIR 80 sur dalle béton 200 (terre-plein)',
    element: 'floor',
    layers: [
      { ref: { material: 'CHAPE-CIMENT-2000' }, thickness: 60, role: 'finish' },
      LAYERS.vcl,
      { ref: { material: 'PIR-022' }, thickness: 80, role: 'insulation' },
      { ref: { material: 'BETON-ARME-1' }, thickness: 200, role: 'structure' },
    ],
    placement: 'replace-drawn',
    below: 'ground',
    note: 'U du plancher seul ; la perte par le sol se calcule par EN ISO 13370.',
    source: SYS,
  },
  {
    key: 'SYS-PLANCHER-BOIS-VIDE-SANITAIRE',
    name: 'Plancher bois sur vide sanitaire : OSB 22 + laine 200 entre solives 60 × 200 e = 600',
    element: 'floor',
    layers: [
      { ref: { material: 'OSB-650' }, thickness: 22, role: 'board', note: 'étanchéité à l’air : joints collés / scotchés' },
      { ref: { material: 'LAINE-ROCHE-035' }, thickness: 200, role: 'insulation' },
      { ...LAYERS.breather, note: 'pare-vent sous l’isolant (ouvert à la vapeur)' },
    ],
    framing: { material: 'BOIS-RESINEUX-500', width: 60, depth: 200, spacing: 600, layer: 1, name: 'Solives 60 × 200' },
    placement: 'replace-drawn',
    below: 'crawl',
    source: SYS,
  },
];
