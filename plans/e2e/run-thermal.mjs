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

await page.getByRole('button', { name: /Plancher Berne \(annexe A\)/ }).click();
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
await page.getByTestId('detail-VBX-JONCTION-viewbox').click();
await page.getByTestId('detail-psi').waitFor();
await page.waitForFunction(() => !document.querySelector('[data-testid="detail-editor"]')?.textContent?.includes('calcul…'), null, { timeout: 30000 });
const psi = num(await page.getByTestId('detail-psi').locator('.v').textContent());
check(`jonction de 2 box : ψ = ${psi} W/mK (pont majeur)`, psi > 0.5 && psi < 2);
check('point le plus froid affiché', (await page.getByTestId('cold-point').count()) === 1);
check('coupe : « INTÉRIEUR » et « EXTÉRIEUR » écrits dans l’air', (await page.getByTestId('detail-air-in').count()) >= 1 && (await page.getByTestId('detail-air-out').count()) >= 1);
await page.getByTestId('detail-canvas').screenshot({ path: SHOTS + 'thermal-detail-sides.png' });
check('condensation signalée (θsi < rosée)', (await page.getByTestId('detail-editor').textContent()).includes('sous le point de rosée'));
await page.screenshot({ path: SHOTS + 'thermal-junction.png' });

await page.getByTestId('detail-VBX-JONCTION-viewbox-CAP-IN-60').click();
await page.waitForTimeout(800);
await page.waitForFunction(() => !document.querySelector('[data-testid="detail-editor"]')?.textContent?.includes('calcul…'), null, { timeout: 30000 });
const psi2 = num(await page.getByTestId('detail-psi').locator('.v').textContent());
check(`capot PIR 60 mm intérieur sur les poteaux : ψ = ${psi2} < ${psi}`, psi2 < psi * 0.5);

// éditer une région : λ imposé du joint → recalcul
await page.getByTestId('detail-VBX-RIVE-HAUTE-viewbox').click();
await page.waitForTimeout(800);
await page.waitForFunction(() => !document.querySelector('[data-testid="detail-editor"]')?.textContent?.includes('calcul…'), null, { timeout: 30000 });
const psiR = num(await page.getByTestId('detail-psi').locator('.v').textContent());
check(`rive haute UPN 160 ouverte sur le plénum : ψ = ${psiR}`, psiR > 0.5);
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
// T9 : fiche cherchée par l'IA → valeurs avec leur source, seules les valeurs retrouvées dans la page cochées
await page.getByTestId('product-ai').click();
await page.getByTestId('product-ai-query').fill('Recticel Eurothane G 100 mm');
await page.getByTestId('product-ai-run').click();
await page.getByTestId('product-ai-result').waitFor({ timeout: 10000 });
check('fiche IA : λD retrouvé dans la page et coché', await page.getByTestId('product-ai-keep-lambdaD').isChecked());
check('fiche IA : valeur seulement dans l’extrait recopié décochée', !(await page.getByTestId('product-ai-keep-mu').isChecked()));
check('fiche IA : valeur introuvable décochée', !(await page.getByTestId('product-ai-keep-rho').isChecked()));
await page.screenshot({ path: SHOTS + 'thermal-product-ai.png' });
await page.getByTestId('product-ai-use').click();
check('produit prérempli par la fiche IA (λ 0,022)', (await page.getByTestId('edit-lambda').inputValue()).replace(',', '.') === '0.022');
check('source = la page trouvée', (await page.getByTestId('edit-source').inputValue()).includes('Eurothane G'));
await page.getByTestId('edit-save').click();
await page.getByTestId('thermal-search').fill('Eurothane');
const aiItem = page.locator('[data-testid^="thermal-item-product:PROD-RECTICEL"]').first();
check('produit de la fiche IA enregistré « à vérifier »', await aiItem.waitFor({ timeout: 5000 }).then(async () => (await aiItem.textContent()).includes('à vérifier'), () => false));

// la paroi QuadCore passe « ok » (valeur confirmée) : objectif atteint sans plafond « limite »
await page.getByTestId('thermal-tab-constructions').click();
await page.getByRole('button', { name: /Mur Kingspan QuadCore 100/ }).click();
await page.getByTestId('target-kind').selectOption('U');
await page.getByTestId('target-value').fill('0.25');
await page.waitForTimeout(200);
check('objectif U ≤ 0,25 : atteint (valeur confirmée)', (await page.getByTestId('construction-verdict').textContent()).includes('atteint'));

