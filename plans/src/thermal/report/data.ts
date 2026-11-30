// Données du rapport thermique calculées dans le Worker de l'étude : la coupe 2D de chaque type de jonction et de
// chaque capot utilisé (avec son champ de températures et son facteur de température), et les périodes de la toiture
// et du plancher. Pur (pas de React : importé par le Worker).
import type { Envelope } from '../core/envelope';
import type { DetailCache, StudyResult, ThermalStudySettings } from '../core/study';
import { bridgeDetail, periodDetails, runThermalStudy } from '../core/study';
import type { ThermalLibrary } from '../library/merge';
import type { ThermalReportDetail, ThermalReportInput } from './build';

export interface ThermalReportData {
  result: StudyResult;
  details: ThermalReportDetail[];
  periods: ThermalReportInput['periods'];
}

export function thermalReportData(env: Envelope, s: ThermalStudySettings, lib: ThermalLibrary, cache?: DetailCache): ThermalReportData {
  const result = runThermalStudy(env, s, lib, { cache });
  const details: ThermalReportDetail[] = [];
  for (const b of result.bridges)
    for (const v of b.variants) {
      const { spec, d } = bridgeDetail(s, lib, b.cls, v.cap, cache);
      details.push({ cls: b.cls, cap: v.cap, spec, res: d });
    }
  const p = periodDetails(s, lib, cache);
  return { result, details, periods: { roof: { spec: p.roof.spec, res: p.roof.d }, floor: { spec: p.floor.spec, res: p.floor.d }, wall: { spec: p.wall.spec, res: p.wall.d } } };
}
