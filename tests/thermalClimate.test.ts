// Tests du climat mensuel de l'étude thermique (src/services/thermalClimate.ts) : lecture des réponses de Nominatim et
// de NASA POWER, contrôles (mois manquant, valeur de remplissage, plages), cache, source. Le réseau est remplacé par
// un faux fetch (valeurs synthétiques, pas de vraies moyennes). Lancer : npm run test:thermal-climate
import * as C from '../src/services/thermalClimate';

let fails = 0;
let n = 0;
function ok(name: string, cond: boolean, info?: unknown) {
  n++;
  if (!cond) {
    fails++;
    console.log(`✗ ${name}${info !== undefined ? `\n   ${JSON.stringify(info)}` : ''}`);
  }
}
async function rejects(name: string, f: () => Promise<unknown>, re: RegExp, status?: number) {
  n++;
  try {
    await f();
    fails++;
    console.log(`✗ ${name} : aucune erreur`);
  } catch (e: any) {
    if (!re.test(String(e?.message)) || (status !== undefined && e?.statusCode !== status)) {
      fails++;
      console.log(`✗ ${name} : ${e?.message} (${e?.statusCode})`);
    }
  }
}

const KEYS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const T = [-1.2, 0.4, 4.1, 8.0, 12.3, 15.9, 18.0, 17.4, 13.6, 9.1, 3.8, 0.2];
const H = [85.2, 80.1, 74.3, 71.0, 72.5, 71.8, 70.2, 72.9, 78.4, 83.0, 86.1, 87.0];
const power = (over: Record<string, unknown> = {}) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [7.4474, 46.948, 812.3] },
  properties: { parameter: { T2M: { ...Object.fromEntries(KEYS.map((k, i) => [k, T[i]])), ANN: 8.5 }, RH2M: { ...Object.fromEntries(KEYS.map((k, i) => [k, H[i]])), ANN: 77.7 } } },
  header: { fill_value: -999, range: '20-year Meteorological and Solar Monthly & Annual Climatologies (January 2001 - December 2020)' },
  ...over,
});
const nominatim = [{ lat: '46.9484742', lon: '7.4521749', display_name: 'Bern, Verwaltungskreis Bern-Mittelland, Bern/Berne, Schweiz/Suisse/Svizzera/Svizra' }];

function fakeFetch(routes: { geo?: unknown; power?: unknown; status?: number; fail?: boolean }) {
  const calls: Array<{ url: string; ua?: string }> = [];
  const f: C.FetchLike = async (url, init) => {
    calls.push({ url, ua: init?.headers?.['User-Agent'] });
    if (routes.fail) throw new TypeError('fetch failed');
    const body = url.startsWith(C.NOMINATIM_URL) ? routes.geo : routes.power;
    return { ok: (routes.status ?? 200) < 400, status: routes.status ?? 200, json: async () => body };
  };
  return { f, calls };
}

