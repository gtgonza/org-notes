import type { Editor } from '@tiptap/core';
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { blockLayout } from '../lib/blockIds';
import { colors, decodeInk, hits, path, type InkOrigin, type Stroke } from '../lib/ink';
import type { InkProps } from './InkPad';

type Props=InkProps & { editor:Editor; enabled:boolean; close:()=>void; sheet:()=>void };
type Block={id:string;pos:number;length:number;rect:DOMRect;size:number};
type Placed={line:Stroke;dx:number;dy:number;scale:number};

function blocks(editor:Editor) {
  const result=new Map<string,Block>();
  editor.state.doc.descendants((node,pos)=>{
    if (!node.isTextblock && !node.isAtom) return;
    if (node.isInline) return false;
    const el=editor.view.nodeDOM(pos);
    if (!(el instanceof HTMLElement)) return;
    result.set(node.attrs.blockId,{id:node.attrs.blockId,pos,length:node.isTextblock?node.content.size:0,
      rect:el.getBoundingClientRect(),size:parseFloat(getComputedStyle(el).fontSize)||16});
    return false;
  });
  return result;
}

// Prefer a nearby character for underlining. Blank margins use the block origin
// so consecutive pen strokes in the margin keep the same coordinate system.
function origin(editor:Editor,svg:SVGSVGElement,x:number,y:number):InkOrigin {
  const box=svg.getBoundingClientRect();
  let nearest:Block|undefined, distance=Infinity;
  for (const b of blocks(editor).values()) {
    if (!b.rect.width) continue;
    const d=Math.max(0,b.rect.top-y,y-b.rect.bottom);
    if (d<distance) {distance=d;nearest=b}
  }
  const base={id:nearest?.id??'',x:0,y:0,size:nearest?.size??16,span:box.width};
  if (!nearest) return base;
  if (nearest.length && distance<10) {
    svg.style.pointerEvents='none';
    try {
      const hit=editor.view.posAtCoords({left:x,top:y});
      if (hit && hit.pos>nearest.pos && hit.pos<=nearest.pos+1+nearest.length) {
        const caret=editor.view.coordsAtPos(hit.pos);
        if (Math.abs(caret.left-x)<nearest.size) {
          return {...base,x:caret.left-box.left,y:caret.top-box.top,offset:hit.pos-nearest.pos};
        }
      }
    } finally {svg.style.removeProperty('pointer-events')}
  }
  return {...base,x:nearest.rect.left-box.left,y:nearest.rect.top-box.top};
}

function project(editor:Editor,svg:SVGSVGElement,lines:Stroke[]) {
  const box=svg.getBoundingClientRect(), map=blocks(editor);
  const result:Placed[]=[];
  for (const line of lines) {
    const a=line.over;
    if (!a) continue;
    const b=map.get(a.id);
    if (b && !b.rect.width) continue;
    const caret=b && b.length && a.offset!==undefined ?
      editor.view.coordsAtPos(b.pos+Math.min(b.length+1,Math.max(1,a.offset))) : null;
    const scale=caret && b ? b.size/a.size : box.width/a.span;
    const dx=b ? (caret??b.rect).left-box.left-a.x*scale : 0;
    const dy=b ? (caret??b.rect).top-box.top-a.y*scale : 0;
    result.push({line,dx,dy,scale});
  }
  return result;
}

