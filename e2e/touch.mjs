import {chromium,webkit,devices} from 'playwright';
import assert from 'node:assert/strict';
import {seedAndOpen} from './fixture.mjs';

for (const [name,engine,profile] of [['chromium',chromium,'Pixel 7'],['webkit',webkit,'iPhone 13']]) {
  if (!(process.env.WRITING_ENGINES ?? 'chromium').split(',').includes(name)) continue;
  const browser=await engine.launch({executablePath:name==='chromium'?process.env.CHROME_PATH:undefined});
  try {
    const page=await browser.newPage({...devices[profile],serviceWorkers:'block'});
    page.setDefaultTimeout(10000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await seedAndOpen(page,'# Bug note\n\nInicio $x$ final\n\n- Padre\n  - Hijo\n- Fin');
    const editor=page.locator('.live-editor');
    const math=editor.locator('.live-math .katex').first();
    await page.evaluate(()=>document.fonts.ready);
    const pixels=()=>math.screenshot({animations:'disabled',caret:'hide'});
    const before=await pixels();
    await math.tap();
    const source=page.locator('.formula-panel .math-source');
    await source.fill('x^{2}');
    await page.locator('.formula-preview .katex').waitFor();
    assert(await source.evaluate(el=>el===document.activeElement));
    assert(await page.locator('.formula-panel').evaluate(el=>{
      const rect=el.getBoundingClientRect();
      return rect.left>=0 && rect.right<=innerWidth && rect.bottom<=innerHeight;
    }));
    await page.keyboard.press('Escape');
    await page.evaluate(()=>document.activeElement.blur());
    const cancelled=await pixels();
    assert(before.equals(cancelled),'formula appearance changed on cancel');
    await math.tap();
    await source.fill('x^{2}');
    await page.keyboard.press('Enter');
    await page.evaluate(()=>document.activeElement.blur());
    const after=await pixels();
    assert(!before.equals(after));
    await editor.locator('li p',{hasText:'Hijo'}).tap();
    await page.keyboard.press('End');
    if (name==='chromium') {
      const cdp=await page.context().newCDPSession(page);
      await cdp.send('Input.imeSetComposition',{text:' añ',selectionStart:3,selectionEnd:3});
      await cdp.send('Input.insertText',{text:' año'});
      assert.equal(await editor.locator('li li p').first().innerText(),'Hijo año');
    } else await page.keyboard.insertText(' año');
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('Nuevo');
    assert.equal(await editor.locator('li li p').last().innerText(),'Nuevo');
    assert.equal(await editor.locator('li').last().innerText(),'Fin');
    await page.reload({waitUntil:'networkidle'});
    await math.waitFor();
    await page.evaluate(()=>document.fonts.ready);
    assert.equal(await editor.locator('.live-math').getAttribute('data-inline-math'),'x^{2}');
    assert(after.equals(await pixels()),'formula appearance changed on reload');
    assert.equal(await editor.locator('li li p').last().innerText(),'Nuevo');
    assert.deepEqual(errors,[]);
    console.log(profile,'emulation: tap, formula pixels, list, focus and reload passed');
  } finally {await browser.close();}
}
