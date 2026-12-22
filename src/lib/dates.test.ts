import { describe, expect, it } from 'vitest';
import {
  applyDueDate,
  dateQueryAt,
  dateShortcuts,
  endOfWeekSunday,
  filterDateShortcuts,
  formatDueDate,
  insertDueDateAt,
  monthGrid,
  nextWednesdayIso,
  parseDueDate,
  startOfWeekMonday,
  stripDueDate,
} from './dates';
import {
  collectTodos,
  filterTodos,
  groupTodos,
  setDueDateOnLine,
  toggleTodoOnLine,
  todoBucket,
} from './todos';
import { insertWikilink, suggestNotes, wikilinkQueryAt } from './wikilinks';
import {
  pendingDeleteHoldsSync,
  restoreDeletedFolder,
  restoreDeletedNote,
  restoreFolderSettings,
  snapshotFolderDelete,
  snapshotNoteDelete,
  undoToastLabel,
} from './undoDelete';
import { switcherItems } from './switcher';
import { mergeNote, noteToCloud } from './firestoreMerge';
import { deleteFolder } from './folders';
import type { AppSettings, Folder, Note } from '../types';

function note(partial: Partial<Note> & Pick<Note, 'id' | 'title' | 'body'>): Note {
  return {
    slug: partial.slug ?? partial.id,
    folder: '',
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-01-01T00:00:00.000Z',
    deleted: false,
    dirty: false,
    githubSha: null,
    lastSyncedBody: partial.body,
    lastSyncedTitle: partial.title,
    lastSyncedUpdated: '2026-01-01T00:00:00.000Z',
    lastSyncedPath: `${partial.slug ?? partial.id}.md`,
    ...partial,
  };
}

function folder(path: string, deleted = false): Folder {
  return { path, created: path, updated: path, deleted, dirty: false, githubSha: 'sha' };
}

const settings: AppSettings = {
  theme: 'light',
  viewMode: 'preview',
  lastNoteId: null,
  sidebarCollapsed: false,
  collapsedFolders: [],
  selectedFolder: 'Trabajo',
  sectionColors: { Trabajo: '#4f7a72' },
  pinnedNotes: ['inbox'],
  pinnedFolders: ['Trabajo'],
  pinnedCollapsed: false,
  editorFontSize: 17,
};

describe('due dates', () => {
  it('parses @YYYY-MM-DD and DEADLINE from task text', () => {
    expect(parseDueDate('Revisar modelo @2026-12-23')).toBe('2026-12-23');
    expect(parseDueDate('Enviar informe DEADLINE: <2026-12-24>')).toBe('2026-12-24');
    expect(parseDueDate('sin fecha')).toBeNull();
    expect(stripDueDate('Revisar modelo @2026-12-23 #estudio')).toBe('Revisar modelo #estudio');
    expect(applyDueDate('Revisar modelo @2026-12-20', '2026-12-23')).toBe('Revisar modelo @2026-12-23');
    expect(applyDueDate('Revisar modelo DEADLINE: <2026-12-20>', null)).toBe('Revisar modelo');
  });

  it('updates due dates on TODO headings and checkboxes without touching other lines', () => {
    const body = '# Nota\n\n## TODO Revisar modelo @2026-12-20\n\n- [ ] Enviar informe\n- [x] Hecho @2026-12-01\ntexto\n';
    const withHeading = setDueDateOnLine(body, 2, '2026-12-23');
    expect(withHeading.split('\n')[2]).toBe('## TODO Revisar modelo @2026-12-23');
    expect(withHeading.split('\n')[4]).toBe('- [ ] Enviar informe');
    const withCheck = setDueDateOnLine(withHeading, 4, '2026-12-24');
    expect(withCheck.split('\n')[4]).toBe('- [ ] Enviar informe @2026-12-24');
    expect(withCheck.split('\n')[5]).toBe('- [x] Hecho @2026-12-01');
    expect(setDueDateOnLine(withCheck, 4, null).split('\n')[4]).toBe('- [ ] Enviar informe');
    expect(setDueDateOnLine(body, 6, '2026-12-23')).toBe(body);
  });

  it('toggles TODO/DONE and checkboxes in place', () => {
    const body = '## TODO Revisar modelo @2026-12-23\n- [ ] Enviar informe @2026-12-23\nkeep\n';
    expect(toggleTodoOnLine(body, 0)).toBe('## DONE Revisar modelo @2026-12-23\n- [ ] Enviar informe @2026-12-23\nkeep\n');
    expect(toggleTodoOnLine(body, 1)).toBe('## TODO Revisar modelo @2026-12-23\n- [x] Enviar informe @2026-12-23\nkeep\n');
  });

  it('collects due dates from every live note', () => {
    const todos = collectTodos([
      note({ id: 'a', title: 'Proyecto A', folder: 'Trabajo', body: '## TODO Revisar modelo @2026-12-23\n' }),
      note({ id: 'b', title: 'Proyecto B', folder: 'Estudio', body: '- [ ] Enviar informe DEADLINE: <2026-12-24>\n' }),
      note({ id: 'c', title: 'Borrada', deleted: true, body: '- [ ] oculta @2026-12-23\n' }),
    ]);
    expect(todos).toHaveLength(2);
    expect(todos[0]).toMatchObject({ due: '2026-12-23', folder: 'Trabajo', title: 'Revisar modelo' });
    expect(todos[1]).toMatchObject({ due: '2026-12-24', folder: 'Estudio', title: 'Enviar informe' });
  });
});

