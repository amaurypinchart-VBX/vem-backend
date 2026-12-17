// Rapport PDF de l'étude d'un bâtiment saisi (T15–T17) — même moteur de mise en page que le rapport Viewbox
// (`structure/report/doc.ts`) : couverture avec verdict, synthèse, bases, bâtiment (plan des niveaux, surfaces, baies),
// parois, ponts thermiques (coupe calculée de chaque jonction, continuité de l'isolant), étanchéité à l'air et
// raccords, humidité (surfaces, parties courantes, Glaser, couches à mettre en œuvre), exigences, bilan, à vérifier.
// Vocabulaire neutre (pas de « box », « rives », « capots »). Chaque chiffre vient du résultat du calcul. Pur.
import type { Block, Cell, LaidPage, TableCol } from '../../structure/report/doc';
import { GLOBAL_VERDICT, STATUS_LABELS } from './statusI18n';
import { JUR_LABELS, jurisdictionBlocks, regulatoryTextIn } from './jurisdictionI18n';
import { studyStatuses } from '../core/statuses';
import { projectText } from '../core/audit';
import { genericContributions } from '../core/contributions';
import { CONTRIB_LABELS } from './contribI18n';
import { contributionBlocks, faceRegisterBlocks, qualificationBlocks } from './contribTable';
import { A4, BRAND, GREY, INK, PAGE, RULE, SIZE, VERDICT_COLORS, paginate, r2, renderPage, svgLine, svgRect, svgText, tocEntries, verdictIcon, watermarkSvg, wordmark } from '../../structure/report/doc';
import { textWidth, wrapText } from '../../structure/report/metrics';
import type { Verdict } from '../core/records';
import type { GenericStudyResult, GenericStudySettings } from '../core/genericStudy';
import { genericStatusInput } from '../core/genericStudy';
import type { GenericJunctionKind } from '../core/genericBuilding';
import type { ThermalLibrary } from '../library/merge';
import type { DetailResult, DetailSpec } from '../core/detail';
import { fRsiMin, zoneConditions } from '../core/zones';
import type { Lang } from './i18n';
import { THERMAL_LABELS, defaultTextIn, nb } from './i18n';
import { detailFigureHeight, detailSvg } from './figures';
import { KIND_NAMES, LAYERS_REPORT, sheetText } from './layersI18n';
import { fmtFRsi, fmtFRsiGap } from '../core/fRsiCompare';

export interface GenericReportInput {
  lang: Lang;
  project: { name: string; number: string; client: string; address: string };
  author: string;
  date: Date;
  version: string;
  studyName: string;
  settings: GenericStudySettings;
  result: GenericStudyResult;
  lib: ThermalLibrary;
  /** coupe 2D de chaque jonction (clé de la jonction) */
  details: Array<{ key: string; detail: { spec: DetailSpec; d: DetailResult } | null }>;
}

export const GJ_LABEL: Record<Lang, Record<GenericJunctionKind, string>> = {
  fr: { 'corner-out': 'Angle sortant', 'corner-in': 'Angle rentrant', 'wall-roof': 'Mur ↔ toiture', 'wall-floor-ground': 'Mur ↔ plancher sur terre-plein', 'wall-floor-crawl': 'Mur ↔ plancher sur vide sanitaire', 'wall-floor-outside': 'Mur ↔ plancher sur air extérieur', 'wall-intermediate': 'Mur ↔ plancher intermédiaire', 'window-sill': 'Baie — appui', 'window-head': 'Baie — linteau', 'window-jamb': 'Baie — tableau', 'column-in-wall': 'Poteau dans le mur', ridge: 'Faîtage (hall)', 'roof-light': 'Bord de bande translucide (hall)' },
  en: { 'corner-out': 'External corner', 'corner-in': 'Internal corner', 'wall-roof': 'Wall ↔ roof', 'wall-floor-ground': 'Wall ↔ ground floor', 'wall-floor-crawl': 'Wall ↔ floor over crawl space', 'wall-floor-outside': 'Wall ↔ floor over outside air', 'wall-intermediate': 'Wall ↔ intermediate floor', 'window-sill': 'Opening — sill', 'window-head': 'Opening — head', 'window-jamb': 'Opening — jamb', 'column-in-wall': 'Column in the wall', ridge: 'Ridge (hall)', 'roof-light': 'Edge of a translucent strip (hall)' },
  de: { 'corner-out': 'Außenecke', 'corner-in': 'Innenecke', 'wall-roof': 'Wand ↔ Dach', 'wall-floor-ground': 'Wand ↔ Bodenplatte', 'wall-floor-crawl': 'Wand ↔ Boden über Kriechkeller', 'wall-floor-outside': 'Wand ↔ Boden über Außenluft', 'wall-intermediate': 'Wand ↔ Geschossdecke', 'window-sill': 'Öffnung — Brüstung', 'window-head': 'Öffnung — Sturz', 'window-jamb': 'Öffnung — Laibung', 'column-in-wall': 'Stütze in der Wand', ridge: 'First (Halle)', 'roof-light': 'Rand eines Lichtbands (Halle)' },
};

