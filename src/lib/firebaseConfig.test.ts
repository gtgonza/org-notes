import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_FIREBASE_CONFIG,
  FIREBASE_CONFIG_STORAGE_KEY,
  clearSavedFirebaseConfig,
  firebaseConfigSource,
  loadSavedFirebaseConfig,
  parseFirebaseConfig,
  resolveFirebaseConfig,
  saveFirebaseConfig,
} from './firebaseConfig';

describe('parseFirebaseConfig', () => {
  it('parses a JSON firebaseConfig object', () => {
    const parsed = parseFirebaseConfig(`{
      "apiKey": "AIzaSyExample",
      "authDomain": "org-notes.firebaseapp.com",
      "projectId": "org-notes",
      "storageBucket": "org-notes.appspot.com",
      "messagingSenderId": "1234567890",
      "appId": "1:1234567890:web:abcdef",
      "measurementId": "G-XXXX"
    }`);
    expect(parsed).toEqual({
      apiKey: 'AIzaSyExample',
      authDomain: 'org-notes.firebaseapp.com',
      projectId: 'org-notes',
      storageBucket: 'org-notes.appspot.com',
      messagingSenderId: '1234567890',
      appId: '1:1234567890:web:abcdef',
      measurementId: 'G-XXXX',
    });
  });

  it('parses the JavaScript snippet copied from Firebase Console', () => {
    const parsed = parseFirebaseConfig(`
      // Your web app's Firebase configuration
      const firebaseConfig = {
        apiKey: "AIzaSySnippet",
        authDomain: "notas.firebaseapp.com",
        projectId: "notas",
        storageBucket: "notas.appspot.com",
        messagingSenderId: "998877",
        appId: "1:998877:web:xyz",
      };
    `);
    expect(parsed?.apiKey).toBe('AIzaSySnippet');
    expect(parsed?.authDomain).toBe('notas.firebaseapp.com');
    expect(parsed?.projectId).toBe('notas');
    expect(parsed?.appId).toBe('1:998877:web:xyz');
  });

  it('accepts single-quoted keys and trailing commas', () => {
    const parsed = parseFirebaseConfig(`{
      apiKey: 'abc',
      authDomain: 'demo.firebaseapp.com',
      projectId: 'demo',
      appId: '1:1:web:1',
    }`);
    expect(parsed?.projectId).toBe('demo');
    expect(parsed?.apiKey).toBe('abc');
  });

  it('returns null for invalid or incomplete inputs', () => {
    expect(parseFirebaseConfig('')).toBeNull();
    expect(parseFirebaseConfig('not a config')).toBeNull();
    expect(parseFirebaseConfig('{ apiKey: "only-one" }')).toBeNull();
    expect(parseFirebaseConfig('{"apiKey":"a","projectId":"b"}')).toBeNull();
  });
});

describe('built-in Firebase config and storage helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('ships a complete default web config for the org-notes project', () => {
    expect(DEFAULT_FIREBASE_CONFIG).toEqual({
      apiKey: 'AIzaSyDDHiVXQTMzNIoiqhnzzyimS1YRIPwtrHw',
      authDomain: 'org-notes-f3f07.firebaseapp.com',
      projectId: 'org-notes-f3f07',
      storageBucket: 'org-notes-f3f07.firebasestorage.app',
      messagingSenderId: '225453881675',
      appId: '1:225453881675:web:7047c79a33d6ef70a050ce',
    });
    expect(parseFirebaseConfig(JSON.stringify(DEFAULT_FIREBASE_CONFIG))).toEqual(DEFAULT_FIREBASE_CONFIG);
  });

  it('saves, loads, and clears a user config without depending on the default being null', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    });

    expect(loadSavedFirebaseConfig()).toBeNull();
    expect(resolveFirebaseConfig()).toEqual(DEFAULT_FIREBASE_CONFIG);
    expect(firebaseConfigSource()).toBe('default');

    const saved = parseFirebaseConfig(`{
      apiKey: "saved-key",
      authDomain: "saved.firebaseapp.com",
      projectId: "saved",
      appId: "1:1:web:saved"
    }`);
    expect(saved).not.toBeNull();
    saveFirebaseConfig(saved!);
    expect(store.get(FIREBASE_CONFIG_STORAGE_KEY)).toContain('saved-key');
    expect(loadSavedFirebaseConfig()?.projectId).toBe('saved');
    expect(resolveFirebaseConfig()?.projectId).toBe('saved');
    expect(firebaseConfigSource()).toBe('saved');

    clearSavedFirebaseConfig();
    expect(loadSavedFirebaseConfig()).toBeNull();
    expect(resolveFirebaseConfig()).toEqual(DEFAULT_FIREBASE_CONFIG);
    expect(firebaseConfigSource()).toBe('default');
  });
});
