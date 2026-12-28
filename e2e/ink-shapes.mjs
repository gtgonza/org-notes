import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium,webkit} from 'playwright';
import {preview} from 'vite';
import {seedAndOpen} from './fixture.mjs';

const server=process.env.ORG_NOTES_URL?null:await preview({preview:{host:'127.0.0.1',port:0}});
if(server) process.env.ORG_NOTES_URL=server.resolvedUrls.local[0];
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe';
async function test(engine) {
  const browser=await engine.launch({executablePath:engine===chromium?(process.env.CHROME_PATH||(existsSync(chrome)?chrome:undefined)):undefined});
  try {
    const page=await browser.newPage({viewport:{width:820,height:980},hasTouch:true,serviceWorkers:'block'});
    page.setDefaultTimeout(4000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const session=engine===chromium?await page.context().newCDPSession(page):null;
    await seedAndOpen(page,'# Bug note\n\nLa demanda cambia cuando la demanda agregada aumenta.');
    const para=page.locator('.live-editor p').first();
    const word=()=>para.evaluate(p=>{
      const i=p.textContent.lastIndexOf('demanda');
      const r=document.createRange();r.setStart(p.firstChild,i);r.setEnd(p.firstChild,i+7);
      return r.getBoundingClientRect().toJSON();
    });
    const button=name=>name==='Solo Pencil'?page.locator('.pen-guard'):page.getByRole('button',{name,exact:true});
    const paths=page.locator('.direct-ink path');
    const pen=async(type,x,y)=>{
      if (session) await session.send('Input.dispatchMouseEvent',{type,x,y,pointerType:'pen',button:'left',buttons:type==='mouseReleased'?0:1,force:.52,clickCount:1});
      else if(type==='mousePressed'){await page.mouse.move(x,y);await page.mouse.down()}
      else if(type==='mouseMoved')await page.mouse.move(x,y);
      else await page.mouse.up();
    };
    async function draw(points) {
      await pen('mousePressed',...points[0]);
      for(const pt of points.slice(1))await pen('mouseMoved',...pt);
      await pen('mouseReleased',...points.at(-1));
      await page.waitForTimeout(110);
    }
    await button('Escribir a mano').tap();
    const r=await word(),cx=r.x+r.width/2,cy=r.y+r.height/2;
    if(!session)await button('Solo Pencil').tap();
    await page.touchscreen.tap(52,cy+45);
    assert.equal(await paths.count(),0);
    // Begin a broad touch before the pen, leaving the hand on the surface.
    if (session) await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:85,y:cy+60,radiusX:32,radiusY:29}]});
    const loop=Array.from({length:53},(_,i)=>[cx+(r.width/2+5)*Math.cos(i*Math.PI/26),cy+(r.height/2+4)*Math.sin(i*Math.PI/26)]);
    await draw(loop);
    if(session) await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    assert.equal(await paths.count(),1);
    assert.equal(await button('Solo Pencil').getAttribute('aria-pressed'),'true');
    await button('Listo').tap();
    await button('Borrar').tap();
    await button('Deshacer').tap();
    assert.equal(await paths.count(),1);
    assert.equal(await button('Lápiz').getAttribute('aria-pressed'),'true');
    await button('Flecha').click();
    assert.equal(await button('Flecha').getAttribute('aria-pressed'),'true');
    const tip=r.bottom+2;
    await draw([[cx-35,tip+70],[cx,tip]]);
    await button('Lápiz').click();
    await draw([[cx+42,tip+70],[cx+4,tip]]);
    await draw([[cx+4,tip+17],[cx+4,tip],[cx+20,tip+8]]);
    assert.equal(await paths.count(),3);
    await button('Listo').click();
    async function check(label) {
      await page.waitForTimeout(380);
      const w=await word();
      const data=await paths.evaluateAll(ns=>ns.map(n=>n.getBoundingClientRect().toJSON()));
      assert.equal(data.length,3,label);
      const [circle,...arrows]=data;
      assert(Math.abs(circle.x+circle.width/2-w.x-w.width/2)<4 && Math.abs(circle.y+circle.height/2-w.y-w.height/2)<4,JSON.stringify({label,circle,w}));
      for (const a of arrows) assert(Math.abs(a.top-w.bottom)<6 && a.left<w.right && a.right>w.left,JSON.stringify({label,a,w}));
      console.log(engine.name(),label,'OK');
    }
    await check('initial shapes');
    await para.click();
    await para.evaluate(el=>getSelection().collapse(el.firstChild,0));
    await page.waitForTimeout(100);
    await page.keyboard.insertText('Efecto del precio en la oferta y en las cantidades de un mercado. ');
    await check('prefix and wrap');
    assert((await word()).y>r.y+10);
    await page.setViewportSize({width:520,height:900});
    await check('resize');
    await page.reload({waitUntil:'networkidle'});
    await check('reload');
    await para.click();
    await para.evaluate(p=>{const i=p.textContent.lastIndexOf('demanda');getSelection().setBaseAndExtent(p.firstChild,i,p.firstChild,i+7)});
    await page.waitForTimeout(120);
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(300);
    assert.equal(await paths.count(),0);
    await page.keyboard.press('Control+z');
    await check('undo delete');
    await button('Escribir a mano').tap();
    assert.equal(await button('Solo Pencil').getAttribute('aria-pressed'),'true');
    await button('Solo Pencil').tap();
    await button('Solo Pencil').tap();
    assert.equal(await button('Solo Pencil').getAttribute('aria-pressed'),'false');
    await button('Listo').tap();
    assert.deepEqual(errors,[]);
  }finally{await browser.close()}
}
try {for(const engine of [chromium,webkit])await test(engine)}finally{server?.httpServer.close()}
