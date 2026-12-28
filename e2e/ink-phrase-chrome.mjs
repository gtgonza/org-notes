import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { seedAndOpen } from './fixture.mjs';

const server = process.env.ORG_NOTES_URL ? null : await preview({ preview: { host: '127.0.0.1', port: 0 } });
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const executablePath = process.env.CHROME_PATH || (existsSync(chrome) ? chrome : undefined);
const phrase = 'el precio de equilibrio';
const original = 'Con ' + phrase + ' sube la oferta y luego ' + phrase + ' baja al cierre.';
const tolerance = 4;
let browser;
try {
  if (server) process.env.ORG_NOTES_URL = server.resolvedUrls.local[0];
  browser = await chromium.launch({ executablePath });
  const page = await browser.newPage({ viewport: { width: 760, height: 920 }, hasTouch: true, serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const cdp = await page.context().newCDPSession(page);
  const paragraphs = page.locator('.live-editor p');
  const click = name => page.getByRole('button', { name, exact: true }).click();
  const pen = (type, x, y) => cdp.send('Input.dispatchMouseEvent', {
    type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, pointerType: 'pen', clickCount: 1, force: .45,
  });

  await seedAndOpen(page, '# Bug note\n\n' + original);
  await page.evaluate(() => document.fonts.ready);

  async function select(start, length = 0) {
    const p = paragraphs.first();
    await p.click();
    await p.evaluate((el, [from, size]) => {
      const n = el.firstChild;
      getSelection().setBaseAndExtent(n, from, n, from + size);
    }, [start, length]);
    await page.waitForTimeout(100);
  }

  async function measure() {
    return paragraphs.evaluateAll((nodes, target) => {
      const occurrences = [];
      for (const el of nodes) {
        const text = el.textContent;
        for (let i = text.indexOf(target); i !== -1; i = text.indexOf(target, i + target.length)) {
          const lines = [];
          // Measure just the words. Chromium can emit an extra trailing-space
          // rectangle at a soft wrap, which should not count as another line.
          for (const word of target.matchAll(/\S+/g)) {
            const range = document.createRange();
            range.setStart(el.firstChild, i + word.index);
            range.setEnd(el.firstChild, i + word.index + word[0].length);
            for (const rect of range.getClientRects()) {
              const last = lines.at(-1);
              if (last && Math.abs(last.y - rect.bottom) < 2) last.end = rect.right;
              else lines.push({ start: rect.left, end: rect.right, y: rect.bottom });
            }
          }
          occurrences.push(lines);
        }
      }
      const ink = [];
      for (const path of document.querySelectorAll('.direct-ink path')) {
        const matrix = path.getScreenCTM();
        const length = path.getTotalLength();
        const samples = Math.max(1, Math.ceil(length / 2));
        for (let i = 0; i <= samples; i++) {
          const { x, y } = path.getPointAtLength(i * length / samples).matrixTransform(matrix);
          let row = ink.find(line => Math.abs(line.y - y) < 4);
          if (!row) {
            row = { start: x, end: x, y };
            ink.push(row);
          }
          row.start = Math.min(row.start, x);
          row.end = Math.max(row.end, x);
        }
      }
      ink.sort((a, b) => a.y - b.y);
      return { occurrences, ink, paragraphs: nodes.length };
    }, phrase);
  }

  async function check(label, expectedLines, paragraphCount = 1) {
    await page.waitForTimeout(350);
    const result = await measure();
    const message = label + ' ' + JSON.stringify(result);
    assert.equal(result.paragraphs, paragraphCount, message);
    assert.equal(result.occurrences.length, expectedLines ? 2 : 1, message);
    const target = result.occurrences[1] ?? [];
    assert.equal(target.length, expectedLines, message);
    assert.equal(result.ink.length, expectedLines, message);
    for (const [i, line] of target.entries()) {
      const mark = result.ink[i];
      assert(Math.abs(mark.start - line.start) <= tolerance, 'left edge ' + message);
      assert(Math.abs(mark.end - line.end) <= tolerance, 'right edge ' + message);
      assert(Math.abs(mark.y - line.y - 1) <= tolerance, 'baseline ' + message);
    }
    console.log('Chrome pen OK:', label);
  }

  const initial = await measure();
  assert.equal(initial.occurrences[1].length, 1, 'The initial phrase must fit on one line');
  const { start, end, y } = initial.occurrences[1][0];
  await click('Escribir a mano');
  await pen('mousePressed', start, y + 1);
  for (let i = 1; i <= 30; i++) await pen('mouseMoved', start + (end - start) * i / 30, y + 1 + Math.sin(i / 3));
  await pen('mouseReleased', end, y + 1);
  await click('Listo');
  await check('second occurrence only', 1);
  await select(0);
  await page.keyboard.insertText('Hoy ');
  await check('prefix', 1);
  await page.reload({ waitUntil: 'networkidle' });
  await check('persisted range', 1);

  // Pick a prefix according to the installed font, without changing editor state.
  const prefix = await paragraphs.first().evaluate((el, target) => {
    const sample = el.cloneNode(false);
    sample.style.cssText = 'position:fixed;visibility:hidden;width:' + el.getBoundingClientRect().width + 'px';
    document.body.append(sample);
    try {
      const style = getComputedStyle(el);
      for (const key of ['font', 'letterSpacing', 'whiteSpace', 'textAlign', 'wordSpacing', 'hyphens']) sample.style[key] = style[key];
      for (let n = 1; n <= 24; n++) {
        const add = 'Más '.repeat(n);
        sample.textContent = add + el.textContent;
        const index = sample.textContent.lastIndexOf(target);
        const range = document.createRange();
        range.setStart(sample.firstChild, index);
        range.setEnd(sample.firstChild, index + target.length);
        const fragments = [...range.getClientRects()].filter(r => r.width > 12);
        if (fragments.length === 2 && fragments[1].top > fragments[0].bottom) return add;
      }
      return '';
    } finally { sample.remove() }
  }, phrase);
  assert(prefix, 'Could not find a two-line prefix');
  await select(0);
  await page.keyboard.insertText(prefix);
  await check('prefix splits phrase across two lines', 2);
  await page.keyboard.press('Control+z');
  await check('undo prefix', 1);

  for (const width of [520, 490, 550, 460, 580]) {
    await page.setViewportSize({ width, height: 920 });
    if ((await measure()).occurrences[1].length === 2) break;
  }
  await check('reflow on resize', 2);
  await page.setViewportSize({ width: 760, height: 920 });
  await check('rejoin on resize', 1);

  const index = ('Hoy ' + original).lastIndexOf(phrase);
  await select(index, phrase.length);
  await page.keyboard.press('Backspace');
  await check('delete only the underlined occurrence', 0);
  await page.keyboard.press('Control+z');
  await check('undo deletion', 1);
  await select(index);
  await page.keyboard.press('Enter');
  await check('split before phrase', 1, 2);
  await page.keyboard.press('Control+z');
  await check('undo split', 1);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server?.httpServer.close();
}
