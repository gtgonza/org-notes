import {expect,it} from 'vitest';
import {fingerPair,nextScale} from './fingerPair';

it('ignores a stationary palm and a drifting contact that arrived before the two fingers',()=>{
  const g=fingerPair();
  g.down(1,{x:10,y:20},0);
  g.down(2,{x:100,y:20},700);
  expect(g.move(2,{x:100,y:65})).toBeUndefined();
  expect(g.move(1,{x:16,y:28})).toBeUndefined();
  g.down(3,{x:200,y:20},790);
  const move=g.move(3,{x:200,y:65});
  expect(move?.prev).toEqual({x:150,y:20,span:100});
  expect(move?.next).toEqual({x:150,y:65,span:100});
  expect(g.move(1,{x:8,y:130})).toBeUndefined();
  expect(g.up(1)).toBe(false);
  expect(g.up(2)).toBe(true);
  expect(g.move(3,{x:200,y:100})).toBeUndefined();
});

it('requires both fingertips to move and a fresh pair after interruption',()=>{
  const g=fingerPair();
  g.down(2,{x:90,y:20},5);
  g.down(4,{x:190,y:20},45);
  expect(g.move(2,{x:91,y:20})).toBeUndefined();
  expect(g.move(4,{x:240,y:20})).toBeUndefined();
  const pinch=g.move(2,{x:40,y:20})!;
  expect(nextScale(1,pinch.prev,pinch.next)).toBe(2);
  expect(nextScale(2,pinch.prev,pinch.next)).toBe(3);
  expect(nextScale(2,pinch.prev,pinch.next,2.5)).toBe(2.5);
  expect(nextScale(1,pinch.next,pinch.prev)).toBe(1);
  g.clear();
  expect(g.move(2,{x:45,y:20})).toBeUndefined();
  expect(g.move(4,{x:250,y:20})).toBeUndefined();
});

it('does not pair contacts very close together',()=>{
  const g=fingerPair();
  g.down(1,{x:30,y:50},0);
  g.down(2,{x:41,y:54},15);
  expect(g.move(1,{x:60,y:50})).toBeUndefined();
  expect(g.move(2,{x:71,y:54})).toBeUndefined();
});
