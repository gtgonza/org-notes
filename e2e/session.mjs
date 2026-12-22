import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { seedAndOpen } from './fixture.mjs';

const browser = await chromium.launch({executablePath: process.env.CHROME_PATH, args: ['--disable-gpu']});
try {
  const page = await browser.newPage({serviceWorkers: 'block'});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const editor = page.locator('.live-editor');
  const para = text => editor.locator('p', {hasText: text}).first();
  const keys = async (...list) => {
    for (const key of list) await page.keyboard.press(key);
  };
  const caret = async () => assert(await page.evaluate(() =>
    getSelection().isCollapsed && document.activeElement === document.querySelector('.live-editor')));
  const body = ['# Sesión', '', 'Texto $a$ con $b$ final', '', '- A', '  - B', '    - C',
    '    - D', '- E', '', 'Destino', '', 'Final de prueba'].join('\n');
  await seedAndOpen(page, body);

  await para('Texto').click();
  await keys('Home', ...Array(6).fill('ArrowRight'), 'ArrowRight', 'X');
  assert(await editor.locator('[data-inline-math="a"]').evaluate(el => el.nextSibling.textContent.startsWith('X')));
  await keys('ArrowLeft', 'ArrowLeft', 'Y');
  assert(await editor.locator('[data-inline-math="a"]').evaluate(el => el.previousSibling.textContent.endsWith('Y')));
  assert.equal(await editor.locator('.live-math').count(), 2);
  await caret();

  await para(/^C$/).click();
  await keys('End', 'Alt+ArrowDown');
  assert.deepEqual(await editor.locator('li li li p').allTextContents(), ['D', 'C']);
  await keys('Control+z', 'Control+Shift+z');
  assert.deepEqual(await editor.locator('li li li p').allTextContents(), ['D', 'C']);
  await keys('Alt+ArrowUp');
  for (let i = 0; i < 20; i++) {
    await keys('Shift+Tab', 'Tab');
    await caret();
    assert.equal(await editor.locator('li li li p').first().textContent(), 'C');
  }
  await keys('End', 'Shift+Enter', 'R');
  assert(await editor.locator('li li li p br').count());
  await para('Destino').click();
  await keys('End', 'Enter');
  await page.evaluate(() => {
    const clip = new DataTransfer();
    clip.setData('text/plain', '- Pegado\n  1. Uno\n  2. Dos');
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', {clipboardData:clip, bubbles:true, cancelable:true}));
  });
  assert.deepEqual(await editor.locator('li ol p').allTextContents(), ['Uno', 'Dos']);

  await para('Final de prueba').click();
  await keys('End');
  const start = Date.now();
  for (let i = 0; i < 40; i++) {
    await keys('Enter');
    await page.keyboard.type('Linea ' + i + ' con $x+' + i + '$ y texto');
    await keys('Home', 'ArrowRight', 'Shift+End');
    assert.equal(await page.evaluate(() => getSelection().isCollapsed), false);
    await keys('ArrowRight', 'End', '!', 'Backspace');
    await caret();
  }
  console.log('40 paragraphs with formulas, selections and corrections (ms)', Date.now()-start);
  await page.keyboard.type(' cierre');
  await page.getByRole('button',{name:'Más acciones de la nota'}).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button',{name:'Exportar',exact:true}).click();
  const file = await download;
  const stream = await file.createReadStream();
  let exported = '';
  for await (const chunk of stream) exported += chunk;
  assert(exported.includes('Linea 39 con $x+39$ y texto cierre'));
  await page.reload({waitUntil:'networkidle'});
  assert.equal(await editor.locator('span.live-math').count(),42);
  assert.equal(await editor.locator('li li li p br').count(),1);
  assert.equal(await editor.locator('p', {hasText:/^Linea /}).count(),40);
  assert(await para('cierre').count());
  assert.deepEqual(errors, []);
  await page.close();

  const shortcuts = await browser.newPage({serviceWorkers:'block'});
  shortcuts.on('pageerror', e => errors.push(e.message));
  shortcuts.setDefaultTimeout(7000);
  await seedAndOpen(shortcuts, '# Uno\n\nIgual\n\n# Dos\n\nIgual\n\n- Padre\n  - Hijo\n- Fin');
  const second = shortcuts.locator('.live-editor h1').last();
  await second.click();
  await shortcuts.keyboard.press('End');
  await shortcuts.keyboard.type(' nuevo');
  await shortcuts.keyboard.press('Tab');
  const same = shortcuts.locator('.live-editor p',{hasText: /^Igual$/});
  await same.last().waitFor({state: 'hidden'});
  assert(await same.first().isVisible());
  await shortcuts.keyboard.press('Tab');
  await same.last().waitFor();
  await shortcuts.locator('.live-editor p',{hasText: /^Hijo$/}).click();
  await shortcuts.keyboard.press('End');
  await shortcuts.keyboard.type(' @hoy');
  await shortcuts.getByRole('listbox',{name:'Fecha'}).waitFor();
  await shortcuts.keyboard.press('Enter');
  assert.match(await shortcuts.locator('.live-editor li li p').innerText(), /@\d{4}-\d{2}-\d{2}/);
  await shortcuts.keyboard.type(' [[Uno');
  await shortcuts.getByRole('listbox',{name:'Notas'}).waitFor();
  await shortcuts.keyboard.press('Tab');
  await shortcuts.locator('.live-editor li li p .wikilink').waitFor();
  assert.equal(await shortcuts.locator('.live-editor li li li').count(), 0);
  await shortcuts.keyboard.type(' ultimo');
  assert((await shortcuts.locator('.live-editor li li p').innerText()).includes('ultimo'));
  await shortcuts.reload({waitUntil:'networkidle'});
  await shortcuts.locator('.live-editor li li p', {hasText:'ultimo'}).waitFor();
  for (let i = 0; i < 3; i++) {
    const target = shortcuts.locator('.live-editor li li p');
    await target.click();
    await shortcuts.keyboard.press('End');
    await shortcuts.keyboard.type(' ronda' + i);
    await shortcuts.reload({waitUntil:'networkidle'});
    await shortcuts.locator('.live-editor li li p', {hasText:'ronda' + i}).waitFor();
  }
  await shortcuts.close();

  const library = await browser.newPage({serviceWorkers:'block'});
  library.on('pageerror', e => errors.push(e.message));
  await seedAndOpen(library, '# Principal\n\nInicial', 10000);
  const initial = library.locator('.live-editor p', {hasText:'Inicial'});
  await initial.click();
  await library.keyboard.press('End');
  const typing = Date.now();
  await library.keyboard.type(' escribir sin pausa '.repeat(4) + 'guardado');
  console.log('10k library, 88 keys (ms)', Date.now()-typing);
  const search = library.getByPlaceholder('Buscar notas…');
  const result = library.locator('.note-item',{hasText:'Archivo 9999'}).first();
  const searchStart = Date.now();
  await search.fill('Archivo 9999');
  await result.waitFor();
  console.log('10k search incl. UI (ms)', Date.now()-searchStart);
  const openStart = Date.now();
  await result.click();
  await library.locator('.live-editor p',{hasText:'Caso 9999'}).waitFor();
  console.log('open note incl. click (ms)', Date.now()-openStart);
  await search.fill('Principal');
  await library.locator('.note-item',{hasText:'Principal'}).first().click();
  await initial.waitFor();
  assert((await initial.textContent()).endsWith('guardado'));
  assert.deepEqual(errors, []);
  console.log('editor session passed');
} finally {
  await browser.close();
}
