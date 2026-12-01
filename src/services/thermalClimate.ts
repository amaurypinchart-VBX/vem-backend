// src/services/thermalClimate.ts
// Étude thermique (Plans Viewbox) : climat mensuel d'un lieu pour la condensation mois par mois (Glaser), cherché dans
// des bases de données publiques — jamais par l'IA, jamais inventé (A. Pinchart 01.12.2026 : « n'invente pas, mais
// est-ce que tu sais aller faire une recherche à chaque fois quand on change de lieu, sur des sites de moyennes ? »).
//   1. le lieu → coordonnées : Nominatim (OpenStreetMap ; usage limité à 1 requête / s, identifiant d'application
//      obligatoire, résultats gardés en mémoire) ;
//   2. coordonnées → moyennes mensuelles de la température à 2 m (T2M, °C) et de l'humidité relative à 2 m (RH2M, %) :
//      NASA POWER, climatologie (réanalyse MERRA-2, moyennes 2001–2020 sur une maille d'environ 50 km) — libre d'usage.
// Ce sont des moyennes de maille, pas une station : la valeur est « à vérifier » (altitude de la maille, ville en
// vallée / en montagne). Les données reçues sont contrôlées (12 mois, plages plausibles) ; sinon rien n'est renvoyé.
import { AppError } from '../utils/AppError';

export interface ClimateMonth {
  /** température moyenne du mois (°C) */
  theta: number;
  /** humidité relative moyenne du mois (0–1) */
  rh: number;
}

export interface ClimateSearchResult {
  /** lieu demandé */
  place: string;
  /** lieu trouvé (nom complet OpenStreetMap), absent quand les coordonnées sont données */
  found?: string;
  lat: number;
  lon: number;
  /** altitude de la maille de données (m), quand la base la donne */
  elevation?: number;
  months: ClimateMonth[];
  annual?: ClimateMonth;
  /** période des moyennes (« 2001–2020 ») quand la base la donne */
  period?: string;
  /** texte de source pour l'étude (base, période, point, mise en garde) */
  source: string;
  url: string;
}

export type FetchLike = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

const MONTH_KEYS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const UA = 'VEM-Viewbox-thermal-study/1.0 (internal project management tool)';
export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
export const POWER_URL = 'https://power.larc.nasa.gov/api/temporal/climatology/point';
const TIMEOUT_MS = 25_000;

const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Lieu normalisé (clé du cache). */
export const placeKey = (place: string) => place.trim().toLowerCase().replace(/\s+/g, ' ');

/** Première réponse de Nominatim → coordonnées (ou null). */
export function parseNominatim(data: unknown): { lat: number; lon: number; name: string } | null {
  if (!Array.isArray(data) || !data.length) return null;
  const d = data[0] as Record<string, unknown>;
  const lat = Number(d.lat);
  const lon = Number(d.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon, name: typeof d.display_name === 'string' ? d.display_name.slice(0, 300) : '' };
}

/**
 * Réponse de NASA POWER (climatologie) → 12 mois contrôlés. Valeur de remplissage (−999), mois manquant, température
 * hors −60…50 °C ou humidité hors 0…100 % ⇒ erreur (rien n'est complété à la main).
 */
export function parsePower(data: unknown): { months: ClimateMonth[]; annual?: ClimateMonth; elevation?: number; period?: string } {
  const d = (data ?? {}) as Record<string, any>;
  const par = d.properties?.parameter ?? {};
  const T = par.T2M ?? {};
  const H = par.RH2M ?? {};
  const fill = finite(d.header?.fill_value) ? d.header.fill_value : -999;
  const months: ClimateMonth[] = [];
  for (const k of MONTH_KEYS) {
    const t = Number(T[k]);
    const h = Number(H[k]);
    if (!Number.isFinite(t) || !Number.isFinite(h) || t === fill || h === fill) throw new AppError(`Climat : mois ${k} absent de la réponse de NASA POWER`, 502);
    if (t < -60 || t > 50 || h < 0 || h > 100) throw new AppError(`Climat : valeur hors plage pour ${k} (${t} °C, ${h} %)`, 502);
    months.push({ theta: r1(t), rh: r2(h / 100) });
  }
  const ta = Number(T.ANN);
  const ha = Number(H.ANN);
  const annual = Number.isFinite(ta) && Number.isFinite(ha) && ta !== fill && ha !== fill ? { theta: r1(ta), rh: r2(ha / 100) } : undefined;
  const coords = d.geometry?.coordinates;
  const elevation = Array.isArray(coords) && finite(coords[2]) && coords[2] !== fill ? Math.round(coords[2]) : undefined;
  const range = typeof d.header?.range === 'string' ? d.header.range : '';
  const years = range.match(/(\d{4})\D+(\d{4})/);
  return { months, ...(annual ? { annual } : {}), ...(elevation !== undefined ? { elevation } : {}), ...(years ? { period: `${years[1]}–${years[2]}` } : {}) };
}