type Drag={id:number;line:Stroke;erase:boolean;removed:Set<Stroke>;base?:string};
type Snapshot=string|undefined;
export function DirectInk({editor,note,onInk,enabled,close,sheet}:Props) {
  const [host,setHost]=useState<HTMLElement|null>(null);
  const svg=useRef<SVGSVGElement>(null);
  const drag=useRef<Drag|null>(null);
  const [placed,setPlaced]=useState<Placed[]>([]);
  const [preview,setPreview]=useState<Drag|null>(null);
  const [tool,setTool]=useState('Lápiz');
  const [color,setColor]=useState(colors[1]);
  const [width,setWidth]=useState(2);
  const [warning,warn]=useState('');
  const [history,setHistory]=useState<{base?:string;past:Snapshot[];future:Snapshot[]}>({past:[],future:[]});
  const past=history.base===note.ink?history.past:[];
  const future=history.base===note.ink?history.future:[];
  const lines=useMemo(()=>{try{return decodeInk(note.ink)}catch{return null}},[note.ink]);
  const visible=enabled || lines?.some(s=>s.over);
  useLayoutEffect(()=>{setHost(editor.view.dom.closest<HTMLElement>('.live-editor-wrap'))},[editor]);
  useLayoutEffect(()=>{
    if (!visible || !host || !lines || !svg.current) return;
    let frame=0;
    function refresh(){
      if (svg.current && !editor.isDestroyed && lines) setPlaced(project(editor,svg.current,lines));
    }
    function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(refresh)}
    const resize=new ResizeObserver(schedule);
    resize.observe(host);
    resize.observe(editor.view.dom);
    editor.on('transaction',schedule);
    document.fonts.addEventListener('loadingdone',schedule);
    refresh();
    return ()=>{
      resize.disconnect();
      editor.off('transaction',schedule);
      document.fonts.removeEventListener('loadingdone',schedule);
      cancelAnimationFrame(frame);
    };
  },[editor,host,lines,visible]);

  function save(raw:Snapshot,before:Snapshot[],after:Snapshot[]) {
    const layout=blockLayout(editor.state.doc);
    if (raw && raw.length>(note.ink?.length??0) && raw.length+layout.length+new TextEncoder().encode(note.body).length>900000) {
      warn('La nota está llena. El último trazo no se guardó.');
      return;
    }
    warn('');
    setHistory({base:raw,past:before.slice(-25),future:after});
    onInk(raw,layout);
  }

  function sample(e:PointerEvent<SVGSVGElement>) {
    const a=drag.current;
    if (!a || a.id!==e.pointerId) return;
    const box=e.currentTarget.getBoundingClientRect();
    const events=e.nativeEvent.getCoalescedEvents?.();
    for (const ev of events?.length?events:[e.nativeEvent]) {
      const x=Math.round(ev.clientX-box.left),y=Math.round(ev.clientY-box.top);
      if (x<0 || x>box.width || y<0 || y>box.height) continue;
      if (a.erase) {
        for (const {line,dx,dy,scale} of placed) {
          if (hits(line,(x-dx)/scale,(y-dy)/scale)) a.removed.add(line);
        }
      } else {
        const pts=a.line.points;
        if (pts.at(-2)!==x || pts.at(-1)!==y) pts.push(x,y);
      }
    }
    setPreview({...a});
  }

  function start(e:PointerEvent<SVGSVGElement>) {
    if (!enabled || !lines || drag.current || e.pointerType==='touch' || e.button!==0) return;
    e.preventDefault();
    const over=origin(editor,e.currentTarget,e.clientX,e.clientY);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current={id:e.pointerId,base:note.ink,erase:tool==='Borrar',removed:new Set(),
      line:{over,points:[],color,width:tool==='Resaltar'?24:width}};
    sample(e);
  }

  function finish(e:PointerEvent<SVGSVGElement>) {
    const a=drag.current;
    if (!a || a.id!==e.pointerId || !lines) return;
    if (e.type==='pointerup') sample(e);
    drag.current=null;
    setPreview(null);
    if (a.base!==note.ink) return warn('La nota cambió. Repite el último trazo.');
    if (a.erase?!a.removed.size:!a.line.points.length) return;
    const next=a.erase?lines.filter(s=>!a.removed.has(s)):[...lines,a.line];
    save(next.length?JSON.stringify(next):undefined,[...past,note.ink],[]);
  }

  const saved=useMemo(()=>placed.map(({line,dx,dy,scale},i)=>
    <path key={i} transform={`translate(${dx} ${dy}) scale(${scale})`} stroke={line.color}
      strokeWidth={line.width} opacity={line.width===24 ? .3 : 1} d={path(line.points)}/>),[placed]);
  if (!host || !visible) return null;
  return createPortal(<>
    <svg ref={svg} className="direct-ink" data-active={enabled && tool!=='Mover'} aria-label="Anotaciones sobre el texto"
      fill="none" strokeLinecap="round" strokeLinejoin="round"
      onPointerDown={start} onPointerMove={sample} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
      {preview?.erase?saved.filter((_,i)=>!preview.removed.has(placed[i].line)):saved}
      {preview?.line.points.length ? <path d={path(preview.line.points)} stroke={preview.line.color}
        strokeWidth={preview.line.width} opacity={preview.line.width===24 ? .3 : 1}/> : null}
    </svg>
    {enabled && <div className="direct-tools">
      {(!lines || warning) && <div role="alert">{warning||'No se pudieron leer los trazos.'}</div>}
      <div className="ink-row">
        {['Lápiz','Resaltar','Borrar','Mover'].map(t=><button key={t} aria-pressed={tool===t} onClick={()=>setTool(t)}>{t}</button>)}
        {colors.map((c,i)=><button key={c} aria-label={['Negro','Azul','Rojo','Verde'][i]} aria-pressed={color===c}
          onClick={()=>{setColor(c);if(tool!=='Resaltar')setTool('Lápiz')}}><span style={{background:c}}/></button>)}
        <select aria-label="Grosor" value={width} onChange={e=>{setWidth(+e.target.value);setTool('Lápiz')}}>
          <option value="2">Fino</option><option value="4">Medio</option><option value="7">Grueso</option>
        </select>
        <button aria-label="Deshacer" disabled={!past.length} onClick={()=>save(past.at(-1),past.slice(0,-1),[...future,note.ink])}>↶</button>
        <button aria-label="Rehacer" disabled={!future.length} onClick={()=>save(future.at(-1),[...past,note.ink],future.slice(0,-1))}>↷</button>
        <button onClick={sheet}>Insertar hoja</button>
        <button className="ink-done" onClick={close}>Listo</button>
      </div>
    </div>}
  </>,host);
}
