import { useNoteZoom } from './useTwoFingers';
import { PenGuard, usePenGuard } from './PenGuard';
import { arrowPoints, combineArrow } from '../lib/penShapes';
import { noteRect, attachShape, attachPhrase, phrasePaths, type TextBlock as Block } from './live/phrase';
import { TextSelection } from '@tiptap/pm/state';
import { undo, redo, undoDepth, redoDepth } from '@tiptap/pm/history';
import { runCommand, type EditorCommand } from '../lib/editorCommands';
import type { Editor } from '@tiptap/core';
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { blockLayout } from '../lib/blockIds';
import { colors, decodeInk, hits, path, type InkOrigin, type Stroke } from '../lib/ink';
import type { InkProps } from './InkPad';

type Props=InkProps & { editor:Editor; enabled:boolean; close:()=>void; sheet:()=>void };
type Placed={line:Stroke;rendered:Stroke;dx:number;dy:number;scale:number};

function magnification(el:Element) {
  return Number(el.closest<HTMLElement>('.live-editor-wrap')?.dataset.inkZoom)||1;
}

function blocks(editor:Editor) {
  const zoom=magnification(editor.view.dom);
  const result=new Map<string,Block>();
  editor.state.doc.descendants((node,pos)=>{
    if (!node.isTextblock && !node.isAtom) return;
    if (node.isInline) return false;
    const el=editor.view.nodeDOM(pos);
    if (!(el instanceof HTMLElement)) return;
    result.set(node.attrs.blockId,{id:node.attrs.blockId,pos,length:node.isTextblock?node.content.size:0,
      zoom,rect:noteRect(el.getBoundingClientRect(),zoom),size:parseFloat(getComputedStyle(el).fontSize)||16});
    return false;
  });
  return result;
}

// Prefer a nearby character for underlining. Blank margins use the block origin
// so consecutive pen strokes in the margin keep the same coordinate system.
function origin(editor:Editor,svg:SVGSVGElement,x:number,y:number):InkOrigin {
  const zoom=magnification(svg);
  const box=noteRect(svg.getBoundingClientRect(),zoom);
  x/=zoom; y/=zoom;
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
      const hit=editor.view.posAtCoords({left:x*zoom,top:y*zoom});
      if (hit && hit.pos>nearest.pos && hit.pos<=nearest.pos+1+nearest.length) {
        const caret=editor.view.coordsAtPos(hit.pos);
        if (Math.abs(caret.left/zoom-x)<nearest.size) {
          return {...base,x:caret.left/zoom-box.left,y:caret.top/zoom-box.top,offset:hit.pos-nearest.pos};
        }
      }
    } finally {svg.style.removeProperty('pointer-events')}
  }
  return {...base,x:nearest.rect.left-box.left,y:nearest.rect.top-box.top};
}

function project(editor:Editor,svg:SVGSVGElement,lines:Stroke[]) {
  const zoom=magnification(svg);
  const box=noteRect(svg.getBoundingClientRect(),zoom), map=blocks(editor);
  const result:Placed[]=[];
  for (const line of lines) {
    const a=line.over;
    if (!a) continue;
    if (a.phrase) {
      for (const piece of phrasePaths(editor,box,map,line)) {
        result.push({line,rendered:{...line,...piece},dx:0,dy:0,scale:1});
      }
      continue;
    }
    const b=map.get(a.id);
    if (b && !b.rect.width) continue;
    const caret=b && b.length && a.offset!==undefined ?
      editor.view.coordsAtPos(b.pos+Math.min(b.length+1,Math.max(1,a.offset))) : null;
    const scale=caret && b ? b.size/a.size : box.width/a.span;
    const dx=b ? (caret?caret.left/zoom:b.rect.left)-box.left-a.x*scale : 0;
    const dy=b ? (caret?caret.top/zoom:b.rect.top)-box.top-a.y*scale : 0;
    result.push({line,rendered:line,dx,dy,scale});
  }
  return result;
}

