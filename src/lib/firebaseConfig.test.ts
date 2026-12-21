import { describe, expect, it } from 'vitest';
import { parseFirebaseConfig } from './firebaseConfig';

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
