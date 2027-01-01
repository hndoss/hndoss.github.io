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
  sent: '/contact/message-sent/',
};

const viewports = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 899, height: 900 },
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

function checkLayout() {
  const problems = [];
  const box = (element) => element.getBoundingClientRect();
  const shown = (element) => element && element.checkVisibility() && box(element).width > 0;
  const intersects = (a, b) => (
    a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1
  );

  const header = document.querySelector('.bar-header');
  const article = document.querySelector('.layout-sidebar > .main-content');
  const sidebar = document.querySelector('.layout-sidebar > .sidebar-left');

  const firstContent = document.querySelector('body > .content, body > .post');
  if (firstContent) {
    const start = box(firstContent.querySelector('img, h1:not(.visually-hidden), p')).top;
    if (start < box(header).bottom - 1) problems.push('the content starts under the header');
  }

  const blocks = Object.entries({ header, article, sidebar }).filter(([, element]) => shown(element));
  blocks.forEach(([first, a], index) => {
    for (const [second, b] of blocks.slice(index + 1)) {
      if (intersects(box(a), box(b))) problems.push(`${first} and ${second} boxes intersect`);
    }
  });

  const parts = [...header.querySelectorAll('.terminal-static, .terminal-interactive, .header-nav a, #search')]
    .filter(shown);
  parts.forEach((a, index) => {
    const { top, right, bottom, left } = box(a);
    const outer = box(header);
    if (top < outer.top || left < outer.left || right > outer.right + 1 || bottom > outer.bottom + 1) {
      problems.push(`${a.className || a.textContent.trim()} spills out of the header`);
    }
    for (const b of parts.slice(index + 1)) {
      if (intersects(box(a), box(b))) {
        problems.push(`header items overlap: ${a.textContent.trim()} and ${b.textContent.trim()}`);
      }
    }
  });

  const words = [...header.querySelectorAll('.header-nav a')].filter(shown).map((a) => a.textContent.trim());
  if (words.join(' ') !== 'Home About Contact Feed') {
    problems.push(`header links are "${words.join(' ')}", not "Home About Contact Feed"`);
  }

  const targets = [...header.querySelectorAll('.header-nav a, #search')];
  for (const target of targets) {
    const { width, height } = box(target);
    if (width < 44 || height < 44) {
      problems.push(`${target.textContent.trim()} target is ${Math.round(width)}x${Math.round(height)}`);
    }
  }

  const headings = document.querySelectorAll('h1').length;
  if (headings !== 1) problems.push(`${headings} h1 elements`);
  if (document.body.innerText.includes('[=]')) problems.push('the [=] menu button is still there');

  if (article && sidebar) {
    if (!(article.compareDocumentPosition(sidebar) & Node.DOCUMENT_POSITION_FOLLOWING)) {
      problems.push('the sidebar comes before the article');
    }
  }

  return problems;
}

function checkFirstScreen() {
  const problems = [];
  const title = document.querySelector('.post-content .post-title').getBoundingClientRect();
  const paragraph = document.querySelector('.post-content > p:not([class])').getBoundingClientRect();
  if (title.bottom > window.innerHeight) problems.push(`post title ends at ${Math.round(title.bottom)}px`);
  if (paragraph.top + 28 > window.innerHeight) {
    problems.push(`first paragraph starts at ${Math.round(paragraph.top)}px`);
  }
  return problems;
}

function checkZoomedHeader() {
  const problems = [];
  const header = document.querySelector('.bar-header').getBoundingClientRect();
  for (const target of document.querySelectorAll('.header-nav a, #search')) {
    target.focus();
    const { top, right, bottom, left } = target.getBoundingClientRect();
    if (top < header.top - 1 || left < -1 || right > window.innerWidth + 1 || bottom > header.bottom + 1) {
      problems.push(`${target.textContent.trim()} is out of reach at 200% text size`);
    }
  }
  return problems;
}

async function checkKeyboard(page) {
  const problems = [];
  const searchIsOpen = () => page.evaluate(
    () => document.querySelector('.search-form').classList.contains('active'),
  );
  const searchButtonHasFocus = () => page.evaluate(() => document.activeElement.id === 'search');
  const searchFieldIsHidden = () => page.evaluate(
    () => !document.querySelector('.search-field').checkVisibility({ visibilityProperty: true }),
  );

  await page.waitForTimeout(500);
  await page.evaluate(() => window.scrollTo(0, 0));

  const order = [];
  for (let presses = 0; presses < 12; presses += 1) {
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => {
      const element = document.activeElement;
      if (!element.closest('.bar-header')) return null;
      const { top, left, height } = element.getBoundingClientRect();
      return { name: element.id || element.textContent.trim(), middle: top + height / 2, left };
    });
    if (focused) order.push(focused);
    if (focused?.name === 'search') break;
  }

  if (order.at(-1)?.name !== 'search') return ['Tab never reaches the search button'];

  const reached = order.map(({ name }) => name);
  for (const word of ['Home', 'About', 'Contact', 'Feed']) {
    if (!reached.includes(word)) problems.push(`Tab never reaches ${word}`);
  }

  if (await page.isVisible('#terminal-input')) {
    await page.focus('#terminal-input');
    await page.keyboard.press('Shift+Tab');
    if (await page.evaluate(() => document.activeElement.id === 'terminal-input')) {
      problems.push('Shift+Tab cannot leave the terminal input');
    }
  }

  order.slice(1).forEach((next, index) => {
    const previous = order[index];
    const sameRow = Math.abs(next.middle - previous.middle) < 20;
    if (sameRow ? next.left < previous.left : next.middle < previous.middle) {
      problems.push(`focus moves from ${previous.name} back to ${next.name}`);
    }
  });

  if (!(await searchFieldIsHidden())) problems.push('the closed search field is still focusable');

  for (const key of ['Enter', 'Space']) {
    await page.focus('#search');
    await page.keyboard.press(key);
    await page.waitForTimeout(500);
    const typing = await page.evaluate(() => document.activeElement.classList.contains('search-field'));
    if (!(await searchIsOpen()) || !typing) problems.push(`${key} does not open search`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    if (await searchIsOpen()) problems.push(`Escape does not close search after ${key}`);
    if (!(await searchButtonHasFocus())) {
      problems.push(`focus does not return to search after ${key} and Escape`);
    }
  }

  await page.click('#search');
  await page.waitForTimeout(500);
  if (!(await searchIsOpen())) problems.push('a click does not open search');
  await page.click('.icon-remove-sign');
  await page.waitForTimeout(500);
  if (await searchIsOpen()) problems.push('the close icon does not close search');
  if (!(await searchButtonHasFocus())) problems.push('the close icon does not return focus to search');

  return problems;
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
    const problems = await page.evaluate(checkLayout);
    if (name === 'post' && viewport.width === 390) {
      problems.push(...await page.evaluate(checkFirstScreen));
    }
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

    problems.push(...await checkKeyboard(page));
    if (viewport.width === 320) {
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      problems.push(...await page.evaluate(checkZoomedHeader));
    }
    failures.push(...problems.map((problem) => `${label}: ${problem}`));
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