type Drag={id:number;line:Stroke;erase:boolean;removed:Set<Stroke>;base?:string};
type Snapshot=string|undefined;
export function DirectInk({editor,note,onInk,enabled,close,sheet}:Props) {
  const [host,setHost]=useState<HTMLElement|null>(null);
  const svg=useRef<SVGSVGElement>(null);
  const recent=useRef<{at:number;raw?:string;count:number}>({at:0,count:0});
  const drag=useRef<Drag|null>(null);
  const [placed,setPlaced]=useState<Placed[]>([]);
  const [preview,setPreview]=useState<Drag|null>(null);
  const [tool,setTool]=useState('Lápiz');
  const moving=enabled && tool==='Mover';
  const zoom=useNoteZoom(host,enabled,moving);
  const guard=usePenGuard(enabled,moving);
  const [target,pick]=useState('');
  const [outline,setOutline]=useState<{x:number;y:number;width:number;height:number}|null>(null);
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
      if (!svg.current || editor.isDestroyed || !lines) return;
      setPlaced(project(editor,svg.current,lines));
      if (moving) {
        const box=noteRect(svg.current.getBoundingClientRect(),magnification(svg.current));
        const rect=target && blocks(editor).get(target)?.rect;
        setOutline(rect && rect.width ? {x:rect.left-box.left,y:rect.top-box.top,width:rect.width,height:rect.height}:null);
      }
    }
    function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(refresh)}
    const resize=new ResizeObserver(schedule);
    const fontSize=new MutationObserver(schedule);
    fontSize.observe(document.documentElement,{attributes:true,attributeFilter:['style']});
    resize.observe(host);
    resize.observe(editor.view.dom);
    editor.on('transaction',schedule);
    document.fonts.addEventListener('loadingdone',schedule);
    refresh();
    return ()=>{
      fontSize.disconnect();
      resize.disconnect();
      editor.off('transaction',schedule);
      document.fonts.removeEventListener('loadingdone',schedule);
      cancelAnimationFrame(frame);
    };
  },[editor,host,lines,visible,moving,target]);

  function organize(action:EditorCommand|'remove') {
    const block=blocks(editor).get(target);
    if (!block) return;
    const {view}=editor;
    const pos=block.pos;
    if (view.state.doc.nodeAt(pos)?.type.name!=='paragraph') return;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc,pos+1)));
    if (action==='remove') {
      const {tr,selection:{$from}}=view.state;
      // Never remove a parent item's nested notes along with its paragraph.
      if ($from.depth===1) tr.delete(pos,$from.after());
      else if (['listItem','taskItem'].includes($from.node(-1).type.name) && $from.node(-1).childCount===1)
        tr.delete($from.before(-1),$from.after(-1));
      else tr.delete($from.start(),$from.end());
      runCommand(view,{type:'commit',transaction:tr});
    } else runCommand(view,action);
  }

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
    const z=magnification(e.currentTarget);
    const box=noteRect(e.currentTarget.getBoundingClientRect(),z);
    const events=e.nativeEvent.getCoalescedEvents?.();
    for (const ev of events?.length?events:[e.nativeEvent]) {
      const x=Math.round(ev.clientX/z-box.left),y=Math.round(ev.clientY/z-box.top);
      if (x<0 || x>box.width || y<0 || y>box.height) continue;
      if (a.erase) {
        for (const {line,rendered,dx,dy,scale} of placed) {
          if (hits(rendered,(x-dx)/scale,(y-dy)/scale)) a.removed.add(line);
        }
      } else {
        const pts=a.line.points;
        if (pts.at(-2)!==x || pts.at(-1)!==y) pts.push(x,y);
      }
    }
    setPreview({...a});
  }

  function start(e:PointerEvent<SVGSVGElement>) {
    if (moving || !enabled || !lines || drag.current || e.pointerType==='touch' || e.button!==0) return;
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
    let consumed=0;
    const last=recent.current;
    const nearby=last.raw===note.ink && performance.now()-last.at<2400?last.count:0;
    if (!a.erase) {
      const box=noteRect(e.currentTarget.getBoundingClientRect(),magnification(e.currentTarget)),map=blocks(editor);
      if (tool==='Flecha') a.line.points=arrowPoints(a.line.points);
      if (!attachShape(editor,box,map,a.line) && tool!=='Flecha') {
        if (tool==='Lápiz') for (let n=1;n<=Math.min(2,nearby,lines.length);n++) {
          const tail=lines.slice(-n);
          if (!tail.every(s=>s.over && !s.over.phrase?.shape && s.width===a.line.width && s.color===a.line.color)) continue;
          const joined=combineArrow(tail[0].points,[...tail.slice(1).map(s=>s.points),a.line.points]);
          if (!joined) continue;
          const candidate={...a.line,points:joined};
          if (!attachShape(editor,box,map,candidate)) continue;
          a.line=candidate;
          consumed=n;
          break;
        }
        if (!consumed) attachPhrase(editor,box,map,a.line);
      }
    }
    const next=a.erase?lines.filter(s=>!a.removed.has(s)):[...lines.slice(0,lines.length-consumed),a.line];
    const raw=next.length?JSON.stringify(next):undefined;
    recent.current={raw,at:performance.now(),count:a.erase || tool!=='Lápiz' || consumed?0:Math.min(2,nearby+1)};
    save(raw,[...past,note.ink],[]);
  }

  const saved=useMemo(()=>placed.map(({rendered:line,dx,dy,scale},i)=>
    <path key={i} transform={`translate(${dx} ${dy}) scale(${scale})`} stroke={line.color}
      strokeWidth={line.width} opacity={line.width===24 ? .3 : 1} d={path(line.points)}/>),[placed]);
  if (!host || !visible) return null;
  return createPortal(<>
    <svg ref={svg} className="direct-ink" data-active={enabled && tool!=='Mover'} aria-label="Anotaciones sobre el texto"
      data-move={moving} onClick={e=>{
        if (!moving) return;
        const id=origin(editor,e.currentTarget,e.clientX,e.clientY).id;
        pick(id.startsWith('p')?id:'');
      }}
      fill="none" strokeLinecap="round" strokeLinejoin="round"
      onPointerDown={start} onPointerMove={sample} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
      {moving && outline && <rect {...outline} rx={5} stroke="#3275be" fill="#3275be" fillOpacity=".08"/>}
      {preview?.erase?saved.filter((_,i)=>!preview.removed.has(placed[i].line)):saved}
      {preview?.line.points.length ? <path d={path(tool==='Flecha'?arrowPoints(preview.line.points):preview.line.points)} stroke={preview.line.color}
        strokeWidth={preview.line.width} opacity={preview.line.width===24 ? .3 : 1}/> : null}
    </svg>
    {enabled && createPortal(<div className="direct-tools">
      {(!lines || warning) && <div role="alert">{warning||'No se pudieron leer los trazos.'}</div>}
      {moving && <div className="ink-row organize-row">
        {!outline ? <span>Toca un párrafo para moverlo o cambiar su sangría.</span> : <>
          <button aria-label="Subir párrafo" onClick={()=>organize({type:'move',direction:-1})}>↑ Subir</button>
          <button aria-label="Bajar párrafo" onClick={()=>organize({type:'move',direction:1})}>↓ Bajar</button>
          <button aria-label="Reducir sangría" onClick={()=>organize({type:'outdent'})}>← Sangría</button>
          <button aria-label="Aumentar sangría" onClick={()=>organize({type:'indent'})}>Sangría →</button>
          <button onClick={()=>organize('remove')}>Eliminar párrafo</button>
        </>}
        <button disabled={!undoDepth(editor.state)} onClick={()=>undo(editor.state,editor.view.dispatch)}>Deshacer</button>
        <button disabled={!redoDepth(editor.state)} onClick={()=>redo(editor.state,editor.view.dispatch)}>Rehacer</button>
      </div>}
      <div className="ink-row direct-row">
        <div className="ink-strip">
        {['Lápiz','Flecha','Resaltar','Borrar','Mover'].map(t=><button key={t} aria-pressed={tool===t} onClick={()=>setTool(t)}>{t}</button>)}
        {!moving && <>{colors.map((c,i)=><button key={c} aria-label={['Negro','Azul','Rojo','Verde'][i]} aria-pressed={color===c}
          onClick={()=>{setColor(c);if(tool!=='Resaltar' && tool!=='Flecha')setTool('Lápiz')}}><span style={{background:c}}/></button>)}
        <select aria-label="Grosor" value={width} onChange={e=>{setWidth(+e.target.value);if(tool!=='Flecha') setTool('Lápiz')}}>
          <option value="2">Fino</option><option value="4">Medio</option><option value="7">Grueso</option>
        </select>
        <button aria-label="Deshacer" disabled={!past.length} onClick={()=>save(past.at(-1),past.slice(0,-1),[...future,note.ink])}>↶</button>
        <button aria-label="Rehacer" disabled={!future.length} onClick={()=>save(future.at(-1),[...past,note.ink],future.slice(0,-1))}>↷</button>
        </>}
        <button onClick={sheet}>Insertar hoja</button>
        </div>
        {zoom.percent>100 && <button className="zoom-reset" aria-label="Restablecer zoom" onClick={zoom.reset}>{zoom.percent}%</button>}
        <PenGuard guard={guard}/>
        <button className="ink-done" onClick={close}>Listo</button>
      </div>
    </div>,host.closest('.main')?.querySelector('.topbar')??host)}
  </>,host);
}
