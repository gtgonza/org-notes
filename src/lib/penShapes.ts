// The tail is drawn first. The head may be one V or two short strokes.
// Work in the shaft's coordinate system so left-handed and vertical arrows
// have the same thresholds as rightward arrows.
export function arrowPoints(p:number[]) {
  const x=p.at(-2)!,y=p.at(-1)!;
  const dx=x-p[0],dy=y-p[1],len=Math.hypot(dx,dy);
  if (len<9) return p;
  const k=Math.min(16,len*.32)/len;
  const tip=[x,y,x,y];
  const wing=(side:number)=>[x-k*(dx+side*dy*.55),y-k*(dy-side*dx*.55)];
  return [p[0],p[1],...tip,...wing(1),...wing(1),...tip,...wing(-1)];
}

export function closedLoop(p:number[]) {
  if (p.length<14) return false;
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity,area=0;
  for(let i=0;i<p.length;i+=2) {
    const j=(i+2)%p.length;
    left=Math.min(left,p[i]);right=Math.max(right,p[i]);
    top=Math.min(top,p[i+1]);bottom=Math.max(bottom,p[i+1]);
    area+=p[i]*p[j+1]-p[j]*p[i+1];
  }
  const w=right-left,h=bottom-top;
  const gap=Math.hypot(p[0]-p.at(-2)!,p[1]-p.at(-1)!);
  return w>=12 && h>=12 && gap<Math.min(22,Math.max(9,Math.min(w,h)*.62)) &&
    Math.abs(area)/(2*w*h)>.48 && Math.abs(area)/(2*w*h)<1.13;
}

export function arrowTip(p:number[]) {
  if(p.length<8) return;
  let far=0,length=0;
  for (let i=2;i<p.length;i+=2) {
    const d=Math.hypot(p[i]-p[0],p[i+1]-p[1]);
    if (d>length) { length=d; far=i }
  }
  if(length<9) return;
  const x=p[far],y=p[far+1],ux=(x-p[0])/length,uy=(y-p[1])/length;
  let left=false,right=false,head=false;
  for(let i=2;i<p.length;i+=2) {
    const a=x-p[i],b=y-p[i+1],back=a*ux+b*uy,side=a*uy-b*ux;
    if (!head && Math.hypot(a,b)<Math.min(9,length*.22)) head=true;
    if (!head) {
      if(Math.abs(side)>Math.max(7,length*.2)) return;
      continue;
    }
    if (Math.hypot(a,b)>Math.min(48,length*.8)) return;
    if (back<Math.min(3,length*.2) || Math.abs(side)>back*2.5 || Math.abs(side)<back*.18) continue;
    if(side>Math.min(3,length*.13)) left=true;
    if(side< -Math.min(3,length*.13)) right=true;
  }
  if (left && right) return {x,y,ux,uy};
}

export function combineArrow(shaft:number[],heads:number[][]) {
  const x=shaft.at(-2)!,y=shaft.at(-1)!;
  const length=Math.hypot(x-shaft[0],y-shaft[1]);
  if (length<23) return;
  const joint=[x,y,x,y];
  const joined=[...shaft,...joint];
  for (const p of heads) {
    if (!p.length) return;
    let distance=Infinity,far=0;
    for (let i=0;i<p.length;i+=2) {
      const d=Math.hypot(p[i]-x,p[i+1]-y);
      distance=Math.min(distance,d);
      far=Math.max(far,d);
    }
    if (distance>Math.min(11,length*.2) || far>Math.min(48,length*.72)) return;
    joined.push(...p,...joint);
  }
  return arrowTip(joined)?joined:undefined;
}
