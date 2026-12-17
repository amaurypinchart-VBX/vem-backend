// Textes FR / EN / DE de la fiche des couches (T14) : conseils, points de montage, rôles des couches, lignes de métré.
// Les valeurs viennent du calcul (`core/layerSheet.ts`) ; ici seulement la phrase dans la langue. Pur.
import type { SheetItem, MontageRow } from '../core/layerSheet';
import type { SheetKind } from '../core/vapour';
import type { Lang } from './i18n';
import { nb } from './i18n';

type P = Record<string, string | number>;
type T = (p: P, n: (v: number | undefined, d?: number) => string) => string;

const lowMin = (p: P) => typeof p.sdMin !== 'number' || p.sdMin <= 0.02;
const highMax = (p: P) => typeof p.sdMax !== 'number' || p.sdMax >= 1000;
const sdTxt = (v: unknown, n: (v: number | undefined, d?: number) => string) =>
  v === 'tight' ? '∞' : typeof v === 'number' ? (v >= 1000 ? '≥ 1 000' : n(v, v < 1 ? 2 : v < 10 ? 1 : 0)) : '—';

export const KIND_NAMES: Record<Lang, Record<SheetKind, string>> = {
  fr: { finish: 'revêtement', board: 'panneau', insulation: 'isolant', vapour: 'pare-vapeur / frein-vapeur', breather: 'pare-pluie', air: 'lame d’air', panel: 'panneau à parements étanches', waterproofing: 'étanchéité', structure: 'ossature', cladding: 'bardage' },
  en: { finish: 'finish', board: 'board', insulation: 'insulation', vapour: 'vapour control layer', breather: 'breather membrane', air: 'air layer', panel: 'panel with tight facings', waterproofing: 'waterproofing', structure: 'framing', cladding: 'cladding' },
  de: { finish: 'Belag', board: 'Platte', insulation: 'Dämmung', vapour: 'Dampfbremse / -sperre', breather: 'Unterdeck-/Fassadenbahn', air: 'Luftschicht', panel: 'Paneel mit dichten Deckschichten', waterproofing: 'Abdichtung', structure: 'Tragwerk', cladding: 'Bekleidung' },
};

