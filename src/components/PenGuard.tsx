import {useLayoutEffect,useState} from 'react';

const key='org-notes:pen-only';
function preference() {
  try {return localStorage.getItem(key)} catch {return null}
}

// Pointer capture on the pen alone does not suppress a second contact on
// the toolbar. Filter touch independently, without using isPrimary: the palm
// can have arrived first. Keep keyboard, stylus and mouse controls available.
export function usePenGuard(active:boolean, moving:boolean, finger=false) {
  const [locked,setLocked]=useState(()=>preference()==='on');
  function choose(value:boolean) {
    setLocked(value);
    try {localStorage.setItem(key,value?'on':'off')} catch { /* session only */ }
  }
  useLayoutEffect(()=>{
    if (!active || moving || finger) return;
    const saved=preference();
    if (saved!==null && locked!==(saved==='on')) setLocked(saved==='on');
    let down=false,blocked=false,lastTouch=0,penTime=0;
    const root=document.documentElement;
    if (locked) root.classList.add('ink-pen-only');
    function cancel(e:Event) {
      if (e.cancelable) e.preventDefault();
      e.stopImmediatePropagation();
    }
    function pointer(e:PointerEvent) {
      if (e.pointerType==='pen') {
        penTime=performance.now();
        down=e.type==='pointerdown';
        blocked=false;
        if (down && !locked && preference()===null && e.target instanceof Element &&
            e.target.closest('svg.direct-ink,.ink-scroll svg')) choose(true);
        return;
      }
      if (e.type!=='pointerdown') return;
      blocked=false;
      if (e.pointerType!=='touch') return;
      const large=Math.max(e.width,e.height)>=38;
      const toggle=e.target instanceof Element && e.target.closest('.pen-guard');
      if (locked && toggle && !down && !large) {
        const now=performance.now();
        if (lastTouch && now-lastTouch<550) return;
        lastTouch=now;
      }
      blocked=locked || large || down || (penTime>0 && performance.now()-penTime<180);
      if (blocked) cancel(e);
    }
    function click(e:MouseEvent) {
      if (!e.detail || ('pointerType' in e && e.pointerType==='pen')) return;
      if (blocked || (locked && 'pointerType' in e && e.pointerType==='touch' &&
          !(e.target instanceof Element && e.target.closest('.pen-guard')))) cancel(e);
    }
    function contact(e:TouchEvent) {
      // Safari can synthesize a compatibility click even when a pointer
      // was cancelled. Cancel only direct finger events, never the stylus.
      if (blocked && Array.from(e.changedTouches).every(t=>
        (t as Touch & {touchType?:string}).touchType==='direct')) cancel(e);
    }
    function escape(e:KeyboardEvent) {
      if (locked && e.key==='Escape') choose(false);
    }
    function menu(e:Event) { if (locked || down) cancel(e) }
    window.addEventListener('touchstart',contact,{passive:false,capture:true});
    document.addEventListener('pointerdown',pointer,true);
    document.addEventListener('pointerup',pointer,true);
    document.addEventListener('pointercancel',pointer,true);
    window.addEventListener('click',click,true);
    window.addEventListener('contextmenu',menu,true);
    window.addEventListener('keydown',escape,true);
    return ()=>{
      root.classList.remove('ink-pen-only');
      window.removeEventListener('touchstart',contact,true);
      document.removeEventListener('pointerdown',pointer,true);
      document.removeEventListener('pointerup',pointer,true);
      document.removeEventListener('pointercancel',pointer,true);
      window.removeEventListener('click',click,true);
      window.removeEventListener('contextmenu',menu,true);
      window.removeEventListener('keydown',escape,true);
    };
  },[active,moving,locked,finger]);
  return {locked,toggle:()=>choose(!locked)};
}

export function PenGuard({guard}:{guard:ReturnType<typeof usePenGuard>}) {
  return <button className="pen-guard" aria-label="Solo Pencil" aria-pressed={guard.locked}
    title="Desactivar con el lápiz, dos toques de dedo o Escape"
    onClick={guard.toggle}>Solo Pencil</button>;
}
