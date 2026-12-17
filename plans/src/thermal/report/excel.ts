// « ⬇ Tableau Excel » de l'étude thermique (T8) : synthèse, parois, ponts thermiques par type, chaque endroit (capot,
// ψ, H, fRsi, risque), capots à fabriquer, locaux — dans la langue du rapport. Écrivain .xlsx de la loading liste. Pur.
import type { XCell, XSheet, XStyle } from '../../loading/xlsx/write';
import { writeXlsx } from '../../loading/xlsx/write';
import type { Envelope, EnvelopeElement } from '../core/envelope';
import type { StudyResult, ThermalStudySettings } from '../core/study';
import { capCodes } from '../core/caps';
import { fRsiMin, zoneConditions } from '../core/zones';
import { capTextIn, locationLabelIn } from './capPlan';
import type { Lang } from './i18n';
import { THERMAL_LABELS, nb } from './i18n';
import { KIND_NAMES, LAYERS_REPORT, MONTAGE_ROW_LABELS, sheetText } from './layersI18n';
import { bilanOf } from '../core/bilanParts';
import { STATUS_LABELS } from './statusI18n';
import { regulatoryTextIn } from './jurisdictionI18n';
import { studyStatuses } from '../core/statuses';
import { projectText } from '../core/audit';
import { BILAN_LABELS, requirementRowIn, requirementTextIn } from './bilanI18n';
import { balanceOf, contributionH, studyContributions } from '../core/contributions';
import { CONTRIB_LABELS, contribLabel, contribState } from './contribI18n';

const STYLES: Record<string, XStyle> = {
  title: { bold: true, size: 14 },
  head: { bold: true, fill: 'DDEBF7', border: true },
  cell: { border: true },
  num: { border: true, number: 'dec', align: 'right' },
  bold: { bold: true, border: true },
  total: { bold: true, border: true, number: 'dec', align: 'right' },
  risk: { border: true, color: 'B91C1C', bold: true },
  ok: { border: true, color: '15803D' },
};

const SHEETS: Record<Lang, { summary: string; parts: string; bridges: string; locations: string; caps: string; rooms: string; risk: string; ok: string; value: string; item: string }> = {
  fr: { summary: 'Synthèse', parts: 'Parois', bridges: 'Ponts thermiques', locations: 'Endroits', caps: 'Capots', rooms: 'Locaux', risk: 'risque', ok: 'ok', value: 'Valeur', item: 'Grandeur' },
  en: { summary: 'Summary', parts: 'Elements', bridges: 'Thermal bridges', locations: 'Locations', caps: 'Caps', rooms: 'Rooms', risk: 'risk', ok: 'ok', value: 'Value', item: 'Quantity' },
  de: { summary: 'Zusammenfassung', parts: 'Bauteile', bridges: 'Wärmebrücken', locations: 'Stellen', caps: 'Kappen', rooms: 'Räume', risk: 'Risiko', ok: 'ok', value: 'Wert', item: 'Größe' },
};

const CONV_HEAD: Record<Lang, string> = { fr: 'Convention', en: 'Convention', de: 'Maßbezug' };
const BJUST_HEAD: Record<Lang, string> = { fr: 'Justification de b', en: 'Reason for b', de: 'Begründung von b' };

const r = (v: number | undefined, d = 3) => (v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);

