import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const BASE = process.env.ORG_NOTES_URL ?? 'http://127.0.0.1:5173/org-notes/';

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
    // Start a local server for the draft and capture tests.
  }
  const child = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', '5173'], {
    stdio: 'ignore',
    detached: false,
  });
  await waitForServer(BASE);
  return child;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function readState(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('org-notes');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const notes = await new Promise((resolve, reject) => {
      const tx = db.transaction('notes', 'readonly');
      const req = tx.objectStore('notes').getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return {
      hash: location.hash,
      heading: document.querySelector('.topbar h2')?.textContent ?? '',
      sidebar: [...document.querySelectorAll('.note-item')].map((el) => el.textContent?.trim() ?? ''),
      bodyText: document.body.innerText,
      notes: notes.filter((note) => !note.deleted).map((note) => ({
        id: note.id,
        title: note.title,
        body: note.body,
        folder: note.folder,
      })),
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
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  const before = await readState(page);
  const beforeCount = before.notes.length;
  assert(before.sidebar.some((title) => title.includes('Guía rápida')), 'starter note missing from sidebar');

  await page.getByRole('button', { name: 'Nueva nota', exact: true }).click();
  await page.waitForSelector('.live-editor');
  await page.waitForTimeout(500);
  const created = await readState(page);
  assert(created.heading === 'Nueva nota', `expected blank draft, got ${created.heading}`);

  await page.locator('.note-item', { hasText: 'Guía rápida' }).first().click();
  await page.waitForTimeout(600);
  const afterLeave = await readState(page);
  assert(afterLeave.heading === 'Guía rápida', `did not return to existing note: ${afterLeave.heading}`);
  assert(!afterLeave.sidebar.some((title) => title.includes('Nueva nota')), `empty draft stayed in sidebar: ${afterLeave.sidebar.join(' | ')}`);
  assert(!afterLeave.notes.some((note) => note.title === 'Nueva nota' && !note.body.includes('Hola')), 'empty draft remained in storage');
  assert(afterLeave.notes.length === beforeCount, `note count changed from ${beforeCount} to ${afterLeave.notes.length}`);

  await page.getByRole('button', { name: 'Captura rápida', exact: true }).click();
  const capture = page.getByRole('dialog', { name: 'Captura rápida' });
  await capture.waitFor();
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  assert(focused === 'Captura rápida', `capture input was not focused: ${focused}`);
  await page.keyboard.type('Comprar café para la tarde');
  await page.keyboard.press('Control+Enter');
  await capture.waitFor({ state: 'hidden' });
  await page.waitForTimeout(400);

  const afterCapture = await readState(page);
  assert(afterCapture.heading === 'Guía rápida', `capture kicked the user out of the current note: ${afterCapture.heading}`);
  assert(afterCapture.bodyText.includes('Guardado en Sin sección'), 'missing capture toast');
  assert(!afterCapture.bodyText.includes('Inbox'), 'Inbox appeared in the UI');
  const captured = afterCapture.notes.find((note) => note.title === 'Comprar café para la tarde');
  assert(captured, `captured note missing from storage: ${JSON.stringify(afterCapture.notes.map((note) => note.title))}`);
  assert(captured.folder === '', `captured note was not saved in Sin sección: ${captured.folder}`);
  assert(afterCapture.sidebar.some((title) => title.includes('Comprar café para la tarde')), 'captured note missing from Sin sección list');
  assert(!afterCapture.notes.some((note) => note.title === 'Inbox' || note.id === 'inbox'), 'Inbox note was created');

  console.log('headless Chrome draft discard and quick capture tests passed');
} finally {
  await browser.close();
  if (server) server.kill();
}
