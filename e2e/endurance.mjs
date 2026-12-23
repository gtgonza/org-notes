import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { seedAndOpen } from './fixture.mjs';

const browser = await chromium.launch({executablePath:process.env.CHROME_PATH});
try {
  const page = await browser.newPage({serviceWorkers:'block'});
  const cdp = await page.context().newCDPSession(page);
  const samples = [];
  const errors = [];
  page.on('pageerror',error => errors.push(error.message));
  await page.clock.install();
  await seedAndOpen(page,'# Prueba\n\nInicio\n\n- Base\n- Trabajo\n- Final');
  const editor = page.locator('.live-editor');
  const key = k => page.keyboard.press(k);
  const work = editor.locator('li p',{hasText:'Trabajo'});
  await work.click();
  await key('End');
  for (let i = 0; i < 120; i++) {
    await key('Tab');
    await page.keyboard.type(' ' + i);
    await key('Shift+Tab');
    await key('Enter');
    await page.keyboard.type('Nota ' + i + ' $x+' + i + '$');
    await key('Home');
    await key('Shift+End');
    await key('ArrowRight');
    await key('End');
    await key('!');
    await key('Backspace');
    await key('Alt+ArrowUp');
    await key('Control+z');
    await key('Control+Shift+z');
    // Advance application timers between bursts, not wall-clock time.
    await page.clock.fastForward(60000);
    if (i % 10 === 9) {
      assert.equal(await editor.locator('.live-math').count(), i+1);
      assert.equal(await editor.locator('li').count(),i+4);
      assert.equal(await editor.locator('li').last().innerText(),'Final');
      assert.equal(await page.evaluate(()=>getSelection().isCollapsed),true);
      if (i % 30 === 29) {
        await cdp.send('HeapProfiler.collectGarbage');
        samples.push((await cdp.send('Runtime.getHeapUsage')).usedSize);
      }
    }
    // End targets the current visual line, which may wrap. Set the precise
    // paragraph endpoint to avoid splitting the middle of the growing label.
    await work.evaluate(p => {
      const selection = getSelection();
      selection.selectAllChildren(p);
      selection.collapseToEnd();
    });
    await page.waitForFunction(() => getSelection().anchorNode?.textContent?.includes('Trabajo'));
  }
  console.log('JS heap after GC (MiB)', samples.map(n=>Math.round(n/1048576)));
  assert(samples.at(-1)-samples[0] < 96*1048576, 'excessive retained JS heap');
  const before = await editor.locator('li p').allTextContents();
  assert.equal((await work.innerText()).replaceAll('\u00a0',' '), 'Trabajo ' + Array.from({length:120},(_,i)=>i).join(' '));
  for (let i=0; i<120; i++) assert.equal(before[i+1].replaceAll('\u00a0',' '), 'Nota '+i+' x+'+i);
  await page.reload({waitUntil:'networkidle'});
  await work.waitFor();
  assert.equal(await editor.locator('li').count(),123);
  assert.equal(await editor.locator('.live-math').count(),120);
  const normalize = lines => lines.map(text=>text.replaceAll('\u00a0',' ').trim());
  assert.deepEqual(normalize(await editor.locator('li p').allTextContents()),normalize(before));
  assert.deepEqual(errors,[]);
  console.log('120 editing bursts, two hours of simulated timers, reload passed');
} finally { await browser.close(); }
