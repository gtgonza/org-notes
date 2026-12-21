export const EDITOR_FONT_MIN = 14;
export const EDITOR_FONT_MAX = 24;
export const EDITOR_FONT_DEFAULT = 17;
export const EDITOR_FONT_STEP = 1;

export function clampEditorFontSize(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return EDITOR_FONT_DEFAULT;
  return Math.min(EDITOR_FONT_MAX, Math.max(EDITOR_FONT_MIN, Math.round(numeric)));
}

export function nudgeEditorFontSize(current: number, direction: -1 | 1): number {
  return clampEditorFontSize(current + direction * EDITOR_FONT_STEP);
}
