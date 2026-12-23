export async function seedAndOpen(page, body, library = 0) {
  const BASE = process.env.ORG_NOTES_URL ?? 'http://127.0.0.1:5173/org-notes/';
  await page.goto(BASE, { waitUntil: 'networkidle' });
  // The app mounts its shell only after IndexedDB has finished upgrading.
  // Opening the database earlier can create a storeless v1 on a cold launch.
  await page.locator('.app').waitFor({state:'attached',timeout:15000});
  await page.evaluate(async ({noteBody, library}) => {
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
      const store = tx.objectStore('notes');
      store.put(note);
      for (let i = 1; i < library; i++) {
        const id = 'archivo-' + i;
        const body = '# Archivo ' + i + '\n\nCaso ' + i + '\n';
        store.put({ ...note, id, slug: id, folder: 'Archivo', title: 'Archivo ' + i,
          body, lastSyncedBody: body, lastSyncedTitle: 'Archivo ' + i, lastSyncedPath: id + '.md' });
      }
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, { noteBody: body, library });
  await page.goto(`${BASE}#/n/bug-note`, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.live-editor');
  await page.waitForTimeout(300);
}
