import type { Editor } from '@tiptap/core';
import { blockLayout } from '../lib/blockIds';
import { useTwoFingers } from './useTwoFingers';
import { nextScale } from '../lib/fingerPair';
import { PenGuard, usePenGuard } from './PenGuard';
import { DirectInk } from './DirectInk';
import { placeInk } from './live/inlineInk';
import { useLayoutEffect, type RefObject, memo, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { Note } from '../types';
import { bottom, colors, decodeInk, hits, pageWidth, path, type Stroke } from '../lib/ink';
import './ink.css';

export type InkProps = { note: Note; onInk: (ink?:string,layout?:string)=>void };
type Props=InkProps & {editor:Editor;openInk:RefObject<(id:string)=>void>};
type Tool = 'Lápiz'|'Resaltar'|'Borrar'|'Mover';
const Line = memo(({s}:{s:Stroke}) => <path stroke={s.color} strokeWidth={s.width}
  opacity={s.width===24 ? .25 : 1} d={path(s.points)} />);

export function InkPad({note,onInk,editor,openInk}:Props) {
  const [drawing,setDrawing]=useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open,setOpen]=useState(false);
  const key=useRef<string|null>(null);
  const lastEmpty=useRef(false);
  function show(id:string|null) {
    lastEmpty.current=false;
    key.current=id;
    setOpen(true);
    dialog.current?.showModal();
  }
  useLayoutEffect(()=>{openInk.current=show},[openInk]);
  return <>
    <DirectInk note={note} editor={editor} onInk={onInk} enabled={drawing}
      close={()=>setDrawing(false)} sheet={()=>{setDrawing(false);show(null)}} />
    <button aria-pressed={drawing} className={'icon-btn ink-launch'+(note.ink?' has-ink':'')} title="Escribir a mano"
      aria-label="Escribir a mano" onMouseDown={e=>e.preventDefault()} onClick={()=>{editor.commands.blur();setDrawing(!drawing)}}>
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
        <path d="M3 21l1-5L17 3q1-1 2 0l2 2q1 1 0 2L8 20zM14 6l4 4M4 16l4 4"/>
      </svg>
    </button>
    <dialog ref={dialog} className="ink-dialog" aria-label="Escritura a mano" onClose={()=>{
        setOpen(false);
        if (!editor.isDestroyed && key.current!==null) {
          editor.state.doc.descendants((node,pos)=>{
            if (node.type.name!=='inkSheet' || node.attrs.key!==key.current) return;
            if (lastEmpty.current) editor.commands.deleteRange({from:pos,to:pos+1});
            editor.commands.focus(lastEmpty.current?pos:pos+1);
          });
        }
      }}
      onKeyDown={e=>e.stopPropagation()}>
      {open && <Sheet note={note} anchor={key.current} onSave={lines=>{
        if (key.current===null) key.current=placeInk(editor);
        lastEmpty.current=lines.length===0;
        const all=decodeInk(note.ink).filter(s=>s.over || (s.anchor??'')!==key.current);
        for(const line of lines) all.push({...line,anchor:key.current});
        const raw=all.length?JSON.stringify(all):undefined;
        onInk(raw,blockLayout(editor.state.doc));
        return raw;
      }} close={()=>dialog.current?.close()} />}
    </dialog>
  </>;
}