const T: Record<Lang, Record<string, string>> = {
  fr: {
    title: 'Étude thermique',
    subtitle: 'Enveloppe d’un bâtiment : parois, ponts thermiques, humidité, couches à mettre en œuvre',
    warning: 'Pré-étude interne — à faire valider par un bureau d’études',
    summary: 'Synthèse', basis: 'Bases', building: 'Bâtiment', parts: 'Parois et baies', bridges: 'Ponts thermiques', air: 'Étanchéité à l’air et raccords', moisture: 'Humidité', req: 'Exigences', bilan: 'Bilan', verify: 'À vérifier, non vérifié',
    keyUmean: 'U moyen de l’enveloppe', keyTarget: 'Objectif', keyH: 'H_T', keyA: 'Surface de l’enveloppe', keyBridges: 'Part des ponts thermiques', keyVolume: 'Volume chauffé',
    weighs: 'Ce qui pèse le plus', posteCols: 'Poste|H (W/K)|%',
    norms: 'EN ISO 6946:2017 (parois) ; EN ISO 10211:2017 (ponts thermiques, calcul numérique 2D) ; EN ISO 13370:2017 (planchers bas) ; EN ISO 10077-1:2017 (baies, méthode simplifiée) ; EN ISO 13788:2012 (humidité, Glaser) ; EN ISO 13789:2017 (H_T, dimensions extérieures). Formules des normes saisies sans relecture des textes : à confirmer.',
    climate: 'Climat', place: 'Lieu', thetaE: 'θe de calcul', thetaM: 'Mois le plus froid', rhE: 'HR extérieure', source: 'Source',
    rooms: 'Locaux', roomCols: 'Niveau|Usage|θi (°C)|HR (%)|fRsi,min',
    levels: 'Niveaux', levelCols: 'Niveau|Hauteur (m)|Surface (m²)|Périmètre (m)',
    halls: 'Halls et tentes', hallCols: 'Hall|Toiture|L × portée (m)|Égout / faîtage (m)|Pans (m²)|Murs (m²)|Sol (m²)', hallTwo: 'deux pans', hallMono: 'un pan', hallFace: 'pan|long pan|pignon|sol|bande',
    surfaces: 'Surfaces de l’enveloppe', surfCols: 'Élément|Paroi type|A (m²)|U (W/m²K)|b|H (W/K)',
    openings: 'Baies', openCols: 'Baie|Côté|Nombre|l × h (m)|U (W/m²K)|Origine',
    bridgeCols: 'Jonction|Longueur (m)|ψ (W/mK)|H (W/K)|fRsi|Isolant',
    continuous: 'continu', interrupted: 'interrompu',
    facts: 'ψe = {psi} W/mK ; fRsi = {f} (minimum {fmin}) ; isolant {ins}.',
    raccordCols: 'Raccord|Type|m',
    raccordKinds: 'airtight=étanchéité à l’air|wind=pare-vapeur / pare-vent extérieur|insulation-gap=isolant interrompu',
    noRaccord: 'Aucun raccord identifié.',
    surfaceMoisture: 'Humidité de surface (moisissure, condensation)', riskCols: 'Jonction|fRsi|Minimum|État', ok: 'sans risque', risk: 'risque',
    fields: 'Parties courantes à ossature (au droit des montants, chevrons, solives)', fieldCols: 'Paroi|fRsi|Minimum|État',
    glaser: 'Condensation dans les parois (Glaser)', glaserCols: 'Paroi|Résultat|g/m² par jour',
    gNone: 'pas de condensation', gCond: 'condensation', gMissing: 'données manquantes', gSealed: 'étanche des deux côtés',
    reqCols: 'Exigence|Valeur|Limite|η|État',
    noReq: 'Aucun jeu d’exigences saisi : seul l’objectif U moyen est contrôlé.',
    missing: 'Manque (rend l’étude incomplète)', toVerify: 'À vérifier (rend le verdict « limite » au mieux)',
    notVerified: 'Non vérifié : étanchéité à l’air mesurée (n50), ventilation, apports solaires, régime dynamique, besoins de chauffage, ponts thermiques ponctuels des fixations.',
    verdict_ok: 'Objectif atteint', verdict_limit: 'Objectif atteint de justesse ou valeurs à vérifier', verdict_fail: 'Objectif non atteint', verdict_incomplete: 'Étude incomplète',
    footer: 'VEM · Étude thermique — pré-étude interne', header_number: 'N°', header_client: 'Client', header_project: 'Projet',
    caption: 'Coupe calculée — {name}',
  },
  en: {
    title: 'Thermal study',
    subtitle: 'Building envelope: elements, thermal bridges, moisture, layers to install',
    warning: 'Internal pre-study — to be validated by an engineering office',
    summary: 'Summary', basis: 'Basis', building: 'Building', parts: 'Elements and openings', bridges: 'Thermal bridges', air: 'Airtightness and connections', moisture: 'Moisture', req: 'Requirements', bilan: 'Heat loss balance', verify: 'To be checked, not verified',
    keyUmean: 'Mean U of the envelope', keyTarget: 'Target', keyH: 'H_T', keyA: 'Envelope area', keyBridges: 'Share of thermal bridges', keyVolume: 'Heated volume',
    weighs: 'What weighs most', posteCols: 'Item|H (W/K)|%',
    norms: 'EN ISO 6946:2017 (elements); EN ISO 10211:2017 (thermal bridges, 2D numerical calculation); EN ISO 13370:2017 (ground floors); EN ISO 10077-1:2017 (openings, simplified method); EN ISO 13788:2012 (moisture, Glaser); EN ISO 13789:2017 (H_T, external dimensions). Formulas typed without re-reading the texts: to be confirmed.',
    climate: 'Climate', place: 'Place', thetaE: 'Design θe', thetaM: 'Coldest month', rhE: 'Outdoor RH', source: 'Source',
    rooms: 'Rooms', roomCols: 'Level|Use|θi (°C)|RH (%)|fRsi,min',
    levels: 'Levels', levelCols: 'Level|Height (m)|Area (m²)|Perimeter (m)',
    halls: 'Halls and tents', hallCols: 'Hall|Roof|L × span (m)|Eaves / ridge (m)|Slopes (m²)|Walls (m²)|Floor (m²)', hallTwo: 'two slopes', hallMono: 'single slope', hallFace: 'slope|long side|gable|floor|strip',
    surfaces: 'Envelope areas', surfCols: 'Element|Element type|A (m²)|U (W/m²K)|b|H (W/K)',
    openings: 'Openings', openCols: 'Opening|Side|Number|w × h (m)|U (W/m²K)|Origin',
    bridgeCols: 'Junction|Length (m)|ψ (W/mK)|H (W/K)|fRsi|Insulation',
    continuous: 'continuous', interrupted: 'interrupted',
    facts: 'ψe = {psi} W/mK; fRsi = {f} (minimum {fmin}); insulation {ins}.',
    raccordCols: 'Connection|Type|m',
    raccordKinds: 'airtight=airtightness|wind=exterior wind / weather barrier|insulation-gap=interrupted insulation',
    noRaccord: 'No connection identified.',
    surfaceMoisture: 'Surface moisture (mould, condensation)', riskCols: 'Junction|fRsi|Minimum|Status', ok: 'no risk', risk: 'risk',
    fields: 'Framed plain areas (over studs, rafters, joists)', fieldCols: 'Element|fRsi|Minimum|Status',
    glaser: 'Interstitial condensation (Glaser)', glaserCols: 'Element|Result|g/m² per day',
    gNone: 'no condensation', gCond: 'condensation', gMissing: 'missing data', gSealed: 'tight on both sides',
    reqCols: 'Requirement|Value|Limit|η|Status',
    noReq: 'No requirement set entered: only the mean U target is checked.',
    missing: 'Missing (makes the study incomplete)', toVerify: 'To be checked (caps the verdict at « limit »)',
    notVerified: 'Not verified: measured airtightness (n50), ventilation, solar gains, dynamic behaviour, heating needs, point bridges of fixings.',
    verdict_ok: 'Target met', verdict_limit: 'Target just met or values to be checked', verdict_fail: 'Target not met', verdict_incomplete: 'Incomplete study',
    footer: 'VEM · Thermal study — internal pre-study', header_number: 'No.', header_client: 'Client', header_project: 'Project',
    caption: 'Calculated section — {name}',
  },
  de: {
    title: 'Wärmeschutzstudie',
    subtitle: 'Gebäudehülle: Bauteile, Wärmebrücken, Feuchte, einzubauende Schichten',
    warning: 'Interne Vorstudie — von einem Ingenieurbüro zu prüfen',
    summary: 'Zusammenfassung', basis: 'Grundlagen', building: 'Gebäude', parts: 'Bauteile und Öffnungen', bridges: 'Wärmebrücken', air: 'Luftdichtheit und Anschlüsse', moisture: 'Feuchte', req: 'Anforderungen', bilan: 'Bilanz', verify: 'Zu prüfen, nicht geprüft',
    keyUmean: 'Mittlerer U-Wert der Hülle', keyTarget: 'Ziel', keyH: 'H_T', keyA: 'Hüllfläche', keyBridges: 'Anteil der Wärmebrücken', keyVolume: 'Beheiztes Volumen',
    weighs: 'Was am meisten zählt', posteCols: 'Posten|H (W/K)|%',
    norms: 'EN ISO 6946:2017 (Bauteile); EN ISO 10211:2017 (Wärmebrücken, numerisch 2D); EN ISO 13370:2017 (erdberührte Böden); EN ISO 10077-1:2017 (Öffnungen, vereinfacht); EN ISO 13788:2012 (Feuchte, Glaser); EN ISO 13789:2017 (H_T, Außenmaße). Formeln ohne erneute Prüfung des Normtextes eingegeben: zu bestätigen.',
    climate: 'Klima', place: 'Ort', thetaE: 'θe Bemessung', thetaM: 'Kältester Monat', rhE: 'Relative Feuchte außen', source: 'Quelle',
    rooms: 'Räume', roomCols: 'Geschoss|Nutzung|θi (°C)|rF (%)|fRsi,min',
    levels: 'Geschosse', levelCols: 'Geschoss|Höhe (m)|Fläche (m²)|Umfang (m)',
    halls: 'Hallen und Zelte', hallCols: 'Halle|Dach|L × Spannweite (m)|Traufe / First (m)|Dachflächen (m²)|Wände (m²)|Boden (m²)', hallTwo: 'Satteldach', hallMono: 'Pultdach', hallFace: 'Dachfläche|Längsseite|Giebel|Boden|Lichtband',
    surfaces: 'Hüllflächen', surfCols: 'Bauteil|Aufbau|A (m²)|U (W/m²K)|b|H (W/K)',
    openings: 'Öffnungen', openCols: 'Öffnung|Seite|Anzahl|B × H (m)|U (W/m²K)|Herkunft',
    bridgeCols: 'Anschluss|Länge (m)|ψ (W/mK)|H (W/K)|fRsi|Dämmung',
    continuous: 'durchgehend', interrupted: 'unterbrochen',
    facts: 'ψe = {psi} W/mK; fRsi = {f} (Minimum {fmin}); Dämmung {ins}.',
    raccordCols: 'Anschluss|Art|m',
    raccordKinds: 'airtight=Luftdichtheit|wind=äußere Wind- / Wetterschutzebene|insulation-gap=unterbrochene Dämmung',
    noRaccord: 'Kein Anschluss festgestellt.',
    surfaceMoisture: 'Oberflächenfeuchte (Schimmel, Tauwasser)', riskCols: 'Anschluss|fRsi|Minimum|Zustand', ok: 'kein Risiko', risk: 'Risiko',
    fields: 'Regelbereiche mit Tragwerk (über Ständern, Sparren, Balken)', fieldCols: 'Bauteil|fRsi|Minimum|Zustand',
    glaser: 'Tauwasser im Bauteil (Glaser)', glaserCols: 'Bauteil|Ergebnis|g/m² pro Tag',
    gNone: 'kein Tauwasser', gCond: 'Tauwasser', gMissing: 'Daten fehlen', gSealed: 'beidseitig dicht',
    reqCols: 'Anforderung|Wert|Grenze|η|Zustand',
    noReq: 'Kein Anforderungssatz eingegeben: nur das Ziel für den mittleren U-Wert wird geprüft.',
    missing: 'Fehlt (Studie unvollständig)', toVerify: 'Zu prüfen (Ergebnis höchstens « knapp »)',
    notVerified: 'Nicht geprüft: gemessene Luftdichtheit (n50), Lüftung, solare Gewinne, dynamisches Verhalten, Heizwärmebedarf, punktuelle Wärmebrücken der Befestigungen.',
    verdict_ok: 'Ziel erreicht', verdict_limit: 'Ziel knapp erreicht oder Werte zu prüfen', verdict_fail: 'Ziel nicht erreicht', verdict_incomplete: 'Unvollständige Studie',
    footer: 'VEM · Wärmeschutzstudie — interne Vorstudie', header_number: 'Nr.', header_client: 'Kunde', header_project: 'Projekt',
    caption: 'Berechneter Schnitt — {name}',
  },
};

