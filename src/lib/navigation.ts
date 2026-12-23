import { isLegacyInboxHash } from '../lib/routes';
import { type PendientesMode } from '../components/Pendientes';

export type Route = { kind: 'home' } | { kind: 'note'; slug: string } | { kind: 'todos'; mode: PendientesMode };

export function parseRoute(): Route {
  const hash = window.location.hash.replace(/^#/, '') || '/';
  if (hash.startsWith('/n/')) return { kind: 'note', slug: decodeURIComponent(hash.slice(3)) };
  if (hash === '/calendario' || hash === '/pendientes/calendario') return { kind: 'todos', mode: 'calendario' };
  if (hash === '/pendientes') return { kind: 'todos', mode: 'lista' };
  if (isLegacyInboxHash(hash) || isLegacyInboxHash(`#${hash}`)) return { kind: 'home' };
  return { kind: 'home' };
}

export function noteHash(slug: string) {
  return `#/n/${encodeURIComponent(slug)}`;
}

export function go(route: Route) {
  if (route.kind === 'note') window.location.hash = noteHash(route.slug);
  else if (route.kind === 'todos') window.location.hash = route.mode === 'calendario' ? '#/calendario' : '#/pendientes';
  else window.location.hash = '#/';
}

export function replaceNoteHash(slug: string) {
  const next = noteHash(slug);
  if (window.location.hash === next) return;
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}${next}`);
}

export function isMod(e: KeyboardEvent) {
  return e.metaKey || e.ctrlKey;
}
