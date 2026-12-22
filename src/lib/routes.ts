export function isLegacyInboxHash(hash: string): boolean {
  const value = hash.replace(/^#/, '').replace(/\/+$/, '') || '/';
  return value === '/inbox' || value === 'inbox';
}

export function homeHash(): string {
  return '#/';
}
