// Plan des capots (A. Pinchart 30.11.2026 : « l'étude devrait aussi dessiner automatiquement les endroits où il faut
// capoter ») : le même dessin à l'écran (onglet Étude thermique, cliquable) et dans le PDF A3 pour l'atelier / le
// chantier — une vue par niveau d'ouvrage (façades : poteaux et angles ; toiture : rives hautes et jonctions de toit ;
// plancher : rives basses et jonctions de plancher), chaque endroit coloré (capot posé, risque de moisissure, rien) avec
// son code C1, C2… et le tableau des capots à fabriquer. FR / EN / DE. Pur (React sans état).
import type { ReactElement } from 'react';
import { FONT_SANS } from '../../sheets/template';
import type { Cap, JunctionClass } from '../core/presets';
import type { LocationResult } from '../core/study';
import type { CapCode } from '../core/caps';
import { UNRESOLVED_HINT, capCodes, capText, fabricatedCap, fmtCapLength } from '../core/caps';

type P2 = [number, number];
export type CapView = 'facade' | 'roof' | 'floor' | 'stack';
export type CapLang = 'fr' | 'en' | 'de';

export const CAP_VIEWS: Array<{ key: CapView; classes: JunctionClass[] }> = [
  { key: 'facade', classes: ['box-junction', 'corner-out', 'corner-in'] },
  { key: 'roof', classes: ['roof-edge', 'roof-junction'] },
  { key: 'floor', classes: ['floor-edge', 'floor-junction'] },
  { key: 'stack', classes: ['stack-edge'] },
];
export const viewOf = (cls: JunctionClass): CapView => CAP_VIEWS.find((v) => v.classes.includes(cls))?.key ?? 'facade';
const POINT_CLASSES = new Set<JunctionClass>(['box-junction', 'corner-out', 'corner-in']);

export const CAP_COLORS = { capped: '#16a34a', risk: '#dc2626', none: '#94a3b8', box: '#e2e8f0', boxStroke: '#475569' };

export const CAP_LABELS: Record<
  CapLang,
  {
    title: string;
    views: Record<CapView, string>;
    classes: Record<JunctionClass, string>;
    capped: string;
    risk: string;
    none: string;
    code: string;
    where: string;
    cap: string;
    count: string;
    length: string;
    total: string;
    list: string;
    more: (n: number) => string;
    nothing: string;
    notes: string[];
    riskNote: string;
    internal: string;
    page: (i: number, n: number) => string;
    level: (n: number) => string;
  }
