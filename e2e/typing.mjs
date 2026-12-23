import { chromium } from 'playwright';
import { seedAndOpen } from './fixture.mjs';
import assert from 'node:assert/strict';

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--disable-gpu'] });
try {
  for (const count of [20, 1000]) {
    const page = await browser.newPage({serviceWorkers: 'block'});
    const failures = [];
    page.on('pageerror', e => failures.push(e.message));
    const paragraph = 'texto '.repeat(49) + 'fin';
    const body = Array.from({length: count}, (_, i) =>
      (i % 10 ? '' : '# Parte ' + i + '\n\n') + paragraph).join('\n\n') + '\n\nEscritura';
    await seedAndOpen(page, body);
    const end = page.locator('.live-editor p').last();
    await end.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' inicio');
    await page.evaluate(() => {
      window.costs = [];
      const target = document.querySelector('.live-editor');
      target.addEventListener('keydown', e => {
        if (e.key.length !== 1) return;
        const start = performance.now();
        target.addEventListener('input', () => {
          setTimeout(() => window.costs.push(performance.now() - start), 0);
        }, { once: true });
      }, true);
    });
    const text = ' escribir sin pausa '.repeat(4);
    const start = Date.now();
    const interval = Number(process.env.TYPING_INTERVAL ?? 0);
    for (const key of interval ? text : [text]) {
      await page.keyboard.type(key);
      if (interval) await page.waitForTimeout(interval);
    }
    const ms = Date.now() - start;
    await page.waitForTimeout(400);
    const samples = await page.evaluate(() => window.costs.sort((a,b) => a-b));
    const quantile = p => Math.round(samples[Math.floor(p*samples.length)] * 10)/10;
    console.log(JSON.stringify({paragraphs: count, interval, keys:text.length, ms, samples:samples.length, median:quantile(.5),p95:quantile(.95)}));
    assert.equal(samples.length, text.length);
    // Catch stalls without assuming the same processor on every CI runner.
    if (!interval) {
      assert(ms < (count < 100 ? 4000 : 12000), 'typing burst stalled');
      assert(quantile(.95) < 500, 'slow keyboard-to-task latency');
    }
    assert.equal((await end.textContent()).replaceAll('\u00a0',' '), 'Escritura inicio'+text);
    assert.deepEqual(failures, []);
    await page.close();
  }
} finally {
  await browser.close();
}
