import { titleFromBody } from './frontmatter';
import type { Node as ProseNode, ResolvedPos } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { blockLines, editorSnapshot, isInlineEdit } from './editorSnapshot';
import { serializeBlock } from './liveMarkdown';
import { blockLayout } from './blockIds';

export interface BodyEdit {
  readonly body:string;
  readonly blockIds:string;
  readonly knownTitle?:string;
}
interface Window {
  pos:number;
  prefix:string;
  suffix:string;
  knownTitle?:string;
}

// Only a single-line textblock with unchanged surrounding syntax may use the
// fast path. Validate its exact source span, never search by displayed text.
function locate(doc:ProseNode, at:ResolvedPos): Window | null {
  const block=at.parent;
  if (block.type.name!=='paragraph' && block.type.name!=='heading') return null;
  const snapshot=editorSnapshot(doc);
  const index=at.index(0);
  const chunk=snapshot.indices[index];
  const text=serializeBlock(block.toJSON(),0);
  if (!text || text.includes('\n')) return null;
  let start=snapshot.offsets[chunk];
  if (at.depth!==1) {
    if (at.depth<3 || at.index(-1)!==0 || !['listItem','taskItem'].includes(at.node(-1).type.name) ||
        !['taskList','bulletList','orderedList'].includes(at.node(1).type.name)) return null;
    const line=blockLines(doc,snapshot).get(at.before(-1));
    if (line===undefined) return null;
    for (let n=snapshot.starts[chunk];n<line;n++) {
      const next=snapshot.markdown.indexOf('\n',start);
      if (next<0) return null;
      start=next+1;
    }
    const end=snapshot.markdown.indexOf('\n',start);
    if (end<0) return null;
    const marker=snapshot.markdown.slice(start,end-text.length);
    if (!/^ *(?:- (?:\[[ x]\] )?|\d+\. )$/.test(marker)) return null;
    start+=marker.length;
  }
  if (snapshot.markdown.slice(start,start+text.length)!==text) return null;
  const first=doc.firstChild;
  return {pos:at.before(),prefix:snapshot.markdown.slice(0,start),suffix:snapshot.markdown.slice(start+text.length),
    knownTitle:index>0 && first?.type.name==='heading' && first.attrs.level===1 && first.content.size>0
      ? titleFromBody(snapshot.markdown,'') : undefined};
}

// A pending note owns immutable chunks. Reading an earlier edit after more
// keystrokes still returns exactly that version, including during a sync write.
export function createEditorBuffer() {
  let previous:ProseNode | undefined;
  let active:Window|null=null;
  return (doc:ProseNode, tr:Transaction):BodyEdit=>{
    const inline=tr.doc===doc && isInlineEdit(tr);
    let span:Window|null=null;
    let block:ProseNode|undefined;
    if (inline) {
      const from=tr.steps[0].from;
      const old=tr.before.resolve(from);
      block=doc.resolve(from).parent;
      span=previous===tr.before && active?.pos===old.before() ? active : locate(tr.before,old);
    }
    active=span;
    previous=doc;
    const blockIds=blockLayout(doc);
    let cached:string|undefined;
    return {
      blockIds,
      knownTitle:span?.knownTitle,
      get body() {
        if (cached===undefined) {
          const text=span && block ? serializeBlock(block.toJSON(),0) : null;
          cached=span && text && !text.includes('\n') ? span.prefix+text+span.suffix : editorSnapshot(doc).markdown;
        }
        return cached;
      },
    };
  };
}