> = {
  fr: {
    title: 'Plan des capots',
    views: { facade: 'Façades — poteaux et angles (vue de dessus)', roof: 'Toiture — rives hautes et jonctions de toit', floor: 'Plancher — rives basses et jonctions de plancher', stack: 'Entre niveaux — box posées sur une box' },
    classes: {
      'box-junction': 'Jonction de box en façade (poteaux)',
      'corner-out': 'Angle sortant',
      'corner-in': 'Angle rentrant',
      'roof-edge': 'Rive haute',
      'floor-edge': 'Rive basse',
      'roof-junction': 'Jonction de toiture',
      'floor-junction': 'Jonction de plancher',
      'stack-edge': 'Jonction entre niveaux',
    },
    capped: 'Capot à poser (code)',
    risk: 'Risque de moisissure / condensation',
    none: 'Sans capot (pas de risque)',
    code: 'Code',
    where: 'Où',
    cap: 'Capot',
    count: 'Nb',
    length: 'Long. (m)',
    total: 'Total',
    list: 'Endroits',
    more: (n) => `… et ${n} autres`,
    nothing: 'Aucun capot sur cette vue.',
    notes: [
      'Capots en PIR (λ 0,022 W/mK), débord de 50 mm sur les panneaux voisins, collés ou vissés, joints à la mousse.',
      'Canal rempli = le canal de la rive en U rempli de PIR découpé, sans vide.',
      'Longueurs en dimensions extérieures ; vérifier sur place avant découpe.',
    ],
    riskNote: 'En rouge : risque restant même avec le plus fort capot — ',
    internal: 'Étude thermique VEM — pré-étude interne, non vérifiée par un ingénieur',
    page: (i, n) => `Page ${i} / ${n}`,
    level: (n) => (n === 0 ? 'rez-de-chaussée' : `niveau ${n}`),
  },
  en: {
    title: 'Insulation cap plan',
    views: { facade: 'Façades — posts and corners (top view)', roof: 'Roof — top edges and roof junctions', floor: 'Floor — bottom edges and floor junctions', stack: 'Between levels — boxes standing on a box' },
    classes: {
      'box-junction': 'Box junction in the façade (posts)',
      'corner-out': 'Outer corner',
      'corner-in': 'Inner corner',
      'roof-edge': 'Top edge',
      'floor-edge': 'Bottom edge',
      'roof-junction': 'Roof junction',
      'floor-junction': 'Floor junction',
      'stack-edge': 'Junction between levels',
    },
    capped: 'Cap to fit (code)',
    risk: 'Mould / condensation risk',
    none: 'No cap (no risk)',
    code: 'Code',
    where: 'Where',
    cap: 'Cap',
    count: 'Qty',
    length: 'Length (m)',
    total: 'Total',
    list: 'Locations',
    more: (n) => `… and ${n} more`,
    nothing: 'No cap on this view.',
    notes: [
      'PIR caps (λ 0.022 W/mK), overlapping the neighbouring panels by 50 mm, glued or screwed, joints foamed.',
      'Filled channel = the channel of the U rim filled with cut PIR, no gap.',
      'Lengths are external dimensions; check on site before cutting.',
    ],
    riskNote: 'In red: risk left even with the strongest cap — ',
    internal: 'VEM thermal study — internal pre-study, not checked by an engineer',
    page: (i, n) => `Page ${i} / ${n}`,
    level: (n) => (n === 0 ? 'ground floor' : `level ${n}`),
  },
  de: {
    title: 'Plan der Dämmkappen',
    views: { facade: 'Fassaden — Stützen und Ecken (Draufsicht)', roof: 'Dach — obere Randträger und Dachstöße', floor: 'Boden — untere Randträger und Bodenstöße', stack: 'Zwischen den Ebenen — Boxen auf einer Box' },
    classes: {
      'box-junction': 'Modulstoß in der Fassade (Stützen)',
      'corner-out': 'Außenecke',
      'corner-in': 'Innenecke',
      'roof-edge': 'Oberer Randträger',
      'floor-edge': 'Unterer Randträger',
      'roof-junction': 'Dachstoß',
      'floor-junction': 'Bodenstoß',
      'stack-edge': 'Geschossstoß (Box auf Box)',
    },
    capped: 'Kappe anbringen (Code)',
    risk: 'Schimmel- / Tauwasserrisiko',
    none: 'Ohne Kappe (kein Risiko)',
    code: 'Code',
    where: 'Wo',
    cap: 'Kappe',
    count: 'Anz.',
    length: 'Länge (m)',
    total: 'Summe',
    list: 'Stellen',
    more: (n) => `… und ${n} weitere`,
    nothing: 'Keine Kappe in dieser Ansicht.',
    notes: [
      'Kappen aus PIR (λ 0,022 W/mK), 50 mm Überlappung auf die Nachbarpaneele, geklebt oder geschraubt, Fugen ausgeschäumt.',
      'Gefüllter Kanal = Kanal des U-Randträgers mit zugeschnittenem PIR ausgefüllt, ohne Hohlraum.',
      'Längen in Außenmaßen; vor dem Zuschnitt vor Ort prüfen.',
    ],
    riskNote: 'Rot: Risiko bleibt auch mit der stärksten Kappe — ',
    internal: 'VEM Wärmeschutz-Studie — interne Vorstudie, nicht von einem Ingenieur geprüft',
    page: (i, n) => `Seite ${i} / ${n}`,
    level: (n) => (n === 0 ? 'Erdgeschoss' : `Ebene ${n}`),
  },
};

