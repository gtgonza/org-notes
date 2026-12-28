import {expect,test} from 'vitest';
import {arrowPoints,arrowTip,closedLoop,combineArrow} from './penShapes';
import {decodeInk} from './ink';

test('loops in either direction can close with a small gap',()=>{
  for (const dir of [-1,1]) {
    const p=Array.from({length:50},(_,i)=>[80+44*Math.cos(i*dir*.125),50+14*Math.sin(i*dir*.125)]).flat();
    expect(closedLoop(p)).toBe(true);
    expect(closedLoop(p.slice(0,60))).toBe(false);
  }
  expect(closedLoop([2,2,10,3,15,3,20,4,30,4,40,5,55,4])).toBe(false);
});

test('the tip is independent of drawing direction and shaft angle',()=>{
  for (const [x,y] of [[0,80],[90,10],[200,150],[212,80],[90,200],[102,80]]) {
    expect(arrowTip(arrowPoints([90,80,x,y]))).toMatchObject({x,y});
  }
  expect(arrowTip([1,2,3,4,45,3,78,2])).toBeUndefined();
});

test('one V or two separate wings near a line end form an arrow',()=>{
  const shaft=[20,40,50,40,110,40];
  expect(arrowTip(combineArrow(shaft,[[96,33,110,40,96,48]])!)).toMatchObject({x:110,y:40});
  expect(arrowTip(combineArrow(shaft,[[110,40,96,33],[110,40,96,48]])!)).toMatchObject({x:110,y:40});
  expect(combineArrow(shaft,[[90,35,106,40]])).toBeUndefined();
  expect(combineArrow(shaft,[[5,40,0,30]])).toBeUndefined();
});

test('shape dimensions must be positive and finite',()=>{
  const shape={x:20,y:40,width:0,height:12,kind:'circle'};
  const phrase={key:'a',spans:[{id:'p0',from:0,to:4}],top:0,left:0,right:0,shape};
  const line={points:[1,1],width:2,color:'#225ac4',over:{size:16,span:700,id:'p0',x:0,y:0,phrase}};
  expect(()=>decodeInk(JSON.stringify([line]))).toThrow();
  shape.width=36;
  expect(decodeInk(JSON.stringify([line]))).toEqual([line]);
});
