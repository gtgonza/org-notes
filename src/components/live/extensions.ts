import { Extension, Mark, Node, mergeAttributes, InputRule } from '@tiptap/core';
import type { Editor, NodeViewRendererProps } from '@tiptap/core';
import Heading from '@tiptap/extension-heading';
import { closeHistory } from '@tiptap/pm/history';
import { Plugin, PluginKey, Selection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import type { Node as ProseNode } from '@tiptap/pm/model';
import type { GlobalFold } from '../../types';
import { isHeadingFolded } from '../../lib/fold';
import { canCloseInlineMath, canOpenInlineMath } from '../../lib/inlineMath';
import { docToMarkdown, headingTodoFromText, type MdNode } from '../../lib/liveMarkdown';
import { createLineCursor, foldableHeadingLines, liveHiddenLines } from '../../lib/liveFold';
import { renderMath } from '../../lib/math';

export interface LiveEditorHandlers {
  onWiki: (target: string) => void;
  onTag: (tag: string) => void;
  onToggleFold: (line: number) => void;
}

export interface FoldPluginState {
  folded: number[];
  globalFold: GlobalFold;
}

export const foldPluginKey = new PluginKey<FoldPluginState>('orgNotesFold');

export const OrgHeading = Heading.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      todo: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-todo'),
        renderHTML: (attributes) => (attributes.todo ? { 'data-todo': attributes.todo } : {}),
      },
    };
  },
  renderHTML({ node, HTMLAttributes }) {
    const level = Number(node.attrs.level ?? 1);
    const todo = node.attrs.todo as string | null;
    const attrs = mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
      class: `live-heading level-${level}`,
    });
    if (!todo) return [`h${level}`, attrs, 0];
    return [
      `h${level}`,
      attrs,
      ['span', { class: `todo-pill ${todo === 'DONE' ? 'done' : ''}`, contenteditable: 'false' }, todo],
      ['span', { class: 'heading-text' }, 0],
    ];
  },
  addKeyboardShortcuts() {
    return this.parent?.() ?? {};
  },
});

