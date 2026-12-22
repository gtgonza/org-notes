import type { Folder, Note } from '../types';
import { liveFolders } from './folders';
import { sectionLabel } from './folderUi';
import { stripDueDate } from './dates';
import { extractPlainText } from './markdown';
import { searchNotes } from './search';

export type SwitcherItem =
  | { kind: 'note'; id: string; title: string; folder: string; snippet: string }
  | { kind: 'section'; path: string; title: string }
  | { kind: 'todos'; title: string }
  | { kind: 'calendar'; title: string }
  | { kind: 'capture'; title: string }
  | { kind: 'create'; title: string; query: string };

export function switcherItems(
  notes: Note[],
  folders: Folder[],
  query: string,
  limit = 18,
): SwitcherItem[] {
  const q = query.trim();
  const items: SwitcherItem[] = [];
  const lower = q.toLocaleLowerCase('es-CL');

  const commands: SwitcherItem[] = [
    { kind: 'capture', title: 'Captura rápida' },
    { kind: 'todos', title: 'Pendientes' },
    { kind: 'calendar', title: 'Calendario' },
  ];
  for (const command of commands) {
    if (!q || command.title.toLocaleLowerCase('es-CL').includes(lower)) items.push(command);
  }

  const live = notes.filter((note) => !note.deleted);
  const hits = q ? searchNotes(live, q) : live.slice().sort((a, b) => b.updated.localeCompare(a.updated)).map((note) => ({ note, score: 0, reason: '' }));
  for (const hit of hits) {
    if (items.length >= limit) break;
    items.push({
      kind: 'note',
      id: hit.note.id,
      title: hit.note.title,
      folder: hit.note.folder,
      snippet: extractPlainText(stripDueDate(hit.note.body)).slice(0, 88),
    });
  }

  for (const folder of liveFolders(folders)) {
    if (items.length >= limit) break;
    const label = sectionLabel(folder.path);
    if (q && !label.toLocaleLowerCase('es-CL').includes(lower) && !folder.path.toLocaleLowerCase('es-CL').includes(lower)) {
      continue;
    }
    items.push({ kind: 'section', path: folder.path, title: label });
  }

  if (q) {
    const exact = live.some((note) => note.title.toLocaleLowerCase('es-CL') === lower);
    if (!exact) items.push({ kind: 'create', title: `Crear nota “${q}”`, query: q });
  }

  return items;
}