/** Libellé d'un capot dans la langue du plan. */
export function capTextIn(lang: CapLang, cls: JunctionClass, cap: Cap | null): string {
  if (lang === 'fr') return capText(cls, cap);
  const t = capTextPir(lang, cls, cap);
  // capot de l'étude dans un autre produit : son nom à la place de « PIR »
  const name = cap?.name?.trim();
  if (!name) return t;
  return lang === 'en' ? t.replace(/PIR/g, name) : t.replace(/PIR-Kappe/g, `Kappe ${name}`).replace(/mit PIR/g, `mit ${name}`);
}

function capTextPir(lang: Exclude<CapLang, 'fr'>, cls: JunctionClass, cap: Cap | null): string {
  if (cls === 'stack-edge') {
    if (lang === 'en') {
      if (!cap) return 'no cap';
      if (cap.side === 'outside') return `PIR cap ${cap.t} mm outside over both rims`;
      if (cap.t === 0) return 'rim channels and edge of the gap filled with PIR';
      return `channels and gap filled + PIR cap ${cap.t} mm inside${cap.side === 'both' ? ' and outside' : ''}`;
    }
    if (!cap) return 'ohne Kappe';
    if (cap.side === 'outside') return `PIR-Kappe ${cap.t} mm außen über beide Randträger`;
    if (cap.t === 0) return 'Kanäle der Randträger und Rand des Zwischenraums mit PIR gefüllt';
    return `Kanäle und Zwischenraum gefüllt + PIR-Kappe ${cap.t} mm innen${cap.side === 'both' ? ' und außen' : ''}`;
  }
  const rim = cls === 'roof-edge' || cls === 'floor-edge' || cls === 'roof-junction' || cls === 'floor-junction';
  const two = cls === 'roof-junction' || cls === 'floor-junction';
  const under = cls === 'floor-edge' || cls === 'floor-junction';
  if (lang === 'en') {
    if (!cap) return 'no cap';
    if (!rim) return `PIR cap ${cap.t} mm ${cap.side === 'inside' ? 'inside' : cap.side === 'outside' ? 'outside' : 'inside + outside'}`;
    if (cap.side === 'outside') return under ? `PIR cap ${cap.t} mm under the rim` : `PIR cap ${cap.t} mm outside`;
    if (cap.t === 0) return two ? 'rim channels filled with PIR' : 'rim channel filled with PIR';
    if (cls === 'roof-edge') return `channel filled + PIR cap ${cap.t} mm inside${cap.side === 'both' ? ' and outside' : ''}`;
    if (cls === 'floor-edge') return `channel filled + PIR cap ${cap.t} mm under the rim`;
    return `channels filled + PIR cap ${cap.t} mm under the rims`;
  }
  if (!cap) return 'ohne Kappe';
  if (!rim) return `PIR-Kappe ${cap.t} mm ${cap.side === 'inside' ? 'innen' : cap.side === 'outside' ? 'außen' : 'innen + außen'}`;
  if (cap.side === 'outside') return under ? `PIR-Kappe ${cap.t} mm unter dem Randträger` : `PIR-Kappe ${cap.t} mm außen`;
  if (cap.t === 0) return two ? 'Kanäle der Randträger mit PIR gefüllt' : 'Kanal des Randträgers mit PIR gefüllt';
  if (cls === 'roof-edge') return `Kanal gefüllt + PIR-Kappe ${cap.t} mm innen${cap.side === 'both' ? ' und außen' : ''}`;
  if (cls === 'floor-edge') return `Kanal gefüllt + PIR-Kappe ${cap.t} mm unter dem Randträger`;
  return `Kanäle gefüllt + PIR-Kappe ${cap.t} mm unter den Randträgern`;
}

