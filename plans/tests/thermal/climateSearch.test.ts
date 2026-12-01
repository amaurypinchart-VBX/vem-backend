// Climat mensuel cherché automatiquement quand le lieu change (POST /thermal/climate : NASA POWER + OpenStreetMap, pas
// d'IA) : quand chercher, jamais sur des mois saisis à la main, remplissage, mois le plus froid, source traduite dans le
// rapport. Les mois ci-dessous sont synthétiques (tests), pas de vraies moyennes.
import { describe, expect, it } from 'vitest';
import type { ClimateSearchAnswer } from '../../src/thermal/core/climateSearch';
import { applyClimateSearch, coldestMonth, monthsComplete, monthsTyped, needsClimateSearch, placeKey } from '../../src/thermal/core/climateSearch';
import { DEFAULT_CLIMATE } from '../../src/thermal/core/zones';
import { THERMAL_LABELS, FRENCH_MARKERS } from '../../src/thermal/report/i18n';

const T = [-1.2, 0.4, 4.1, 8, 12.3, 15.9, 18, 17.4, 13.6, 9.1, 3.8, 0.2];
const answer = (over: Partial<ClimateSearchAnswer> = {}): ClimateSearchAnswer => ({
  place: 'Gand, Belgique',
  found: 'Gent, Oost-Vlaanderen, Vlaanderen, België / Belgique / Belgien',
  lat: 51.054,
  lon: 3.725,
  elevation: 12,
  months: T.map((t, i) => ({ theta: t, rh: 0.7 + (i % 3) * 0.05 })),
  period: '2001–2020',
  source: 'NASA POWER (test)',
  url: 'https://power.larc.nasa.gov/…',
  ...over,
});

describe('recherche du climat mensuel', () => {
  it('cherche quand il y a un lieu et pas de mois, ou des mois cherchés pour un autre lieu', () => {
    expect(needsClimateSearch(DEFAULT_CLIMATE)).toBe(true);
    expect(needsClimateSearch({ ...DEFAULT_CLIMATE, place: ' ' })).toBe(false);
    const c = applyClimateSearch({ ...DEFAULT_CLIMATE, place: 'Gand, Belgique' }, answer(), '2026-12-01T10:00:00Z');
    expect(monthsComplete(c)).toBe(true);
    expect(c.monthsAuto).toMatchObject({ place: 'Gand, Belgique', lat: 51.054, elevation: 12, period: '2001–2020' });
    expect(c.monthsSource).toBe('NASA POWER (test)');
    expect(c.place).toBe('Gand, Belgique');
    // même lieu (casse, espaces) : rien à refaire ; autre lieu : on recherche
    expect(needsClimateSearch({ ...c, place: '  gand,  belgique' })).toBe(false);
    expect(needsClimateSearch({ ...c, place: 'Lyon, France' })).toBe(true);
    // climat trouvé par l'ancienne recherche (sans le pays écrit dans le lieu) : cherché à nouveau
    expect(needsClimateSearch({ ...c, monthsAuto: { ...c.monthsAuto!, v: undefined } })).toBe(true);
    expect(placeKey(' A  B ')).toBe('a b');
  });

  it('des mois saisis à la main ne sont jamais remplacés automatiquement', () => {
    const typed = { ...DEFAULT_CLIMATE, months: T.map((t) => ({ theta: t, rh: NaN })) };
    expect(monthsTyped(typed)).toBe(true);
    expect(needsClimateSearch(typed)).toBe(false);
    expect(needsClimateSearch({ ...typed, place: 'Lyon' })).toBe(false);
    // des mois venus de la recherche ne comptent pas comme saisis
    expect(monthsTyped(applyClimateSearch(DEFAULT_CLIMATE, answer(), 'x'))).toBe(false);
  });

  it('mois le plus froid (critère de moisissure)', () => {
    expect(coldestMonth(DEFAULT_CLIMATE)).toBeNull();
    expect(coldestMonth(applyClimateSearch(DEFAULT_CLIMATE, answer(), 'x'))).toEqual({ month: 0, theta: -1.2 });
  });

  it('source du rapport dans la langue du rapport (point, maille, période, à vérifier)', () => {
    const auto = applyClimateSearch(DEFAULT_CLIMATE, answer(), 'x').monthsAuto!;
    const fr = THERMAL_LABELS.fr.t.powerSource(auto);
    expect(fr).toContain('NASA POWER');
    expect(fr).toContain('2001–2020');
    expect(fr).toContain('51.054 / 3.725');
    expect(fr).toContain('Gent, Oost-Vlaanderen');
    expect(fr).toContain('≈ 12 m');
    expect(fr).toContain('à vérifier');
    for (const lang of ['en', 'de'] as const) {
      const t = THERMAL_LABELS[lang].t.powerSource(auto);
      const left = FRENCH_MARKERS.filter((w) => !(lang === 'de' && w === ' des ') && t.includes(w));
      expect(left, `${lang}: ${t}`).toEqual([]);
      expect(t).toContain(lang === 'en' ? 'to be checked' : 'zu prüfen');
    }
  });
});