describe('todo grouping', () => {
  const today = '2026-12-21'; // Monday

  it('uses Monday-start weeks and Spanish labels', () => {
    expect(startOfWeekMonday(today)).toBe('2026-12-21');
    expect(endOfWeekSunday(today)).toBe('2026-12-27');
    expect(todoBucket('2026-12-20', today)).toBe('overdue');
    expect(todoBucket('2026-12-21', today)).toBe('today');
    expect(todoBucket('2026-12-23', today)).toBe('week');
    expect(todoBucket('2026-12-28', today)).toBe('later');
    expect(todoBucket(null, today)).toBe('undated');
    expect(formatDueDate(today, today)).toBe('Hoy');
    expect(formatDueDate('2026-12-22', today)).toBe('Mañana');
    expect(formatDueDate('2026-12-23', today)).toMatch(/23/);
  });

  it('groups open tasks into Atrasados, Hoy, Esta semana, Próximos and Sin fecha', () => {
    const items = collectTodos([
      note({
        id: 'mix',
        title: 'Mix',
        body: [
          '## TODO Ayer @2026-12-20',
          '## TODO Hoy @2026-12-21',
          '- [ ] Semana @2026-12-23',
          '- [ ] Luego @2026-12-30',
          '- [ ] Libre',
          '- [x] Hecho @2026-12-21',
        ].join('\n'),
      }),
    ]);
    const groups = groupTodos(filterTodos(items), today);
    expect(groups.overdue.map((item) => item.title)).toEqual(['Ayer']);
    expect(groups.today.map((item) => item.title)).toEqual(['Hoy']);
    expect(groups.week.map((item) => item.title)).toEqual(['Semana']);
    expect(groups.later.map((item) => item.title)).toEqual(['Luego']);
    expect(groups.undated.map((item) => item.title)).toEqual(['Libre']);
  });

  it('builds a Monday-first month grid', () => {
    const cells = monthGrid(2026, 11);
    expect(cells).toHaveLength(42);
    expect(cells[0]?.iso).toBe('2026-11-30');
    expect(cells[1]?.iso).toBe('2026-12-01');
    expect(cells.find((cell) => cell.iso === '2026-12-21')?.inMonth).toBe(true);
  });
});

describe('@ date picker helpers', () => {
  it('opens on a word-boundary @ and ignores emails', () => {
    expect(dateQueryAt('## TODO Revisar @', 17)).toEqual({ start: 16, query: '' });
    expect(dateQueryAt('hola @ma', 8)?.query).toBe('ma');
    expect(dateQueryAt('user@mail.com', 8)).toBeNull();
    expect(dateQueryAt('correo@dominio', 14)).toBeNull();
    expect(dateQueryAt('nota @gmail', 11)).toBeNull();
    expect(dateQueryAt('- [ ] Llamar a Ana @2026-12-22', 30)).toBeNull();
  });

  it('inserts @YYYY-MM-DD and offers Hoy / Mañana / miércoles', () => {
    const inserted = insertDueDateAt('## TODO Revisar @', 16, 17, '2026-12-21');
    expect(inserted.text).toBe('## TODO Revisar @2026-12-21');
    const shortcuts = dateShortcuts('2026-12-21');
    expect(shortcuts.map((item) => item.label)).toEqual(['Hoy', 'Mañana', 'Miércoles']);
    expect(shortcuts[2]?.iso).toBe(nextWednesdayIso('2026-12-21'));
    expect(filterDateShortcuts('ho', '2026-12-21').map((item) => item.id)).toEqual(['today']);
  });
});

