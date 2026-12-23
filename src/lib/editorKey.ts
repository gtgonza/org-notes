import { TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { closeHistory } from '@tiptap/pm/history';
import { editorSnapshot } from './editorSnapshot';
import {
  enterListItem, joinListForward, indentListItems, moveListItems, outdentListItems,
  outdentOnBackspace, selectionInListItem,
} from './liveLists';

interface FoldActions {
  onToggleFold: (line: number) => void;
  onCycleFold: () => void;
}

// Called after suggestion menus and before Tiptap's default keymaps. Returning
// false delegates the event to ProseMirror, including native text selection.
export function editorKey(view: EditorView, event: KeyboardEvent, actions: FoldActions): boolean {
  const { state } = view;
  const dispatch: EditorView['dispatch'] = tr => {
    view.dispatch(tr);
    // The first character typed after a structural edit is a separate undo.
    if (tr.docChanged) view.dispatch(closeHistory(view.state.tr));
  };
  const { key, shiftKey, altKey, ctrlKey, metaKey } = event;
  const mod = ctrlKey || metaKey;
  if (event.isComposing || view.composing || event.defaultPrevented) return false;
  if ((key === 'ArrowLeft' || key === 'ArrowRight') && !mod && !altKey && !shiftKey && state.selection.empty) {
    const { $from } = state.selection;
    const right = key === 'ArrowRight';
    const neighbor = right ? $from.nodeAfter : $from.nodeBefore;
    if (neighbor?.type.name === 'inlineMath') {
      const pos = $from.pos + (right ? neighbor.nodeSize : -neighbor.nodeSize);
      dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos)).scrollIntoView());
      return true;
    }
  }
  if (key === 'Enter') {
    if (mod) {
      const { $from } = state.selection;
      for (let d = $from.depth; d > 0; d--) {
        const node = $from.node(d);
        if (node.type.name === 'listItem') break;
        const pos = $from.before(d);
        if (node.type.name === 'heading') {
          dispatch(closeHistory(state.tr.setNodeAttribute(pos, 'todo', node.attrs.todo === 'TODO' ? 'DONE' : 'TODO')));
          break;
        }
        if (node.type.name === 'taskItem') {
          dispatch(closeHistory(state.tr.setNodeAttribute(pos, 'checked', !node.attrs.checked)));
          break;
        }
      }
      return true;
    }
    return !shiftKey && !altKey && enterListItem(state, dispatch);
  }
  if (key === 'Delete' && !mod && !altKey && !shiftKey) return joinListForward(state, dispatch);
  if (key === 'Backspace' && !mod && !altKey) return outdentOnBackspace(state, dispatch);
  if (key === 'Tab' && !mod && !altKey) {
    if (selectionInListItem(state)) {
      (shiftKey ? outdentListItems : indentListItems)(state, dispatch);
      return true;
    }
    if (shiftKey) {
      actions.onCycleFold();
      return true;
    }
    const { $from, empty } = state.selection;
    if (empty && $from.parent.type.name === 'heading' && $from.depth === 1) {
      const { starts, indices } = editorSnapshot(state.doc);
      actions.onToggleFold(starts[indices[$from.index(0)]]);
      return true;
    }
  }
  if ((altKey || (mod && shiftKey)) && (key === 'ArrowUp' || key === 'ArrowDown')) {
    return moveListItems(state, dispatch, key === 'ArrowUp' ? -1 : 1);
  }
  return false;
}
