// Contrôle d'un justificatif tiers (lot 8) : un classeur .xlsx ou un PDF (texte lu page par page) d'un autre logiciel
// ou d'un bureau d'études. Rien n'est repris dans le calcul : on lit des valeurs repérées par leur intitulé, chacune
// gardée avec son fichier, sa feuille / page et sa cellule, et on signale ce qui ne va pas :
// - formules en erreur (#REF!, #DIV/0!, #VALUE!, #NAME?, #N/A, #NUM!, #NULL!…) ;
// - canton contradictoire (deux cantons dans le dossier, ou un autre canton que celui de l'étude) ;
// - surfaces de référence incompatibles (deux valeurs différentes dans le dossier, ou écart avec la surface de même
//   définition de l'étude au-delà d'une tolérance de l'OUTIL — pas une tolérance normative) ;
// - différences de versions (plusieurs éditions d'un référentiel, ou une autre que celle retenue pour l'étude) ;
// - justificatif d'une autre affaire (valeurs gardées pour mémoire, jamais reprises).
// Pur : la lecture du fichier (xlsx, pdf.js) est faite par l'appelant, qui passe des lignes de cellules.
import type { ProjectRef } from './audit';
import { projectText, sameProject } from './audit';
import { cantonCode, parseLooseNumber } from './jurisdiction';
import type { ExternalDossierRecord, Jurisdiction } from './jurisdiction';

/** Une feuille (xlsx) ou une page (pdf) : lignes de cellules ; `error` = cellule d'erreur de formule (xlsx t="e"). */
export interface DossierSheet {
  name: string;
  rows: Array<Array<{ v: string | number | boolean | null; error?: boolean } | undefined>>;
  /** 'sheet' (classeur) ou 'page' (pdf) : change seulement l'écriture de l'emplacement */
  kind: 'sheet' | 'page';
}

export type DossierKey = 'canton' | 'commune' | 'project' | 'AE' | 'Ath' | 'Qh' | 'Qhli' | 'edition';

export interface DossierValue {
  key: DossierKey;
  label: string;
  value: string | number;
  unit?: string;
  where: string;
}

export interface DossierFinding {
  kind: 'formula-error' | 'canton-conflict' | 'area-incompatible' | 'version-diff' | 'other-project' | 'no-project' | 'no-data' | 'file';
  severity: 'error' | 'warning';
  text: string;
  where?: string;
}

export interface DossierCheck {
  file: string;
  project?: ProjectRef;
  values: DossierValue[];
  findings: DossierFinding[];
}

/** Tolérance de l'outil pour comparer deux surfaces de même définition (choix de VEM, pas une valeur normative). */
export const AREA_TOLERANCE = 0.1;
/** Taille maximale d'un justificatif lu dans le navigateur. */
export const DOSSIER_MAX_BYTES = 25 * 1024 * 1024;

const ERROR_RE = /^#(REF!|DIV\/0!|VALUE!|NAME\?|N\/A|NUM!|NULL!|SPILL!|CALC!|GETTING_DATA|FIELD!|BLOCKED!|CONNECT!|BUSY!|UNKNOWN!)$/i;

