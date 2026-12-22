import type { Note } from './../types';
import { createNote } from './notes';

export const CAPTURE_SAVED_TOAST = 'Guardado en Sin sección';

export function isBlankCapture(text: string): boolean {
  return !text.replace(/\s+/g, '').length;
}

export function captureTitleFromText(text: string): string {
  const first = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean);
  if (!first) return '';
  return first.replace(/^#+\s*/, '').trim().slice(0, 80);
}

export function captureBodyFromText(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return '';
  if (/^#\s+\S/.test(normalized)) {
    return normalized.endsWith('\n') ? normalized : `${normalized}\n`;
  }
  const lines = normalized.split('\n');
  const firstIndex = lines.findIndex((line) => line.trim());
  const title = captureTitleFromText(normalized);
  const rest = lines.slice(firstIndex + 1).join('\n').replace(/^\n+/, '').replace(/\n*$/, '');
  return rest ? `# ${title}\n\n${rest}\n` : `# ${title}\n\n`;
}

/** Captura rápida always saves a new standalone note in Sin sección. */
export function createCapturedNote(text: string, existing: Note[]): Note | null {
  if (isBlankCapture(text)) return null;
  const title = captureTitleFromText(text) || 'Nueva nota';
  return createNote(title, existing, captureBodyFromText(text), '');
}