describe('wikilink autocomplete', () => {
  const notes = [
    note({ id: 'inbox', title: 'Inbox', body: '', folder: '' }),
    note({ id: 'ols', title: 'Mínimos cuadrados', slug: 'minimos-cuadrados', body: '', folder: 'Estudio' }),
    note({ id: 'guia', title: 'Guía rápida', body: '', folder: '' }),
  ];

  it('filters notes live after [[ and inserts without duplicating ]]', () => {
    expect(wikilinkQueryAt('Ver [[Gu', 8)).toEqual({ start: 4, query: 'Gu' });
    expect(suggestNotes('Gu', notes).map((item) => item.title)).toEqual(['Guía rápida']);
    expect(suggestNotes('', notes).map((item) => item.folder)).toContain('Estudio');
    const inserted = insertWikilink('Ver [[Gu]] después', 4, 8, 'Guía rápida');
    expect(inserted.text).toBe('Ver [[Guía rápida]] después');
    expect(inserted.cursor).toBe('Ver [[Guía rápida]]'.length);
    const open = insertWikilink('Ver [[Gu', 4, 8, 'Guía rápida');
    expect(open.text).toBe('Ver [[Guía rápida]]');
  });
});

describe('undo delete and sync tombstones', () => {
  it('restores a deleted note and keeps a dirty tombstone until undo or sync', () => {
    const original = note({
      id: 'inbox',
      title: 'Inbox',
      body: '# Inbox\n',
      githubSha: 'abc',
      dirty: false,
    });
    const snapshot = snapshotNoteDelete(original, ['inbox']);
    const deleted = { ...original, deleted: true, dirty: true, updated: '2026-12-21T11:00:00.000Z' };
    expect(pendingDeleteHoldsSync(snapshot)).toBe(true);
    expect(undoToastLabel('note')).toBe('Nota eliminada · Deshacer');

    const remote = noteToCloud(original);
    expect(mergeNote(deleted, remote).note?.deleted).toBe(true);
    expect(mergeNote(deleted, remote).upload).toBe(true);

    const restored = restoreDeletedNote([deleted], snapshot, '2026-12-21T12:00:00.000Z');
    expect(restored[0]?.deleted).toBe(false);
    expect(restored[0]?.dirty).toBe(true);
    expect(restored[0]?.githubSha).toBe('abc');
    expect(mergeNote(restored[0], remote).note?.deleted).toBe(false);
  });

  it('restores a section, note folders, color and pin after delete', () => {
    const folders = [folder('Trabajo'), folder('Estudio')];
    const notes = [
      note({ id: 'plan', title: 'Plan', folder: 'Trabajo', slug: 'plan', body: '# Plan\n' }),
      note({ id: 'inbox', title: 'Inbox', folder: '', body: '# Inbox\n' }),
    ];
    const snapshot = snapshotFolderDelete('Trabajo', folders, notes, settings);
    const deleted = deleteFolder(folders, notes, 'Trabajo', 'root');
    expect(deleted.notes.find((item) => item.id === 'plan')?.folder).toBe('');
    expect(deleted.folders.find((item) => item.path === 'Trabajo')?.deleted).toBe(true);

    const restored = restoreDeletedFolder(deleted.folders, deleted.notes, snapshot, '2026-12-21T12:00:00.000Z');
    expect(restored.folders.find((item) => item.path === 'Trabajo')?.deleted).toBe(false);
    expect(restored.notes.find((item) => item.id === 'plan')?.folder).toBe('Trabajo');
    const nextSettings = restoreFolderSettings(
      { ...settings, sectionColors: {}, pinnedFolders: [], selectedFolder: '' },
      snapshot,
    );
    expect(nextSettings.sectionColors.Trabajo).toBe('#4f7a72');
    expect(nextSettings.pinnedFolders).toEqual(['Trabajo']);
    expect(undoToastLabel('folder')).toBe('Sección eliminada · Deshacer');
  });
});

describe('quick switcher items', () => {
  it('finds notes, sections, Pendientes, Calendario and create actions', () => {
    const notes = [note({ id: 'ols', title: 'Mínimos cuadrados', folder: 'Estudio', body: '# Mínimos cuadrados\nOLS\n' })];
    const folders = [folder('Estudio')];
    const idle = switcherItems(notes, folders, '');
    expect(idle.some((item) => item.kind === 'capture' && item.title === 'Captura rápida')).toBe(true);
    expect(idle.some((item) => item.kind === 'todos')).toBe(true);
    expect(idle.some((item) => item.kind === 'calendar')).toBe(true);
    expect(idle.some((item) => item.title === 'Inbox')).toBe(false);
    const hits = switcherItems(notes, folders, 'mínimos');
    expect(hits.some((item) => item.kind === 'note' && item.id === 'ols')).toBe(true);
    const created = switcherItems(notes, folders, 'Nueva idea');
    expect(created.at(-1)).toMatchObject({ kind: 'create', query: 'Nueva idea' });
  });
});
