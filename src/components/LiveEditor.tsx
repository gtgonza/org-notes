import { useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Placeholder from '@tiptap/extension-placeholder';
import type { GlobalFold, Note } from '../types';
import { dateQueryAt, filterDateShortcuts, todayIso } from '../lib/dates';
import { restoreSelection, shouldApplyExternalBody } from '../lib/editorSync';
import { headingAtLine } from '../lib/markdown';
import { docToMarkdown, markdownToDoc, type MdNode } from '../lib/liveMarkdown';
import { markdownLineAtDocPos } from '../lib/liveFold';
import {
  enterListItem,
  indentListItems,
  moveListItems,
  outdentListItems,
  outdentOnBackspace,
  selectionInListItem,
} from '../lib/liveLists';
import { looksLikeMarkdown, normalizePastedHTML, normalizePastedText } from '../lib/whitespace';
import { sectionColor, sectionLabel } from '../lib/folderUi';
import { closeHistory } from '@tiptap/pm/history';
import { suggestNotes, wikilinkQueryAt } from '../lib/wikilinks';
import {
  BlockMath,
  DueDateMark,
  FoldExtension,
  InlineMath,
  OrgHeading,
  TagMark,
  WikiLinkNode,
  refreshFoldPlugin,
  type LiveEditorHandlers,
} from './live/extensions';

function textBeforeCursor(editor: { state: { selection: { from: number }; doc: { textBetween: (from: number, to: number, block?: string, leaf?: string) => string } } }): string {
  const from = editor.state.selection.from;
  const start = Math.max(0, from - 120);
  return editor.state.doc.textBetween(start, from, '\n', '\0');
}

export function LiveEditor(props: {
  body: string;
  notes: Note[];
  sectionColors: Record<string, string>;
  folded: number[];
  globalFold: GlobalFold;
  onBody: (body: string) => void;
  onToggleFold: (line: number) => void;
  onCycleFold: () => void;
  onWiki: (target: string) => void;
  onTag: (tag: string) => void;
}) {
  const lastEmitted = useRef(props.body);
  const applyingExternal = useRef(false);
  const foldRef = useRef({ folded: props.folded, globalFold: props.globalFold });
  const handlersRef = useRef<LiveEditorHandlers>({
    onWiki: props.onWiki,
    onTag: props.onTag,
    onToggleFold: props.onToggleFold,
  });
  const applySuggestionRef = useRef<(title: string) => void>(() => {});
  const applyDueDateRef = useRef<(iso: string) => void>(() => {});
  const keyStateRef = useRef({
    wikiOpen: false,
    dateOpen: false,
    pickingDate: false,
    wikiIndex: 0,
    dateIndex: 0,
    suggestions: [] as ReturnType<typeof suggestNotes>,
    dateOptions: [] as ReturnType<typeof filterDateShortcuts>,
    query: null as ReturnType<typeof wikilinkQueryAt>,
    dateQuery: null as ReturnType<typeof dateQueryAt>,
  });
  foldRef.current = { folded: props.folded, globalFold: props.globalFold };
  handlersRef.current.onWiki = props.onWiki;
  handlersRef.current.onTag = props.onTag;
  handlersRef.current.onToggleFold = props.onToggleFold;

  const [wikiIndex, setWikiIndex] = useState(0);
  const [dateIndex, setDateIndex] = useState(0);
  const [wikiDismissed, setWikiDismissed] = useState(false);
  const [dateDismissed, setDateDismissed] = useState(false);
  const [pickingDate, setPickingDate] = useState(false);
  const [popover, setPopover] = useState({ top: 0, left: 0 });
  const [tick, setTick] = useState(0);

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        heading: false,
        link: { openOnClick: false },
      }),
      OrgHeading.configure({ levels: [1, 2, 3, 4, 5, 6] }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TagMark,
      DueDateMark,
      WikiLinkNode(handlersRef.current),
      InlineMath,
      BlockMath,
      Placeholder.configure({ placeholder: 'Escribe en Markdown…' }),
      FoldExtension(() => foldRef.current, handlersRef.current),
    ],
    [],
  );

  // The editor is keyed by note id. Only parse initial content once per mount.
  const [initialDoc] = useState(() => markdownToDoc(props.body));
  const editor = useEditor({
    immediatelyRender: true,
    extensions,
    content: initialDoc,
    editorProps: {
      attributes: {
        class: 'live-editor',
        lang: 'es',
        spellcheck: 'true',
        'aria-label': 'Editor de la nota',
        role: 'textbox',
      },
      handleKeyDown: (_view, event) => {
        const keys = keyStateRef.current;
        if (event.isComposing) return false;
        if (keys.wikiOpen && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
          event.preventDefault();
          setWikiIndex((index) => {
            const delta = event.key === 'ArrowDown' ? 1 : -1;
            return (index + delta + keys.suggestions.length) % keys.suggestions.length;
          });
          return true;
        }
        if (keys.dateOpen && !keys.pickingDate && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
          event.preventDefault();
          const total = keys.dateOptions.length + 1;
          setDateIndex((index) => {
            const delta = event.key === 'ArrowDown' ? 1 : -1;
            return (index + delta + total) % total;
          });
          return true;
        }
        if ((event.key === 'Enter' || event.key === 'Tab') && keys.wikiOpen) {
          event.preventDefault();
          applySuggestionRef.current(keys.suggestions[keys.wikiIndex]?.title ?? keys.suggestions[0]?.title ?? '');
          return true;
        }
        if (event.key === 'Enter' && keys.dateOpen && !keys.pickingDate) {
          event.preventDefault();
          if (keys.dateIndex >= keys.dateOptions.length) setPickingDate(true);
          else applyDueDateRef.current(keys.dateOptions[keys.dateIndex]?.iso ?? todayIso());
          return true;
        }
        if (event.key === 'Escape' && keys.wikiOpen) {
          event.preventDefault();
          setWikiDismissed(true);
          return true;
        }
        if (event.key === 'Escape' && keys.dateOpen) {
          event.preventDefault();
          setDateDismissed(true);
          setPickingDate(false);
          return true;
        }
        return false;
      },
      transformPastedText: (text, _plain, view) => {
        const inCode = Boolean(view.state.selection.$from.parent.type.spec.code);
        return normalizePastedText(text, { inCode });
      },
      transformPastedHTML: (html, view) => {
        const inCode = Boolean(view.state.selection.$from.parent.type.spec.code);
        return inCode ? html : normalizePastedHTML(html);
      },
      handlePaste: (_view, event) => {
        const raw = event.clipboardData?.getData('text/plain') ?? '';
        const current = editor;
        const inCode = Boolean(current?.state.selection.$from.parent.type.spec.code);
        const text = normalizePastedText(raw, { inCode });
        if (current && !current.state.selection.empty && /^https?:\/\/\S+$/i.test(text.trim())) {
          current.chain().focus().extendMarkRange('link').setLink({ href: text.trim() }).run();
          return true;
        }
        if (inCode || !looksLikeMarkdown(text)) return false;
        const parsed = markdownToDoc(text);
        editor?.commands.insertContent(parsed.content ?? []);
        return true;
      },
    },
    onUpdate: ({ editor: current }) => {
      if (applyingExternal.current) return;
      const markdown = docToMarkdown(current.getJSON() as MdNode);
      lastEmitted.current = markdown;
      props.onBody(markdown);
      setWikiDismissed(false);
      setDateDismissed(false);
      setWikiIndex(0);
      setDateIndex(0);
      setTick((value) => value + 1);
    },
    onSelectionUpdate: () => setTick((value) => value + 1),
  });

  useEffect(() => {
    if (!editor) return;
    const incoming = props.body;
    if (incoming === lastEmitted.current) return;
    const current = docToMarkdown(editor.getJSON() as MdNode);
    if (!shouldApplyExternalBody({ incoming, lastEmitted: lastEmitted.current, currentEditorMarkdown: current })) {
      lastEmitted.current = incoming === lastEmitted.current ? lastEmitted.current : current;
      return;
    }
    applyingExternal.current = true;
    const selection = editor.state.selection;
    editor.commands.setContent(markdownToDoc(incoming), { emitUpdate: false });
    const next = restoreSelection({ from: selection.from, to: selection.to }, editor.state.doc.content.size);
    editor.commands.setTextSelection(next);
    applyingExternal.current = false;
    lastEmitted.current = incoming;
  }, [editor, props.body]);

  useEffect(() => {
    if (!editor) return;
    refreshFoldPlugin(editor.view, { folded: props.folded, globalFold: props.globalFold });
  }, [editor, props.folded, props.globalFold]);

  useEffect(() => {
    if (!editor) return;
    const onClick = (event: MouseEvent) => {
      const tag = (event.target as HTMLElement | null)?.closest('[data-tag]') as HTMLElement | null;
      if (!tag?.dataset.tag) return;
      event.preventDefault();
      props.onTag(tag.dataset.tag);
    };
    editor.view.dom.addEventListener('click', onClick);
    return () => editor.view.dom.removeEventListener('click', onClick);
  }, [editor, props]);

  const before = editor && editor.state.selection.empty && !editor.state.selection.$from.parent.type.spec.code
    ? textBeforeCursor(editor) : '';
  const query = wikiDismissed ? null : wikilinkQueryAt(before, before.length);
  const suggestions = query ? suggestNotes(query.query, props.notes) : [];
  const dateQuery = dateDismissed || query ? null : dateQueryAt(before, before.length);
  const dateOptions = dateQuery ? filterDateShortcuts(dateQuery.query) : [];
  const wikiOpen = Boolean(query && suggestions.length > 0);
  const dateOpen = Boolean(dateQuery);
  keyStateRef.current = {
    wikiOpen,
    dateOpen,
    pickingDate,
    wikiIndex,
    dateIndex,
    suggestions,
    dateOptions,
    query,
    dateQuery,
  };

  useEffect(() => {
    if (!editor || (!wikiOpen && !dateOpen)) return;
    const coords = editor.view.coordsAtPos(editor.state.selection.from);
    const wrap = editor.view.dom.closest('.live-editor-wrap');
    const box = wrap instanceof HTMLElement ? wrap.getBoundingClientRect() : editor.view.dom.getBoundingClientRect();
    const popupHeight = 220;
    const openUp = coords.bottom + popupHeight > window.innerHeight - 12;
    setPopover({
      top: openUp ? coords.top - box.top - popupHeight - 6 : coords.bottom - box.top + 6,
      left: Math.min(Math.max(0, coords.left - box.left), Math.max(0, box.width - 240)),
    });
  }, [editor, wikiOpen, dateOpen, tick]);

  const replaceBefore = (length: number, insert: string | MdNode) => {
    if (!editor) return;
    const from = editor.state.selection.from;
    editor
      .chain()
      .focus()
      .deleteRange({ from: from - length, to: from })
      .insertContent(insert)
      .run();
  };

  const applySuggestion = (title: string) => {
    if (!query) return;
    replaceBefore(query.query.length + 2, {
      type: 'wikiLink',
      attrs: { target: title, alias: null, heading: null },
    });
    setWikiIndex(0);
  };

  const applyDueDate = (iso: string) => {
    if (!dateQuery) return;
    replaceBefore(dateQuery.query.length + 1, `@${iso} `);
    setDateIndex(0);
    setPickingDate(false);
    setDateDismissed(true);
  };
  applySuggestionRef.current = applySuggestion;
  applyDueDateRef.current = applyDueDate;

  useEffect(() => {
    if (!editor) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || editor.view.composing || event.defaultPrevented ||
          (event.target instanceof Element && event.target.closest('input, textarea, button'))) return;
      if ((event.key === 'Enter' || event.key === 'Tab') && keyStateRef.current.wikiOpen) return;
      if (event.key === 'Enter' && keyStateRef.current.dateOpen) return;
      if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey &&
          enterListItem(editor.state, tr => editor.view.dispatch(tr))) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.key === 'Backspace' && editor.state.selection.empty) {
        if (outdentOnBackspace(editor.state, (tr) => editor.view.dispatch(tr))) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
      }
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        const { selection: { $from }, tr } = editor.state;
        for (let depth = $from.depth; depth > 0; depth--) {
          const node = $from.node(depth);
          const pos = $from.before(depth);
          if (node.type.name === 'heading') {
            tr.setNodeAttribute(pos, 'todo', node.attrs.todo === 'TODO' ? 'DONE' : 'TODO');
          } else if (node.type.name === 'taskItem') {
            tr.setNodeAttribute(pos, 'checked', !node.attrs.checked);
          } else if (node.type.name === 'listItem') break;
          else continue;
          editor.view.dispatch(closeHistory(tr));
          break;
        }
        return;
      }
      if (event.key === 'Tab' && !event.shiftKey) {
        if (selectionInListItem(editor.state)) {
          event.preventDefault();
          event.stopPropagation();
          indentListItems(editor.state, (tr) => editor.view.dispatch(tr));
          return;
        }
        if (editor.state.selection.$from.parent.type.name !== 'heading') return;
        const markdown = docToMarkdown(editor.getJSON() as MdNode);
        const line = markdownLineAtDocPos(editor.state.doc, editor.state.selection.from, markdown);
        if (headingAtLine(markdown, line) && editor.state.selection.empty) {
          event.preventDefault();
          props.onToggleFold(line);
        }
        return;
      }
      if (event.key === 'Tab' && event.shiftKey) {
        if (selectionInListItem(editor.state)) {
          event.preventDefault();
          event.stopPropagation();
          outdentListItems(editor.state, (tr) => editor.view.dispatch(tr));
          return;
        }
        event.preventDefault();
        props.onCycleFold();
        return;
      }
      const moveUp = event.key === 'ArrowUp' && (event.altKey || ((event.metaKey || event.ctrlKey) && event.shiftKey));
      const moveDown = event.key === 'ArrowDown' && (event.altKey || ((event.metaKey || event.ctrlKey) && event.shiftKey));
      if (moveUp || moveDown) {
        if (moveListItems(editor.state, (tr) => editor.view.dispatch(tr), moveUp ? -1 : 1)) {
          event.preventDefault();
          event.stopPropagation();
        }
      }
    };
    const dom = editor.view.dom;
    dom.addEventListener('keydown', onKey, true);
    return () => dom.removeEventListener('keydown', onKey, true);
  }, [editor, wikiOpen, dateOpen, pickingDate, wikiIndex, dateIndex, suggestions, dateOptions, query, dateQuery, props]);

  return (
    <div className="live-editor-wrap">
      <EditorContent editor={editor} />
      {wikiOpen && (
        <div className="suggest suggest-pop" role="listbox" aria-label="Notas" style={{ top: popover.top, left: popover.left }}>
          {suggestions.map((note, suggestionIndex) => (
            <button
              key={note.id}
              type="button"
              className={suggestionIndex === wikiIndex ? 'active' : ''}
              onMouseDown={(event) => event.preventDefault()}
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
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => applyDueDate(option.iso)}
            >
              {option.label}
            </button>
          ))}
          <button
            type="button"
            className={dateIndex === dateOptions.length ? 'active' : ''}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setPickingDate(true)}
          >
            Elegir fecha…
          </button>
          {pickingDate && (
            <input
              className="date-native"
              type="date"
              autoFocus
              onChange={(event) => {
                if (event.target.value) applyDueDate(event.target.value);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