const cols = (s: string, w: number[], end: number[] = []): TableCol[] => s.split('|').map((title, i) => ({ title, w: w[i] ?? 1, ...(end.includes(i) ? { align: 'end' as const } : {}) }));
const fill = (s: string, p: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => p[k] ?? '');

/** Plan des niveaux (contours, côtés L0:0…, baies). */
function planSvg(s: GenericStudySettings, r: GenericStudyResult, box: { x: number; y: number; w: number; h: number }): string {
  const pts = s.building.levels.flatMap((l) => l.outline);
  if (!pts.length) return '';
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.min((box.w - 16) / Math.max(1, x1 - x0), (box.h - 10) / Math.max(1, y1 - y0));
  const X = (x: number) => box.x + 8 + (x - x0) * k;
  const Y = (y: number) => box.y + box.h - 5 - (y - y0) * k;
  const out: string[] = [];
  const colors = ['#1d4ed8', '#b45309', '#15803d', '#7c3aed'];
  s.building.levels.forEach((lv, i) => {
    const c = colors[i % colors.length];
    out.push(`<polygon points="${lv.outline.map((p) => `${r2(X(p[0]))},${r2(Y(p[1]))}`).join(' ')}" fill="${c}" fill-opacity="0.06" stroke="${c}" stroke-width="${i ? 0.25 : 0.4}"${i ? ' stroke-dasharray="1.2 0.8"' : ''}/>`);
  });
  for (const e of r.env.edges.filter((x) => x.level === 0 || s.building.levels.length === 1)) {
    const mx = (e.a[0] + e.b[0]) / 2;
    const my = (e.a[1] + e.b[1]) / 2;
    out.push(svgText(X(mx) + e.normal[0] * 3, Y(my) - e.normal[1] * 3 + 1, e.id, { size: 2.2, color: GREY, anchor: 'middle' }));
  }
  return out.join('');
}

