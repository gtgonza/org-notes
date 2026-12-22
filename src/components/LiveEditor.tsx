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
import { looksLikeMarkdown, normalizePastedHTML, normalizePastedText } from '../lib/whitespace';
import { indentListRange, moveListRange, selectedListLineRange } from '../lib/listIndent';
import { sectionColor, sectionLabel } from '../lib/folderUi';
import { toggleTodoOnLine } from '../lib/todos';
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

  const editor = useEditor({
    immediatelyRender: true,
    extensions,
    content: markdownToDoc(props.body),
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
  }, [editor, props.folded, props.globalFold, props.body]);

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

  const before = editor ? textBeforeCursor(editor) : '';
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
      if (event.isComposing) return;
      if (event.key === 'Backspace' && editor.state.selection.empty) {
        const { $from } = editor.state.selection;
        if ($from.parent.type.name === 'heading' && !$from.parent.textContent && $from.parentOffset === 0) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
      }
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        const markdown = docToMarkdown(editor.getJSON() as MdNode);
        const line = currentLine(editor);
        const next = toggleTodoOnLine(markdown, line);
        if (next !== markdown) {
          applyingExternal.current = true;
          editor.commands.setContent(markdownToDoc(next), { emitUpdate: false });
          applyingExternal.current = false;
          lastEmitted.current = next;
          props.onBody(next);
        }
        return;
      }
      if (event.key === 'Tab' && !event.shiftKey) {
        const markdown = docToMarkdown(editor.getJSON() as MdNode);
        const range = selectionLineRange(editor, markdown);
        const indented = range ? indentListRange(markdown, range.start, range.end, 1) : null;
        if (indented) {
          event.preventDefault();
          event.stopPropagation();
          applyMarkdown(editor, indented, selectionSnippet(editor));
          return;
        }
        const line = currentLine(editor);
        if (!selectionInList(editor) && headingAtLine(markdown, line) && editor.state.selection.empty) {
          event.preventDefault();
          props.onToggleFold(line);
          return;
        }
        if (editor.commands.sinkListItem('listItem') || editor.commands.sinkListItem('taskItem')) {
          event.preventDefault();
        }
        return;
      }
      if (event.key === 'Tab' && event.shiftKey) {
        const markdown = docToMarkdown(editor.getJSON() as MdNode);
        const range = selectionLineRange(editor, markdown);
        const lifted = range ? indentListRange(markdown, range.start, range.end, -1) : null;
        if (lifted) {
          event.preventDefault();
          event.stopPropagation();
          applyMarkdown(editor, lifted, selectionSnippet(editor));
          return;
        }
        if (editor.commands.liftListItem('listItem') || editor.commands.liftListItem('taskItem')) {
          event.preventDefault();
          return;
        }
        event.preventDefault();
        props.onCycleFold();
      }
      const moveUp = event.key === 'ArrowUp' && (event.altKey || ((event.metaKey || event.ctrlKey) && event.shiftKey));
      const moveDown = event.key === 'ArrowDown' && (event.altKey || ((event.metaKey || event.ctrlKey) && event.shiftKey));
      if (moveUp || moveDown) {
        const markdown = docToMarkdown(editor.getJSON() as MdNode);
        const range = selectionLineRange(editor, markdown) ?? { start: currentLine(editor), end: currentLine(editor) };
        const moved = moveListRange(markdown, range.start, range.end, moveUp ? -1 : 1);
        if (moved) {
          event.preventDefault();
          event.stopPropagation();
          applyMarkdown(editor, moved, selectionSnippet(editor));
        }
      }
    };
    const applyMarkdown = (
      current: NonNullable<typeof editor>,
      next: string,
      selectedText: string,
    ) => {
      const snippet = selectedText.split('\n').map((line) => line.trim()).find(Boolean) ?? '';
      applyingExternal.current = true;
      current.commands.setContent(markdownToDoc(next), { emitUpdate: false });
      restoreSnippetSelection(current, snippet);
      applyingExternal.current = false;
      lastEmitted.current = next;
      props.onBody(next);
      current.commands.focus();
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

function selectionInList(editor: { state: { selection: { $from: { depth: number; node: (depth: number) => { type: { name: string } } } } } }): boolean {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const name = $from.node(depth).type.name;
    if (name === 'listItem' || name === 'taskItem') return true;
  }
  return false;
}

