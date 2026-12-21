import { docToMarkdown, type MdNode } from './liveMarkdown';

export interface LineAnchor {
  line: number;
  type: string;
  text: string;
}

export function blockLineAnchors(doc: MdNode): LineAnchor[] {
  const markdown = docToMarkdown(doc);
  const lines = markdown.split('\n');
  const anchors: LineAnchor[] = [];
  const visit = (node: MdNode) => {
    if (node.type === 'heading') {
      const text = plain(node);
      const line = lines.findIndex((entry, index) => {
        if (anchors.some((anchor) => anchor.line === index)) return false;
        return entry.replace(/^#{1,6}\s+(?:TODO|DONE)\s+/, '').replace(/^#{1,6}\s+/, '') === text || entry.includes(text);
      });
      if (line >= 0) anchors.push({ line, type: 'heading', text });
    }
    if (node.type === 'listItem' || node.type === 'taskItem') {
      const text = plain(node.content?.[0] ?? node);
      const line = lines.findIndex((entry, index) => {
        if (anchors.some((anchor) => anchor.line === index)) return false;
        return entry.includes(text) && /^\s*(?:[-*+]|\d+\.)\s+/.test(entry);
      });
      if (line >= 0) anchors.push({ line, type: node.type, text });
    }
    for (const child of node.content ?? []) visit(child);
  };
  visit(doc);
  return anchors;
}

export function lineForText(markdown: string, text: string, used: Set<number>): number {
  const lines = markdown.split('\n');
  const needle = text.trim();
  for (let i = 0; i < lines.length; i += 1) {
    if (used.has(i)) continue;
    if (!needle) continue;
    if (lines[i]?.includes(needle)) {
      used.add(i);
      return i;
    }
  }
  return -1;
}

function plain(node: MdNode): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'wikiLink') return String(node.attrs?.alias || node.attrs?.target || '');
  if (node.type === 'inlineMath') return `$${String(node.attrs?.latex ?? '')}$`;
  return (node.content ?? []).map(plain).join('');
}