const LABELS: Array<{ key: DossierKey; re: RegExp; unit?: string }> = [
  { key: 'Qhli', re: /(grenzwert|valeur limite|limit value|\bQ\s*h\s*,?\s*li\b)/i, unit: 'kWh/m²a' },
  { key: 'Qh', re: /(heizw(ä|ae|a)rmebedarf|besoin de chaleur pour le chauffage|besoin de chauffage|heating demand|^\s*Q\s*h\s*$)/i, unit: 'kWh/m²a' },
  { key: 'AE', re: /(energiebezugsfl(ä|ae|a)che|surface de r(é|e)f(é|e)rence (é|e)nerg(é|e)tique|energy reference area|^\s*A\s*E\s*$)/i, unit: 'm²' },
  { key: 'Ath', re: /(thermische geb(ä|ae|a)udeh(ü|ue|u)llfl(ä|ae|a)che|geb(ä|ae|a)udeh(ü|ue|u)llfl(ä|ae|a)che|surface de l['’]enveloppe thermique|thermal envelope area|^\s*A\s*th\s*$)/i, unit: 'm²' },
  { key: 'canton', re: /^\s*(kanton|canton|cantone)\b\s*:?\s*$/i },
  { key: 'commune', re: /^\s*(gemeinde|commune|comune|municipality)\b\s*:?\s*$/i },
  { key: 'project', re: /^\s*(projekt[-\s]?(nr|nummer)?\.?|n[°o] d['’]affaire|affaire|project( no\.?| number)?)\s*:?\s*$/i },
];

/** Intitulé et valeur dans la même cellule (« Kanton: Bern », « Projekt-Nr. 6083RBERNSGE ») */
const INLINE: Array<{ key: DossierKey; re: RegExp }> = [
  { key: 'canton', re: /^\s*(kanton|canton|cantone)\s*[:=]?\s+(\S.*)$/i },
  { key: 'commune', re: /^\s*(gemeinde|commune|comune)\s*[:=]\s*(\S.*)$/i },
  { key: 'project', re: /^\s*(projekt[-\s]?(?:nr|nummer)\.?|n[°o] d['’]affaire|project (?:no\.?|number))(?:\s*[:=]\s*|\s+)([A-Z0-9][\w./-]*)\s*$/i },
];

const EDITION_RE = /SIA\s*380\/1\s*[:/\-–]?\s*((?:19|20)\d{2})/gi;

function where(sh: DossierSheet, r: number, c: number): string {
  const col = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : col(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));
  return sh.kind === 'page' ? `${sh.name}, ligne ${r + 1}` : `${sh.name}!${col(c)}${r + 1}`;
}

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());

/** Première valeur non vide à droite d'un intitulé, sur la même ligne (avec son unité si la cellule suivante en est une). */
function rightOf(row: DossierSheet['rows'][number], c: number): { v: string | number; c: number; unit?: string } | undefined {
  for (let k = c + 1; k < row.length && k <= c + 6; k++) {
    const cell = row[k];
    const t = text(cell?.v);
    if (!t) continue;
    if (/^[:=]$/.test(t)) continue;
    const next = text(row[k + 1]?.v);
    const unit = /^(m²|m2|kWh\/m²a|kWh\/\(m²a\)|kWh\/m2a|MJ\/m²a|MJ\/m2a|W\/K|W\/m²K)$/i.test(next) ? next : undefined;
    return { v: typeof cell?.v === 'number' ? cell.v : t, c: k, ...(unit ? { unit } : {}) };
  }
  return undefined;
}

/** Lit les valeurs repérées et signale les incohérences (voir l'en-tête). */
export function checkExternalDossier(
  input: { file: string; size?: number; sheets: DossierSheet[] },
  ctx: { project?: ProjectRef; jurisdiction?: Jurisdiction; AE?: number; Ath?: number } = {},
): DossierCheck {
  const findings: DossierFinding[] = [];
  const values: DossierValue[] = [];
  const editions = new Map<string, string>();
  if (input.size !== undefined && input.size > DOSSIER_MAX_BYTES) findings.push({ kind: 'file', severity: 'error', text: `fichier de ${(input.size / 1048576).toFixed(1)} Mo : au-delà de ${DOSSIER_MAX_BYTES / 1048576} Mo, non lu` });
  for (const sh of input.sheets) {
    sh.rows.forEach((row, r) => {
      row?.forEach((cell, c) => {
        const t = text(cell?.v);
        if (!t) return;
        if (cell?.error || ERROR_RE.test(t)) findings.push({ kind: 'formula-error', severity: 'error', text: t, where: where(sh, r, c) });
        for (const m of t.matchAll(EDITION_RE)) if (!editions.has(m[1])) editions.set(m[1], where(sh, r, c));
        if (typeof cell?.v !== 'string') return;
        const inline = INLINE.find((l) => l.re.test(t) && (l.key !== 'canton' || !!cantonCode(l.re.exec(t)![2])));
        if (inline) {
          const m = inline.re.exec(t)!;
          values.push({ key: inline.key, label: m[1], value: m[2].trim(), where: where(sh, r, c) });
          return;
        }
        const lab = LABELS.find((l) => l.re.test(t));
        if (!lab) return;
        const right = rightOf(row, c);
        if (!right) return;
        if (ERROR_RE.test(text(right.v))) return; // déjà signalée comme erreur
        if (lab.key === 'AE' || lab.key === 'Ath' || lab.key === 'Qh' || lab.key === 'Qhli') {
          const v = parseLooseNumber(right.v);
          if (v === undefined) return;
          values.push({ key: lab.key, label: t, value: v, ...(right.unit || lab.unit ? { unit: right.unit ?? lab.unit } : {}), where: where(sh, r, right.c) });
        } else values.push({ key: lab.key, label: t, value: text(right.v), where: where(sh, r, right.c) });
      });
    });
  }
  for (const [ed, at] of editions) values.push({ key: 'edition', label: 'SIA 380/1', value: ed, where: at });
  if (!values.length) findings.push({ kind: 'no-data', severity: 'warning', text: 'aucune valeur repérée (canton, surfaces, besoin de chauffage, édition) : intitulés non reconnus' });

  // affaire du dossier
  const projVal = values.find((v) => v.key === 'project');
  const project: ProjectRef | undefined = projVal ? { number: String(projVal.value) } : undefined;
  if (!project) findings.push({ kind: 'no-project', severity: 'warning', text: 'affaire non identifiée dans le justificatif : aucune de ses valeurs ne peut être reprise pour cette étude' });
  else if (ctx.project && !sameProject(project, ctx.project))
    findings.push({ kind: 'other-project', severity: 'warning', text: `justificatif de l’affaire ${projectText(project)}, pas de ${projectText(ctx.project)} : valeurs gardées pour mémoire avec leur affaire, jamais reprises`, where: projVal!.where });

  // canton
  const cantons = values.filter((v) => v.key === 'canton').map((v) => ({ v, code: cantonCode(String(v.value)) }));
  const codes = [...new Set(cantons.map((x) => x.code ?? `?${x.v.value}`))];
  if (codes.length > 1) findings.push({ kind: 'canton-conflict', severity: 'error', text: `cantons contradictoires dans le justificatif : ${cantons.map((x) => `${x.v.value} (${x.v.where})`).join(', ')}` });
  const studyCanton = ctx.jurisdiction?.country === 'CH' ? cantonCode(ctx.jurisdiction.region) : undefined;
  if (studyCanton && codes.length === 1 && cantons[0].code && cantons[0].code !== studyCanton)
    findings.push({ kind: 'canton-conflict', severity: 'error', text: `canton du justificatif ${cantons[0].v.value} (${cantons[0].code}) ≠ canton de l’étude ${studyCanton}`, where: cantons[0].v.where });
  if (ctx.jurisdiction?.country && ctx.jurisdiction.country !== 'CH' && cantons.length)
    findings.push({ kind: 'canton-conflict', severity: 'warning', text: `le justificatif donne un canton (${cantons[0].v.value}) alors que l’étude n’est pas en Suisse`, where: cantons[0].v.where });

  // surfaces de référence
  for (const key of ['AE', 'Ath'] as const) {
    const list = values.filter((v) => v.key === key);
    const nums = list.map((v) => v.value as number);
    if (nums.length > 1) {
      const lo = Math.min(...nums);
      const hi = Math.max(...nums);
      if (hi - lo > 0.01 * Math.max(Math.abs(hi), 1e-9)) findings.push({ kind: 'area-incompatible', severity: 'error', text: `${key} : valeurs différentes dans le justificatif — ${list.map((v) => `${v.value} (${v.where})`).join(', ')}` });
    }
    const mine = ctx[key];
    if (mine !== undefined && Number.isFinite(mine) && mine > 0 && list.length) {
      const v = list[0].value as number;
      const gap = Math.abs(v - mine) / mine;
      if (gap > AREA_TOLERANCE)
        findings.push({ kind: 'area-incompatible', severity: 'warning', text: `${key} du justificatif ${v} m² vs ${mine.toFixed(1)} m² dans l’étude (écart ${(gap * 100).toFixed(0)} % > tolérance de l’outil ${AREA_TOLERANCE * 100} %, pas une valeur normative) : vérifier la définition et le périmètre`, where: list[0].where });
    }
  }
  if (values.some((v) => v.key === 'AE') && !values.some((v) => v.key === 'Ath') && ctx.Ath !== undefined && ctx.AE === undefined)
    findings.push({ kind: 'area-incompatible', severity: 'warning', text: 'le justificatif donne AE, l’étude ne connaît que Ath : surfaces de définitions différentes, non comparées' });

  // versions
  if (editions.size > 1) findings.push({ kind: 'version-diff', severity: 'warning', text: `plusieurs éditions de SIA 380/1 dans le justificatif : ${[...editions].map(([e, w]) => `${e} (${w})`).join(', ')}` });
  const myEd = /((?:19|20)\d{2})/.exec(ctx.jurisdiction?.edition ?? '')?.[1];
  if (myEd && editions.size && !editions.has(myEd)) findings.push({ kind: 'version-diff', severity: 'warning', text: `édition du justificatif ${[...editions.keys()].join(', ')} ≠ édition retenue pour l’étude (${ctx.jurisdiction!.edition})` });

  return { file: input.file, ...(project ? { project } : {}), values, findings };
}

/** Résumé gardé avec l'étude (fichier, affaire, valeurs avec emplacement, constats). */
export function dossierRecord(chk: DossierCheck, at: string, by?: string): ExternalDossierRecord {
  return {
    file: chk.file,
    at,
    ...(by ? { by } : {}),
    ...(chk.project ? { project: chk.project } : {}),
    values: chk.values.map((v) => ({ key: v.key, label: v.label, value: v.value, ...(v.unit ? { unit: v.unit } : {}), where: v.where })),
    findings: chk.findings.map((f) => ({ kind: f.kind, severity: f.severity, text: f.text, ...(f.where ? { where: f.where } : {}) })),
  };
}

/**
 * Lignes d'une page PDF à partir des morceaux de texte de pdf.js (position x, y) : regroupés par ligne (y à 2 points
 * près), triés de gauche à droite ; un grand blanc entre deux morceaux = une nouvelle cellule.
 */
export function pageRows(items: Array<{ str: string; x: number; y: number; w: number }>): DossierSheet['rows'] {
  const lines: Array<{ y: number; items: typeof items }> = [];
  for (const it of items) {
    if (!it.str.trim()) continue;
    const l = lines.find((x) => Math.abs(x.y - it.y) <= 2);
    if (l) l.items.push(it);
    else lines.push({ y: it.y, items: [it] });
  }
  lines.sort((a, b) => b.y - a.y);
  return lines.map((l) => {
    const sorted = l.items.sort((a, b) => a.x - b.x);
    const cells: string[] = [];
    let end = -Infinity;
    for (const it of sorted) {
      if (cells.length && it.x - end < 6) cells[cells.length - 1] += (it.x - end > 1 ? ' ' : '') + it.str;
      else cells.push(it.str);
      end = it.x + it.w;
    }
    return cells.map((v) => ({ v: v.trim() }));
  });
}
