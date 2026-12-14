// Rendu SVG d'une planche (écran, vignettes, export) : gabarit Viewbox (cadre, cartouche, légende automatique)
// et éléments (fenêtres de vue vectorielles, images 3D, repères, textes, formes, logos). Coordonnées en mm papier.
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { memo } from 'react';
import type { ViewBasis } from '../core/views';
import { projectPoint } from '../core/views';
import type { Linework2D } from '../linework/types';
import { GHOST_COLOR, STROKE_MM, inkOf, markColor } from '../linework/svg';
import type { LogoShape } from './logos';
import { LOGO_COLOR, VB_LOGO, VIEWBOX_WORDMARK } from './logos';
import type { DetailItem, DimensionItem, Image3dItem, LabelItem, PointMm, RectMm, Sheet, SheetItem, SymbolItem, SymbolLegendItem, TextItem, TitleBlockData, ViewportItem } from './types';
import { SYMBOL_BY_KEY, SYMBOL_LEGEND_TITLE, SYMBOL_SIZE, SYMBOL_STROKE, familyOf, heightText, linearShape, symbolColor, symbolCounts } from './symbols';
import type { SymbolDef } from './symbols';
import { DETAILS, detailFit, detailScale } from './details';
import type { DimInput } from './dimensions';
import { DIM, dimGeometry, dimOffsetAfterDrag } from './dimensions';
import { BALLOON_R, COVER, FONT_SANS, FONT_SERIF, FRAME, PAPER_MM, TB, TITLE_BOX, VIEW_TITLE_SIZE, scaleRect, templateScale } from './template';
import type { ModuleOverlay } from './overlays';
import { UNIT_FRAME, numberLabels, unitFrames } from './overlays';
import { scaleLabel, viewportTransform } from './scales';
import type { PaintSheetInfo, ViewportPaint } from './paintSheet';
import { PaintLegendView, PaintOutlines, PaintTags } from './paintSheet';
import type { PaintRegion } from '../linework/paintOverlay';

export interface LegendEntry {
  key: string;
  label: string;
  color: string;
}

/** Ce qu'il faut pour dessiner une fenêtre de vue (calculé par l'éditeur). */
export interface ViewportData {
  lw?: Linework2D;
  basis?: ViewBasis;
  stale?: boolean;
  busy?: boolean;
  error?: string;
  overlays?: ModuleOverlay[];
  /** vues spéciales : épaisseur du trait de coupe (mm papier), gris des fantômes */
  cutLineMm?: number;
  ghostColor?: string;
  /** peinture visible sur la vue (absente = vue dessinée comme avant) */
  paint?: ViewportPaint;
  /** éditeur : face sous le doigt avant de la peindre (contour orange) */
  paintPreview?: PaintRegion[];
}

export interface SheetSvgProps {
  sheet: Sheet;
  titleBlock: TitleBlockData;
  notes: string;
  legend: LegendEntry[];
  viewData: (vp: ViewportItem) => ViewportData | undefined;
  /** vignette : vues esquissées (cadres), pas de traits */
  thumbnail?: boolean;
  /** édition : sélection, poignées, états des vues */
  editing?: {
    selection: string[];
    preview?: Map<string, RectMm | { dx: number; dy: number }>;
    hidden?: { drawing?: boolean; annotations?: boolean; dims?: boolean };
    /** éléments provisoires (cote en cours de tracé) */
    draft?: SheetItem[];
    onItemDown?: (e: ReactPointerEvent, item: SheetItem) => void;
    onHandleDown?: (e: ReactPointerEvent, item: SheetItem, handle: string) => void;
    onItemDoubleClick?: (item: SheetItem) => void;
  };
  className?: string;
  style?: React.CSSProperties;
  svgRef?: React.Ref<SVGSVGElement>;
  /** couleurs et surfaces de la peinture du projet (légende « PAINTING ») */
  paint?: PaintSheetInfo;
  /** adresse affichée d'une image 3D (téléphone : version réduite) ; absente = l'image d'origine */
  imageSrc?: (url: string) => string;
  /**
   * export PDF : les traits des vues ne sont pas écrits dans le SVG (un repère à la place) mais remis à l'export, qui
   * les écrit directement dans le PDF (svg2pdf coûtait ≈ 1 Ko de mémoire par trait : une vue de toute l'installation
   * d'un gros modèle faisait planter l'onglet)
   */
  pdfLines?: PdfLineSink;
}

/** Reçoit les traits d'un calque de vue et rend le chemin repère qui les remplace dans le SVG (voir sheets/pdf/pdf.ts). */
export interface PdfLineSink {
  add(polylines: Float64Array[]): string;
}

const num = (v: number) => Math.round(v * 1000) / 1000;

/** Coupe un texte en lignes pour une largeur donnée (estimation : largeur moyenne d'un caractère ≈ 0,5 × hauteur). */
export function wrapText(text: string, widthMm: number, sizeMm: number, charRatio = 0.5): string[] {
  const max = Math.max(4, Math.floor(widthMm / (sizeMm * charRatio)));
  const out: string[] = [];
  for (const para of (text || '').split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      if (!word) continue;
      if ((line + ' ' + word).trim().length > max && line) {
        out.push(line);
        line = word;
      } else line = (line + ' ' + word).trim();
    }
    out.push(line);
  }
  return out;
}

/** Texte positionné par le haut de sa ligne (comme les relevés des planches de référence). */
function T(props: { x: number; top: number; size: number; children: ReactNode; bold?: boolean; sans?: boolean; fill?: string; anchor?: 'start' | 'middle' | 'end' }) {
  const { x, top, size, bold, sans, fill, anchor } = props;
  return (
    <text
      x={num(x)}
      y={num(top + size * 0.8)}
      fontSize={num(size)}
      fontFamily={sans ? FONT_SANS : FONT_SERIF}
      fontWeight={bold ? 700 : 400}
      fill={fill ?? '#000'}
      textAnchor={anchor}
    >
      {props.children}
    </text>
  );
}

function Logo({ shape, rect }: { shape: LogoShape; rect: RectMm }) {
  return (
    <svg x={num(rect.x)} y={num(rect.y)} width={num(rect.w)} height={num(rect.h)} viewBox={`0 0 ${shape.width} ${shape.height}`} preserveAspectRatio="xMidYMid meet" overflow="visible">
      <g transform={shape.transform} fill={LOGO_COLOR}>
        <path d={shape.d} />
      </g>
    </svg>
  );
}

