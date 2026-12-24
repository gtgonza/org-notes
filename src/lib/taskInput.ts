import { Fragment, type Node as ProseNode } from '@tiptap/pm/model';
import { TextSelection, type EditorState } from '@tiptap/pm/state';
import type { EditorProps } from '@tiptap/pm/view';
import { runCommand } from './editorCommands';

// By the time the user types "[ ]", "- " has already become a bullet.
// Replace only this item, retaining the label, its descendants and siblings.
export function taskInput(state:EditorState, text:string) {
  const {selection,schema}=state;
  const at=selection.$from;
  if(!selection.empty || at.parent.type.name!=='paragraph' || at.parentOffset>6 ||
      at.depth<3 || at.index(-1)!==0 || state.storedMarks?.some(m=>m.type.name==='code')) return null;
  const item=at.node(-1),list=at.node(-2);
  const task=item.type.name==='taskItem' && list.type.name==='taskList';
  if(!task && (item.type.name!=='listItem' || list.type.name!=='bulletList')) return null;
  const prefix=at.parent.textBetween(0,at.parentOffset,'','\0');
  if(at.parent.rangeHasMark(0,at.parentOffset,schema.marks.code)) return null;
  const match=/^(?:[-+*] )?\[([ xX])\](?: (.*)|$)$/.exec((prefix+text).replaceAll('\u00a0',' '));
  if(!match || (match[2]===undefined && at.parentOffset<at.parent.content.size)) return null;
  const checked=match[1]!==' ';
  const rest=match[2]??'';
  const label=at.parent.copy(Fragment.from(rest ? schema.text(rest) : null).append(at.parent.content.cut(at.parentOffset)));
  const content=item.content.replaceChild(0,label);
  const tr=state.tr;
  let cursor=at.start();
  if(task) {
    const updated=item.type.create({...item.attrs,checked},content);
    tr.replaceWith(at.before(-1),at.after(-1),updated);
  } else {
    const converted=schema.nodes.taskItem.create({checked},content);
    const tasks=schema.nodes.taskList.create(null,converted);
    const offset=at.before(-1)-at.start(-2);
    const before=list.content.cut(0,offset);
    const after=list.content.cut(offset+item.nodeSize);
    const blocks:ProseNode[]=[];
    if(before.size) blocks.push(list.copy(before));
    cursor=at.before(-2)+(blocks[0]?.nodeSize??0)+3;
    blocks.push(tasks);
    if(after.size) blocks.push(before.size?list.type.create(null,after):list.copy(after));
    if(!at.node(-3).canReplace(at.index(-3),at.index(-3)+1,Fragment.from(blocks))) return null;
    tr.replaceWith(at.before(-2),at.after(-2),blocks);
  }
  tr.setSelection(TextSelection.create(tr.doc,cursor+rest.length));
  return {tr,separator:match[2]===undefined};
}

export function taskTyping():NonNullable<EditorProps['handleTextInput']> {
  let pending:{doc:ProseNode;pos:number}|undefined;
  return (view,from,to,text)=>{
    const next=pending;
    pending=undefined;
    if(view.composing || from!==to || view.state.selection.from!==from) return false;
    // Closing the bracket shows the box immediately. Consume just the
    // optional separator typed directly afterwards, never the next word.
    if(text===' ' && next?.doc===view.state.doc && next.pos===from) return true;
    if(text!==']' && text!==' ' && text.length<3) return false;
    const result=taskInput(view.state,text);
    if(!result) return false;
    runCommand(view,{type:'commit',transaction:result.tr.scrollIntoView()});
    if(result.separator) pending={doc:view.state.doc,pos:view.state.selection.from};
    return true;
  };
}
