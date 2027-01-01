import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:4000');
const outDir = process.argv[3] ?? join(tmpdir(), 'check-pages');
const widths = process.argv[4]?.split(',').map(Number);

const pages = {
  home: '/',
  post: '/how-to-deploy-to-aws-ecs-using-the-same-docker-tag-with-terraform/',
  about: '/about/',
  contact: '/contact/',
  category: '/category/devops/',
  tags: '/tags/',
  sent: '/contact/message-sent/',
  missing: '/404.html',
};

const viewports = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 899, height: 900 },
  { width: 1440, height: 900 },
].filter(({ width }) => !widths || widths.includes(width));

if (!viewports.length) throw new Error(`no viewport matches ${process.argv[4]}`);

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
    const start = box(firstContent.querySelector('img, h1:not(.visually-hidden), p, .tags')).top;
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

function checkHomeFirstScreen() {
  const problems = [];
  const header = document.querySelector('.bar-header').getBoundingClientRect();
  const intro = document.querySelector('.intro')?.getBoundingClientRect();
  const title = document.querySelector('#grid .post-title').getBoundingClientRect();
  if (!intro) return ['no intro on the homepage'];
  if (intro.top < header.bottom - 1) problems.push('the intro starts under the header');
  if (title.bottom > window.innerHeight) {
    problems.push(`newest post title ends at ${Math.round(title.bottom)}px`);
  }
  for (const category of document.querySelectorAll('.box-item > .category')) {
    const bar = category.getBoundingClientRect();
    const link = category.querySelector('a').getBoundingClientRect();
    if (link.top < bar.top - 1 || link.bottom > bar.bottom + 1) {
      problems.push('a card category falls outside its bar');
      break;
    }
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

function checkReading(width) {
  const problems = [];
  const green = 'rgb(0, 255, 65)';

  for (const element of document.querySelectorAll('body *')) {
    if (element.checkVisibility() && getComputedStyle(element).textShadow !== 'none') {
      problems.push(`text-shadow on ${element.tagName.toLowerCase()} ${element.className}`.trim());
      break;
    }
  }

  for (const heading of document.querySelectorAll('.post-content :is(h1, h2, h3, h4, h5, h6), .intro h1')) {
    if (getComputedStyle(heading).color === green) {
      problems.push(`green heading: ${heading.textContent.trim()}`);
      break;
    }
  }

  const prose = [...document.querySelectorAll('.post-content > p:not([class]), .post-content > :is(ul, ol) > li')]
    .filter((element) => element.checkVisibility() && element.textContent.trim());
  let widest = 0;
  for (const element of prose) {
    const style = getComputedStyle(element);
    const size = parseFloat(style.fontSize);
    const ratio = parseFloat(style.lineHeight) / size;
    if (/mono/i.test(style.fontFamily)) problems.push(`body text is monospace: ${style.fontFamily}`);
    if (size < 16 || size > 18) problems.push(`body text is ${size}px`);
    if (!(ratio >= 1.49 && ratio <= 1.71)) problems.push(`body line height is ${ratio.toFixed(2)}`);

    const range = document.createRange();
    range.selectNodeContents(element);
    const lines = [];
    for (const { top, bottom } of range.getClientRects()) {
      const middle = (top + bottom) / 2;
      if (!lines.some((line) => Math.abs(line - middle) < size / 2)) lines.push(middle);
    }
    if (lines.length >= 3) {
      widest = Math.max(widest, element.textContent.trim().length / lines.length);
    }
  }
  if (width >= 900 && widest > 80) problems.push(`${Math.round(widest)} characters per line`);

  return [...new Set(problems)];
}

function checkDetails(name) {
  const problems = [];
  const shown = (selector) => [...document.querySelectorAll(selector)]
    .filter((element) => element.checkVisibility());
  const size = (element) => {
    const { width, height } = element.getBoundingClientRect();
    return `${Math.round(width)}x${Math.round(height)}`;
  };
  const small = (element, least) => {
    const { width, height } = element.getBoundingClientRect();
    return width < least - 0.5 || height < least - 0.5;
  };

  const tags = shown('a[href*="/tags/#"], .tags a, .tag-title span, .related-tags');
  if (['home', 'post', 'category', 'tags'].includes(name) && !tags.length) problems.push('no tags found');
  for (const tag of tags) {
    const added = window.nativeComputedStyle(tag, '::before').content.replace(/^none$|^normal$|"/g, '');
    const text = added + tag.textContent.trim();
    if (text.split('#').length !== 2) {
      problems.push(`tag reads "${text}"`);
      break;
    }
  }

  const luminance = (color) => {
    const [r, g, b] = color.match(/[\d.]+/g).slice(0, 3).map((value) => {
      const channel = value / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const background = (element) => {
    for (let node = element; node; node = node.parentElement) {
      const color = getComputedStyle(node).backgroundColor;
      if (color !== 'rgba(0, 0, 0, 0)') return color;
    }
    return 'rgb(255, 255, 255)';
  };
  const icons = shown('.share svg');
  if (name === 'post' && icons.length !== 2) problems.push(`${icons.length} share icons`);
  for (const icon of icons) {
    const [darker, lighter] = [luminance(getComputedStyle(icon).fill), luminance(background(icon))]
      .sort((a, b) => a - b);
    const ratio = (lighter + 0.05) / (darker + 0.05);
    if (ratio < 3) problems.push(`share icon contrast is ${ratio.toFixed(2)}:1`);
  }

  const messages = shown('.content .container p');
  if (['sent', 'missing'].includes(name) && !messages.length) problems.push('no message text found');
  for (const line of messages) {
    const ratio = (luminance(getComputedStyle(line).color) + 0.05) / (luminance(background(line)) + 0.05);
    if (ratio < 7) problems.push(`message text contrast is ${ratio.toFixed(2)}:1`);
  }

  const entries = shown('.post-list a');
  if (name === 'tags' && !entries.length) problems.push('no posts found on the tags page');
  for (const link of entries) {
    const range = document.createRange();
    range.selectNode(link.firstChild);
    const gap = range.getBoundingClientRect().left - link.getBoundingClientRect().left;
    if (gap > 32) {
      problems.push(`tag page title starts ${Math.round(gap)}px from its marker`);
      break;
    }
    const date = link.querySelector('.entry-date');
    const space = link.getBoundingClientRect().right - date.getBoundingClientRect().right;
    if (date.checkVisibility() && Math.abs(space) > 1) {
      problems.push(`tag page date ends ${Math.round(space)}px from the right`);
      break;
    }
  }

  const copies = shown('.terminal-copy');
  if (name === 'post' && !copies.length) problems.push('no copy buttons found');
  const narrow = copies.find((button) => small(button, 44));
  if (narrow) problems.push(`copy button is ${size(narrow)}`);

  for (const link of shown('footer a')) {
    if (small(link, 24)) {
      const label = link.title || link.textContent.trim();
      problems.push(`footer link ${label} is ${size(link)}`);
    }
  }

  return problems;
}

function checkCovers(name) {
  const covers = [...document.querySelectorAll('.cover img[data-url], img.post-cover')];
  if (['home', 'post'].includes(name) && !covers.length) return ['no cover images found'];
  return covers
    .filter((image) => !image.naturalWidth
      || (image.dataset.url && !image.currentSrc.endsWith(image.dataset.url)))
    .map((image) => `cover did not load: ${image.dataset.url ?? image.src}`);
}

async function checkReducedMotion(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(200);
  const running = await page.evaluate(() => document.getAnimations()
    .filter((animation) => animation.playState === 'running')
    .filter((animation) => animation.effect.getTiming().iterations === Infinity)
    .map((animation) => animation.animationName));
  await page.emulateMedia({ reducedMotion: null });
  return [...new Set(running)].map((name) => `${name} still runs with reduced motion`);
}

async function checkReducedMotionSearch(page) {
  const problems = [];
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const trigger of ['click', 'Enter', 'Space']) {
    if (trigger === 'click') {
      await page.click('#search');
    } else {
      await page.focus('#search');
      await page.keyboard.press(trigger);
    }
    await page.waitForTimeout(500);
    await page.keyboard.type('docker');
    const typed = await page.inputValue('.search-field');
    if (typed !== 'docker') problems.push(`search field holds "${typed}" after ${trigger} with reduced motion`);
    await page.evaluate(() => { document.querySelector('.search-field').value = ''; });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  }
  await page.emulateMedia({ reducedMotion: null });
  return problems;
}

async function checkCopy(page) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base.origin });
  const button = page.locator('.terminal-copy').first();
  await button.click();
  await page.waitForTimeout(200);
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const text = await button.textContent();
  return text === 'copied' && copied.trim() ? [] : [`copy button says "${text}" after a click`];
}

async function checkPage(browser, name, path, viewport) {
  const label = `${name} at ${viewport.width}`;
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.addInitScript(() => { window.nativeComputedStyle = window.getComputedStyle.bind(window); });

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
    if (name === 'home' && [390, 1440].includes(viewport.width)) {
      problems.push(...await page.evaluate(checkHomeFirstScreen));
    }
    problems.push(...await page.evaluate(checkReading, viewport.width));
    problems.push(...await page.evaluate(checkDetails, name));
    problems.push(...await checkReducedMotion(page));
    await revealLazyContent(page);
    await page.waitForFunction(`(${checkCovers})('${name}').length === 0`, null, { timeout: 10000 }).catch(() => {});
    problems.push(...await page.evaluate(checkCovers, name));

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
    problems.push(...await checkReducedMotionSearch(page));
    if (name === 'post') problems.push(...await checkCopy(page));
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