// ─── gabarit ───
function TitleColumn({ sheet, tb, notes, legend, k }: { sheet: Sheet; tb: TitleBlockData; notes: string; legend: LegendEntry[]; k: number }) {
  const s = TB.size;
  const x = TB.textX * k;
  const x2 = TB.col2 * k;
  const colW = (TB.col2 - TB.textX - 2) * k;
  const col2W = (TB.right - TB.col2 - 1) * k;
  const lines = (text: string, top: number, width: number, size: number, sans = false, max = 3) =>
    wrapText(text, width, size * k)
      .slice(0, max)
      .map((l, i) => (
        <T key={i} x={0} top={top + i * size * 1.15 * k} size={size * k} sans={sans}>
          {l}
        </T>
      ));
  const at = (dx: number, children: ReactNode) => <g transform={`translate(${num(dx)} 0)`}>{children}</g>;
  const person = (p: { name: string; email: string }, top: number, left: number) => (
    <>
      <T x={left} top={top} size={s.small * k}>
        {p.name}
      </T>
      <T x={left} top={top + 3.6 * k} size={s.small * k}>
        {p.email}
      </T>
    </>
  );
  const noteLines = notes.split('\n');
  return (
    <g>
      <Logo shape={VB_LOGO} rect={scaleRect(TB.logo, k)} />
      <T x={x} top={TB.company.y * k} size={s.header * k} bold>
        Viewbox International S.A.
      </T>
      {TB.company.lines.map((l, i) => (
        <T key={l} x={x} top={(TB.company.y + 4.7 + i * TB.company.lineStep) * k} size={s.body * k}>
          {l}
        </T>
      ))}
      <g stroke="#000" strokeWidth={num(0.18 * k)}>
        {TB.separators.map((y) => (
          <line key={y} x1={num(TB.left * k)} x2={num(TB.right * k)} y1={num(y * k)} y2={num(y * k)} />
        ))}
      </g>
      <T x={x} top={TB.client.y * k} size={s.header * k} bold>
        CLIENT
      </T>
      <T x={x2} top={TB.client.y * k} size={s.header * k} bold>
        Installation Address
      </T>
      {at(x, lines(tb.client, (TB.client.y + 5) * k, colW, s.body))}
      {at(x2, lines(tb.address, (TB.client.y + 5) * k, col2W, s.body))}
      <T x={x} top={TB.project.y * k} size={s.header * k} bold>
        PROJECT Name
      </T>
      <T x={x2} top={TB.project.y * k} size={s.header * k} bold>
        Project Date
      </T>
      {at(x, lines(tb.projectName, (TB.project.y + 5) * k, colW, s.body, false, 3))}
      <T x={x2} top={(TB.project.y + 4.6) * k} size={s.body * k}>
        {tb.projectDate}
      </T>
      <T x={x2} top={TB.project.issueY * k} size={s.body * k} bold>
        ISSUE
      </T>
      <T x={x2} top={(TB.project.issueY + 3.8) * k} size={s.body * k}>
        {tb.issue}
      </T>
      <T x={x} top={TB.people.y * k} size={s.header * k} bold>
        Sales Ingenior
      </T>
      {person(tb.salesEngineer, (TB.people.y + 4.6) * k, x)}
      <T x={x2} top={TB.people.y * k} size={s.header * k} bold>
        Technical Manager
      </T>
      {person(tb.technicalManager, (TB.people.y + 4.6) * k, x2)}
      <T x={x2} top={TB.people.projectManagerY * k} size={s.header * k} bold>
        PROJECT Manager
      </T>
      {person(tb.projectManager, (TB.people.projectManagerY + 4.6) * k, x2)}
      <T x={x} top={TB.notes.y * k} size={s.notes * k} sans>
        GENERAL NOTES VIEWBOX
      </T>
      {noteLines.map((l, i) => (
        <T key={i} x={x} top={(TB.notes.y + (i + 1) * TB.notes.lineStep) * k} size={s.notes * k} sans>
          {l}
        </T>
      ))}
      <T x={x} top={TB.legend.y * k} size={s.legend * k}>
        DRAWING LEGEND
      </T>
      {legend.map((e, i) => {
        const y = (TB.legend.firstItemY + i * TB.legend.step) * k;
        return (
          <g key={e.key}>
            <line x1={num(TB.legend.lineX0 * k)} x2={num(TB.legend.lineX1 * k)} y1={num(y + 1.3 * k)} y2={num(y + 1.3 * k)} stroke={e.color} strokeWidth={num(0.6 * k)} />
            <T x={TB.legend.labelX * k} top={y} size={s.legend * k} fill={inkOf(e.color)}>
              {e.label}
            </T>
          </g>
        );
      })}
      <T x={x} top={TB.drawnBy.y * k} size={s.small * k} bold>
        DRAWN BY
      </T>
      <T x={x} top={(TB.drawnBy.y + 3.9) * k} size={s.small * k}>
        {tb.drawnBy}
      </T>
      <T x={x2} top={TB.drawnBy.y * k} size={s.small * k} bold>
        Created date
      </T>
      <T x={x2} top={(TB.drawnBy.y + 3.9) * k} size={s.small * k}>
        {tb.createdDate}
      </T>
      <T x={x} top={TB.drawnBy.deadlineY * k} size={s.small * k} bold>
        Deadline for Approval
      </T>
      <T x={x} top={(TB.drawnBy.deadlineY + 3.9) * k} size={s.small * k}>
        {tb.deadline}
      </T>
      <T x={x2} top={TB.drawnBy.deadlineY * k} size={s.small * k} bold>
        Drawing Version
      </T>
      <T x={x2} top={(TB.drawnBy.deadlineY + 3.9) * k} size={s.small * k}>
        {tb.drawingVersion}
      </T>
      <T x={(TB.signature.box.x + 0.9) * k} top={TB.signature.labelY * k} size={s.small * k} bold>
        Signature
      </T>
      <rect {...rectAttrs(scaleRect(TB.signature.box, k))} fill="none" stroke="#000" strokeWidth={num(0.18 * k)} />
      <T x={(TB.left + (TB.right - TB.left) / 2) * k} top={TB.sheetNumber.y * k} size={TB.sheetNumber.size * k} bold anchor="middle">
        {sheet.number}
      </T>
    </g>
  );
}

function CoverBand({ tb, sheet, k }: { tb: TitleBlockData; sheet: Sheet; k: number }) {
  const b = COVER.band;
  const cols: Array<[string, string]> = [
    ['CLIENT', tb.client],
    ['PROJECT', tb.projectName],
    ['PROJECT NO.', tb.projectNumber],
    ['DRAWN BY', tb.drawnBy],
    ['ISSUE', tb.issue],
    ['DESCRIPTION', tb.description || sheet.title],
  ];
  return (
    <g>
      <Logo shape={VIEWBOX_WORDMARK} rect={scaleRect(COVER.wordmark, k)} />
      <Logo shape={VB_LOGO} rect={scaleRect(COVER.logo, k)} />
      {b.columns.map((cx, i) => {
        const w = (i < b.columns.length - 1 ? b.columns[i + 1] - cx : 100) - 3;
        return (
          <g key={cx}>
            <line x1={num(cx * k)} x2={num(cx * k)} y1={num(b.y * k)} y2={num((b.y + b.h) * k)} stroke="#000" strokeWidth={num(0.18 * k)} />
            <T x={(cx + 2.8) * k} top={b.labelY * k} size={b.size * k} bold>
              {cols[i][0]}
            </T>
            {wrapText(cols[i][1], w * k, b.size * k)
              .slice(0, 3)
              .map((l, j) => (
                <T key={j} x={(cx + 2.8) * k} top={(b.valueY + j * b.size * 1.15) * k} size={b.size * k}>
                  {l}
                </T>
              ))}
          </g>
        );
      })}
    </g>
  );
}

const rectAttrs = (r: RectMm) => ({ x: num(r.x), y: num(r.y), width: num(Math.max(0, r.w)), height: num(Math.max(0, r.h)) });

// ─── traits d'une vue (chemins mis en cache par jeu de traits) ───
const pathCache = new WeakMap<Linework2D, Array<{ key: string; d: string }>>();
function layerPaths(lw: Linework2D): Array<{ key: string; d: string }> {
  let hit = pathCache.get(lw);
  if (hit) return hit;
  hit = lw.layers.map((l) => {
    let d = '';
    for (const pl of l.polylines) {
      if (pl.length < 4) continue;
      d += `M${num(pl[0])} ${num(pl[1])}`;
      for (let i = 2; i < pl.length; i += 2) d += `L${num(pl[i])} ${num(pl[i + 1])}`;
    }
    return { key: l.key, d };
  });
  pathCache.set(lw, hit);
  return hit;
}

