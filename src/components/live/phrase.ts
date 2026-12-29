import { arrowTip, closedLoop } from '../../lib/penShapes';
import type { Editor } from '@tiptap/core';
import type { Stroke, InkSpan } from '../../lib/ink';

export type TextBlock={zoom:number;id:string;pos:number;length:number;rect:DOMRect;size:number};
// Browser rectangles include the temporary pinch transform. The note and
// its persisted points always use unzoomed coordinates.
export function noteRect(r:DOMRect,zoom:number) {
  return zoom===1?r:new DOMRect(r.left/zoom,r.top/zoom,r.width/zoom,r.height/zoom);
}

type Box={left:number;top:number;right:number;bottom:number};
type Fragment=Box & {from:number;to:number;size:number};

// Measure only real text. Fold buttons, inline controls and math node views
// can contribute unrelated rectangles to a range across the entire DOM.
function measure(editor:Editor,block:TextBlock,from:number,to:number,
    visit:(range:Range,text:Text,offset:number,length:number,start:number)=>void) {
  const node=editor.state.doc.nodeAt(block.pos);
  if (!node?.isTextblock) return;
  const range=document.createRange();
  node.forEach((child,index)=>{
    if (!child.isText || index>=to || index+child.nodeSize<=from) return;
    const start=Math.max(index,from);
    const end=Math.min(index+child.nodeSize,to);
    const dom=editor.view.domAtPos(block.pos+1+start,1);
    if (!(dom.node instanceof Text)) return;
    const length=Math.min(end-start,dom.node.length-dom.offset);
    if (length>0) visit(range,dom.node,dom.offset,length,start);
  });
}

function rects(editor:Editor,b:TextBlock,from:number,to:number) {
  const rows:Box[]=[];
  measure(editor,b,from,to,(range,text,index,len)=>{
    // Chromium can return a separate rectangle for a trailing space at a
    // wrap. Merge the word boxes on each row, including justified gaps.
    for (const word of text.data.slice(index,index+len).matchAll(/\S+/gu)) {
      range.setStart(text,index+word.index);
      range.setEnd(text,index+word.index+word[0].length);
      for (const screen of range.getClientRects()) {
        const r=noteRect(screen,b.zoom);
        if (r.width<.1 || r.height<1) continue;
        const prev=rows.at(-1);
        if (prev && Math.min(prev.bottom,r.bottom)-Math.max(prev.top,r.top)>r.height*.45 &&
            r.left<=prev.right+b.size*3 && r.right>=prev.left-b.size*.75) {
          prev.left=Math.min(prev.left,r.left);
          prev.right=Math.max(prev.right,r.right);
          prev.top=Math.min(prev.top,r.top);
          prev.bottom=Math.max(prev.bottom,r.bottom);
        } else rows.push({left:r.left,right:r.right,top:r.top,bottom:r.bottom});
      }
    }
  });
  return rows;
}

function bounds(points:number[]) {
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity,travel=0;
  for (let i=0;i<points.length;i+=2) {
    const x=points[i],y=points[i+1];
    left=Math.min(left,x);right=Math.max(right,x);
    top=Math.min(top,y);bottom=Math.max(bottom,y);
    if (i) travel+=Math.abs(x-points[i-2]);
  }
  return {left,right,top,bottom,travel};
}