const HINT_IN: Record<CapLang, Record<JunctionClass, string>> = {
  fr: UNRESOLVED_HINT,
  en: {
    'box-junction': 'inner lining of the walls, or lower the room humidity (ventilation)',
    'corner-out': 'inner lining of the walls, or lower the room humidity (ventilation)',
    'corner-in': 'inner lining of the walls, or lower the room humidity (ventilation)',
    'roof-edge': 'insulate the plenum above the ceiling, or lower the room humidity',
    'floor-edge': 'continuous insulation under the floor (under the joists and rims)',
    'roof-junction': 'insulate the plenum above the ceiling, or lower the room humidity',
    'floor-junction': 'continuous insulation under the floor (under the joists and rims)',
    'stack-edge': 'insulate the band between the two levels, or lower the room humidity',
  },
  de: {
    'box-junction': 'Innendämmung der Wände, oder Raumfeuchte senken (Lüftung)',
    'corner-out': 'Innendämmung der Wände, oder Raumfeuchte senken (Lüftung)',
    'corner-in': 'Innendämmung der Wände, oder Raumfeuchte senken (Lüftung)',
    'roof-edge': 'Plenum über der Decke dämmen, oder Raumfeuchte senken',
    'floor-edge': 'durchgehende Dämmung unter dem Boden (unter Trägern und Randträgern)',
    'roof-junction': 'Plenum über der Decke dämmen, oder Raumfeuchte senken',
    'floor-junction': 'durchgehende Dämmung unter dem Boden (unter Trägern und Randträgern)',
    'stack-edge': 'das Band zwischen den Ebenen dämmen, oder Raumfeuchte senken',
  },
};

const SIDE_WORDS: Record<'en' | 'de', Record<string, string>> = {
  en: { grand: 'long side', petit: 'short side', avant: 'front', arriere: 'back', 'arrière': 'back', gauche: 'left', droite: 'right' },
  de: { grand: 'Längsseite', petit: 'Schmalseite', avant: 'vorne', arriere: 'hinten', 'arrière': 'hinten', gauche: 'links', droite: 'rechts' },
};

/** Nom d'un endroit dans la langue du plan (le libellé de l'enveloppe est en français). */
export function locationLabelIn(lang: CapLang, l: Pick<LocationResult, 'cls' | 'label' | 'modules'>): string {
  if (lang === 'fr') return l.label;
  const side = l.label.match(/\((grand|petit) côté ([^)]+)\)/);
  const w = SIDE_WORDS[lang];
  const sideTxt = side ? ` (${w[side[1]]}${side[2] ? ` ${side[2].split(/\s+/).map((x) => w[x] ?? x).join(' ')}` : ''})` : '';
  return `${CAP_LABELS[lang].classes[l.cls]} ${l.modules.join(' / ')}${sideTxt}`.trim();
}

export interface PlanModule {
  id: string;
  outline: P2[];
  level: number;
}

export type LocState = 'capped' | 'risk' | 'none';
// lot 7 : seul un capot à fabriquer (longueur > 0, pas une membrane) compte comme « capoté » sur le plan
export const locState = (l: Pick<LocationResult, 'cap' | 'mould' | 'length'>): LocState => (l.mould && !l.mould.ok ? 'risk' : fabricatedCap(l) ? 'capped' : 'none');

export interface DrawingProps {
  modules: PlanModule[];
  locations: LocationResult[];
  codes: CapCode[];
  view: CapView;
  /** cadre du dessin (unités du SVG parent : mm du papier, ou mm du modèle à l'écran) */
  frame: { x: number; y: number; w: number; h: number };
  /** taille du texte et des repères dans les unités du SVG parent */
  text: number;
  dark?: boolean;
  selected?: string | null;
  onPick?: (id: string) => void;
  /** façades sur plusieurs niveaux : les endroits de ce niveau seulement (les autres box en pointillé) */
  level?: number;
}