function viewportCenter(vp: ViewportItem, lw?: Linework2D): [number, number] {
  if (vp.center) return vp.center;
  if (!lw) return [0, 0];
  const b = lw.boundsMm;
  return [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
}

function ViewportContent({
  vp,
  data,
  rect,
  thumbnail,
  categoryColors,
  k = 1,
  pdfLines,
  moduleLabels,
}: {
  vp: ViewportItem;
  data?: ViewportData;
  rect: RectMm;
  thumbnail?: boolean;
  categoryColors: Map<string, string>;
  k?: number;
  pdfLines?: PdfLineSink;
  /** numéros des Viewbox de la planche (Sheet.moduleLabels) */
  moduleLabels?: Record<string, string>;
}) {
  const lw = data?.lw;
  const clipId = `clip-${vp.id}`;
  if (!lw || !vp.scale || thumbnail) {
    return (
      <g>
        <rect {...rectAttrs(rect)} fill={thumbnail ? '#f1f3f6' : '#fafbfc'} stroke="#c9ced8" strokeWidth={0.3} strokeDasharray={thumbnail ? undefined : '2 1.5'} />
        {!thumbnail && (
          <text x={num(rect.x + rect.w / 2)} y={num(rect.y + rect.h / 2)} fontSize={4} textAnchor="middle" fill="#8b94a7" fontFamily={FONT_SANS}>
            {data?.error ? `⚠ ${data.error}` : data?.busy ? 'Calcul de la vue…' : 'Vue non calculée'}
          </text>
        )}
      </g>
    );
  }
  const c = viewportCenter(vp, lw);
  const s = vp.scale;
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const tr = `translate(${num(cx)} ${num(cy)}) scale(${num(1 / s)} ${num(-1 / s)}) translate(${num(-c[0])} ${num(-c[1])})`;
  // export PDF : un repère par calque, les traits sont écrits par l'export (pas de chemin géant en mémoire)
  const paths = pdfLines
    ? lw.layers.map((l) => ({ key: l.key, d: l.polylines.some((pl) => pl.length >= 4) ? pdfLines.add(l.polylines) : '' }))
    : layerPaths(lw);
  const overlays = data?.overlays ?? [];
  const toPaper = viewportTransform(rect, s, c).toPaper;
  return (
    <g>
      <defs>
        <clipPath id={clipId}>
          <rect {...rectAttrs(rect)} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <g transform={tr} fill="none" strokeLinecap="round" strokeLinejoin="round">
          {(data?.paint || data?.paintPreview) && <PaintOutlines paint={data.paint} s={s} preview={data.paintPreview} pdfLines={pdfLines} />}
          {vp.overlays?.statusColors &&
            overlays.map((o) =>
              vp.overlays?.statusColors?.[o.moduleId] ? (
                <path key={`f${o.moduleId}`} d={polyD(o.outline)} fill={vp.overlays.statusColors[o.moduleId]} fillOpacity={0.35} stroke="none" data-dxf="VBX-STATUTS" />
              ) : null,
            )}
          {lw.fills?.map((f, i) => {
            let d = '';
            for (const r of f.rings) if (r.length >= 6) d += polyD(r);
            return d ? <path key={`cf${i}`} d={d} fill={f.color} fillRule="evenodd" stroke="none" data-dxf="VS-HACHURE" /> : null;
          })}
          {paths.map(({ key, d }) => {
            if (!d) return null;
            if (key === 'cut') return <path key={key} d={d} stroke="#000" strokeWidth={num((data?.cutLineMm ?? STROKE_MM.cut) * s)} data-dxf={dxfLayer(key)} />;
            if (key === 'ghost') return <path key={key} d={d} stroke={data?.ghostColor ?? GHOST_COLOR} strokeWidth={num(STROKE_MM.ghost * s)} data-dxf={dxfLayer(key)} />;
            if (key === 'cut-hatch') return <path key={key} d={d} stroke="#000" strokeWidth={num(STROKE_MM['cut-hatch'] * s)} strokeLinecap="butt" data-dxf={dxfLayer(key)} />;
            if (key.startsWith('category:')) {
              const color = categoryColors.get(key.slice(9)) ?? '#888';
              return <path key={key} d={d} stroke={color} strokeWidth={num(STROKE_MM.category * s)} strokeLinecap="butt" opacity={0.9} data-dxf={dxfLayer(key)} />;
            }
            if (key.startsWith('mark:')) return <path key={key} d={d} stroke={markColor(key, categoryColors)} strokeWidth={num(STROKE_MM.mark * s)} data-dxf={dxfLayer(key)} />;
            const w = STROKE_MM[key as 'silhouette' | 'visible' | 'fine' | 'hidden'] ?? 0.18;
            return <path key={key} d={d} stroke="#000" strokeWidth={num(w * s)} strokeDasharray={key === 'hidden' ? `${num(1.2 * s)} ${num(0.8 * s)}` : undefined} data-dxf={dxfLayer(key)} />;
          })}
          {vp.overlays?.moduleOutlines &&
            overlays.map((o) => <path key={`o${o.moduleId}`} d={polyD(o.outline)} stroke="#000" strokeWidth={num(0.18 * s)} strokeDasharray={`${num(3 * s)} ${num(1.5 * s)}`} data-dxf="VBX-CONTOURS-MODULES" />)}
          {vp.overlays?.calage &&
            data?.basis &&
            vp.overlays.calage.map((p) => {
              const pts = p.corners.map((c) => projectPoint(data.basis!, c));
              const outline = (
                <path
                  key={`p${p.id}`}
                  d={polyD(Float64Array.from([...pts.flatMap((q) => [q.x, q.y]), pts[0].x, pts[0].y]))}
                  fill={p.color}
                  fillOpacity={p.fillOpacity ?? 0.28}
                  stroke={p.color}
                  strokeWidth={num((p.dashed ? 0.4 : 0.3) * s)}
                  strokeDasharray={p.dashed ? `${num(3 * s)} ${num(1.2 * s)}` : undefined}
                  data-dxf="VBX-CALAGE"
                />
              );
              if (!p.joints?.length) return outline;
              // joints entre madriers : traits fins dans le sens de leur longueur
              const d = p.joints
                .map(([a, b]) => {
                  const [qa, qb] = [projectPoint(data.basis!, a), projectPoint(data.basis!, b)];
                  return `M${num(qa.x)} ${num(qa.y)}L${num(qb.x)} ${num(qb.y)}`;
                })
                .join('');
              return (
                <g key={`p${p.id}`}>
                  {outline}
                  <path d={d} fill="none" stroke={p.color} strokeWidth={num(0.13 * s)} data-dxf="VBX-CALAGE-MADRIERS" />
                </g>
              );
            })}
        </g>
        {data?.paint && <PaintTags paint={data.paint} s={s} k={k} toPaper={toPaper} rect={rect} />}
        {vp.overlays?.calage && data?.basis && <CalageLabels plates={vp.overlays.calage} basis={data.basis} toPaper={toPaper} />}
        {vp.overlays?.levels && data?.basis && <LevelMarks marks={vp.overlays.levels} basis={data.basis} toPaper={toPaper} />}
        {vp.overlays?.sectionMarks && data?.basis && <SectionMarks marks={vp.overlays.sectionMarks} basis={data.basis} toPaper={toPaper} />}
        {vp.overlays?.cutLevels && data?.basis && Math.abs(data.basis.up[1]) > 0.9 && <CutLevels levels={vp.overlays.cutLevels} basis={data.basis} toPaper={toPaper} rect={rect} />}
        {vp.overlays?.moduleNumbers &&
          numberLabels(overlays, moduleLabels).map((o) => {
            // plan de calage : centre du quart haut gauche de la Viewbox (les étiquettes des plaques sont au-dessus des
            // plaques, donc dans la moitié basse ou hors de la Viewbox), plus petit
            const calage = !!vp.overlays?.calage;
            let at = o.center;
            if (calage) {
              const ol = overlays.find((x) => x.moduleId === o.key.split('+')[0])?.outline;
              if (ol && ol.length >= 6) {
                const e1 = [ol[2] - ol[0], ol[3] - ol[1]];
                const e2 = [ol[4] - ol[2], ol[5] - ol[3]];
                let best: { x: number; y: number; px: number; py: number } | null = null;
                for (const a of [-1, 1])
                  for (const b of [-1, 1]) {
                    const q = { x: o.center.x + (a * e1[0] + b * e2[0]) / 4, y: o.center.y + (a * e1[1] + b * e2[1]) / 4 };
                    const pp = toPaper(q.x, q.y);
                    if (!best || pp.y < best.py - 0.5 || (Math.abs(pp.y - best.py) <= 0.5 && pp.x < best.px)) best = { ...q, px: pp.x, py: pp.y };
                  }
                if (best) at = { x: best.x, y: best.y };
              }
            }
            const p = toPaper(at.x, at.y);
            // plan de repérage des murs : numéros discrets (les repères W1… priment)
            const walls = !!vp.wallView;
            const size = calage ? Math.max(4, Math.min(9, o.minSize / s / 3.2)) : walls ? Math.max(3.5, Math.min(7, o.minSize / s / 4)) : Math.max(5, Math.min(40, o.minSize / s / 2.2));
            return (
              <text key={`n${o.key}`} data-dxf="VBX-NUMEROS" x={num(p.x)} y={num(p.y + size * 0.35)} fontSize={num(size)} textAnchor="middle" fontFamily={FONT_SERIF} fontWeight={700} fill={walls ? '#a59aa7' : '#1a021d'}>
                {o.label}
              </text>
            );
          })}
        {vp.overlays?.units &&
          !vp.overlays.hideUnits &&
          unitFrames(overlays, vp.overlays.units, toPaper).map((u, i) => (
            <g key={`u${i}`} data-dxf="VBX-UNITES">
              <rect {...rectAttrs(u.rect)} fill="none" stroke="#1a021d" strokeWidth={0.35} strokeDasharray="8 1.5 1.5 1.5" />
              <text x={num(u.rect.x)} y={num(u.rect.y + u.rect.h + UNIT_FRAME.textGap + UNIT_FRAME.text)} fontSize={UNIT_FRAME.text} fontFamily={FONT_SERIF} fontWeight={700} fill="#1a021d">
                {u.name}
              </text>
            </g>
          ))}
      </g>
    </g>
  );
}

/** Étiquettes des plaques de calage (mm papier) : nom du groupe, plaque, réaction, sur fond blanc. */
function CalageLabels({ plates, basis, toPaper }: { plates: NonNullable<NonNullable<ViewportItem['overlays']>['calage']>; basis: ViewBasis; toPaper: (x: number, y: number) => PointMm }) {
  const size = 2.1;
  const w = (t: string, sz: number) => t.length * sz * 0.52;
  return (
    <g fontFamily={FONT_SANS} data-dxf="VBX-CALAGE">
      {plates.filter((p) => !p.noLabel).map((p) => {
        const a = projectPoint(basis, p.at);
        const c = toPaper(a.x, a.y);
        const ys = p.corners.map((q) => toPaper(projectPoint(basis, q).x, projectPoint(basis, q).y).y);
        const top = Math.min(...ys) - 1.2;
        // étiquette centrée (zone de dalle) : sans le repère, le texte en tête dans la couleur de la zone
        const lines: Array<{ t: string; sz: number; bold?: boolean }> = [
          ...(p.labelCenter ? [] : [{ t: p.id, sz: size * 1.15, bold: true }]),
          { t: p.label, sz: size, ...(p.labelCenter ? { bold: true } : {}) },
          ...(p.sub ? [{ t: p.sub, sz: size * 0.9 }] : []),
        ];
        const total = lines.reduce((s2, l) => s2 + l.sz * 1.2, 0);
        let y = p.labelCenter ? c.y - total / 2 : top - total;
        return (
          <g key={`l${p.id}`}>
            {lines.map((l, i) => {
              y += l.sz * 1.2;
              return (
                <g key={i}>
                  <rect x={num(c.x - w(l.t, l.sz) / 2 - 0.4)} y={num(y - l.sz * 0.95)} width={num(w(l.t, l.sz) + 0.8)} height={num(l.sz * 1.2)} fill="#ffffff" fillOpacity={0.85} />
                  <text x={num(c.x)} y={num(y)} fontSize={num(l.sz)} textAnchor="middle" fontFamily={FONT_SANS} fontWeight={l.bold ? 700 : undefined} fill={i === 0 ? p.color : '#111827'}>
                    {l.t}
                  </text>
                </g>
              );
            })}
          </g>
        );
      })}
    </g>
  );
}

/**
 * Repères des niveaux du sol relevés (mm papier) : ▽ dont la pointe est sur le pied, valeur en mm et rehausse ↑ à côté,
 * sur fond blanc ; des pieds voisins (vérins sous une même plaque) écartent leurs étiquettes vers l'extérieur du groupe.
 */
function LevelMarks({ marks, basis, toPaper }: { marks: NonNullable<NonNullable<ViewportItem['overlays']>['levels']>; basis: ViewBasis; toPaper: (x: number, y: number) => PointMm }) {
  const size = 2.0;
  const t = 1.3;
  const w = (s: string, sz: number) => s.length * sz * 0.55;
  const pts = marks.map((m) => {
    const a = projectPoint(basis, m.at);
    return toPaper(a.x, a.y);
  });
  return (
    <g fontFamily={FONT_SANS} data-dxf="VBX-NIVEAUX">
      {marks.map((m, i) => {
        const p = pts[i];
        const near = pts.filter((q) => Math.hypot(q.x - p.x, q.y - p.y) < 9);
        const gx = near.reduce((a, q) => a + q.x, 0) / near.length;
        const gy = near.reduce((a, q) => a + q.y, 0) / near.length;
        const sx = near.length > 1 && Math.abs(p.x - gx) > 0.05 ? Math.sign(p.x - gx) : 1;
        const sy = near.length > 1 && Math.abs(p.y - gy) > 0.05 ? Math.sign(p.y - gy) : 1;
        const anchor = sx < 0 ? 'end' : 'start';
        const tx = p.x + sx * (t + 0.6);
        const ty = sy < 0 ? p.y - t - 0.4 - (m.sub ? size * 0.95 : 0) : p.y + size * 0.35;
        const lines = [{ s: m.text, sz: size, bold: true }, ...(m.sub ? [{ s: m.sub, sz: size * 0.85, bold: false }] : [])];
        return (
          <g key={`lv${m.id}`}>
            <path d={`M${num(p.x)} ${num(p.y)}L${num(p.x - t * 0.6)} ${num(p.y - t)}L${num(p.x + t * 0.6)} ${num(p.y - t)}Z`} fill="#ffffff" stroke={m.color} strokeWidth={0.25} />
            {lines.map((l, k) => {
              const y = ty + k * size * 0.95;
              const lw = w(l.s, l.sz);
              return (
                <g key={k}>
                  <rect x={num(anchor === 'end' ? tx - lw - 0.3 : tx - 0.3)} y={num(y - l.sz * 0.85)} width={num(lw + 0.6)} height={num(l.sz * 1.05)} fill="#ffffff" fillOpacity={0.85} />
                  <text x={num(tx)} y={num(y)} fontSize={num(l.sz)} textAnchor={anchor} fontFamily={FONT_SANS} fontWeight={l.bold ? 700 : undefined} fill={m.color}>
                    {l.s}
                  </text>
                </g>
              );
            })}
          </g>
        );
      })}
    </g>
  );
}

/**
 * Repères de coupe (A–A) sur une vue en plan : trait mixte fin, extrémités épaisses, flèches dans le sens du regard,
 * lettres. Calque de décoration (les traits de la vue ne changent pas).
 */
function SectionMarks({ marks, basis, toPaper }: { marks: NonNullable<NonNullable<ViewportItem['overlays']>['sectionMarks']>; basis: ViewBasis; toPaper: (x: number, y: number) => PointMm }) {
  return (
    <g data-dxf="VS-REPERES" fontFamily={FONT_SERIF}>
      {marks.map((m, i) => {
        const pa = projectPoint(basis, m.a);
        const pb = projectPoint(basis, m.b);
        const a = toPaper(pa.x, pa.y);
        const b = toPaper(pb.x, pb.y);
        const L = Math.hypot(b.x - a.x, b.y - a.y);
        if (L < 1) return null;
        const ux = (b.x - a.x) / L;
        const uy = (b.y - a.y) / L;
        // sens du regard sur le papier (y du dessin vers le haut, y papier vers le bas)
        let lx = projectPoint(basis, m.look).x;
        let ly = -projectPoint(basis, m.look).y;
        const ll = Math.hypot(lx, ly) || 1;
        lx /= ll;
        ly /= ll;
        const ends = [
          { p: a, d: -1 },
          { p: b, d: 1 },
        ];
        const tick = 6;
        const arrow = 5;
        return (
          <g key={`sm${i}`}>
            <path d={`M${num(a.x)} ${num(a.y)}L${num(b.x)} ${num(b.y)}`} stroke="#000" strokeWidth={0.25} strokeDasharray="6 1.2 1.2 1.2" fill="none" />
            {ends.map(({ p, d }, k) => {
              const q = { x: p.x + d * ux * tick, y: p.y + d * uy * tick };
              const tip = { x: q.x + lx * arrow, y: q.y + ly * arrow };
              const left = { x: tip.x - lx * 2.2 - ux * 1.1, y: tip.y - ly * 2.2 - uy * 1.1 };
              const right = { x: tip.x - lx * 2.2 + ux * 1.1, y: tip.y - ly * 2.2 + uy * 1.1 };
              return (
                <g key={k}>
                  <path d={`M${num(p.x)} ${num(p.y)}L${num(q.x)} ${num(q.y)}`} stroke="#000" strokeWidth={0.7} fill="none" />
                  <path d={`M${num(q.x)} ${num(q.y)}L${num(tip.x)} ${num(tip.y)}`} stroke="#000" strokeWidth={0.35} fill="none" />
                  <path d={`M${num(tip.x)} ${num(tip.y)}L${num(left.x)} ${num(left.y)}L${num(right.x)} ${num(right.y)}Z`} fill="#000" stroke="none" />
                  <text x={num(q.x + d * ux * 2.5 - lx * 1.5)} y={num(q.y + d * uy * 2.5 - ly * 1.5 + 2)} fontSize={6} fontWeight={700} textAnchor="middle" fill="#000">
                    {m.label}
                  </text>
                </g>
              );
            })}
          </g>
        );
      })}
    </g>
  );
}

/** Niveau des coupes horizontales sur une élévation : trait mixte sur la largeur de la vue, triangle et cote « +2 550 ». */
function CutLevels({ levels, basis, toPaper, rect }: { levels: NonNullable<NonNullable<ViewportItem['overlays']>['cutLevels']>; basis: ViewBasis; toPaper: (x: number, y: number) => PointMm; rect: RectMm }) {
  return (
    <g data-dxf="VS-REPERES" fontFamily={FONT_SANS}>
      {levels.map((l, i) => {
        const p = toPaper(0, basis.up[1] * l.y);
        if (p.y < rect.y || p.y > rect.y + rect.h) return null;
        const x = rect.x + rect.w - 18;
        return (
          <g key={`cl${i}`}>
            <path d={`M${num(rect.x)} ${num(p.y)}L${num(rect.x + rect.w)} ${num(p.y)}`} stroke="#000" strokeWidth={0.18} strokeDasharray="5 1 1 1" fill="none" />
            <path d={`M${num(x)} ${num(p.y)}L${num(x - 1.4)} ${num(p.y - 2.2)}L${num(x + 1.4)} ${num(p.y - 2.2)}Z`} fill="#fff" stroke="#000" strokeWidth={0.25} />
            <text x={num(x + 2.2)} y={num(p.y - 0.8)} fontSize={2.5} fill="#000">
              {l.text}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function polyD(pl: Float64Array): string {
  let d = `M${num(pl[0])} ${num(pl[1])}`;
  for (let i = 2; i < pl.length; i += 2) d += `L${num(pl[i])} ${num(pl[i + 1])}`;
  return d + 'Z';
}

/** Titre d'une vue spéciale : « Vue de dessous — toiture, sans plafond tendu — 1:50 » + orientation dite en dessous. */
function CustomTitle({ item, size }: { item: ViewportItem; size: number }) {
  const sub = item.custom?.subtitle;
  const text = item.custom?.scaleInTitle && item.scale > 0 ? `${item.label} — ${scaleLabel(item.scale)}` : item.label!;
  const pos = item.labelPos ?? { x: item.rect.x, y: item.rect.y - size * (sub ? 1.75 : 1.3) };
  return (
    <>
      <ViewTitle text={text} pos={pos} size={size} />
      {sub && (
        <g data-dxf="VS-TEXTE">
          <T x={pos.x} top={pos.y + size * 1.02} size={size * 0.42} sans>
            {sub}
          </T>
        </g>
      )}
    </>
  );
}

function ViewTitle({ text, pos, size }: { text: string; pos: PointMm; size: number }) {
  return (
    <g data-dxf="VBX-TITRES">
      <T x={pos.x} top={pos.y} size={size}>
        {text}
      </T>
    </g>
  );
}

/** Calque DXF d'un jeu de traits de vue. */
function dxfLayer(key: string): string {
  if (key.startsWith('category:')) return `VBX-CATEGORIE-${key.slice(9)}`;
  if (key.startsWith('mark:')) return key === 'mark:CROSS' ? 'VBX-REPERE-MURS' : `VBX-REPERE-${key.slice(5)}`;
  if (key === 'cut') return 'VS-COUPE';
  if (key === 'cut-hatch') return 'VS-HACHURE';
  if (key === 'ghost') return 'VS-FANTOME';
  return { silhouette: 'VBX-VUE-SILHOUETTE', visible: 'VBX-VUE-VISIBLE', fine: 'VBX-VUE-FIN', hidden: 'VBX-VUE-CACHE' }[key] ?? `VBX-VUE-${key}`;
}

/** Calque DXF par type d'élément (export DXF : attribut data-dxf, data-vp = fenêtre de vue suivie). */
const ITEM_DXF_LAYER: Record<SheetItem['type'], string> = {
  viewport: 'VBX-VUES',
  image3d: 'VBX-IMAGES-3D',
  label: 'VBX-ANNOTATIONS',
  dimension: 'VBX-COTES',
  text: 'VBX-TEXTES',
  shape: 'VBX-FORMES',
  detail: 'VBX-DETAILS',
  logo: 'VBX-LOGOS',
  symbol: 'VBX-SYMBOLES',
  symbolLegend: 'VBX-SYMB-LEGENDE',
  paintLegend: 'VBX-PEINTURE-LEGENDE',
};

function itemViewport(item: SheetItem): string | undefined {
  if (item.type === 'viewport') return item.id;
  if (item.type === 'dimension') return item.viewportId;
  if (item.type === 'label' && item.viewportId && item.anchor3d) return item.viewportId;
  if (item.type === 'symbol' && item.viewportId && item.model) return item.viewportId;
  return undefined;
}

// ─── symboles d'équipement ───
/** Vue qui porte un symbole (si elle est sur la planche). */
function symbolViewport(it: SymbolItem, sheet: Sheet): ViewportItem | undefined {
  return it.viewportId ? (sheet.items.find((i) => i.id === it.viewportId && i.type === 'viewport') as ViewportItem | undefined) : undefined;
}

/** Position papier d'un symbole : suit le point du dessin de sa vue, sinon sa position sur la planche. */
export function symbolAnchor(it: SymbolItem, sheet: Sheet, viewData: (vp: ViewportItem) => ViewportData | undefined): PointMm {
  let p = it.at;
  const vp = symbolViewport(it, sheet);
  if (vp && it.model && vp.scale) {
    const data = viewData(vp);
    if (vp.center || data?.lw) p = viewportTransform(vp.rect, vp.scale, viewportCenter(vp, data?.lw)).toPaper(it.model[0], it.model[1]);
  }
  return it.nudge ? { x: p.x + it.nudge.x, y: p.y + it.nudge.y } : p;
}

/** Échelle qui donne la longueur papier d'un symbole linéaire (celle de sa vue, sinon 1:50). */
export function symbolScale(it: SymbolItem, sheet: Sheet): number {
  return symbolViewport(it, sheet)?.scale || 50;
}

const symbolSize = (it: SymbolItem, k: number) => it.size ?? SYMBOL_SIZE * k;
const noteSize = (k: number) => 2.2 * k;
const noteLines = (it: SymbolItem, lang: 'fr' | 'en' | 'de' = 'fr') => [it.note, it.heightMm ? heightText(it.heightMm, lang) : ''].filter((x): x is string => !!x);

/** Demi-longueur papier d'un symbole linéaire (0 sinon). */
function linearHalf(it: SymbolItem, def: SymbolDef | undefined, scale: number): number {
  return def?.linear ? (it.length ?? def.length ?? 1000) / scale / 2 : 0;
}

/** Rectangle englobant (mm papier) d'un symbole posé en `pos`, texte compris. */
export function symbolBounds(it: SymbolItem, pos: PointMm, k: number, scale: number): RectMm {
  const def = SYMBOL_BY_KEY.get(it.symbol);
  const size = symbolSize(it, k);
  const half = linearHalf(it, def, scale);
  let r: RectMm;
  if (half) {
    const a = ((it.rotation ?? 0) * Math.PI) / 180;
    const ex = Math.abs(Math.cos(a)) * half + size * 0.25;
    const ey = Math.abs(Math.sin(a)) * half + size * 0.25;
    r = { x: pos.x - ex, y: pos.y - ey, w: 2 * ex, h: 2 * ey };
  } else r = { x: pos.x - size / 2, y: pos.y - size / 2, w: size, h: size };
  const lines = noteLines(it);
  if (lines.length) {
    const ns = noteSize(k);
    const w = Math.max(...lines.map((l) => l.length)) * ns * 0.56;
    const tx = half ? pos.x - w / 2 : pos.x + size * 0.6;
    const ty = half ? r.y - lines.length * ns * 1.15 : pos.y - ns * 0.5;
    const x0 = Math.min(r.x, tx);
    const y0 = Math.min(r.y, ty);
    r = { x: x0, y: y0, w: Math.max(r.x + r.w, tx + w) - x0, h: Math.max(r.y + r.h, ty + lines.length * ns * 1.15) - y0 };
  }
  return r;
}

/** Dessin d'un symbole (taille `size` mm papier, centré sur 0, avant rotation) ; `half` = demi-longueur des linéaires. */
function SymbolGlyph({ def, size, color, k, half, rotation }: { def: SymbolDef; size: number; color: string; k: number; half: number; rotation: number }) {
  const sw = SYMBOL_STROKE * k;
  if (def.linear) {
    const sh = linearShape(def.key, 2 * half, size);
    return (
      <g transform={rotation ? `rotate(${num(rotation)})` : undefined} fill="none" stroke={color} strokeWidth={num(def.key === 'reglette' ? sw * 1.4 : sw)} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={sh.dash}>
        {sh.strokes.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
    );
  }
  const u = size / 10;
  return (
    <g transform={`${rotation ? `rotate(${num(rotation)}) ` : ''}scale(${num(u)})`}>
      <g fill="none" stroke={color} strokeWidth={num(sw / u)} strokeLinecap="round" strokeLinejoin="round">
        {def.strokes.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
      {def.fills?.map((d, i) => <path key={`f${i}`} d={d} fill={color} stroke="none" />)}
      {def.texts?.map((t, i) => (
        <text key={`t${i}`} x={t.x} y={t.y} fontSize={t.size} fontFamily={FONT_SANS} fontWeight={t.bold ? 700 : 400} textAnchor="middle" fill={color}>
          {t.t}
        </text>
      ))}
    </g>
  );
}

function SymbolView({ it, pos, k, scale }: { it: SymbolItem; pos: PointMm; k: number; scale: number }) {
  const def = SYMBOL_BY_KEY.get(it.symbol);
  const size = symbolSize(it, k);
  if (!def) return <rect x={num(pos.x - size / 2)} y={num(pos.y - size / 2)} width={num(size)} height={num(size)} fill="none" stroke="#c2410c" strokeWidth={0.3} />;
  const color = it.color ?? symbolColor(def);
  const half = linearHalf(it, def, scale);
  const lines = noteLines(it);
  const ns = noteSize(k);
  const b = half ? symbolBounds({ ...it, note: undefined, heightMm: undefined }, pos, k, scale) : null;
  return (
    <g>
      <g transform={`translate(${num(pos.x)} ${num(pos.y)})`}>
        <SymbolGlyph def={def} size={size} color={color} k={k} half={half} rotation={it.rotation ?? 0} />
      </g>
      {lines.map((l, i) => (
        <text
          key={i}
          x={num(half ? pos.x : pos.x + size * 0.6)}
          y={num(half ? b!.y - (lines.length - 1 - i) * ns * 1.15 - ns * 0.3 : pos.y + ns * 0.35 + i * ns * 1.15)}
          fontSize={num(ns)}
          fontFamily={FONT_SANS}
          textAnchor={half ? 'middle' : 'start'}
          fill={color}
        >
          {l}
        </text>
      ))}
    </g>
  );
}

/** Icône d'un symbole (palette, propriétés) : SVG autonome de `px` pixels. */
export function SymbolIcon({ symbol, px = 28 }: { symbol: string; px?: number }) {
  const def = SYMBOL_BY_KEY.get(symbol);
  if (!def) return null;
  return (
    <svg width={px} height={px} viewBox="-6 -6 12 12" aria-hidden>
      <SymbolGlyph def={def} size={10} color={symbolColor(def)} k={2} half={def.linear ? 5 : 0} rotation={0} />
    </svg>
  );
}

/** Légende des symboles de la planche : symbole, désignation, nombre posé. */
function SymbolLegendView({ it, sheet, k }: { it: SymbolLegendItem; sheet: Sheet; k: number }) {
  const rows = symbolCounts(sheet.items.filter((i): i is SymbolItem => i.type === 'symbol').map((i) => i.symbol));
  const r = it.rect;
  const pad = 2 * k;
  const titleSize = 3 * k;
  const head = titleSize * 1.9;
  const rowH = rows.length ? Math.min(7 * k, (r.h - head - pad) / rows.length) : 7 * k;
  const text = Math.min(2.6 * k, rowH * 0.42);
  const glyph = Math.min(5 * k, rowH * 0.8);
  return (
    <g>
      <rect {...rectAttrs(r)} fill="#fff" stroke="#000" strokeWidth={num(0.18 * k)} />
      <text x={num(r.x + pad)} y={num(r.y + pad + titleSize * 0.8)} fontSize={num(titleSize)} fontFamily={FONT_SANS} fontWeight={700}>
        {it.title || SYMBOL_LEGEND_TITLE[it.lang]}
      </text>
      {!rows.length && (
        <text x={num(r.x + pad)} y={num(r.y + head + text * 1.4)} fontSize={num(text)} fontFamily={FONT_SANS} fill="#6b7280">
          {it.lang === 'fr' ? 'Aucun symbole sur la planche' : it.lang === 'de' ? 'Keine Symbole auf dem Blatt' : 'No symbol on this sheet'}
        </text>
      )}
      {rows.map(({ def, count }, i) => {
        const cy = r.y + head + (i + 0.5) * rowH;
        const cx = r.x + pad + 4 * k;
        const color = symbolColor(def);
        return (
          <g key={def.key}>
            <g transform={`translate(${num(cx)} ${num(cy)})`}>
              <SymbolGlyph def={def} size={glyph} color={color} k={k} half={def.linear ? 3.5 * k : 0} rotation={0} />
            </g>
            <text x={num(r.x + pad + 10 * k)} y={num(cy + text * 0.35)} fontSize={num(text)} fontFamily={FONT_SANS}>
              {def.label[it.lang]}
            </text>
            {it.counts && (
              <text x={num(r.x + r.w - pad)} y={num(cy + text * 0.35)} fontSize={num(text)} fontFamily={FONT_SANS} textAnchor="end">
                {`× ${count}`}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}

/** Calque DXF d'un symbole : un par corps d'état (VBX-SYMB-PRISES…). */
function symbolDxfLayer(it: SymbolItem): string {
  const def = SYMBOL_BY_KEY.get(it.symbol);
  return def ? familyOf(def.family).dxf : 'VBX-SYMBOLES';
}

/** Position papier de l'ancre d'un repère (suit la vue si le repère est ancré sur un point 3D). */
export function labelAnchor(label: LabelItem, sheet: Sheet, viewData: (vp: ViewportItem) => ViewportData | undefined): PointMm | null {
  if (label.viewportId && label.anchor3d) {
    const vp = sheet.items.find((i) => i.id === label.viewportId) as ViewportItem | undefined;
    const data = vp && viewData(vp);
    if (vp && data?.basis && vp.scale) {
      const p = projectPoint(data.basis, label.anchor3d);
      return viewportTransform(vp.rect, vp.scale, viewportCenter(vp, data.lw)).toPaper(p.x, p.y);
    }
  }
  return label.anchorPaper ?? null;
}

/** Points d'une cote sur la planche (et dans le dessin) : projection de ses ancrages 3D par sa fenêtre de vue. */
export function dimensionInput(dim: DimensionItem, sheet: Sheet, viewData: (vp: ViewportItem) => ViewportData | undefined): DimInput | null {
  const vp = sheet.items.find((i) => i.id === dim.viewportId) as ViewportItem | undefined;
  const data = vp && viewData(vp);
  if (!vp || !data?.basis || !vp.scale) return null;
  const tr = viewportTransform(vp.rect, vp.scale, viewportCenter(vp, data.lw));
  const model = dim.anchors3d.map((a) => {
    const p = projectPoint(data.basis!, a);
    return [p.x, p.y] as [number, number];
  });
  return { orient: dim.orient, paper: model.map(([x, y]) => tr.toPaper(x, y)), model, offsetMm: dim.offsetMm, textOverride: dim.textOverride, ends: dim.ends };
}

function DimensionView({ input }: { input: DimInput }) {
  const g = dimGeometry(input);
  return (
    <g>
      <g stroke="#000" strokeWidth={DIM.line} strokeLinecap="butt">
        {g.lines.map((l, i) => (
          <line key={i} x1={num(l[0])} y1={num(l[1])} x2={num(l[2])} y2={num(l[3])} />
        ))}
      </g>
      <g stroke="#000" strokeWidth={0.3} strokeLinecap="butt">
        {g.ticks.map((l, i) => (
          <line key={i} x1={num(l[0])} y1={num(l[1])} x2={num(l[2])} y2={num(l[3])} />
        ))}
      </g>
      {g.arrows.map((a, i) => (
        <path key={i} d="M0 0 L-2.2 -0.6 L-2.2 0.6 Z" fill="#000" transform={`translate(${num(a.x)} ${num(a.y)}) rotate(${num(a.angle)})`} />
      ))}
      {g.texts.map((t, i) => (
        <text
          key={i}
          x={num(t.x)}
          y={num(t.y)}
          fontSize={DIM.text}
          fontFamily={FONT_SERIF}
          fontStyle={t.override ? 'italic' : undefined}
          textAnchor="middle"
          transform={t.rotate ? `rotate(${num(t.rotate)} ${num(t.x)} ${num(t.y)})` : undefined}
        >
          {t.text}
          {t.override && <tspan fill="#c2410c"> ✱</tspan>}
        </text>
      ))}
    </g>
  );
}

function BalloonView({ label, anchor, k }: { label: LabelItem; anchor: PointMm | null; k: number }) {
  const r = BALLOON_R * k;
  const { x, y } = label.textPos;
  const size = Math.min(3.2 * k, (2 * r * 0.82) / Math.max(1, label.text.length * 0.55));
  // ligne d'attache : de l'ancre au bord du cercle
  let edge: PointMm | null = null;
  if (anchor) {
    const d = Math.hypot(anchor.x - x, anchor.y - y);
    if (d > r) edge = { x: x + ((anchor.x - x) * r) / d, y: y + ((anchor.y - y) * r) / d };
  }
  return (
    <g>
      {anchor && edge && (
        <>
          <line x1={num(anchor.x)} y1={num(anchor.y)} x2={num(edge.x)} y2={num(edge.y)} stroke="#000" strokeWidth={num(0.18 * k)} />
          <circle cx={num(anchor.x)} cy={num(anchor.y)} r={num(0.45 * k)} fill="#000" />
        </>
      )}
      <circle cx={num(x)} cy={num(y)} r={num(r)} fill="#fff" stroke="#000" strokeWidth={num(0.25 * k)} />
      <text x={num(x)} y={num(y + size * 0.36)} fontSize={num(size)} fontFamily={FONT_SANS} fontWeight={700} textAnchor="middle">
        {label.text}
      </text>
    </g>
  );
}

function LabelView({ label, anchor, k }: { label: LabelItem; anchor: PointMm | null; k: number }) {
  if (label.balloon) return <BalloonView label={label} anchor={anchor} k={k} />;
  const size = (label.style === 'bold' ? 4.2 : 3.6) * k;
  const width = label.text.length * size * 0.52;
  // la ligne d'attache arrive sur le bord du texte le plus proche de l'ancre
  const tx = label.textPos.x;
  const ty = label.textPos.y;
  const endX = anchor && anchor.x > tx + width / 2 ? tx + width : tx;
  const endY = ty - size * 0.3;
  return (
    <g>
      {anchor && (
        <>
          <line x1={num(anchor.x)} y1={num(anchor.y)} x2={num(endX)} y2={num(endY)} stroke="#000" strokeWidth={num(0.18 * k)} />
          <circle cx={num(anchor.x)} cy={num(anchor.y)} r={num(0.5 * k)} fill="#000" />
        </>
      )}
      <text x={num(tx)} y={num(ty)} fontSize={num(size)} fontFamily={FONT_SERIF} fontWeight={label.style === 'bold' ? 700 : 400}>
        {label.text}
      </text>
    </g>
  );
}

/** Rectangle englobant (mm papier) d'un élément, pour la sélection et l'accroche. */
export function itemBounds(item: SheetItem, anchor?: PointMm | null, k = 1, dimBox?: RectMm | null): RectMm {
  if (item.type === 'dimension' || item.type === 'symbol') return dimBox ?? { x: 0, y: 0, w: 0, h: 0 };
  if (item.type !== 'label') return item.rect;
  const size = (item.style === 'bold' ? 4.2 : 3.6) * k;
  const w = Math.max(4, item.text.length * size * 0.52);
  const br = BALLOON_R * k;
  let r = item.balloon ? { x: item.textPos.x - br, y: item.textPos.y - br, w: 2 * br, h: 2 * br } : { x: item.textPos.x, y: item.textPos.y - size, w, h: size * 1.25 };
  if (anchor) {
    const x0 = Math.min(r.x, anchor.x);
    const y0 = Math.min(r.y, anchor.y);
    r = { x: x0, y: y0, w: Math.max(r.x + r.w, anchor.x) - x0, h: Math.max(r.y + r.h, anchor.y) - y0 };
  }
  return r;
}

function applyPreview(item: SheetItem, p?: RectMm | { dx: number; dy: number }): SheetItem {
  if (!p) return item;
  if (item.type === 'dimension') return 'dx' in p ? { ...item, offsetMm: dimOffsetAfterDrag(item, p.dx, p.dy) } : item;
  if (item.type === 'symbol') return 'dx' in p ? { ...item, nudge: { x: p.dx, y: p.dy } } : item;
  if ('dx' in p) {
    if (item.type === 'label')
      return { ...item, textPos: { x: item.textPos.x + p.dx, y: item.textPos.y + p.dy }, anchorPaper: item.anchorPaper && { x: item.anchorPaper.x + p.dx, y: item.anchorPaper.y + p.dy } };
    const moved = { ...item, rect: { ...item.rect, x: item.rect.x + p.dx, y: item.rect.y + p.dy } } as SheetItem;
    if ('labelPos' in moved && moved.labelPos) (moved as ViewportItem).labelPos = { x: moved.labelPos.x + p.dx, y: moved.labelPos.y + p.dy };
    return moved;
  }
  return item.type === 'label' ? item : ({ ...item, rect: p } as SheetItem);
}

/** Rectangle englobant (mm papier) de n'importe quel élément de la planche (repères et cotes suivent leur vue). */
export function itemBox(item: SheetItem, sheet: Sheet, viewData: (vp: ViewportItem) => ViewportData | undefined, k = 1): RectMm {
  if (item.type === 'symbol') return symbolBounds(item, symbolAnchor(item, sheet, viewData), k, symbolScale(item, sheet));
  if (item.type === 'label') return itemBounds(item, labelAnchor(item, sheet, viewData), k);
  if (item.type === 'dimension') {
    const input = dimensionInput(item, sheet, viewData);
    return itemBounds(item, null, k, input ? dimGeometry(input).box : null);
  }
  return item.rect;
}

const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
export type Handle = (typeof HANDLES)[number];

export const SheetSvg = memo(function SheetSvg(props: SheetSvgProps) {
  const { sheet, titleBlock, notes, legend, viewData, thumbnail, editing } = props;
  const paper = PAPER_MM[sheet.paper];
  const k = templateScale(sheet.paper);
  const categoryColors = new Map(legend.map((e) => [e.key, e.color]));
  /** couleurs visibles sur les vues de la planche (légende de la peinture) */
  const paintUsed = () => new Set(sheet.items.flatMap((i) => (i.type === 'viewport' ? (viewData(i)?.paint?.regions ?? []).map((r) => r.colorId) : [])));
  const titleSize = VIEW_TITLE_SIZE * k;
  const hidden = editing?.hidden ?? {};
  const items = [...sheet.items, ...(editing?.draft ?? [])].map((i) => applyPreview(i, editing?.preview?.get(i.id)));
  const previewSheet = editing?.preview?.size ? { ...sheet, items } : sheet;
  const selected = new Set(editing?.selection ?? []);

  const renderItem = (item: SheetItem) => {
    const isAnnotation = item.type === 'label' || item.type === 'text' || item.type === 'symbol' || item.type === 'symbolLegend';
    const isDim = item.type === 'dimension';
    if ((isAnnotation && hidden.annotations) || (isDim && hidden.dims) || (!isAnnotation && !isDim && hidden.drawing)) return null;
    const down = editing?.onItemDown ? (e: ReactPointerEvent) => editing.onItemDown!(e, item) : undefined;
    let body: ReactNode = null;
    switch (item.type) {
      case 'viewport': {
        const data = viewData(item);
        body = (
          <>
            <ViewportContent vp={item} data={data} rect={item.rect} thumbnail={thumbnail} categoryColors={categoryColors} k={k} pdfLines={props.pdfLines} moduleLabels={sheet.moduleLabels} />
            {item.showLabel && item.label && !item.custom && (
              <ViewTitle text={item.label} pos={item.labelPos ?? { x: item.rect.x, y: item.rect.y - titleSize * 1.3 }} size={item.labelSize ?? titleSize} />
            )}
            {item.showLabel && item.label && item.custom && <CustomTitle item={item} size={item.labelSize ?? titleSize} />}
            {editing && data?.stale && (
              <text x={num(item.rect.x + item.rect.w - 1)} y={num(item.rect.y + 4)} fontSize={3} textAnchor="end" fill="#c2410c" fontFamily={FONT_SANS}>
                ⚠ vue obsolète : Recalculer
              </text>
            )}
            {editing && item.scale > 0 && (
              <text x={num(item.rect.x + item.rect.w - 1)} y={num(item.rect.y + item.rect.h - 1.2)} fontSize={2.6} textAnchor="end" fill="#9aa3b5" fontFamily={FONT_SANS}>
                {scaleLabel(item.scale)}
              </text>
            )}
          </>
        );
        break;
      }
      case 'image3d': {
        const it = item as Image3dItem;
        body = (
          <>
            {it.url ? (
              <image href={props.imageSrc ? props.imageSrc(it.url) : it.url} {...rectAttrs(it.rect)} preserveAspectRatio="xMidYMid meet" />
            ) : (
              <g>
                <rect {...rectAttrs(it.rect)} fill="#f1f3f6" stroke="#c9ced8" strokeWidth={0.3} />
                {!thumbnail && (
                  <text x={num(it.rect.x + it.rect.w / 2)} y={num(it.rect.y + it.rect.h / 2)} fontSize={4} textAnchor="middle" fill="#8b94a7" fontFamily={FONT_SANS}>
                    {it.pendingCapture ? 'Image 3D : rendue à la prochaine ouverture du jeu sur ordinateur' : 'Image 3D en préparation…'}
                  </text>
                )}
              </g>
            )}
            {it.showLabel && it.label && <ViewTitle text={it.label} pos={it.labelPos ?? { x: it.rect.x, y: it.rect.y - titleSize * 1.3 }} size={it.labelSize ?? titleSize} />}
          </>
        );
        break;
      }
      case 'label':
        body = <LabelView label={item} anchor={labelAnchor(item, previewSheet, viewData)} k={k} />;
        break;
      case 'dimension': {
        const input = dimensionInput(item, previewSheet, viewData);
        body = input ? <DimensionView input={input} /> : null;
        break;
      }
      case 'text': {
        const t = item as TextItem;
        const size = t.size;
        const x = t.align === 'center' ? t.rect.x + t.rect.w / 2 : t.align === 'right' ? t.rect.x + t.rect.w : t.rect.x;
        body = (
          <g>
            {wrapText(t.text, t.rect.w, size).map((l, i) => (
              <T key={i} x={x} top={t.rect.y + i * size * 1.2} size={size} bold={t.bold} sans={t.font === 'sans'} anchor={t.align === 'center' ? 'middle' : t.align === 'right' ? 'end' : 'start'}>
                {l}
              </T>
            ))}
          </g>
        );
        break;
      }
      case 'shape':
        body =
          item.shape === 'line' ? (
            <line x1={num(item.rect.x)} y1={num(item.rect.y)} x2={num(item.rect.x + item.rect.w)} y2={num(item.rect.y + item.rect.h)} stroke={item.stroke ?? '#000'} strokeWidth={num(item.strokeMm)} />
          ) : (
            <rect {...rectAttrs(item.rect)} fill={item.fill ?? 'none'} stroke={item.stroke ?? '#000'} strokeWidth={num(item.strokeMm)} />
          );
        break;
      case 'detail': {
        const it = item as DetailItem;
        const dt = DETAILS[it.detail];
        if (!dt) {
          body = <rect {...rectAttrs(it.rect)} fill="#f1f3f6" stroke="#c9ced8" strokeWidth={0.3} />;
          break;
        }
        const f = detailFit(dt, it.rect);
        body = (
          <>
            <g transform={`translate(${num(f.x)} ${num(f.y)}) scale(${num(f.k)})`} strokeLinecap="round" strokeLinejoin="round">
              {dt.strokes.map((st, i) => (
                <path key={i} d={st.d} fill="none" stroke="#000" strokeWidth={num(st.widthMm / f.k)} />
              ))}
              <path d={dt.fill} fill="#000" stroke="none" />
              {!thumbnail &&
                dt.texts.map((t, i) => (
                  <text key={i} x={t.x} y={t.y} fontSize={t.size} fontFamily={FONT_SANS} fill="#000" transform={t.rotate ? `rotate(${t.rotate} ${t.x} ${t.y})` : undefined}>
                    {t.text}
                  </text>
                ))}
            </g>
            {editing && (
              <text x={num(it.rect.x + it.rect.w - 1)} y={num(it.rect.y + it.rect.h - 1.2)} fontSize={2.6} textAnchor="end" fill="#9aa3b5" fontFamily={FONT_SANS}>
                {scaleLabel(detailScale(dt, it.rect))}
              </text>
            )}
            {it.showLabel && it.label && <ViewTitle text={it.label} pos={it.labelPos ?? { x: it.rect.x, y: it.rect.y - titleSize * 1.3 }} size={it.labelSize ?? titleSize} />}
          </>
        );
        break;
      }
      case 'logo':
        body = <Logo shape={item.logo === 'vb' ? VB_LOGO : VIEWBOX_WORDMARK} rect={item.rect} />;
        break;
      case 'symbol':
        body = <SymbolView it={item} pos={symbolAnchor(item, previewSheet, viewData)} k={k} scale={symbolScale(item, previewSheet)} />;
        break;
      case 'symbolLegend':
        body = <SymbolLegendView it={item} sheet={previewSheet} k={k} />;
        break;
      case 'paintLegend':
        body = <PaintLegendView it={item} k={k} info={props.paint} usedOnSheet={paintUsed()} />;
        break;
    }
    if (!editing)
      return (
        <g key={item.id} data-dxf={item.type === 'symbol' ? symbolDxfLayer(item) : ITEM_DXF_LAYER[item.type]} data-vp={itemViewport(item)}>
          {body}
        </g>
      );
    const anchor = item.type === 'label' ? labelAnchor(item, previewSheet, viewData) : null;
    const b = item.type === 'symbol' ? itemBox(item, previewSheet, viewData, k) : itemBounds(item, anchor, k, dimBoxOf(item));
    return (
      <g key={item.id} data-item-type={item.type} data-item-id={item.id} onPointerDown={down} onDoubleClick={editing.onItemDoubleClick && (() => editing.onItemDoubleClick!(item))} style={{ cursor: item.locked ? 'default' : 'move' }}>
        {body}
        {/* zone de clic : tout le cadre de l'élément */}
        <rect {...rectAttrs(b)} fill="transparent" stroke="none" />
      </g>
    );
  };

  const dimBoxOf = (item: SheetItem): RectMm | null => {
    if (item.type !== 'dimension') return null;
    const input = dimensionInput(item, previewSheet, viewData);
    return input ? dimGeometry(input).box : null;
  };

  const selOverlay = () => {
    if (!editing || !selected.size) return null;
    const out: ReactNode[] = [];
    const sel = items.filter((i) => selected.has(i.id));
    for (const item of sel) {
      const anchor = item.type === 'label' ? labelAnchor(item, previewSheet, viewData) : null;
      const b = item.type === 'symbol' ? itemBox(item, previewSheet, viewData, k) : itemBounds(item, anchor, k, dimBoxOf(item));
      out.push(
        <rect key={`sel-${item.id}`} {...rectAttrs({ x: b.x - 0.8, y: b.y - 0.8, w: b.w + 1.6, h: b.h + 1.6 })} fill="none" stroke={item.locked ? '#9aa3b5' : '#2563eb'} strokeWidth={0.4} strokeDasharray="1.5 1" pointerEvents="none" />,
      );
    }
    if (sel.length === 1 && sel[0].type !== 'label' && sel[0].type !== 'dimension' && sel[0].type !== 'symbol' && !sel[0].locked && editing.onHandleDown) {
      const item = sel[0];
      const r = item.rect;
      const hs = 2.2;
      const pos: Record<Handle, [number, number]> = {
        nw: [r.x, r.y],
        n: [r.x + r.w / 2, r.y],
        ne: [r.x + r.w, r.y],
        e: [r.x + r.w, r.y + r.h / 2],
        se: [r.x + r.w, r.y + r.h],
        s: [r.x + r.w / 2, r.y + r.h],
        sw: [r.x, r.y + r.h],
        w: [r.x, r.y + r.h / 2],
      };
      for (const h of HANDLES) {
        out.push(
          <rect
            key={`h-${h}`}
            x={num(pos[h][0] - hs / 2)}
            y={num(pos[h][1] - hs / 2)}
            width={hs}
            height={hs}
            fill="#fff"
            stroke="#2563eb"
            strokeWidth={0.35}
            style={{ cursor: `${h}-resize` }}
            onPointerDown={(e) => editing.onHandleDown!(e, item, h)}
          />,
        );
      }
    }
    return <g>{out}</g>;
  };

  return (
    <svg
      ref={props.svgRef}
      xmlns="http://www.w3.org/2000/svg"
      width={`${paper.w}mm`}
      height={`${paper.h}mm`}
      viewBox={`0 0 ${paper.w} ${paper.h}`}
      className={props.className}
      style={props.style}
    >
      <rect x={0} y={0} width={paper.w} height={paper.h} fill="#fff" />
      {sheet.kind === 'cover' ? (
        <g data-dxf="VBX-CARTOUCHE">
          <CoverBand tb={titleBlock} sheet={sheet} k={k} />
        </g>
      ) : (
        <g data-dxf="VBX-CARTOUCHE">
          <rect {...rectAttrs(scaleRect(FRAME, k))} fill="none" stroke="#000" strokeWidth={num(0.18 * k)} data-dxf="VBX-CADRE" />
          <rect {...rectAttrs(scaleRect(TITLE_BOX, k))} fill="#fff" stroke="#000" strokeWidth={num(0.18 * k)} />
          <T x={(TITLE_BOX.x + 0.8) * k} top={(TITLE_BOX.y + 5.3) * k} size={4.6 * k}>
            {sheet.title}
          </T>
          <TitleColumn sheet={sheet} tb={titleBlock} notes={notes} legend={legend} k={k} />
        </g>
      )}
      {items.map(renderItem)}
      {selOverlay()}
    </svg>
  );
});
