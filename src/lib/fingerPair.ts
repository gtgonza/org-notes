export type Contact={x:number;y:number};
export type Frame=Contact & {span:number};
type Finger=Contact & {start:Contact;time:number};
export function midpoint(a:Contact,b:Contact):Frame {
  return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,span:Math.hypot(b.x-a.x,b.y-a.y)};
}

// Only start on two deliberately moving fingertips. A resting palm often
// arrives much earlier, and some tablets report its contact width as 1 px.
export function fingerPair() {
  const fingers=new Map<number,Finger>();
  let pair:number[]=[];
  let last:Frame|undefined;
  let started=false;
  function clear() {
    pair=[];
    last=undefined;
    started=false;
    fingers.clear();
  }
  function up(id:number) {
    fingers.delete(id);
    if (pair.includes(id)) {
      clear();
      return true;
    }
    return false;
  }
  function down(id:number,p:Contact,time:number) {
    if (started) return;
    fingers.set(id,{...p,time,start:p});
  }
  function move(id:number,p:Contact) {
    const current=fingers.get(id);
    if (!current || (started && !pair.includes(id))) return;
    Object.assign(current,p);
    if (!started) {
      const moved=(f:Finger)=>Math.hypot(f.x-f.start.x,f.y-f.start.y)>=4;
      if (!moved(current)) return;
      const partner=[...fingers.entries()].reverse().find(([key,f])=>key!==id &&
        Math.abs(f.time-current.time)<420 && moved(f) && midpoint(f.start,current.start).span>=22);
      if (!partner) return;
      pair=[partner[0],id];
      last=midpoint(partner[1].start,current.start);
      started=true;
    }
    const next=midpoint(fingers.get(pair[0])!,fingers.get(pair[1])!);
    const prev=last!;
    last=next;
    return {prev,next};
  }
  return {clear,down,move,up};
}

export function nextScale(scale:number,prev:Frame,next:Frame,max=3) {
  const ratio=Math.max(20,next.span)/Math.max(20,prev.span);
  return Math.max(1,Math.min(max,scale*ratio));
}
