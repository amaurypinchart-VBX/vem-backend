// Blocs du rapport pour le bilan détaillé terme par terme et la qualification des moteurs (lot 3) — partagés par le
// rapport Viewbox (§ 8.3, § 10) et le rapport « bâtiment saisi ». Pur.
import type { Block, Cell } from '../../structure/report/doc';
import { GREY, SIZE, VERDICT_COLORS } from '../../structure/report/doc';
import type { Contribution } from '../core/contributions';
import type { FaceRow } from '../core/faceRegister';
import { registerTotals } from '../core/faceRegister';
import { balanceOf, contributionH } from '../core/contributions';
import { ENGINE_QUALIFICATION } from '../core/validation';
import type { Lang } from './i18n';
import { nb } from './i18n';
import { CONTRIB_LABELS, contribState } from './contribI18n';

const UNIT: Record<Contribution['family'], string> = { surface: 'm²', linear: 'm', point: 'pt' };

export function contributionBlocks(lang: Lang, cs: Contribution[], labelOf: (c: Contribution) => string): Block[] {
  const CL = CONTRIB_LABELS[lang];
  const N = (v: number | undefined, d = 2) => nb(lang, v, d);
  const bal = balanceOf(cs);
  const out: Block[] = [];
  out.push({ t: 'para', text: CL.intro });
  out.push({ t: 'para', text: CL.conventionLine(CL.convention.exterieure), size: SIZE.small, color: GREY });
  const rowOf = (c: Contribution): Cell[] => {
    const h = contributionH(c);
    const grey = c.state === 'not-applicable';
    const cell = (t: string): Cell => (grey ? { text: t, color: GREY } : t);
    return [
      cell(labelOf(c)),
      cell(CL.family[c.family]),
      cell(c.qty !== undefined ? `${N(c.qty, c.family === 'point' ? 0 : c.family === 'surface' ? 2 : 1)} ${UNIT[c.family]}` : '—'),
      c.coef !== undefined ? (c.coef < 0 ? { text: N(c.coef, 3), color: VERDICT_COLORS.limit } : cell(N(c.coef, 3))) : { text: '—', color: VERDICT_COLORS.incomplete },
      cell(String(c.multiplicity)),
      cell(N(c.b, 2)),
      cell(CL.adjacent[c.adjacent]),
      cell(c.methodKey ? CL.method[c.methodKey] : c.method),
      h === undefined ? { text: '?', color: VERDICT_COLORS.incomplete } : cell(N(h, 2)),
      c.state === 'not-entered' || h === undefined
        ? { text: contribState(lang, c), color: VERDICT_COLORS.incomplete }
        : cell(`${contribState(lang, c)}${c.status && c.status !== 'ok' ? ` · ${CL.status[c.status]}` : ''}`),
    ];
  };
  const rows: Cell[][] = [];
  const fv = (v?: number) => (v === undefined ? '?' : N(v, 2));
  for (const f of ['surface', 'linear', 'point'] as const) {
    for (const c of cs.filter((x) => x.family === f)) rows.push(rowOf(c));
    rows.push([{ text: CL.subtotal(CL.family[f]), bold: true }, '', '', '', '', '', '', '', { text: fv(bal.families[f].H), bold: true }, '']);
  }
  rows.push([{ text: CL.total, bold: true }, '', '', '', '', '', '', '', { text: fv(bal.H), bold: true }, '']);
  out.push({
    t: 'table',
    cols: CL.cols.map((t, k) => ({ title: t, w: [2.6, 0.9, 1, 0.8, 0.35, 0.45, 1.1, 1.5, 0.8, 1.1][k], align: (k >= 2 && k <= 5) || k === 8 ? ('end' as const) : undefined })),
    rows,
  });
  out.push({ t: 'para', text: bal.formula, size: SIZE.small, bold: true });
  out.push({ t: 'para', text: `H_T = ${fv(bal.families.surface.H)} (${CL.words[0]}) + ${fv(bal.families.linear.H)} (${CL.words[1]}) + ${fv(bal.families.point.H)} (${CL.words[2]}) = ${fv(bal.H)} W/K`, size: SIZE.small });
  const sep = lang === 'fr' ? ' : ' : ': ';
  const checks: string[] = [];
  if (bal.notEntered.length) checks.push(CL.notEnteredLine(bal.notEntered.length));
  for (const c of bal.notApplicable) checks.push(CL.notApplicableLine(labelOf(c), c.flags.includes('double-count') ? CL.flags['double-count'] : (c.reason ?? '')));
  for (const c of bal.flagged) for (const f of c.flags) if (f !== 'double-count') checks.push(`${labelOf(c)}${sep}${CL.flags[f]}`);
  out.push({ t: 'para', text: CL.checksTitle, bold: true });
  out.push({ t: 'bullets', items: checks.length ? checks : [CL.noFlag], size: SIZE.small });
  return out;
}

export function qualificationBlocks(lang: Lang): Block[] {
  const CL = CONTRIB_LABELS[lang];
  return [
    { t: 'para', text: CL.qualIntro, size: SIZE.small },
    {
      t: 'table',
      cols: CL.qualCols.map((t, k) => ({ title: t, w: [1.6, 1.1, 2.6, 2.2][k] })),
      rows: ENGINE_QUALIFICATION.map((q) => {
        const e = CL.engines[q.engine];
        return [e.name, { text: CL.qualStatus[q.status], color: q.status === 'validated-reference' ? VERDICT_COLORS.ok : VERDICT_COLORS.limit }, `${e.checks}. ${e.boundary}.`, q.status === 'validated-reference' ? '—' : e.missing];
      }),
    },
  ];
}

/** Registre des faces (lot 2) : un tableau + les totaux, dans la langue du rapport. */
export function faceRegisterBlocks(lang: Lang, faces: FaceRow[]): Block[] {
  const F = CONTRIB_LABELS[lang].register;
  const A = CONTRIB_LABELS[lang].adjacent;
  const N = (v: number | undefined, d = 2) => nb(lang, v, d);
  const t = registerTotals(faces);
  const COLOR: Record<FaceRow['source'], string> = { reconnue: '#1d4ed8', saisie: '#15803d', 'supposee-fermee': '#b45309', 'a-qualifier': VERDICT_COLORS.incomplete };
  return [
    { t: 'para', text: F.intro, size: SIZE.small },
    {
      t: 'table',
      cols: F.cols.map((title, k) => ({ title, w: [1.6, 0.8, 0.8, 0.8, 0.8, 1.4, 0.5, 1.2, 1.2][k], align: k >= 2 && k <= 4 ? ('end' as const) : k === 6 ? ('end' as const) : undefined })),
      rows: faces.map((f) => [
        f.label,
        F.element[f.element],
        N(f.gross),
        f.openings ? N(f.openings) : '—',
        N(f.net),
        f.party ? `${A[f.adjacent]} (${F.party})` : A[f.adjacent],
        f.bMissing ? { text: F.bToEnter, color: VERDICT_COLORS.incomplete } : N(f.b, 2),
        { text: F.source[f.source], color: COLOR[f.source] },
        F.openings[f.openingsState],
      ]),
    },
    { t: 'para', text: F.totals(N(t.gross, 1), N(t.openings, 1), N(t.net, 1), N(t.reference, 1)), size: SIZE.small },
  ];
}