export function powerUrl(lat: number, lon: number): string {
  return `${POWER_URL}?parameters=T2M,RH2M&community=RE&longitude=${lon.toFixed(4)}&latitude=${lat.toFixed(4)}&format=JSON`;
}

/** Texte de source enregistré dans l'étude. */
export function sourceText(r: { found?: string; place: string; lat: number; lon: number; elevation?: number; period?: string }): string {
  const where = r.found ? `${r.found.split(',').slice(0, 3).join(',').trim()} (OpenStreetMap / Nominatim)` : r.place;
  return [
    `NASA POWER (NASA LaRC), climatologie MERRA-2${r.period ? ` ${r.period}` : ''} : T2M et RH2M moyennes mensuelles`,
    `point ${r.lat.toFixed(3)}, ${r.lon.toFixed(3)} — ${where}`,
    r.elevation !== undefined ? `altitude de la maille ≈ ${r.elevation} m` : '',
    'moyennes de maille (≈ 50 km), pas une station : à vérifier (MétéoSuisse, SIA 2028, station la plus proche)',
  ]
    .filter(Boolean)
    .join(' ; ');
}

// ─── accès réseau : cache, une requête Nominatim par seconde ───
const GEO_CACHE = new Map<string, { lat: number; lon: number; name: string; at: number }>();
const CLIMATE_CACHE = new Map<string, { data: ReturnType<typeof parsePower>; at: number }>();
const DAY = 86_400_000;
let lastNominatim = 0;

async function getJson(fetchImpl: FetchLike, url: string, what: string): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctrl.signal });
    if (!res.ok) throw new AppError(`${what} : le service a répondu ${res.status}`, 502);
    return await res.json();
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError(`${what} : service injoignable (${(e as Error)?.name === 'AbortError' ? 'délai dépassé' : 'réseau'})`, 502);
  } finally {
    clearTimeout(timer);
  }
}

// Pays écrits dans le lieu (« Berne (CH) », « Bern, Suisse », « Nivelles, Belgique ») → code ISO pour Nominatim. Bug du
// 01.12.2026 : « Berne (CH) » sans filtre de pays donnait une église du Minnesota (44,16 / −92,78) et son climat.
const COUNTRY_WORDS: Array<[string, RegExp]> = [
  ['ch', /\b(suisse|switzerland|schweiz|svizzera|svizra)\b/i],
  ['be', /\b(belgique|belgi[eë]|belgium|belgien)\b/i],
  ['fr', /\b(france|frankreich|frankrijk)\b/i],
  ['de', /\b(allemagne|germany|deutschland|duitsland)\b/i],
  ['nl', /\b(pays-bas|netherlands|nederland|niederlande)\b/i],
  ['lu', /\b(luxembourg|luxemburg)\b/i],
  ['it', /\b(italie|italy|italia|italien)\b/i],
  ['at', /(?:^|[^a-zà-ÿ])(autriche|austria|[öo]sterreich)\b/i],
  ['es', /\b(espagne|spain|espa[ñn]a|spanien)\b/i],
  ['pl', /\b(pologne|poland|polska|polen)\b/i],
  ['gb', /\b(royaume-uni|united kingdom|england|angleterre|scotland|[ée]cosse)(?:$|[^a-zà-ÿ])/i],
  ['us', /(?:^|[^a-zà-ÿ])(usa|[ée]tats-unis|united states)\b/i],
  ['ae', /(?:^|[^a-zà-ÿ])([ée]mirats arabes unis|united arab emirates|uae|dubai|abu dhabi)\b/i],
];
const ISO2 = new Set(['ch', 'be', 'fr', 'de', 'nl', 'lu', 'it', 'at', 'es', 'pl', 'gb', 'uk', 'us', 'ae', 'pt', 'dk', 'se', 'no', 'fi', 'ie', 'cz', 'sk', 'hu', 'ro', 'gr', 'ma', 'qa', 'sa', 'cn', 'jp', 'sg', 'ca', 'au']);