function Sheet({note,anchor,onSave,close}:{note:Note;anchor:string|null;onSave:(lines:Stroke[])=>string|undefined;close:()=>void}) {
  const [tool,setTool]=useState<Tool>('Lápiz');
  const [color,setColor]=useState(colors[1]);
  const [width,setWidth]=useState(2);
  const [zoom,setZoom]=useState(100);
  const [finger,setFinger]=useState(false);
  const [scroll,setScroll]=useState<HTMLDivElement|null>(null);
  useTwoFingers(scroll,tool!=='Mover' && !finger,({prev,next})=>{
    const sheet=scroll?.querySelector('svg');
    if (!scroll || !sheet) return;
    const r=sheet.getBoundingClientRect();
    const start=parseFloat(sheet.style.width);
    const end=nextScale(start/100,prev,next,2.5)*100;
    sheet.style.width=end+'%';
    scroll.scrollLeft+=(prev.x-r.left)*end/start-(next.x-r.left);
    scroll.scrollTop+=(prev.y-r.top)*end/start-(next.y-r.top);
    setZoom(end);
  });
  const guard=usePenGuard(true,tool==='Mover',finger);
  const [grid,setGrid]=useState('Líneas');
  const [warning,warn]=useState('');
  const [history,setHistory]=useState<{past:Stroke[][];future:Stroke[][];base?:string}>({past:[],future:[]});
  const decoded=useMemo(()=>{try{return decodeInk(note.ink).filter(s=>!s.over && (s.anchor??"")===anchor)}catch{return null}},[note.ink,anchor]);
  const lines=decoded??[];
  const height=useMemo(()=>Math.max(1500,Math.ceil((bottom(lines)+650)/500)*500),[lines]);
  const savedLines=useMemo(()=>lines.map((s,i)=><Line key={i} s={s}/>),[lines]);
  const [preview,setPreview]=useState<Stroke[]|null>(null);
  const active=useRef<{id:number;line:Stroke;left:Stroke[];erase:boolean;base?:string}|null>(null);
  const past=history.base===note.ink?history.past:[];
  const future=history.base===note.ink?history.future:[];

  function save(next:Stroke[],before:Stroke[][],after:Stroke[][]) {
    const growth=JSON.stringify(next).length-JSON.stringify(lines).length;
    if (growth>0 && (note.ink?.length??0)+growth+64+new TextEncoder().encode(note.body).length>900000) {
      warn('No se guardó el último trazo. La nota está llena. Continúa en una nota nueva.');
      return;
    }
    warn('');
    const raw=onSave(next);
    setHistory({past:before.slice(-40),future:after,base:raw});
  }

  function sample(e:PointerEvent<SVGSVGElement>) {
    const a=active.current;
    if (!a || a.id!==e.pointerId) return;
    const rect=e.currentTarget.getBoundingClientRect();
    const scale=pageWidth/rect.width;
    const events=e.nativeEvent.getCoalescedEvents?.();
    for (const event of events?.length?events:[e.nativeEvent]) {
      const x=Math.round((event.clientX-rect.left)*scale), y=Math.round((event.clientY-rect.top)*scale);
      if (x<0 || x>pageWidth || y<0 || y>height) continue;
      if (a.erase) {
        a.left=a.left.filter(s=>!hits(s,x,y));
      } else {
        const p=a.line.points;
        if (!p.length || x!==p.at(-2) || y!==p.at(-1)) p.push(x,y);
      }
    }
    setPreview(a.erase?a.left:[{...a.line}]);
  }

  function start(e:PointerEvent<SVGSVGElement>) {
    if (!decoded || active.current || tool==='Mover' || (e.pointerType==='touch' && !finger) || e.button!==0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    active.current={id:e.pointerId,base:note.ink,erase:tool==='Borrar',left:lines,
      line:{color,width:tool==='Resaltar'?24:width,points:[]}};
    sample(e);
  }

  function finish(e:PointerEvent<SVGSVGElement>) {
    const a=active.current;
    if (!a || a.id!==e.pointerId) return;
    if (e.type==='pointerup') sample(e);
    active.current=null;
    setPreview(null);
    if (a.base!==note.ink) return warn('La nota cambió en otro dispositivo. Repite el último trazo.');
    if (a.erase ? a.left.length===lines.length : !a.line.points.length) return;
    save(a.erase?a.left:[...lines,a.line],[...past,lines],[]);
  }

  return <div className="ink-layout">
    <div className="ink-row">
      <strong>{note.title||'Sin título'}</strong>
      {!finger && <PenGuard guard={guard}/>}
      <button disabled={!past.length} onClick={()=>save(past.at(-1)!,past.slice(0,-1),[...future,lines])}>Deshacer</button>
      <button disabled={!future.length} onClick={()=>save(future.at(-1)!,[...past,lines],future.slice(0,-1))}>Rehacer</button>
      <button className="ink-done" onClick={close}>Listo</button>
    </div>
    <div className="ink-row ink-tools">
      {(['Lápiz','Resaltar','Borrar','Mover'] as const).map(t=><button key={t} aria-pressed={tool===t} onClick={()=>setTool(t)}>{t}</button>)}
      {colors.map((c,i)=><button key={c} aria-label={['Negro','Azul','Rojo','Verde'][i]} aria-pressed={color===c}
        onClick={()=>{setColor(c);if(tool!=='Resaltar')setTool('Lápiz')}}><span style={{background:c}}/></button>)}
      <select aria-label="Grosor" value={width} onChange={e=>{setWidth(+e.target.value);setTool('Lápiz')}}>
        <option value="2">Fino</option><option value="4">Medio</option><option value="7">Grueso</option>
      </select>
      <select aria-label="Papel" value={grid} onChange={e=>setGrid(e.target.value)}>
        <option>Líneas</option><option>Cuadros</option><option>Blanco</option>
      </select>
    </div>
    {(!decoded || warning) && <div role="alert">{warning||'No se pudo leer la escritura. Se conserva el original.'}</div>}
    <div className="ink-scroll" ref={setScroll}>
      <svg aria-label="Hoja" viewBox={'0 0 1000 '+height} fill="none" strokeLinecap="round" strokeLinejoin="round"
        style={{width:zoom+'%',touchAction:tool==='Mover'?'auto':'none',cursor:tool==='Mover'?'grab':'crosshair'}}
        onPointerDown={start} onPointerMove={sample} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
        <defs><pattern id="ink-grid" width="40" height="40" patternUnits="userSpaceOnUse">
          <path stroke="#d6dfec" d={grid==='Cuadros'?'M0 40V0H40':'M0 0H40'} strokeWidth="2"/>
        </pattern></defs>
        {grid!=='Blanco' && <rect width="100%" height="100%" fill="url(#ink-grid)"/>}
        {(!preview || !active.current?.erase) && savedLines}
        {preview?.map((s,i)=>s.points.length>0 && <Line key={i} s={s}/>)}
      </svg>
    </div>
    <div className="ink-row">
      <button disabled={guard.locked && !finger} aria-pressed={finger} onClick={()=>setFinger(!finger)}>Dibujar con dedo</button>
      <small>{tool==='Mover'?'Desliza para recorrer la hoja':finger?'Usa Mover para desplazarte':'Dos dedos para mover y ampliar'}</small>
      <button aria-label="Alejar" disabled={zoom<=100} onClick={()=>setZoom(Math.max(100,zoom-25))}>−</button>
      <button onClick={()=>setZoom(100)}>{Math.round(zoom)}%</button>
      <button aria-label="Acercar" disabled={zoom>=250} onClick={()=>setZoom(Math.min(250,zoom+25))}>+</button>
    </div>
  </div>;
}
