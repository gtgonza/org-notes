// Offsets are UTF-16 positions inside ProseMirror text blocks, not page pixels.
export type InkSpan = {id:string; from:number; to:number};
export type ShapeAnchor={kind:'circle'|'arrow';x:number;y:number;width:number;height:number};
export type Phrase = {shape?:ShapeAnchor; key:string; spans:InkSpan[]; left:number; right:number; top:number};
function validPhrase(p:Phrase) {
  if (p.shape!==undefined) {
    const s=p.shape;
    if (!s || !['circle','arrow'].includes(s.kind) || ![s.x,s.y,s.width,s.height].every(Number.isFinite) ||
      s.width<=0 || s.height<=0) return false;
  }
  return typeof p.key==='string' && [p.left,p.right,p.top].every(Number.isFinite) && Array.isArray(p.spans) &&
    p.spans.length>0 && p.spans.every(r=>typeof r.id==='string' &&
      Number.isSafeInteger(r.from) && Number.isSafeInteger(r.to) && r.from>=0 && r.to>r.from);
}
export type InkOrigin = { pin?:number; phrase?:Phrase; id:string; x:number; y:number; size:number; span:number; offset?:number };
export type Stroke = { over?:InkOrigin; anchor?:string; color: string; width: number; points: number[] };
export const colors = ['#202b3c','#225ac4','#bc3447','#127763'];
export const pageWidth = 1000;

export function decodeInk(raw?: string): Stroke[] {
  if (!raw) return [];
  const lines: Stroke[] = JSON.parse(raw);
  if (!Array.isArray(lines) || !lines.every(s => (!s.over || (typeof s.over.id==='string' &&
    (s.over.pin===undefined || (Number.isSafeInteger(s.over.pin) && s.over.pin>=0)) &&
    (s.over.phrase===undefined || validPhrase(s.over.phrase)) &&
    [s.over.x,s.over.y,s.over.size,s.over.span].every(Number.isFinite) && s.over.size>0 && s.over.span>0 &&
    (s.over.offset===undefined || Number.isSafeInteger(s.over.offset)))) && (s.anchor===undefined || typeof s.anchor==="string") && colors.includes(s.color) &&
    [2,4,7,24].includes(s.width) && Array.isArray(s.points) && s.points.length >= 2 &&
    s.points.length % 2 === 0 && s.points.every(Number.isFinite))) throw Error('Trazos inválidos');
  return lines;
}

export function bottom(lines: Stroke[]) {
  let y = 0;
  for (const s of lines) for (let i=1; i<s.points.length; i+=2) y=Math.max(y,s.points[i]);
  return y;
}

// Smooth through adjacent midpoints. A zero-length line with round caps is a dot.
export function path(p: number[]) {
  let d = 'M'+p[0]+' '+p[1];
  for (let i=2; i<p.length-2; i+=2) {
    d+='Q'+p[i]+' '+p[i+1]+' '+(p[i]+p[i+2])/2+' '+(p[i+1]+p[i+3])/2;
  }
  return d+'L'+p.at(-2)+' '+p.at(-1);
}

export function hits(s: Stroke, x:number, y:number) {
  const p=s.points;
  for (let i=0;i<p.length;i+=2) {
    const dx=(p[i+2]??p[i])-p[i], dy=(p[i+3]??p[i+1])-p[i+1];
    const a=x-p[i], b=y-p[i+1];
    const t=Math.max(0,Math.min(1,(a*dx+b*dy)/(dx*dx+dy*dy||1)));
    if ((a-dx*t)**2+(b-dy*t)**2 <= (10+s.width/2)**2) return true;
  }
  return false;
}

export function inkSvg(raw:string) {
  const lines=decodeInk(raw);
  const height=bottom(lines)+48;
  const strokes=lines.map(s=>`<path stroke="${s.color}" stroke-width="${s.width}" opacity="${s.width===24?0.25:1}" d="${path(s.points)}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${pageWidth} ${height}" fill="none" stroke-linecap="round" stroke-linejoin="round"><rect width="100%" height="100%" fill="white"/>${strokes}</svg>`;
}

export function inkGroups(raw?:string) {
  const groups=new Map<string,Stroke[]>();
  for (const line of decodeInk(raw)) {
    if (line.over) continue;
    const key=line.anchor??'';
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key)!.push(line);
  }
  return groups;
}