export function buildGenericReport(inp: GenericReportInput): { pages: Array<{ svg: string; size: { w: number; h: number } }>; verdict: Verdict } {
  const { lang, settings: s, result: r, lib } = inp;
  const L = THERMAL_LABELS[lang];
  const G = T[lang];
  const LR = LAYERS_REPORT[lang];
  const N = (v: number | undefined, d = 2) => nb(lang, v, d);
  const hallName = (id?: string) => {
    if (!id) return '';
    const nm = r.env.halls.find((h) => h.id === id)?.name ?? '';
    return nm.includes(id) ? nm : `${id} ${nm}`.trim();
  };
  // libellé d'une face de hall dans la langue du rapport (H1:pan-A, H1:long-B, H1:pignon-A, H1:sol, H1:pan-A:B1)
  const [fPan, fLong, fGable, fFloor, fStrip] = G.hallFace.split('|');
  const hallFaceLabel = (id: string) => {
    const [hid, face, strip] = id.split(':');
    const [kind, tag] = (face ?? '').split('-');
    const name = kind === 'pan' ? `${fPan} ${tag}` : kind === 'long' ? `${fLong} ${tag}` : kind === 'pignon' ? `${fGable} ${tag}` : kind === 'sol' ? fFloor : face;
    return `${hallName(hid)} — ${strip ? `${fStrip} ${strip} (${name})` : name}`;
  };
  const blocks: Block[] = [];
  const h1 = (num: string, text: string) => blocks.push({ t: 'heading', level: 1, num, text });
  const h2 = (num: string, text: string) => blocks.push({ t: 'heading', level: 2, num, text });
  const para = (text: string, o: Partial<{ size: number; bold: boolean; color: string }> = {}) => blocks.push({ t: 'para', text, ...o });
  const table = (c: TableCol[], rows: Cell[][]) => blocks.push({ t: 'table', cols: c, rows });
  const verdict = r.verdict;
  const cname = (k: string | undefined) => (k ? (lib.constructions.get(k)?.name ?? k) : '—');
  const reasons: string[] = [];
  if (r.Umean !== undefined) reasons.push(`${G.keyUmean} ${N(r.Umean, 3)} W/m²K (${G.keyTarget} ≤ ${N(s.target.value, 2)})`);
  if (r.missing.length) reasons.push(`${G.missing} : ${r.missing.length}`);
  if (r.toVerify.length) reasons.push(`${G.toVerify} : ${r.toVerify.length}`);
  if (r.requirements) reasons.push(`${G.req} : ${G[`verdict_${r.requirements.verdict}`]}`);

  // 1 synthèse
  h1('1', G.summary);
  // lot 1 : quatre statuts et conclusion globale (mêmes règles que l'étude Viewbox), puis les chiffres
  const SL = STATUS_LABELS[lang];
  const st = studyStatuses({ ...genericStatusInput(r), jurisdiction: s.jurisdiction, project: s.project });
  blocks.push({
    t: 'callout',
    verdict: GLOBAL_VERDICT[st.global.level],
    title: `${SL.head.global} : ${SL.global(st.global)}`,
    lines: [
      `${SL.head.target} — ${SL.level[st.target.level]} : ${SL.target(st.target, N)}`,
      `${SL.head.inputs} — ${SL.level[st.inputs.level]} : ${SL.inputs(st.inputs)}`,
      `${SL.head.moisture} — ${SL.level[st.moisture.level]} : ${SL.moisture(st.moisture)}`,
      `${SL.head.regulatory} — ${SL.level[st.regulatory.level]} : ${regulatoryTextIn(lang, st.regulatory, s.jurisdiction, N)}`,
    ],
  });
  blocks.push({ t: 'bullets', items: reasons });
  blocks.push({
    t: 'kv',
    rows: [
      [SL.identity.project, s.project?.number || s.project?.name ? projectText(s.project) : '—'],
      [SL.identity.engine, r.engine ?? '—'],
      ...(s.origin ? ([[SL.identity.origin, projectText(s.origin)]] as Array<[string, string]>) : []),
    ],
  });
  blocks.push({
    t: 'kv',
    rows: [
      [G.keyUmean, `${N(r.Umean, 3)} W/m²K`],
      [G.keyTarget, `≤ ${N(s.target.value, 2)} W/m²K`],
      [G.keyH, `${N(r.H, 1)} W/K`],
      [G.keyA, `${N(r.area, 1)} m²`],
      [G.keyBridges, r.H ? `${N(((r.Hbridges ?? 0) / r.H) * 100, 0)} %` : '—'],
      [G.keyVolume, `${N(r.env.volume, 0)} m³`],
    ],
    labelWidth: 70,
  });
  h2('1.1', G.weighs);
  table(cols(G.posteCols, [5, 1, 1], [1, 2]), r.postes.slice(0, 12).map((p) => [p.key.startsWith('strip:') ? hallFaceLabel(p.key.slice(6)) : p.label, N(p.H, 1), p.share !== undefined ? N(p.share * 100, 0) : '—']));

  // 2 bases
  h1('2', G.basis);
  para(G.norms, { size: SIZE.small });
  h2('2.1', G.climate);
  blocks.push({
    t: 'kv',
    rows: [
      [G.place, defaultTextIn(lang, s.climate.place)],
      [G.thetaE, `${N(s.climate.thetaE, 1)} °C`],
      [G.thetaM, `${N(s.climate.thetaEMould ?? s.climate.thetaE, 1)} °C`],
      [G.rhE, `${N(s.climate.rhE * 100, 0)} %`],
      [G.source, defaultTextIn(lang, s.climate.source)],
    ],
    labelWidth: 50,
  });
  h2('2.2', G.rooms);
  table(
    cols(G.roomCols, [2, 2, 1, 1, 1], [2, 3, 4]),
    [...s.building.levels.map((lv) => ({ id: lv.id, name: lv.name, use: lv.use ?? 'bureau' })), ...(s.building.halls ?? []).map((h) => ({ id: h.id, name: `${h.id} — ${h.name}`, use: h.use ?? 'sport' }))].map((lv) => {
      const z = zoneConditions(s.zones[lv.id] ?? { use: lv.use, heated: true }, s.climate);
      const f = fRsiMin(z.theta, z.rh, s.climate.thetaE, s.climate.thetaEMould ?? s.climate.thetaE);
      return [lv.name, L.uses[z.use as keyof typeof L.uses] ?? z.label, N(z.theta, 0), N(z.rh * 100, 0), N(Math.max(f.fMould, f.fDew), 2)];
    }),
  );

  // 3 bâtiment
  h1('3', G.building);
  blocks.push({ t: 'figure', h: 70, svg: (x, y, w, h) => planSvg(s, r, { x, y, w, h }) });
  // lot 5 : numéros des sous-sections au fil de l'eau (niveaux, halls)
  let n3 = 0;
  const h3 = (t: string) => h2(`3.${++n3}`, t);
  if (r.env.levels.length) {
    h3(G.levels);
    table(cols(G.levelCols, [3, 1, 1, 1], [1, 2, 3]), r.env.levels.map((l) => [l.name, N(l.height / 1000, 2), N(l.area, 1), N(l.perimeter, 1)]));
  }
  if (r.env.halls.length) {
    h3(G.halls);
    table(
      cols(G.hallCols, [2.2, 1.1, 1.3, 1.3, 1, 1, 1], [2, 3, 4, 5, 6]),
      r.env.halls.map((h) => {
        const g = h.geometry;
        const sumOf = (pred: (f: (typeof g.faces)[number]) => boolean) => g.faces.filter(pred).reduce((a, f) => a + f.area, 0);
        const p = h.params;
        return [hallName(h.id), p.roof === 'two' ? G.hallTwo : G.hallMono, `${N(p.length / 1000, 2)} × ${N(p.span / 1000, 2)}`, `${N(p.eaves / 1000, 2)} / ${N((p.eaves + p.rise) / 1000, 2)}`, N(sumOf((f) => f.element === 'roof' || !!f.strip), 2), N(sumOf((f) => f.element === 'wall'), 2), N(g.floorArea, 2)];
      }),
    );
  }
  h3(G.surfaces);
  table(cols(G.surfCols, [1.3, 3.6, 0.9, 0.9, 0.6, 0.9], [2, 3, 4, 5]), r.surfaces.map((x) => [L.elements[x.element as keyof typeof L.elements] ?? x.element, x.key.startsWith('strip:') ? hallFaceLabel(x.key.slice(6)) : x.hall ? `${hallName(x.hall)} — ${x.construction ? cname(x.construction) : x.label}` : x.construction ? cname(x.construction) : x.label, N(x.area, 1), N(x.U, 3), N(x.b, 2), N(x.H, 1)]));
  if (r.openings.length) {
    h3(G.openings);
    table(cols(G.openCols, [1, 1, 0.8, 1.4, 1, 1.2], [2, 4]), r.openings.map((o) => [o.id, o.edge, String(o.count), `${N(o.w / 1000, 2)} × ${N(o.h / 1000, 2)}`, N(o.U, 2), o.from]));
  }
  // registre des faces (lot 2)
  h3(CONTRIB_LABELS[lang].register.title);
  blocks.push(...faceRegisterBlocks(lang, r.faces.map((f) => (f.id.includes(':') && r.env.halls.some((h) => f.id.startsWith(`${h.id}:`)) ? { ...f, label: hallFaceLabel(f.id) } : f))));

  // 4 parois (calcul de chaque paroi type)
  h1('4', G.parts);
  for (const rec of r.records.filter((x) => x.key === 'thermal.U' || x.key === 'thermal.periodU' || x.key.startsWith('thermal.iso13370') || x.key === 'thermal.opening')) blocks.push({ t: 'record', rec, labels: L.record });

  // 5 ponts thermiques
  h1('5', G.bridges);
  table(
    cols(G.bridgeCols, [3, 1, 1, 1, 0.8, 1.1], [1, 2, 3, 4]),
    r.junctions.map((j) => [`${j.hall ? `${hallName(j.hall)} — ` : ''}${GJ_LABEL[lang][j.kind]}${j.detail.opening ? ` (${j.detail.opening})` : ''}`, N(j.length, 1), N(j.psi, 3), N(j.H, 2), fmtFRsi(j.fRsi, lang), j.continuity ? (j.continuity.insulation === 'continuous' ? G.continuous : G.interrupted) : '—']),
  );
  let n5 = 0;
  for (const j of r.junctions) {
    const det = inp.details.find((x) => x.key === j.key)?.detail;
    if (!det) continue;
    n5++;
    const name = `${GJ_LABEL[lang][j.kind]} — ${cname(j.wall)}${j.other && j.other !== j.wall ? ` / ${cname(j.other)}` : ''}`;
    h2(`5.${n5}`, (j.hall ? `${hallName(j.hall)} — ` : '') + GJ_LABEL[lang][j.kind] + (j.detail.opening ? ` (${j.detail.opening})` : ''));
    const theta = det.spec.theta ?? { in: 20, out: s.climate.thetaE };
    blocks.push({
      t: 'figure',
      h: detailFigureHeight(det.spec, 150),
      svg: (x, y, w, h) => detailSvg(det.spec, det.d, { x: x + (w - 150) / 2, y, w: 150, h }, { legend: L.t.tempLegend(N(theta.out, 0), N(theta.in, 0)), cold: L.t.coldPoint, thetaE: theta.out, thetaI: theta.in, fmt: (t) => N(t, 0), display: L.t.displayLegend, air: L.t.airLabels, sides: L.t.sectionSides }),
      caption: fill(G.caption, { name }),
    });
    para(fill(G.facts, { psi: N(j.psi, 3), f: fmtFRsi(j.fRsi, lang), fmin: fmtFRsi(j.mould?.fMin, lang), ins: j.continuity ? (j.continuity.insulation === 'continuous' ? G.continuous : G.interrupted) : '—' }), { size: SIZE.small });
    if (lang === 'fr' && j.continuity?.notes.length) blocks.push({ t: 'bullets', items: j.continuity.notes, size: SIZE.small, color: GREY });
  }

  // 6 étanchéité à l'air et raccords
  h1('6', G.air);
  const kinds = Object.fromEntries(G.raccordKinds.split('|').map((x) => x.split('=') as [string, string]));
  if (!r.raccords.length) para(G.noRaccord);
  else table(cols(G.raccordCols, [4, 1.6, 0.8], [2]), r.raccords.map((x) => [x.where, kinds[x.kind] ?? x.kind, N(x.m, 1)]));

  // 7 humidité
  h1('7', G.moisture);
  h2('7.1', G.surfaceMoisture);
  table(cols(G.riskCols, [3, 1, 1, 1.2], [1, 2]), r.junctions.filter((j) => j.mould).map((j) => [`${j.hall ? `${hallName(j.hall)} — ` : ''}${GJ_LABEL[lang][j.kind]}`, fmtFRsi(j.fRsi, lang), fmtFRsi(j.mould?.fMin, lang), { text: j.mould?.ok ? G.ok : `${G.risk} (${fmtFRsiGap((j.fRsi ?? 0) - (j.mould?.fMin ?? 0), lang)})`, color: j.mould?.ok ? VERDICT_COLORS.ok : VERDICT_COLORS.fail }]));
  if (r.fields.length) {
    para(G.fields, { bold: true, size: SIZE.small });
    table(cols(G.fieldCols, [3, 1, 1, 1.2], [1, 2]), r.fields.map((f) => [f.name, fmtFRsi(f.fRsi, lang), fmtFRsi(f.fMin, lang), f.ok === undefined ? '—' : { text: f.ok ? G.ok : `${G.risk} (${fmtFRsiGap((f.fRsi ?? 0) - (f.fMin ?? 0), lang)})`, color: f.ok ? VERDICT_COLORS.ok : VERDICT_COLORS.fail }]));
  }
  h2('7.2', G.glaser);
  table(
    cols(G.glaserCols, [3, 2, 1], [2]),
    r.vapour.map((v) => {
      const res = v.result;
      const st = res.missing.length ? G.gMissing : res.sealed ? G.gSealed : res.planes.length ? G.gCond : G.gNone;
      return [v.name, { text: st, color: res.planes.length || res.missing.length ? VERDICT_COLORS.fail : VERDICT_COLORS.ok }, res.planes.length ? N(res.perDay, 1) : '—'];
    }),
  );
  if (r.sheets.length) {
    h2('7.3', LR.title);
    para(LR.intro, { size: SIZE.small });
    for (const sh of r.sheets) {
      para(sh.name, { bold: true });
      table(
        LR.cols.map((t, i) => ({ title: t, w: i === 0 ? 3.4 : i === 1 ? 2.2 : i === 4 ? 1.8 : 0.8, align: i === 2 || i === 3 ? ('end' as const) : undefined })),
        sh.layers.map((l) => [l.name, KIND_NAMES[lang][l.kind], l.t >= 1 ? N(l.t, 0) : '—', l.sd === undefined ? '—' : l.sd >= 1000 ? '∞' : N(l.sd, l.sd < 1 ? 2 : 1), [l.airtight ? LR.airtight : '', l.vapour ? LR.vapour : ''].filter(Boolean).join(', ')]),
      );
      blocks.push({ t: 'bullets', items: sh.items.map((it) => `${sheetText(it, lang)}${it.computed ? '' : ` ${LR.rule}`}`), size: SIZE.small });
      if (sh.montage.length) {
        para(LR.montage, { bold: true, size: SIZE.small });
        blocks.push({ t: 'bullets', items: sh.montage.map((it) => sheetText(it, lang)), size: SIZE.small });
      }
    }
    para(LR.dryingSource, { size: SIZE.small, color: GREY });
  }

  // 8 exigences
  h1('8', G.req);
  if (!r.requirements) para(G.noReq);
  else {
    para(`${s.requirement?.name ?? ''} — ${s.requirement?.source.ref ?? ''}`, { size: SIZE.small, color: GREY });
    table(cols(G.reqCols, [3.4, 1, 1, 0.8, 1.2], [1, 2, 3]), r.requirements.rows.map((x) => [x.label, x.value !== undefined ? N(x.value, 3) : '—', N(x.limit, 2), N(x.eta, 2), { text: G[`verdict_${x.verdict}`], color: VERDICT_COLORS[x.verdict] }]));
  }

  // 9 bilan
  h1('9', G.bilan);
  for (const rec of r.records.filter((x) => x.key === 'thermal.HT' || x.key === 'thermal.Umean')) blocks.push({ t: 'record', rec, labels: L.record });
  // bilan détaillé terme par terme (lot 3)
  h2('9.1', CONTRIB_LABELS[lang].title);
  blocks.push(
    ...contributionBlocks(lang, genericContributions(r), (c) => {
      // lot 5 : un terme d'un hall garde le nom du hall
      const hid = c.family === 'linear' ? r.junctions.find((j) => `L:${j.key}` === c.id)?.hall : r.surfaces.find((x) => `S:${x.key}` === c.id)?.hall;
      const pre = hid ? `${hallName(hid)} — ` : '';
      if (c.id.startsWith('S:strip:')) return hallFaceLabel(c.id.slice(8));
      return pre + (c.family === 'linear' ? `${GJ_LABEL[lang][c.kind as GenericJunctionKind] ?? c.label} — ${cname(c.wall)}` : c.kind === 'glazing' || c.kind === 'door' ? `${L.elements[c.kind]} ${c.id.split(':').pop()}` : `${L.elements[(c.kind ?? 'wall') as 'wall']} — ${cname(c.wall)}`);
    }),
  );

  // 10 à vérifier
  h1('10', G.verify);
  // lot 8 : procédure réglementaire et justificatif local
  para(JUR_LABELS[lang].section, { bold: true });
  blocks.push(...jurisdictionBlocks(lang, st.regulatory, s.jurisdiction, N, SIZE.small));
  para(CONTRIB_LABELS[lang].qualTitle, { bold: true });
  blocks.push(...qualificationBlocks(lang));
  if (r.missing.length || r.moistureMissing?.length) {
    para(G.missing, { bold: true });
    blocks.push({ t: 'bullets', items: [...r.missing, ...(r.moistureMissing ?? [])], size: SIZE.small });
  }
  if (r.toVerify.length) {
    para(G.toVerify, { bold: true });
    blocks.push({ t: 'bullets', items: r.toVerify, size: SIZE.small });
  }
  para(G.notVerified, { size: SIZE.small, color: GREY });

  const laid = paginate(blocks, (v, d) => N(v, d));
  const toc = tocEntries(laid);
  const template = {
    header: [
      [G.header_number, inp.project.number || '—'],
      [G.header_client, inp.project.client || '—'],
      [G.header_project, inp.project.name || '—'],
    ] as Array<[string, string]>,
    footer: G.footer,
    watermark: L.watermark,
  };
  const pages = [{ svg: cover(inp, G, verdict, reasons, toc, N), size: A4 }];
  const push = (p: LaidPage) => pages.push({ svg: renderPage(p, template), size: A4 });
  laid.forEach(push);
  return { pages, verdict };
}

