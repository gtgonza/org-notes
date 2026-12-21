import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GlobalFold, Note, ViewMode } from '../types';
import { dateQueryAt, filterDateShortcuts, todayIso } from '../lib/dates';
import {
  applyDueDateAtCursor,
  applyWikilinkAtCursor,
  backspaceListInDocument,
  continueListInDocument,
  indentListsInDocument,
  lineAtOffset,
  toggleTodoAtOffset,
} from '../lib/editor';
import { headingAtLine } from '../lib/markdown';
import { sectionColor, sectionLabel } from '../lib/folderUi';
import { suggestNotes, wikilinkQueryAt } from '../lib/wikilinks';

function resizeTextarea(el: HTMLTextAreaElement) {
  const scroller = el.closest('.main');
  const paneScroll = scroller instanceof HTMLElement ? scroller.scrollTop : window.scrollY;
  const pageScroll = window.scrollY;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
  if (scroller instanceof HTMLElement) scroller.scrollTop = paneScroll;
  window.scrollTo(window.scrollX, pageScroll);
}

function caretCoordinates(el: HTMLTextAreaElement, position: number): { top: number; left: number; height: number } {
  const style = window.getComputedStyle(el);
  const mirror = document.createElement('div');
  const properties = [
    'boxSizing',
    'width',
    'borderTopWidth',
    'borderRightWidth',
    'borderBottomWidth',
    'borderLeftWidth',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'fontStyle',
    'fontVariant',
    'fontWeight',
    'fontStretch',
    'fontSize',
    'fontFamily',
    'lineHeight',
    'letterSpacing',
    'textAlign',
    'textTransform',
    'textIndent',
    'whiteSpace',
    'wordSpacing',
    'tabSize',
  ] as const;
  mirror.style.position = 'absolute';
  mirror.style.visibility = 'hidden';
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.wordWrap = 'break-word';
  mirror.style.overflow = 'hidden';
  mirror.style.top = '0';
  mirror.style.left = '-9999px';
  for (const property of properties) {
    mirror.style[property] = style[property];
  }
  mirror.style.width = `${el.clientWidth}px`;
  mirror.textContent = el.value.slice(0, position);
  const marker = document.createElement('span');
  marker.textContent = el.value.slice(position) || '.';
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  const top = marker.offsetTop;
  const left = marker.offsetLeft;
  const height = marker.offsetHeight || Number.parseFloat(style.lineHeight) || 24;
  document.body.removeChild(mirror);
  return { top, left, height };
}