/** Niveau d'un endroit = celui de sa première box. */
export function locationLevel(l: Pick<LocationResult, 'modules'>, modules: PlanModule[]): number {
  const m = modules.find((x) => x.id === l.modules[0]);
  return m?.level ?? 0;
}

/** Niveaux à séparer pour une vue (façades d'une installation sur plusieurs niveaux), sinon [undefined]. */
export function viewLevels(view: CapView, modules: PlanModule[]): Array<number | undefined> {
  const levels = [...new Set(modules.map((m) => m.level))].sort((a, b) => a - b);
  return view === 'facade' && levels.length > 1 ? levels : [undefined];
}

/** Dessin d'une vue : box, endroits de la vue, codes. */
export function CapPlanDrawing({ modules, locations, codes, view, frame, text, dark, selected, onPick, level }: DrawingProps): ReactElement {
  const pts = modules.flatMap((m) => m.outline);
  const minX = Math.min(...pts.map((p) => p[0]));
  const maxX = Math.max(...pts.map((p) => p[0]));
  const minY = Math.min(...pts.map((p) => p[1]));
  const maxY = Math.max(...pts.map((p) => p[1]));
  const pad = text * 4;
  const k = Math.min((frame.w - 2 * pad) / Math.max(1, maxX - minX), (frame.h - 2 * pad) / Math.max(1, maxY - minY));
  const ox = frame.x + (frame.w - (maxX - minX) * k) / 2;
  const oy = frame.y + (frame.h - (maxY - minY) * k) / 2;
  const X = (x: number) => ox + (x - minX) * k;
  const Y = (y: number) => oy + (y - minY) * k;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const classes = CAP_VIEWS.find((v) => v.key === view)?.classes ?? [];
  const here = locations.filter((l) => classes.includes(l.cls) && (l.at[0] !== 0 || l.at[1] !== 0 || l.segment) && (level === undefined || locationLevel(l, modules) === level));
  const codeOf = new Map<string, string>();
  for (const c of codes) for (const id of c.ids) codeOf.set(id, c.code);
  const ink = dark ? '#e2e8f0' : '#111827';
  const levels = [...new Set(modules.map((m) => m.level))].sort((a, b) => a - b);
  const sw = text * 0.12;
  const out = (p: P2, d: number): P2 => {
    const vx = p[0] - cx;
    const vy = p[1] - cy;
    const n = Math.hypot(vx, vy) || 1;
    return [X(p[0]) + (vx / n) * d, Y(p[1]) + (vy / n) * d];
  };
  return (
    <g fontFamily={FONT_SANS}>
      {[...modules].sort((a, b) => (level === undefined ? a.level - b.level : Number(a.level === level) - Number(b.level === level))).map((m) => {
        const c = m.outline.reduce<P2>((a, p) => [a[0] + p[0] / m.outline.length, a[1] + p[1] / m.outline.length], [0, 0]);
        const upper = level === undefined ? m.level !== levels[0] : m.level !== level;
        if (level !== undefined && upper)
          return <polygon key={m.id} points={m.outline.map((p) => `${X(p[0])},${Y(p[1])}`).join(' ')} fill="none" stroke={CAP_COLORS.boxStroke} strokeOpacity={0.5} strokeWidth={sw} strokeDasharray={`${text * 0.6} ${text * 0.4}`} />;
        return (
          <g key={m.id}>
            <polygon
              points={m.outline.map((p) => `${X(p[0])},${Y(p[1])}`).join(' ')}
              fill={dark ? '#1e293b' : CAP_COLORS.box}
              fillOpacity={dark ? 0.8 : 0.5}
              stroke={CAP_COLORS.boxStroke}
              strokeWidth={sw}
              strokeDasharray={upper ? `${text * 0.6} ${text * 0.4}` : undefined}
            />
            <text fontFamily={FONT_SANS} x={X(c[0])} y={Y(c[1]) + text * 0.35 + (level === undefined && upper ? text * 1.2 : 0)} fontSize={text} fill={dark ? '#94a3b8' : '#475569'} textAnchor="middle">
              {m.id}
            </text>
          </g>
        );
      })}
      {here.map((l) => {
        const st = locState(l);
        const color = CAP_COLORS[st];
        const code = codeOf.get(l.id);
        const sel = selected === l.id;
        const pick = onPick ? { onClick: () => onPick(l.id), style: { cursor: 'pointer' } } : {};
        if (l.segment && !POINT_CLASSES.has(l.cls)) {
          const [a, b] = l.segment;
          const mid: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          const lp = out(mid, text * 1.6);
          return (
            <g key={l.id} {...pick} data-loc={l.id} data-state={st}>
              {onPick && <line x1={X(a[0])} y1={Y(a[1])} x2={X(b[0])} y2={Y(b[1])} stroke="transparent" strokeWidth={text * 1.6} />}
              <line x1={X(a[0])} y1={Y(a[1])} x2={X(b[0])} y2={Y(b[1])} stroke={color} strokeWidth={sel ? text * 0.7 : st === 'none' ? text * 0.25 : text * 0.45} strokeLinecap="round" strokeOpacity={sel ? 1 : 0.9} />
              {code && (
                <text fontFamily={FONT_SANS} x={lp[0]} y={lp[1] + text * 0.35} fontSize={text} fontWeight={700} fill={st === 'risk' ? CAP_COLORS.risk : ink} textAnchor="middle">
                  {code}
                </text>
              )}
            </g>
          );
        }
        const p: P2 = [X(l.at[0]), Y(l.at[1])];
        const lp = out(l.at, text * 1.7);
        return (
          <g key={l.id} {...pick} data-loc={l.id} data-state={st}>
            {onPick && <circle cx={p[0]} cy={p[1]} r={text * 1.1} fill="transparent" />}
            <circle cx={p[0]} cy={p[1]} r={sel ? text * 0.75 : text * 0.5} fill={color} stroke={sel ? ink : dark ? '#000' : '#fff'} strokeWidth={sw * (sel ? 2 : 1)} />
            {code && (
              <text fontFamily={FONT_SANS} x={lp[0]} y={lp[1] + text * 0.35} fontSize={text} fontWeight={700} fill={st === 'risk' ? CAP_COLORS.risk : ink} textAnchor="middle">
                {code}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}

/** Vues à mettre dans le PDF : celles qui ont un capot ou un risque. */
export function capViewsUsed(locations: LocationResult[]): CapView[] {
  return CAP_VIEWS.filter((v) => locations.some((l) => v.classes.includes(l.cls) && (fabricatedCap(l) || (l.mould && !l.mould.ok)))).map((v) => v.key);
}

export interface CapPlanInfo {
  project: string;
  date: string;
  /** ligne de conditions (climat, objectif) */
  basis?: string;
}

const PAGE = { w: 420, h: 297 };
const charW = 0.5;

function wrap(s: string, size: number, width: number): string[] {
  const max = Math.max(4, Math.floor(width / (size * charW)));
  const out: string[] = [];
  let cur = '';
  for (const w of s.split(/\s+/)) {
    if (!cur) cur = w;
    else if ((cur + ' ' + w).length <= max) cur += ' ' + w;
    else {
      out.push(cur);
      cur = w;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** Pages A3 paysage du plan des capots (une par vue utilisée ; une page « rien à capoter » sinon). */
export function capPlanPages(modules: PlanModule[], locations: LocationResult[], info: CapPlanInfo, lang: CapLang = 'fr'): ReactElement[] {
  const L = CAP_LABELS[lang];
  const codes = capCodes(locations);
  const views = capViewsUsed(locations);
  const list: Array<{ view: CapView; level?: number }> = (views.length ? views : (['facade'] as CapView[])).flatMap((view) => viewLevels(view, modules).map((level) => ({ view, level })));
  const N = (v: number, d = 1) => v.toLocaleString(lang === 'en' ? 'en-GB' : lang === 'de' ? 'de-DE' : 'fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
  return list.map(({ view, level }, i) => {
    const classes = CAP_VIEWS.find((v) => v.key === view)!.classes;
    const inPage = (l: LocationResult) => classes.includes(l.cls) && (level === undefined || locationLevel(l, modules) === level);
    const pageLocs = locations.filter(inPage);
    const vc = capCodes(pageLocs).map((c) => ({ ...c, code: codes.find((x) => x.cls === c.cls && x.ids.includes(c.ids[0]))?.code ?? c.code }));
    const risky = pageLocs.filter((l) => l.mould && !l.mould.ok);
    const m = 10;
    const colW = 150;
    const drawW = PAGE.w - 2 * m - colW - 6;
    const top = m + 18;
    const t = 3.2;
    const colX = PAGE.w - m - colW;
    let y = top + 6;
    const rows: ReactElement[] = [];
    const line = (s: string, opts: { bold?: boolean; size?: number; color?: string; x?: number; key?: string } = {}) => {
      const size = opts.size ?? t;
      for (const part of wrap(s, size, colW - (opts.x ?? 0) - 2)) {
        rows.push(
          <text key={`${opts.key ?? 'l'}-${rows.length}`} fontFamily={FONT_SANS} x={colX + (opts.x ?? 0)} y={y} fontSize={size} fontWeight={opts.bold ? 700 : undefined} fill={opts.color ?? '#111827'}>
            {part}
          </text>,
        );
        y += size * 1.35;
      }
    };
    // légende
    line(`${L.views[view]}${level !== undefined ? ` — ${L.level(level)}` : ''}`, { bold: true, size: 4 });
    y += 1;
    for (const [st, label] of [
      ['capped', L.capped],
      ['risk', L.risk],
      ['none', L.none],
    ] as Array<[LocState, string]>) {
      rows.push(<circle key={`lg-${st}`} cx={colX + 2} cy={y - t * 0.35} r={1.4} fill={CAP_COLORS[st]} />);
      line(label, { x: 6, key: `lg-${st}` });
    }
    y += 3;
    // tableau des capots
    const cols = [0, 12, 104, 122];
    const head = [L.code, L.cap, L.count, L.length];
    head.forEach((h, k) =>
      rows.push(
        <text key={`h${k}`} fontFamily={FONT_SANS} x={colX + cols[k]} y={y} fontSize={t} fontWeight={700} fill="#111827">
          {h}
        </text>,
      ),
    );
    y += 1.2;
    rows.push(<line key="hl" x1={colX} y1={y} x2={colX + colW} y2={y} stroke="#111827" strokeWidth={0.25} />);
    y += t * 1.3;
    if (!vc.length) line(L.nothing, { color: '#475569' });
    for (const c of vc) {
      const label = `${L.classes[c.cls]} — ${capTextIn(lang, c.cls, c.cap)}`;
      const parts = wrap(label, t, cols[2] - cols[1] - 2);
      rows.push(
        <text key={`c${c.code}`} fontFamily={FONT_SANS} x={colX} y={y} fontSize={t} fontWeight={700} fill={CAP_COLORS.capped}>
          {c.code}
        </text>,
        <text key={`n${c.code}`} fontFamily={FONT_SANS} x={colX + cols[2]} y={y} fontSize={t} fill="#111827">
          {c.count}
        </text>,
        <text key={`m${c.code}`} fontFamily={FONT_SANS} x={colX + cols[3]} y={y} fontSize={t} fill="#111827">
          {fmtCapLength(c.length, N, 1)}
        </text>,
      );
      for (const p of parts) {
        rows.push(
          <text key={`t${c.code}-${y}`} fontFamily={FONT_SANS} x={colX + cols[1]} y={y} fontSize={t} fill="#111827">
            {p}
          </text>,
        );
        y += t * 1.3;
      }
      y += 0.6;
    }
    if (vc.length > 1) {
      rows.push(<line key="tl" x1={colX} y1={y - t} x2={colX + colW} y2={y - t} stroke="#94a3b8" strokeWidth={0.2} />);
      rows.push(
        <text key="tot" fontFamily={FONT_SANS} x={colX + cols[1]} y={y} fontSize={t} fontWeight={700} fill="#111827">
          {L.total}
        </text>,
        <text key="totn" fontFamily={FONT_SANS} x={colX + cols[2]} y={y} fontSize={t} fontWeight={700} fill="#111827">
          {vc.reduce((s, c) => s + c.count, 0)}
        </text>,
        <text key="totm" fontFamily={FONT_SANS} x={colX + cols[3]} y={y} fontSize={t} fontWeight={700} fill="#111827">
          {N(vc.reduce((s, c) => s + c.length, 0))}
        </text>,
      );
      y += t * 1.6;
    }
    // endroits par code (pour retrouver un endroit sur place)
    y += 2;
    line(L.list, { bold: true });
    const byLoc = pageLocs.filter((l) => fabricatedCap(l));
    const maxRows = Math.max(0, Math.floor((PAGE.h - m - 52 - y) / (t * 1.2)));
    const codeOf = new Map<string, string>();
    for (const c of codes) for (const id of c.ids) codeOf.set(id, c.code);
    byLoc.slice(0, maxRows).forEach((l) => line(`${codeOf.get(l.id) ?? ''}  ${locationLabelIn(lang, l)} — ${fmtCapLength(l.length, N, 2)} m`, { size: t * 0.85, key: `loc-${l.id}` }));
    if (byLoc.length > maxRows) line(L.more(byLoc.length - maxRows), { size: t * 0.85, color: '#475569' });
    // notes
    y = Math.max(y + 2, PAGE.h - m - 44);
    if (risky.length) {
      const hints = [...new Set(risky.map((l) => HINT_IN[lang][l.cls]))].join(' ; ');
      line(`${L.riskNote}${hints}.`, { color: CAP_COLORS.risk, size: t * 0.9 });
    }
    for (const n of L.notes) line(n, { size: t * 0.85, color: '#374151' });
    return (
      <svg key={`${view}-${level ?? ''}`} xmlns="http://www.w3.org/2000/svg" width={`${PAGE.w}mm`} height={`${PAGE.h}mm`} viewBox={`0 0 ${PAGE.w} ${PAGE.h}`} fontFamily={FONT_SANS}>
        <rect x={0} y={0} width={PAGE.w} height={PAGE.h} fill="#fff" />
        <rect x={m / 2} y={m / 2} width={PAGE.w - m} height={PAGE.h - m} fill="none" stroke="#111827" strokeWidth={0.5} />
        <text fontFamily={FONT_SANS} x={m} y={m + 7} fontSize={7} fontWeight={700} fill="#111827">
          {L.title} — {info.project}
        </text>
        <text fontFamily={FONT_SANS} x={PAGE.w - m} y={m + 7} fontSize={3.5} fill="#374151" textAnchor="end">
          {info.date} · {L.page(i + 1, list.length)}
        </text>
        {info.basis && (
          <text fontFamily={FONT_SANS} x={m} y={m + 13} fontSize={3.2} fill="#374151">
            {info.basis}
          </text>
        )}
        <line x1={m} y1={top} x2={PAGE.w - m} y2={top} stroke="#111827" strokeWidth={0.3} />
        <CapPlanDrawing modules={modules} locations={locations} codes={codes} view={view} level={level} frame={{ x: m, y: top + 4, w: drawW, h: PAGE.h - top - m - 10 }} text={3.4} />
        <line x1={colX - 4} y1={top + 2} x2={colX - 4} y2={PAGE.h - m - 2} stroke="#cbd5e1" strokeWidth={0.3} />
        {rows}
        <text fontFamily={FONT_SANS} x={m} y={PAGE.h - m - 1} fontSize={2.8} fill="#6b7280">
          {L.internal}
        </text>
      </svg>
    );
  });
}
