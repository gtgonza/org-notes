import { externalBodyTransaction } from '../../lib/editorSync';
import { editorSnapshot } from '../../lib/editorSnapshot';
import type { NodeViewRendererProps } from '@tiptap/core';
import type { Node as ProseNode } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';
import { runCommand } from '../../lib/editorCommands';
import { Selection, TextSelection } from '@tiptap/pm/state';
import katex from 'katex';
import { renderMath } from '../../lib/math';
import { argumentAt, completions, formulaPair, replaceFormula, unwrapFormula, type FormulaEdit } from '../../lib/mathWriting';

const panels = new WeakMap<EditorView, () => void>();
export function dismissFormula(view: EditorView) { panels.get(view)?.(); }

export function mathNodeView(display: boolean) {
  return ({ node, editor, getPos }: NodeViewRendererProps) => {
    const dom = document.createElement(display ? 'div' : 'span');
    dom.className = display ? 'math-display live-math' : 'live-math';
    dom.contentEditable = 'false';
    const paint = (current: ProseNode) => {
      const latex = String(current.attrs.latex ?? '');
      dom.setAttribute(display ? 'data-block-math' : 'data-inline-math', latex);
      dom.setAttribute('aria-label', latex);
      if (current.attrs.blockId) dom.dataset.blockId = current.attrs.blockId;
      dom.innerHTML = renderMath(latex, display);
    };
    paint(node);
    dom.addEventListener('mousedown', e => {
      if (!(e instanceof MouseEvent) || e.button || e.shiftKey) return;
      e.preventDefault();
      e.stopPropagation();
      if (panels.has(editor.view) && document.activeElement instanceof HTMLElement) document.activeElement.blur();
      const pos = getPos();
      if (typeof pos === 'number') openFormula(editor.view, display, pos);
    });
    return {
      dom,
      update: (updated: ProseNode) => {
        if (updated.type !== node.type) return false;
        paint(updated);
        return true;
      },
      ignoreMutation: () => true,
    };
  };
}

export function formulaShortcut(view: EditorView, event: KeyboardEvent) {
  const {selection} = view.state;
  const { $from, $to } = selection;
  if (event.key === 'F2') {
    const candidates = [selection.from, selection.from - 1];
    if ($from.depth === 1 && $from.parentOffset === 0) candidates.push($from.before() - 1);
    if ($from.depth === 1 && $from.parentOffset === $from.parent.content.size) candidates.push($from.after());
    for (const pos of candidates) {
      if (pos < 0) continue;
      const name = view.state.doc.nodeAt(pos)?.type.name;
      if (name === 'inlineMath' || name === 'blockMath') return openFormula(view, name === 'blockMath', pos);
    }
  }
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'm' || event.altKey) return false;
  if (!(selection instanceof TextSelection) || !$from.sameParent($to) || $from.parent.type.spec.code ||
      (event.shiftKey && ($from.depth !== 1 || $from.parent.type.name !== 'paragraph'))) return false;
  let containsAtom = false;
  if (!selection.empty) view.state.doc.nodesBetween(selection.from,selection.to,n => {
    if (n.isInline && !n.isText) containsAtom = true;
  });
  if (containsAtom) return false;
  return openFormula(view, event.shiftKey);
}

