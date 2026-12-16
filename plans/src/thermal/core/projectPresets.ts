// Données d'un contrat connu appliquées à une étude (lot C, 16.12.2026) : au lieu de deviner les conditions du projet
// de Berne, on reprend celles du cahier des charges LV K02001 de l'AGG et du dossier du permis (Energienachweis
// G+P du 24.08.2024), chacune avec sa source. L'écran garde les réglages d'avant pour « Annuler ». Pur.
import type { ThermalStudySettings } from './study';
import { BERNE_LV_REQUIREMENT } from './requirements';
import type { UseKey } from './zones';
import { useOf } from './zones';

export interface PresetChange {
  id: 'requirement' | 'rooms' | 'ventilation' | 'neighbour' | 'climate' | 'doors';
  label: string;
  /** ce qui était réglé, ce qui l'est maintenant (texte court) */
  before: string;
  after: string;
  source: string;
  /** rien changé (déjà réglé ainsi, ou rien à quoi l'appliquer) : la raison */
  skipped?: string;
}

/** Sources du contrat de Berne (documents lus le 16.12.2026, voir l'analyse du dossier G+P). */
export const BERNE_SOURCES = {
  lv: 'LV K02001 (cahier des charges de l’AGG, annexe du contrat)',
  permit: 'dossier du permis : Energienachweis G+P du 24.08.2024 (Lesosai, station SIA 2028 Berne-Liebefeld)',
};

/** Source du climat posée par le contrat de Berne (texte fixe : traduit dans les rapports). */
export const BERNE_CLIMATE_SOURCE = 'θe −7 °C : dossier du permis G+P du 24.08.2024 (Lesosai, station SIA 2028 Berne-Liebefeld) ; mois le plus froid : valeur précédente gardée';

/** Les valeurs du contrat (une seule place, reprise par les tests et l'écran). */
export const BERNE_CONTRACT = {
  /** vestiaires et douches : au moins 22 °C (LV) */
  roomTheta: 22,
  roomUses: ['vestiaire', 'douche'] as UseKey[],
  /** vestiaires et douches : 8 renouvellements d'air par heure (LV) */
  ach: 8,
  /** halles : au moins 16 °C (LV) — la « température légère » de la halle voisine */
  hallTheta: 16,
  /** température extérieure de dimensionnement du dossier du permis (Lesosai, Berne-Liebefeld) */
  thetaE: -7,
  /** portes : U 1,0 W/m²K dans le dossier du permis */
  doorU: 1.0,
};

const n = (v: number) => String(v).replace('.', ',').replace('-', '−');

/**
 * Applique les données du contrat de Berne à une étude. `moduleIds` = les box de l'étude (usage lu dans les réglages).
 * Ne touche ni l'usage des box (on ne sait pas lesquelles sont des vestiaires), ni l'humidité d'un local sans
 * production d'eau saisie (8 volumes/h sans production donneraient l'humidité de l'air extérieur : trop optimiste).
 */
