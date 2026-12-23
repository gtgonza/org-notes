import type { Node as ProseNode } from '@tiptap/pm/model';
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { docToMarkdown, markdownToDoc } from './liveMarkdown';

export function normalizeEditorMarkdown(body: string): string {
  return body.replace(/\r\n/g, '\n');
}

export function editorMarkdownFromBody(body: string): string {
  return docToMarkdown(markdownToDoc(normalizeEditorMarkdown(body)));
}

export function shouldApplyExternalBody(options: {
  incoming: string;
  lastEmitted: string;
  currentEditorMarkdown: string;
}): boolean {
  const incoming = normalizeEditorMarkdown(options.incoming);
  const lastEmitted = normalizeEditorMarkdown(options.lastEmitted);
  const current = normalizeEditorMarkdown(options.currentEditorMarkdown);
  if (incoming === lastEmitted) return false;
  if (incoming === current) return false;
  if (editorMarkdownFromBody(incoming) === current) return false;
  return true;
}

export function restoreSelection(
  previous: { from: number; to: number },
  docSize: number,
): { from: number; to: number } {
  const max = Math.max(1, docSize);
  const from = Math.max(1, Math.min(previous.from, max));
  const to = Math.max(from, Math.min(previous.to, max));
  return { from, to };
}

/** Apply remote edits and spellcheck corrections atomically. Mapping through
 * the smallest changed range keeps both ends of a backwards selection intact. */
export function externalBodyTransaction(state: EditorState, next: ProseNode): Transaction | null {
  const start = state.doc.content.findDiffStart(next.content);
  const end = state.doc.content.findDiffEnd(next.content);
  if (start == null || !end) return null;
  // Repeated characters can make the matching prefix and suffix overlap.
  const overlap = Math.max(0, start - Math.min(end.a, end.b));
  let tr = state.tr.replace(start, end.a + overlap, next.slice(start, end.b + overlap));
  if (!tr.doc.eq(next)) {
    tr = state.tr.replaceWith(0, state.doc.content.size, next.content);
    const clamp = (pos: number) => tr.doc.resolve(Math.min(pos, tr.doc.content.size));
    tr.setSelection(TextSelection.between(clamp(state.selection.anchor), clamp(state.selection.head)));
  }
  // A replaced range may include whole blocks that only moved. Use their
  // stable identity rather than leaving the cursor at the replacement edge.
  if (state.selection instanceof TextSelection) {
    const restore = (old:typeof state.selection.$anchor, mapped:typeof state.selection.$anchor) => {
      const id = old.parent.attrs.blockId;
      if (!id || id===mapped.parent.attrs.blockId) return mapped;
      let found=mapped;
      tr.doc.descendants((node,pos)=>{
        if (node.isTextblock && node.attrs.blockId===id) {
          found=tr.doc.resolve(pos+1+Math.min(old.parentOffset,node.content.size));
        }
        return found===mapped;
      });
      return found;
    };
    const anchor=restore(state.selection.$anchor,tr.selection.$anchor);
    const head=restore(state.selection.$head,tr.selection.$head);
    if (anchor!==tr.selection.$anchor || head!==tr.selection.$head)
      tr.setSelection(TextSelection.between(anchor,head));
  }
  return tr.setMeta('preventUpdate', true).setMeta('addToHistory', false);
}
