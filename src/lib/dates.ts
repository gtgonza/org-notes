const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const AT_DATE_RE = /(^|[\s])@(\d{4}-\d{2}-\d{2})\b/;
const DEADLINE_RE = /\bDEADLINE:\s*<(\d{4}-\d{2}-\d{2})(?:\s[^>]*)?>/i;
const DATE_QUERY_RE = /^[\p{L}\d-]*$/u;

export type DateShortcutId = 'today' | 'tomorrow' | 'wednesday' | 'recent';

export interface DateShortcut {
  id: DateShortcutId;
  label: string;
  iso: string;
}

export interface DateQuery {
  start: number;
  query: string;
}

export function isIsoDate(value: string): boolean {
  const match = value.match(ISO_DATE_RE);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

export function parseIsoDate(value: string): Date | null {
  if (!isIsoDate(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function todayIso(now = new Date()): string {
  return toIsoDate(now);
}

export function addDays(iso: string, days: number): string {
  const date = parseIsoDate(iso);
  if (!date) return iso;
  date.setDate(date.getDate() + days);
  return toIsoDate(date);
}

export function startOfWeekMonday(iso: string): string {
  const date = parseIsoDate(iso);
  if (!date) return iso;
  const weekday = date.getDay();
  const offset = weekday === 0 ? 6 : weekday - 1;
  date.setDate(date.getDate() - offset);
  return toIsoDate(date);
}

export function endOfWeekSunday(iso: string): string {
  return addDays(startOfWeekMonday(iso), 6);
}

export function parseDueDate(text: string): string | null {
  const at = text.match(AT_DATE_RE);
  if (at?.[2] && isIsoDate(at[2])) return at[2];
  const deadline = text.match(DEADLINE_RE);
  if (deadline?.[1] && isIsoDate(deadline[1])) return deadline[1];
  return null;
}

export function stripDueDate(text: string): string {
  return text
    .replace(DEADLINE_RE, ' ')
    .replace(AT_DATE_RE, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function applyDueDate(text: string, iso: string | null): string {
  const stripped = stripDueDate(text);
  if (!iso) return stripped;
  if (!isIsoDate(iso)) return stripped;
  return stripped ? `${stripped} @${iso}` : `@${iso}`;
}

function capitalizeEs(value: string): string {
  if (!value) return value;
  return value.charAt(0).toLocaleUpperCase('es-CL') + value.slice(1);
}

export function formatDueDate(iso: string, today = todayIso()): string {
  if (iso === today) return 'Hoy';
  if (iso === addDays(today, 1)) return 'Mañana';
  if (iso === addDays(today, -1)) return 'Ayer';
  const date = parseIsoDate(iso);
  if (!date) return iso;
  const weekday = capitalizeEs(date.toLocaleDateString('es-CL', { weekday: 'short' }).replace('.', ''));
  const day = date.getDate();
  const month = date.toLocaleDateString('es-CL', { month: 'short' }).replace('.', '');
  return `${weekday} ${day} ${month}`;
}

export function formatMonthTitle(year: number, monthIndex: number): string {
  const date = new Date(year, monthIndex, 1);
  const month = capitalizeEs(date.toLocaleDateString('es-CL', { month: 'long' }));
  return `${month} ${year}`;
}

export const WEEKDAY_LABELS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const;

export interface CalendarCell {
  iso: string;
  day: number;
  inMonth: boolean;
}

export function monthGrid(year: number, monthIndex: number): CalendarCell[] {
  const first = new Date(year, monthIndex, 1);
  const startOffset = first.getDay() === 0 ? 6 : first.getDay() - 1;
  const start = new Date(year, monthIndex, 1 - startOffset);
  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    cells.push({
      iso: toIsoDate(date),
      day: date.getDate(),
      inMonth: date.getMonth() === monthIndex,
    });
  }
  return cells;
}

export function nextWednesdayIso(today = todayIso()): string {
  const date = parseIsoDate(today);
  if (!date) return today;
  const weekday = date.getDay();
  let add = (3 - weekday + 7) % 7;
  if (add === 0) add = 7;
  date.setDate(date.getDate() + add);
  return toIsoDate(date);
}

export function dateShortcuts(today = todayIso()): DateShortcut[] {
  const wednesday = nextWednesdayIso(today);
  const weekEnd = endOfWeekSunday(today);
  const wednesdayLabel = wednesday <= weekEnd && wednesday !== today ? 'Miércoles' : 'Próximo miércoles';
  return [
    { id: 'today', label: 'Hoy', iso: today },
    { id: 'tomorrow', label: 'Mañana', iso: addDays(today, 1) },
    { id: 'wednesday', label: wednesdayLabel, iso: wednesday },
  ];
}

export function dateQueryAt(text: string, cursor: number): DateQuery | null {
  const before = text.slice(0, cursor);
  const at = before.lastIndexOf('@');
  if (at === -1) return null;
  if (at > 0 && !/\s/.test(before[at - 1] ?? '')) return null;
  const query = before.slice(at + 1);
  if (query.includes(' ') || query.includes('\n') || query.includes('@')) return null;
  if (query && !DATE_QUERY_RE.test(query)) return null;
  if (isIsoDate(query)) return null;
  if (/[.]/.test(query)) return null;
  if (/[a-z]/i.test(query) && !/^(h|ho|hoy|m|ma|mañ|maña|mañan|mañana|man|mana|manan|manana)$/i.test(query)) {
    return null;
  }
  return { start: at, query };
}

export function insertDueDateAt(
  text: string,
  start: number,
  cursor: number,
  iso: string,
): { text: string; cursor: number } {
  const token = `@${iso}`;
  const after = text.slice(cursor);
  const spacer = after.startsWith(' ') || after.length === 0 ? '' : ' ';
  const next = `${text.slice(0, start)}${token}${spacer}${after}`;
  return { text: next, cursor: start + token.length + spacer.length };
}

export function filterDateShortcuts(query: string, today = todayIso(), recent:string[]=[]): DateShortcut[] {
  const shortcuts = dateShortcuts(today);
  for(const iso of recent.slice(0,3)) {
    if(isIsoDate(iso) && !shortcuts.some(item=>item.iso===iso))
      shortcuts.push({id:'recent',iso,label:formatDueDate(iso,today)});
  }
  const q = query.trim().toLocaleLowerCase('es-CL');
  if (!q) return shortcuts;
  if (/^\d/.test(q)) return shortcuts.filter((item) => item.iso.includes(q) || item.label.toLocaleLowerCase('es-CL').includes(q));
  return shortcuts.filter((item) => item.label.toLocaleLowerCase('es-CL').startsWith(q) || item.id.startsWith(q));
}
