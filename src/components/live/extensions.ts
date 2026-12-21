import { Extension, Mark, Node, mergeAttributes, InputRule } from '@tiptap/core';
import type { Editor, NodeViewRendererProps } from '@tiptap/core';
import Heading from '@tiptap/extension-heading';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import type { Node as ProseNode } from '@tiptap/pm/model';
import type { GlobalFold } from '../../types';
import { hiddenLineSet, isHeadingFolded } from '../../lib/fold';
import { parseHeadings } from '../../lib/markdown';
import { canCloseInlineMath, canOpenInlineMath } from '../../lib/inlineMath';
import { docToMarkdown, headingTodoFromText, type MdNode } from '../../lib/liveMarkdown';
import { lineForText } from '../../lib/liveLines';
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
      render.innerHTML = renderMath(latex, display);
      render.hidden = false;
      input.hidden = true;
    };
    const showSource = (latex: string) => {
      input.value = latex;
      render.hidden = true;
      input.hidden = false;
      queueMicrotask(() => input.focus());
    };
    const commit = () => {
      const pos = getPos();
      if (typeof pos !== 'number') return;
      const latex = input.value;
      currentEditor.view.dispatch(
        currentEditor.view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, latex }),
      );
      showRender(latex);
    };
    showRender(latexValue);
    input.hidden = true;
    render.addEventListener('mousedown', (event) => {
      event.preventDefault();
      const pos = getPos();
      if (typeof pos === 'number') currentEditor.commands.setNodeSelection(pos);
      showSource(latexValue);
    });
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (event) => {
      const keyEvent = event as KeyboardEvent;
      if (keyEvent.key === 'Enter' && !keyEvent.shiftKey) {
        event.preventDefault();
        commit();
      }
      if (keyEvent.key === 'Escape') {
        event.preventDefault();
        showRender(latexValue);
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
    return { latex: { default: '' } };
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
          const text = state.doc.textBetween(Math.max(0, from - 1), range.to, '\0', '\0');
          const start = text.startsWith('$') ? 0 : 1;
          const source = text.slice(start);
          if (!canOpenInlineMath(source, 0)) return;
          const close = source.length - 1;
          if (!canCloseInlineMath(source, close)) return;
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
    return { latex: { default: '' } };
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
});

function headingLineForNode(markdown: string, node: ProseNode, used: Set<number>): number {
  return lineForText(markdown, node.textContent, used);
}

function headingFolded(level: number, line: number, folded: number[], globalFold: GlobalFold): boolean {
  return isHeadingFolded(
    { line, level, text: '', todo: null, raw: '' },
    folded,
    globalFold,
  );
}

function buildFoldDecorations(doc: ProseNode, state: FoldPluginState): DecorationSet {
  const markdown = docToMarkdown(doc.toJSON() as MdNode);
  const hidden = hiddenLineSet(markdown, state.folded, state.globalFold);
  const headings = parseHeadings(markdown);
  const used = new Set<number>();
  const decorations: Decoration[] = [];
  const foldedLists = new Set(state.folded);
  const foldedHeadings = new Set(state.folded);
  let hideDeeperThan: number | null = null;
  const headingLinesUsed = new Set<number>();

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
      if (hideDeeperThan != null && level <= hideDeeperThan) hideDeeperThan = null;
      const line = headingLineForNode(markdown, node, headingLinesUsed);
      if (line >= 0 && foldedHeadings.has(line)) hideDeeperThan = level;
      return;
    }
    if (hideDeeperThan != null) {
      decorations.push(Decoration.node(offset, offset + node.nodeSize, { class: 'is-folded-hidden' }));
    }
  });

  doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const text = node.textContent;
      const line = lineForText(markdown, text, used);
      if (line < 0) return;
      const level = Number(node.attrs.level ?? 1);
      const folded = headingFolded(level, line, state.folded, state.globalFold);
      decorations.push(
        Decoration.node(pos, pos + node.nodeSize, {
          'data-line': String(line),
          class: folded ? 'is-fold-source' : '',
        }),
      );
      decorations.push(
        Decoration.widget(pos, () => foldButton(line, folded, state), { side: -1, ignoreSelection: true }),
      );
      return;
    }

    if (node.type.name === 'bulletList' || node.type.name === 'orderedList' || node.type.name === 'taskList') {
      const text = node.firstChild?.firstChild?.textContent ?? node.firstChild?.textContent ?? '';
      const line = lineForText(markdown, text, new Set(used));
      if (line >= 0 && hidden.has(line)) {
        decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'is-folded-hidden', 'data-line': String(line) }));
        return false;
      }
      return;
    }

    if (node.type.name === 'listItem' || node.type.name === 'taskItem') {
      const text = node.firstChild?.textContent ?? node.textContent;
      const line = lineForText(markdown, text, used);
      const hasChildren = node.childCount > 1;
      if (line >= 0 && hidden.has(line)) {
        decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'is-folded-hidden', 'data-line': String(line) }));
        return;
      }
      if (line >= 0) {
        decorations.push(Decoration.node(pos, pos + node.nodeSize, { 'data-line': String(line) }));
      }
      if (hasChildren && line >= 0) {
        const folded = foldedLists.has(line);
        decorations.push(
          Decoration.widget(pos + 1, () => foldButton(line, folded, state), { side: -1, ignoreSelection: true }),
        );
        if (folded) {
          node.forEach((child, offset) => {
            if (child.type.name === 'bulletList' || child.type.name === 'orderedList' || child.type.name === 'taskList') {
              const start = pos + 1 + offset;
              decorations.push(Decoration.node(start, start + child.nodeSize, { class: 'is-folded-hidden' }));
            }
          });
          decorations.push(
            Decoration.widget(pos + node.nodeSize - 1, () => {
              const badge = document.createElement('span');
              badge.className = 'fold-badge-wrap';
              badge.innerHTML = `<span class="fold-badge">${Math.max(1, node.childCount - 1)}</span><span class="fold-ellipsis">…</span>`;
              return badge;
            }),
          );
        }
      }
      return;
    }

    if (node.isBlock && node.type.name !== 'doc' && node.type.name !== 'bulletList' && node.type.name !== 'orderedList' && node.type.name !== 'taskList') {
      const text = node.textContent;
      if (!text) return;
      const line = lineForText(markdown, text.slice(0, 48), used);
      if (line >= 0 && hidden.has(line) && node.type.name !== 'heading') {
        decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'is-folded-hidden', 'data-line': String(line) }));
      } else if (line >= 0) {
        decorations.push(Decoration.node(pos, pos + node.nodeSize, { 'data-line': String(line) }));
      }
    }
  });

  void headings;
  return DecorationSet.create(doc, decorations);
}

function foldButton(line: number, folded: boolean, state: FoldPluginState): HTMLElement {
  void state;
  const button = document.createElement('button');
  button.type = 'button';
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
              return buildFoldDecorations(editorState.doc, pluginState);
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
              if (parsed.todo && node.attrs.todo !== parsed.todo) {
                tr = tr.setNodeMarkup(pos, undefined, { ...node.attrs, todo: parsed.todo });
                const start = pos + 1;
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
  view.dispatch(view.state.tr.setMeta(foldPluginKey, state));
}