export function DocumentEditor(props: {
  body: string;
  notes: Note[];
  sectionColors: Record<string, string>;
  folded: number[];
  globalFold: GlobalFold;
  mode: ViewMode;
  onBody: (body: string) => void;
  onToggleFold: (line: number) => void;
  onCycleFold: () => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingSelection = useRef<{ start: number; end: number } | null>(null);
  const [cursor, setCursor] = useState(0);
  const [wikiIndex, setWikiIndex] = useState(0);
  const [dateIndex, setDateIndex] = useState(0);
  const [wikiDismissed, setWikiDismissed] = useState(false);
  const [dateDismissed, setDateDismissed] = useState(false);
  const [pickingDate, setPickingDate] = useState(false);
  const [popover, setPopover] = useState({ top: 0, left: 0 });

  const query = wikiDismissed ? null : wikilinkQueryAt(props.body, cursor);
  const suggestions = query ? suggestNotes(query.query, props.notes) : [];
  const dateQuery = dateDismissed || query ? null : dateQueryAt(props.body, cursor);
  const dateOptions = dateQuery ? filterDateShortcuts(dateQuery.query) : [];
  const wikiOpen = Boolean(query && suggestions.length > 0);
  const dateOpen = Boolean(dateQuery);
  const foldsActive = props.folded.length > 0 || props.globalFold !== 'all';

  const syncCursor = (el: HTMLTextAreaElement) => {
    setCursor(el.selectionStart);
  };

  const placePopover = (el: HTMLTextAreaElement, position: number) => {
    const caret = caretCoordinates(el, position);
    const maxLeft = Math.max(0, el.clientWidth - 240);
    setPopover({
      top: caret.top + caret.height + 6,
      left: Math.min(Math.max(0, caret.left), maxLeft),
    });
  };

  const commit = (body: string, start: number, end = start) => {
    pendingSelection.current = { start, end };
    setCursor(start);
    props.onBody(body);
  };

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    resizeTextarea(el);
    const pending = pendingSelection.current;
    if (!pending) return;
    pendingSelection.current = null;
    el.focus();
    el.setSelectionRange(pending.start, pending.end);
    placePopover(el, pending.start);
  }, [props.body, props.mode]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    const resize = () => resizeTextarea(el);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el.parentElement ?? el);
    window.addEventListener('resize', resize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, [props.mode]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el || (!wikiOpen && !dateOpen)) return;
    placePopover(el, cursor);
  }, [cursor, dateOpen, props.body, wikiOpen]);

  const applySuggestion = (title: string) => {
    const inserted = applyWikilinkAtCursor(props.body, cursor, title);
    if (!inserted) return;
    setWikiIndex(0);
    commit(inserted.text, inserted.cursor);
  };

  const applyDueDate = (iso: string) => {
    const inserted = applyDueDateAtCursor(props.body, cursor, iso);
    if (!inserted) return;
    setDateIndex(0);
    setPickingDate(false);
    setDateDismissed(true);
    commit(inserted.text, inserted.cursor);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    const el = e.currentTarget;
    const start = el.selectionStart;
    const end = el.selectionEnd;

    if (wikiOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setWikiIndex((index) => {
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        return (index + delta + suggestions.length) % suggestions.length;
      });
      return;
    }
    if (dateOpen && !pickingDate && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const total = dateOptions.length + 1;
      setDateIndex((index) => {
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        return (index + delta + total) % total;
      });
      return;
    }
    if ((e.key === 'Enter' || e.key === 'Tab') && wikiOpen) {
      e.preventDefault();
      applySuggestion(suggestions[wikiIndex]?.title ?? suggestions[0].title);
      return;
    }
    if (e.key === 'Enter' && dateOpen && !pickingDate) {
      e.preventDefault();
      if (dateIndex >= dateOptions.length) setPickingDate(true);
      else applyDueDate(dateOptions[dateIndex]?.iso ?? todayIso());
      return;
    }
    if (e.key === 'Escape' && wikiOpen) {
      e.preventDefault();
      setWikiDismissed(true);
      return;
    }
    if (e.key === 'Escape' && dateOpen) {
      e.preventDefault();
      setDateDismissed(true);
      setPickingDate(false);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      const toggled = toggleTodoAtOffset(props.body, start);
      if (toggled.body !== props.body) commit(toggled.body, toggled.start);
      return;
    }
    if (e.key === 'Tab' && !e.shiftKey && start === end && headingAtLine(props.body, lineAtOffset(props.body, start).index)) {
      e.preventDefault();
      props.onToggleFold(lineAtOffset(props.body, start).index);
      return;
    }
    if (e.key === 'Tab') {
      const indented = indentListsInDocument(props.body, start, end, e.shiftKey ? -1 : 1);
      if (indented) {
        e.preventDefault();
        commit(indented.body, indented.start, indented.end);
        return;
      }
    }
    if (e.key === 'Tab' && e.shiftKey) {
      e.preventDefault();
      props.onCycleFold();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      const continued = continueListInDocument(props.body, start, end);
      if (continued) {
        e.preventDefault();
        commit(continued.body, continued.start);
      }
      return;
    }
    if (e.key === 'Backspace' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const edited = backspaceListInDocument(props.body, start, end);
      if (edited) {
        e.preventDefault();
        commit(edited.body, edited.start);
      }
    }
  };

  return (
    <div className="doc-editor-wrap">
      {foldsActive && (
        <p className="fold-hint">Algunas secciones están plegadas en Vista. El texto sigue completo aquí.</p>
      )}
      <textarea
        ref={textareaRef}
        className="doc-editor"
        data-editor="document"
        aria-label="Editor de la nota"
        lang="es"
        spellCheck={true}
        value={props.body}
        onChange={(e) => {
          props.onBody(e.target.value);
          setCursor(e.target.selectionStart);
          setWikiDismissed(false);
          setDateDismissed(false);
          setWikiIndex(0);
          setDateIndex(0);
          setPickingDate(false);
          resizeTextarea(e.currentTarget);
        }}
        onSelect={(e) => syncCursor(e.currentTarget)}
        onClick={(e) => syncCursor(e.currentTarget)}
        onKeyUp={(e) => syncCursor(e.currentTarget)}
        onKeyDown={onKeyDown}
      />
      {wikiOpen && (
        <div className="suggest suggest-pop" role="listbox" aria-label="Notas" style={{ top: popover.top, left: popover.left }}>
          {suggestions.map((note, suggestionIndex) => (
            <button
              key={note.id}
              type="button"
              className={suggestionIndex === wikiIndex ? 'active' : ''}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applySuggestion(note.title)}
            >
              <span className="suggest-hit">
                <strong>{note.title}</strong>
                <span className="section-chip compact" style={{ ['--section' as string]: sectionColor(note.folder ?? '', props.sectionColors) }}>
                  <span className="section-dot" />
                  {sectionLabel(note.folder ?? '')}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
      {dateOpen && (
        <div className="suggest suggest-pop date-pop" role="listbox" aria-label="Fecha" style={{ top: popover.top, left: popover.left }}>
          {dateOptions.map((option, optionIndex) => (
            <button
              key={option.id}
              type="button"
              className={optionIndex === dateIndex ? 'active' : ''}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyDueDate(option.iso)}
            >
              {option.label}
            </button>
          ))}
          <button
            type="button"
            className={dateIndex === dateOptions.length ? 'active' : ''}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setPickingDate(true)}
          >
            Elegir fecha…
          </button>
          {pickingDate && (
            <input
              className="date-native"
              type="date"
              autoFocus
              onChange={(e) => {
                if (e.target.value) applyDueDate(e.target.value);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
