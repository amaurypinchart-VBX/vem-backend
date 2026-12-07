// Matériaux génériques de la bibliothèque thermique (base de départ).
// Valeurs de calcul d'EN ISO 10456:2007 tableau 3 saisies sans relecture du texte de la norme (pas d'accès au texte
// dans la session) ⇒ statut « suggested » (à vérifier) : le verdict reste « limite » tant qu'un éditeur ne les a
// pas confirmées sur le texte. Isolants génériques : valeurs typiques du marché, à remplacer par le λD du produit.
import type { MaterialFamily, Source, ThermalMaterial } from '../core/types';

const D = '2026-11-30';
const N10456: Source = { kind: 'norm', ref: 'EN ISO 10456:2007 tableau 3', date: D, note: 'valeur saisie sans relecture du texte de la norme — à vérifier' };
const TYPICAL: Source = { kind: 'user', ref: 'valeur typique du marché (λD courant)', date: D, note: 'générique : remplacer par le λD déclaré du produit utilisé' };
const SPEC_A: Source = { kind: 'spec', ref: 'Spec étude thermique, annexe A (hypothèse du pré-calcul de Berne)', date: D };

const m = (
  key: string,
  fr: string,
  de: string,
  en: string,
  family: MaterialFamily,
  lambda: number | undefined,
  extra: Partial<ThermalMaterial> = {},
  source: Source = N10456,
): ThermalMaterial => ({ key, name: { fr, de, en }, family, lambda, source, status: lambda === undefined ? 'missing' : 'suggested', ...extra });

