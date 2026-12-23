import type { EditorView } from '@tiptap/pm/view';
import { runCommand, type FoldActions } from './editorCommands';

// Unhandled shortcuts and native selections remain with ProseMirror.
export function editorKey(view: EditorView, event: KeyboardEvent, actions: FoldActions): boolean {
  if (event.isComposing || event.keyCode===229 || view.composing || event.defaultPrevented) return false;
  const {key,shiftKey,altKey,ctrlKey,metaKey}=event;
  const mod=ctrlKey || metaKey;
  if (key==='Enter' && mod) return runCommand(view,{type:'toggleTask'});
  if ((altKey || (mod && shiftKey)) && (key==='ArrowUp' || key==='ArrowDown'))
    return runCommand(view,{type:'move',direction:key==='ArrowUp'?-1:1});
  if (mod || altKey) return false;
  if (key==='Tab') {
    return runCommand(view,{type:shiftKey?'outdent':'indent'}) ||
      runCommand(view,{type:shiftKey?'cycleFold':'toggleFold'},actions);
  }
  if (key==='Backspace') return runCommand(view,{type:'backspace'});
  if (shiftKey) return false;
  if (key==='Enter') return runCommand(view,{type:'enter'});
  if (key==='Delete') return runCommand(view,{type:'delete'});
  if (key==='ArrowLeft' || key==='ArrowRight')
    return runCommand(view,{type:'skipFormula',direction:key==='ArrowLeft'?-1:1});
  return false;
}
