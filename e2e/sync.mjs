import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createServer as netServer} from 'node:net';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {seedAndOpen} from './fixture.mjs';

const jar = process.env.FIRESTORE_JAR;
assert(jar,'Set FIRESTORE_JAR to cloud-firestore-emulator-v1.19.8.jar');
assert.equal(createHash('sha256').update(readFileSync(jar)).digest('hex'),
  '9d43599ed6151199e8d604dc87fac51218e49e5f3a48519b1ae560bbe5e3382d');
const host = '127.0.0.1';
const probe = netServer().listen(0,host);
await once(probe,'listening');
const port = probe.address().port;
await new Promise(resolve=>probe.close(resolve));
const emulator=spawn(process.env.JAVA_BIN || 'java',['-jar',jar,'--host',host,'--port',String(port),
  '--project_id','demo-org-notes','--rules','firestore.rules'],{windowsHide:true,stdio:['ignore','ignore','pipe']});
let diagnostics='';
emulator.stderr.on('data',chunk=>{diagnostics=(diagnostics+chunk).slice(-1200);});
let server,browser;
try {
  for(let attempt=0;;attempt++){
    if (attempt===100 || emulator.exitCode!==null) throw Error('Emulator startup failed '+diagnostics);
    if (await fetch('http://'+host+':'+port+'/').catch(()=>null)) break;
    await delay(250);
  }
  // Only this loopback Vite server substitutes the identity provider.
  // Leave the app, Firestore SDK, rules, listeners and persistence intact.
  server=await createServer({server:{host,port:0,hmr:false},plugins:[{
    name:'isolated-firestore',enforce:'pre',
    transform(code,id) {
      if (!id.endsWith('/lib/firebaseSync.ts')) return;
      const begin=code.indexOf('  private async boot()');
      const end=code.indexOf('  private async handleUser(');
      assert(begin>0 && end>begin);
      return "import {connectFirestoreEmulator, disableNetwork, enableNetwork} from 'firebase/firestore';\n"+
        code.slice(0,begin)+`
          private async boot() {
            window.connectTest = async () => {
              this.app = initFirebaseApp({projectId:'demo-org-notes',apiKey:'demo',appId:'demo'});
              this.db = initFirestore(this.app);
              connectFirestoreEmulator(this.db,'127.0.0.1',${port},{mockUserToken:{sub:'tester'}});
              window.network = online => online ? enableNetwork(this.db) : disableNetwork(this.db);
              window.syncState = () => this.getState();
              await this.handleUser({uid:'tester',email:null,displayName:null});
            };
          }
        `+code.slice(end);
    }
  }]});
  await server.listen();
  process.env.ORG_NOTES_URL=server.resolvedUrls.local[0];
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  const errors=[];
  async function client() {
    const page=await browser.newPage({serviceWorkers:'block'});
    page.setDefaultTimeout(15000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>new URL(route.request().url()).hostname===host ? route.continue():route.abort());
    await seedAndOpen(page,'# Bug note\n\nBase $x$ final');
    await page.evaluate(()=>window.connectTest());
    await page.waitForFunction(()=>window.syncState().status==='synced');
    return page;
  }
  const a=await client(),b=await client();
  const formula=p=>p.locator('.live-math');
  const draft=async(p,latex)=>{
    await formula(p).click();
    await p.locator('.math-source:visible').fill(latex);
  };
  const field=p=>p.locator('.live-editor p',{hasText:'Base'}).first();
  const write=async(p,text)=>{
    await field(p).click();
    await p.keyboard.press('End');
    await p.keyboard.type(text);
  };
  const sees=(p,text)=>p.locator('.live-editor p',{hasText:text}).first().waitFor();
  await draft(b,'x+1');
  await write(a,' desde-A');
  await sees(b,'desde-A');
  await b.keyboard.press('Enter');
  await a.locator('[data-inline-math="x+1"]').waitFor();
  await draft(b,'x+2');
  await draft(a,'x');
  await a.keyboard.press('Enter');
  await b.locator('[data-inline-math="x"]').waitFor();
  await b.keyboard.press('Enter');
  await b.getByText(/Tu borrador se guardó/).waitFor();
  assert.equal(await formula(b).getAttribute('data-inline-math'),'x');
  await b.evaluate(()=>window.network(false));
  await b.context().setOffline(true);
  await write(b,' desconectado');
  await delay(850);
  assert(!(await field(a).textContent()).includes('desconectado'));
  await b.context().setOffline(false);
  await b.evaluate(()=>window.network(true));
  await sees(a,'desconectado');
  await write(a,' otra-vez');
  await sees(b,'otra-vez');
  await Promise.all([write(a,' izquierda'),write(b,' derecha')]);
  await delay(3000);
  await Promise.all([a,b].map(p=>p.waitForFunction(()=>window.syncState().status==='synced')));
  const result=await field(a).textContent();
  assert.equal(result,await field(b).textContent());
  for (const p of [a,b]) {
    assert.equal(await p.locator('.live-math').getAttribute('data-inline-math'),'x');
    await p.reload({waitUntil:'networkidle'});
    await p.evaluate(()=>window.connectTest());
    await sees(p,result);
  }
  const histories = await Promise.all([a,b].map(p=>p.evaluate(async()=>{
    const {versions}=await import('/org-notes/src/lib/db.ts');
    return (await versions('bug-note')).map(v=>v.note.body);
  })));
  for(const change of ['izquierda','derecha']) assert([result,...histories.flat()].some(s=>s.includes(change)),change);
  assert(histories[1].some(s=>s.includes('x+2')));
  await b.reload({waitUntil:'networkidle'});
  await b.context().setOffline(true);
  await b.evaluate(()=>window.connectTest());
  assert.equal(await b.evaluate(()=>window.syncState().status),'offline');
  await write(a,' inicio-sin-red');
  await a.waitForFunction(()=>window.syncState().status==='synced');
  await b.context().setOffline(false);
  await sees(b,'inicio-sin-red');
  await write(a,' en-vivo');
  await sees(b,'en-vivo');
  assert.deepEqual(errors,[]);
  console.log('Two isolated clients: live sync, offline replay, conflict recovery, reload and formulas passed');
} finally {
  await browser?.close();
  await server?.close();
  emulator.kill();
}
