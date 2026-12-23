import {chromium,firefox,webkit} from 'playwright';
import assert from 'node:assert/strict';
import {seedAndOpen} from './fixture.mjs';

for (const name of (process.env.WRITING_ENGINES ?? 'chromium').split(',')) {
  const browser = await ({chromium,firefox,webkit})[name].launch({
    executablePath:name==='chromium' ? process.env.CHROME_PATH : undefined,
  });
  const page = await browser.newPage({serviceWorkers:'block'});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('dialog',d=>d.accept());
  const editor = page.locator('.live-editor');
  const field = editor.locator('p',{hasText:'Inicio'}).first();
  const panel = page.locator('.recovery');
  const button = name=>page.getByRole('button',{name,exact:true}).first().click();
  const menu = async ()=>{await button('Más acciones de la nota');await button('Historial y recuperación');};
  const close = async ()=>panel.getByText('Cerrar',{exact:true}).click();
  const write = async text=>{
    await field.click();await page.keyboard.press('End');await page.keyboard.type(text);
    await page.waitForTimeout(420);
  };
  try {
    await seedAndOpen(page,'# Respaldo\n\nInicio\n\n- Padre\n  - Hijo $x$');
    if (name==='chromium') {
      // Exercise file export without requesting access to a user's real files.
      await page.evaluate(async()=>{
        const root=await navigator.storage.getDirectory();
        const folder=await root.getDirectoryHandle('test-export',{create:true});
        const db=await new Promise(resolve=>{
          const req=indexedDB.open('org-notes');
          req.onsuccess=()=>resolve(req.result);
        });
        const tx=db.transaction('meta','readwrite');
        tx.objectStore('meta').put(folder,'backup-directory');
        await new Promise(resolve=>{tx.oncomplete=resolve;});
        db.close();
      });
    }
    await write(' nuevo');
    await menu();
    await panel.locator('.added',{hasText:'Inicio nuevo'}).waitFor();
    await button('Restaurar versión');
    await panel.waitFor({state:'hidden'});
    assert.equal(await field.innerText(),'Inicio');
    await menu();
    await panel.locator('.removed',{hasText:'Inicio nuevo'}).waitFor();
    await button('Respaldos');
    await button('Crear respaldo');
    await panel.getByText('Respaldo verificado.').waitFor();
    const download = page.waitForEvent('download');
    await panel.locator('.rec-copy',{hasText:'Manual'}).getByText('Descargar').click();
    const file = await (await download).path();
    await close();
    await write(' borrado');
    await button('Más acciones de la nota');
    await page.locator('.header-menu-pop').getByText('Eliminar').click();
    await page.waitForURL(url=>url.hash==='#/'); // navigation follows the IndexedDB commit
    await editor.waitFor({state:'hidden'});
    await page.reload({waitUntil:'networkidle'});
    await button('Ajustes');
    await button('Papelera y respaldos');
    await panel.locator('pre',{hasText:'Inicio borrado'}).waitFor();
    await button('Recuperar nota');
    await field.waitFor();
    assert.equal(await field.innerText(),'Inicio borrado');
    await menu();
    await button('Respaldos');
    const upload = panel.locator('input[type=file]');
    await upload.setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{}')});
    await panel.getByText(/incompatible/).waitFor();
    assert.equal(await field.innerText(),'Inicio borrado');
    await upload.setInputFiles(file);
    await panel.waitFor({state:'hidden'});
    await page.reload({waitUntil:'networkidle'});
    await page.locator('.note-item',{hasText:'Bug note'}).first().click();
    assert.equal(await field.innerText(),'Inicio');
    assert.equal(await editor.locator('li li .live-math').getAttribute('data-inline-math'),'x');
    await menu();
    await button('Respaldos');
    await panel.locator('.rec-copy',{hasText:'Antes de restaurar'}).first().waitFor();
    await close();
    await page.waitForTimeout(5500);
    await menu();
    await button('Respaldos');
    await panel.locator('.rec-copy',{hasText:'Automático'}).first().waitFor();
    if (name==='chromium') {
      const exported=await page.evaluate(async()=>{
        const root=await navigator.storage.getDirectory();
        const folder=await root.getDirectoryHandle('test-export');
        for await (const file of folder.values()) {
          const json=JSON.parse(await (await file.getFile()).text());
          return json.data.library.notes.some(n=>n.id==='bug-note' && n.body.includes('$x$'));
        }
        return false;
      });
      assert.equal(exported,true);
      await page.setViewportSize({width:390,height:844});
      assert(await panel.locator('.modal').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await page.setViewportSize({width:1280,height:900});
      await panel.getByLabel('Copias por tipo').selectOption('3');
      for (let i=0;i<4;i++) {
        await button('Crear respaldo');
        await panel.getByText('Respaldo verificado.').waitFor();
      }
      assert.equal(await panel.locator('.rec-copy',{hasText:'Manual'}).count(),3);
      // A separate connection writes between opening the dialog and recovery.
      await page.evaluate(async()=>{
        const db = await new Promise(resolve=>{
          const req=indexedDB.open('org-notes');
          req.onsuccess=()=>resolve(req.result);
        });
        const tx=db.transaction('notes','readwrite');
        const store=tx.objectStore('notes');
        const read=store.get('bug-note');
        read.onsuccess=()=>store.put({...read.result,body:read.result.body+'\n\nOtra pestaña'});
        await new Promise(resolve=>{tx.oncomplete=resolve;});
        db.close();
      });
      await panel.locator('.rec-copy',{hasText:'Manual'}).first().getByText('Restaurar').click();
      await panel.getByText(/La biblioteca cambió/).waitFor();
      await page.reload({waitUntil:'networkidle'});
      await editor.getByText('Otra pestaña').waitFor();
    }
    assert.deepEqual(errors,[]);
    console.log(name,'history, trash, verified backup, import, rollback copy and automatic backup passed');
  } catch(error) {
    console.log(name,errors,(await panel.allTextContents()).join('').slice(0,450));
    throw error;
  } finally {await browser.close();}
}
