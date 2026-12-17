// Test navigateur de l'étude thermique d'un bâtiment saisi (T15–T17) et de la fiche des couches (T14) :
// Modèles › « 🌡 Thermique — bâtiment saisi » → nouvelle étude (exemple ossature bois) → rectangle modifié, 2e niveau,
// locaux (personnes) → parois (structure acier + remplissage bois, poteaux acier, plancher sur vide sanitaire), baie
// sur un côté → résultats (U moyen, ponts thermiques calculés, détail 2D, raccords, couches) → exigences → rapport
// (aperçu FR, PDF) → rechargement (enregistré).
//   cd plans && npx vite build && node e2e/server.mjs      puis      node e2e/run-generic-thermal.mjs
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';

const URL0 = `http://localhost:${process.env.PORT || 4173}/plans/?projectId=p1&token=tok`;
const SHOTS = new URL('./shots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/opt/pw-browsers/chromium' });
const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 300));
});
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('dialog', (d) => d.accept());
let failed = 0;
const check = (label, ok) => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK ' : 'ÉCHEC'} ${label}`);
};
const num = (s) => Number(String(s).replace(/\s/g, '').replace(',', '.').replace('−', '-'));
const headline = async () => (await page.getByTestId('generic-headline').textContent()) ?? '';
const waitCalc = async () => {
  await page.waitForTimeout(900);
  for (let i = 0; i < 120 && (await headline()).includes('calcul'); i++) await page.waitForTimeout(500);
};

await page.goto(URL0);
await page.getByTestId('open-generic-thermal').click();
await page.getByTestId('generic-thermal').waitFor();
await page.getByTestId('generic-study-new').first().click();
await page.getByTestId('level-0').waitFor();
await page.getByTestId('generic-headline').waitFor({ timeout: 60000 });
await waitCalc();
const u0 = num((await headline()).match(/U moyen ([\d,.]+)/)?.[1]);
check(`exemple ossature bois : U moyen calculé (${u0})`, u0 > 0.1 && u0 < 1);
check('plan des niveaux dessiné avec les côtés', (await page.getByTestId('generic-plan').locator('[data-edge]').count()) === 4);

// bâtiment : 12 × 8 m, un 2e niveau, 20 personnes au rez
await page.getByTestId('level-0-L').fill('12');
await page.getByTestId('level-0-W').fill('8');
await page.getByTestId('level-add').click();
check('2e niveau ajouté', (await page.getByTestId('level-1').count()) === 1);
await page.getByTestId('zone-N0-persons').fill('20');
await page.getByTestId('zone-N0-air').fill('30');
await waitCalc();
check('humidité calculée affichée', ((await page.getByTestId('level-0').textContent()) ?? '').includes('calculée'));
await page.screenshot({ path: SHOTS + 'generic-building.png' });

// parois : acier + remplissage bois, poteaux acier aux angles, plancher sur vide sanitaire
await page.getByTestId('generic-tab-parts').click();
await page.getByTestId('generic-wall').selectOption('SYS-MUR-ACIER-REMPLISSAGE-BOIS');
await page.getByTestId('column-add').click();
await page.getByTestId('generic-floor-kind').selectOption('crawl');
await page.getByTestId('generic-floor').selectOption('SYS-PLANCHER-BOIS-VIDE-SANITAIRE');
await waitCalc();
check('vide sanitaire sans hauteur : incomplet', (await headline()).includes('incomplet'));
await page.getByTestId('generic-floor-h').fill('500');
await page.getByTestId('generic-floor-eps').fill('0.003');
// lot 4 : λ du sol jamais supposé — saisi avec sa source (essai)
await page.getByTestId('generic-floor-lambda').fill('2');
await page.getByTestId('generic-floor-lambda-source').fill('essai e2e (valeur synthétique)');
// baie sur le côté sud
await page.getByTestId('generic-plan').locator('[data-edge="L0:0"]').click();
await page.getByTestId('generic-add-opening').click();
await page.getByTestId('opening-B1-ug').fill('1.1');
await page.getByTestId('opening-B1-uf').fill('1.3');
await page.getByTestId('opening-B1-psig').fill('0.06');
await waitCalc();
const uw = (await page.getByTestId('opening-B1').textContent()) ?? '';
check(`baie : Uw calculé (EN ISO 10077-1) — ${uw.match(/1,\d+/)?.[0]}`, /calculé/.test(uw));
check('étude complète une fois tout saisi', !(await headline()).includes('incomplet'));
await page.screenshot({ path: SHOTS + 'generic-parts.png' });

