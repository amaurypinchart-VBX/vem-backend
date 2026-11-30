// Test navigateur de l'étude thermique (T1–T2) : Réglages › Bibliothèque thermique.
// Parois types (U en direct, ossature acier → calcul 2D, objectif), détails 2D (jonction de box : ψ, fRsi, champ de
// températures, bande isolante), matériaux (confirmation « vérifié sur la source », ajout d'un produit).
//   cd plans && npx vite build && node e2e/server.mjs      puis      node e2e/run-thermal.mjs
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const URL0 = `http://localhost:${process.env.PORT || 4173}/plans/?projectId=p1&token=tok`;
const SHOTS = new URL('./shots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/opt/pw-browsers/chromium' });
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: Number(process.env.DPR || 1) });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('dialog', (d) => d.accept());
let failed = 0;
const check = (label, ok) => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK ' : 'ÉCHEC'} ${label}`);
};
const num = (s) => Number(String(s).replace(/\s/g, '').replace(',', '.').replace('−', '-'));

await page.goto(URL0);
await page.getByRole('button', { name: 'Réglages' }).click();
await page.getByTestId('settings-thermal').click();
await page.getByTestId('thermal-library').waitFor();

// ─── parois types ───
await page.getByRole('button', { name: /Mur Kingspan QuadCore 100/ }).click();
await page.getByTestId('construction-builder').waitFor();
const u1 = num(await page.getByTestId('construction-u').locator('.v').textContent());
check(`mur QuadCore 100 : U = ${u1} (déclaré 0,18)`, Math.abs(u1 - 0.18) < 1e-6);
await page.getByTestId('target-kind').selectOption('U');
await page.getByTestId('target-value').fill('0.15');
await page.waitForTimeout(200);
check('objectif U ≤ 0,15 : pas atteint', (await page.getByTestId('construction-verdict').textContent()).includes('pas atteint'));
await page.screenshot({ path: SHOTS + 'thermal-wall.png' });

await page.getByRole('button', { name: /Plancher Viewbox/ }).click();
await page.waitForTimeout(400);
const uf = num(await page.getByTestId('construction-u').locator('.v').textContent());
check(`plancher à solives acier : U équivalent 2D = ${uf} (pré-calcul Berne 0,430)`, Math.abs(uf - 0.43) / 0.43 < 0.05);
check('méthode = calcul 2D d’une période', (await page.getByTestId('construction-builder').textContent()).includes('calcul 2D d’une période'));
// épaissir l'isolant : U baisse
await page.getByTestId('layer-2-thickness').fill('160');
await page.waitForTimeout(600);
const uf2 = num(await page.getByTestId('construction-u').locator('.v').textContent());
check(`isolant 160 mm : U ${uf2} < ${uf}`, uf2 < uf);
await page.screenshot({ path: SHOTS + 'thermal-floor.png' });

// nouvelle paroi : ossature bois → méthode combinée comparée au 2D
await page.getByTestId('construction-new').click();
await page.getByTestId('construction-name').fill('Mur test ossature');
await page.getByTestId('framing-toggle').check();
await page.waitForTimeout(500);
const txt = await page.getByTestId('construction-builder').textContent();
check('ossature bois : U 2D comparé à la méthode combinée', txt.includes('méthode combinée : U ='));
await page.getByTestId('construction-save').click();
await page.getByText('✅ Enregistrée dans la bibliothèque').waitFor();
check('paroi enregistrée et listée', await page.getByRole('button', { name: /Mur test ossature/ }).first().waitFor({ timeout: 5000 }).then(() => true, () => false));

// ─── détails 2D ───
await page.getByTestId('thermal-tab-details').click();
await page.getByTestId('detail-VBX-JONCTION').click();
await page.getByTestId('detail-psi').waitFor();
await page.waitForFunction(() => !document.querySelector('[data-testid="detail-editor"]')?.textContent?.includes('calcul…'), null, { timeout: 30000 });
const psi = num(await page.getByTestId('detail-psi').locator('.v').textContent());
check(`jonction de 2 box : ψ = ${psi} W/mK (pont majeur)`, psi > 0.5 && psi < 2);
check('point le plus froid affiché', (await page.getByTestId('cold-point').count()) === 1);
check('condensation signalée (θsi < rosée)', (await page.getByTestId('detail-editor').textContent()).includes('sous le point de rosée'));
await page.screenshot({ path: SHOTS + 'thermal-junction.png' });

