import { useEffect, useState } from 'react';
import type { Note } from '../types';
import { keepVersion, setMeta, versions, type Revision } from '../lib/db';
import { compareLines, decodeBackup, inTrash, policy, policyKey, type Library, type Policy } from '../lib/recovery';
import { directory, directoryKey, listBackups, readBackup, type BackupKey } from '../lib/backups';

type Tab = 'Historial'|'Papelera'|'Respaldos';
const date = (time: string|number) => new Date(time).toLocaleString('es-CL');
const pick = (window as Window & {showDirectoryPicker?: (opts:{mode:string})=>Promise<FileSystemDirectoryHandle>}).showDirectoryPicker;

export function Recovery(props: {
  notes: Note[];
  current?: Note;
  close: ()=>void;
  backup: ()=>Promise<void>;
  restore: (library: Library)=>Promise<void>;
  recover: (note: Revision['note'], current: Note)=>Promise<void>;
  warning: string;
}) {
  const [tab,select] = useState<Tab>(props.current ? 'Historial' : 'Papelera');
  const [options,change] = useState(policy);
  const [rows,setRows] = useState<Revision[]>([]);
  const [copies,setCopies] = useState<BackupKey[]>([]);
  const [folder,setFolder] = useState('');
  const [message,say] = useState('');
  const [busy,setBusy] = useState(false);
  const [index,setIndex] = useState(0);
  const [query,search] = useState('');
  const [diff,toggle] = useState(true);
  const current = props.current;
  const refresh = async () => {
    if (current) setRows(await versions(current.id));
    setCopies(await listBackups());
    setFolder((await directory())?.name ?? '');
  };
  const run = async (action:()=>Promise<void>) => {
    setBusy(true);
    say('');
    try { await action(); }
    catch (e) { say(e instanceof Error ? e.message : 'No se pudo completar la acción.'); }
    finally { setBusy(false); }
  };
  useEffect(()=>{void run(refresh);},[current?.id]);
  useEffect(()=>{
    const escape = (e:KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) props.close();
      if ((e.ctrlKey || e.metaKey) && ['p','k'].includes(e.key.toLowerCase())) {
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    };
    window.addEventListener('keydown',escape,true);
    return ()=>window.removeEventListener('keydown',escape,true);
  },[busy,props.close]);

  const configure = (key:keyof Policy, value:string) => {
    const next = {...options,[key]:Number(value)};
    try { localStorage.setItem(policyKey,JSON.stringify(next)); change(next); }
    catch { say('No se pudo guardar esta preferencia.'); }
  };
  const load = async (blob:Blob) => {
    const saved = await decodeBackup(await blob.text());
    const count = saved.notes.filter(n=>!n.deleted).length;
    if (confirm('¿Restaurar la biblioteca completa con '+count+' notas activas? Las notas posteriores pasarán a la papelera. Se guardará una copia previa. Los cambios se sincronizarán si usas la nube.')) await props.restore(saved);
  };
  const trash = tab === 'Papelera' ? props.notes.filter(n=>inTrash(n,options.days) &&
    (n.title+' '+n.folder).toLowerCase().includes(query.toLowerCase())).sort((a,b)=>b.updated.localeCompare(a.updated)) : [];
  const original = tab === 'Historial' ? current : trash[index];
  const previous = tab === 'Historial' ? rows[index]?.note : original;
  return <div className="overlay recovery" onMouseDown={e=>{if (!busy && e.target===e.currentTarget) props.close();}}>
    <div className="modal" role="dialog" aria-modal="true" aria-label="Recuperación">
      <div className="rec-head"><h3>Recuperación</h3><button autoFocus className="text-btn" disabled={busy} onClick={props.close}>Cerrar</button></div>
      <fieldset disabled={busy}>
        <div className="rec-tabs">
          {(['Historial','Papelera','Respaldos'] as Tab[]).filter(t=>current || t!=='Historial').map(t=>
            <button key={t} className="text-btn" aria-pressed={t===tab} onClick={()=>{select(t);setIndex(0);say('');void run(refresh);}}>{t}</button>)}
        </div>
        {props.warning && <p className="rec-warning">{props.warning}</p>}
        <div role="status">{busy ? 'Procesando…' : message}</div>
        {tab === 'Respaldos' ? <>
          <p>Copias locales en este navegador, independientes de Firebase. Descarga una copia fuera del navegador para protegerte si se borran sus datos. Los archivos JSON contienen tus notas sin cifrar.</p>
          <div className="rec-controls">
            <label>Frecuencia <select value={options.hours} onChange={e=>configure('hours',e.target.value)}>
              {[1,6,24].map(h=><option key={h} value={h}>Cada {h} h</option>)}</select></label>
            <label>Copias por tipo <select value={options.copies} onChange={e=>configure('copies',e.target.value)}>
              {[3,7,14,30].map(n=><option key={n}>{n}</option>)}</select></label>
          </div>
          <p>Se ejecutan con la aplicación abierta. La retención local se aplica al crear otra copia del mismo tipo.</p>
          {pick && <div className="rec-controls">
            <button className="text-btn" onClick={()=>void run(async()=>{
              const dir = await pick.call(window,{mode:'readwrite'});
              await setMeta(directoryKey,dir); setFolder(dir.name);
            })}>{folder ? 'Carpeta · '+folder : 'Elegir carpeta de exportación automática'}</button>
            {folder && <button className="text-btn" onClick={()=>void run(async()=>{await setMeta(directoryKey,null);setFolder('');})}>Desvincular</button>}
          </div>}
          <div className="rec-controls">
            <button className="text-btn" onClick={()=>void run(async()=>{await props.backup();await refresh();say('Respaldo verificado.');})}>Crear respaldo</button>
            <label>Importar JSON <input type="file" accept=".json" onChange={e=>{
              const file = e.target.files?.[0]; e.target.value=''; if (file) void run(()=>load(file));
            }}/></label>
          </div>
          {copies.map(k=><div className="rec-copy" key={k.join(':')}>
            <div>{k[2]} · {k[3]} notas<br/><small>{date(k[1])}</small></div>
            <button className="text-btn" onClick={()=>void run(async()=>{
              const blob=await readBackup(k); await decodeBackup(await blob.text());
              const a=document.createElement('a'); a.href=URL.createObjectURL(blob);
              a.download='org-notes-'+k[1]+'.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),30000);
            })}>Descargar</button>
            <button className="text-btn" onClick={()=>void run(async()=>load(await readBackup(k)))}>Restaurar</button>
          </div>)}
        </> : <>
          {tab==='Papelera' ? <>
            <div className="rec-controls">
              <input placeholder="Buscar en papelera" value={query} onChange={e=>{search(e.target.value);setIndex(0);}}/>
              <label>Mostrar <select value={options.days} onChange={e=>{configure('days',e.target.value);setIndex(0);}}>
                {[7,30,90,365,0].map(n=><option key={n} value={n}>{n ? 'Últimos '+n+' días' : 'Todo'}</option>)}</select></label>
            </div>
            <p>El período filtra la vista. Los registros eliminados se conservan para la sincronización.</p>
          </> : <p>{current?.title || 'Sin título'} · Hasta 50 versiones locales. La escritura se agrupa en períodos de cinco minutos.</p>}
          {(tab==='Historial' ? rows.length : trash.length) ? <select className="rec-choice" aria-label="Versión o nota" value={index} onChange={e=>setIndex(Number(e.target.value))}>
            {tab==='Historial' ? rows.map((r,i)=><option key={i} value={i}>{date(r.note.updated)} · {r.reason}</option>) :
              trash.map((n,i)=><option key={n.id} value={i}>{n.title || 'Sin título'} · {date(n.updated)}</option>)}
          </select> : <p>{tab==='Historial' ? 'Todavía no hay versiones anteriores.' : 'No hay notas en este período.'}</p>}
          {previous && original && <>
            <div className="rec-controls"><span>{previous.folder || 'Inicio'} / {previous.title || 'Sin título'}</span>
              {tab==='Historial' && <label><input type="checkbox" checked={diff} onChange={()=>toggle(!diff)}/> Comparar con actual</label>}
            </div>
            {previous.ink && <small>Esta versión contiene escritura a mano.</small>}
            {tab==='Historial' && previous.ink!==original.ink && <small>La escritura a mano difiere de la actual.</small>}
            {tab==='Historial' && diff ? <><small>− Versión anterior　 + Versión actual</small>
              <pre>{compareLines(previous.body,original.body).map((line,i)=><span className={line.kind} key={i}>{line.kind==='same'?'  ':line.kind==='added'?'+ ':'− '}{line.text}{'\n'}</span>)}</pre></> :
              <pre>{previous.body}</pre>}
            <button className="text-btn" onClick={()=>void run(async()=>{
              if (tab==='Historial') {
                if (!confirm('¿Restaurar esta versión? La actual quedará en el historial.')) return;
                await keepVersion(original,'Antes de restaurar');
              }
              await props.recover(previous,original);
            })}>{tab==='Historial' ? 'Restaurar versión' : 'Recuperar nota'}</button>
          </>}
        </>}
      </fieldset>
    </div>
  </div>;
}