export const MATERIALS: ThermalMaterial[] = [
  // métaux
  m('ACIER', 'Acier', 'Stahl', 'Steel', 'steel', 50, { rho: 7800, cp: 450, vapourTight: true }),
  m('INOX', 'Acier inoxydable austénitique', 'Nichtrostender Stahl, austenitisch', 'Stainless steel, austenitic', 'stainless', 17, { rho: 7900, cp: 500, vapourTight: true }),
  m('ALU', 'Aluminium (alliages)', 'Aluminiumlegierungen', 'Aluminium alloys', 'aluminium', 160, { rho: 2800, cp: 880, vapourTight: true }),
  m('CUIVRE', 'Cuivre', 'Kupfer', 'Copper', 'other', 380, { rho: 8900, cp: 380, vapourTight: true }),
  // bois et panneaux
  m('BOIS-RESINEUX-500', 'Bois résineux (KVH, C24) 500 kg/m³', 'Nadelholz (KVH, C24) 500 kg/m³', 'Softwood (C24) 500 kg/m³', 'timber', 0.13, { rho: 500, cp: 1600, mu: 50 }),
  m('BOIS-FEUILLU-700', 'Bois feuillu 700 kg/m³', 'Laubholz 700 kg/m³', 'Hardwood 700 kg/m³', 'timber', 0.18, { rho: 700, cp: 1600, mu: 50 }),
  m('CONTREPLAQUE-500', 'Contreplaqué 500 kg/m³', 'Sperrholz 500 kg/m³', 'Plywood 500 kg/m³', 'board', 0.13, { rho: 500, cp: 1600, mu: 200 }),
  m('CONTREPLAQUE-700', 'Contreplaqué 700 kg/m³ (bouleau)', 'Sperrholz 700 kg/m³ (Birke)', 'Plywood 700 kg/m³ (birch)', 'board', 0.17, { rho: 700, cp: 1600, mu: 220 }),
  m('OSB-650', 'Panneau OSB 650 kg/m³', 'OSB-Platte 650 kg/m³', 'OSB 650 kg/m³', 'board', 0.13, { rho: 650, cp: 1700, mu: 50 }),
  m('MDF-600', 'Panneau de fibres MDF 600 kg/m³', 'MDF-Platte 600 kg/m³', 'MDF board 600 kg/m³', 'board', 0.14, { rho: 600, cp: 1700, mu: 12 }),
  // MDF hydrofuge à parement blanc sur les deux faces, chants fermés (A. Pinchart 07.12.2026 : « le MDF hydro avec un
  // contreplacage blanc de chaque côté, les chants sont fermés aussi, en 16 mm ») : λ des fiches MDF courantes (0,12 à
  // 0,15 W/mK selon l'épaisseur, EN 13986), à remplacer par la fiche du panneau acheté ; sd des parements à saisir (la
  // fiche du fabricant) — les parements mélaminés freinent la vapeur bien plus que le MDF nu, on ne le devine pas.
  m('MDF-HYDRO-BLANC', 'MDF hydrofuge, parement blanc 2 faces, chants fermés', 'MDF feuchtebeständig, beidseitig weiß beschichtet, Kanten geschlossen', 'Moisture-resistant MDF, white faced both sides, sealed edges', 'board', 0.14, { cp: 1700, color: '#f1f5f9', defaultT: 16 }, {
    kind: 'user',
    ref: 'valeur typique des fiches MDF (λ 0,12 à 0,15 W/mK selon l’épaisseur, EN 13986)',
    date: '2026-12-07',
    note: 'à remplacer par le λ et le sd de la fiche du panneau (parements blancs et chants fermés : sd à saisir)',
  }),
  m('PLATRE-900', 'Plaque de plâtre 900 kg/m³', 'Gipskartonplatte 900 kg/m³', 'Gypsum plasterboard 900 kg/m³', 'board', 0.25, { rho: 900, cp: 1000, mu: 10 }),
  m('FIBRE-CIMENT-1400', 'Plaque fibre-ciment (bardage, λ 0,35)', 'Faserzementplatte (Bekleidung, λ 0,35)', 'Fibre cement board (cladding, λ 0.35)', 'board', 0.35, { rho: 1400, cp: 1000, mu: 50 }, TYPICAL),
  // minéraux, verre
  m('BETON-2400', 'Béton 2 400 kg/m³', 'Beton 2 400 kg/m³', 'Concrete 2 400 kg/m³', 'concrete', 2.0, { rho: 2400, cp: 1000, mu: 130 }),
  m('BETON-ARME-1', 'Béton armé (1 % d’acier)', 'Stahlbeton (1 % Stahl)', 'Reinforced concrete (1 % steel)', 'concrete', 2.3, { rho: 2300, cp: 1000, mu: 130 }),
  m('VERRE', 'Verre sodocalcique', 'Kalk-Natronglas', 'Soda lime glass', 'glass', 1.0, { rho: 2500, cp: 750, vapourTight: true }),
  // polymères, revêtements, membranes
  m('EPDM', 'Caoutchouc EPDM', 'EPDM-Kautschuk', 'EPDM rubber', 'membrane', 0.25, { rho: 1150, cp: 1000, mu: 6000 }),
  m('PEHD', 'Polyéthylène haute densité', 'Polyethylen hoher Dichte', 'High density polyethylene', 'polymer', 0.5, { rho: 980, cp: 1800, mu: 100000 }),
  m('PVC', 'PVC rigide', 'PVC hart', 'Rigid PVC', 'polymer', 0.17, { rho: 1390, cp: 900, mu: 50000 }),
  m('POLYAMIDE-GF25', 'Polyamide 6.6 + 25 % fibre de verre (rupteur)', 'Polyamid 6.6 + 25 % Glasfaser', 'Polyamide 6.6 + 25 % glass fibre', 'polymer', 0.3, { rho: 1450, cp: 1600 }),
  m('SILICONE', 'Silicone (mastic de joint)', 'Silikon (Fugenmasse)', 'Silicone (sealant)', 'polymer', 0.35, { rho: 1200, cp: 1000, mu: 5000 }),
  m('LINOLEUM', 'Linoléum / revêtement de sol', 'Linoleum / Bodenbelag', 'Linoleum / floor covering', 'board', 0.17, { rho: 1200, cp: 1400, mu: 1000 }),
  m('BITUME', 'Membrane bitumineuse', 'Bitumenbahn', 'Bitumen membrane', 'membrane', 0.23, { rho: 1100, cp: 1000, mu: 50000 }),
  m('AIR', 'Air immobile', 'Ruhende Luft', 'Still air', 'air', 0.025, { rho: 1.23, cp: 1008, mu: 1 }),
  m('PARE-VAPEUR', 'Pare-vapeur (film)', 'Dampfbremse (Folie)', 'Vapour control layer', 'membrane', undefined, { status: 'known' }, { kind: 'user', ref: 'film mince : résistance thermique négligée', date: D }),
  m('PARE-PLUIE', 'Pare-pluie (écran HPV)', 'Unterdeckbahn (diffusionsoffen)', 'Breather membrane', 'membrane', undefined, { status: 'known' }, { kind: 'user', ref: 'film mince : résistance thermique négligée', date: D }),
  // isolants génériques (λD typiques)
  m('LAINE-ROCHE-035', 'Laine de roche (générique, λ 0,035)', 'Steinwolle (generisch, λ 0,035)', 'Stone wool (generic, λ 0.035)', 'insulation', 0.035, { mu: 1, euroclass: 'A1' }, TYPICAL),
  m('LAINE-VERRE-032', 'Laine de verre (générique, λ 0,032)', 'Glaswolle (generisch, λ 0,032)', 'Glass wool (generic, λ 0.032)', 'insulation', 0.032, { mu: 1, euroclass: 'A1' }, TYPICAL),
  m('PIR-022', 'PIR (générique, λ 0,022)', 'PIR (generisch, λ 0,022)', 'PIR (generic, λ 0.022)', 'insulation', 0.022, { mu: 60 }, TYPICAL),
  m('PIR-ALU-022', 'PIR à parements aluminium (générique, λ 0,022)', 'PIR mit Aluminiumkaschierung (generisch, λ 0,022)', 'Foil-faced PIR (generic, λ 0.022)', 'insulation', 0.022, { vapourTight: true }, {
    ...TYPICAL,
    note: 'générique : remplacer par le λD déclaré du produit ; étanche à la vapeur par ses parements aluminium, à condition de fermer les joints entre plaques et le long des gîtes (ruban aluminium) — PIR de toiture Viewbox entre les gîtes (A. Pinchart 01.12.2026)',
  }),
  m('PUR-024', 'PUR (générique, λ 0,024)', 'PUR (generisch, λ 0,024)', 'PUR (generic, λ 0.024)', 'insulation', 0.024, { mu: 60 }, TYPICAL),
  m('PHENOLIQUE-020', 'Mousse phénolique (générique, λ 0,020)', 'Phenolharzschaum (generisch, λ 0,020)', 'Phenolic foam (generic, λ 0.020)', 'insulation', 0.02, { mu: 35 }, TYPICAL),
  m('EPS-032', 'EPS graphité (générique, λ 0,032)', 'EPS grau (generisch, λ 0,032)', 'Graphite EPS (generic, λ 0.032)', 'insulation', 0.032, { mu: 40 }, TYPICAL),
  m('XPS-034', 'XPS (générique, λ 0,034)', 'XPS (generisch, λ 0,034)', 'XPS (generic, λ 0.034)', 'insulation', 0.034, { mu: 100 }, TYPICAL),
  m('FIBRE-BOIS-040', 'Fibre de bois (générique, λ 0,040)', 'Holzfaser (generisch, λ 0,040)', 'Wood fibre (generic, λ 0.040)', 'insulation', 0.04, { mu: 5 }, TYPICAL),
  m('AEROGEL-016', 'Bande aérogel (générique, λ 0,016)', 'Aerogel-Streifen (generisch, λ 0,016)', 'Aerogel strip (generic, λ 0.016)', 'insulation', 0.016, { mu: 5 }, TYPICAL),
  m('MOUSSE-JOINT-040', 'Mousse de joint (λ 0,040)', 'Fugenschaum (λ 0,040)', 'Joint foam (λ 0.040)', 'insulation', 0.04, {}, SPEC_A),
];
