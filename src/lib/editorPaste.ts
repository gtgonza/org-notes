import { Slice } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import type { EditorProps } from '@tiptap/pm/view';
import { docToMarkdown, markdownHasMath, markdownToDoc } from './liveMarkdown';
import { looksLikeMarkdown, normalizePastedHTML, normalizePastedText } from './whitespace';

// Keep tab separators, empty cells and decimal commas in a fenced block.
export function sheetText(raw: string, html: string): string | null {
  const clean = raw.replace(/\r\n?/g,'\n').replace(/\n$/,'');
  if (/<table[\s>]/i.test(html)) {
    if (raw.includes('\t')) return clean;
    const fragment = document.createElement('template');
    fragment.innerHTML = html;
    const rows = Array.from(fragment.content.querySelectorAll('tr'));
    if (rows.some(row => row.cells.length > 1)) {
      return rows.map(row => Array.from(row.cells,cell => cell.textContent.trim()).join('\t')).join('\n');
    }
  }
  if (!raw.includes('\t') || /^(?:\x60{3}|~~~)/m.test(raw)) return null;
  const rows = clean.split('\n');
  if (rows.some(line => /^\t/.test(line)) || rows.length < 2) return null;
  const columns = rows[0].split('\t').length;
  return columns > 1 && rows.every(row => row.split('\t').length === columns) ? clean : null;
}

export function clipboardText(slice: Slice): string {
  const {content} = slice;
  if (content.childCount > 1 && content.firstChild?.isBlock) {
    return docToMarkdown({type:'doc',content:content.toJSON()}).replace(/\n$/,'');
  }
  return content.textBetween(0, content.size, '\n', node => {
    if (node.type.name === 'hardBreak') return '\n';
    if (node.type.name === 'inlineMath') return '$' + node.attrs.latex + '$';
    if (node.type.name === 'blockMath') return '$$\n' + node.attrs.latex + '\n$$';
    if (node.type.name === 'wikiLink') return '[[' + node.attrs.target +
      (node.attrs.heading ? '#' + node.attrs.heading : '') + (node.attrs.alias ? '|' + node.attrs.alias : '') + ']]';
    return '';
  });
}

export function editorClipboard(): EditorProps {
  // ProseMirror supplies the plain-paste flag while parsing the clipboard,
  // before invoking handlePaste synchronously for the same event.
  let plain = false;
  return {
    clipboardTextSerializer: clipboardText,
    transformPastedText(text, preferPlain, view) {
      plain = preferPlain;
      return preferPlain || view.state.selection.$from.parent.type.spec.code ? text : normalizePastedText(text);
    },
    transformPastedHTML(html) {
      plain = false;
      return html.includes('data-pm-slice') ? html : normalizePastedHTML(html);
    },
    handlePaste(view, event, slice) {
      const preferPlain = plain;
      plain = false;
      const {state} = view;
      const {selection, schema} = state;
      const raw = event.clipboardData?.getData('text/plain') ?? '';
      const html = event.clipboardData?.getData('text/html') ?? '';
      if (selection.$from.parent.type.spec.code || (!raw && !html)) return false;
      const tr = state.tr;
      if (preferPlain || html.includes('data-pm-slice')) {
        if (!slice.size) return false;
        tr.replaceSelection(slice);
      } else if (!selection.empty && selection.$from.sameParent(selection.$to) &&
                 /^https?:\/\/\S+$/i.test(raw.trim()) && schema.marks.link) {
        tr.addMark(selection.from,selection.to,schema.marks.link.create({href:raw.trim()}));
      } else {
        const sheet = sheetText(raw,html);
        if (sheet != null) {
          tr.replaceSelectionWith(schema.nodes.codeBlock.create(null,sheet ? schema.text(sheet) : undefined),false);
        } else if (raw && (looksLikeMarkdown(raw) || markdownHasMath(raw) || /^\\\[[\s\S]+\\\]$/.test(raw.trim()))) {
          const clean = normalizePastedText(raw);
          const display = raw.trim().match(/^\\\[([\s\S]+)\\\]$/);
          const parsed = schema.nodeFromJSON(markdownToDoc(display ? '$$\n'+display[1].trim()+'\n$$' : clean));
          if (parsed.childCount === 1 && parsed.firstChild?.type.name === 'paragraph') {
            tr.replaceSelection(new Slice(parsed.firstChild.content,0,0));
          } else tr.replaceSelection(new Slice(parsed.content,0,0));
        } else return false;
      }
      // Content was already parsed (or explicitly requested as plain text).
      // Running Tiptap's Markdown paste rules again would reinterpret literals.
      view.dispatch(closeHistory(tr).setMeta('paste',true).scrollIntoView());
      view.dispatch(closeHistory(view.state.tr));
      return true;
    },
  };
}