export const TagMark = Mark.create({
  name: 'tag',
  inclusive: false,
  addAttributes() {
    return { tag: { default: '' } };
  },
  parseHTML() {
    return [{ tag: 'span[data-tag]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'tag', 'data-tag': HTMLAttributes.tag }), 0];
  },
});

export const DueDateMark = Mark.create({
  name: 'dueDate',
  inclusive: false,
  addAttributes() {
    return { iso: { default: '' } };
  },
  parseHTML() {
    return [{ tag: 'span[data-due]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'due-inline', 'data-due': HTMLAttributes.iso }), 0];
  },
});

export function WikiLinkNode(handlers: LiveEditorHandlers) {
  return Node.create({
    name: 'wikiLink',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,
    addAttributes() {
      return {
        target: { default: '' },
        alias: { default: null },
        heading: { default: null },
      };
    },
    parseHTML() {
      return [{ tag: 'a[data-wikilink]' }];
    },
    renderHTML({ node, HTMLAttributes }) {
      const label = String(node.attrs.alias || node.attrs.target || '');
      return [
        'a',
        mergeAttributes(HTMLAttributes, {
          class: 'wikilink',
          href: '#',
          'data-wikilink': node.attrs.target,
          'data-action': 'wikilink',
        }),
        label,
      ];
    },
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement('a');
        const paint = (current: typeof node) => {
          const label = String(current.attrs.alias || current.attrs.target || '');
          dom.className = 'wikilink';
          dom.href = '#';
          dom.dataset.wikilink = String(current.attrs.target || '');
          dom.textContent = label;
        };
        paint(node);
        dom.addEventListener('click', (event) => {
          event.preventDefault();
          handlers.onWiki(String(dom.dataset.wikilink || ''));
        });
        return {
          dom,
          update: (updated) => {
            if (updated.type.name !== 'wikiLink') return false;
            paint(updated);
            return true;
          },
        };
      };
    },
    addInputRules() {
      return [
        new InputRule({
          find: /\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]$/,
          handler: ({ range, match, chain }) => {
            chain()
              .deleteRange(range)
              .insertContent({
                type: 'wikiLink',
                attrs: {
                  target: match[1]?.trim() ?? '',
                  heading: match[2]?.trim() || null,
                  alias: match[3]?.trim() || null,
                },
              })
              .run();
          },
        }),
      ];
    },
  });
}

function mathNodeView(display: boolean) {
  return ({ node, editor, getPos }: NodeViewRendererProps) => {
    const currentEditor = editor as Editor;
    const dom = document.createElement(display ? 'div' : 'span');
    dom.className = display ? 'math-display live-math' : 'live-math';
    const render = document.createElement(display ? 'div' : 'span');
    const input = document.createElement(display ? 'textarea' : 'input');
    input.className = 'math-source';
    input.spellcheck = false;
    let latexValue = String(node.attrs.latex ?? '');
    const showRender = (latex: string) => {
      latexValue = latex;
      dom.setAttribute(display ? 'data-block-math' : 'data-inline-math', latex);
      render.innerHTML = renderMath(latex, display);
      render.hidden = false;
      input.hidden = true;
    };
    input.setAttribute('aria-label', 'Fórmula LaTeX');
    dom.contentEditable = 'false';
    let editing = false;
    const finish = (save: boolean, returnFocus: boolean) => {
      if (!editing) return;
      editing = false; // Hiding the input can synchronously fire blur.
      const pos = getPos();
      if (typeof pos !== 'number' || currentEditor.isDestroyed) return;
      const view = currentEditor.view;
      const current = view.state.doc.nodeAt(pos);
      if (current?.type !== node.type) return;
      const latex = save && input.value.trim() ? input.value.trim() : latexValue;
      const tr = view.state.tr;
      if (latex !== latexValue) tr.setNodeAttribute(pos, 'latex', latex);
      if (returnFocus) {
        const after = pos + current.nodeSize;
        let next = Selection.findFrom(tr.doc.resolve(after), 1, true);
        if (!next && display) {
          tr.insert(after, tr.doc.type.schema.nodes.paragraph.create());
          next = Selection.near(tr.doc.resolve(after + 1));
        }
        if (next) tr.setSelection(next).scrollIntoView();
      }
      showRender(latex);
      if (tr.docChanged || tr.selectionSet) view.dispatch(closeHistory(tr));
      if (returnFocus) view.focus();
    };
    showRender(latexValue);
    dom.addEventListener('mousedown', (event) => {
      if (!(event instanceof MouseEvent) || event.target === input || event.button !== 0 || event.shiftKey) return;
      event.preventDefault();
      event.stopPropagation();
      if (editing) return;
      editing = true;
      input.value = latexValue;
      if (input instanceof HTMLTextAreaElement) input.rows = Math.min(12, Math.max(3, latexValue.split('\n').length + 1));
      render.hidden = true;
      input.hidden = false;
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
    });
    input.addEventListener('blur', () => finish(true, false));
    input.addEventListener('keydown', (event) => {
      const key = event as KeyboardEvent;
      event.stopPropagation();
      if (key.isComposing) return;
      if (key.key === 'Escape' || (key.key === 'Enter' && !(display && key.shiftKey))) {
        event.preventDefault();
        finish(key.key !== 'Escape', true);
      }
    });
    dom.append(render, input);
    return {
      dom,
      update: (updated: ProseNode) => {
        if (updated.type.name !== node.type.name) return false;
        latexValue = String(updated.attrs.latex ?? '');
        if (input.hidden) showRender(latexValue);
        return true;
      },
      destroy: () => { editing = false; },
      stopEvent: (event: Event) => event.target === input,
      ignoreMutation: () => true,
    };
  };
}

export const InlineMath = Node.create({
  name: 'inlineMath',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { latex: { default: '', parseHTML: element => element.getAttribute('data-inline-math') ?? '' } };
  },
  parseHTML() {
    return [{ tag: 'span[data-inline-math]' }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-inline-math': node.attrs.latex, class: 'live-math' })];
  },
  addNodeView() {
    return mathNodeView(false) as never;
  },
  addInputRules() {
    return [
      new InputRule({
        find: /\$([^\s$][^$\n]*?)\$$/,
        handler: ({ range, match, chain, state }) => {
          const from = range.from;
          // Input rules run before the final dollar is inserted into the document.
          const previous = state.doc.resolve(from).nodeBefore?.text?.slice(-1) ?? '';
          const source = previous + match[0];
          if (previous === '$' || !canOpenInlineMath(source, previous.length) ||
              !canCloseInlineMath(source, source.length - 1)) return;
          chain()
            .deleteRange(range)
            .insertContent({ type: 'inlineMath', attrs: { latex: match[1] ?? '' } })
            .run();
        },
      }),
    ];
  },
});

export const BlockMath = Node.create({
  name: 'blockMath',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes() {
    return { latex: { default: '', parseHTML: element => element.getAttribute('data-block-math') ?? '' } };
  },
  parseHTML() {
    return [{ tag: 'div[data-block-math]' }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-block-math': node.attrs.latex, class: 'math-display live-math' })];
  },
  addNodeView() {
    return mathNodeView(true) as never;
  },
  addInputRules() {
    return [new InputRule({
      find: /^\$\$(.+?)\$\$$/,
      handler: ({ state, range, match }) => {
        const start = state.doc.resolve(range.from);
        const latex = match[1].trim();
        if (!latex || start.depth !== 1 || start.parent.type.name !== 'paragraph' ||
            start.parentOffset !== 0 || range.to !== start.end()) return null;
        const pos = start.before();
        const tr = state.tr.replaceWith(pos, start.after(), [
          this.type.create({ latex }), state.schema.nodes.paragraph.create(),
        ]);
        tr.setSelection(Selection.near(tr.doc.resolve(pos + 2))).scrollIntoView();
      },
    })];
  },
});

function headingFolded(level: number, line: number, folded: number[], globalFold: GlobalFold): boolean {
  return isHeadingFolded(
    { line, level, text: '', todo: null, raw: '' },
    folded,
    globalFold,
  );
}

function isListNode(name: string): boolean {
  return name === 'bulletList' || name === 'orderedList' || name === 'taskList';
}

function isListItemNode(name: string): boolean {
  return name === 'listItem' || name === 'taskItem';
}

function buildFoldDecorations(doc: ProseNode, state: FoldPluginState): DecorationSet {
  const markdown = docToMarkdown(doc.toJSON() as MdNode);
  const hidden = liveHiddenLines(markdown, state.folded, state.globalFold);
  const cursor = createLineCursor(markdown);
  const foldableLines = foldableHeadingLines(markdown);
  const lineByPos = new Map<number, number>();
  const decorations: Decoration[] = [];
  const foldedLines = new Set(state.folded);

  doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      lineByPos.set(pos, cursor.heading(node.textContent));
      return;
    }
    if (isListItemNode(node.type.name)) {
      const text = node.firstChild?.textContent ?? node.textContent;
      lineByPos.set(pos, cursor.listItem(text));
      return;
    }
    if (!node.isBlock) return false;
    const parent = doc.resolve(pos).parent;
    if (isListItemNode(parent.type.name)) return;
    if (node.isBlock && node.type.name !== 'doc' && !isListNode(node.type.name) && node.textContent) {
      lineByPos.set(pos, cursor.block(node.textContent));
    }
  });

  let hideDeeperThan: number | null = null;
  doc.forEach((node, offset) => {
    if (state.globalFold === 'overview') {
      if (!(node.type.name === 'heading' && Number(node.attrs.level) === 1)) {
        decorations.push(Decoration.node(offset, offset + node.nodeSize, { class: 'is-folded-hidden' }));
      }
      return;
    }
    if (state.globalFold === 'contents') {
      if (node.type.name !== 'heading') {
        decorations.push(Decoration.node(offset, offset + node.nodeSize, { class: 'is-folded-hidden' }));
      }
      return;
    }
    if (node.type.name === 'heading') {
      const level = Number(node.attrs.level ?? 1);
      if (hideDeeperThan != null && level > hideDeeperThan) {
        decorations.push(Decoration.node(offset, offset + node.nodeSize, { class: 'is-folded-hidden' }));
        return;
      }
      if (hideDeeperThan != null && level <= hideDeeperThan) hideDeeperThan = null;
      const line = lineByPos.get(offset) ?? -1;
      if (line >= 0 && foldedLines.has(line)) hideDeeperThan = level;
      return;
    }
    if (hideDeeperThan != null) {
      decorations.push(Decoration.node(offset, offset + node.nodeSize, { class: 'is-folded-hidden' }));
    }
  });

  doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const line = lineByPos.get(pos) ?? -1;
      if (line < 0) return;
      if (hidden.has(line)) {
        decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'is-folded-hidden', 'data-line': String(line) }));
        return;
      }
      const level = Number(node.attrs.level ?? 1);
      const foldable = foldableLines.has(line);
      const folded = foldable && headingFolded(level, line, state.folded, state.globalFold);
      decorations.push(
        Decoration.node(pos, pos + node.nodeSize, {
          'data-line': String(line),
          class: folded ? 'is-fold-source' : '',
        }),
      );
      if (foldable) {
        decorations.push(
          Decoration.widget(pos + 1, () => foldButton(line, folded, state), { side: -1, ignoreSelection: true, key: `fold-${line}-${folded}` }),
        );
      }
      return;
    }

    if (isListNode(node.type.name)) {
      const firstItem = node.firstChild;
      const line = firstItem ? (lineByPos.get(pos + 1) ?? -1) : -1;
      if (line >= 0 && hidden.has(line)) {
        decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'is-folded-hidden', 'data-line': String(line) }));
        return false;
      }
      return;
    }

    if (isListItemNode(node.type.name)) {
      const line = lineByPos.get(pos) ?? -1;
      const hasChildren = node.childCount > 1;
      if (line >= 0 && hidden.has(line)) {
        decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'is-folded-hidden', 'data-line': String(line) }));
        return false;
      }
      if (line >= 0) {
        decorations.push(Decoration.node(pos, pos + node.nodeSize, { 'data-line': String(line) }));
      }
      if (hasChildren && line >= 0) {
        const folded = state.globalFold === 'all' && foldedLines.has(line);
        decorations.push(
          Decoration.widget(pos + 1, () => foldButton(line, folded, state), { side: -1, ignoreSelection: true, key: `fold-${line}-${folded}` }),
        );
        if (folded) {
          node.forEach((child, offset, index) => {
            if (index === 0) return;
            const start = pos + 1 + offset;
            decorations.push(Decoration.node(start, start + child.nodeSize, { class: 'is-folded-hidden' }));
          });
          const first = node.firstChild;
          const badgePos = first ? pos + first.nodeSize : pos + node.nodeSize - 1;
          decorations.push(
            Decoration.widget(badgePos, () => foldBadge(Math.max(1, node.childCount - 1)), {
              side: 1,
              ignoreSelection: true,
            }),
          );
        }
      }
      return;
    }

    if (node.isBlock && node.type.name !== 'doc' && !isListNode(node.type.name)) {
      const line = lineByPos.get(pos) ?? -1;
      if (line >= 0 && hidden.has(line) && node.type.name !== 'heading') {
        decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'is-folded-hidden', 'data-line': String(line) }));
      } else if (line >= 0) {
        decorations.push(Decoration.node(pos, pos + node.nodeSize, { 'data-line': String(line) }));
      }
    }
  });

  return DecorationSet.create(doc, decorations);
}

