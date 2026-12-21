export interface FirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
}

/**
 * Paste the public web `firebaseConfig` from the Firebase Console here when ready.
 * Leave this `null` to rely on `VITE_FIREBASE_*` env vars or a config saved in Ajustes.
 *
 * Example:
 * export const DEFAULT_FIREBASE_CONFIG: FirebaseConfig | null = {
 *   apiKey: '...',
 *   authDomain: 'your-app.firebaseapp.com',
 *   projectId: 'your-app',
 *   storageBucket: 'your-app.appspot.com',
 *   messagingSenderId: '...',
 *   appId: '1:...:web:...',
 * };
 */
export const DEFAULT_FIREBASE_CONFIG: FirebaseConfig | null = null;

export const FIREBASE_CONFIG_STORAGE_KEY = 'org-notes-firebase-config';

const REQUIRED_KEYS = ['apiKey', 'authDomain', 'projectId', 'appId'] as const;
const OPTIONAL_KEYS = ['storageBucket', 'messagingSenderId', 'measurementId'] as const;

export function isFirebaseConfig(value: unknown): value is FirebaseConfig {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return REQUIRED_KEYS.every((key) => typeof record[key] === 'string' && record[key].trim().length > 0);
}

export function normalizeFirebaseConfig(value: unknown): FirebaseConfig | null {
  if (!isFirebaseConfig(value)) return null;
  const record = value as unknown as Record<string, unknown>;
  const config: FirebaseConfig = {
    apiKey: String(record.apiKey).trim(),
    authDomain: String(record.authDomain).trim(),
    projectId: String(record.projectId).trim(),
    appId: String(record.appId).trim(),
  };
  for (const key of OPTIONAL_KEYS) {
    const field = record[key];
    if (typeof field === 'string' && field.trim()) config[key] = field.trim();
  }
  return config;
}

export function parseFirebaseConfig(input: string): FirebaseConfig | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const direct = tryParseJson(trimmed);
  if (direct) return normalizeFirebaseConfig(direct);

  const objectLiteral = extractObjectLiteral(trimmed);
  if (!objectLiteral) return null;

  const fromLiteral = tryParseJson(objectLiteral) ?? tryParseJson(jsObjectLiteralToJson(objectLiteral));
  return normalizeFirebaseConfig(fromLiteral);
}

export function firebaseConfigFromEnv(
  env: Record<string, string | undefined> = readViteEnv(),
): FirebaseConfig | null {
  return normalizeFirebaseConfig({
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    appId: env.VITE_FIREBASE_APP_ID,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    measurementId: env.VITE_FIREBASE_MEASUREMENT_ID,
  });
}

export function loadSavedFirebaseConfig(): FirebaseConfig | null {
  try {
    const raw = localStorage.getItem(FIREBASE_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    return parseFirebaseConfig(raw) ?? normalizeFirebaseConfig(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveFirebaseConfig(config: FirebaseConfig): void {
  localStorage.setItem(FIREBASE_CONFIG_STORAGE_KEY, JSON.stringify(config));
}

export function clearSavedFirebaseConfig(): void {
  localStorage.removeItem(FIREBASE_CONFIG_STORAGE_KEY);
}

export function resolveFirebaseConfig(): FirebaseConfig | null {
  return loadSavedFirebaseConfig() ?? firebaseConfigFromEnv() ?? DEFAULT_FIREBASE_CONFIG;
}

export function firebaseConfigSource(): 'saved' | 'env' | 'default' | null {
  if (loadSavedFirebaseConfig()) return 'saved';
  if (firebaseConfigFromEnv()) return 'env';
  if (DEFAULT_FIREBASE_CONFIG) return 'default';
  return null;
}

export function serializeFirebaseConfig(config: FirebaseConfig): string {
  return JSON.stringify(config, null, 2);
}

function readViteEnv(): Record<string, string | undefined> {
  try {
    return import.meta.env as unknown as Record<string, string | undefined>;
  } catch {
    return {};
  }
}

function tryParseJson(input: string): unknown {
  try {
    return JSON.parse(input) as unknown;
  } catch {
    return null;
  }
}

function extractObjectLiteral(input: string): string | null {
  const assigned = input.match(/(?:firebaseConfig|config)\s*=\s*(\{[\s\S]*\})/);
  const source = assigned?.[1] ?? input;
  const start = source.indexOf('{');
  const end = source.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  return source.slice(start, end + 1);
}

function jsObjectLiteralToJson(literal: string): string {
  let output = '';
  let i = 0;
  while (i < literal.length) {
    const char = literal[i] ?? '';
    if (char === '"' || char === "'") {
      const quoted = readQuoted(literal, i);
      output += JSON.stringify(quoted.value);
      i = quoted.next;
      continue;
    }
    if (char === '/' && literal[i + 1] === '/') {
      i = skipLineComment(literal, i + 2);
      continue;
    }
    if (char === '/' && literal[i + 1] === '*') {
      i = skipBlockComment(literal, i + 2);
      continue;
    }
    if (/[A-Za-z_$]/.test(char)) {
      const ident = readIdentifier(literal, i);
      const next = skipWsAndComments(literal, ident.next);
      if (literal[next] === ':') {
        output += JSON.stringify(ident.value);
        i = ident.next;
        continue;
      }
      output += ident.value;
      i = ident.next;
      continue;
    }
    if (char === ',') {
      const next = skipWsAndComments(literal, i + 1);
      if (literal[next] === '}' || literal[next] === ']') {
        i += 1;
        continue;
      }
    }
    output += char;
    i += 1;
  }
  return output;
}

function readQuoted(input: string, start: number): { value: string; next: number } {
  const quote = input[start];
  let value = '';
  let i = start + 1;
  while (i < input.length) {
    const char = input[i] ?? '';
    if (char === '\\') {
      value += input[i + 1] ?? '';
      i += 2;
      continue;
    }
    if (char === quote) return { value, next: i + 1 };
    value += char;
    i += 1;
  }
  return { value, next: input.length };
}

function readIdentifier(input: string, start: number): { value: string; next: number } {
  let i = start + 1;
  while (i < input.length && /[A-Za-z0-9_$]/.test(input[i] ?? '')) i += 1;
  return { value: input.slice(start, i), next: i };
}

function skipLineComment(input: string, start: number): number {
  const end = input.indexOf('\n', start);
  return end === -1 ? input.length : end + 1;
}

function skipBlockComment(input: string, start: number): number {
  const end = input.indexOf('*/', start);
  return end === -1 ? input.length : end + 2;
}

function skipWsAndComments(input: string, start: number): number {
  let i = start;
  while (i < input.length) {
    const char = input[i] ?? '';
    if (/\s/.test(char)) {
      i += 1;
      continue;
    }
    if (char === '/' && input[i + 1] === '/') {
      i = skipLineComment(input, i + 2);
      continue;
    }
    if (char === '/' && input[i + 1] === '*') {
      i = skipBlockComment(input, i + 2);
      continue;
    }
    break;
  }
  return i;
}