const FR: Record<string, T> = {
  airtight: (p) => `Couche étanche à l’air : ${p.layer} — joints scotchés ou collés, raccordée à chaque jonction.`,
  'airtight-none': () => 'Aucune couche étanche à l’air côté chaud de l’isolant : en prévoir une (membrane ou panneau à joints scotchés).',
  sealed: (p) => `Paroi étanche à la vapeur des deux côtés (${p.layer}) : pas de pare-vapeur à ajouter — l’étanchéité se joue aux joints.`,
  'vapour-missing': (p) => `Résistance à la vapeur à saisir (fiche du produit) : ${p.names}.`,
  'vapour-none-needed': (p, n) => `Pas de pare-vapeur à ajouter : ${p.layer} (sd ≈ ${sdTxt(p.current, n)} m) suffit, joints collés / scotchés (c’est aussi l’étanchéité à l’air) — calcul : ${lowMin(p) ? 'pas de condensation même sans couche fermée' : `il faut sd ≥ ${sdTxt(p.sdMin, n)} m côté chaud`}${highMax(p) ? '.' : ` ; au-delà de ${sdTxt(p.sdMax, n)} m la paroi ne sécherait plus assez.`}`,
  'vapour-range': (p, n) => (highMax(p) ? `Pare-vapeur côté chaud : sd ≥ ${sdTxt(p.sdMin, n)} m (calculé : en dessous il y a condensation ; le séchage reste suffisant même très fermé).` : `Frein-vapeur / pare-vapeur côté chaud : sd entre ${sdTxt(p.sdMin, n)} et ${sdTxt(p.sdMax, n)} m (calculé : en dessous il y a condensation, au-dessus la paroi ne sèche plus assez).`),
  drying: (p, n) => `Réserve de séchage : ${Number(p.reserve) >= 10000 ? 'plus de 10 000 g/m² par an (plafond du calcul, pas une valeur physique : la paroi sèche largement)' : `${n(Number(p.reserve), 0)} g/m² par an`} — indicateur conventionnel (méthode type DIN 4108-3 / DIN 68800-2, à confirmer), au moins ${n(Number(p.target), 0)} ; ce n’est pas une quantité d’eau réellement évacuée.`,
  'vapour-hygro': (p, n) => `Aucun sd fixe ne convient : frein-vapeur hygrovariable — sd ≥ ${sdTxt(p.sdMin, n)} m quand l’air est sec (hiver) et ≤ ${sdTxt(p.sdSummerMax, n)} m quand il est humide (été) (calculé).`,
  'vapour-open-outside': () => 'L’extérieur de la paroi est trop fermé à la vapeur : même le meilleur pare-vapeur ne garde pas une voie de séchage — ouvrir l’extérieur (pare-pluie, fibre de bois) ou faire une simulation dynamique.',
  'vapour-tight-both': (p) => `L’extérieur est étanche (tôle, étanchéité) : rien ne sèche dehors. Côté intérieur, une couche étanche à l’air et à la vapeur (${p.layer}, sd ≥ 1 000 m), sans aucun matériau humide enfermé entre les deux.`,
  'vapour-current-ok': (p, n) => `${p.layer} (sd ${sdTxt(p.current, n)} m) est dans la plage calculée.`,
  'vapour-current-ko': (p, n) => `${p.layer} (sd ${sdTxt(p.current, n)} m) n’est pas dans la plage calculée.`,
  ratio: (p, n) => `Rapport sd côté chaud / côté froid : ${n(Number(p.ratio), 1)} (règle de l’art : au moins 5 à 10, à confirmer).`,
  'vapour-provisional': (p) =>
    `Plage de pré-étude, pas une prescription : calculée avec ${p.typical ? `des valeurs typiques (${p.typical})` : 'les valeurs saisies'}${p.generic ? ` ; « ${p.generic} » n’est pas un produit choisi — aucune référence n’est prescrite` : ''}. Le produit se choisit sur sa fiche (sd déclaré et ses conditions de mesure, mise en œuvre, raccords) et se fait confirmer.`,
  'method-limits': () => 'Limites de la méthode de Glaser (EN ISO 13788) : diffusion de vapeur seule, en régime permanent — pas de transport capillaire, de pluie battante, d’humidité de construction, de fuites d’air ni d’inertie hygroscopique. Pour ces cas : simulation dynamique (EN 15026).',
  'drying-sealed': () => 'Paroi fermée des deux côtés : aucune eau accidentelle ne pourra sécher — rien d’humide ne doit être enfermé au montage.',
  'warm-share': (p, n) => `Pare-vapeur dans l’isolant : ${n(Number(p.share) * 100, 0)} % de la résistance thermique côté chaud (règle des ⅔ – ⅓ : au plus 33 %).`,
  'breather-add': () => 'Pare-pluie ouvert à la diffusion devant l’isolant, derrière le bardage ventilé (sd ≤ 0,1 m, résistant aux UV si joints ouverts) — règle de l’art.',
  'breather-ok': (p, n) => `Pare-pluie ${p.layer} : sd ${sdTxt(p.sd, n)} m, ouvert à la diffusion.`,
  'breather-tight': (p, n) => `Pare-pluie ${p.layer} : sd ${sdTxt(p.sd, n)} m, trop fermé (≤ 0,3 m conseillé).`,
  'breather-sd-missing': (p) => `Pare-pluie ${p.layer} : sd à saisir (fiche du produit).`,
  'floor-close': (p, n) => (p.sdBelow === 'tight' ? 'Fermeture du dessous du plancher : n’importe quel matériau (même une tôle) — le dessus est déjà plus fermé (calculé).' : `Fermeture du dessous du plancher : avec un matériau ouvert à la vapeur, sd ≤ ${sdTxt(p.sdBelow, n)} m (calculé) — jamais une tôle étanche sur cet isolant.`),
  'floor-open': () => 'Dessous à l’air libre : le fermer quand même contre le vent (l’air qui passe entre l’isolant et les solives annule une partie de l’isolation), l’eau, les rongeurs et les chocs.',
  'ground-sheet': () => 'Box près d’un sol humide : bâche PE au sol sous la box et plinthe ventilée (comme un vide sanitaire).',
  'dynamic-hygroscopic-tight-outside': () => 'Bois ou panneau enfermé derrière un extérieur fermé : Glaser ne suffit pas — simulation dynamique conseillée (EN 15026, type WUFI).',
  'dynamic-timber-flat-roof': () => 'Toiture non ventilée avec bois ou panneaux : Glaser ne suffit pas — simulation dynamique conseillée (EN 15026).',
  'dynamic-interior-insulation-massive': () => 'Isolation par l’intérieur d’un mur massif : Glaser ne suffit pas — simulation dynamique conseillée (EN 15026).',
  'dynamic-hygrovariable': () => 'Frein-vapeur hygrovariable : Glaser n’en donne qu’une approximation (sd selon l’humidité de la couche) — à confirmer par une simulation dynamique pour une paroi sensible.',
  'dynamic-humid-room': () => 'Local très humide (≥ 60 %) : vérifier la ventilation ; pour une paroi sensible, simulation dynamique conseillée.',
  'm-alu-joints': (p) => `${p.layer} : joints entre plaques au ruban aluminium, jour le long de chaque gîte rempli (mousse) et recouvert de ruban, pourtour fermé.`,
  'm-panel-joints': (p) => `${p.layer} : joints côté intérieur fermés (mastic / ruban) — c’est l’étanchéité à l’air.`,
  'm-airtight-joints': (p) => `${p.layer} : joints scotchés ou collés, raccords aux rives, poteaux, fenêtres et portes.`,
  'm-penetrations': () => 'Chaque passage (câble, spot, gaine, sprinkler) manchonné ou scotché dans la couche étanche à l’air.',
  'm-dry-before-close': () => 'Isolant et panneaux secs avant de refermer (pas de pluie enfermée au montage).',
  'm-ceiling-not-airtight': () => 'Le plafond tendu n’est pas une étanchéité à l’air (profils de bord, spots) : l’étanchéité est au-dessus.',
  'm-post-ends': () => 'Extrémités des poteaux tubes fermées (l’air humide qui y entre condense sur l’acier froid).',
  'm-floor-underside': (p, n) => (p.sdBelow === 'tight' ? 'Dessous du plancher fermé contre le vent, l’eau et les rongeurs.' : `Dessous du plancher fermé contre le vent, l’eau et les rongeurs, avec un matériau ouvert à la vapeur (sd ≤ ${sdTxt(p.sdBelow, n)} m).`),
  'm-ground-sheet': () => 'Bâche PE au sol sous la box.',
  'm-floor-joints': () => 'Joints du plancher (multiplex) ou revêtement continu : étanchéité à l’air du sol.',
};

