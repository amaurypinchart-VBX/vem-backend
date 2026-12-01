// Parois types de départ (couches de l'intérieur vers l'extérieur). Les parois Viewbox reprennent le modèle de Berne
// (spec § 3.1) ; le mur à ossature bois est l'exemple donné par A. Pinchart (spec § 2.3).
import type { Construction } from '../core/types';

export const CONSTRUCTIONS: Construction[] = [
  {
    key: 'MUR-QUADCORE-100',
    name: 'Mur Kingspan QuadCore 100 mm',
    element: 'wall',
    layers: [{ ref: { product: 'KINGSPAN-QUADCORE-100' }, thickness: 100, role: 'insulation' }],
    placement: 'drawn',
    note: 'Panneau sandwich posé dans le plan de l’ossature (Berne) ; U déclaré EN 14509, joints courants compris.',
  },
  {
    key: 'TOIT-VBX',
    name: 'Toiture Viewbox : PIR 60 à film alu entre gîtes acier + panneau 45 à tôles alu + EPDM',
    element: 'roof',
    layers: [
      { ref: { material: 'PIR-ALU-022' }, thickness: 60, role: 'insulation' },
      { ref: { product: 'PANNEAU-TOIT-45' }, thickness: 45, role: 'insulation' },
      { ref: { material: 'EPDM' }, thickness: 5, role: 'membrane' },
    ],
    framing: { material: 'ACIER', width: 60, depth: 90, spacing: 1000, layer: 0, wall: 3, shape: 'c' },
    placement: 'drawn',
    note: 'Construction décrite par A. Pinchart les 30.11 et 01.12.2026 : PIR 60 à film aluminium entre les gîtes acier (C 60 × 90 × 3), panneau sandwich 45 mm à tôles aluminium dessus, EPDM.',
  },
  {
    key: 'PLANCHER-VBX',
    name: 'Plancher Viewbox : multiplex bakélisé 18 + PIR 100 entre solives acier 60 × 100',
    element: 'floor',
    layers: [
      { ref: { material: 'CONTREPLAQUE-700' }, thickness: 18, role: 'board' },
      { ref: { material: 'PIR-022' }, thickness: 100, role: 'insulation' },
    ],
    framing: { material: 'ACIER', width: 60, depth: 100, spacing: 1050, layer: 1, wall: 3, shape: 'tube' },
    placement: 'between-framing',
    below: 'air',
    note: 'Construction décrite par A. Pinchart le 30.11.2026 : multiplex bakélisé sur rives UPN 160 et solives acier 60 × 100 (ou 60 × 80), PIR 100 entre les solives ; paroi des solives 3 mm supposée.',
  },
  {
    key: 'TOIT-VBX-LIGHT',
    name: 'Toiture Berne (annexe A) : panneau 60 entre traverses + panneau 45 + EPDM',
    element: 'roof',
    layers: [
      { ref: { product: 'PANNEAU-TOIT-60' }, thickness: 60, role: 'insulation' },
      { ref: { product: 'PANNEAU-TOIT-45' }, thickness: 45, role: 'insulation' },
      { ref: { material: 'EPDM' }, thickness: 5, role: 'membrane' },
    ],
    framing: { material: 'ACIER', width: 60, depth: 90, spacing: 1000, layer: 0, wall: 3, shape: 'c' },
    placement: 'drawn',
    note: 'Traverses C 60 × 90 × 3 tous les 1 000 mm : acier qui coupe le panneau de 60 ⇒ U équivalent calculé en 2D.',
  },
  {
    key: 'PLANCHER-VBX-100',
    name: 'Plancher Berne (annexe A) : revêtement + contreplaqué 2 × 18 + laine 100 entre solives acier',
    element: 'floor',
    layers: [
      { ref: { material: 'LINOLEUM' }, thickness: 15, role: 'finish' },
      { ref: { material: 'CONTREPLAQUE-500' }, thickness: 36, role: 'board' },
      { ref: { material: 'LAINE-ROCHE-035' }, thickness: 100, role: 'insulation' },
    ],
    framing: { material: 'ACIER', width: 50, depth: 100, spacing: 1050, layer: 2, wall: 3, shape: 'tube' },
    placement: 'between-framing',
    below: 'air',
    note: 'Solives 50 × 100 (tube 3 mm supposé, section réelle à confirmer) ; isolant entre les solives, dessous à l’air extérieur.',
  },
  {
    key: 'MUR-OSSATURE-KVH-120',
    name: 'Mur ossature KVH 60 × 120 e = 625, laine de roche 120, lame d’air ventilée, bardage',
    element: 'wall',
    layers: [
      { ref: { material: 'PARE-VAPEUR' }, thickness: 0.2, role: 'vapour-barrier' },
      { ref: { material: 'LAINE-ROCHE-035' }, thickness: 120, role: 'insulation' },
      { ref: { material: 'PARE-PLUIE' }, thickness: 0.5, role: 'membrane' },
      { ref: {}, thickness: 30, role: 'air', air: 'ventilated' },
      { ref: { material: 'BOIS-RESINEUX-500' }, thickness: 20, role: 'cladding' },
    ],
    framing: { material: 'BOIS-RESINEUX-500', width: 60, depth: 120, spacing: 625, layer: 1 },
    placement: 'replace-drawn',
  },
];
