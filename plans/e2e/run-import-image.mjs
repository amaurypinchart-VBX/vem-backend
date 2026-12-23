// Test navigateur des images importées sur une planche : capture d'écran collée (Ctrl+V), copier-coller d'éléments après
// une capture, fichier choisi, fichier déposé, redimensionnement, remplacement, enregistrement, PDF de la planche.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const shots = join(dirname(fileURLToPath(import.meta.url)), 'shots') + '/';
mkdirSync(shots, { recursive: true });
const ORIGIN = `http://localhost:${process.env.PORT || 4173}`;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const ctx = await browser.newContext({ viewport: { width: 1700, height: 1050 }, acceptDownloads: true });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
const page = await ctx.newPage();
const errors = [];
const dialogs = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('dialog', (d) => (dialogs.push(d.message()), d.accept()));
let failed = 0;
const check = (label, ok) => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK ' : 'ÉCHEC'} ${label}`);
};

await page.goto(`${ORIGIN}/plans/?projectId=p1&token=tok`);
await page.getByRole('button', { name: 'Analyser' }).click();
await page.getByText('paquet 3D enregistrés').waitFor({ timeout: 300000 });
await page.getByRole('button', { name: 'Planches A1' }).click();
await page.getByRole('button', { name: /Générer un jeu de plans/ }).click();
await page.getByRole('button', { name: 'Générer', exact: true }).click();
await page.locator('.sheet-editor').waitFor({ timeout: 600000 });
await page.getByRole('button', { name: '+ Planche' }).click();
await page.waitForTimeout(500);

const images = page.locator('.sheet-paper svg image');
const settled = () => page.waitForFunction(() => !document.querySelector('.save-status')?.textContent?.includes('Envoi'), null, { timeout: 20000 });
const makePng = (w, h, color, type = 'image/png') =>
  page.evaluate(
    async ([w, h, color, type]) => {
      const c = document.createElement('canvas');
      Object.assign(c, { width: w, height: h });
      const x = c.getContext('2d');
      x.fillStyle = color;
      x.fillRect(0, 0, w, h);
      x.fillStyle = '#fff';
      x.font = '60px sans-serif';
      x.fillText("Capture d'écran", 40, h / 2);
      return c.toDataURL(type).split(',')[1];
    },
    [w, h, color, type],
  );
const toClipboard = (b64) =>
  page.evaluate(async (b) => {
    const blob = await (await fetch(`data:image/png;base64,${b}`)).blob();
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  }, b64);
const n0 = await images.count();

// ─── Ctrl+V ───
await toClipboard(await makePng(1200, 600, '#1d4ed8'));
await page.keyboard.press('Control+v');
await page.waitForFunction((n) => document.querySelectorAll('.sheet-paper svg image').length === n, n0 + 1, { timeout: 20000 });
await settled();
check('Ctrl+V : la capture d’écran est sur la planche', (await images.count()) === n0 + 1);
check('image sélectionnée, propriétés « Image »', (await page.locator('.prop-title').textContent()) === 'Image' && (await page.getByTestId('replace-image').count()) === 1);
const ratio = async (i) => {
  const im = images.nth(i);
  return Number(await im.getAttribute('width')) / Number(await im.getAttribute('height'));
};
check('proportions de la capture', Math.abs((await ratio(n0)) - 2) < 0.02);
await page.screenshot({ path: shots + 'image-collee.png' });

// ─── éléments copiés après une capture : ce sont eux qui se collent ───
await page.keyboard.press('Control+c');
await page.waitForTimeout(300);
await page.keyboard.press('Control+v');
await page.waitForTimeout(800);
const hrefs = () => images.evaluateAll((l) => l.map((x) => x.getAttribute('href')));
let h = await hrefs();
check('Ctrl+C puis Ctrl+V d’un élément : copie de l’élément (pas de nouvel envoi)', h.length === n0 + 2 && h[n0] === h[n0 + 1]);
await page.keyboard.press('Control+z');
await page.waitForTimeout(200);

// ─── texte collé dans un champ : inchangé ───
await page.evaluate(() => navigator.clipboard.writeText('abc'));
const title = page.locator('input.set-title');
await title.focus();
await page.keyboard.press('Control+a');
await page.keyboard.press('Control+v');
check('coller du texte dans un champ marche toujours', (await title.inputValue()) === 'abc');
await title.blur();

