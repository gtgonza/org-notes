import { chromium, firefox, webkit } from 'playwright';
import assert from 'node:assert/strict';
import { seedAndOpen } from './fixture.mjs';

for (const engine of (process.env.WRITING_ENGINES ?? 'chromium').split(',')) {
  const browser = await ({chromium, firefox, webkit})[engine].launch({
    executablePath: engine === 'chromium' ? process.env.CHROME_PATH : undefined,
  });
  try {
    const page = await browser.newPage({serviceWorkers:'block',viewport:{width:1250,height:900}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(6000);
    const editor = page.locator('.live-editor');
    const para = value => editor.locator('p',{hasText:value}).first();
    const source = page.locator('.math-source:visible');
    const press = async (...keys) => { for (const key of keys) await page.keyboard.press(key); };
    const type = text => page.keyboard.type(text);
    const paste = (text, html = '') => page.evaluate(([plain, html]) => {
      const data = new DataTransfer();
      data.setData('text/plain',plain);
      if (html) data.setData('text/html',html);
      const event = new Event('paste',{bubbles:true,cancelable:true});
      Object.defineProperty(event,'clipboardData',{value:data});
      document.activeElement.dispatchEvent(event);
    },[text,html]);
    const end = async value => { await para(value).click(); await press('End'); };
    await seedAndOpen(page, '# Escritura\n\nAntes $x$ final\n\nNuevo\n\nMatriz\n\n- A\n- Bravo\n- Charlie\n  - Hijo\n- Fin\n\nPegar\n\nÚltimo');
    await end('Antes');
    await press('Home',...Array(6).fill('ArrowRight'),'F2');
    assert.equal(await source.inputValue(),'x');
    await source.fill('');
    await type('\\fr');
    await press('Tab');
    assert.equal(await source.inputValue(),'\\frac{}{}');
    await type('a');
    await press('Tab');
    await type('b');
    await press('Shift+Tab');
    await type('c');
    assert.equal(await source.inputValue(),'\\frac{c}{b}');
    await page.locator('.formula-preview .mfrac').waitFor();
    await press('Enter');
    await type('Q');
    const inline = editor.locator('span.live-math').first();
    assert.equal(await inline.getAttribute('data-inline-math'),'\\frac{c}{b}');
    assert(await inline.evaluate(el=>el.nextSibling.textContent.startsWith('Q')));
    await press('Control+z','Control+z');
    assert.equal(await inline.getAttribute('data-inline-math'),'x');
    await press('Control+Shift+z');
    assert.equal(await inline.getAttribute('data-inline-math'),'\\frac{c}{b}');
    await inline.locator('.katex').click();
    await source.fill('\\unknowncommand');
    await page.locator('.formula-preview.math-error').waitFor();
    await press('Escape');
    assert.equal(await inline.getAttribute('data-inline-math'),'\\frac{c}{b}');
    await end('Nuevo');
    await press('Control+m');
    await type('a^{2}');
    assert.equal(await source.inputValue(),'a^{2}');
    await press('Control+z','Control+Shift+z','Alt+Shift+1');
    await source.fill('');
    await press('Alt+1');
    assert.equal(await source.inputValue(),'a^{2}');
    await press('Enter');
    await para('Nuevo').locator('span.live-math').waitFor();
    await end('Matriz');
    await press('Enter','Control+Shift+m');
    await type('\\matrix');
    await press('Tab');
    for (const n of ['1','2','3']) { await type(n); await press('Tab'); }
    await type('4');
    await page.locator('.formula-preview .mtable').waitFor();
    await press('Enter');
    assert.equal(await editor.locator('div.live-math').getAttribute('data-block-math'),'\\begin{pmatrix}{1} & {2} \\\\ {3} & {4}\\end{pmatrix}');
    await end(/^Bravo$/);
    await press('ArrowLeft','ArrowLeft','Enter');
    assert(await para(/^Bra$/).count() && await para(/^vo$/).count());
    await press('Control+z');
    await end(/^Bravo$/);
    await press('Delete');
    assert(await para(/^BravoCharlie$/).count());
    await type('!');
    assert(await para(/^Bravo!Charlie$/).count());
    await press('Control+z','Control+z');
    assert(await para(/^Bravo$/).count() && await para(/^Charlie$/).count());
    assert.equal(await editor.locator('li li p').first().textContent(),'Hijo');
    await end(/^Pegar$/);
    if (engine === 'chromium') {
      await press('Control+ArrowLeft','Shift+End','Control+m');
      assert.equal(await source.inputValue(),'Pegar');
      await press('Escape');
      assert.equal(await page.evaluate(()=>getSelection().toString()),'Pegar');
      await press('Control+m','Enter');
      await editor.locator('[data-inline-math="Pegar"]').waitFor();
      await press('Control+z');
      await end(/^Pegar$/);
      // Synthetic paste lacks the native keydown that flushes selection changes.
      await press('Control+Shift+ArrowLeft');
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await page.evaluate(()=>getSelection().toString()),'Pegar');
      await paste('https://example.org/test');
      assert.equal(await para('Pegar').locator('a').textContent(),'Pegar');
      await press('Control+z');
      await end(/^Pegar$/);
    }
    await press('Enter');
    await paste('A\tB\tC\r\n1\t\t3,5\r\n');
    assert.equal(await editor.locator('pre code').first().textContent(),'A\tB\tC\n1\t\t3,5');
    await end(/^Último$/);
    await paste('Una línea\npartida   por PDF');
    assert((await para('Último').textContent()).includes('Una línea partida por PDF'));
    await press('Enter');
    await paste('Word','<p class="MsoNormal"><b>Word</b></p>');
    await editor.locator('strong',{hasText:'Word'}).waitFor();
    await press('Enter');
    await paste('Precio US$ 40 y $x^2$');
    await para('Precio').locator('.live-math').waitFor();
    await press('Enter');
    await page.keyboard.down('Shift');
    try {await paste('**literal**');} finally {await page.keyboard.up('Shift');}
    assert(await para('**literal**').count());
    await page.reload({waitUntil:'networkidle'});
    await editor.locator('div.live-math .mtable').waitFor();
    assert(await para('**literal**').count());
    assert.equal(await editor.locator('pre code').first().textContent(),'A\tB\tC\n1\t\t3,5');
    assert.equal(await editor.locator('span.live-math').count(),3);
    assert.deepEqual(errors,[]);
    console.log(engine,'writing, formula and paste tests passed');
  } finally {await browser.close();}
}