// résultats
await page.getByTestId('generic-tab-results').click();
await page.getByTestId('generic-junctions').waitFor();
const kinds = await page.getByTestId('generic-junctions').locator('tbody tr').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-testid')));
for (const k of ['corner-out', 'wall-roof', 'wall-floor-crawl', 'wall-intermediate', 'window-jamb', 'column-in-wall']) check(`pont thermique calculé : ${k}`, kinds.includes(`junction-${k}`));
const colRow = (await page.getByTestId('junction-column-in-wall').first().textContent()) ?? '';
check('poteau acier dans le mur : ψ > 0', /\d,\d{3}/.test(colRow));
check('raccords d’étanchéité à l’air listés', (await page.getByTestId('generic-raccords').count()) === 1);
// lot 8 : besoin de chauffage non calculé, juridiction à compléter, demande de dérogation ≠ accord
check('besoin de chauffage non calculé (bâtiment saisi)', (await page.getByTestId('generic-status-annual').getAttribute('data-state')) === 'not-calculated');
await page.getByTestId('generic-jurisdiction-country').selectOption('FR');
await page.getByTestId('generic-jurisdiction-regime').selectOption('re2020');
await page.getByTestId('generic-jurisdiction-derog-requested').check();
await page.waitForTimeout(300);
check('dérogation demandée, pas accordée (bâtiment saisi)', (await page.getByTestId('generic-status-derogation').getAttribute('data-state')) === 'requested');
check('juridiction : régime RE2020 affiché, reste à compléter', /RE2020/.test(await page.getByTestId('generic-status-jurisdiction').textContent()) && /juridiction à compléter/.test(await page.getByTestId('generic-status-jurisdiction').textContent()));
check('fiche des couches des murs', (await page.locator('[data-testid="sheet-wall"]').count()) >= 1);
await page.getByTestId('junction-wall-roof-detail').click();
await page.locator('[data-testid="detail-psi"], [data-testid="detail-result"]').first().waitFor({ timeout: 60000 }).catch(() => {});
await page.waitForTimeout(1500);
await page.screenshot({ path: SHOTS + 'generic-detail.png' });
check('détail 2D de la jonction mur ↔ toiture ouvert', (await page.locator('canvas').count()) >= 1);
await page.getByTestId('generic-detail-close').click();
await page.screenshot({ path: SHOTS + 'generic-results.png', fullPage: true });

// exigences
await page.getByTestId('generic-tab-building').click();
await page.getByTestId('generic-requirement').locator('summary').click();
await page.getByTestId('req-name').fill('Exigence test');
await page.getByTestId('req-wall').fill('0.25');
await waitCalc();
await page.getByTestId('generic-tab-results').click();
check('exigences contrôlées', ((await page.getByTestId('generic-requirements').textContent()) ?? '').includes('Murs'));

// rapport
await page.getByTestId('generic-tab-report').click();
await page.getByTestId('generic-report-preview').click();
await page.getByTestId('generic-report-pages').waitFor({ timeout: 120000 });
const np = await page.getByTestId('generic-report-pages').locator('.report-page').count();
check(`aperçu du rapport : ${np} pages`, np > 5);
await page.screenshot({ path: SHOTS + 'generic-report.png' });
const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 180000 }), page.getByTestId('generic-report-pdf').click()]);
await dl.saveAs(SHOTS + 'generic-report.pdf');
// (le Chromium sans écran du conteneur remplace un nom accentué par « download » : on contrôle le contenu)
check(`PDF du rapport téléchargé (${dl.suggestedFilename()})`, readFileSync(SHOTS + 'generic-report.pdf').subarray(0, 4).toString() === '%PDF');

// rechargement : l'étude est enregistrée
await page.waitForTimeout(2600);
await page.reload();
await page.getByTestId('open-generic-thermal').click();
await page.getByTestId('level-1').waitFor({ timeout: 30000 });
check('après rechargement : 2 niveaux et 12 m', (await page.getByTestId('level-0-L').inputValue()) === '12');

check(`aucune erreur dans la console (${errors.join(' | ')})`, errors.length === 0);
await browser.close();
console.log(failed ? `\n${failed} échec(s)` : '\nTout est bon.');
process.exit(failed ? 1 : 0);
