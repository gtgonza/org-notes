import type { EditorView } from '@tiptap/pm/view';
import { TextSelection, type Transaction } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { editorSnapshot } from './editorSnapshot';
import { enterListItem, joinListForward, indentListItems, moveListItems, outdentListItems,
  outdentOnBackspace, selectionInListItem } from './liveLists';

export interface FoldActions {
  onToggleFold: (line: number) => void;
  onCycleFold: () => void;
}

export type EditorCommand =
  | {type:'enter'|'delete'|'backspace'|'toggleTask'|'indent'|'outdent'|'cycleFold'}
  | {type:'toggleFold';line?:number}
  | {type:'move'|'skipFormula';direction:1|-1}
  | {type:'commit';transaction:Transaction};

// Keyboard, pointer and programmatic operations share one history boundary.
export function runCommand(view:EditorView, command:EditorCommand, actions?:Partial<FoldActions>):boolean {
  const {state}=view;
  const dispatch=(tr:Transaction)=>{
    view.dispatch(tr.docChanged ? closeHistory(tr) : tr);
    if (tr.docChanged) view.dispatch(closeHistory(view.state.tr));
  };
  const {$from,empty}=state.selection;
  switch(command.type) {
    case 'commit':
      dispatch(command.transaction);
      return true;
    case 'enter': return enterListItem(state,dispatch);
    case 'delete': return joinListForward(state,dispatch);
    case 'backspace': return outdentOnBackspace(state,dispatch);
    case 'move': {
      if (selectionInListItem(state)) return moveListItems(state,dispatch,command.direction);
      const {$to,anchor,head}=state.selection;
      if ($from.depth!==1 || !$from.sameParent($to) || $from.parent.type.name!=='paragraph') return false;
      const i=$from.index(0);
      const other=state.doc.maybeChild(i+command.direction);
      if (!other || (command.direction<0 && i===1 && other.type.name==='heading' && other.attrs.level===1)) return false;
      const delta=other.nodeSize*command.direction;
      const start=$from.before(1)+Math.min(0,delta);
      const pair=command.direction<0?[$from.parent,other]:[other,$from.parent];
      const tr=state.tr.replaceWith(start,start+other.nodeSize+$from.parent.nodeSize,pair);
      dispatch(tr.setSelection(TextSelection.create(tr.doc,anchor+delta,head+delta)).scrollIntoView());
      return true;
    }
    case 'skipFormula': {
      const neighbor=command.direction>0 ? $from.nodeAfter : $from.nodeBefore;
      if (!empty || neighbor?.type.name!=='inlineMath') return false;
      const pos=$from.pos+command.direction*neighbor.nodeSize;
      dispatch(state.tr.setSelection(TextSelection.create(state.doc,pos)).scrollIntoView());
      return true;
    }
    case 'toggleTask':
      for(let d=$from.depth;d>0;d--){
        const node=$from.node(d);
        if (node.type.name==='listItem') break;
        const pos=$from.before(d);
        if (node.type.name==='heading') {
          dispatch(state.tr.setNodeAttribute(pos,'todo',node.attrs.todo==='TODO'?'DONE':'TODO'));
          break;
        }
        if (node.type.name==='taskItem') {
          dispatch(state.tr.setNodeAttribute(pos,'checked',!node.attrs.checked));
          break;
        }
      }
      return true;
    case 'indent':
    case 'outdent':
      if (!selectionInListItem(state)) {
        if ($from.depth!==1 || $from.parent.type.name!=='paragraph' || !$from.sameParent(state.selection.$to)) return false;
        const level=$from.parent.attrs.paragraphIndent??0;
        const next=Math.min(6,Math.max(0,level+(command.type==='indent'?1:-1)));
        if (next===level) return false;
        dispatch(state.tr.setNodeAttribute($from.before(),'paragraphIndent',next));
        return true;
      }
      (command.type==='indent'?indentListItems:outdentListItems)(state,dispatch);
      return true;
    case 'cycleFold':
      if (!actions?.onCycleFold) return false;
      actions.onCycleFold();
      return true;
    case 'toggleFold': {
      if (!actions?.onToggleFold) return false;
      let line=command.line;
      if (line==null) {
        if (!empty || $from.parent.type.name!=='heading' || $from.depth!==1) return false;
        const {starts,indices}=editorSnapshot(state.doc);
        line=starts[indices[$from.index(0)]];
      }
      actions.onToggleFold(line);
      return true;
    }
  }
}