(async () => {
  // lecture pure
  const p = C.parsePower(power());
  ok('12 mois', p.months.length === 12);
  ok('janvier', p.months[0].theta === -1.2 && p.months[0].rh === 0.85, p.months[0]);
  ok('juillet', p.months[6].theta === 18 && p.months[6].rh === 0.7, p.months[6]);
  ok('annuel', p.annual?.theta === 8.5 && p.annual?.rh === 0.78, p.annual);
  ok('altitude de la maille', p.elevation === 812);
  ok('période', p.period === '2001–2020', p.period);
  ok('nominatim', JSON.stringify(C.parseNominatim(nominatim)) === JSON.stringify({ lat: 46.9484742, lon: 7.4521749, name: nominatim[0].display_name }));
  ok('nominatim vide', C.parseNominatim([]) === null);
  ok('nominatim coordonnées absurdes', C.parseNominatim([{ lat: '123', lon: '7' }]) === null);
  // contrôles : rien n'est complété à la main
  const missing = power();
  delete (missing.properties.parameter.T2M as Record<string, number>).MAR;
  await rejects('mois manquant', async () => C.parsePower(missing), /MAR absent/, 502);
  const filled = power();
  (filled.properties.parameter.RH2M as Record<string, number>).JUN = -999;
  await rejects('valeur de remplissage', async () => C.parsePower(filled), /JUN absent/, 502);
  const hot = power();
  (hot.properties.parameter.T2M as Record<string, number>).JUL = 70;
  await rejects('hors plage', async () => C.parsePower(hot), /hors plage pour JUL/, 502);
  ok('sans période ni altitude', C.parsePower(power({ header: { fill_value: -999 }, geometry: { type: 'Point', coordinates: [7, 46] } })).period === undefined);

  // recherche complète : lieu → coordonnées → climat, source, identifiant d'application
  C.resetClimateCache();
  let t = 1_000_000;
  const now = () => t;
  const a = fakeFetch({ geo: nominatim, power: power() });
  const r = await C.searchClimate({ place: '  Berne, Suisse ' }, a.f, now);
  ok('deux appels', a.calls.length === 2, a.calls);
  ok('nominatim appelé avec le lieu', a.calls[0].url.includes('q=Berne%2C%20Suisse') && a.calls[0].url.includes('format=jsonv2'), a.calls[0].url);
  ok('identifiant d’application', !!a.calls[0].ua && /VEM/.test(a.calls[0].ua as string));
  ok('power au point trouvé', a.calls[1].url.includes('latitude=46.9485') && a.calls[1].url.includes('longitude=7.4522') && a.calls[1].url.includes('parameters=T2M,RH2M'), a.calls[1].url);
  ok('lieu', r.place === 'Berne, Suisse' && /^Bern/.test(r.found ?? ''));
  ok('mois', r.months.length === 12 && r.months[11].theta === 0.2);
  ok('source', /NASA POWER/.test(r.source) && /2001–2020/.test(r.source) && /OpenStreetMap/.test(r.source) && /812 m/.test(r.source) && /à vérifier/.test(r.source), r.source);
  // cache : même lieu (casse / espaces) ⇒ aucun nouvel appel
  t += 5000;
  const b = fakeFetch({ geo: nominatim, power: power() });
  await C.searchClimate({ place: 'berne,   suisse' }, b.f, now);
  ok('cache', b.calls.length === 0, b.calls);
  // coordonnées données : pas de Nominatim
  const c = fakeFetch({ power: power() });
  const rc = await C.searchClimate({ lat: 50.85, lon: 4.35 }, c.f, now);
  ok('coordonnées', c.calls.length === 1 && c.calls[0].url.startsWith(C.POWER_URL) && rc.found === undefined, c.calls);
  // erreurs
  await rejects('lieu introuvable', () => C.searchClimate({ place: 'Nulle-part-sur-terre' }, fakeFetch({ geo: [] }).f, now), /Lieu introuvable/, 404);
  await rejects('rien demandé', () => C.searchClimate({}, fakeFetch({}).f, now), /Donner un lieu/, 400);
  await rejects('service injoignable', () => C.searchClimate({ place: 'Gand' }, fakeFetch({ fail: true }).f, now), /injoignable/, 502);
  await rejects('erreur du service', () => C.searchClimate({ lat: 1, lon: 2 }, fakeFetch({ status: 503 }).f, now), /répondu 503/, 502);

  // pays écrit dans le lieu → filtre de pays (bug du 01.12.2026 : « Berne (CH) » trouvait le Minnesota)
  const pq = (x: string) => JSON.stringify(C.placeQuery(x));
  ok('Berne (CH)', pq('Berne (CH)') === JSON.stringify({ q: 'Berne', country: 'ch' }), pq('Berne (CH)'));
  ok('Bern, CH', pq('Bern, CH') === JSON.stringify({ q: 'Bern', country: 'ch' }), pq('Bern, CH'));
  ok('Nivelles, Belgique', pq('Nivelles, Belgique') === JSON.stringify({ q: 'Nivelles, Belgique', country: 'be' }), pq('Nivelles, Belgique'));
  ok('Wien Österreich', pq('Wien Österreich') === JSON.stringify({ q: 'Wien Österreich', country: 'at' }), pq('Wien Österreich'));
  ok('Paris (pas de pays)', pq('Paris') === JSON.stringify({ q: 'Paris' }), pq('Paris'));
  ok('Le Mans (pas un code pays)', pq('Le Mans') === JSON.stringify({ q: 'Le Mans' }), pq('Le Mans'));
  ok('Londres UK', pq('Londres UK') === JSON.stringify({ q: 'Londres', country: 'gb' }), pq('Londres UK'));
  {
    C.resetClimateCache();
    const calls: string[] = [];
    const f: C.FetchLike = async (url) => {
      calls.push(url);
      const body = url.startsWith(C.NOMINATIM_URL) ? (url.includes('featureType=settlement') ? [] : nominatim) : power();
      return { ok: true, status: 200, json: async () => body };
    };
    let tt = 5_000_000;
    const r = await C.searchClimate({ place: 'Berne (CH)' }, f, () => (tt += 2000));
    ok('Berne (CH) : filtre suisse', calls[0].includes('q=Berne&') && calls[0].includes('countrycodes=ch') && calls[0].includes('featureType=settlement'), calls[0]);
    ok('pas de commune trouvée → recherche sans filtre de type', calls.length === 3 && !calls[1].includes('featureType') && calls[1].includes('countrycodes=ch'), calls);
    ok('Berne trouvée en Suisse', r.lat > 46 && r.lon > 7, r);
  }
  console.log(fails ? `\n${fails} / ${n} en échec` : `✓ ${n} vérifications`);
  process.exit(fails ? 1 : 0);
})();
