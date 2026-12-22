import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const BASE = process.env.ORG_NOTES_URL ?? 'http://127.0.0.1:5173/org-notes/';
const USER_NOTE = `# Política financiera

La inversión estimada va de US$ 1.800 a US$ 2.500 millones.

- Política de liquidez y caja mínima:
  1. La liquidez es la "primera línea de defensa financiera". Debe cubrir el ciclo operacional.
  2. La liquidez comprende caja disponible, inversiones financieras líquidas.
  3. La protección principal debe ser la caja propia.
  4. La metodología de la caja mínima se revisará periódicamente.
  5. La política considera una caja mínima del orden de US$ 400 MM.
- Endeudamiento y estructura financiera objetivo:
`;

async function waitForServer(url, attempts = 40) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Vite may still be starting.
    }
    await delay(250);
  }
  throw new Error(`Server not reachable at ${url}`);
}

async function ensureServer() {
  try {
    const response = await fetch(BASE);
    if (response.ok) return null;
  } catch {
    // Start a local server for the keyboard test.
  }
  const child = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', '5173'], {
    stdio: 'ignore',
    detached: false,
  });
  await waitForServer(BASE);
  return child;
}

async function seedAndOpen(page, body) {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await page.evaluate(async (noteBody) => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('org-notes');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const note = {
      id: 'bug-note',
      slug: 'bug-note',
      title: 'Bug note',
      body: noteBody,
      folder: '',
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
      deleted: false,
      dirty: false,
      githubSha: null,
      lastSyncedBody: noteBody,
      lastSyncedTitle: 'Bug note',
      lastSyncedUpdated: new Date().toISOString(),
      lastSyncedPath: 'bug-note.md',
    };
    await new Promise((resolve, reject) => {
      const tx = db.transaction('notes', 'readwrite');
      tx.objectStore('notes').put(note);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  }, body);
  await page.goto(`${BASE}#/n/bug-note`, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.live-editor');
  await page.waitForTimeout(300);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function snapshot(page) {
  return page.evaluate(() => {
    const editor = document.querySelector('.live-editor');
    const politica = [...(editor?.querySelectorAll('li') ?? [])].find((item) => item.textContent?.includes('Política de liquidez'));
    const endeudamiento = [...(editor?.querySelectorAll('li') ?? [])].find((item) =>
      item.querySelector(':scope > p')?.textContent?.includes('Endeudamiento y estructura'),
    );
    const nestedPolitica = [...(politica?.querySelectorAll(':scope > ol > li') ?? [])].map((item) => item.textContent?.trim());
    const nestedDeuda = endeudamiento?.querySelector(':scope > ol');
    const sel = window.getSelection();
    const node = sel?.anchorNode;
    const el = node instanceof Element ? node : node?.parentElement;
    const cursorItem = el?.closest('li');
    const numbers = [...(nestedDeuda?.querySelectorAll(':scope > li') ?? [])].map((item, index) => {
      const start = Number(nestedDeuda.getAttribute('start') ?? '1');
      return start + index;
    });
    return {
      html: editor?.innerHTML ?? '',
      nestedPolitica,
      deudaStart: nestedDeuda?.getAttribute('start') ?? (nestedDeuda ? '1' : null),
      deudaItems: [...(nestedDeuda?.querySelectorAll(':scope > li') ?? [])].map((item) => item.textContent?.trim() ?? ''),
      deudaNumbers: numbers,
      cursorInDeuda: Boolean(cursorItem && endeudamiento?.contains(cursorItem) && cursorItem !== endeudamiento),
      foldOnDeuda: Boolean(endeudamiento?.querySelector(':scope > .fold-btn, :scope > button.fold-btn')),
      topLevelOrdered: [...(editor?.querySelectorAll(':scope > ol > li') ?? [])].length,
    };
  });
}

const server = await ensureServer();
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-gpu'],
});

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await seedAndOpen(page, USER_NOTE);

  const endeudamiento = page.locator('.live-editor li', { hasText: 'Endeudamiento y estructura financiera objetivo:' }).first();
  await endeudamiento.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('1. ');
  await page.waitForTimeout(150);

  const typed = await snapshot(page);
  assert(typed.topLevelOrdered === 1, `typing 1. did not create a top-level ordered item: ${typed.html}`);

  await page.keyboard.press('Tab');
  await page.waitForTimeout(250);
  const after = await snapshot(page);

  assert(after.nestedPolitica.length === 5, `Política sublist changed: ${JSON.stringify(after.nestedPolitica)}`);
  assert(after.nestedPolitica[1]?.includes('La liquidez comprende'), 'item 2 of Política was moved');
  assert(!after.html.includes('start="2"'), 'nested ordered list kept start=2');
  assert(after.deudaItems.length === 1, 'empty 1. did not nest under Endeudamiento');
  assert(after.deudaStart === '1' || after.deudaStart == null, `nested numbering started at ${after.deudaStart}`);
  assert(after.deudaNumbers[0] === 1, `nested item rendered as ${after.deudaNumbers[0]}`);
  assert(after.cursorInDeuda, 'cursor left the indented empty item');
  assert(after.topLevelOrdered === 0, 'empty 1. stayed at top level');
  assert(after.foldOnDeuda, 'Endeudamiento did not gain a fold chevron after indent');

  await page.keyboard.press('Control+z');
  await page.waitForTimeout(250);
  const undone = await snapshot(page);
  assert(undone.topLevelOrdered === 1, `undo did not restore the top-level empty 1.: ${undone.html}`);
  assert(undone.nestedPolitica.length === 5, 'undo changed the Política sublist');

  console.log('headless Chrome list keyboard test passed');
} finally {
  await browser.close();
  if (server) server.kill();
}