function foldBadge(count: number): HTMLElement {
  const badge = document.createElement('span');
  badge.className = 'fold-badge-wrap';
  badge.innerHTML = `<span class="fold-badge">${count}</span><span class="fold-ellipsis">…</span>`;
  return badge;
}

function foldButton(line: number, folded: boolean, state: FoldPluginState): HTMLElement {
  void state;
  const button = document.createElement('button');
  button.type = 'button';
  button.tabIndex = -1;
  button.className = 'fold-btn live-fold';
  button.dataset.line = String(line);
  button.dataset.action = 'toggle-fold';
  button.setAttribute('aria-label', folded ? 'Desplegar' : 'Plegar');
  button.innerHTML = folded ? '>' : 'v';
  button.addEventListener('mousedown', (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  return button;
}

export function FoldExtension(getState: () => FoldPluginState, handlers: LiveEditorHandlers) {
  return Extension.create({
    name: 'orgFold',
    addProseMirrorPlugins() {
      let cachedDoc: ProseNode | undefined;
      let cachedState: FoldPluginState | undefined;
      let cached: DecorationSet | undefined;
      return [
        new Plugin<FoldPluginState>({
          key: foldPluginKey,
          state: {
            init: () => getState(),
            apply: (tr, value) => (tr.getMeta(foldPluginKey) as FoldPluginState | undefined) ?? value,
          },
          props: {
            decorations: (editorState) => {
              const pluginState = foldPluginKey.getState(editorState) ?? getState();
              if (!cached || cachedDoc !== editorState.doc || cachedState !== pluginState) {
                cached = buildFoldDecorations(editorState.doc, pluginState);
                cachedDoc = editorState.doc;
                cachedState = pluginState;
              }
              return cached;
            },
            handleDOMEvents: {
              click: (_view: EditorView, event: MouseEvent) => {
                const target = (event.target as HTMLElement | null)?.closest('[data-action="toggle-fold"]') as HTMLElement | null;
                if (!target) return false;
                event.preventDefault();
                handlers.onToggleFold(Number(target.dataset.line));
                return true;
              },
            },
          },
        }),
        new Plugin({
          appendTransaction: (transactions, _old, state) => {
            if (!transactions.some((tr) => tr.docChanged)) return null;
            let tr = state.tr;
            let changed = false;
            state.doc.descendants((node, pos) => {
              if (node.type.name !== 'heading') return;
              const parsed = headingTodoFromText(node.textContent);
              const mapped = tr.mapping.map(pos);
              if (parsed.todo && node.attrs.todo !== parsed.todo) {
                tr = tr.setNodeAttribute(mapped, 'todo', parsed.todo);
                const start = mapped + 1;
                tr = tr.delete(start, start + parsed.todo.length + 1);
                changed = true;
              }
            });
            return changed ? tr : null;
          },
        }),
      ];
    },
  });
}

export function refreshFoldPlugin(view: EditorView, state: FoldPluginState) {
  const previous = foldPluginKey.getState(view.state);
  if (previous?.globalFold === state.globalFold && previous.folded.length === state.folded.length &&
      previous.folded.every((line, index) => line === state.folded[index])) return;
  view.dispatch(view.state.tr.setMeta(foldPluginKey, state));
}