// ─── onglet « 🌡 Étude thermique » d'un modèle (T3–T7) ───
await page.getByRole('button', { name: 'Modèles' }).click();
await page.getByRole('button', { name: 'Analyser' }).click();
await page.getByText('paquet 3D enregistrés').waitFor({ timeout: 300000 });
await page.getByTestId('tab-thermal').click();
await page.getByTestId('thermal-page').waitFor({ timeout: 120000 });
await page.getByTestId('thermal-headline').waitFor({ timeout: 120000 });
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
check('plan de l’enveloppe dessiné', (await page.getByTestId('thermal-plan').count()) === 1);
// façades : parties de chaque côté (murs, vitrages, fenêtres, portes, ouvert) sur le plan et en élévation
const facadeKinds = await page.locator('[data-testid="thermal-plan"] [data-facade]').evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('data-facade')))]);
check(`façades sur le plan : ${facadeKinds.join(', ')}`, facadeKinds.length >= 1);
await page.getByTestId('facades').waitFor();
const facTxt = await page.getByTestId('facades-svg').textContent();
check('élévations des façades (vues de l’extérieur, lettres A…)', /Façade A/.test(facTxt) && (await page.getByTestId('facades-svg').locator('rect').count()) > 4);
await page.getByTestId('facades').screenshot({ path: SHOTS + 'thermal-facades.png' });
// murs façade par façade : la façade A contre un bâtiment chauffé et isolé ⇒ moins de pertes, puis retour dehors
await page.getByTestId('sides-card').waitFor();
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
const uSideBefore = num((await page.getByTestId('thermal-headline').textContent()).match(/U moyen ([\d,]+)/)[1]);
await page.getByTestId('side-A-exposure').selectOption('heated');
await page.waitForTimeout(900);
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
const hBefore = uSideBefore;
const uSideAfter = num((await page.getByTestId('thermal-headline').textContent()).match(/U moyen ([\d,]+)/)[1]);
check(`façade A contre un bâtiment chauffé : U moyen ${hBefore} → ${uSideAfter}`, uSideAfter !== hBefore);
await page.getByTestId('side-A-exposure').selectOption('outside');
await page.waitForTimeout(900);
// climat mensuel du lieu cherché tout seul au chargement (serveur simulé : NASA POWER + OpenStreetMap)
await page.waitForFunction(() => /Climat mensuel trouvé/.test(document.querySelector('[data-testid="climate-search-status"]')?.textContent ?? ''), null, { timeout: 30000 });
check(`climat mensuel trouvé pour le lieu : « ${(await page.getByTestId('climate-search-status').textContent()).slice(0, 90)}… »`, /NASA POWER/.test(await page.getByTestId('climate-search-status').textContent()));
// T10 : box posée sur une box (le fixture a VBX-04 sur VBX-01) — parement non isolé par défaut (vide froid), puis
// réisolé par l'extérieur : jonction entre niveaux calculée
await page.getByTestId('stack-choice').waitFor();
check('entre niveaux : parement non isolé par défaut (vide froid)', await page.getByTestId('stack-open').isChecked());
const stackRow = page.getByTestId('quantities').locator('tr', { hasText: 'Jonctions entre niveaux' });
check('vide froid : pas de jonction entre niveaux dans les quantités', (await stackRow.count()) === 0 || !(num(await stackRow.locator('td').nth(1).textContent()) > 0));
await page.getByTestId('stack-insulated').check();
await page.getByTestId('stack-band').waitFor();
check('réisolé par l’extérieur : PIR 60 mm par défaut', (await page.getByTestId('stack-band').inputValue()) === '60');
check('jonction entre niveaux comptée (quantités)', num(await page.getByTestId('quantities').locator('tr', { hasText: 'Jonctions entre niveaux' }).locator('td').nth(1).textContent()) > 0);
const wallArea = num(await page.getByTestId('quantities').locator('tr', { hasText: 'Murs' }).locator('td').nth(1).textContent());
check(`murs extérieurs lus dans le modèle : ${wallArea} m²`, wallArea > 10);
// plan cliquable : une box (usage, numéro dans tous les plans), un mur extérieur (ce qu'il y a derrière)
const boxId = (await page.locator('[data-testid^="plan-box-"]').first().getAttribute('data-testid')).replace('plan-box-', '');
await page.getByTestId(`plan-box-${boxId}`).dispatchEvent('click');
await page.getByTestId('plan-pick-box').waitFor();
await page.getByTestId('plan-pick-use').selectOption('couloir');
check('clic sur une box : usage « couloir » choisi sur le plan', (await page.getByTestId(`zone-${boxId}-use`).inputValue()) === 'couloir');
await page.getByTestId('plan-pick-number').fill('42');
await page.getByTestId('plan-pick-renumber').click();
await page.getByTestId('plan-pick-note').waitFor();
await page.waitForFunction(() => document.querySelector('[data-testid="thermal-plan"]')?.textContent?.includes('VBX-42'), null, { timeout: 15000 });
check(`numéro changé depuis l’étude : « ${(await page.getByTestId('plan-pick-note').textContent()).slice(0, 60)} »`, /VBX-42/.test(await page.getByTestId('plan-pick-note').textContent()));
await page.getByTestId('plan-pick-number').fill(boxId);
await page.getByTestId('plan-pick-renumber').click();
await page.waitForFunction((id) => document.querySelector('[data-testid="thermal-plan"]')?.textContent?.includes(id), boxId, { timeout: 15000 });
await page.getByTestId('plan-pick-use').selectOption('bureau');
const sideEl = page.locator('[data-testid^="plan-side-"]').first();
const sideTid = await sideEl.getAttribute('data-testid');
await sideEl.dispatchEvent('click');
await page.getByTestId('plan-pick-side').waitFor();
await page.getByTestId('plan-pick-side-exposure').selectOption('heated');
check('clic sur un mur extérieur : « bâtiment chauffé » derrière', (await page.getByTestId(sideTid).getAttribute('data-exposure')) === 'heated');
await page.getByTestId('thermal-plan').screenshot({ path: SHOTS + 'thermal-plan-pick.png' });
await page.getByTestId('plan-pick-side-exposure').selectOption('outside');
await page.getByTestId('plan-pick-close').click();
await page.waitForTimeout(800);
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
// le verdict dit pourquoi
await page.getByTestId('thermal-headline').click();
await page.getByTestId('thermal-why').waitFor();
check(`verdict expliqué : « ${(await page.getByTestId('thermal-why').textContent()).slice(0, 80)}… »`, /objectif|risque|vérifier|manque/.test(await page.getByTestId('thermal-why').textContent()));
await page.getByTestId('thermal-headline').click();
const headline1 = await page.getByTestId('thermal-headline').textContent();
const u1m = num(headline1.match(/U moyen ([\d,]+)/)[1]);
check(`U moyen calculé : ${u1m} W/m²K (objectif 0,20 par défaut)`, u1m > 0.1 && u1m < 3);
// une box en douches : le contrôle de moisissure suit le local le plus exigeant
const firstZone = page.locator('[data-testid^="zone-"][data-testid$="-use"]').first();
await firstZone.selectOption('douche');
await page.getByTestId('thermal-step-parts').click();
await page.getByTestId('bridges-card').waitFor();
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
check('ponts thermiques listés avec ψ', (await page.locator('[data-testid^="bridge-"]:not([data-testid^="bridge-detail"])').count()) >= 3);
check('jonction entre niveaux calculée (ψ, plus « à dessiner »)', (await page.getByTestId('bridge-capped-stack-edge').count()) === 1 && !(await page.getByTestId('bridges-card').textContent()).includes('à dessiner'));
// T11 : condensation dans les parois (Glaser) — toiture : PIR à film alu entre les gîtes + panneau à tôles alu
await page.getByTestId('vapour-card').waitFor();
check('Glaser : mur QuadCore étanche', /étanche/.test(await page.getByTestId('vapour-wall').textContent()));
check(`Glaser : toiture sans condensation (PIR à film alu) : « ${(await page.getByTestId('vapour-roof').textContent()).slice(0, 80)} »`, /pas de condensation/.test(await page.getByTestId('vapour-roof').textContent()) && /film aluminium/.test(await page.getByTestId('vapour-roof').textContent()));
if (!(await page.getByTestId('month-0-t').count())) await page.getByTestId('vapour-months-toggle').click();
check('climat mensuel rempli par la recherche (janvier −2 °C)', (await page.getByTestId('month-0-t').inputValue()) === '-2');
check('mois le plus froid proposé pour la moisissure', (await page.getByTestId('months-mould').count()) === 1);
// une valeur changée à la main : plus remplacée quand le lieu change
await page.getByTestId('month-0-t').fill('-4');
await page.waitForFunction(() => /saisi à la main/.test(document.querySelector('[data-testid="vapour-card"] [data-testid="climate-search-status"]')?.textContent ?? ''), null, { timeout: 10000 });
check('mois modifié à la main : signalé', true);
await page.getByTestId('thermal-step-envelope').click();
await page.getByTestId('climate-place').fill('Lyon, France');
await page.waitForTimeout(2500);
await page.getByTestId('thermal-step-parts').click();
await page.getByTestId('vapour-card').waitFor();
if (!(await page.getByTestId('month-0-t').count())) await page.getByTestId('vapour-months-toggle').click();
const calls = await (await fetch(`http://localhost:${process.env.PORT || 4173}/__test/thermal-climate`)).json().then((x) => x.data ?? x).catch(() => []);
check(`lieu changé, mois saisis gardés (−4 °C ; recherches : ${JSON.stringify(calls)})`, (await page.getByTestId('month-0-t').inputValue()) === '-4' && !calls.includes('Lyon, France'));
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
await page.getByTestId('vapour-card').screenshot({ path: SHOTS + 'thermal-vapour.png' });
check('contrôle de moisissure par rapport aux douches', (await page.getByTestId('bridges-card').textContent()).includes('fRsi'));
check('porte conseillée / nécessaire affichée', (await page.getByTestId('door-needed').count()) === 1);
// un capot PIR 60 mm intérieur sur les angles sortants : le U moyen baisse
await page.getByTestId('cap-corner-out').selectOption('inside:60:PIR-022:0.022:50');
await page.waitForTimeout(800);
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
const u2m = num((await page.getByTestId('thermal-headline').textContent()).match(/U moyen ([\d,]+)/)[1]);
check(`capot PIR sur les angles : U moyen ${u2m} ≤ ${u1m}`, u2m <= u1m);
await page.getByTestId('bridge-detail-corner-out').click();
await page.getByTestId('detail-results').waitFor({ timeout: 60000 });
check('détail du capot ouvert (calcul 2D)', (await page.getByTestId('detail-psi').count()) === 1 && (await page.locator('[data-testid="detail-editor"] input').first().inputValue()).includes('capot'));
await page.screenshot({ path: SHOTS + 'thermal-study-detail.png' });
await page.getByTestId('detail-close').click();
await page.screenshot({ path: SHOTS + 'thermal-study-parts.png', fullPage: true });
// ─── T14 : couches et humidité (fiche des couches, dessous du plancher, humidité calculée) ───
await page.getByTestId('layers-card').waitFor({ timeout: 60000 });
await page.getByTestId('sheet-roof').waitFor({ timeout: 60000 });
check('fiche des couches : murs, toiture, plancher', (await page.getByTestId('sheet-wall').count()) === 1 && (await page.getByTestId('sheet-floor').count()) === 1);
const roofIds = await page.getByTestId('sheet-roof-items').locator('li').evaluateAll((els) => els.map((e) => e.getAttribute('data-id')));
check(`toiture : extérieur étanche ⇒ intérieur étanche (${roofIds.join(', ')})`, roofIds.includes('vapour-tight-both') || roofIds.includes('sealed'));
const floorIds = await page.getByTestId('sheet-floor-items').locator('li').evaluateAll((els) => els.map((e) => e.getAttribute('data-id')));
check('plancher : fermeture du dessous calculée', floorIds.includes('floor-close'));
check('métré des joints (PIR de toiture)', (await page.getByTestId('montage-roof-joints').count()) === 1);
const uBefore = num((await page.getByTestId('thermal-headline').textContent()).match(/U moyen ([\d,]+)/)[1]);
await page.getByTestId('underfloor-mode').selectOption('closed');
await page.getByTestId('underfloor-h').fill('400');
await page.waitForTimeout(800);
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
const uClosed = num((await page.getByTestId('thermal-headline').textContent()).match(/U moyen ([\d,]+)/)[1]);
check(`plinthe fermée (EN ISO 13370) : U moyen ${uClosed} < ${uBefore}`, uClosed < uBefore);
await page.getByTestId('layers-card').screenshot({ path: SHOTS + 'thermal-layers.png' });
await page.getByTestId('underfloor-mode').selectOption('open');
await page.waitForTimeout(800);
// pieds et traversées : un tuyau acier Ø48 × 3 à travers un mur, χ calculé en 3D
await page.getByTestId('element-add-through').click();
const elId = (await page.locator('[data-testid^="element-"][data-testid$="-name"]').first().getAttribute('data-testid')).replace(/^element-|-name$/g, '');
await page.getByTestId(`element-${elId}-d`).fill('48');
await page.getByTestId(`element-${elId}-t`).fill('3');
await page.waitForFunction((id) => /\d/.test(document.querySelector(`[data-testid="element-${id}-chi"]`)?.textContent ?? ''), elId, { timeout: 180000 });
check(`traversée : χ = ${await page.getByTestId(`element-${elId}-chi`).textContent()} W/K (3D)`, num(await page.getByTestId(`element-${elId}-chi`).textContent()) > 0);
await page.getByTestId(`element-${elId}-del`).click();
// toiture par couches : un plafond sous les gîtes ajouté, U de la toiture recalculé
await page.getByTestId('roof-editor').waitFor();
const uRoof0 = num((await page.getByTestId('roof-editor').textContent()).match(/U = ([\d,]+)/)[1]);
await page.getByTestId('roof-below-add').click();
await page.getByTestId('roof-below-0-material').selectOption('PIR-022');
await page.getByTestId('roof-below-0-t').fill('40');
await page.waitForTimeout(800);
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
const uRoof1 = num((await page.getByTestId('roof-editor').textContent()).match(/U = ([\d,]+)/)[1]);
check(`plafond PIR 40 sous les gîtes : U toiture ${uRoof0} → ${uRoof1}`, uRoof1 < uRoof0);
check('plancher par couches : solives, isolant dessous, couches sous le plancher', (await page.getByTestId('floor-joist-shape').count()) === 1 && (await page.getByTestId('floor-below-add').count()) === 1);
await page.getByTestId('roof-below-0-del').click();
await page.waitForTimeout(500);
// T9 : paroi composée (ossature KVH 60 × 140, laine de roche, pare-vapeur…) dessinée dans les détails
check('coupe du mur courant dessinée (panneau QuadCore)', (await page.getByTestId('wall-section').count()) === 1);
await page.getByTestId('wall-compose').click();
await page.getByTestId('wall-composer').waitFor();
await page.getByTestId('wc-stud').selectOption('60x140');
await page.getByTestId('wc-insulation').selectOption('LAINE-ROCHE-035');
const u2d = num(await page.getByTestId('wc-u2d').textContent());
check(`paroi composée KVH 60 × 140 : U 2D ${u2d} W/m²K`, u2d > 0.2 && u2d < 0.35);
const prevLegend = await page.getByTestId('wc-preview-legend').textContent();
check('aperçu : montants, laine de roche, pare-vapeur, bardage', /KVH 60 × 140/.test(prevLegend) && /Laine de roche/.test(prevLegend) && /Pare-vapeur/.test(prevLegend) && /hors calcul/.test(prevLegend));
await page.screenshot({ path: SHOTS + 'thermal-wall-composer.png' });
// couches libres : un vide technique ajouté ; conseils calculés (l'isoler, l'objectif, la vapeur)
const nLayers = await page.locator('[data-testid^="wc-layer-"][data-testid$="-kind"]').count();
await page.getByTestId('wc-add-air').click();
check('couche ajoutée (vide technique)', (await page.locator('[data-testid^="wc-layer-"][data-testid$="-kind"]').count()) === nLayers + 1);
await page.getByTestId('wc-advice-fill-void').waitFor({ timeout: 120000 });
check(`conseil calculé : « ${(await page.getByTestId('wc-advice-fill-void').textContent()).slice(0, 70)}… »`, /Isoler le vide technique/.test(await page.getByTestId('wc-advice-fill-void').textContent()));
check('conseil : effet sur le U moyen de l’enveloppe', (await page.getByTestId('wc-advice-effect').count()) === 1);
await page.getByTestId('wc-trial').click();
await page.getByTestId('wc-trial-result').waitFor({ timeout: 180000 });
check(`essai sur l’étude : « ${(await page.getByTestId('wc-trial-result').textContent()).slice(0, 90)}… »`, /U moyen/.test(await page.getByTestId('wc-trial-result').textContent()));
await page.screenshot({ path: SHOTS + 'thermal-wall-composer-layers.png' });

