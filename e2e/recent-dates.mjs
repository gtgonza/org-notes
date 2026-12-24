import {chromium,firefox,webkit} from 'playwright';
import assert from 'node:assert/strict';
import {seedAndOpen} from './fixture.mjs';

for(const engine of (process.env.WRITING_ENGINES??'chromium').split(',')) {
  const browser=await ({chromium,firefox,webkit})[engine].launch({
    executablePath:engine==='chromium'?process.env.CHROME_PATH:undefined,
  });
  try {
    const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1250,height:850}});
    page.setDefaultTimeout(7000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await seedAndOpen(page,'# Bug note\n\nFechas 12/03/2040 y 2040-03-16');
    const menu=page.getByRole('listbox',{name:'Fecha'});
    const recent=()=>menu.locator('[data-recent]').evaluateAll(items=>items.map(item=>item.dataset.recent));
    const type=text=>page.keyboard.type(text);
    const end=async text=>{
      await page.locator('.live-editor p',{hasText:text}).first().click();
      await page.keyboard.press('End');
    };
    await end('Fechas');
    await type(' @2040-06-11 y 21-06-2040 ');
    assert.equal(await menu.count(),0);
    await type('@');
    await menu.waitFor();
    assert.deepEqual(await recent(),['2040-06-21','2040-06-11','2040-03-16']);
    await menu.locator('[data-recent="2040-06-11"]').click();
    await menu.waitFor({state:'hidden'});
    assert.equal(await page.locator('.live-editor [data-due="2040-06-11"]').count(),2);
    await page.reload({waitUntil:'networkidle'});
    await end('Fechas');
    await type(' @2040');
    await menu.waitFor();
    assert.deepEqual(await recent(),['2040-06-11','2040-06-21','2040-03-16']);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await menu.waitFor({state:'hidden'});
    assert.equal(await page.locator('.live-editor [data-due="2040-06-21"]').count(),1);
    await page.getByRole('button',{name:'Nueva nota',exact:true}).click();
    await page.locator('.live-editor h1',{hasText:'Nueva nota'}).click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await type(' @');
    await menu.waitFor();
    assert.deepEqual(await recent(),[]);
    assert.deepEqual(errors,[]);
    console.log(engine,'three recent dates, keyboard, reload and note isolation passed');
  } finally {await browser.close();}
}