const EN: Record<string, T> = {
  airtight: (p) => `Airtight layer: ${p.layer} — taped or glued joints, connected at every junction.`,
  'airtight-none': () => 'No airtight layer on the warm side of the insulation: provide one (membrane or board with taped joints).',
  sealed: (p) => `Element vapour-tight on both sides (${p.layer}): no vapour control layer to add — airtightness is at the joints.`,
  'vapour-missing': (p) => `Vapour resistance to enter (product data sheet): ${p.names}.`,
  'vapour-none-needed': (p, n) => `No vapour control layer to add: ${p.layer} (sd ≈ ${sdTxt(p.current, n)} m) is enough with glued / taped joints (it is also the airtight layer) — calculation: ${lowMin(p) ? 'no condensation even without a tight layer' : `sd ≥ ${sdTxt(p.sdMin, n)} m needed on the warm side`}${highMax(p) ? '.' : `; above ${sdTxt(p.sdMax, n)} m the element would no longer dry enough.`}`,
  'vapour-range': (p, n) => (highMax(p) ? `Vapour barrier on the warm side: sd ≥ ${sdTxt(p.sdMin, n)} m (calculated: below, condensation; drying stays sufficient even when very tight).` : `Vapour retarder / barrier on the warm side: sd between ${sdTxt(p.sdMin, n)} and ${sdTxt(p.sdMax, n)} m (calculated: below, condensation; above, the element no longer dries enough).`),
  drying: (p, n) => `Drying reserve: ${Number(p.reserve) >= 10000 ? 'over 10,000 g/m² per year (ceiling of the calculation, not a physical value: the element dries freely)' : `${n(Number(p.reserve), 0)} g/m² per year`} — conventional indicator (method of the DIN 4108-3 / DIN 68800-2 type, to be confirmed), at least ${n(Number(p.target), 0)}; it is not an amount of water actually removed.`,
  'vapour-hygro': (p, n) => `No fixed sd works: humidity-variable vapour retarder — sd ≥ ${sdTxt(p.sdMin, n)} m when the air is dry (winter) and ≤ ${sdTxt(p.sdSummerMax, n)} m when humid (summer) (calculated).`,
  'vapour-open-outside': () => 'The outside of the element is too vapour-tight: even the best vapour barrier leaves no drying path — open the outside (breather membrane, wood fibre) or run a dynamic simulation.',
  'vapour-tight-both': (p) => `The outside is tight (metal sheet, waterproofing): nothing dries outwards. On the inside, an airtight and vapour-tight layer (${p.layer}, sd ≥ 1,000 m), with no wet material enclosed between them.`,
  'vapour-current-ok': (p, n) => `${p.layer} (sd ${sdTxt(p.current, n)} m) is within the calculated range.`,
  'vapour-current-ko': (p, n) => `${p.layer} (sd ${sdTxt(p.current, n)} m) is not within the calculated range.`,
  ratio: (p, n) => `sd ratio warm side / cold side: ${n(Number(p.ratio), 1)} (good practice: at least 5 to 10, to be confirmed).`,
  'vapour-provisional': (p) =>
    `Pre-study range, not a specification: calculated with ${p.typical ? `typical values (${p.typical})` : 'the values entered'}${p.generic ? `; “${p.generic}” is not a chosen product — no product reference is specified` : ''}. The product is chosen from its data sheet (declared sd and its measuring conditions, installation, connections) and confirmed.`,
  'method-limits': () => 'Limits of the Glaser method (EN ISO 13788): vapour diffusion only, steady state — no capillary transport, driving rain, built-in moisture, air leakage or hygroscopic inertia. For those cases: dynamic simulation (EN 15026).',
  'drying-sealed': () => 'Element closed on both sides: no accidental water can dry out — nothing wet may be enclosed during assembly.',
  'warm-share': (p, n) => `Vapour control layer inside the insulation: ${n(Number(p.share) * 100, 0)} % of the thermal resistance on the warm side (⅔ – ⅓ rule: at most 33 %).`,
  'breather-add': () => 'Vapour-open breather membrane in front of the insulation, behind the ventilated cladding (sd ≤ 0.1 m, UV-resistant for open joints) — good practice.',
  'breather-ok': (p, n) => `Breather membrane ${p.layer}: sd ${sdTxt(p.sd, n)} m, vapour-open.`,
  'breather-tight': (p, n) => `Breather membrane ${p.layer}: sd ${sdTxt(p.sd, n)} m, too tight (≤ 0.3 m advised).`,
  'breather-sd-missing': (p) => `Breather membrane ${p.layer}: sd to enter (product data sheet).`,
  'floor-close': (p, n) => (p.sdBelow === 'tight' ? 'Closing the floor underside: any material (even a metal sheet) — the top is already tighter (calculated).' : `Closing the floor underside: with a vapour-open material, sd ≤ ${sdTxt(p.sdBelow, n)} m (calculated) — never a tight metal sheet on this insulation.`),
  'floor-open': () => 'Underside open to the air: close it anyway against wind (air flowing between insulation and joists cancels part of the insulation), water, rodents and impacts.',
  'ground-sheet': () => 'Box close to wet ground: PE sheet on the ground under the box and a ventilated skirt (like a crawl space).',
  'dynamic-hygroscopic-tight-outside': () => 'Timber or board enclosed behind a tight outside: Glaser is not enough — dynamic simulation advised (EN 15026, e.g. WUFI).',
  'dynamic-timber-flat-roof': () => 'Unventilated roof with timber or boards: Glaser is not enough — dynamic simulation advised (EN 15026).',
  'dynamic-interior-insulation-massive': () => 'Interior insulation of a massive wall: Glaser is not enough — dynamic simulation advised (EN 15026).',
  'dynamic-hygrovariable': () => 'Humidity-variable vapour retarder: Glaser only approximates it (sd from the layer’s humidity) — to be confirmed by a dynamic simulation for a sensitive element.',
  'dynamic-humid-room': () => 'Very humid room (≥ 60 %): check the ventilation; for a sensitive element, dynamic simulation advised.',
  'm-alu-joints': (p) => `${p.layer}: board joints taped with aluminium tape, gap along each joist filled (foam) and taped, perimeter closed.`,
  'm-panel-joints': (p) => `${p.layer}: inner joints sealed (sealant / tape) — this is the airtight layer.`,
  'm-airtight-joints': (p) => `${p.layer}: taped or glued joints, connections at rims, posts, windows and doors.`,
  'm-penetrations': () => 'Every penetration (cable, spotlight, duct, sprinkler) sleeved or taped in the airtight layer.',
  'm-dry-before-close': () => 'Insulation and panels dry before closing (no rain enclosed during assembly).',
  'm-ceiling-not-airtight': () => 'The stretch ceiling is not an airtight layer (edge profiles, spotlights): airtightness is above it.',
  'm-post-ends': () => 'Ends of the tube posts closed (humid air entering condenses on the cold steel).',
  'm-floor-underside': (p, n) => (p.sdBelow === 'tight' ? 'Floor underside closed against wind, water and rodents.' : `Floor underside closed against wind, water and rodents, with a vapour-open material (sd ≤ ${sdTxt(p.sdBelow, n)} m).`),
  'm-ground-sheet': () => 'PE sheet on the ground under the box.',
  'm-floor-joints': () => 'Floor board joints (plywood) or a continuous floor covering: airtightness of the floor.',
};

