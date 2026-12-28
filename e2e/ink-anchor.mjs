import {webkit,devices} from 'playwright';
import {preview} from 'vite';
import assert from 'node:assert/strict';
import {seedAndOpen} from './fixture.mjs';
const server=await preview({preview:{host:'127.0.0.1',port:0}});
process.env.ORG_NOTES_URL=server.resolvedUrls.local[0];
let browser;
try {
  browser=await webkit.launch();
  const page=await browser.newPage({...devices['iPad Pro 11'],viewport:{width:820,height:1024},hasTouch:true,serviceWorkers:'block'});
  page.setDefaultTimeout(4500);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const button=name=>page.getByRole('button',{name,exact:true});
  const tap=async name=>{await button(name).tap();await page.waitForTimeout(120)};
  const para=page.locator('.live-editor p').filter({hasText:'Anotado'});
  const marks=page.locator('.direct-ink path');
  async function check() {
    await marks.nth(1).waitFor();
    await page.waitForTimeout(160);
    const p=await para.boundingBox();
    for(const [i,x] of [[0,10],[1,185]]) {
      const a=await marks.nth(i).boundingBox();
      assert(Math.abs(a.x-p.x-x)<3 && Math.abs(a.y-p.y-p.height/2)<3,JSON.stringify({p,a,x}));
    }
    return p;
  }
  for (const list of [false,true]) {
    await seedAndOpen(page,list?'# Bug note\n\n- Primero\n- Anotado\n- Último':'# Bug note\n\nPrimero\n\nAnotado\n\nÚltimo');
    const p=await para.boundingBox();
    await tap('Escribir a mano');
    for(const x of [10,185]) {
      await page.mouse.move(p.x+x,p.y+p.height/2);
      await page.mouse.down();
      await page.mouse.move(p.x+x+36,p.y+p.height/2+3,{steps:7});
      await page.mouse.up();
    }
    await check();
    await tap('Mover');
    await page.touchscreen.tap(p.x+15,p.y+p.height/2);
    await tap('Bajar párrafo');
    assert((await check()).y>p.y+10);
    await tap('Subir párrafo');
    assert(Math.abs((await check()).y-p.y)<3);
    await tap('Aumentar sangría');
    assert((await check()).x>p.x+10);
    await page.waitForTimeout(420);
    await page.reload();
    assert((await check()).x>p.x+10);
    await para.click();
    await page.keyboard.press('Shift+Tab');
    assert(Math.abs((await check()).x-p.x)<3);
    if (!list) {
      await para.evaluate(el=>getSelection().collapse(el.firstChild,0));
      await page.waitForTimeout(140);
      await page.keyboard.press('Enter');
      await check();
      await page.keyboard.press('Control+z');
      await check();
      await para.click();
    }
    await page.keyboard.press('Alt+ArrowDown');
    assert((await check()).y>p.y+10);
    await page.locator('.live-editor p').filter({hasText:'Anotado'}).evaluate(el=>getSelection().selectAllChildren(el));
    await page.waitForTimeout(100);
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(300);
    assert.equal(await marks.count(),0);
    await page.keyboard.press('Control+z');
    const b=await check();
    await tap('Escribir a mano');
    await tap('Mover');
    await page.touchscreen.tap(b.x+15,b.y+10);
    await tap('Eliminar párrafo');
    assert.equal(await marks.count(),0);
    assert.equal(await para.count(),0);
    await tap('Deshacer');
    await check();
    await tap('Rehacer');
    await page.waitForTimeout(400);
    await page.reload();
    await page.locator('.live-editor').waitFor();
    assert.equal(await marks.count(),0);
    assert.equal(await para.count(),0);
    assert.deepEqual(errors,[]);
    console.log(list?'List OK':'Paragraph OK');
  }
} finally {await browser?.close();server.httpServer.close()}
