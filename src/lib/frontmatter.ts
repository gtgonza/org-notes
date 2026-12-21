export interface Frontmatter {
  title?: string;
  created?: string;
  updated?: string;
}

export function parseFrontmatter(raw: string): { meta: Frontmatter; body: string } {
  if (!raw.startsWith('---\n') && !raw.startsWith('---\r\n')) {
    return { meta: {}, body: raw.replace(/^\uFEFF/, '') };
  }
  const normalized = raw.replace(/\r\n/g, '\n');
  const end = normalized.indexOf('\n---\n', 4);
  if (end === -1) return { meta: {}, body: normalized };
  const block = normalized.slice(4, end);
  const body = normalized.slice(end + 5).replace(/^\n/, '');
  const meta: Frontmatter = {};
  for (const line of block.split('\n')) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
    if (key === 'title' || key === 'created' || key === 'updated') {
      meta[key] = value;
    }
  }
  return { meta, body };
}

export function serializeNoteFile(meta: Frontmatter, body: string): string {
  const lines = ['---'];
  if (meta.title) lines.push(`title: ${escapeYaml(meta.title)}`);
  if (meta.created) lines.push(`created: ${meta.created}`);
  if (meta.updated) lines.push(`updated: ${meta.updated}`);
  lines.push('---', '', body.replace(/^\n/, ''));
  return lines.join('\n').replace(/\n*$/, '\n');
}

function escapeYaml(value: string): string {
  if (/[:#{}[\],&*?|<>=!%@`]/.test(value) || value !== value.trim()) {
    return JSON.stringify(value);
  }
  return value;
}

export function titleFromBody(body: string, fallback = 'Sin título'): string {
  // [ \t] instead of \s: \s also matches newlines, so an empty "# " title line would
  // capture the next non-empty line (e.g. a bullet) as the title.
  const match = body.match(/^#[ \t]+(?:(?:TODO|DONE)[ \t]+)?(.+)$/m);
  if (match?.[1]) return match[1].trim();
  const lines = body.split('\n').map((l) => l.trim());
  const firstIndex = lines.findIndex(Boolean);
  const first = firstIndex >= 0 ? lines[firstIndex] : undefined;
  // An emptied H1 on the first line ("#" / "# ") means the title was erased: don't
  // borrow the next line (e.g. a bullet) as the title.
  if (first && /^#(?:\s+(?:TODO|DONE))?$/.test(first)) return fallback;
  return first?.replace(/^#+\s*/, '').slice(0, 80) || fallback;
}
