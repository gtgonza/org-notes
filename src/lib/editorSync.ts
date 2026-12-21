import { docToMarkdown, markdownToDoc } from './liveMarkdown';

export function normalizeEditorMarkdown(body: string): string {
  return body.replace(/\r\n/g, '\n');
}

export function editorMarkdownFromBody(body: string): string {
  return docToMarkdown(markdownToDoc(normalizeEditorMarkdown(body)));
}

export function shouldApplyExternalBody(options: {
  incoming: string;
  lastEmitted: string;
  currentEditorMarkdown: string;
}): boolean {
  const incoming = normalizeEditorMarkdown(options.incoming);
  const lastEmitted = normalizeEditorMarkdown(options.lastEmitted);
  const current = normalizeEditorMarkdown(options.currentEditorMarkdown);
  if (incoming === lastEmitted) return false;
  if (incoming === current) return false;
  if (editorMarkdownFromBody(incoming) === current) return false;
  return true;
}

export function restoreSelection(
  previous: { from: number; to: number },
  docSize: number,
): { from: number; to: number } {
  const max = Math.max(1, docSize);
  const from = Math.max(1, Math.min(previous.from, max));
  const to = Math.max(from, Math.min(previous.to, max));
  return { from, to };
}
