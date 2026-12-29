import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium,webkit} from 'playwright';
import {preview} from 'vite';
import {seedAndOpen} from './fixture.mjs';
const server=process.env.ORG_NOTES_URL?null:await preview({preview:{host:'127.0.0.1',port:0}});
if (server) process.env.ORG_NOTES_URL=server.resolvedUrls.local[0];
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe';
async function run(engine,width) {
  const browser=await engine.launch({executablePath:engine===chromium?(process.env.CHROME_PATH||(existsSync(chrome)?chrome:undefined)):undefined});
  try {
    const page=await browser.newPage({viewport:{width,height:940},hasTouch:true,serviceWorkers:'block'});
    page.setDefaultTimeout(4600);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const cdp=engine===chromium?await page.context().newCDPSession(page):null;
    await seedAndOpen(page,'# Bug note\n\n'+Array.from({length:60},(_,i)=>'Párrafo '+i+' para comprobar la escritura y la escala').join('\n\n'));
    const button=name=>page.getByRole('button',{name,exact:true});
    const host=page.locator('.live-editor-wrap');
    const overlay=page.locator('svg.direct-ink');
    const marks=overlay.locator('path');
    const rect=async()=>{await page.waitForTimeout(130);return host.boundingBox()};
    const close=(a,b,label,tolerance=4)=>assert(Math.abs(a-b)<=tolerance,label+' '+a+' vs '+b);
    const finger=(x,y,id,radius=6)=>({x,y,id,radiusX:radius,radiusY:radius});
    let previous=[];
    async function touch(type,points) {
      if(cdp)await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points});
      else await page.evaluate(({type,points,previous})=>{
        const svg=document.querySelector('dialog[open] .ink-scroll svg, .direct-ink[data-active=true]');
        for(const p of (type==='touchEnd'?previous:points)) {
          const name=type==='touchEnd'?'pointerup':type==='touchStart'?'pointerdown':'pointermove';
          svg.dispatchEvent(new PointerEvent(name,{bubbles:true,cancelable:true,pointerType:'touch',pointerId:100+p.id,
            clientX:p.x,clientY:p.y,width:2*p.radiusX,height:2*p.radiusY}));
        }
      },{type,points,previous});
      previous=points;
    }
    async function gesture(start,end) {
      await touch('touchStart',start);
      for (let i=1;i<=6;i++) await touch('touchMove',start.map((p,k)=>({...p,
        x:p.x+(end[k].x-p.x)*i/6,y:p.y+(end[k].y-p.y)*i/6})));
      await touch('touchEnd',[]);
      await page.waitForTimeout(110);
    }
    await button('Escribir a mano').tap();
    await button('Solo Pencil').tap();
    const before=await rect();
    const cx=Math.round(before.x+before.width*.48),cy=440;
    const palm=finger(cx-130,500,3,32);
    const pair=(dy=0,span=140)=>[finger(cx-span/2,cy+dy,1),finger(cx+span/2,cy+dy,2)];
    const pan=(dy)=>gesture(pair(),pair(dy));
    const pinch=(scale)=>gesture(pair(),pair(0,140*scale));
    await gesture([palm,finger(cx,450,1)],[{...palm,y:420},finger(cx,360,1)]);
    await gesture([finger(cx,450,1)],[finger(cx,350,1)]);
    await gesture(pair(),[pair()[0],pair(-75)[1]]);
    close((await rect()).y,before.y,'Ignored single finger and palm');
    close((await rect()).width,before.width,'No unintended pinch');
    await gesture([palm,...pair()],[palm,pair(-120)[0],{...pair(-120)[1],x:cx+73}]);
    const panned=await rect();
    close(panned.y,before.y-120,'pan');
    close(panned.width,before.width,'pan scale');
    await pinch(2);
    const zoomed=await rect();
    close(zoomed.width,panned.width*2,'zoom');
    close(zoomed.x,cx-2*(cx-panned.x),'pinch focus x');
    close(zoomed.y,cy-2*(cy-panned.y),'pinch focus y');
    await gesture(pair(),pair().map(p=>({...p,x:p.x-65})));
    const shifted=await rect();
    close(shifted.x,zoomed.x-65,'horizontal pan');
    assert.equal(await marks.count(),0);
    // The pen takes priority even over a fresh pair of fingers.
    async function pen(type,x,y) {
      if(cdp) await cdp.send('Input.dispatchMouseEvent',{type,x,y,pointerType:'pen',button:'left',buttons:type==='mouseReleased'?0:1,force:.5,clickCount:1});
      else if(type==='mousePressed'){await page.mouse.move(x,y);await page.mouse.down()}
      else if(type==='mouseMoved')await page.mouse.move(x,y,{steps:12});
      else await page.mouse.up();
    }
    await pen('mousePressed',cx,cy);
    await pan(-90);
    close((await rect()).y,shifted.y,'pen priority');
    await pen('mouseMoved',cx+54,cy+38);
    await pen('mouseReleased',cx+54,cy+38);
    await page.waitForTimeout(250);
    assert.equal(await marks.count(),1);
    const mark=await marks.first().boundingBox();
    close(mark.x,cx,'pen x'); close(mark.y,cy,'pen y');
    await pinch(.5);
    const back=await rect();
    close(back.width,before.width,'pinch out');
    const normal=await marks.first().boundingBox();
    close(normal.x,back.x+(mark.x-shifted.x)/2,'mark after zoom x');
    close(normal.y,back.y+(mark.y-shifted.y)/2,'mark after zoom y');
    await pinch(1.5);
    const textLine=page.locator('.live-editor p').nth(6);
    const word=()=>textLine.evaluate(p=>{
      const text=p.firstChild;
      const i=text.textContent.indexOf('escritura');
      const range=document.createRange();
      range.setStart(text,i);
      range.setEnd(text,i+9);
      return range.getBoundingClientRect().toJSON();
    });
    const enlarged=await word();
    await pen('mousePressed',enlarged.left+1,enlarged.bottom);
    await pen('mouseMoved',enlarged.right-1,enlarged.bottom+2);
    await pen('mouseReleased',enlarged.right-1,enlarged.bottom+2);
    await page.waitForTimeout(180);
    assert.equal(await marks.count(),2);
    close((await marks.nth(1).boundingBox()).x,enlarged.left,'ink on enlarged text');
    await button('Restablecer zoom').click();
    await page.waitForTimeout(200);
    const original=await word();
    const ink=await marks.nth(1).boundingBox();
    close(ink.x,original.left,'underline x at 100%');
    close(ink.y,original.bottom,'underline y at 100%');
    close(ink.width,original.width,'underline width at 100%');
    close((await rect()).width,before.width,'reset');
    await button('Insertar hoja').click();
    const sheet=page.locator('.ink-scroll svg');
    const oldSheet=await sheet.boundingBox();
    await pinch(1.5);
    const newSheet=await sheet.boundingBox();
    close(newSheet.width,oldSheet.width*1.5,'sheet pinch');
    await pan(-85);
    close((await sheet.boundingBox()).y,newSheet.y-85,'sheet pan');
    await button('Listo').click();
    assert.deepEqual(errors,[]);
    console.log(engine.name(),width,'OK');
  }finally {await browser.close()}
}
try {
  for (const engine of [chromium,webkit]) for(const width of [820,1100])await run(engine,width);
}finally{server?.httpServer.close()}