const DE: Record<string, T> = {
  airtight: (p) => `Luftdichte Schicht: ${p.layer} — Stöße verklebt, an jedem Anschluss angeschlossen.`,
  'airtight-none': () => 'Keine luftdichte Schicht auf der warmen Seite der Dämmung: eine vorsehen (Bahn oder Platte mit verklebten Stößen).',
  sealed: (p) => `Bauteil beidseitig dampfdicht (${p.layer}): keine Dampfbremse nötig — die Dichtheit liegt in den Fugen.`,
  'vapour-missing': (p) => `Dampfdiffusionswiderstand einzugeben (Datenblatt): ${p.names}.`,
  'vapour-none-needed': (p, n) => `Keine zusätzliche Dampfbremse: ${p.layer} (sd ≈ ${sdTxt(p.current, n)} m) genügt bei verklebten Stößen (sie ist auch die luftdichte Ebene) — Berechnung: ${lowMin(p) ? 'kein Tauwasser auch ohne dichte Schicht' : `sd ≥ ${sdTxt(p.sdMin, n)} m auf der warmen Seite nötig`}${highMax(p) ? '.' : `; über ${sdTxt(p.sdMax, n)} m würde das Bauteil nicht mehr genug austrocknen.`}`,
  'vapour-range': (p, n) => (highMax(p) ? `Dampfsperre auf der warmen Seite: sd ≥ ${sdTxt(p.sdMin, n)} m (berechnet: darunter Tauwasser; die Austrocknung bleibt auch sehr dicht ausreichend).` : `Dampfbremse / -sperre auf der warmen Seite: sd zwischen ${sdTxt(p.sdMin, n)} und ${sdTxt(p.sdMax, n)} m (berechnet: darunter Tauwasser, darüber trocknet das Bauteil nicht mehr genug).`),
  drying: (p, n) => `Trocknungsreserve: ${Number(p.reserve) >= 10000 ? 'über 10 000 g/m² pro Jahr (Obergrenze der Berechnung, kein physikalischer Wert: das Bauteil trocknet frei)' : `${n(Number(p.reserve), 0)} g/m² pro Jahr`} — konventioneller Kennwert (Verfahren nach Art der DIN 4108-3 / DIN 68800-2, zu bestätigen), mindestens ${n(Number(p.target), 0)}; keine tatsächlich abgeführte Wassermenge.`,
  'vapour-hygro': (p, n) => `Kein fester sd-Wert passt: feuchtevariable Dampfbremse — sd ≥ ${sdTxt(p.sdMin, n)} m bei trockener Luft (Winter) und ≤ ${sdTxt(p.sdSummerMax, n)} m bei feuchter Luft (Sommer) (berechnet).`,
  'vapour-open-outside': () => 'Die Außenseite ist zu dampfdicht: auch die beste Dampfsperre lässt keine Austrocknung zu — außen öffnen (Unterdeckbahn, Holzfaser) oder hygrothermische Simulation.',
  'vapour-tight-both': (p) => `Außen dicht (Blech, Abdichtung): nach außen trocknet nichts. Innen eine luft- und dampfdichte Schicht (${p.layer}, sd ≥ 1 000 m), ohne eingeschlossenes feuchtes Material.`,
  'vapour-current-ok': (p, n) => `${p.layer} (sd ${sdTxt(p.current, n)} m) liegt im berechneten Bereich.`,
  'vapour-current-ko': (p, n) => `${p.layer} (sd ${sdTxt(p.current, n)} m) liegt nicht im berechneten Bereich.`,
  ratio: (p, n) => `sd-Verhältnis warme / kalte Seite: ${n(Number(p.ratio), 1)} (Faustregel: mindestens 5 bis 10, zu bestätigen).`,
  'vapour-provisional': (p) =>
    `Bereich der Vorstudie, keine Vorgabe: berechnet mit ${p.typical ? `typischen Werten (${p.typical})` : 'den eingegebenen Werten'}${p.generic ? `; „${p.generic}“ ist kein gewähltes Produkt — es wird kein Produkt vorgeschrieben` : ''}. Das Produkt wird nach seinem Datenblatt gewählt (deklarierter sd-Wert und seine Messbedingungen, Verlegung, Anschlüsse) und bestätigt.`,
  'method-limits': () => 'Grenzen des Glaser-Verfahrens (EN ISO 13788): nur Dampfdiffusion, stationär — kein kapillarer Transport, kein Schlagregen, keine Baufeuchte, keine Luftundichtheiten, keine hygroskopische Trägheit. Für diese Fälle: hygrothermische Simulation (EN 15026).',
  'drying-sealed': () => 'Bauteil beidseitig geschlossen: eingedrungenes Wasser kann nicht austrocknen — bei der Montage nichts Feuchtes einschließen.',
  'warm-share': (p, n) => `Dampfbremse in der Dämmebene: ${n(Number(p.share) * 100, 0)} % des Wärmedurchlasswiderstands auf der warmen Seite (⅔ – ⅓-Regel: höchstens 33 %).`,
  'breather-add': () => 'Diffusionsoffene Fassadenbahn vor der Dämmung, hinter der hinterlüfteten Bekleidung (sd ≤ 0,1 m, UV-beständig bei offenen Fugen) — Regel der Technik.',
  'breather-ok': (p, n) => `Fassadenbahn ${p.layer}: sd ${sdTxt(p.sd, n)} m, diffusionsoffen.`,
  'breather-tight': (p, n) => `Fassadenbahn ${p.layer}: sd ${sdTxt(p.sd, n)} m, zu dicht (≤ 0,3 m empfohlen).`,
  'breather-sd-missing': (p) => `Fassadenbahn ${p.layer}: sd einzugeben (Datenblatt).`,
  'floor-close': (p, n) => (p.sdBelow === 'tight' ? 'Unterseite des Bodens schließen: jedes Material (auch ein Blech) — die Oberseite ist schon dichter (berechnet).' : `Unterseite des Bodens schließen: mit einem diffusionsoffenen Material, sd ≤ ${sdTxt(p.sdBelow, n)} m (berechnet) — nie ein dichtes Blech auf dieser Dämmung.`),
  'floor-open': () => 'Unterseite offen: trotzdem gegen Wind (Luft zwischen Dämmung und Trägern hebt einen Teil der Dämmung auf), Wasser, Nagetiere und Stöße schließen.',
  'ground-sheet': () => 'Box auf feuchtem Boden: PE-Folie auf dem Boden unter der Box und belüftete Sockelblende (wie ein Kriechkeller).',
  'dynamic-hygroscopic-tight-outside': () => 'Holz oder Platte hinter einer dichten Außenseite: Glaser genügt nicht — hygrothermische Simulation empfohlen (EN 15026, z. B. WUFI).',
  'dynamic-timber-flat-roof': () => 'Unbelüftetes Dach mit Holz oder Platten: Glaser genügt nicht — hygrothermische Simulation empfohlen (EN 15026).',
  'dynamic-interior-insulation-massive': () => 'Innendämmung einer massiven Wand: Glaser genügt nicht — hygrothermische Simulation empfohlen (EN 15026).',
  'dynamic-hygrovariable': () => 'Feuchtevariable Dampfbremse: Glaser nähert sie nur an (sd nach der Feuchte der Schicht) — bei einem empfindlichen Bauteil durch Simulation bestätigen.',
  'dynamic-humid-room': () => 'Sehr feuchter Raum (≥ 60 %): Lüftung prüfen; bei einem empfindlichen Bauteil Simulation empfohlen.',
  'm-alu-joints': (p) => `${p.layer}: Plattenstöße mit Aluminiumband verklebt, Spalt entlang jedes Trägers ausgeschäumt und überklebt, Rand geschlossen.`,
  'm-panel-joints': (p) => `${p.layer}: innere Fugen geschlossen (Dichtstoff / Band) — das ist die luftdichte Ebene.`,
  'm-airtight-joints': (p) => `${p.layer}: Stöße verklebt, Anschlüsse an Rahmen, Pfosten, Fenstern und Türen.`,
  'm-penetrations': () => 'Jede Durchdringung (Kabel, Spot, Rohr, Sprinkler) in der luftdichten Ebene mit Manschette oder Band abgedichtet.',
  'm-dry-before-close': () => 'Dämmung und Paneele trocken vor dem Schließen (kein Regenwasser einschließen).',
  'm-ceiling-not-airtight': () => 'Die Spanndecke ist keine luftdichte Ebene (Randprofile, Spots): die Luftdichtheit liegt darüber.',
  'm-post-ends': () => 'Enden der Rohrpfosten geschlossen (eindringende feuchte Luft kondensiert am kalten Stahl).',
  'm-floor-underside': (p, n) => (p.sdBelow === 'tight' ? 'Bodenunterseite gegen Wind, Wasser und Nagetiere geschlossen.' : `Bodenunterseite gegen Wind, Wasser und Nagetiere geschlossen, mit einem diffusionsoffenen Material (sd ≤ ${sdTxt(p.sdBelow, n)} m).`),
  'm-ground-sheet': () => 'PE-Folie auf dem Boden unter der Box.',
  'm-floor-joints': () => 'Plattenstöße des Bodens (Multiplex) oder durchgehender Belag: Luftdichtheit des Bodens.',
};