/** Lieu tapé → texte à chercher (code pays entre parenthèses / en fin retiré) + code pays ISO s'il est écrit. */
export function placeQuery(place: string): { q: string; country?: string } {
  let q = place.trim();
  let country: string | undefined;
  // « Berne (CH) », « Bern, CH », « Bern CH »
  const code = q.match(/(?:\(\s*([A-Za-z]{2})\s*\)|[,\s]\s*([A-Za-z]{2}))\s*$/);
  const c = code && (code[1] ?? code[2])?.toLowerCase();
  if (c && ISO2.has(c)) {
    country = c === 'uk' ? 'gb' : c;
    q = q.slice(0, code!.index).replace(/[\s,]+$/, '').trim();
  }
  if (!country) for (const [iso, re] of COUNTRY_WORDS) if (re.test(q)) {
    country = iso;
    break;
  }
  return { q: q || place.trim(), ...(country ? { country } : {}) };
}

export function nominatimUrl(q: string, country?: string, settlement = true): string {
  return `${NOMINATIM_URL}?q=${encodeURIComponent(q)}&format=jsonv2&limit=1${country ? `&countrycodes=${country}` : ''}${settlement ? '&featureType=settlement' : ''}`;
}

export async function geocode(place: string, fetchImpl: FetchLike = fetch as unknown as FetchLike, now = Date.now): Promise<{ lat: number; lon: number; name: string }> {
  const key = placeKey(place);
  const hit = GEO_CACHE.get(key);
  if (hit && now() - hit.at < 30 * DAY) return hit;
  const { q, country } = placeQuery(place);
  const ask = async (settlement: boolean) => {
    const wait = lastNominatim + 1100 - now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastNominatim = now();
    return parseNominatim(await getJson(fetchImpl, nominatimUrl(q, country, settlement), 'Recherche du lieu'));
  };
  // une ville / commune d'abord (sinon un bâtiment ou une rue du même nom passe devant), puis n'importe quel lieu
  const g = (await ask(true)) ?? (await ask(false));
  if (!g) throw new AppError(`Lieu introuvable : « ${place.trim()} » — préciser (ville, pays)`, 404);
  GEO_CACHE.set(key, { ...g, at: now() });
  return g;
}

export async function climatology(lat: number, lon: number, fetchImpl: FetchLike = fetch as unknown as FetchLike, now = Date.now): Promise<ReturnType<typeof parsePower>> {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const hit = CLIMATE_CACHE.get(key);
  if (hit && now() - hit.at < 30 * DAY) return hit.data;
  const data = parsePower(await getJson(fetchImpl, powerUrl(lat, lon), 'Climat (NASA POWER)'));
  CLIMATE_CACHE.set(key, { data, at: now() });
  if (CLIMATE_CACHE.size > 500) CLIMATE_CACHE.delete(CLIMATE_CACHE.keys().next().value as string);
  return data;
}

/** Lieu (ou coordonnées) → climat mensuel avec sa source. */
export async function searchClimate(input: { place?: string; lat?: number; lon?: number }, fetchImpl: FetchLike = fetch as unknown as FetchLike, now = Date.now): Promise<ClimateSearchResult> {
  const place = (input.place ?? '').trim().slice(0, 200);
  let lat = input.lat;
  let lon = input.lon;
  let found: string | undefined;
  if (!finite(lat) || !finite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    if (!place) throw new AppError('Donner un lieu (ville, pays) ou des coordonnées', 400);
    const g = await geocode(place, fetchImpl, now);
    lat = g.lat;
    lon = g.lon;
    found = g.name || undefined;
  }
  const c = await climatology(lat, lon, fetchImpl, now);
  const r = { place: place || `${lat.toFixed(3)}, ${lon.toFixed(3)}`, ...(found ? { found } : {}), lat, lon, ...c };
  return { ...r, source: sourceText(r), url: powerUrl(lat, lon) };
}

/** Vide les caches (tests). */
export function resetClimateCache() {
  GEO_CACHE.clear();
  CLIMATE_CACHE.clear();
  lastNominatim = 0;
}