// Drafts stay out of the document and its undo stack until confirmation.
function openFormula(view: EditorView, display: boolean, pos?: number) {
  if (panels.has(view)) return true;
  const initial = view.state;
  const {doc, selection} = initial;
  const existing = pos == null ? null : doc.nodeAt(pos);
  const original = String(existing?.attrs.latex ?? doc.textBetween(selection.from,selection.to));
  const panel = document.createElement('div');
  panel.className = 'formula-panel';
  const input = display ? document.createElement('textarea') : document.createElement('input');
  input.className = 'math-source';
  input.setAttribute('aria-label', 'Fórmula LaTeX');
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.value = original;
  const preview = document.createElement('div');
  preview.className = 'formula-preview';
  preview.setAttribute('role','status');
  const options = document.createElement('div');
  options.className = 'formula-options';
  const tip = document.createElement('small');
  const help = 'Tab · completar o avanzar     Enter · guardar     Esc · cancelar';
  tip.textContent = help;
  panel.append(input, options, preview, tip);
  document.body.append(panel);
  const listeners = new AbortController();
  let active = true;
  let frame = 0;
  let choice = 0;
  let entries: ReturnType<typeof completions> = [];
  let last = read();
  const undo: FormulaEdit[] = [];
  const redo: FormulaEdit[] = [];

  function read() {
    return { text: input.value, start: input.selectionStart ?? 0, end: input.selectionEnd ?? 0 };
  }
  function place() {
    if (!active || view.isDestroyed) return;
    const rect = (pos != null && pos < view.state.doc.content.size ? view.nodeDOM(pos) as HTMLElement | null : null)?.getBoundingClientRect()
      ?? view.coordsAtPos(Math.min(pos ?? selection.from, view.state.doc.content.size));
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    const top = rect.top > height + 12 ? rect.top-height-6 : rect.bottom+6;
    panel.style.left = Math.max(8,Math.min(rect.left,innerWidth-width-8)) + 'px';
    panel.style.top = Math.max(8,Math.min(top,innerHeight-height-8)) + 'px';
  }
  function refresh(suggest = true) {
    const s = read();
    last = s;
    choice = 0;
    entries = suggest && s.start === s.end ? completions(s.text,s.start) : [];
    if (input instanceof HTMLTextAreaElement) input.rows = Math.min(9,Math.max(3,s.text.split('\n').length+1));
    showOptions();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      preview.classList.remove('math-error');
      if (!s.text.trim()) preview.textContent = 'Escribe una fórmula en LaTeX';
      else try {
        katex.render(s.text,preview,{displayMode:display,throwOnError:true,trust:false,strict:'ignore',output:'html',maxSize:50});
      } catch (err) {
        const message = String(err);
        const command = message.match(/Undefined control sequence:\s*(\\\w+)/)?.[1];
        preview.textContent = command ? 'Comando desconocido: ' + command :
          /Expected|group|brace/.test(message) ? 'Revisa las llaves y los argumentos de la fórmula.' :
          'Revisa la sintaxis de la fórmula.';
        preview.classList.add('math-error');
      }
      place();
    });
  }
  function showOptions() {
    options.replaceChildren();
    entries.forEach((item,index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.tabIndex = -1;
      button.classList.toggle('active', index === choice);
      button.textContent = '\\' + item.name;
      button.onmousedown = e => e.preventDefault();
      button.onclick = () => complete(index);
      options.append(button);
    });
  }
  function set(next: FormulaEdit, record = true) {
    if (record && next.text !== input.value) {
      undo.push(read());
      redo.length = 0;
    }
    input.value = next.text;
    input.setSelectionRange(next.start,next.end);
    refresh(false);
  }
  function complete(index: number) {
    const item = entries[index];
    const first = item.source.search(/\{(?!pmatrix|bmatrix|cases|aligned)/);
    set(replaceFormula(input.value,item.from,read().end,item.source,first < 0 ? item.source.length : first + 1));
  }
  function dispose() {
    active = false;
    panels.delete(view);
    listeners.abort();
    cancelAnimationFrame(frame);
    panel.remove();
  }
  function finish(save: boolean, focus: boolean, backwards = false) {
    if (!active) return;
    const latex = input.value.trim();
    dispose();
    if (view.isDestroyed) return;
    // A cloud update can arrive while the draft is outside ProseMirror.
    // Map untouched targets and archive overlapping drafts instead of silently
    // losing the input or replacing the other device's equation.
    const changes = externalBodyTransaction(initial,view.state.doc);
    const mapped = changes && pos != null ? changes.mapping.mapResult(pos) : null;
    let at = mapped?.pos ?? pos;
    const range = changes ? selection.map(view.state.doc,changes.mapping) : selection;
    const tr = view.state.tr;
    const formula = doc.type.schema.nodes[display ? 'blockMath' : 'inlineMath'].create({latex});
    const changed = save && latex && latex !== existing?.attrs.latex;
    if (changes && (existing
        ? mapped?.deleted || !tr.doc.nodeAt(at!)?.eq(existing)
        : !(range instanceof TextSelection) || !range.$from.sameParent(range.$to) ||
          changes.mapping.mapResult(selection.from).deleted || !range.content().eq(selection.content()))) {
      if (changed) {
        const draft = pos != null ? initial.tr.setNodeAttribute(pos,'latex',latex)
          : initial.tr.replaceSelectionWith(formula,false);
        view.dom.dispatchEvent(new CustomEvent('formula-conflict',{detail:editorSnapshot(draft.doc).markdown}));
      }
      if (focus) view.focus();
      return;
    }
    if (changed) {
      if (at != null) tr.setNodeAttribute(at,'latex',latex);
      else {
        tr.setSelection(range).replaceSelectionWith(formula,false);
        tr.doc.descendants((n,p) => {
          if (n === formula) at = p;
          return at == null;
        });
      }
    }
    if (focus && at != null) {
      const target = backwards ? at : at + 1;
      let next = Selection.findFrom(tr.doc.resolve(target), backwards ? -1 : 1,true);
      if (!next && display && save) {
        tr.insert(target,doc.type.schema.nodes.paragraph.create());
        next = Selection.near(tr.doc.resolve(target+1));
      }
      if (next) tr.setSelection(next).scrollIntoView();
    } else if (focus && !tr.docChanged) tr.setSelection(range);
    if (tr.docChanged || tr.selectionSet) {
      runCommand(view,{type:'commit',transaction:tr});
    }
    if (focus) view.focus();
  }
  const {signal} = listeners;
  panels.set(view,dispose);
  window.addEventListener('resize',place,{signal});
  window.addEventListener('scroll',place,{capture:true,signal});
  window.addEventListener('beforeunload',() => finish(true,false),{capture:true,signal});
  input.addEventListener('blur',() => finish(true,false),{signal});
  input.addEventListener('beforeinput',() => {last = read();},{signal});
  input.addEventListener('input',() => {
    if (last.text !== input.value) {
      undo.push(last);
      redo.length = 0;
    }
    refresh();
  },{signal});
  input.addEventListener('click',() => refresh(false),{signal});
  input.addEventListener('paste',event => {
    const raw = (event as ClipboardEvent).clipboardData?.getData('text/plain');
    if (!raw) return;
    event.preventDefault();
    const s = read();
    const source = unwrapFormula(raw);
    set(replaceFormula(s.text,s.start,s.end,display ? source : source.replace(/\r?\n/g,' ')));
  },{signal});
  input.addEventListener('keydown',event => {
    const e = event as KeyboardEvent;
    if (e.isComposing || e.keyCode === 229) return;
    e.stopPropagation();
    const {key,shiftKey} = e;
    const s = read();
    tip.textContent = help;
    const slot = e.altKey && !e.ctrlKey && !e.metaKey && e.code.match(/^Digit([1-9])$/)?.[1];
    if (slot) {
      e.preventDefault();
      const name = 'org-notes.formula.' + slot;
      try {
        if (shiftKey) {
          const fragment = s.text.slice(s.start,s.end) || s.text;
          if (fragment.trim()) localStorage.setItem(name,fragment);
          else localStorage.removeItem(name);
          tip.textContent = 'Alt+' + slot + (fragment.trim() ? ' · guardado en este navegador' : ' · eliminado');
        } else {
          const fragment = localStorage.getItem(name);
          if (fragment) {
            const value = display ? fragment : fragment.replace(/\r?\n/g,' ');
            set(replaceFormula(s.text,s.start,s.end,value));
          } else tip.textContent = 'Alt+Shift+' + slot + ' · guardar la selección o la fórmula';
        }
      } catch { tip.textContent = 'No se pudo acceder al almacenamiento local.'; }
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      if (key.toLowerCase() === 'z' || key.toLowerCase() === 'y') {
        e.preventDefault();
        const forward = shiftKey || key.toLowerCase() === 'y';
        const prev = (forward ? redo : undo).pop();
        if (prev) {
          (forward ? undo : redo).push(s);
          set(prev,false);
        }
      } else if (key === 'Enter') {e.preventDefault(); finish(true,true);}
      return;
    }
    if (key === 'Escape') {e.preventDefault(); finish(false,true); return;}
    if (key === 'Enter' && !(display && shiftKey)) {e.preventDefault(); finish(true,true); return;}
    if (entries.length && (key === 'ArrowDown' || key === 'ArrowUp')) {
      e.preventDefault();
      choice = (choice + (key === 'ArrowUp' ? -1 : 1) + entries.length) % entries.length;
      showOptions();
      return;
    }
    if (key === 'Tab') {
      e.preventDefault();
      if (!shiftKey && entries.length) { complete(choice); return; }
      const arg = argumentAt(s.text,shiftKey ? s.start : s.end,shiftKey);
      if (arg) set(arg);
      else finish(true,true,shiftKey);
      return;
    }
    if (!shiftKey && s.start === s.end && ((key === 'ArrowLeft' && !s.start) ||
        (key === 'ArrowRight' && s.end === s.text.length))) {
      e.preventDefault();
      finish(true,true,key === 'ArrowLeft');
      return;
    }
    if (['ArrowLeft','ArrowRight','Home','End','ArrowUp','ArrowDown'].includes(key)) {
      entries = [];
      showOptions();
    }
    const change = formulaPair(s.text,s.start,s.end,key);
    if (change) {e.preventDefault(); set(change);}
  },{signal});
  refresh(false);
  place();
  input.focus({preventScroll:true});
  input.setSelectionRange(original.length,original.length);
  return true;
}
