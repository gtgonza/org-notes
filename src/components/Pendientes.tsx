import { useMemo, useState } from 'react';
import type { Folder, TodoItem } from '../types';
import {
  WEEKDAY_LABELS,
  formatDueDate,
  formatMonthTitle,
  monthGrid,
  todayIso,
} from '../lib/dates';
import { liveFolderPaths, sectionColor, sectionLabel } from '../lib/folderUi';
import { displayText } from '../lib/markdown';
import { TODO_BUCKETS, filterTodos, groupTodos } from '../lib/todos';

export type PendientesMode = 'lista' | 'calendario';

export function PendientesView(props: {
  items: TodoItem[];
  folders: Folder[];
  sectionColors: Record<string, string>;
  mode: PendientesMode;
  onMode: (mode: PendientesMode) => void;
  onBack: () => void;
  onOpen: (id: string, line: number) => void;
  onToggle: (id: string, line: number) => void;
  onDue: (id: string, line: number, iso: string | null) => void;
}) {
  const today = todayIso();
  const [folder, setFolder] = useState<string>('*');
  const [showDone, setShowDone] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [selectedDay, setSelectedDay] = useState(today);
  const [undatedOpen, setUndatedOpen] = useState(false);

  const folderPaths = liveFolderPaths(props.folders);
  const visible = useMemo(
    () => filterTodos(props.items, { folder, showDone }),
    [props.items, folder, showDone],
  );
  const groups = useMemo(() => groupTodos(visible, today), [visible, today]);
  const byDay = useMemo(() => {
    const map = new Map<string, TodoItem[]>();
    for (const item of visible) {
      if (!item.due) continue;
      const list = map.get(item.due) ?? [];
      list.push(item);
      map.set(item.due, list);
    }
    return map;
  }, [visible]);
  const undated = groups.undated;
  const selectedTasks = byDay.get(selectedDay) ?? [];
  const cells = monthGrid(cursor.year, cursor.month);

  const shiftMonth = (delta: number) => {
    const next = new Date(cursor.year, cursor.month + delta, 1);
    setCursor({ year: next.getFullYear(), month: next.getMonth() });
  };

  return (
    <>
      <header className="topbar">
        <div className="topbar-copy">
          <div className="note-heading-row">
            <button className="text-btn" onClick={props.onBack}>← Notas</button>
            <h2>Pendientes</h2>
          </div>
        </div>
        <div className="toolbar pendientes-toolbar">
          <div className="mode-switch" role="group" aria-label="Vista de pendientes">
            <button className={`pill ${props.mode === 'lista' ? 'active' : ''}`} onClick={() => props.onMode('lista')}>Lista</button>
            <button className={`pill ${props.mode === 'calendario' ? 'active' : ''}`} onClick={() => props.onMode('calendario')}>Calendario</button>
          </div>
          <label className="quiet-filter">
            <span className="sr-only">Filtrar por sección</span>
            <select value={folder} onChange={(e) => setFolder(e.target.value)} aria-label="Filtrar por sección">
              <option value="*">Todas las secciones</option>
              <option value="">Sin sección</option>
              {folderPaths.map((path) => (
                <option key={path} value={path}>{path.replaceAll('/', ' / ')}</option>
              ))}
            </select>
          </label>
          <button className={`pill ${showDone ? 'active' : ''}`} onClick={() => setShowDone((value) => !value)}>
            Mostrar completados
          </button>
        </div>
      </header>

      <div className="pane pendientes-pane">
        {props.mode === 'lista' ? (
          <div className="todo-groups">
            {visible.length === 0 && <p className="muted">No hay pendientes abiertos.</p>}
            {TODO_BUCKETS.map((bucket) => {
              const items = groups[bucket.id];
              if (!items.length) return null;
              const closed = Boolean(collapsed[bucket.id]);
              return (
                <section key={bucket.id} className={`todo-bucket ${bucket.id === 'overdue' ? 'overdue' : ''}`}>
                  <button
                    className="todo-bucket-toggle"
                    onClick={() => setCollapsed((state) => ({ ...state, [bucket.id]: !state[bucket.id] }))}
                    aria-expanded={!closed}
                  >
                    <span>{closed ? '▸' : '▾'}</span>
                    <strong>{bucket.label}</strong>
                    <span className="muted">{items.length}</span>
                  </button>
                  {!closed && items.map((item) => (
                    <TodoRow
                      key={`${item.noteId}-${item.line}`}
                      item={item}
                      today={today}
                      sectionColors={props.sectionColors}
                      onOpen={props.onOpen}
                      onToggle={props.onToggle}
                      onDue={props.onDue}
                    />
                  ))}
                </section>
              );
            })}
          </div>
        ) : (
          <div className="calendar-layout">
            <section className="calendar-card" aria-label="Calendario de pendientes">
              <div className="calendar-nav">
                <button className="text-btn" onClick={() => shiftMonth(-1)} aria-label="Mes anterior">‹</button>
                <strong>{formatMonthTitle(cursor.year, cursor.month)}</strong>
                <button className="text-btn" onClick={() => shiftMonth(1)} aria-label="Mes siguiente">›</button>
                <button
                  className="pill"
                  onClick={() => {
                    const now = new Date();
                    setCursor({ year: now.getFullYear(), month: now.getMonth() });
                    setSelectedDay(todayIso());
                  }}
                >
                  Hoy
                </button>
              </div>
              <div className="calendar-weekdays">
                {WEEKDAY_LABELS.map((label) => <span key={label}>{label}</span>)}
              </div>
              <div className="calendar-grid">
                {cells.map((cell) => {
                  const tasks = byDay.get(cell.iso) ?? [];
                  const selected = cell.iso === selectedDay;
                  return (
                    <button
                      key={cell.iso}
                      className={`calendar-day ${cell.inMonth ? '' : 'outside'} ${selected ? 'selected' : ''} ${cell.iso === today ? 'today' : ''}`}
                      onClick={() => setSelectedDay(cell.iso)}
                    >
                      <span className="calendar-day-num">{cell.day}</span>
                      <span className="calendar-dots">
                        {tasks.slice(0, 3).map((item) => (
                          <i
                            key={`${item.noteId}-${item.line}`}
                            style={{ background: sectionColor(item.folder, props.sectionColors) }}
                          />
                        ))}
                      </span>
                      <span className="calendar-chips desktop-only">
                        {tasks.slice(0, 2).map((item) => (
                          <em key={`${item.noteId}-${item.line}`}>{displayText(item.title)}</em>
                        ))}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="calendar-day-list">
              <h3>{formatDueDate(selectedDay, today)}</h3>
              {selectedTasks.length === 0 && <p className="muted">Nada vence este día.</p>}
              {selectedTasks.map((item) => (
                <TodoRow
                  key={`${item.noteId}-${item.line}`}
                  item={item}
                  today={today}
                  sectionColors={props.sectionColors}
                  onOpen={props.onOpen}
                  onToggle={props.onToggle}
                  onDue={props.onDue}
                />
              ))}
              {undated.length > 0 && (
                <div className="undated-drawer">
                  <button className="todo-bucket-toggle" onClick={() => setUndatedOpen((open) => !open)} aria-expanded={undatedOpen}>
                    <span>{undatedOpen ? '▾' : '▸'}</span>
                    <strong>Sin fecha</strong>
                    <span className="muted">{undated.length}</span>
                  </button>
                  {undatedOpen && undated.map((item) => (
                    <TodoRow
                      key={`${item.noteId}-${item.line}`}
                      item={item}
                      today={today}
                      sectionColors={props.sectionColors}
                      onOpen={props.onOpen}
                      onToggle={props.onToggle}
                      onDue={props.onDue}
                    />
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </>
  );
}

function TodoRow(props: {
  item: TodoItem;
  today: string;
  sectionColors: Record<string, string>;
  onOpen: (id: string, line: number) => void;
  onToggle: (id: string, line: number) => void;
  onDue: (id: string, line: number, iso: string | null) => void;
}) {
  const { item } = props;
  const overdue = Boolean(item.due && item.due < props.today && !item.done);
  const color = sectionColor(item.folder, props.sectionColors);
  return (
    <div className={`todo-row ${item.done ? 'done' : ''}`}>
      <button
        className={`check ${item.done ? 'done' : ''}`}
        onClick={() => props.onToggle(item.noteId, item.line)}
        aria-label={item.done ? 'Marcar como pendiente' : 'Marcar como hecho'}
      >
        {item.done ? '✓' : ''}
      </button>
      <div className="todo-main">
        <button className="todo-title" onClick={() => props.onOpen(item.noteId, item.line)}>
          {displayText(item.title)}
        </button>
        <div className="todo-meta">
          <button className="todo-note" onClick={() => props.onOpen(item.noteId, item.line)}>
            {item.noteTitle}
          </button>
          <span className="section-chip compact" style={{ ['--section' as string]: color }}>
            <span className="section-dot" />
            {sectionLabel(item.folder)}
          </span>
          {item.due && (
            <span className={`due-pill ${overdue ? 'overdue' : ''} ${item.due === props.today ? 'today' : ''}`}>
              {formatDueDate(item.due, props.today)}
            </span>
          )}
          <label className="due-picker" title={item.due ? 'Cambiar fecha' : 'Añadir fecha'}>
            <span>{item.due ? 'Fecha' : 'Añadir fecha'}</span>
            <input
              type="date"
              value={item.due ?? ''}
              aria-label="Fecha de vencimiento"
              onChange={(e) => props.onDue(item.noteId, item.line, e.target.value || null)}
            />
          </label>
          {item.due && (
            <button className="text-btn due-clear" onClick={() => props.onDue(item.noteId, item.line, null)}>
              Quitar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