// ─── fichier choisi (JPEG) ───
await page.getByTestId('open-import-image').click();
await page.screenshot({ path: shots + 'image-fenetre.png' });
await page.getByTestId('import-image-file').setInputFiles({ name: 'photo du site.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await makePng(900, 900, '#b45309', 'image/jpeg'), 'base64') });
await page.getByTestId('import-image').waitFor({ state: 'detached', timeout: 20000 });
check('fichier choisi ajouté, fenêtre fermée', (await images.count()) === n0 + 2);

// ─── fichier déposé ───
const drop = (b64, name, type) =>
  page.evaluate(
    async ([b, name, type]) => {
      const blob = await (await fetch(`data:${type};base64,${b}`)).blob();
      const dt = new DataTransfer();
      dt.items.add(new File([blob], name, { type }));
      const el = document.querySelector('.sheet-canvas');
      const r = document.querySelector('.sheet-paper').getBoundingClientRect();
      const at = { clientX: r.left + r.width * 0.3, clientY: r.top + r.height * 0.3, dataTransfer: dt, bubbles: true, cancelable: true };
      el.dispatchEvent(new DragEvent('dragover', at));
      el.dispatchEvent(new DragEvent('drop', at));
    },
    [b64, name, type],
  );
await drop(await makePng(800, 400, '#15803d', 'image/webp'), 'plan.webp', 'image/webp');
await page.waitForFunction((n) => document.querySelectorAll('.sheet-paper svg image').length === n, n0 + 3, { timeout: 20000 });
await settled();
const last = images.nth(n0 + 2);
const cx = Number(await last.getAttribute('x')) + Number(await last.getAttribute('width')) / 2;
const paperW = await page.evaluate(() => document.querySelector('.sheet-paper svg').viewBox.baseVal.width);
check('fichier déposé : centré là où on le lâche', Math.abs(cx - paperW * 0.3) < 2);
await drop(Buffer.from('%PDF-1.4').toString('base64'), 'notice.pdf', 'application/pdf');
await page.waitForTimeout(300);
check('autre fichier refusé avec une explication', (await page.getByText('Ce n’est pas une image').count()) === 1 && (await images.count()) === n0 + 3);

// ─── coin = proportions gardées ───
const b = await last.boundingBox();
await page.mouse.move(b.x + b.width, b.y + b.height);
await page.mouse.down();
await page.mouse.move(b.x + b.width + 90, b.y + b.height + 5, { steps: 5 });
await page.mouse.up();
const b2 = await last.boundingBox();
check('agrandie par un coin sans déformation', b2.width > b.width + 40 && Math.abs(b2.width / b2.height - 2) < 0.03);

// ─── remplacer ───
const before = await last.getAttribute('href');
await page.getByTestId('replace-image').click();
await toClipboard(await makePng(500, 500, '#7e22ce'));
await page.keyboard.press('Control+v');
await page.getByTestId('import-image').waitFor({ state: 'detached', timeout: 20000 });
check('image remplacée par collage', (await images.count()) === n0 + 3 && (await last.getAttribute('href')) !== before && Math.abs((await ratio(n0 + 2)) - 1) < 0.02);
await page.screenshot({ path: shots + 'images-planche.png' });

// ─── PDF + réouverture ───
const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.getByRole('button', { name: '⬇ PDF planche' }).click()]);
await dl.saveAs(shots + 'images.pdf');
await page.locator('.save-status', { hasText: '✓ Enregistré' }).waitFor({ timeout: 15000 });
const saved = await page.evaluate(async () => {
  const get = async (u) => (await (await fetch(u, { headers: { Authorization: 'Bearer tok' } })).json()).data;
  const list = await get('/api/v1/plans/project/p1/drawing-sets');
  return JSON.stringify(await get(`/api/v1/plans/drawing-sets/${list[0].id}`));
});
check('3 images importées dans le jeu enregistré, aucune adresse locale', (saved.match(/"imported":true/g) ?? []).length === 3 && !saved.includes('"blob:'));
check('aucune fenêtre d’erreur', dialogs.length === 0);
console.log('Erreurs :', errors, dialogs);
await browser.close();
process.exit(failed ? 1 : 0);