const TEXTS: Record<Lang, Record<string, T>> = { fr: FR, en: EN, de: DE };

/** Phrase d'un conseil / point de montage dans la langue. */
export function sheetText(item: SheetItem, lang: Lang): string {
  const t = TEXTS[lang][item.id] ?? FR[item.id];
  if (!t) return item.id;
  return t(item.p ?? {}, (v, d = 2) => nb(lang, v, d));
}

export const MONTAGE_ROW_LABELS: Record<Lang, Record<MontageRow['id'], string>> = {
  fr: { 'roof-joints': 'Joints du PIR de toiture (ruban alu)', 'post-joints': 'Joints intérieurs aux poteaux de jonction', 'roof-edge-joint': 'Joint mur / plafond (rive haute)', 'floor-edge-joint': 'Joint mur / plancher (rive basse)', 'door-joints': 'Pourtour des portes', 'floor-board-joints': 'Joints du plancher (multiplex)' },
  en: { 'roof-joints': 'Roof PIR joints (aluminium tape)', 'post-joints': 'Inner joints at the junction posts', 'roof-edge-joint': 'Wall / ceiling joint (top rim)', 'floor-edge-joint': 'Wall / floor joint (bottom rim)', 'door-joints': 'Door perimeters', 'floor-board-joints': 'Floor board joints (plywood)' },
  de: { 'roof-joints': 'Stöße der PIR-Dachdämmung (Aluband)', 'post-joints': 'Innere Fugen an den Verbindungspfosten', 'roof-edge-joint': 'Fuge Wand / Decke (oberer Rahmen)', 'floor-edge-joint': 'Fuge Wand / Boden (unterer Rahmen)', 'door-joints': 'Türumfänge', 'floor-board-joints': 'Plattenstöße des Bodens (Multiplex)' },
};

