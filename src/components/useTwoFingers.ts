import {useLayoutEffect, useRef, useState} from 'react';
import {fingerPair, nextScale, type Frame} from '../lib/fingerPair';

type Change={prev:Frame;next:Frame};

// Registered before the palm guard so the guard can still suppress all
// native touch actions and compatibility clicks, including in pen-only mode.
export function useTwoFingers(surface:Element|null,active:boolean,apply:(change:Change)=>void) {
  const callback=useRef(apply);
  useLayoutEffect(()=>{callback.current=apply});
  useLayoutEffect(()=>{
    if (!active || !surface) return;
    const pair=fingerPair();
    let frame=0, pending:Change|undefined, pen:number|undefined;
    let initialSpan=0, pinching=false;
    function flush() {
      cancelAnimationFrame(frame);
      frame=0;
      if (pending) {
        // Both touch moves have normally arrived by this frame. Ignore minor
        // changes of spacing during a pan, but keep the full pinch distance.
        if (!initialSpan) initialSpan=pending.prev.span;
        if (!pinching) {
          pending.prev.span=initialSpan;
          if (Math.abs(pending.next.span-initialSpan)>Math.max(7,initialSpan*.05)) pinching=true;
          else pending.next={...pending.next,span:initialSpan};
        }
        callback.current(pending);
      }
      pending=undefined;
    }
    function cancel() {
      pair.clear();
      pinching=false;initialSpan=0;
      pending=undefined;
      cancelAnimationFrame(frame);
      frame=0;
      pen=undefined;
    }
    function handle(e:PointerEvent) {
      const id=e.pointerId;
      const start=e.type==='pointerdown';
      const end=e.type==='pointerup' || e.type==='pointercancel';
      if (e.pointerType==='pen' || e.pointerType==='mouse') {
        if (start) {cancel();pen=id}
        else if (end && pen===id) pen=undefined;
        return;
      }
      if (e.pointerType!=='touch' || pen!==undefined) return;
      if (end || Math.max(e.width,e.height)>=38) {
        if (end) flush();
        if (pair.up(id)) {pinching=false;initialSpan=0}
        return;
      }
      const p={x:e.clientX,y:e.clientY};
      if (start) {
        if (surface?.contains(e.target as Node)) pair.down(id,p,e.timeStamp);
      } else {
        const change=pair.move(id,p);
        if (!change) return;
        pending={prev:pending?.prev??change.prev,next:change.next};
        if (!frame) frame=requestAnimationFrame(flush);
      }
    }
    const events=['pointerdown','pointermove','pointerup','pointercancel'] as const;
    for(const name of events) window.addEventListener(name,handle,true);
    window.addEventListener('blur',cancel);
    return ()=>{
      cancel();
      for(const name of events) window.removeEventListener(name,handle,true);
      window.removeEventListener('blur',cancel);
    };
  },[active,surface]);
}

// Keep the editor's line breaks fixed and transform the text and SVG together.
// The top bar stays unscaled and vertical scrolling uses the existing scroller.
export function useNoteZoom(host:HTMLElement|null,enabled:boolean,moving:boolean) {
  const [percent,show]=useState(100);
  const view=useRef({scale:1,x:0});
  function transform(old:Frame,next:Frame,scale:number) {
    if (!host) return;
    const main=host.closest<HTMLElement>('.main');
    if (!main) return;
    const scroller=getComputedStyle(main).overflowY==='visible'?document.scrollingElement:main;
    if (!scroller) return;
    const r=host.getBoundingClientRect();
    const ratio=scale/view.current.scale;
    const dx=next.x-r.left-(old.x-r.left)*ratio;
    const dy=next.y-r.top-(old.y-r.top)*ratio;
    const x=Math.max(-r.width/view.current.scale*(scale-1),Math.min(0,view.current.x+dx));
    view.current={scale,x};
    if (scale===1) {
      host.style.removeProperty('transform');
      host.style.removeProperty('margin-bottom');
      delete host.dataset.inkZoom;
    } else {
      host.dataset.inkZoom=String(scale);
      host.style.transform='translateX('+x+'px) scale('+scale+')';
      host.style.marginBottom=host.offsetHeight*(scale-1)+'px';
    }
    scroller.scrollTop+=host.getBoundingClientRect().top-r.top-dy;
    show(Math.round(scale*100));
  }
  useTwoFingers(host?.closest('.pane')??host,enabled && !moving,({prev,next})=>{
    transform(prev,next,nextScale(view.current.scale,prev,next));
  });
  function reset() {
    if (view.current.scale===1) return;
    const r=host?.closest('.main')?.getBoundingClientRect();
    const middle={x:r?r.left+r.width/2:innerWidth/2,y:innerHeight/2,span:1};
    transform(middle,middle,1);
  }
  useLayoutEffect(()=>{
    if (!enabled || !host) return;
    const resize=new ResizeObserver(()=>{
      if (view.current.scale===1) return;
      const r=host.getBoundingClientRect();
      const pos={x:r.left,y:r.top,span:1};
      transform(pos,pos,view.current.scale);
    });
    resize.observe(host);
    return ()=>{resize.disconnect();reset()};
  },[host,enabled]);
  return {percent,reset};
}
