// Lot 6 (17.12.2026) — comparaison fRsi / seuil sans arrondi trompeur. Arrondis à deux décimales, 0,786 et 0,794
// s'affichent tous deux « 0,79 » et l'écran laisse croire que le seuil est tenu. Ici : la décision est prise sur les
// valeurs non arrondies (comme le moteur, f ≥ seuil), les valeurs sont montrées à trois décimales et l'écart signé est
// donné (quatre décimales quand il est plus petit que 0,0005). Pur.
import { fmtNumber } from './units';

export type FRsiLang = 'fr' | 'en' | 'de';

export interface FRsiComparison {
  f: number;
  fMin: number;
  /** f − seuil (non arrondi) */
  diff: number;
  /** f ≥ seuil (non arrondi) */
  ok: boolean;
  state: 'below' | 'at' | 'above';
}

/** Compare un fRsi à son seuil ; undefined si l'un des deux manque. */
export function compareFRsi(f: number | undefined, fMin: number | undefined): FRsiComparison | undefined {
  if (f === undefined || fMin === undefined || !Number.isFinite(f) || !Number.isFinite(fMin)) return undefined;
  const diff = f - fMin;
  return { f, fMin, diff, ok: diff >= 0, state: diff < 0 ? 'below' : diff === 0 ? 'at' : 'above' };
}

const TEXT: Record<FRsiLang, { vs: string; below: string; at: string; above: string; gap: string }> = {
  fr: { vs: 'seuil', below: 'sous le seuil', at: 'au seuil', above: 'au-dessus du seuil', gap: 'écart' },
  en: { vs: 'threshold', below: 'below the threshold', at: 'at the threshold', above: 'above the threshold', gap: 'difference' },
  de: { vs: 'Grenzwert', below: 'unter dem Grenzwert', at: 'am Grenzwert', above: 'über dem Grenzwert', gap: 'Abstand' },
};

type Fmt = (v: number, d: number) => string;
const enFmt: Fmt = (v, d) => fmtNumber(v, d).replace(/(\d),(\d)/g, '$1.$2').replace(/(\d) (\d)/g, '$1,$2');
const fmtOf = (lang: FRsiLang): Fmt => (lang === 'en' ? enFmt : fmtNumber);

/** fRsi à trois décimales (jamais deux : l'arrondi peut masquer le dépassement). */
export function fmtFRsi(v: number | undefined, lang: FRsiLang = 'fr'): string {
  return v === undefined || !Number.isFinite(v) ? '—' : fmtOf(lang)(v, 3);
}

/** Écart signé : trois décimales, quatre quand il est plus petit que 0,0005 (et non nul). */
export function fmtFRsiGap(diff: number, lang: FRsiLang = 'fr'): string {
  const d = diff !== 0 && Math.abs(diff) < 0.0005 ? 4 : 3;
  const s = fmtOf(lang)(diff, d);
  return diff > 0 ? `+${s}` : s;
}

/** « 0,786 vs seuil 0,794 → sous le seuil, écart −0,008 » */
export function fRsiSentence(c: FRsiComparison, lang: FRsiLang = 'fr'): string {
  const t = TEXT[lang];
  return `${fmtFRsi(c.f, lang)} vs ${t.vs} ${fmtFRsi(c.fMin, lang)} → ${t[c.state]}, ${t.gap} ${fmtFRsiGap(c.diff, lang)}`;
}

/** État court pour une cellule de tableau : « sous le seuil (−0,008) ». */
export function fRsiState(c: FRsiComparison, lang: FRsiLang = 'fr'): string {
  return `${TEXT[lang][c.state]} (${fmtFRsiGap(c.diff, lang)})`;
}
