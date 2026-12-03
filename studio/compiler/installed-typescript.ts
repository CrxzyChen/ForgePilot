import { createRequire } from 'node:module';

const requireInstalled = createRequire(import.meta.url);

// Node owns the installed CommonJS module and its process lifetime. Loading is
// deferred until a compiler/parser is actually used; failures propagate normally.
export function getInstalledTypeScript(): typeof import('typescript') {
  return requireInstalled('typescript') as typeof import('typescript');
}
