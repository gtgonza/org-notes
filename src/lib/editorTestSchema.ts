import { Schema } from '@tiptap/pm/model';

export const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    text: { group: 'inline' },
    heading: { group: 'block', content: 'inline*', attrs: { level: { default: 1 }, todo: { default: null } } },
    bulletList: { group: 'block', content: 'listItem+' },
    orderedList: { group: 'block', content: 'listItem+', attrs: { start: { default: 1 }, type: { default: null } } },
    listItem: { content: 'paragraph block*' },
    taskList: { group: 'block', content: 'taskItem+' },
    taskItem: { content: 'paragraph block*', attrs: { checked: { default: false } } },
    blockquote: { group: 'block', content: 'block+' },
    codeBlock: { group: 'block', content: 'text*' },
    horizontalRule: { group: 'block' },
    hardBreak: { inline: true, group: 'inline' },
    blockMath: { group: 'block', atom: true, attrs: { latex: { default: '' } } },
    inlineMath: { group: 'inline', inline: true, atom: true, attrs: { latex: { default: '' } } },
    wikiLink: { group: 'inline', inline: true, atom: true, attrs: { target: { default: '' }, alias: { default: null }, heading: { default: null } } },
  },
  marks: {
    bold: {},
    italic: {},
    strike: {},
    code: {},
    link: { attrs: { href: { default: '' } } },
    tag: { attrs: { tag: { default: '' } } },
    dueDate: { attrs: { iso: { default: '' } } },
  },
});