/** Textes fixes de la section « Couches à mettre en œuvre » du rapport et de l'onglet Excel. */
export const LAYERS_REPORT: Record<Lang, { title: string; intro: string; cols: string[]; rule: string; montage: string; quantities: string; qcols: string[]; dryingSource: string; sheet: string; units: { roll: string; cartridge: string }; toComplete: string; airtight: string; vapour: string }> = {
  fr: {
    title: 'Couches à mettre en œuvre',
    intro: 'Pour chaque paroi : le rôle de chaque couche, la couche étanche à l’air, le pare-vapeur nécessaire (plage de sd calculée avec Glaser et la réserve de séchage, local le plus humide, climat de l’étude), le pare-pluie et les points à contrôler au montage. Les conseils « règle de l’art » ne sont pas des calculs.',
    cols: ['Couche (intérieur → extérieur)', 'Rôle', 'mm', 'sd (m)', ''],
    rule: '(règle de l’art)',
    montage: 'Au montage :',
    quantities: 'Joints à fermer (étanchéité à l’air) — métré',
    qcols: ['Joint', 'Métré', 'm', 'Produit', 'Quantité'],
    dryingSource: 'Réserve de séchage : indicateur inspiré de DIN 4108-3 (90 jours à −5 °C / 80 % puis 90 jours à 12 °C / 70 %, intérieur 20 °C / 50 %) et de DIN 68800-2 (≈ 100 g/m²·an pour un mur, 250 pour une toiture) — conditions et seuils à confirmer sur les textes.',
    sheet: 'Couches',
    units: { roll: 'rouleau(x)', cartridge: 'cartouche(s)' },
    toComplete: 'conditionnement à saisir',
    airtight: 'étanche à l’air',
    vapour: 'contrôle la vapeur',
  },
  en: {
    title: 'Layers to install',
    intro: 'For each element: the role of each layer, the airtight layer, the vapour control layer needed (sd range calculated with Glaser and the drying reserve, most humid room, study climate), the breather membrane and the points to check during assembly. « Good practice » advice is not a calculation.',
    cols: ['Layer (inside → outside)', 'Role', 'mm', 'sd (m)', ''],
    rule: '(good practice)',
    montage: 'During assembly:',
    quantities: 'Joints to seal (airtightness) — quantities',
    qcols: ['Joint', 'Take-off', 'm', 'Product', 'Quantity'],
    dryingSource: 'Drying reserve: indicator based on DIN 4108-3 (90 days at −5 °C / 80 % then 90 days at 12 °C / 70 %, inside 20 °C / 50 %) and DIN 68800-2 (≈ 100 g/m²·year for a wall, 250 for a roof) — conditions and thresholds to be confirmed on the texts.',
    sheet: 'Layers',
    units: { roll: 'roll(s)', cartridge: 'cartridge(s)' },
    toComplete: 'packaging to enter',
    airtight: 'airtight',
    vapour: 'vapour control',
  },
  de: {
    title: 'Einzubauende Schichten',
    intro: 'Für jedes Bauteil: die Rolle jeder Schicht, die luftdichte Ebene, die nötige Dampfbremse (sd-Bereich berechnet mit Glaser und der Trocknungsreserve, feuchtester Raum, Klima der Studie), die Fassadenbahn und die Kontrollpunkte bei der Montage. Hinweise « Regel der Technik » sind keine Berechnung.',
    cols: ['Schicht (innen → außen)', 'Rolle', 'mm', 'sd (m)', ''],
    rule: '(Regel der Technik)',
    montage: 'Bei der Montage:',
    quantities: 'Abzudichtende Fugen (Luftdichtheit) — Aufmaß',
    qcols: ['Fuge', 'Aufmaß', 'm', 'Produkt', 'Menge'],
    dryingSource: 'Trocknungsreserve: Kennwert in Anlehnung an DIN 4108-3 (90 Tage bei −5 °C / 80 %, dann 90 Tage bei 12 °C / 70 %, innen 20 °C / 50 %) und DIN 68800-2 (≈ 100 g/m²·a für eine Wand, 250 für ein Dach) — Bedingungen und Grenzwerte am Normtext zu bestätigen.',
    sheet: 'Schichten',
    units: { roll: 'Rolle(n)', cartridge: 'Kartusche(n)' },
    toComplete: 'Gebinde einzugeben',
    airtight: 'luftdicht',
    vapour: 'Dampfbremse',
  },
};
