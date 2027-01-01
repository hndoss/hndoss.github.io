import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:4000');
const outDir = process.argv[3] ?? join(tmpdir(), 'check-pages');

const pages = {
  home: '/',
  post: '/how-to-deploy-to-aws-ecs-using-the-same-docker-tag-with-terraform/',
  about: '/about/',
  contact: '/contact/',
};

const viewports = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
];

const failures = [];
const thirdParty = [];

async function revealLazyContent(page) {
  await page.evaluate(async () => {
    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    for (let top = 0; top < document.body.scrollHeight; top += window.innerHeight / 2) {
      window.scrollTo(0, top);
      await pause(100);
    }
    window.scrollTo(0, 0);
    await pause(1000);
  });
}

async function checkPage(browser, name, path, viewport) {
  const label = `${name} at ${viewport.width}`;
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();

  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const { url } = message.location();
    const list = url && new URL(url).origin !== base.origin ? thirdParty : failures;
    list.push(`${label}: console error: ${message.text()} ${url}`);
  });
  page.on('pageerror', (error) => failures.push(`${label}: page error: ${error.message}`));

  try {
    const response = await page.goto(new URL(path, base).href, { waitUntil: 'load', timeout: 30000 });
    if (!response.ok()) failures.push(`${label}: HTTP ${response.status()}`);
    await page.evaluate(() => document.fonts.ready);
    await revealLazyContent(page);

    await page.screenshot({
      path: join(outDir, `${name}-${viewport.width}.png`),
      fullPage: true,
      animations: 'disabled',
    });

    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    if (scrollWidth > viewport.width) {
      failures.push(`${label}: horizontal scroll, content is ${scrollWidth}px wide`);
    }
  } catch (error) {
    failures.push(`${label}: ${error.message}`);
  } finally {
    await context.close();
  }
}

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium' });

try {
  for (const viewport of viewports) {
    await Promise.all(
      Object.entries(pages).map(([name, path]) => checkPage(browser, name, path, viewport)),
    );
  }
} finally {
  await browser.close();
}

for (const failure of failures) console.error(failure);
if (thirdParty.length) console.log(`ignored ${thirdParty.length} third-party console errors`);
const total = Object.keys(pages).length * viewports.length;
console.log(`${total} page views, ${failures.length} failures, screenshots in ${outDir}`);
process.exitCode = failures.length ? 1 : 0;
