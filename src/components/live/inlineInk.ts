import { Extension, type Editor } from '@tiptap/core';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { inkGroups, inkSvg } from '../../lib/ink';

// The block below a drawing owns its position. If it is removed, keep the
// drawing visible at the end, including sheets created before inline ink.
export function inlineInk(read:()=>string|undefined, edit:(key:string)=>void) {
  let previous:string|undefined;
  let images=new Map<string,string>();
  return Extension.create({
    name:'inlineInk',
    addProseMirrorPlugins() {
      return [new Plugin({props:{
        decorations({doc}) {
          const raw=read();
          if (!raw) return null;
          if (previous!==raw) {
            images=new Map();
            try {
              for (const [key,lines] of inkGroups(raw)) {
                images.set(key,'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(inkSvg(JSON.stringify(lines))));
              }
            } catch { return null }
            previous=raw;
          }
          const positions=new Map<string,number>();
          doc.forEach((node,pos)=>positions.set(node.attrs.blockId,pos));
          return DecorationSet.create(doc,Array.from(images,([key,src])=>
            Decoration.widget(positions.get(key)??doc.content.size,()=>{
              const button=document.createElement('button');
              button.type='button';
              button.className='inline-ink';
              button.setAttribute('aria-label','Editar escritura a mano');
              const image=document.createElement('img');
              image.src=src;
              image.alt='Escritura a mano';
              image.draggable=false;
              button.append(image);
              button.onmousedown=e=>e.preventDefault();
              button.onclick=()=>edit(key);
              return button;
            },{key:key+src,side:-1,stopEvent:()=>true,ignoreSelection:true})
          ));
        }
      }})];
    }
  });
}

// Only split the text once the first stroke is actually committed.
export function placeInk(editor:Editor) {
  const {state,view}=editor;
  const {doc,selection:{$from},tr}=state;
  const index=$from.index(0);
  const node=doc.maybeChild(index);
  let anchor=index;
  if (node && $from.depth===1 && node.type.name==='paragraph' && $from.parentOffset>0 && $from.parentOffset<node.content.size) {
    tr.split($from.pos);
    anchor++;
  } else {
    const before=node && $from.depth===1 && node.type.name==='paragraph' && !$from.parentOffset;
    const pos=!node || !$from.depth ? $from.pos : before ? $from.before(1) : $from.after(1);
    tr.insert(pos,state.schema.nodes.paragraph.create());
    if (node && $from.depth && !before) anchor++;
  }
  let start=0;
  for (let i=0;i<anchor;i++) start+=tr.doc.child(i).nodeSize;
  tr.setSelection(TextSelection.create(tr.doc,start+1));
  view.dispatch(tr);
  return view.state.doc.child(anchor).attrs.blockId as string;
}
