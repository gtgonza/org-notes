import { HighlightSearch, NoteSearch, type SearchProps } from './NoteSearch';
import { BlockIdentity, identifyBlocks } from '../lib/blockIds';
import { createEditorBuffer, type BodyEdit } from '../lib/editorBuffer';
import type { EditorState } from '@tiptap/pm/state';
import { formulaShortcut } from './live/formula';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Placeholder from '@tiptap/extension-placeholder';
import type { GlobalFold, Note } from '../types';
import { dateQueryAt, filterDateShortcuts, todayIso } from '../lib/dates';
import { externalBodyTransaction, shouldApplyExternalBody } from '../lib/editorSync';
import { editorKey } from '../lib/editorKey';
import { markdownToDoc, type MdNode } from '../lib/liveMarkdown';
import { editorSnapshot } from '../lib/editorSnapshot';
import { editorClipboard } from '../lib/editorPaste';
import { sectionColor, sectionLabel } from '../lib/folderUi';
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
  foldPluginKey,
  type LiveEditorHandlers,
} from './live/extensions';

function textBeforeCursor({state}: {state:EditorState}) {
  const {parent,parentOffset} = state.selection.$from;
  return parent.textBetween(Math.max(0,parentOffset-120),parentOffset,'\n','\0');
}

export function LiveEditor(props: SearchProps & {
  toolbar:HTMLElement|null;
  body: string;
  onFormulaConflict: (body: string) => void;
  notes: Note[];
  sectionColors: Record<string, string>;
  folded: number[];
  onRemapFolds: (lines:number[])=>void;
  globalFold: GlobalFold;
  blockIds?: string;
  onBody: (edit: BodyEdit) => void;
  onToggleFold: (line: number) => void;
  onCycleFold: () => void;
  onWiki: (target: string) => void;
  onTag: (tag: string) => void;
}) {
  const [project] = useState(createEditorBuffer);
  const lastEmitted = useRef<{body:string;blockIds?:string}>({body:props.body,blockIds:props.blockIds});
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
      BlockIdentity,
      HighlightSearch,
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
  const [initialDoc] = useState(() => identifyBlocks(markdownToDoc(props.body),props.blockIds));
  const clipboard = useMemo(editorClipboard, []);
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
      handleKeyDown: (view, event) => {
        const keys = keyStateRef.current;
        if (event.isComposing || event.keyCode === 229 || view.composing) return false;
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
        return formulaShortcut(view, event) || editorKey(view, event, props);
      },
      ...clipboard,
    },
    onTransaction: ({editor:current,transaction}) => {
      if (!transaction.docChanged || !foldRef.current.folded.length) return;
      const lines=foldPluginKey.getState(current.state)?.folded;
      if (lines && lines!==foldRef.current.folded &&
          (lines.length!==foldRef.current.folded.length || lines.some((line,i)=>line!==foldRef.current.folded[i]))) {
        foldRef.current={...foldRef.current,folded:lines};
        props.onRemapFolds(lines);
      }
    },
    onUpdate: ({ editor: current, transaction }) => {
      if (applyingExternal.current) return;
      const edit = project(current.state.doc,transaction);
      lastEmitted.current = edit;
      props.onBody(edit);
      setWikiDismissed(false);
      setDateDismissed(false);
      setWikiIndex(0);
      setDateIndex(0);
      if (keyStateRef.current.wikiOpen || keyStateRef.current.dateOpen ||
          /@|\[\[/.test(textBeforeCursor(current))) setTick(value => value + 1);
    },
    onSelectionUpdate: ({ editor: current }) => {
      const keys = keyStateRef.current;
      if (keys.wikiOpen || keys.dateOpen || /@|\[\[/.test(textBeforeCursor(current))) setTick(value => value + 1);
    },
  });

  useLayoutEffect(() => {
    if (!editor) return;
    const incoming = props.body;
    // Moving two identical items or adding an empty paragraph can change only the layout.
    const layoutChanged = !!props.blockIds && props.blockIds !== lastEmitted.current.blockIds;
    if (!layoutChanged && incoming === lastEmitted.current.body) return;
    const current = editorSnapshot(editor.state.doc).markdown;
    if (!layoutChanged && !shouldApplyExternalBody({ incoming, lastEmitted: lastEmitted.current.body, currentEditorMarkdown: current })) {
      lastEmitted.current = {body:current,blockIds:props.blockIds};
      return;
    }
    applyingExternal.current = true;
    try {
      const doc = editor.schema.nodeFromJSON(identifyBlocks(markdownToDoc(incoming),props.blockIds));
      const tr = externalBodyTransaction(editor.state, doc);
      if (tr) editor.view.dispatch(tr);
      lastEmitted.current = {body:incoming,blockIds:props.blockIds};
    } finally {
      applyingExternal.current = false;
    }
  }, [editor, props.body, props.blockIds]);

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
      handlersRef.current.onTag(tag.dataset.tag);
    };
    editor.view.dom.addEventListener('click', onClick);
    return () => editor.view.dom.removeEventListener('click', onClick);
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    const dom = editor.view.dom;
    const onConflict = (event: Event) => props.onFormulaConflict((event as CustomEvent<string>).detail);
    dom.addEventListener('formula-conflict',onConflict);
    return () => dom.removeEventListener('formula-conflict',onConflict);
  },[editor,props.onFormulaConflict]);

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

  return (
    <div className="live-editor-wrap">
      {editor && props.searchText && <NoteSearch editor={editor} toolbar={props.toolbar} searchClose={props.searchClose}
        searchText={props.searchText} searchRequest={props.searchRequest}
        onClearSearch={props.onClearSearch} onRevealSearch={props.onRevealSearch} />}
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