function cover(inp: GenericReportInput, G: Record<string, string>, verdict: Verdict, reasons: string[], toc: ReturnType<typeof tocEntries>, N: (v: number | undefined, d?: number) => string): string {
  const W = A4.w;
  const x = PAGE.left;
  const right = W - PAGE.right;
  const p: string[] = [];
  const s = inp.settings;
  p.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${A4.h}mm" viewBox="0 0 ${W} ${A4.h}">`);
  p.push(svgRect(0, 0, W, A4.h, '#ffffff'));
  p.push(watermarkSvg(THERMAL_LABELS[inp.lang].watermark));
  p.push(wordmark(x - 1, 12, 62));
  p.push(svgLine(x, 38, right, 38, BRAND, 0.4));
  p.push(svgText(x, 54, G.title, { size: 9, bold: true, color: BRAND }));
  const sub = wrapText(G.subtitle, right - x, 4);
  sub.forEach((l, k) => p.push(svgText(x, 62 + k * 5, l, { size: 4, color: INK })));
  const wy = 62 + sub.length * 5;
  p.push(svgRect(x, wy, right - x, 8, '#ffffff', VERDICT_COLORS.fail, 0.4, 1));
  p.push(svgText((x + right) / 2, wy + 5.4, G.warning, { size: 3.4, bold: true, color: VERDICT_COLORS.fail, anchor: 'middle' }));
  const rows: Array<[string, string]> = [
    [G.header_client, inp.project.client || '—'],
    [G.header_project, inp.project.name || '—'],
    [G.header_number, inp.project.number || '—'],
    [G.place, `${defaultTextIn(inp.lang, s.climate.place)} · θe ${N(s.climate.thetaE, 0)} °C`],
    ['', inp.studyName],
    ['', `${inp.author} · ${inp.date.toLocaleDateString(inp.lang === 'en' ? 'en-GB' : inp.lang === 'de' ? 'de-DE' : 'fr-FR')}`],
  ];
  let y = wy + 17;
  for (const [k, v] of rows) {
    if (k) p.push(svgText(x, y, k, { size: 3, color: GREY }));
    p.push(svgText(x + 42, y, wrapText(v, right - x - 42, 3)[0] ?? '', { size: 3, color: INK }));
    y += 4.6;
  }
  y += 2;
  const c = VERDICT_COLORS[verdict];
  const head = `${G[`verdict_${verdict}`]} — U ${N(inp.result.Umean, 3)} / ${N(s.target.value, 2)} W/m²K`;
  const lines = reasons.flatMap((r) => wrapText(r, right - x - 20, 2.6)).slice(0, 6);
  const boxH = 13 + lines.length * 3.5;
  p.push(svgRect(x, y, right - x, boxH, '#ffffff', c, 0.5, 1.5));
  p.push(verdictIcon(verdict, x + 8, y + 7, 8));
  p.push(svgText(x + 15, y + 8.6, head, { size: textWidth(head, 5, true) > right - x - 20 ? 4 : 5, bold: true, color: c }));
  lines.forEach((l, k) => p.push(svgText(x + 15, y + 13.5 + k * 3.5, l, { size: 2.6, color: INK })));
  y += boxH + 10;
  for (const e of toc.filter((t) => t.level === 1)) {
    y += 4.2;
    if (y > 284) break;
    const label = `${e.num}   ${e.text}`;
    p.push(svgText(x, y, label, { size: 2.8, bold: true, color: INK }));
    p.push(svgText(right, y, e.page, { size: 2.8, color: INK, anchor: 'end' }));
  }
  p.push(svgLine(x, 286, right, 286, RULE, 0.2));
  p.push(svgText(x, 290.5, G.footer, { size: SIZE.header, color: GREY }));
  p.push('</svg>');
  return p.join('');
}
