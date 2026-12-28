import assert from 'node:assert/strict';
import {webkit,devices} from 'playwright';
import {preview} from 'vite';
import {seedAndOpen} from './fixture.mjs';

const portrait={width:820,height:1024};
const phrase='elasticidad de la demanda agregada';
const body='La '+phrase+' puede variar con el tiempo y con las expectativas.';

// Sample the rendered SVG, including its transforms. This also catches accidental
// diagonal joins between two visual lines, regardless of the number of paths.
async function geometry(para) {
  return para.evaluate((p,text)=>{
    const t=p.firstChild, i=t.textContent.indexOf(text);
    const range=document.createRange();
    // Measure actual glyphs, excluding whitespace at a line break.
    const rects=[];
    for(let j=0;j<text.length;j++) {
      if(text[j]===' ') continue;
      range.setStart(t,i+j);
      range.setEnd(t,i+j+1);
      const r=range.getBoundingClientRect();
      const prev=rects.at(-1);
      if (prev && Math.abs(prev.top-r.top)<1) prev.right=r.right;
      else rects.push({left:r.left,right:r.right,top:r.top,bottom:r.bottom});
    }
    const points={pen:[],highlight:[]};
    for (const path of document.querySelectorAll('.direct-ink path')) {
      const group=Number(path.getAttribute('stroke-width'))>=12?'highlight':'pen';
      const transform=path.getScreenCTM();
      const length=path.getTotalLength();
      const count=Math.max(1,Math.ceil(length/2));
      for(let j=0;j<=count;j++) {
        const {x,y}=path.getPointAtLength(j*length/count).matrixTransform(transform);
        points[group].push({x,y});
      }
    }
    return {rects,points};
  },phrase);
}

async function check(page,para,stage,expectedLines) {
  await page.waitForTimeout(420);
  const {rects,points}=await geometry(para);
  if (expectedLines) assert.equal(rects.length,expectedLines,stage);
  for (const [tool,samples] of Object.entries(points)) {
    const rows=rects.map(r=>({...r,y:tool==='pen'?r.bottom+1:(r.top+r.bottom)/2,xs:[]}));
    const label=stage+' '+tool;
    for (const {x,y} of samples) {
      const row=rows.find(r=>Math.abs(r.y-y)<=4);
      assert(row,label+' off line at '+JSON.stringify({x,y,rects}));
      row.xs.push(x);
    }
    for(const {left,right,xs} of rows) {
      xs.sort((a,b)=>a-b);
      assert(xs.length,label+' missing line '+JSON.stringify({left,right}));
      const bounds=JSON.stringify({left,right,actual:[xs[0],xs.at(-1)]});
      assert(Math.abs(xs[0]-left)<=4 && Math.abs(xs.at(-1)-right)<=4,label+' endpoints '+bounds);
      assert(xs.every((x,i)=>!i || x-xs[i-1]<=5),label+' gap '+bounds);
    }
  }
  return rects;
}

async function exercise(browser,reverse) {
  const page=await browser.newPage({...devices['iPad Pro 11'],viewport:portrait,serviceWorkers:'block',hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(7000);
  const para=page.locator('.live-editor p').filter({hasText:phrase});
  const tap=async name=>{
    await page.getByRole('button',{name,exact:true}).tap();
    await page.waitForTimeout(120);
  };
  const insertBefore=async text=>{
    await para.click();
    await para.evaluate(el=>getSelection().collapse(el.firstChild,0));
    await page.waitForTimeout(100);
    await page.keyboard.insertText(text);
  };
  try {
    await seedAndOpen(page,'# Bug note\n\n'+body);
    await page.evaluate(()=>document.fonts.ready);
    const {rects}=await geometry(para);
    assert.equal(rects.length,1);
    const [{left,right,top,bottom}]=rects;

    // Determine where the real fonts wrap, without relying on a particular OS.
    const [split,whole]=await para.evaluate((p,text)=>{
      const el=p.cloneNode(false);
      p.after(el);
      let split,whole;
      for (let k=1;k<60;k++) {
        const prefix='dato '.repeat(k);
        el.textContent=prefix+p.textContent;
        const t=el.firstChild,r=document.createRange(),i=t.textContent.indexOf(text);
        r.setStart(t,i); r.setEnd(t,i+text.length);
        const a=[...r.getClientRects()];
        if (!split && a.length===2 && a.every(rect=>rect.width>80)) split=prefix;
        if (split && a.length===1 && a[0].y>el.getBoundingClientRect().y+20) {
          whole=prefix;
          break;
        }
      }
      el.remove();
      return [split,whole];
    },phrase);
    assert(split && whole,'Could not force the phrase to wrap with the current font');

    await tap('Escribir a mano');
    for (const [name,y] of [['Lápiz',bottom+1],['Resaltar',(top+bottom)/2]]) {
      await tap(name);
      await page.mouse.move(reverse?right-1:left+1,y);
      await page.mouse.down();
      await page.mouse.move(reverse?left+1:right-1,y+1,{steps:40});
      await page.mouse.up();
    }
    await tap('Listo');
    const verify=(stage,count)=>check(page,para,(reverse?'RTL ':'LTR ')+stage,count);
    await verify('draw',1);
    await insertBefore(split);
    await verify('wrap',2);
    await page.setViewportSize({width:1024,height:820});
    await verify('landscape');
    await page.setViewportSize(portrait);
    await verify('portrait',2);
    await page.reload({waitUntil:'networkidle'});
    const [,second]=await verify('reload',2);
    await tap('Escribir a mano');
    await tap('Borrar');
    await page.mouse.click(second.left+10,second.bottom);
    await page.waitForTimeout(180);
    assert.equal(await page.locator('.direct-ink path').count(),0,'eraser on the second row clears both overlapping marks');
    await tap('Deshacer');
    await tap('Listo');
    await verify('undo eraser',2);
    await insertBefore(whole.slice(split.length));
    const [moved]=await verify('full phrase on next line',1);
    assert(moved.top>bottom,'Phrase should have moved down one line');
    assert.deepEqual(errors,[]);
    console.log('WebKit phrase ink OK',reverse?'right to left':'left to right');
  } finally {await page.close()}
}

const server=process.env.ORG_NOTES_URL?null:await preview({preview:{host:'127.0.0.1',port:0}});
let browser;
try {
  if (server) process.env.ORG_NOTES_URL=server.resolvedUrls.local[0];
  browser=await webkit.launch();
  for (const reverse of [false,true]) await exercise(browser,reverse);
} finally {
  await browser?.close();
  server?.httpServer.close();
}
