import {chromium,firefox,webkit} from 'playwright';
import assert from 'node:assert/strict';
import {seedAndOpen} from './fixture.mjs';

for(const engine of (process.env.WRITING_ENGINES??'chromium').split(',')) {
  const browser=await ({chromium,firefox,webkit})[engine].launch({
    executablePath:engine==='chromium'?process.env.CHROME_PATH:undefined,
  });
  try {
    const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1280,height:780}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(9000);
    const padding=Array.from({length:45},(_,i)=>'Contenido '+i).join('\n\n');
    await seedAndOpen(page,'# Bug note\n\nPrimera inversión\n\n'+padding+'\n\n- Padre\n  - Segunda INVERSIÓN aquí\n\n'+padding+'\n\nFinal $x_1$',2);
    const search=page.locator('input.search');
    const current=page.locator('.current-hit').first();
    const scroll=()=>page.locator('.main').evaluate(el=>el.scrollTop);
    const root=page.locator('.live-editor');
    await root.locator('li .live-fold').first().click();
    await root.locator('li li').waitFor({state:'hidden'});
    await search.fill('inversion');
    await current.waitFor();
    assert.equal(await current.textContent(),'inversión');
    assert.equal(await page.locator('.note-hit').count(),2);
    await page.getByRole('button',{name:'Coincidencia siguiente'}).click();
    await root.locator('li li .current-hit').waitFor();
    await page.waitForFunction(()=>document.querySelector('.current-hit').getBoundingClientRect().top<600);
    assert.equal(await current.textContent(),'INVERSIÓN');
    const before=await scroll();
    assert(before>500);
    await page.getByRole('button',{name:'Cerrar búsqueda'}).click();
    await current.waitFor({state:'detached'});
    assert.equal(await search.inputValue(),'');
    assert(Math.abs(await scroll()-before)<3);
    assert(await root.evaluate(el=>document.activeElement===el && getSelection().isCollapsed));
    await page.keyboard.type('!');
    assert.equal(await root.locator('li li p').textContent(),'Segunda INVERSIÓN! aquí');
    await page.keyboard.press('Control+z');
    assert.equal(await root.locator('li li p').textContent(),'Segunda INVERSIÓN aquí');
    await search.fill('inversion');
    await page.locator('.note-hit').last().click();
    assert.equal(await current.textContent(),'INVERSIÓN');
    await page.getByRole('button',{name:'Coincidencia anterior'}).click();
    assert.equal(await current.textContent(),'inversión');
    await search.fill('x_1');
    await root.locator('.current-hit').waitFor();
    await search.press('Escape');
    await current.waitFor({state:'detached'});
    await search.fill('Caso 1');
    await page.locator('.note-item',{hasText:'Archivo 1'}).first().click();
    await current.waitFor();
    assert.equal(await current.textContent(),'Caso 1');
    await page.getByRole('button',{name:'Limpiar búsqueda'}).click();
    await current.waitFor({state:'detached'});
    await page.keyboard.type('!');
    assert.equal(await root.locator('p').first().textContent(),'Caso 1!');
    assert.deepEqual(errors,[]);
    console.log(engine,'search, accents, hidden list, caret, scroll, undo, formula and opening a result passed');
  } finally {await browser.close();}
}