function selectionSnippet(
  editor: { state: { selection: { from: number; to: number; empty: boolean; $from: { start: () => number; end: () => number } }; doc: { textBetween: (from: number, to: number, block?: string, leaf?: string) => string } } },
): string {
  const { from, to, empty, $from } = editor.state.selection;
  if (!empty) return editor.state.doc.textBetween(from, to, '\n', '\n');
  return editor.state.doc.textBetween($from.start(), $from.end(), '\n', '\n');
}

function selectionLineRange(
  editor: {
    getJSON: () => unknown;
    state: {
      selection: { from: number; to: number; empty: boolean; $from: { depth: number; node: (depth: number) => { type: { name: string }; textContent: string; firstChild?: { textContent: string } | null } } };
      doc: {
        textBetween: (from: number, to: number, block?: string, leaf?: string) => string;
        nodesBetween: (from: number, to: number, fn: (node: { type: { name: string }; textContent: string; firstChild?: { textContent: string } | null }) => boolean | void) => void;
      };
    };
  },
  markdown: string,
): { start: number; end: number } | null {
  const snippets = selectedListSnippets(editor);
  if (snippets.length) {
    const range = selectedListLineRange(markdown, snippets);
    if (range) return range;
  }
  const { from, to } = editor.state.selection;
  const selected = editor.state.doc.textBetween(from, to, '\n', '\n');
  const lines = selected.split('\n').map((line) => line.trim()).filter(Boolean);
  if (lines.length) {
    const range = selectedListLineRange(markdown, lines);
    if (range) return range;
  }
  const line = currentLine(editor);
  return { start: line, end: line };
}

function selectedListSnippets(editor: {
  state: {
    selection: { from: number; to: number; empty: boolean; $from: { depth: number; node: (depth: number) => { type: { name: string }; textContent: string; firstChild?: { textContent: string } | null } } };
    doc: { nodesBetween: (from: number, to: number, fn: (node: { type: { name: string }; textContent: string; firstChild?: { textContent: string } | null }) => boolean | void) => void };
  };
}): string[] {
  const { from, to, empty, $from } = editor.state.selection;
  if (empty) {
    for (let depth = $from.depth; depth > 0; depth -= 1) {
      const node = $from.node(depth);
      if (node.type.name === 'listItem' || node.type.name === 'taskItem') {
        return [node.firstChild?.textContent ?? node.textContent];
      }
    }
    return [];
  }
  const snippets: string[] = [];
  editor.state.doc.nodesBetween(from, to, (node) => {
    if (node.type.name === 'listItem' || node.type.name === 'taskItem') {
      snippets.push(node.firstChild?.textContent ?? node.textContent);
      return false;
    }
    return undefined;
  });
  return snippets;
}

function restoreSnippetSelection(
  editor: { state: { doc: { descendants: (fn: (node: { isText?: boolean; text?: string }, pos: number) => boolean | void) => void } }; commands: { setTextSelection: (pos: number) => boolean } },
  snippet: string,
) {
  if (!snippet) return;
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found >= 0 || !node.isText || !node.text) return;
    const index = node.text.indexOf(snippet.slice(0, 24));
    if (index >= 0) found = pos + index;
  });
  if (found >= 0) editor.commands.setTextSelection(found);
}

function currentLine(editor: { getJSON: () => unknown; state: { selection: { from: number }; doc: { textBetween: (from: number, to: number, block?: string, leaf?: string) => string } } }): number {
  const markdown = docToMarkdown(editor.getJSON() as MdNode);
  const from = editor.state.selection.from;
  const before = editor.state.doc.textBetween(0, from, '\n', '\n');
  const snippet = before.split('\n').pop() ?? '';
  const lines = markdown.split('\n');
  if (!snippet.trim()) return Math.max(0, before.split('\n').length - 1);
  const index = lines.findIndex((line) => line.includes(snippet.trim()));
  return index >= 0 ? index : Math.max(0, before.split('\n').length - 1);
}
