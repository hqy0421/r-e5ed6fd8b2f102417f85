import assert from 'node:assert/strict';
import { access, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { serve } from '../scripts/serve.mjs';

const args = process.argv.slice(2);
const evidenceFile = args[0] === '--evidence' && args[1];
const candidates = [
  process.env.BROWSER_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
let executable;
for (const candidate of candidates) {
  try {
    await access(candidate);
    executable = candidate;
    break;
  } catch {}
}
if (!executable) throw new Error('Set BROWSER_PATH to installed Chromium, Chrome or Edge');

const server = await serve(0);
const evidence = {
  executable,
  url: server.url,
  cases: [],
};
let browser;
try {
  browser = await chromium.launch({
    executablePath: executable,
    headless: true,
    args: ['--disable-background-timer-throttling'],
  });
  evidence.version = browser.version();
  const page = await browser.newPage({ viewport: { width: 1390, height: 930 }, acceptDownloads: true });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: server.url });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400) errors.push(response.status() + ' ' + response.url());
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await page.goto(server.url);
  const status = text => page.waitForFunction(value => document.querySelector('#status').textContent.includes(value), text);
  const scrollTop = () => page.locator('#viewport').evaluate(node => node.scrollTop);
  const reading = key => page.locator('.reading[data-key="' + key + '"]');
  const box = key => reading(key).evaluate(node => {
    const viewport = document.querySelector('#viewport');
    const rect = node.getBoundingClientRect();
    return {
      top: rect.top - viewport.getBoundingClientRect().top,
      height: rect.height,
      viewport: viewport.clientHeight,
    };
  });
  const sample = async () => {
    await page.locator('#snapshot').click();
    return page.locator('#window-facts').evaluate(facts =>
      Object.fromEntries([...facts.querySelectorAll('dt')].map(node => [node.textContent, node.nextElementSibling.textContent])));
  };
  const frameSettle = () => page.evaluate(() =>
    new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const viewportState = () => page.locator('#viewport').evaluate(node => ({
    top: node.scrollTop,
    viewport: node.clientHeight,
    extent: node.scrollHeight - node.clientHeight,
  }));
  const lastLineBox = key => reading(key).evaluate(node => {
    const viewport = document.querySelector('#viewport');
    const rect = node.getBoundingClientRect();
    const frame = viewport.getBoundingClientRect();
    return {
      bottom: rect.bottom - frame.top,
      viewport: viewport.clientHeight,
      within: rect.bottom <= frame.top + viewport.clientHeight + 1 &&
        rect.bottom >= frame.top - 1,
    };
  });
  async function download(button) {
    const pending = page.waitForEvent('download');
    await page.locator(button).click();
    const result = await pending;
    const chunks = [];
    for await (const chunk of await result.createReadStream()) chunks.push(chunk);
    return JSON.parse(Buffer.concat(chunks));
  }

  await status('Opened Estuary Survey Field Manual');
  await page.waitForFunction(() => Number(document.querySelector('#window-facts dt:nth-last-of-type(2) + dd').textContent) > 0);
  const initial = await sample();
  const resident = await page.locator('.reading').count();
  assert.ok(resident > 2 && resident < 20);
  assert.ok(Number(initial['Observer deliveries']) > 0);
  const initialTop = await scrollTop();
  assert.equal(initialTop, 0);
  evidence.cases.push({ case: 'initial residency', resident, facts: initial });

  const selected = await reading('reading-1').locator('p').first().evaluate(node => {
    const range = document.createRange();
    range.selectNodeContents(node);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    return node.textContent;
  });
  await page.locator('#copy-selection').click();
  await status('Copied ' + selected.length);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), selected);
  await page.evaluate(() => window.getSelection().removeAllRanges());
  evidence.cases.push({ case: 'native selection copy', characters: selected.length });

  await page.locator('#chapter-list button').nth(7).click();
  await status('Arrived · Western Pools');
  const cold = await box('reading-141');
  assert.ok(Math.abs(cold.top) <= 2);
  assert.ok(await scrollTop() > 10000);
  assert.equal(await reading('reading-1').count(), 0);
  await page.locator('#back').click();
  await status('Arrived · Freshwater Gate');
  assert.ok(Math.abs((await box('reading-1')).top) <= 2);
  await page.locator('#forward').click();
  await status('Arrived · Western Pools');
  evidence.cases.push({ case: 'cold chapter and history', target: 'reading-141', box: cold, restoredTop: await scrollTop() });

  await page.locator('#back').click();
  await status('Arrived · Freshwater Gate');
  await page.locator('#page-down').click();
  await page.waitForFunction(() => document.querySelector('#viewport').scrollTop > 200);
  await page.locator('[data-pane="marks"]').click();
  await page.locator('#mark-label').fill('Reference point');
  await page.locator('#mark-form button').click();
  await status('Saved reading mark');
  const saved = await scrollTop();
  await page.reload();
  await status('Opened Estuary Survey Field Manual');
  await page.locator('[data-pane="marks"]').click();
  await page.getByRole('button', { name: 'Reference point' }).click();
  await status('Arrived · Freshwater Gate');
  const restored = await scrollTop();
  assert.ok(Math.abs(saved - restored) <= 2);
  await page.locator('#manual-file').setInputFiles(fileURLToPath(new URL('../app/samples/estuary-revised.json', import.meta.url)));
  await page.waitForFunction(() => document.querySelector('#edition').textContent === 'Edition 2026.2');
  await page.locator('[data-pane="marks"]').click();
  assert.equal(await page.getByRole('button', { name: 'Reference point' }).isDisabled(), true);
  evidence.cases.push({ case: 'saved position and edition guard', saved, restored, revisedDisabled: true });

  await page.reload();
  await status('Opened Estuary Survey Field Manual');
  await page.locator('[data-pane="find"]').click();
  await page.locator('#query').fill('Handover 4');
  await page.locator('#matches button').first().click();
  await status('Arrived · Freshwater Gate / Reference post');
  await reading('reading-4').locator('button').click();
  await page.waitForFunction(() => document.querySelector('[data-key="reading-4"] button')?.getAttribute('aria-expanded') === 'true');
  const expanded = await box('reading-4');
  await reading('reading-4').locator('button').click();
  const compact = await box('reading-4');
  assert.ok(expanded.height > compact.height + 100);
  await page.locator('#audit-open').click();
  assert.match(await page.locator('#audit-coverage').innerText(), /of 240 readings measured/);
  const audit = await download('#audit-export');
  assert.ok(audit.all.measured > 0);
  assert.equal(audit.all.count, 240);
  await page.locator('#audit-next-unknown').click();
  await status('Arrived ·');
  assert.equal(await page.locator('#height-audit').evaluate(node => node.open), false);
  evidence.cases.push({
    case: 'real note reflow and height audit',
    expanded: expanded.height,
    compact: compact.height,
    measured: audit.all.measured,
    absoluteResidualP95: audit.all.absolute.p95,
  });

  await page.setViewportSize({ width: 980, height: 930 });
  await page.waitForFunction(width => document.querySelector('#viewport').clientWidth < width, audit.width);
  await page.locator('#audit-open').click();
  if (!(await page.locator('#audit-heading').innerText()).includes('pass ' + (audit.epoch + 1))) {
    await page.waitForFunction(() => document.querySelector('#window-facts').textContent.includes('Content width'));
    await page.locator('#audit-refresh').click();
  }
  const narrow = await download('#audit-export');
  assert.ok(narrow.width < audit.width);
  assert.equal(narrow.epoch, audit.epoch + 1);
  await page.locator('#audit-close').click();
  await page.setViewportSize({ width: 1390, height: 930 });
  await page.waitForFunction(width => document.querySelector('#viewport').clientWidth === width, audit.width);
  evidence.cases.push({
    case: 'new width measurement pass',
    widths: [audit.width, narrow.width],
    epochs: [audit.epoch, narrow.epoch],
    narrowMeasured: narrow.all.measured,
  });

  // Bottom following: a long note opened at the document end keeps its final
  // line visible, while a reader who paged away is never dragged back down.
  await page.locator('[data-pane="outline"]').click();
  const lastChapter = page.locator('#chapter-list button').nth(11);
  await lastChapter.evaluate(node => {
    const sidebar = document.querySelector('.sidebar');
    sidebar.scrollTop = node.offsetTop + node.offsetHeight - sidebar.clientHeight;
  });
  await lastChapter.dispatchEvent('click');
  await status('Arrived · Final Soundings');
  // Page to the document end through the real control so the parked state is
  // established by genuine reader movement rather than an out-of-range scroll.
  await page.locator('#viewport').click();
  for (let i = 0; i < 40; i++) {
    await page.locator('#page-down').click();
    const reached = await page.locator('#viewport').evaluate(node =>
      Math.abs(node.scrollTop - (node.scrollHeight - node.clientHeight)) <= 1);
    if (reached) break;
  }
  // Cold blocks keep reporting measured heights after the last page turn, so
  // wait until the parked position is stable across consecutive frames.
  await page.waitForFunction(() => {
    const node = document.querySelector('#viewport');
    return Math.abs(node.scrollTop - (node.scrollHeight - node.clientHeight)) <= 1;
  });
  await frameSettle();
  const parked = await viewportState();
  assert.ok(Math.abs(parked.top - parked.extent) <= 1);
  const lastNoteToggle = reading('reading-239').locator('button');
  await lastNoteToggle.click();
  await page.waitForFunction(() => document.querySelector('[data-key="reading-239"] button')
    ?.getAttribute('aria-expanded') === 'true');
  await frameSettle();
  const grown = await viewportState();
  assert.ok(grown.extent > parked.extent + 100);
  assert.ok(Math.abs(grown.top - grown.extent) <= 1, 'final line must stay pinned at the bottom');
  const pinnedLine = await lastLineBox('reading-239');
  assert.ok(pinnedLine.within && pinnedLine.bottom <= pinnedLine.viewport + 1);
  const collapseScroll = (await viewportState()).top;
  await lastNoteToggle.click();
  await page.waitForFunction(() => document.querySelector('[data-key="reading-239"] button')
    ?.getAttribute('aria-expanded') === 'false');
  await frameSettle();
  const shrunk = await viewportState();
  assert.ok(shrunk.extent < grown.extent - 100);
  assert.ok(Math.abs(shrunk.top - shrunk.extent) <= 1, 'collapsing must not leave a blank gap');
  assert.ok(Math.abs(shrunk.top - collapseScroll) > 50, 'the end must retract with the note');
  evidence.cases.push({ case: 'bottom note follow on expand and collapse', parked, grown, shrunk });

  // A short note that fits one screen never moves the viewport while toggling.
  // Reach reading-234 through Find (the same real path as an outline/search
  // jump) so the virtual window mounts and measures it deterministically.
  const shortKey = 'reading-234';
  await page.locator('[data-pane="find"]').click();
  await page.locator('#query').fill('Stone shelf');
  await page.locator('#matches button', { hasText: 'Final Soundings' }).first().click();
  await status('Arrived · Final Soundings / Stone shelf');
  await reading(shortKey).first().waitFor({ state: 'attached' });
  await frameSettle();
  const beforeShort = await viewportState();
  await reading(shortKey).locator('button').click();
  await frameSettle();
  const openShort = await viewportState();
  assert.ok(Math.abs(openShort.top - beforeShort.top) <= 1, 'short note expansion must not jump');
  await reading(shortKey).locator('button').click();
  await frameSettle();
  assert.ok(Math.abs((await viewportState()).top - beforeShort.top) <= 1, 'short note collapse must not jump');
  evidence.cases.push({ case: 'short note stays put', top: beforeShort.top });

  // Page up leaves the end; later growth there must not pull the reader down.
  // Re-establish the parked state with real page turns rather than an
  // out-of-range programmatic scroll, whose delayed native event would race
  // the navigation commits.
  for (let i = 0; i < 40; i++) {
    const atEnd = await page.locator('#viewport').evaluate(node =>
      Math.abs(node.scrollTop - (node.scrollHeight - node.clientHeight)) <= 1);
    if (atEnd) break;
    await page.locator('#page-down').click();
    await frameSettle();
  }
  await frameSettle();
  // Capture the topmost visible reading at the parked end: it holds the anchor
  // that a back navigation is guaranteed to restore even if the end grows later.
  const parkedKey = await page.locator('#viewport').evaluate(() => {
    const viewport = document.querySelector('#viewport');
    const frame = viewport.getBoundingClientRect();
    let key = null;
    let topmost = Infinity;
    for (const node of document.querySelectorAll('.reading')) {
      const rect = node.getBoundingClientRect();
      if (rect.bottom > frame.top && rect.top < frame.bottom && rect.top < topmost) {
        topmost = rect.top;
        key = node.dataset.key;
      }
    }
    return key;
  });
  assert.ok(parkedKey, 'a reading is visible at the parked end');
  await page.locator('#page-up').click();
  await frameSettle();
  const afterPageUp = await viewportState();
  assert.ok(afterPageUp.extent - afterPageUp.top > 400, 'page up must leave the document end');
  await lastNoteToggle.click();
  await frameSettle();
  const whileAway = await viewportState();
  assert.ok(Math.abs(whileAway.top - afterPageUp.top) <= 1, 'distant growth cannot drag to the bottom');
  assert.ok(whileAway.extent - whileAway.top > 400);
  // The back trail restores the pre-page-turn anchor content even though the
  // end grew taller after leaving it.
  await page.locator('#back').click();
  await status('Arrived ·');
  // The virtual window reconciles across several measured frames and a block
  // can mount then evict transiently. Poll until the anchor block is visible on
  // several consecutive samples rather than trusting a single frame.
  await page.waitForFunction(async key => {
    const viewport = document.querySelector('#viewport');
    const frame = viewport.getBoundingClientRect();
    const visible = () => {
      const node = document.querySelector('[data-key="' + key + '"]');
      if (!node) return false;
      const rect = node.getBoundingClientRect();
      return rect.bottom > frame.top + 1 && rect.top < frame.bottom - 1;
    };
    for (let i = 0; i < 4; i++) {
      if (!visible()) return false;
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    return true;
  }, parkedKey);
  await frameSettle();
  const backState = await viewportState();
  // Absorb transient eviction while the virtual window settles by polling for
  // the anchor block's visibility instead of sampling a single frame.
  const backVisible = await page.waitForFunction(key => {
    const viewport = document.querySelector('#viewport');
    const frame = viewport.getBoundingClientRect();
    const node = document.querySelector('[data-key="' + key + '"]');
    if (!node) return false;
    const rect = node.getBoundingClientRect();
    return rect.bottom > frame.top + 1 && rect.top < frame.bottom - 1;
  }, parkedKey, { timeout: 8000 })
    .then(() => true)
    .catch(() => false);
  assert.ok(backVisible, 'back must bring the pre-page-turn end content back into view');
  await lastNoteToggle.click();
  await frameSettle();
  evidence.cases.push({
    case: 'page up is sticky and back restores the end',
    parkedKey,
    afterPageUp: afterPageUp.top,
    whileAway: whileAway.top,
    backTop: (await viewportState()).top,
  });

  await page.locator('#stations').fill('5');
  await page.locator('#frames').fill('10');
  await page.locator('#start-walk').click();
  await page.waitForFunction(() => document.querySelector('#walk-status').textContent.startsWith('complete ·'));
  const walk = await download('#export-walk');
  assert.equal(walk.stations.length, 5);
  const walkFacts = walk.stations.map(station => {
    assert.equal(station.move.ok, true);
    assert.ok(station.readings.every(reading => reading.present && reading.targetHeight > 0));
    assert.equal(station.readings.length, 10);
    assert.ok(station.timing.intervals.count >= 5);
    return {
      key: station.key,
      status: station.status,
      arrivalMs: station.move.elapsed,
      intervals: station.timing.intervals,
      nodes: Math.max(...station.readings.map(reading => reading.nodes)),
      resident: Math.max(...station.readings.map(reading => reading.resident)),
      layoutReadMaxMs: Math.max(...station.readings.map(reading => reading.layoutReadMs)),
      readings: station.readings,
    };
  });
  evidence.cases.push({ case: 'measured station walk', stations: walkFacts });
  evidence.environment = walk.environment;

  await page.locator('#page-up').click();
  await page.locator('#capture-duration').fill('2');
  await page.locator('#trace-start').click();
  for (const delta of [-650, -710, -590, 360, -430]) {
    await page.locator('#viewport').evaluate((node, pixels) => {
      node.scrollTop += pixels;
      return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, delta);
  }
  await page.waitForFunction(() => document.querySelector('#trace-result').hidden === false);
  const trace = await download('#trace-save');
  assert.equal(trace.eligibility.ok, true);
  assert.ok(trace.analysis.mounted > 0 && trace.analysis.evicted > 0);
  assert.ok(trace.analysis.backwardPixels > 1200);
  assert.ok(trace.timing.intervals.count > 10);
  const traceDone = await scrollTop();
  await page.locator('#trace-revisit').click();
  await page.waitForFunction(before =>
    Math.abs(document.querySelector('#viewport').scrollTop - before) > 500, traceDone);
  evidence.cases.push({
    case: 'scroll trace and checkpoint',
    samples: trace.analysis.samples,
    mounted: trace.analysis.mounted,
    evicted: trace.analysis.evicted,
    travel: trace.analysis.forwardPixels + trace.analysis.backwardPixels,
    nodePeak: trace.analysis.nodes.max,
    readCost: trace.analysis.readCosts,
    intervals: trace.timing.intervals,
    checkpoints: trace.analysis.peaks,
  });

  const supported = await cdp.send('Performance.getMetrics');
  evidence.chromiumMetrics = Object.fromEntries(supported.metrics
    .filter(item => ['Nodes', 'LayoutCount', 'RecalcStyleCount', 'LayoutDuration', 'RecalcStyleDuration', 'TaskDuration'].includes(item.name))
    .map(item => [item.name, item.value]));
  assert.ok(evidence.chromiumMetrics.LayoutCount > 0);
  assert.equal(errors.length, 0, errors.join('\n'));
  if (evidenceFile) await writeFile(evidenceFile, JSON.stringify(evidence, null, 2) + '\n');
  console.log('Chromium ' + evidence.version + ' · ' + evidence.cases.length + ' cases');
  for (const item of evidence.cases) console.log('ok · ' + item.case);
} finally {
  await browser?.close();
  await server.close();
}