export function applyBernContract(s: ThermalStudySettings, moduleIds: string[]): { settings: ThermalStudySettings; changes: PresetChange[] } {
  const next: ThermalStudySettings = JSON.parse(JSON.stringify(s)) as ThermalStudySettings;
  const changes: PresetChange[] = [];
  const C = BERNE_CONTRACT;

  // 1. exigence du contrat : U ≤ 0,20 par paroi opaque
  const reqSame = s.requirement?.id === BERNE_LV_REQUIREMENT.id;
  if (!reqSame) next.requirement = JSON.parse(JSON.stringify(BERNE_LV_REQUIREMENT));
  changes.push({
    id: 'requirement',
    label: 'Exigence : U ≤ 0,20 W/m²K pour les murs, la toiture et le plancher (lecture à confirmer, Q1)',
    before: s.requirement ? s.requirement.name : 'aucune (objectif interne sur le U moyen)',
    after: BERNE_LV_REQUIREMENT.name,
    source: `${BERNE_SOURCES.lv}, p. 5`,
    ...(reqSame ? { skipped: 'déjà réglée' } : {}),
  });

  // 2. vestiaires et douches à 22 °C
  const rooms = moduleIds.filter((id) => C.roomUses.includes(useOf(s.zones[id]?.use).key) && s.zones[id]?.heated !== false);
  const roomsChanged = rooms.filter((id) => (s.zones[id]?.theta ?? useOf(s.zones[id]?.use).theta) !== C.roomTheta);
  for (const id of rooms) next.zones[id] = { ...next.zones[id], use: useOf(s.zones[id]?.use).key, heated: true, theta: C.roomTheta };
  changes.push({
    id: 'rooms',
    label: `Vestiaires et douches : ${n(C.roomTheta)} °C`,
    before: roomsChanged.length ? `${roomsChanged.length} box à une autre température` : `${rooms.length} box déjà à ${n(C.roomTheta)} °C`,
    after: `${rooms.length} box à ${n(C.roomTheta)} °C`,
    source: `${BERNE_SOURCES.lv} (température minimale des vestiaires et douches)`,
    ...(!rooms.length ? { skipped: 'aucune box en « Vestiaire » ou « Douches » : régler l’usage des box à l’étape 1, puis réappliquer' } : !roomsChanged.length ? { skipped: 'déjà à cette température' } : {}),
  });

  // 3. 8 volumes / heure dans le calcul d'humidité des vestiaires et douches qui ont une production d'eau saisie
  const wet = rooms.filter((id) => {
    const m = s.zones[id]?.moisture;
    return !!m && ((m.persons ?? 0) > 0 || (m.otherGh ?? 0) > 0 || (m.gasKW ?? 0) > 0);
  });
  for (const id of wet) {
    const m = { ...(next.zones[id].moisture ?? {}) };
    delete m.perPerson;
    delete m.airflow;
    m.ach = C.ach;
    next.zones[id] = { ...next.zones[id], moisture: m };
    delete next.zones[id].rh;
  }
  changes.push({
    id: 'ventilation',
    label: `Vestiaires et douches : ${n(C.ach)} renouvellements d’air par heure`,
    before: wet.length ? `${wet.length} box avec un autre débit d’air` : '—',
    after: wet.length ? `${wet.length} box à ${n(C.ach)} vol/h dans le calcul d’humidité` : 'humidité de l’usage gardée',
    source: `${BERNE_SOURCES.lv} (renouvellement d’air des vestiaires et douches)`,
    ...(!wet.length
      ? { skipped: rooms.length ? 'aucune production d’eau saisie (personnes, douches) dans ces box : l’humidité de l’usage (55–60 %) est gardée, plus prudente que 8 vol/h sans production' : 'aucune box en « Vestiaire » ou « Douches »' }
      : {}),
  });

  // 4. halle voisine à 16 °C (la « température légère » du hall de sport)
  const nb = s.heatedNeighbour;
  const nbSame = nb?.theta === C.hallTheta;
  next.heatedNeighbour = { label: nb?.label?.trim() || 'Halle de sport', gap: nb?.gap ?? 'closed', ...(nb?.gapMm ? { gapMm: nb.gapMm } : {}), theta: C.hallTheta };
  const hasHeatedSide = Object.values(s.sides ?? {}).some((x) => x.exposure === 'heated');
  changes.push({
    id: 'neighbour',
    label: `Bâtiment voisin (halle) : ${n(C.hallTheta)} °C au plus bas`,
    before: nb ? `${nb.label || 'voisin'} : ${nb.theta !== undefined ? `${n(nb.theta)} °C` : 'comme la box'}, lame d’air ${nb.gap}` : 'non décrit',
    after: `${next.heatedNeighbour.label} : ${n(C.hallTheta)} °C, lame d’air ${next.heatedNeighbour.gap}${nb ? '' : ' (fermée : à confirmer)'}`,
    source: `${BERNE_SOURCES.lv} (température minimale des halles)`,
    ...(nbSame ? { skipped: 'déjà réglé' } : !hasHeatedSide ? { skipped: 'réglé, mais aucune façade n’est encore « contre un bâtiment chauffé » (étape 1 › Murs façade par façade)' } : {}),
  });

  // 5. température extérieure de dimensionnement du dossier du permis
  const clSame = s.climate.thetaE === C.thetaE;
  if (!clSame) next.climate = { ...next.climate, thetaE: C.thetaE, source: BERNE_CLIMATE_SOURCE };
  changes.push({
    id: 'climate',
    label: `Température extérieure de calcul : ${n(C.thetaE)} °C`,
    before: `${n(s.climate.thetaE)} °C`,
    after: `${n(C.thetaE)} °C (mois le plus froid inchangé : ${n(s.climate.thetaEMould ?? s.climate.thetaE)} °C)`,
    source: BERNE_SOURCES.permit,
    ...(clSame ? { skipped: 'déjà réglée' } : {}),
  });

  // 6. portes : U 1,0 comme le dossier du permis — classe demandée au fournisseur (question « à confirmer » gardée)
  const doorSame = s.door.mode === 'class' && s.door.U === C.doorU;
  if (!doorSame) next.door = { ...next.door, mode: 'class', U: C.doorU };
  changes.push({
    id: 'doors',
    label: `Portes : U ≤ ${n(C.doorU)} W/m²K (hypothèse du permis, à demander au fournisseur)`,
    before: s.door.mode === 'recommended' ? 'classe conseillée par l’étude' : `U ${n(s.door.U ?? 0)} (${s.door.mode === 'class' ? 'classe' : 'porte réelle'})`,
    after: `classe U ≤ ${n(C.doorU)}`,
    source: `${BERNE_SOURCES.permit} — liste des parois : portes U 1,0`,
    ...(doorSame ? { skipped: 'déjà réglé' } : {}),
  });

  next.projectPreset = { id: 'berne-lv-k02001', at: new Date().toISOString() };
  return { settings: next, changes };
}
