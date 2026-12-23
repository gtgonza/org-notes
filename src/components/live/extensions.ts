import { remapFoldedLines } from '../../lib/blockIds';
import { runCommand } from '../../lib/editorCommands';
import { Extension, Mark, Node, mergeAttributes, InputRule } from '@tiptap/core';
import { mathNodeView, dismissFormula } from './formula';
import Heading from '@tiptap/extension-heading';
import { Plugin, PluginKey, Selection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import type { Node as ProseNode } from '@tiptap/pm/model';
import type { GlobalFold } from '../../types';
import { isHeadingFolded } from '../../lib/fold';
import { canCloseInlineMath, canOpenInlineMath } from '../../lib/inlineMath';
import { headingTodoFromText } from '../../lib/liveMarkdown';
import { foldableHeadingLines, liveHiddenLines } from '../../lib/liveFold';
import { blockLines, editorSnapshot, isInlineEdit } from '../../lib/editorSnapshot';

export interface LiveEditorHandlers {
  onWiki: (target: string) => void;
  onTag: (tag: string) => void;
  onToggleFold: (line: number) => void;
}

export interface FoldPluginState {
  folded: number[];
  globalFold: GlobalFold;
}

export const foldPluginKey = new PluginKey<FoldPluginState & { decorations: DecorationSet }>('orgNotesFold');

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
    return mathNodeView(false);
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
    return mathNodeView(true);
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
  const snapshot = editorSnapshot(doc);
  const { markdown } = snapshot;
  const hidden = liveHiddenLines(markdown, state.folded, state.globalFold);
  const foldableLines = foldableHeadingLines(markdown);
  const lineByPos = blockLines(doc, snapshot);
  const decorations: Decoration[] = [];
  const foldedLines = new Set(state.folded);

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
      return [
        new Plugin({
          key: foldPluginKey,
          view: view => ({ destroy: () => dismissFormula(view) }),
          state: {
            init: (_, state) => {
              const prefs = getState();
              return { ...prefs, decorations: buildFoldDecorations(state.doc, prefs) };
            },
            apply: (tr, value, previous) => {
              const prefs = tr.getMeta(foldPluginKey) as FoldPluginState | undefined;
              if (!prefs && !tr.docChanged) return value;
              if (!prefs && isInlineEdit(tr)) {
                return { ...value, decorations: value.decorations.map(tr.mapping, tr.doc) };
              }
              const next = prefs ?? {...value,folded:remapFoldedLines(previous.doc,tr.doc,value.folded)};
              return { ...next, decorations: buildFoldDecorations(tr.doc, next) };
            },
          },
          props: {
            decorations: state => foldPluginKey.getState(state)?.decorations,
            handleDOMEvents: {
              click: (_view: EditorView, event: MouseEvent) => {
                const target = (event.target as HTMLElement | null)?.closest('[data-action="toggle-fold"]') as HTMLElement | null;
                if (!target) return false;
                event.preventDefault();
                return runCommand(_view,{type:'toggleFold',line:Number(target.dataset.line)},handlers);
              },
            },
          },
        }),
        new Plugin({
          appendTransaction: (transactions, _old, state) => {
            if (!transactions.some((tr) => tr.docChanged)) return null;
            if (transactions.length === 1 && isInlineEdit(transactions[0]) &&
                state.selection.$from.parent.type.name !== 'heading') return null;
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
