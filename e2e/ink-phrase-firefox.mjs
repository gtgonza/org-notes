import {preview} from 'vite';
import assert from 'node:assert/strict';
import { firefox } from 'playwright';
import {seedAndOpen} from './fixture.mjs';
const server=process.env.ORG_NOTES_URL?null:await preview({preview:{host:'127.0.0.1',port:0}});
if (server) process.env.ORG_NOTES_URL=server.resolvedUrls.local[0];
const browser=await firefox.launch();
const phrase='costos variables medios';
const text='Al calcular la oferta, se comparan los '+phrase+' y los fijos para cada nivel de precio.';
const rectFunc=(el,phrase)=>{
  const walker=document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node;
  while (node=walker.nextNode()) {
    let start=node.textContent.indexOf(phrase);
    if(start<0) continue;
    const r=document.createRange();
    r.setStart(node,start);r.setEnd(node,start+phrase.length);
    return [...r.getClientRects()].map(r=>[r.x,r.y,r.width,r.height].map(Math.round));
  }
};
async function run(kind){
  const page=await browser.newPage({viewport:{width:820,height:1024},serviceWorkers:'block'});
  page.setDefaultTimeout(5600);
  page.on('pageerror',e=>console.error(e.message));
  await seedAndOpen(page,kind==='list'?'# Bug note\n\n- Padre\n  - '+text+'\n- Fin':'# Bug note\n\nInicio\n\n'+text+'\n\nFin');
  const para=page.locator('.live-editor p').filter({hasText:phrase});
  const button=n=>page.getByRole('button',{name:n,exact:true});
  const report=async name=>{
    await page.waitForTimeout(340);
    const p=await para.boundingBox();
    const ranges=await para.evaluate(rectFunc,phrase);
    const ink=await page.locator('.direct-ink path').evaluateAll(ns=>ns.map(n=>{const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round)}));
    if (name.startsWith('initial')) assert.equal(ink.length,0);
    else {
      assert(ink.length>=ranges.length,name);
      for (const [i,[left,top,width,height]] of ranges.entries()) {
        const [x,y,w]=ink[i];
        assert(Math.abs(x-left)<5 && Math.abs(x+w-left-width)<=6 && Math.abs(y-top-height)<5,
          name+' '+JSON.stringify({ranges,ink}));
      }
      assert.equal(ink.length,ranges.length+1,'freehand retained: '+name);
    }
    console.log('Firefox OK',kind,name);
    return {ranges,p};
  };
  const {p,ranges:[[x,y,w,h]]}=await report('initial:'+kind);
  await button('Escribir a mano').click();
  async function draw(points){
    await page.mouse.move(...points[0]);
    await page.mouse.down();
    for(const p of points.slice(1))await page.mouse.move(...p,{steps:14});
    await page.mouse.up();
  }
  await draw([[x+1,y+h],[x+w-1,y+h+1]]);
  await draw([[p.x-20,p.y+18],[p.x-14,p.y+24],[p.x-6,p.y+10]]);
  await button('Listo').click();
  await report('annotated');
  if(kind==='paragraph'){
    for(const width of [520,420,375,820]){
      await page.setViewportSize({width,height:1024});await report('w'+width);
    }
    await button('Más acciones de la nota').click();
    for(let i=0;i<6;i++) await button('Aumentar tamaño de texto').click();
    await button('Más acciones de la nota').click();
    await report('font+6');
    await button('Más acciones de la nota').click();
    for(let i=0;i<6;i++) await button('Reducir tamaño de texto').click();
    await button('Más acciones de la nota').click();
    await report('font reset');
  }
  if(kind==='list'){
    await para.click();
    await page.keyboard.press('Shift+Tab');await report('outdent');
    await page.keyboard.press('Tab');await report('indent');
    await page.setViewportSize({width:515,height:1024});await report('list 515');
    await page.setViewportSize({width:820,height:1024});await report('list 820');
  }
  const select=async where=>{
    await para.click();
    await para.evaluate((el,where)=>getSelection().collapse(el.firstChild,where ? el.firstChild.textContent.indexOf(where):0),where);
    await page.waitForTimeout(170);
  };
  await select(phrase);
  await page.keyboard.press('Enter');await report('split at phrase');
  await page.keyboard.press('Control+z');await report('undo split');
  await select('');
  await page.keyboard.press('Backspace');await report('join');
  await page.keyboard.press('Control+z');await report('undo join');
  await select('');
  await page.keyboard.insertText('Para calcular cada uno de estos escenarios, primero: ');
  await report('insert');
  await page.reload();await para.waitFor();await report('reload');
  await page.close();
}
try {for (const kind of ['paragraph','list']) await run(kind)}finally{await browser.close();server?.httpServer.close()}
