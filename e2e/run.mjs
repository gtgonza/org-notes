import { preview } from 'vite';

// Run against production output. Use a loopback-only ephemeral port so tests
// cannot accidentally attach to a different running development server.
const server = process.env.ORG_NOTES_URL ? null : await preview({preview:{host:'127.0.0.1',port:0}});
try {
  if (server) process.env.ORG_NOTES_URL = server.resolvedUrls.local[0];
  await import('./list-keyboard.mjs');
  await import('./drafts-and-capture.mjs');
  await import('./session.mjs');
  await import('./identity.mjs');
  await import('./search.mjs');
  await import('./live-markdown.mjs');
  await import('./tag-suggestions.mjs');
  await import('./recent-dates.mjs');
  await import('./writing.mjs');
  await import('./touch.mjs');
  await import('./recovery.mjs');
  await import('./endurance.mjs');
  await import('./typing.mjs');
} finally {
  server?.httpServer.close();
}
