import {chromium,firefox,webkit} from 'playwright';
import assert from 'node:assert/strict';
import {seedAndOpen} from './fixture.mjs';

for(const engine of (process.env.WRITING_ENGINES??'chromium').split(',')) {
  const browser=await ({chromium,firefox,webkit})[engine].launch({
    executablePath:engine==='chromium'?process.env.CHROME_PATH:undefined,
  });
  try {
    const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1250,height:850}});
    page.setDefaultTimeout(6500);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await seedAndOpen(page,'# Referencia\n\n#perjuicios #peritaje #perjuicios #inversión\n\n`#perdido`');
    await page.getByRole('button',{name:'Nueva nota',exact:true}).click();
    const root=page.locator('.live-editor');
    const menu=page.getByRole('listbox',{name:'Etiquetas'});
    const type=s=>page.keyboard.type(s);
    const key=k=>page.keyboard.press(k);
    await root.locator('h1',{hasText:'Nueva nota'}).click();
    await key('Control+a');
    await type('#');
    assert.equal(await menu.count(),0);
    await type(' Plan');
    await key('Enter');
    await type('## Sección');
    await root.locator('h2',{hasText:'Sección'}).waitFor();
    assert.equal(await menu.count(),0);
    await key('Enter');
    await type('#per');
    await menu.waitFor();
    assert.deepEqual(await menu.locator('button span').allTextContents(),['#perjuicios','#peritaje']);
    await key('Tab');
    await menu.waitFor({state:'hidden'});
    await type('aplicables');
    assert.equal((await root.locator('p').first().innerText()).trim(),'#perjuicios aplicables');
    await type(' #per');
    await menu.waitFor();
    await key('ArrowDown');
    await key('ArrowDown');
    await key('Enter');
    await root.locator('[data-tag="peritaje"]').waitFor();
    await type(' #inver');
    await menu.getByRole('option',{name:/inversión/}).click();
    await root.locator('[data-tag="inversión"]').waitFor();
    await key('Enter');
    await type('- [ ] Revisar #per');
    await menu.waitFor();
    await key('Escape');
    await menu.waitFor({state:'hidden'});
    await type('sonal');
    await key('Enter');
    await type('Nuevo #pers');
    await menu.waitFor();
    await key('Tab');
    await root.locator('li').nth(1).locator('[data-tag="personal"]').waitFor();
    assert.equal(await root.locator('input[type=checkbox]').count(),2);
    await type(' #per');
    await menu.waitFor();
    await key('Enter');
    await root.locator('li').nth(2).waitFor();
    assert.equal(await root.locator('li').nth(1).locator('[data-tag="per"]').count(),1);
    await type('Texto#per');
    assert.equal(await menu.count(),0);
    assert.deepEqual(errors,[]);
    console.log(engine,'global and local tag completion, headings, mouse, keyboard, Escape and task Enter passed');
  } finally {await browser.close();}
}
