import { describe, expect, it } from 'vitest';
import { clampEditorFontSize, EDITOR_FONT_DEFAULT, nudgeEditorFontSize } from './fontSize';

describe('editor font size', () => {
  it('defaults invalid values to 17px and clamps to 14–24', () => {
    expect(clampEditorFontSize(undefined)).toBe(EDITOR_FONT_DEFAULT);
    expect(clampEditorFontSize('nope')).toBe(17);
    expect(clampEditorFontSize(12)).toBe(14);
    expect(clampEditorFontSize(30)).toBe(24);
    expect(clampEditorFontSize(18.4)).toBe(18);
  });

  it('nudges by 1px without leaving the allowed range', () => {
    expect(nudgeEditorFontSize(17, 1)).toBe(18);
    expect(nudgeEditorFontSize(17, -1)).toBe(16);
    expect(nudgeEditorFontSize(14, -1)).toBe(14);
    expect(nudgeEditorFontSize(24, 1)).toBe(24);
  });
});
