import {it,expect,vi,afterEach} from 'vitest';
import {loadFolds,saveFolds} from './foldCheckpoint';
import {setMeta,getMeta} from './db';

vi.mock('./db',()=>({setMeta:vi.fn(),getMeta:vi.fn()}));
afterEach(()=>{vi.unstubAllGlobals();vi.resetAllMocks();});
it('restores the latest fold mapping when reload interrupts its write',async()=>{
  const store=new Map<string,string>();
  vi.stubGlobal('sessionStorage',{
    setItem:(k:string,v:string)=>store.set(k,v),
    getItem:(k:string)=>store.get(k),
    removeItem:(k:string)=>store.delete(k),
  });
  let commit!:()=>void;
  vi.mocked(setMeta).mockImplementationOnce(()=>new Promise<void>(resolve=>{commit=resolve;}))
    .mockRejectedValueOnce(new Error('unload'));
  const first=saveFolds({a:[2]});
  await expect(saveFolds({a:[4]})).rejects.toThrow('unload');
  commit();
  await first;
  expect(await loadFolds()).toEqual({a:[4]});
  expect(setMeta).toHaveBeenLastCalledWith('folds',{a:[4]});
  expect(store.size).toBe(0);
});
it('uses IndexedDB when tab storage is restricted',async()=>{
  vi.stubGlobal('sessionStorage',undefined);
  vi.mocked(getMeta).mockResolvedValue({a:[7]});
  expect(await loadFolds()).toEqual({a:[7]});
  await saveFolds({});
  expect(setMeta).toHaveBeenCalledWith('folds',{});
});