export function thermalXlsx(lang: Lang, title: string, env: Envelope, s: ThermalStudySettings, res: StudyResult): Uint8Array {
  const L = THERMAL_LABELS[lang];
  const S = SHEETS[lang];
  const h = (v: string): XCell => ({ v, s: 'head' });
  const c = (v: string | number | null): XCell => ({ v, s: typeof v === 'number' ? 'num' : 'cell' });
  const area = (e: EnvelopeElement) => s.overrides.areas?.[e] ?? env.totals[e];
  const BL = BILAN_LABELS[lang];
  const byReq = res.verdictBasis === 'requirement' && !!s.requirement;
  const bl = bilanOf(res, s.target.value);
  const SL = STATUS_LABELS[lang];
  const st = studyStatuses({ ...res, jurisdiction: s.jurisdiction, project: s.project });
  const summary: XSheet = {
    name: S.summary,
    columns: [60, 18, 12, 40, 16],
    rows: [
      [{ v: `${L.coverTitle} — ${title}`, s: 'title' }],
      [],
      // lot 1 : les quatre statuts et la conclusion globale (mêmes que l'écran et le PDF), puis l'identification
      [h(SL.title), h(S.value), h(''), h('')],
      [c(SL.head.global), c(SL.level[st.global.level]), c(''), c(SL.global(st.global))],
      [c(SL.head.target), c(SL.level[st.target.level]), c(''), c(SL.target(st.target, (v, d) => nb(lang, v, d ?? 2)))],
      [c(SL.head.inputs), c(SL.level[st.inputs.level]), c(''), c(SL.inputs(st.inputs))],
      [c(SL.head.moisture), c(SL.level[st.moisture.level]), c(''), c(SL.moisture(st.moisture))],
      [c(SL.head.regulatory), c(SL.level[st.regulatory.level]), c(''), c(regulatoryTextIn(lang, st.regulatory, s.jurisdiction, (v, d) => nb(lang, v, d ?? 2)))],
      [c(SL.identity.project), c(projectText(s.project))],
      [c(SL.identity.revision), c(s.revision ? `${s.revision.label ?? s.revision.id}` : '—')],
      [c(SL.identity.engine), c(res.engine ?? '—')],
      ...((s.foreign ?? []).map((f) => [c('⚠'), c(f.path), c(''), c(`${f.note} — ${projectText(f.project)}`)]) as XCell[][]),
      [],
      [h(S.item), h(S.value)],
      ...(byReq && s.requirement ? [[c(BL.kvRequirement), c(requirementTextIn(lang, s.requirement).name)]] : []),
      [c(byReq ? BL.verdictSentence[res.verdict] : L.verdictSentence[res.verdict]), c(byReq ? BL.verdict[res.verdict] : L.verdict[res.verdict])],
      [c(`${L.t.Umean} (W/m²K)`), c(r(res.Umean))],
      [c(`${byReq ? BL.kvTarget : L.t.target} (W/m²K)`), c(s.target.value)],
      [c(L.t.eta), c(r(res.eta, 2))],
      [c(`${L.t.HT}`), c(r(res.H, 1))],
      [c(`${L.t.area} (m²)`), c(r(res.area, 1))],
      [c(L.coverFields.place), c(s.climate.place)],
      [],
      [{ v: BL.title, s: 'bold' }],
      [h(BL.cols[0]), h(BL.cols[2]), h(BL.cols[3]), h(BL.cols[4]), h(BL.cols[5])],
      ...bl.parts.map((p) => [
        c(BL.parts[p.key]),
        c(r(p.H, 1)),
        c(p.share !== undefined ? r(p.share * 100, 0) : null),
        c(p.rows.map((x) => `${requirementRowIn(lang, x.key, nb(lang, x.limit, 2))} → ${nb(lang, x.value, 3)}`).join(lang === 'fr' ? ' ; ' : '; ') || BL.noReq[p.key]),
        c(p.verdict ? BL.verdict[p.verdict] : BL.info),
      ]),
      [c(BL.envelope), c(r(res.H, 1)), c(100), c(byReq ? BL.internal : BL.studyTarget), c(BL.verdict[res.targetVerdict])],
    ],
  };
  const parts: XSheet = {
    name: S.parts,
    columns: [30, 14, 14, 14],
    freezeRows: 1,
    rows: [
      [h(L.t.openingsCols[0]), h(L.t.openingsCols[1]), h(L.t.openingsCols[2]), h('H (W/K)')],
      ...(['wall', 'roof', 'floor', 'door', 'glazing'] as EnvelopeElement[])
        .filter((e) => area(e) > 0)
        .map((e) => {
          const p = res.postes.find((x) => x.key === e);
          return [c(L.elements[e]), c(r(area(e), 2)), c(r(p?.value)), c(r(p?.H, 2))];
        }),
    ],
  };
  const bridges: XSheet = {
    name: S.bridges,
    columns: [40, 12, 12, 12, 12, 12],
    freezeRows: 1,
    rows: [
      [h(L.t.bridgesCols[0]), h(L.t.bridgesCols[1]), h(L.t.bridgesCols[2]), h(L.t.bridgesCols[3]), h(L.t.bridgesCols[4]), h(L.t.bridgesCols[5])],
      ...res.bridges.map((b) => [c(L.classes[b.cls]), c(r(b.length, 2)), c(r(b.psi)), c(r(b.H, 2)), c(`${b.capped} / ${b.count}`), c(r(b.fRsi, 3))]),
    ],
  };
  const codes = capCodes(res.locations);
  const codeOf = new Map<string, string>();
  for (const k of codes) for (const id of k.ids) codeOf.set(id, k.code);
  const locations: XSheet = {
    name: S.locations,
    columns: [46, 10, 12, 40, 12, 12, 12, 12, 10],
    freezeRows: 1,
    rows: [
      [h(L.t.locationsCols[0]), h('Code'), h(L.t.locationsCols[1]), h(L.t.locationsCols[2]), h('ψ (W/mK)'), h('H (W/K)'), h('fRsi'), h('fRsi,min'), h(L.t.bridgesCols[6])],
      ...res.locations.map((l) => {
        const risk = l.mould && !l.mould.ok;
        return [
          c(locationLabelIn(lang, l)),
          c(codeOf.get(l.id) ?? ''),
          c(r(l.length, 2)),
          c(capTextIn(lang, l.cls, l.cap)),
          c(r(l.psi)),
          c(r(l.H, 2)),
          c(r(l.fRsi, 3)),
          c(l.mould ? r(Math.max(l.mould.fMin, l.mould.fDew), 3) : null),
          { v: l.mould ? (risk ? S.risk : S.ok) : '', s: risk ? 'risk' : 'ok' } as XCell,
        ];
      }),
    ],
  };
  const caps: XSheet = {
    name: S.caps,
    columns: [8, 70, 10, 14],
    freezeRows: 1,
    rows: [[h(L.t.capsCols[0]), h(L.t.capsCols[1]), h(L.t.capsCols[2]), h(L.t.capsCols[3])], ...codes.map((k) => [{ v: k.code, s: 'bold' } as XCell, c(`${L.classes[k.cls]} — ${capTextIn(lang, k.cls, k.cap)}`), c(k.count), c(r(k.length, 2))])],
  };
  const rooms: XSheet = {
    name: S.rooms,
    columns: [12, 28, 10, 10, 10, 12],
    freezeRows: 1,
    rows: [
      L.t.roomsCols.map(h),
      ...[...new Set(env.surfaces.map((x) => x.moduleId))].sort().map((id) => {
        const z = zoneConditions(s.zones[id], s.climate);
        const f = fRsiMin(z.theta, z.rh, s.climate.thetaE, s.climate.thetaEMould ?? s.climate.thetaE);
        return [c(id), c(L.uses[z.use]), c(s.zones[id]?.heated === false ? L.t.unheated : L.t.heated), c(z.theta), c(r(z.rh * 100, 0)), c(r(Math.max(f.fMould, f.fDew), 3))];
      }),
    ],
  };
  // couches à mettre en œuvre (T14) : couches, conseils, montage, joints à fermer
  const LR = LAYERS_REPORT[lang];
  const layerRows: XCell[][] = [[h(L.t.glaserElements.wall.replace(/./, (x) => x) && LR.cols[0]), h(LR.cols[1]), h(LR.cols[2]), h(LR.cols[3]), h('')]];
  for (const sh of res.sheets ?? []) {
    layerRows.push([{ v: L.t.glaserElements[sh.element], s: 'bold' }, c(''), c(''), c(''), c('')]);
    for (const l of sh.layers) layerRows.push([c(l.name), c(KIND_NAMES[lang][l.kind]), c(l.t >= 1 ? r(l.t, 0) : null), c(l.sd === undefined ? null : l.sd >= 1000 ? 1000 : r(l.sd, 2)), c([l.airtight ? LR.airtight : '', l.vapour ? LR.vapour : ''].filter(Boolean).join(', '))]);
    for (const it of [...sh.items, ...sh.montage]) layerRows.push([c(`${sheetText(it, lang)}${it.computed ? '' : ` ${LR.rule}`}`), c(''), c(''), c(''), c('')]);
  }
  if (res.montage?.length) {
    layerRows.push([{ v: LR.quantities, s: 'bold' }, c(''), c(''), c(''), c('')]);
    for (const row of res.montage) layerRows.push([c(MONTAGE_ROW_LABELS[lang][row.id]), c(row.product ?? ''), c(r(row.m, 1)), c(row.units ?? null), c(row.units !== undefined ? LR.units[row.unit ?? 'roll'] : '')]);
  }
  const layersSheet: XSheet = { name: LR.sheet, columns: [70, 22, 8, 10, 22], freezeRows: 1, rows: layerRows };
  // bilan détaillé terme par terme (lot 3) : même liste que le rapport et l'écran
  const CL = CONTRIB_LABELS[lang];
  const cs = studyContributions(res);
  const bal = balanceOf(cs);
  const unitQ = { surface: 'm²', linear: 'm', point: 'pt' } as const;
  const termRows: XCell[][] = [[...CL.cols.map(h), h(CONV_HEAD[lang]), h(BJUST_HEAD[lang]), h(CL.checksTitle)]];
  for (const f of ['surface', 'linear', 'point'] as const) {
    for (const t of cs.filter((x) => x.family === f)) {
      const H = contributionH(t);
      termRows.push([
        c(contribLabel(lang, t)),
        c(CL.family[f]),
        c(r(t.qty, f === 'point' ? 0 : 2)),
        c(r(t.coef)),
        c(t.multiplicity),
        c(r(t.b, 3)),
        c(CL.adjacent[t.adjacent]),
        c(t.methodKey ? CL.method[t.methodKey] : t.method),
        c(H === undefined ? null : r(H, 3)),
        c(`${contribState(lang, t)}${t.status && t.status !== 'ok' ? ` · ${CL.status[t.status]}` : ''} (${unitQ[f]})`),
        c(CL.convention[t.convention]),
        c(t.bSource ?? ''),
        c(t.flags.map((x) => CL.flags[x]).join(' ; ')),
      ]);
    }
    termRows.push([{ v: CL.subtotal(CL.family[f]), s: 'bold' } as XCell, c(''), c(''), c(''), c(''), c(''), c(''), c(''), { v: r(bal.families[f].H, 3), s: 'total' } as XCell, c(''), c(''), c(''), c('')]);
  }
  termRows.push([{ v: CL.total, s: 'bold' } as XCell, c(''), c(''), c(''), c(''), c(''), c(''), c(''), { v: r(bal.H, 3), s: 'total' } as XCell, c(''), c(''), c(''), c('')]);
  const fv = (v?: number) => (v === undefined ? '?' : nb(lang, v, 2));
  termRows.push([c(bal.formula)]);
  termRows.push([c(`H_T = ${fv(bal.families.surface.H)} (${CL.words[0]}) + ${fv(bal.families.linear.H)} (${CL.words[1]}) + ${fv(bal.families.point.H)} (${CL.words[2]}) = ${fv(bal.H)} W/K`)]);
  const termsSheet: XSheet = { name: CL.sheet, columns: [44, 12, 10, 10, 6, 8, 18, 28, 10, 22, 20, 40, 50], freezeRows: 1, rows: termRows };
  return writeXlsx(res.sheets?.length ? [summary, parts, termsSheet, bridges, locations, caps, rooms, layersSheet] : [summary, parts, termsSheet, bridges, locations, caps, rooms], STYLES);
}