await page.getByTestId('wc-use').click();
await page.getByTestId('wall-drawn-note').waitFor();
await page.waitForTimeout(800);
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
check('la paroi composée est la paroi des murs', (await page.getByTestId('wall-construction').inputValue()).startsWith('MUR-COMPOSE-'));
check('les détails dessinent la paroi', /KVH 60 × 140 tous les 625 mm/.test(await page.getByTestId('wall-drawn-note').textContent()));
check('pose par défaut : à fleur de la box', await page.getByTestId('wall-pose-flush').isChecked());
await page.getByTestId('bridge-detail-corner-out').click();
await page.getByTestId('detail-results').waitFor({ timeout: 60000 });
const dLines = await page.getByTestId('detail-display-line').count();
const dRects = await page.getByTestId('detail-display-rect').count();
check(`détail de l’angle : membranes (${dLines}) et bardage (${dRects}) dessinés`, dLines >= 2 && dRects >= 1);
check('détail : à fleur = pare-pluie au nu des poteaux, lame d’air et bardage devant', /pare-pluie au nu extérieur des poteaux/.test(await page.getByTestId('detail-note').textContent()));
check('choix « bardage à fleur de la box » proposé', await page.getByTestId('wall-pose-cladding').isVisible());
await page.screenshot({ path: SHOTS + 'thermal-wall-detail.png' });
await page.getByTestId('detail-close').click();
// débord de 60 mm devant les poteaux (choix possible), puis retour à fleur
await page.getByTestId('wall-pose-out').check();
await page.getByTestId('wall-pose-mm').fill('60');
await page.getByTestId('wall-pose-posts').check();
await page.waitForTimeout(800);
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
await page.getByTestId('bridge-detail-corner-out').click();
await page.getByTestId('detail-results').waitFor({ timeout: 60000 });
check('détail : la paroi dépasse de 60 mm devant les poteaux', /dépasse de 60 mm vers l’extérieur, devant les poteaux, sans remonter sur les rives/.test(await page.getByTestId('detail-note').textContent()));
await page.screenshot({ path: SHOTS + 'thermal-wall-detail-out60.png' });
await page.getByTestId('detail-close').click();
await page.getByTestId('wall-pose-flush').check();
// lattage + bardage posés par l'extérieur, tout autour (devant les poteaux et les rives)
await page.getByTestId('wall-compose-edit').click();
await page.getByTestId('wall-composer').waitFor();
const nL = await page.locator('[data-testid^="wc-layer-"][data-testid$="-kind"]').count();
await page.getByTestId(`wc-layer-${nL - 2}-outside`).check();
await page.getByTestId('wc-outside-note').waitFor();
check(`couches ${nL - 1} et ${nL} par l’extérieur, tout autour`, /tout autour/.test(await page.getByTestId('wc-outside-note').textContent()));
await page.getByTestId('wc-use').click();
await page.getByTestId('wall-pose-layers').waitFor({ timeout: 30000 });
await page.waitForTimeout(800);
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
await page.getByTestId('bridge-detail-box-junction').click();
await page.getByTestId('detail-results').waitFor({ timeout: 60000 });
check('jonction de box : le bardage passe devant les poteaux', /devant les poteaux/.test(await page.getByTestId('detail-note').textContent()) && /remonte|devant les rives|rives/.test(await page.getByTestId('detail-note').textContent()));
await page.screenshot({ path: SHOTS + 'thermal-wall-outside.png' });
await page.getByTestId('detail-close').click();
await page.getByTestId('wall-construction').selectOption('MUR-QUADCORE-100');
await page.waitForTimeout(800);
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
// T9 : ponts ponctuels en 3D (angles et jonctions de poteaux × rives)
await page.getByTestId('points3d').check();
await page.getByTestId('points3d-table').waitFor({ timeout: 600000 });
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 600000 });
const pRows = await page.getByTestId('points3d-table').locator('tbody tr').count();
check(`ponts ponctuels 3D calculés : ${pRows - 1} type(s) de point`, pRows >= 2);
await page.screenshot({ path: SHOTS + 'thermal-points3d.png', fullPage: true });
await page.getByTestId('points3d').uncheck();
await page.waitForTimeout(800);
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
// capots : l'étude pose et dessine les capots endroit par endroit
await page.getByTestId('thermal-step-caps').click();
await page.getByTestId('caps-card').waitFor();
check('plan des capots dessiné', (await page.getByTestId('caps-plan').count()) === 1);
check('vue « Entre niveaux » du plan des capots', (await page.getByTestId('caps-view-stack').count()) === 1);
const riskTxt = await page.getByTestId('caps-risk').textContent();
check(`endroits à risque signalés : « ${riskTxt} »`, /risque/.test(riskTxt));
check('capots seulement par l’intérieur par défaut', !(await page.getByTestId('caps-outside').isChecked()));
await page.getByTestId('caps-auto').click();
await page.getByTestId('caps-auto-summary').waitFor({ timeout: 300000 });
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
console.log('   ', (await page.getByTestId('caps-auto-summary').textContent()).slice(0, 220));
const codes = await page.locator('[data-testid^="caps-code-C"]').count();
check(`capots posés là où il y a un risque : ${codes} code(s) dans « Capots à fabriquer »`, codes >= 1);
// les angles avaient « capot partout » : la vue façades montre les endroits capotés en vert
await page.getByTestId('caps-view-facade').click();
const capped = await page.locator('[data-testid="caps-plan"] [data-state="capped"]').count();
check(`endroits capotés dessinés sur le plan : ${capped}`, capped >= 1);
await page.locator('[data-testid="caps-plan"] [data-loc]').first().dispatchEvent('click');
await page.getByTestId('caps-location').waitFor();
check('clic sur un endroit : son calcul et son capot', (await page.getByTestId('caps-location').textContent()).includes('ψ'));
const before = num((await page.getByTestId('thermal-headline').textContent()).match(/U moyen ([\d,]+)/)[1]);
await page.getByTestId('caps-location-select').selectOption('none');
await page.waitForTimeout(800);
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
const after = num((await page.getByTestId('thermal-headline').textContent()).match(/U moyen ([\d,]+)/)[1]);
check(`« sans capot » à cet endroit : U moyen ${before} → ${after}`, after >= before);
await page.getByTestId('caps-auto-target').click();
await page.waitForFunction(() => document.querySelector('[data-testid="caps-auto-summary"]')?.textContent?.includes('de plus pour l’objectif'), null, { timeout: 300000 });
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
const uT = num((await page.getByTestId('thermal-headline').textContent()).match(/U moyen ([\d,]+)/)[1]);
check(`capots jusqu’à l’objectif : U moyen ${uT} < ${after}`, uT < after);
await page.screenshot({ path: SHOTS + 'thermal-study-caps.png', fullPage: true });
const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.getByTestId('caps-pdf').click()]);
const pdfPath = SHOTS + 'plan-des-capots.pdf';
await dl.saveAs(pdfPath);
const { statSync } = await import('node:fs');
check(`plan des capots PDF A3 téléchargé (${statSync(pdfPath).size} octets)`, statSync(pdfPath).size > 5000);
await page.getByTestId('caps-pdf-lang').selectOption('de');
const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.getByTestId('caps-pdf').click()]);
await dl2.saveAs(SHOTS + 'plan-des-capots-de.pdf');
const pdfDe = (await import('node:fs')).readFileSync(SHOTS + 'plan-des-capots-de.pdf');
check('plan des capots en allemand (titre « Plan der Dämmkappen »)', pdfDe.includes(Buffer.from('Plan der D', 'utf16le').swap16()));
// T9 : capots pour l'extension SketchUp (blocs à leur place, un code par balise)
const [dl3] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.getByTestId('caps-skp').click()]);
await dl3.saveAs(SHOTS + 'capots-thermiques.json');
const skp = JSON.parse((await import('node:fs')).readFileSync(SHOTS + 'capots-thermiques.json', 'utf8'));
const skpBoxes = skp.caps.reduce((a, c) => a + c.boxes.length, 0);
check(`fichier SketchUp des capots : ${skp.caps.length} endroits, ${skpBoxes} blocs, codes ${skp.codes.map((c) => c.code).join(' ')}`, skp.format === 'vem-capots-thermiques' && skp.caps.length >= 1 && skpBoxes >= skp.caps.length && skp.codes.length === (await page.locator('[data-testid^="caps-code-C"]').count()));
// mes capots : laine de roche 60 mm, posée partout sur un type ; puis retirée
await page.getByTestId('my-caps-card').waitFor();
await page.getByTestId('my-cap-add').click();
await page.getByTestId('my-cap-0').waitFor();
check('capot de l’étude ajouté (produit, épaisseur, côté)', (await page.getByTestId('my-cap-0-material').inputValue()).length > 0 && (await page.getByTestId('my-cap-0-t').inputValue()) === '60');
const firstCls = await page.getByTestId('my-cap-pose-class').locator('option').nth(1).getAttribute('value');
await page.getByTestId('my-cap-pose-class').selectOption(firstCls);
await page.waitForTimeout(800);
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 180000 });
await page.waitForFunction(() => /endroit/.test(document.querySelector('[data-testid="my-cap-0"]')?.textContent ?? ''), null, { timeout: 60000 });
check(`mon capot posé sur « ${firstCls} » : ${await page.getByTestId('my-cap-0').locator('td').nth(5).textContent()}`, true);
await page.getByTestId('my-caps-card').screenshot({ path: SHOTS + 'thermal-my-caps.png' });
await page.getByTestId('my-cap-0-del').click();
await page.waitForTimeout(800);
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 180000 });
check('mon capot retiré', (await page.getByTestId('my-cap-0').count()) === 0);
// formes dessinées : le détail d'un type s'ouvre avec « Garder ces formes »
await page.locator('[data-testid^="shapes-draw-"]').first().click();
await page.getByTestId('shapes-footer').waitFor({ timeout: 60000 });
check('formes dessinées : bouton « Garder mes formes » (désactivé tant que rien n’est dessiné)', await page.getByTestId('shapes-apply').isDisabled());
await page.getByTestId('detail-close').click();
// réisolation par l'intérieur (07.12.2026) : PIR 40 partout, puis retirer
await page.getByTestId('thermal-step-parts').click();
await page.getByTestId('inside-caps').waitFor({ timeout: 30000 });
const firstInside = page.locator('[data-testid^="inside-caps-"][data-testid$="-select"]').first();
const beforeInside = await firstInside.inputValue();
await page.getByTestId('inside-caps-40').click();
await page.waitForTimeout(300);
check(`réisolation intérieure : PIR 40 partout (${await firstInside.locator('option:checked').textContent()})`, /intérieur|canal/.test(await firstInside.locator('option:checked').textContent()));
await page.getByTestId('inside-caps').screenshot({ path: SHOTS + 'thermal-inside-caps.png' });
await page.getByTestId('inside-caps-none').click();
await page.waitForTimeout(300);
check('réisolation intérieure : « Retirer »', (await firstInside.inputValue()) === '' || (await firstInside.inputValue()) === beforeInside);
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 180000 });
// bilan
await page.getByTestId('thermal-step-bilan').click();
check('bilan : ce qui pèse le plus', (await page.getByTestId('pareto').locator('tr').count()) >= 4);
// questions à régler : une confirmation avec sa valeur, puis la retirer
await page.getByTestId('questions-card').waitFor({ timeout: 30000 });
const nQ0 = await page.getByTestId('questions-card').locator('div[data-testid^="question-"]').count();
check(`bilan : questions à régler (${nQ0})`, nQ0 > 0);
// son retour du 08.12.2026 : l'acier de la toiture / du plancher restait posé après « ✔ λ vérifié sur la source »
// (calculs 2D gardés en mémoire dans le Worker avec l'ancien statut)
const steelQ = page.getByTestId('question-mat:ACIER-confirm');
if (await steelQ.count()) {
  await steelQ.click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="question-mat:ACIER"]'), null, { timeout: 180000 }).catch(() => {});
  await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 180000 });
  check('acier « λ vérifié sur la source » → plus posé (toiture, plancher)', (await page.getByTestId('question-mat:ACIER').count()) === 0);
}
const confirmBtn = page.locator('[data-testid^="question-"][data-testid$="-confirm"]').last();
if (await confirmBtn.count()) {
  const qid = (await confirmBtn.getAttribute('data-testid')).replace(/^question-/, '').replace(/-confirm$/, '');
  await confirmBtn.click();
  await page.waitForTimeout(800);
  await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 180000 });
  const gone = (await page.getByTestId(`question-${qid}`).count()) === 0;
  const isConf = (await page.getByTestId('questions-confirmed').count()) === 1;
  check(`question « ${qid} » confirmée → retirée des questions (${gone ? 'oui' : 'non'}${isConf ? ', listée comme confirmée' : ''})`, gone || isConf);
  await page.getByTestId('questions-card').screenshot({ path: SHOTS + 'thermal-questions.png' });
  const undo = page.locator('[data-testid^="confirmed-"][data-testid$="-undo"]').first();
  if (await undo.count()) {
    await undo.click();
    await page.waitForTimeout(800);
    await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 180000 });
  }
}
await page.screenshot({ path: SHOTS + 'thermal-study-bilan.png', fullPage: true });
// solutions
await page.getByTestId('thermal-step-solutions').click();
await page.getByTestId('levers-search').click();
await page.getByTestId('levers').waitFor({ timeout: 180000 });
check('solutions classées par importance', (await page.locator('[data-testid^="lever-apply-"]').count()) > 3);
// lot 7 : état initial figé ; sans tous les prix, pas de classement « moins cher »
await page.getByTestId('baseline-freeze').click();
await page.getByTestId('baseline-info').waitFor();
check('état initial figé', /figé|fig/.test((await page.getByTestId('baseline-info').textContent()) ?? ''));
await page.getByTestId('levers-sort').selectOption('price');
check('prix manquants : classement financier indisponible', (await page.getByTestId('levers-price-unavailable').count()) === 1);
await page.getByTestId('levers-sort').selectOption('impact');
await page.getByTestId('plan-price').click();
await page.getByTestId('plan-price-unavailable').waitFor({ timeout: 180000 });
check('plan « moins cher » refusé sans tous les prix', (await page.getByTestId('plan-apply').count()) === 0);
await page.getByTestId('plan-impact').click();
await page.getByTestId('plan').waitFor({ timeout: 180000 });
await page.screenshot({ path: SHOTS + 'thermal-study-solutions.png', fullPage: true });
// essayer une autre paroi partout (tout recalculé), sans l'appliquer
await page.getByTestId('wall-trial').waitFor();
const opt = await page.getByTestId('wall-trial-pick').locator('option').nth(1).getAttribute('value');
await page.getByTestId('wall-trial-pick').selectOption(opt);
await page.getByTestId('wall-trial-run').click();
await page.waitForFunction(() => /\d/.test(document.querySelector('[data-testid="wall-trial-row"] td:nth-child(3)')?.textContent ?? ''), null, { timeout: 180000 });
check(`essai d’une autre paroi partout : U moyen ${await page.locator('[data-testid="wall-trial-row"] td:nth-child(3)').first().textContent()}`, (await page.getByTestId('wall-trial-apply').count()) === 1);
// son exemple : « un mur bois de 140 mm avec laine de roche, pare-vapeur, un vide technique de 40 mm, un MDF » décrit à l'IA, essayé partout
await page.getByTestId('wall-trial-compose').click();
await page.getByTestId('wall-composer').waitFor();
// l'IA range une description en couches (réponse simulée : MDF sans épaisseur ⇒ question)
await page.getByTestId('wc-ai-text').fill('Mur bois 140mm avec de la laine de roche dedans, pare vapeur, puis un vide de 40mm technique, puis un MDF en couche de fermeture');
await page.getByTestId('wc-ai-run').click();
await page.getByTestId('wc-ai-questions').waitFor({ timeout: 30000 });
check('IA : couches proposées (MDF, vide 40, pare-vapeur, laine 140 entre montants) + question', (await page.getByTestId('wc-layer-1-t').inputValue()) === '40' && (await page.getByTestId('wc-insulation').inputValue()) === 'LAINE-ROCHE-035' && /MDF/.test(await page.getByTestId('wc-ai-questions').textContent()));
check('IA : épaisseur manquante signalée', (await page.getByTestId('wc-problem').count()) >= 1);
await page.getByTestId('wc-layer-0-t').fill('12');
await page.waitForTimeout(300);
await page.getByTestId('wc-use').click();
await page.waitForFunction(() => document.querySelectorAll('[data-testid="wall-trial-row"]').length >= 2 && !/calcul/.test(document.querySelector('[data-testid="wall-trial-row"] td:nth-child(3)')?.textContent ?? 'calcul'), null, { timeout: 180000 });
check(`paroi décrite à l’IA essayée partout : « ${await page.locator('[data-testid="wall-trial-row"] td').first().textContent()} » → U moyen ${await page.locator('[data-testid="wall-trial-row"] td:nth-child(3)').first().textContent()}`, true);
await page.getByTestId('wall-trial').screenshot({ path: SHOTS + 'thermal-wall-trial.png' });
await page.getByTestId('plan-apply').click();
await page.waitForTimeout(800);
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
const u3m = num((await page.getByTestId('thermal-headline').textContent()).match(/U moyen ([\d,]+)/)[1]);
check(`plan appliqué : U moyen ${u3m} < ${u2m}`, u3m < u2m);
await page.getByTestId('baseline-row-H').waitFor({ timeout: 30000 });
check(`comparaison à l’état figé : ${(await page.getByTestId('baseline-row-H').textContent()).replace(/\s+/g, ' ')}`, /−|-/.test((await page.getByTestId('baseline-row-H').textContent()) ?? ''));
// rapport (T8)
await page.getByTestId('thermal-step-report').click();
await page.getByTestId('report-step').waitFor();
await page.getByTestId('report-preview').click();
await page.getByTestId('report-pages').waitFor({ timeout: 300000 });
const nPages = await page.locator('.report-page').count();
check(`aperçu du rapport : ${nPages} pages`, nPages >= 6);
const prevTxt = await page.getByTestId('report-pages').textContent();
check('aperçu : synthèse, ponts thermiques, capots, bilan', ['Synthèse', 'Ponts thermiques', 'Capots isolants', 'Bilan de l’enveloppe'].every((t) => prevTxt.includes(t)));
await page.screenshot({ path: SHOTS + 'thermal-report-preview.png' });
const [rep] = await Promise.all([page.waitForEvent('download', { timeout: 300000 }), page.getByTestId('report-pdf').click()]);
const repPath = SHOTS + 'rapport-thermique.pdf';
await rep.saveAs(repPath);
const repPdf = (await import('node:fs')).readFileSync(repPath);
const nPdf = (repPdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
check(`PDF du rapport : ${nPdf} pages, ${repPdf.length} octets`, nPdf === nPages && repPdf.length > 20000);
await page.getByTestId('report-save').click();
await page.getByTestId('report-list').waitFor({ timeout: 300000 });
check('rapport enregistré dans le projet', (await page.getByTestId('report-list').locator('tr').count()) === 1);
const [xl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.getByTestId('report-xlsx').click()]);
await xl.saveAs(SHOTS + 'etude-thermique.xlsx');
const xlBuf = (await import('node:fs')).readFileSync(SHOTS + 'etude-thermique.xlsx');
check(`tableau Excel (${xlBuf.length} octets)`, xlBuf.slice(0, 2).toString() === 'PK');
await page.getByTestId('report-lang').selectOption('de');
const [repDe] = await Promise.all([page.waitForEvent('download', { timeout: 300000 }), page.getByTestId('report-pdf').click()]);
await repDe.saveAs(SHOTS + 'rapport-thermique-de.pdf');
check('rapport allemand téléchargé', (await import('node:fs')).statSync(SHOTS + 'rapport-thermique-de.pdf').size > 20000);
// lot B (16.12.2026) : dossier SIA 380/1 pour l'ingénieur énergie, en allemand
const fsx = await import('node:fs');
const [siaX] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.getByTestId('sia-xlsx').click()]);
await siaX.saveAs(SHOTS + 'sia380.xlsx');
check(`dossier SIA 380/1 Excel (${fsx.statSync(SHOTS + 'sia380.xlsx').size} octets, « ${siaX.suggestedFilename()} »)`, fsx.readFileSync(SHOTS + 'sia380.xlsx').slice(0, 2).toString() === 'PK');
const [siaP] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.getByTestId('sia-pdf').click()]);
await siaP.saveAs(SHOTS + 'sia380.pdf');
const siaPdf = fsx.readFileSync(SHOTS + 'sia380.pdf');
check(`dossier SIA 380/1 PDF : ${(siaPdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length} pages`, siaPdf.length > 10000);
// nord ; lot 1 : plus de données d'une autre affaire, quatre statuts, identification du calcul
await page.getByTestId('thermal-step-envelope').click();
await page.getByTestId('north').fill('90');
await page.waitForTimeout(300);
check('flèche du nord tournée de 90°', /rotate\(90\)/.test((await page.getByTestId('plan-north').getAttribute('transform')) ?? ''));
check('aucune carte « contrat » d’une autre affaire', (await page.locator('[data-testid^="bern-contract"]').count()) === 0);
await page.waitForFunction(() => !document.querySelector('[data-testid="thermal-headline"]')?.textContent?.includes('calcul…'), null, { timeout: 120000 });
await page.getByTestId('thermal-step-bilan').click();
await page.getByTestId('status-panel').waitFor();
const glob = await page.getByTestId('status-panel-global').getAttribute('data-level');
check(`quatre statuts + conclusion globale (${glob})`, (await page.locator('[data-testid^="status-panel-"][data-level]').count()) === 5 && ['favourable', 'reserved', 'unfavourable', 'undetermined'].includes(glob));
check('procédure réglementaire : non vérifiée', (await page.getByTestId('status-panel-regulatory').getAttribute('data-level')) === 'not-checked');
await page.getByTestId('status-panel-identity').locator('summary').click();
check(`version du moteur affichée (${await page.getByTestId('status-panel-engine').textContent()})`, /^\d{4}\.\d{2}\.\d{2}/.test((await page.getByTestId('status-panel-engine').textContent()) ?? ''));
check(`révision du modèle affichée (${await page.getByTestId('status-panel-revision').textContent()})`, ((await page.getByTestId('status-panel-revision').textContent()) ?? '—') !== '—');
check('bilan en trois parties + ensemble', (await page.locator('[data-testid^="bilan-part-"]').count()) >= 4);
// lot 8 : besoin de chauffage non calculé ; juridiction choisie à la main ; demande de dérogation ≠ accord
check('besoin de chauffage non calculé (statuts)', (await page.getByTestId('status-panel-annual').getAttribute('data-state')) === 'not-calculated' && /besoin de chauffage non calculé/.test(await page.getByTestId('status-panel-annual').textContent()));
await page.getByTestId('jurisdiction').waitFor();
await page.getByTestId('jurisdiction-country').selectOption('CH');
await page.getByTestId('jurisdiction-region').selectOption('BE');
await page.getByTestId('jurisdiction-commune').fill('Bern');
await page.getByTestId('jurisdiction-regime').selectOption('sia380-1');
await page.getByTestId('jurisdiction-derog-requested').check();
await page.waitForTimeout(300);
check('dérogation demandée : « pas accordée »', (await page.getByTestId('status-panel-derogation').getAttribute('data-state')) === 'requested' && /pas accordée/.test(await page.getByTestId('status-panel-derogation').textContent()));
await page.getByTestId('jurisdiction-derog-decision').check();
await page.getByTestId('jurisdiction-derog-by').fill('Bauinspektorat (essai)');
await page.waitForTimeout(300);
check('accord sans date ni référence : toujours pas accordée', (await page.getByTestId('jurisdiction-derog-state').getAttribute('data-state')) === 'granted-incomplete');
await page.getByTestId('jurisdiction-derog-at').fill('2026-12-10');
await page.getByTestId('jurisdiction-derog-ref').fill('BI-ESSAI-1');
await page.waitForTimeout(300);
check('accord avec autorité, date et référence : accordée', (await page.getByTestId('status-panel-derogation').getAttribute('data-state')) === 'granted');
// justificatif tiers (essai) : canton contradictoire et formule en erreur repérés avec leur cellule
{
  const { zipSync, strToU8 } = await import('fflate');
  const row = (r, cells) => `<row r="${r}">${cells.map(([ref, t, v]) => (t === 'e' ? `<c r="${ref}" t="e"><f>1/0</f><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`)).join('')}</row>`;
  const sheet = `<worksheet><sheetData>${row(1, [['A1', 's', 'Projekt-Nr.'], ['B1', 's', 'B9999']])}${row(2, [['A2', 's', 'Kanton'], ['B2', 's', 'Zürich']])}${row(3, [['A3', 's', 'Energiebezugsfläche AE'], ['B3', 'e', '#DIV/0!']])}</sheetData></worksheet>`;
  const xlsx = zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    'xl/workbook.xml': strToU8('<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Nachweis" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': strToU8(sheet),
  });
  await page.getByTestId('jurisdiction-dossier-file').setInputFiles({ name: 'nachweis-essai.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(xlsx) });
  await page.getByTestId('jurisdiction-findings').waitFor({ timeout: 30000 });
  const kinds = await page.locator('[data-testid="jurisdiction-findings"] li').evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')));
  check(`justificatif tiers : ${kinds.join(', ')}`, kinds.includes('canton-conflict') && kinds.includes('formula-error') && kinds.includes('other-project'));
  check('formule en erreur repérée avec sa cellule (Nachweis!B3)', /Nachweis!B3/.test(await page.getByTestId('jurisdiction-findings').textContent()));
}
await page.getByTestId('jurisdiction').screenshot({ path: SHOTS + 'thermal-jurisdiction.png' });
await page.getByTestId('bilan').screenshot({ path: SHOTS + 'thermal-bilan-statuts.png' });
await page.getByText('✓ Enregistré').waitFor({ timeout: 15000 }).catch(() => {});
check('étude enregistrée', (await page.getByTestId('thermal-page').textContent()).includes('Enregistré'));

check(`pas d’erreur dans la console (${errors.length})`, errors.length === 0);
if (errors.length) console.log(errors.join('\n'));
await browser.close();
process.exit(failed ? 1 : 0);
