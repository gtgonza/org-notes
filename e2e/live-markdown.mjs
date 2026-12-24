import {chromium,firefox,webkit} from 'playwright';
import assert from 'node:assert/strict';

for(const engine of (process.env.WRITING_ENGINES??'chromium').split(',')) {
  const browser=await ({chromium,firefox,webkit})[engine].launch({
    executablePath:engine==='chromium'?process.env.CHROME_PATH:undefined,
  });
  try {
    const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1280,height:780}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(8000);
    await page.goto(process.env.ORG_NOTES_URL,{waitUntil:'networkidle'});
    await page.getByRole('button',{name:'Nueva nota',exact:true}).click();
    const root=page.locator('.live-editor');
    const count=page.locator('.side-action em').first();
    const initial=Number(await count.textContent());
    const key=k=>page.keyboard.press(k);
    const type=s=>page.keyboard.type(s);
    const boxes=root.locator('input[type=checkbox]');
    const tags=root.locator('[data-tag]');
    await root.click();
    await key('Control+a');
    await type('# Agenda');
    await root.locator('h1',{hasText:'Agenda'}).waitFor();
    await key('Enter');
    await type('#perjuicios');
    assert.equal(await tags.first().getAttribute('data-tag'),'perjuicios');
    await key('Backspace');
    assert.equal(await tags.first().getAttribute('data-tag'),'perjuicio');
    await type('s, fin');
    assert.equal(await tags.first().textContent(),'#perjuicios');
    await key('Enter');
    await type('- [ ]');
    assert.equal(await boxes.count(),1);
    await type(' Revisar #enap');
    assert.equal(await root.locator('li p').first().textContent(),'Revisar #enap');
    await key('Enter');
    await type('- [X] Informe');
    assert.equal(await boxes.count(),2);
    assert(await boxes.nth(1).isChecked());
    assert.equal(await root.locator('li p').nth(1).textContent(),'Informe');
    await key('Enter');
    await type('Seguimiento');
    assert.equal(await boxes.count(),3);
    assert(!await boxes.nth(2).isChecked());
    await page.waitForFunction(n=>Number(document.querySelector('.side-action em').textContent)===n,initial+2);
    await boxes.first().check();
    await page.waitForFunction(n=>Number(document.querySelector('.side-action em').textContent)===n,initial+1);
    const snapshot=()=>root.evaluate(el=>[
      ...Array.from(el.querySelectorAll('li p'),p=>p.textContent),
      ...Array.from(el.querySelectorAll('input'),b=>b.checked),
      ...Array.from(el.querySelectorAll('[data-tag]'),t=>t.dataset.tag),
    ]);
    const before=await snapshot();
    assert.deepEqual(before,['Revisar #enap','Informe','Seguimiento',true,true,false,'perjuicios','enap']);
    await page.reload({waitUntil:'networkidle'});
    await boxes.nth(2).waitFor();
    assert.deepEqual(await snapshot(),before);
    await tags.first().click();
    assert.equal(await page.locator('input.search').inputValue(),'#perjuicios');
    assert.deepEqual(errors,[]);
    console.log(engine,'new note, heading, live tags, tasks, count, reload and tag navigation passed');
  } finally {await browser.close();}
}