await page.getByTestId('detail-VBX-JONCTION-BANDE').click();
await page.waitForTimeout(800);
await page.waitForFunction(() => !document.querySelector('[data-testid="detail-editor"]')?.textContent?.includes('calcul…'), null, { timeout: 30000 });
const psi2 = num(await page.getByTestId('detail-psi').locator('.v').textContent());
check(`+ 40 mm d’isolant sur les poteaux : ψ = ${psi2} < ${psi}`, psi2 < psi * 0.8);

// éditer une région : λ imposé du joint → recalcul
await page.getByTestId('detail-VBX-RIVE-HAUTE').click();
await page.waitForTimeout(800);
await page.waitForFunction(() => !document.querySelector('[data-testid="detail-editor"]')?.textContent?.includes('calcul…'), null, { timeout: 30000 });
const psiR = num(await page.getByTestId('detail-psi').locator('.v').textContent());
check(`rive haute ouverte sur le plénum : ψ = ${psiR}`, psiR > 0.9);
await page.screenshot({ path: SHOTS + 'thermal-roof-edge.png' });
// dessiner un rectangle d'isolant dans le canal (glisser sur le dessin)
await page.getByTestId('tool-rect').click();
await page.getByTestId('rect-material').selectOption('m:LAINE-ROCHE-035');
const box = await page.getByTestId('detail-canvas').boundingBox();
await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
await page.mouse.down();
await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.25, { steps: 4 });
await page.mouse.up();
check('rectangle ajouté et sélectionné', (await page.getByTestId('region-panel').count()) === 1);
await page.getByTestId('region-delete').click();
check('rectangle supprimé', (await page.getByTestId('region-panel').count()) === 0);

// ─── matériaux ───
await page.getByTestId('thermal-tab-materials').click();
await page.getByTestId('thermal-search').fill('QuadCore');
await page.getByTestId('thermal-item-product:KINGSPAN-QUADCORE-100').click();
check('QuadCore : statut « à vérifier »', (await page.getByTestId('thermal-item-product:KINGSPAN-QUADCORE-100').textContent()).includes('à vérifier'));
await page.getByTestId('thermal-confirm').click();
await page.waitForTimeout(300);
check('QuadCore confirmé « vérifié »', (await page.getByTestId('thermal-item-product:KINGSPAN-QUADCORE-100').textContent()).includes('vérifié'));
await page.getByTestId('product-new').click();
await page.getByTestId('edit-brand').fill('Rockwool');
await page.getByTestId('edit-name').fill('Panneau test');
await page.getByTestId('edit-lambda').fill('0,034');
await page.getByTestId('edit-thicknesses').fill('100, 120');
await page.getByTestId('edit-source').fill('Fiche technique test');
await page.getByTestId('edit-save').click();
await page.getByTestId('thermal-search').fill('Panneau test');
check('produit ajouté', await page.locator('[data-testid^="thermal-item-product:PROD-ROCKWOOL"]').first().waitFor({ timeout: 5000 }).then(() => true, () => false));
await page.screenshot({ path: SHOTS + 'thermal-materials.png' });

// la paroi QuadCore passe « ok » (valeur confirmée) : objectif atteint sans plafond « limite »
await page.getByTestId('thermal-tab-constructions').click();
await page.getByRole('button', { name: /Mur Kingspan QuadCore 100/ }).click();
await page.getByTestId('target-kind').selectOption('U');
await page.getByTestId('target-value').fill('0.25');
await page.waitForTimeout(200);
check('objectif U ≤ 0,25 : atteint (valeur confirmée)', (await page.getByTestId('construction-verdict').textContent()).includes('atteint'));

check(`pas d’erreur dans la console (${errors.length})`, errors.length === 0);
if (errors.length) console.log(errors.join('\n'));
await browser.close();
process.exit(failed ? 1 : 0);
