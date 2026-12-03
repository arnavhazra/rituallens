import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, extname, basename } from 'node:path';
import { chromium } from 'playwright';

const root = resolve('design-handoff/final');
const manifest = JSON.parse(await readFile(resolve(root, 'manifest.json'), 'utf8'));
const server = createServer(async (req, res) => {
  const file = basename(new URL(req.url, 'http://localhost').pathname) || 'index.html';
  if (!/^[a-zA-Z0-9.-]+\.(html|png)$/.test(file)) { res.writeHead(404).end(); return; }
  try {
    res.setHeader('Content-Type', extname(file) === '.png' ? 'image/png' : 'text/html; charset=utf-8');
    res.end(await readFile(resolve(root, file)));
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = [];
try {
  for (const screen of manifest) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const [width, height] of [[1440, 900], [1280, 800], [1024, 768]]) {
      await page.setViewportSize({ width, height });
      await page.goto(`${origin}/${screen.slug}.html`, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      const findings = await page.evaluate(() => {
        const visible = el => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== 'hidden';
        const controls = [...document.querySelectorAll('button,a,input,select,summary')].filter(visible);
        const isSkip = el => /skip to content/i.test(el.textContent);
        return {
          documentWidth: document.documentElement.scrollWidth,
          overflow: document.documentElement.scrollWidth > innerWidth,
          title: document.querySelector('h1')?.textContent.replace(/\s+/g, ' ').trim(),
          activeNav: [...document.querySelectorAll('header [aria-current="page"]')].map(el => el.textContent.trim()),
          placeholderLinks: [...document.querySelectorAll('a')].filter(el => !el.getAttribute('href') || el.getAttribute('href') === '#').map(el => el.textContent.trim()),
          unnamedControls: controls.filter(el => !(el.getAttribute('aria-label') || el.textContent.trim() || el.labels?.length)).map(el => el.outerHTML.slice(0, 160)),
          shortControls: controls.filter(el => !isSkip(el) && el.getBoundingClientRect().height < 40).map(el => ({ text: el.textContent.replace(/\s+/g, ' ').trim().slice(0, 70), height: Math.round(el.getBoundingClientRect().height) })),
          skipLink: [...document.querySelectorAll('a')].some(el => /skip to/i.test(el.textContent)),
          primaryActions: [...document.querySelectorAll('button,a')].filter(el => {
            const bg = getComputedStyle(el).backgroundColor;
            return visible(el) && ['rgb(66, 214, 202)', 'rgb(45, 212, 191)'].includes(bg);
          }).map(el => ({ text: el.textContent.replace(/\s+/g, ' ').trim(), bottom: Math.round(el.getBoundingClientRect().bottom), inFirstViewport: el.getBoundingClientRect().bottom <= innerHeight })),
          detailsCount: document.querySelectorAll('details').length,
          helpControl: [...document.querySelectorAll('header button,header a')].some(el => el.textContent.trim() === 'Help'),
        };
      });
      const interaction = await page.evaluate(async () => {
        const sleep = ms => new Promise(r => setTimeout(r, ms));
        const help = [...document.querySelectorAll('header button,header a')].find(el => el.textContent.trim() === 'Help');
        const modal = document.getElementById('help-modal');
        if (!help || !modal) return { helpModal: 'missing' };
        help.click();
        await sleep(30);
        const opened = getComputedStyle(modal).display !== 'none' && !modal.hidden;
        const activeInside = modal.contains(document.activeElement);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await sleep(30);
        const closed = getComputedStyle(modal).display === 'none' || modal.hidden;
        const focusReturned = document.activeElement === help;
        return { helpModal: opened && activeInside && closed && focusReturned ? 'pass' : 'fail', opened, activeInside, closed, focusReturned };
      });
      const disclosure = await page.evaluate(async () => {
        const sleep = ms => new Promise(r => setTimeout(r, ms));
        const button = document.querySelector('[aria-controls][aria-expanded]');
        if (!button) return { status: 'not-present' };
        const panel = document.getElementById(button.getAttribute('aria-controls'));
        if (!panel) return { status: 'missing-panel' };
        const panelVisible = () => !panel.hidden && !panel.classList.contains('hidden') && getComputedStyle(panel).display !== 'none';
        const initiallyOpen = button.getAttribute('aria-expanded') === 'true' && panelVisible();
        button.click();
        await sleep(20);
        const afterFirst = button.getAttribute('aria-expanded') === 'true' && panelVisible();
        button.click();
        await sleep(20);
        const afterSecond = button.getAttribute('aria-expanded') === 'true' && panelVisible();
        const pass = afterFirst === !initiallyOpen && afterSecond === initiallyOpen;
        return { status: pass ? 'pass' : 'fail', initiallyOpen, afterFirst, afterSecond };
      });
      report.push({ screen: screen.title, slug: screen.slug, width, height, ...findings, interaction, disclosure, errors: [...new Set(errors)] });
      console.log(`${screen.slug} ${width}: overflow=${findings.overflow} nav=${findings.activeNav.join('/')} links=${findings.placeholderLinks.length} short=${findings.shortControls.length} errors=${report.at(-1).errors.length} help=${interaction.helpModal}`);
    }
    await page.close();
  }
  await writeFile(resolve(root, 'audit.json'), JSON.stringify(report, null, 2));
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