// Match the word inside the loop or immediately in front of the arrowhead.
// Use the word's actual run and offsets even when the same label repeats.
export function attachShape(editor:Editor,box:DOMRect,map:Map<string,TextBlock>,line:Stroke) {
  const a=line.over;
  if (!a || line.width===24) return false;
  const loop=closedLoop(line.points);
  const tip=loop?undefined:arrowTip(line.points);
  if (!loop && !tip) return false;
  const trace=bounds(line.points);
  const x=box.left+(tip?.x??(trace.left+trace.right)/2);
  const y=box.top+(tip?.y??(trace.top+trace.bottom)/2);
  const options:{b:TextBlock;row:Box;from:number;to:number;score:number}[]=[];
  for (const b of map.values()) {
    if (!b.length || !b.rect.width || y<b.rect.top-b.size*1.5 || y>b.rect.bottom+b.size*1.5) continue;
    measure(editor,b,0,b.length,(range,text,index,len,start)=>{
      for(const word of text.data.slice(index,index+len).matchAll(/[\p{L}\p{M}\p{N}]+(?:[-’'][\p{L}\p{M}\p{N}]+)*/gu)) {
        range.setStart(text,index+word.index);
        range.setEnd(text,index+word.index+word[0].length);
        for (const screen of range.getClientRects()) {
          const r=noteRect(screen,b.zoom);
          if (!r.width || !r.height) continue;
          const cx=(r.left+r.right)/2,cy=(r.top+r.bottom)/2;
          let score=0;
          if (tip) {
            const dx=Math.max(r.left-x,Math.min(0,r.right-x));
            const dy=Math.max(r.top-y,Math.min(0,r.bottom-y));
            const ahead=dx*tip.ux+dy*tip.uy;
            const side=Math.abs(dx*tip.uy-dy*tip.ux);
            if (ahead< -3 || ahead>b.size*1.5 || side>b.size*.75) continue;
            score=Math.hypot(dx,dy)+side*1.3+Math.max(0,-ahead)*3;
            // A nearby word behind the point should not capture an arrow in a gap.
            if ((cx-x)*tip.ux+(cy-y)*tip.uy<0 && (dx || dy)) continue;
          } else {
            const w=trace.right-trace.left,h=trace.bottom-trace.top;
            if (Math.abs(cx-x)>w*.43 || Math.abs(cy-y)>h*.42 || r.width>w*1.5 || h>r.height*3.4) continue;
            score=Math.abs(cy-y)*2+Math.abs(cx-x)*.12;
          }
          options.push({b,row:r,from:start+word.index,to:start+word.index+word[0].length,score});
        }
      }
    });
  }
  const best=options.sort((l,r)=>l.score-r.score)[0];
  if (!best) return false;
  const {b,row}=best;
  const same=tip?[best]:options.filter(o=>o.b===b && Math.abs(o.row.top-row.top)<b.size*.5);
  const left=Math.min(...same.map(o=>o.row.left)),right=Math.max(...same.map(o=>o.row.right));
  const from=Math.min(...same.map(o=>o.from)),to=Math.max(...same.map(o=>o.to));
  const shape={kind:tip?'arrow' as const:'circle' as const,x:left-box.left,y:row.top-box.top,
    width:right-left,height:row.bottom-row.top};
  a.id=b.id;
  a.size=b.size;
  a.phrase={key:crypto.randomUUID(),spans:[{id:b.id,from,to}],left:0,right:0,top:shape.y,shape};
  return true;
}

// Hit-test the finished stroke, not the first pointer event. This also works
// for right-to-left strokes and lines started in the gap under a word.
export function attachPhrase(editor:Editor,box:DOMRect,map:Map<string,TextBlock>,line:Stroke) {
  const a=line.over;
  if (!a) return;
  const trace=bounds(line.points), width=trace.right-trace.left;
  if (width<Math.max(9,a.size*.6) || trace.travel>width*1.27 ||
      trace.bottom-trace.top>Math.min(a.size*.8,4+width*.18)) return;
  const left=trace.left+box.left,right=trace.right+box.left;
  const y=box.top+(trace.top+trace.bottom)/2;
  let best:{b:TextBlock;row:Fragment;distance:number}|undefined;
  for (const b of map.values()) {
    if (!b.length || !b.rect.width || y<b.rect.top-b.size*.35 || y>b.rect.bottom+b.size*.55) continue;
    const target=y-(line.width===24?0:b.size*.43);
    const rows:Fragment[]=[];
    measure(editor,b,0,b.length,(range,text,offset,length,start)=>{
      // Narrow to the intersecting text run by bisection on long paragraphs.
      function scan(lo:number,hi:number) {
        range.setStart(text,offset+lo);
        range.setEnd(text,offset+hi);
        const r=noteRect(range.getBoundingClientRect(),b.zoom);
        if (r.right<left || r.left>right || target<r.top-b.size*.36 || target>r.bottom+b.size*.36) return;
        if (hi-lo>1) {
          const mid=(lo+hi)>>1;
          scan(lo,mid);scan(mid,hi);
          return;
        }
        const x=(r.left+r.right)/2;
        if (!r.width || x<left || x>right || /\s/.test(text.data[offset+lo])) return;
        const last=rows.at(-1);
        if (last && Math.abs(last.top-r.top)<b.size*.55) {
          last.to=start+hi;
          last.right=Math.max(last.right,r.right);
          last.left=Math.min(last.left,r.left);
        } else rows.push({from:start+lo,to:start+hi,left:r.left,top:r.top,right:r.right,bottom:r.bottom,size:b.size});
      }
      scan(0,length);
    });
    for (const row of rows) {
      const distance=Math.abs((row.top+row.bottom)/2-target);
      if (distance>b.size*.88 || row.right-row.left<width*.65 ||
          Math.abs(row.left-left)>b.size || Math.abs(row.right-right)>b.size) continue;
      if (!best || best.distance>distance) best={b,row,distance};
    }
  }
  if (!best) return;
  const {row,b}=best;
  const span={id:b.id,from:row.from,to:row.to};
  a.id=b.id;
  a.size=b.size;
  a.phrase={key:crypto.randomUUID(),spans:[span],left:left-row.left,right:right-row.right,top:row.top-box.top};
}

// Reuse the original variations in height along the stroke. Clip at every
// visual line break so no diagonal joins the end of one row to the next.
export function phrasePaths(editor:Editor,box:DOMRect,map:Map<string,TextBlock>,line:Stroke) {
  const a=line.over!, phrase=a.phrase!;
  const rows=phrase.spans.flatMap(({id,from,to}:InkSpan)=>{
    const b=map.get(id);
    if (!b?.rect.width) return [];
    return rects(editor,b,from,to).map(r=>({...r,scale:b.size/a.size}));
  });
  const shape=phrase.shape;
  if (shape) {
    const tip=shape.kind==='arrow'?arrowTip(line.points):undefined;
    return (tip?rows.slice(0,1):rows).map(r=>{
      const points:number[]=[];
      const w=r.right-r.left,h=r.bottom-r.top;
      const offsetX=(v:number)=>(v-shape.x)*w/shape.width;
      const offsetY=(v:number)=>(v-shape.y)*h/shape.height;
      const tx=tip?r.left-box.left+offsetX(tip.x):0;
      const ty=tip?r.top-box.top+offsetY(tip.y):0;
      for (let i=0;i<line.points.length;i+=2) {
        const x=line.points[i],y=line.points[i+1];
        if (tip) points.push(tx+(x-tip.x)*r.scale,ty+(y-tip.y)*r.scale);
        else points.push(r.left-box.left+offsetX(x),r.top-box.top+offsetY(y));
      }
      return {points,width:line.width*r.scale};
    });
  }
  const p=line.points;
  const {left,right}=bounds(p);
  if (!rows.length || right<=left) return [];
  const first=rows[0],last=rows[rows.length-1];
  first.left+=phrase.left*first.scale;
  last.right+=phrase.right*last.scale;
  const total=rows.reduce((sum,r)=>sum+Math.max(0,r.right-r.left),0);
  if (!total) return [];
  let at=0;
  return rows.flatMap(r=>{
    const width=r.right-r.left;
    if (width<=0) return [];
    const points:number[]=[];
    const x=(i:number)=>(p[i]-left)*total/(right-left)-at;
    const add=(u:number,v:number)=>points.push(r.left-box.left+u,r.top-box.top+(v-phrase.top)*r.scale);
    for (let i=2;i<p.length;i+=2) {
      const u=x(i-2),v=x(i);
      if (Math.max(u,v)<0 || Math.min(u,v)>width) continue;
      const clip=(s:number)=>Math.max(0,Math.min(width,s));
      const height=(s:number)=>p[i-1]+(p[i+1]-p[i-1])*(s-u)/(v-u||1);
      if (!points.length || u<0 || u>width) add(clip(u),height(clip(u)));
      add(clip(v),height(clip(v)));
    }
    at+=width;
    return points.length?[{points,width:line.width*r.scale}]:[];
  });
}
